//! Turns off Windows' multiplane overlays (MPO), which make some PCs stutter while a window lies on
//! top of a game. One value under HKEY_LOCAL_MACHINE, the same that known tweak tools set. It counts
//! for every program and after the next restart. Only the user's click in Settings changes it: Windows
//! asks for administrator rights, and one `reg.exe` runs with them, never the app.

use serde::{Deserialize, Serialize};

/// What `OverlayTestMode` has to be for MPO to be off.
const OFF: u32 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MpoView {
    /// Set to off; in effect once `needs_restart` is false.
    pub off: bool,
    pub needs_restart: bool,
}

/// The last change from Settings, kept in settings.json.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    /// Unix time in seconds.
    at: u64,
    /// How it was set when Windows started, so switching back before a restart needs none.
    off_at_boot: bool,
    /// Another value that stood there before; it comes back when MPO is turned on again.
    before: Option<u32>,
}

impl Change {
    /// The change to remember, and the value to write (None: remove it).
    pub fn plan(last: Option<Self>, value: Option<u32>, off: bool, now: u64, boot: u64) -> (Self, Option<u32>) {
        let is_off = value == Some(OFF);
        let off_at_boot = last.filter(|c| c.at >= boot).map_or(is_off, |c| c.off_at_boot);
        let before = if is_off { last.and_then(|c| c.before) } else { value };
        (Self { at: now, off_at_boot, before }, if off { Some(OFF) } else { before })
    }
}

#[cfg(any(windows, test))]
fn view_of(last: Option<Change>, value: Option<u32>, boot: u64) -> MpoView {
    let off = value == Some(OFF);
    MpoView { off, needs_restart: last.is_some_and(|c| c.at >= boot && c.off_at_boot != off) }
}

#[cfg(windows)]
pub use platform::{set, view};

/// Only Windows has MPO.
#[cfg(not(windows))]
pub fn view(_last: Option<Change>) -> Option<MpoView> {
    None
}

#[cfg(not(windows))]
pub fn set(_owner: isize, _last: Option<Change>, _off: bool) -> Result<Option<Change>, String> {
    Err("Only Windows has this setting".into())
}

#[cfg(windows)]
mod platform {
    use super::{Change, MpoView, view_of};
    use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED, HWND};
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize};
    use windows::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RegGetValueW};
    use windows::Win32::System::SystemInformation::{GetSystemDirectoryW, GetTickCount64};
    use windows::Win32::System::Threading::WaitForSingleObject;
    use windows::Win32::UI::Shell::{SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
    use windows::core::{HRESULT, HSTRING, PCWSTR, w};

    fn value() -> Option<u32> {
        let mut value = 0u32;
        let mut len = size_of::<u32>() as u32;
        // SAFETY: `value` is `len` bytes long and both outlive the call.
        let status = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                w!(r"SOFTWARE\Microsoft\Windows\Dwm"),
                w!("OverlayTestMode"),
                RRF_RT_REG_DWORD,
                None,
                Some((&raw mut value).cast()),
                Some(&mut len),
            )
        };
        status.is_ok().then_some(value)
    }

    /// When Windows started, in Unix time. A shutdown with fast startup does not count as one, and
    /// does not apply the setting either.
    fn boot() -> u64 {
        // SAFETY: takes nothing and cannot fail.
        crate::matches::now_s().saturating_sub(unsafe { GetTickCount64() } / 1000)
    }

    pub fn view(last: Option<Change>) -> Option<MpoView> {
        Some(view_of(last, value(), boot()))
    }

    /// Turns MPO off or on again. None when the user declined Windows' question. Blocks until answered.
    pub fn set(owner: isize, last: Option<Change>, off: bool) -> Result<Option<Change>, String> {
        let (change, target) = Change::plan(last, value(), off, crate::matches::now_s(), boot());
        const KEY: &str = r#""HKLM\SOFTWARE\Microsoft\Windows\Dwm" /v OverlayTestMode"#;
        let args = match target {
            Some(v) => format!("add {KEY} /t REG_DWORD /d {v} /f"),
            None => format!("delete {KEY} /f"),
        };
        // A thread of its own: the shell needs another kind of thread than the app's workers are.
        let ran = std::thread::spawn(move || {
            // SAFETY: balanced on the same thread.
            unsafe {
                CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
                let ran = reg_as_admin(owner, &args);
                CoUninitialize();
                ran
            }
        })
        .join()
        .map_err(|_| "Windows did not ask for permission")?;
        match ran {
            Err(e) if e.code() == HRESULT::from_win32(ERROR_CANCELLED.0) => return Ok(None),
            Err(e) => return Err(e.to_string()),
            Ok(()) => {}
        }
        if value() == target { Ok(Some(change)) } else { Err("Windows did not take the change".into()) }
    }

    /// Runs Windows' own reg.exe with administrator rights and waits for it.
    fn reg_as_admin(owner: isize, args: &str) -> windows::core::Result<()> {
        let mut dir = [0u16; 260];
        // SAFETY: the buffer outlives the call.
        let len = unsafe { GetSystemDirectoryW(Some(&mut dir)) } as usize;
        let program = HSTRING::from(format!(r"{}\reg.exe", String::from_utf16_lossy(&dir[..len.min(dir.len())])));
        let args = HSTRING::from(args);
        let mut info = SHELLEXECUTEINFOW {
            cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
            hwnd: HWND(owner as *mut _),
            lpVerb: w!("runas"),
            lpFile: PCWSTR(program.as_ptr()),
            lpParameters: PCWSTR(args.as_ptr()),
            nShow: SW_HIDE.0,
            ..Default::default()
        };
        // SAFETY: the strings outlive the call; the process handle is closed once.
        unsafe {
            ShellExecuteExW(&mut info)?;
            if !info.hProcess.is_invalid() {
                WaitForSingleObject(info.hProcess, 30_000);
                let _ = CloseHandle(info.hProcess);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BOOT: u64 = 1000;

    #[test]
    fn off_needs_a_restart_until_the_next_boot() {
        let (change, target) = Change::plan(None, None, true, 1100, BOOT);
        assert_eq!(target, Some(OFF));
        assert_eq!(view_of(Some(change), target, BOOT), MpoView { off: true, needs_restart: true });
        assert_eq!(view_of(Some(change), target, 1200), MpoView { off: true, needs_restart: false });
    }

    #[test]
    fn back_before_a_restart_needs_none() {
        let (first, target) = Change::plan(None, None, true, 1100, BOOT);
        let (second, target) = Change::plan(Some(first), target, false, 1200, BOOT);
        assert_eq!(target, None);
        assert_eq!(view_of(Some(second), target, BOOT), MpoView { off: false, needs_restart: false });
    }

    #[test]
    fn set_by_hand_can_be_turned_on_again() {
        assert_eq!(view_of(None, Some(OFF), BOOT), MpoView { off: true, needs_restart: false });
        let (change, target) = Change::plan(None, Some(OFF), false, 1100, BOOT);
        assert_eq!(target, None);
        assert_eq!(view_of(Some(change), target, BOOT), MpoView { off: false, needs_restart: true });
    }

    #[test]
    fn another_value_comes_back() {
        let (first, target) = Change::plan(None, Some(1), true, 1100, BOOT);
        assert_eq!(target, Some(OFF));
        let (_, target) = Change::plan(Some(first), target, false, 5000, 4000);
        assert_eq!(target, Some(1));
    }

    #[test]
    #[cfg(windows)]
    fn reads_without_admin_rights() {
        assert!(view(None).is_some_and(|v| !v.needs_restart));
    }
}
