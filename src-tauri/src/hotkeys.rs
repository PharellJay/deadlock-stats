//! Global hotkeys, also while Deadlock is in front: one folds the overlay in and out, one closes
//! and reopens it, one marks a moment while a match is recorded. Windows delivers them through
//! `RegisterHotKey` to a thread of ours; nothing reads or hooks the keyboard, and the game gets
//! no input from Deadlock Stats. A registered key combination does not reach the game.

use serde::Serialize;

pub const OVERLAY_TOGGLE: u32 = 1;
pub const RECORDING_MARK: u32 = 2;
pub const OVERLAY_CLOSE: u32 = 3;

pub const DEFAULT_OVERLAY_TOGGLE: &str = "Ctrl+Shift+O";
pub const DEFAULT_OVERLAY_CLOSE: &str = "Ctrl+Shift+X";

const MOD_ALT: u32 = 0x1;
const MOD_CONTROL: u32 = 0x2;
const MOD_SHIFT: u32 = 0x4;
const MOD_WIN: u32 = 0x8;

/// A key combination as Windows registers it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Combo {
    pub modifiers: u32,
    pub key: u32,
}

/// Parses "Ctrl+Shift+O", "Alt+F7" or "F8". Keys: A–Z, 0–9, F1–F24, Numpad0–9, Insert,
/// Delete, Home, End, PageUp, PageDown, Pause, ScrollLock. A combination needs a modifier,
/// except for F keys, Numpad and the navigation keys, which plain typing does not use.
pub fn parse(text: &str) -> Result<Combo, String> {
    let mut modifiers = 0;
    let mut key = None;
    for part in text.split('+').map(str::trim) {
        match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => modifiers |= MOD_CONTROL,
            "shift" => modifiers |= MOD_SHIFT,
            "alt" => modifiers |= MOD_ALT,
            "win" | "super" | "meta" => modifiers |= MOD_WIN,
            _ if key.is_some() => return Err(format!("\"{text}\" has more than one key")),
            _ => key = Some(key_code(part).ok_or_else(|| format!("\"{part}\" is not a key Deadlock Stats knows"))?),
        }
    }
    let key = key.ok_or_else(|| format!("\"{text}\" has no key, only modifiers"))?;
    let typing_key = (0x30..=0x39).contains(&key) || (0x41..=0x5a).contains(&key);
    if typing_key && modifiers & (MOD_CONTROL | MOD_ALT | MOD_WIN) == 0 {
        return Err(format!("\"{text}\" would block typing: add Ctrl or Alt"));
    }
    Ok(Combo { modifiers, key })
}

fn key_code(name: &str) -> Option<u32> {
    let upper = name.to_ascii_uppercase();
    let bytes = upper.as_bytes();
    if bytes.len() == 1 && (bytes[0].is_ascii_uppercase() || bytes[0].is_ascii_digit()) {
        return Some(u32::from(bytes[0]));
    }
    if let Some(n) = upper.strip_prefix('F').and_then(|n| n.parse::<u32>().ok())
        && (1..=24).contains(&n)
    {
        return Some(0x70 + n - 1);
    }
    if let Some(n) = upper.strip_prefix("NUMPAD").and_then(|n| n.parse::<u32>().ok())
        && n <= 9
    {
        return Some(0x60 + n);
    }
    Some(match upper.as_str() {
        "INSERT" => 0x2d,
        "DELETE" => 0x2e,
        "HOME" => 0x24,
        "END" => 0x23,
        "PAGEUP" => 0x21,
        "PAGEDOWN" => 0x22,
        "PAUSE" => 0x13,
        "SCROLLLOCK" => 0x91,
        _ => return None,
    })
}

/// What happened to one hotkey when it was registered.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub id: u32,
    pub combo: String,
    /// None when it works; else why not (taken by another program, not a valid key).
    pub error: Option<String>,
}

pub use imp::Hotkeys;

#[cfg(windows)]
mod imp {
    use super::{Combo, HotkeyStatus, parse};
    use std::ffi::c_void;
    use std::sync::Mutex;
    use std::sync::mpsc;

    const MOD_NOREPEAT: u32 = 0x4000;
    const WM_QUIT: u32 = 0x0012;
    const WM_HOTKEY: u32 = 0x0312;
    const PM_NOREMOVE: u32 = 0;

    #[repr(C)]
    struct Msg {
        hwnd: *mut c_void,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt_x: i32,
        pt_y: i32,
        // Room for fields newer SDKs might add.
        _reserved: [u32; 4],
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn RegisterHotKey(hwnd: *mut c_void, id: i32, modifiers: u32, key: u32) -> i32;
        fn UnregisterHotKey(hwnd: *mut c_void, id: i32) -> i32;
        fn GetMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32) -> i32;
        fn PeekMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32, remove: u32) -> i32;
        fn PostThreadMessageW(thread: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThreadId() -> u32;
    }

    fn empty_msg() -> Msg {
        Msg { hwnd: std::ptr::null_mut(), message: 0, w_param: 0, l_param: 0, time: 0, pt_x: 0, pt_y: 0, _reserved: [0; 4] }
    }

    /// The thread that owns the registered hotkeys. Changing them starts a new thread.
    #[derive(Default)]
    pub struct Hotkeys {
        thread: Mutex<Option<(u32, std::thread::JoinHandle<()>)>>,
    }

    impl Hotkeys {
        /// Registers `bindings` (id, combination), replacing what was registered before, and
        /// calls `on_press` with the id whenever one is pressed. Returns how each one went.
        pub fn set(
            &self,
            bindings: &[(u32, String)],
            on_press: impl Fn(u32) + Send + 'static,
        ) -> Vec<HotkeyStatus> {
            let mut thread = self.thread.lock().unwrap_or_else(|e| e.into_inner());
            if let Some((id, handle)) = thread.take() {
                // SAFETY: posting to a thread id; fails harmlessly if the thread is gone.
                unsafe { PostThreadMessageW(id, WM_QUIT, 0, 0) };
                // The old thread must have unregistered its keys before the same keys are
                // registered again.
                let _ = handle.join();
            }
            let parsed: Vec<(u32, String, Result<Combo, String>)> =
                bindings.iter().map(|(id, text)| (*id, text.clone(), parse(text))).collect();
            let (report, results) = mpsc::channel();
            let handle = std::thread::Builder::new()
                .name("deadlock-stats-hotkeys".into())
                .spawn(move || run(parsed, report, on_press));
            match (results.recv(), handle) {
                (Ok((id, statuses)), Ok(handle)) => {
                    *thread = Some((id, handle));
                    statuses
                }
                _ => bindings
                    .iter()
                    .map(|(id, combo)| HotkeyStatus { id: *id, combo: combo.clone(), error: Some("hotkey thread did not start".into()) })
                    .collect(),
            }
        }
    }

    fn run(
        bindings: Vec<(u32, String, Result<Combo, String>)>,
        report: mpsc::Sender<(u32, Vec<HotkeyStatus>)>,
        on_press: impl Fn(u32),
    ) {
        let mut msg = empty_msg();
        // SAFETY: plain Win32 calls on this thread; `msg` outlives every call that writes it.
        unsafe {
            // Creates this thread's message queue before anyone posts to it.
            PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
            let thread = GetCurrentThreadId();
            let mut registered = Vec::new();
            let statuses = bindings
                .into_iter()
                .map(|(id, combo, parsed)| {
                    let error = match parsed {
                        Err(error) => Some(error),
                        Ok(c) if RegisterHotKey(std::ptr::null_mut(), id as i32, c.modifiers | MOD_NOREPEAT, c.key) != 0 => {
                            registered.push(id);
                            None
                        }
                        Ok(_) => Some("already used by another program".into()),
                    };
                    HotkeyStatus { id, combo, error }
                })
                .collect();
            if report.send((thread, statuses)).is_err() {
                return;
            }
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY {
                    on_press(msg.w_param as u32);
                }
            }
            for id in registered {
                UnregisterHotKey(std::ptr::null_mut(), id as i32);
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::HotkeyStatus;

    /// Global hotkeys are Windows only for now.
    #[derive(Default)]
    pub struct Hotkeys {}

    impl Hotkeys {
        pub fn set(&self, bindings: &[(u32, String)], _on_press: impl Fn(u32) + Send + 'static) -> Vec<HotkeyStatus> {
            bindings
                .iter()
                .map(|(id, combo)| HotkeyStatus { id: *id, combo: combo.clone(), error: Some("only on Windows for now".into()) })
                .collect()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_combinations() {
        assert_eq!(parse("Ctrl+Shift+O"), Ok(Combo { modifiers: MOD_CONTROL | MOD_SHIFT, key: 0x4f }));
        assert_eq!(parse("alt + f7"), Ok(Combo { modifiers: MOD_ALT, key: 0x76 }));
        assert_eq!(parse("F8"), Ok(Combo { modifiers: 0, key: 0x77 }));
        assert_eq!(parse("Numpad5").map(|c| c.key), Ok(0x65));
        assert_eq!(parse("Ctrl+PageUp").map(|c| c.key), Ok(0x21));
        assert!(parse("O").is_err(), "a bare letter would block typing");
        assert!(parse("Shift+O").is_err());
        assert!(parse("Ctrl+Shift").is_err());
        assert!(parse("Ctrl+O+P").is_err());
        assert!(parse("Ctrl+Space").is_err());
        assert!(parse(DEFAULT_OVERLAY_TOGGLE).is_ok());
        assert!(parse(DEFAULT_OVERLAY_CLOSE).is_ok());
    }
}
