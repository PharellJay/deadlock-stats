//! The overlay window: borderless, always on top, never takes focus. Taking focus away from a
//! game in borderless windowed mode makes it drop to its background frame rate, so neither a
//! click on the overlay nor showing it may activate it.
//!
//! During a match the overlay is only visible while Deadlock is the window in front: tabbing
//! out hides it, tabbing back shows it again. Which window is in front comes from Windows
//! (title and class of the foreground window); Statlock does not touch the game process.
//!
//! With the setting on, the overlay also opens by itself when a match starts and goes away
//! when it ends, unless the player had opened it by hand: then it stays.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "overlay";
/// How often the foreground window is checked during a match.
const FOLLOW_EVERY: Duration = Duration::from_millis(300);

fn create(app: &AppHandle) -> Result<(), String> {
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Statlock – Overlay")
        .inner_size(400.0, 520.0)
        .min_inner_size(320.0, 160.0)
        .decorations(false)
        .shadow(true)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .focusable(false)
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn set_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
    match app.get_webview_window(LABEL) {
        Some(window) if visible => window.show().map_err(|e| e.to_string()),
        Some(window) => window.hide().map_err(|e| e.to_string()),
        None if visible => create(app),
        None => Ok(()),
    }
}

/// Opens, follows and hides the overlay.
#[derive(Default)]
pub struct AutoOverlay {
    enabled: AtomicBool,
    in_match: AtomicBool,
    /// Wanted because the match started (setting on).
    by_match: AtomicBool,
    /// Wanted because the player opened it; stays after the match.
    by_hand: AtomicBool,
    /// The window exists as far as we know; if it is gone, the player closed it.
    open: AtomicBool,
    /// What we last set. Kept here so the follow loop never has to ask the main thread.
    shown: AtomicBool,
    /// Held while the window is created, shown or hidden. The match start and the follow loop
    /// both do that; at the same time, both saw no window and each created one.
    gate: Mutex<()>,
}

impl AutoOverlay {
    pub fn new(enabled: bool) -> Self {
        let auto = Self::default();
        auto.enabled.store(enabled, Ordering::Relaxed);
        auto
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }

    fn wanted(&self) -> bool {
        self.by_match.load(Ordering::Relaxed) || self.by_hand.load(Ordering::Relaxed)
    }

    /// Visible now: during a match only while Deadlock is in front.
    fn should_show(&self) -> bool {
        if !self.wanted() {
            return false;
        }
        if !self.in_match.load(Ordering::Relaxed) {
            return true;
        }
        foreground::game_in_front().unwrap_or(true)
    }

    fn apply(&self, app: &AppHandle) {
        let _gate = self.gate.lock().unwrap_or_else(|e| e.into_inner());
        let show = self.should_show();
        match set_visible(app, show) {
            Ok(()) => {
                self.shown.store(show, Ordering::Relaxed);
                if show {
                    self.open.store(true, Ordering::Relaxed);
                }
            }
            Err(error) => crate::log_line(format_args!("[overlay] could not show: {error}")),
        }
    }

    /// The player opened the overlay on Live: it stays after the match. During a match it
    /// then shows as soon as Deadlock is in front again.
    pub fn open_by_hand(&self, app: &AppHandle) -> Result<(), String> {
        self.by_hand.store(true, Ordering::Relaxed);
        let _gate = self.gate.lock().unwrap_or_else(|e| e.into_inner());
        set_visible(app, true)?;
        self.shown.store(true, Ordering::Relaxed);
        self.open.store(true, Ordering::Relaxed);
        Ok(())
    }

    /// Called on every game state change.
    pub fn on_game_state(&self, app: &AppHandle, in_match: bool) {
        let was_in_match = self.in_match.swap(in_match, Ordering::Relaxed);
        if in_match && !was_in_match && self.enabled.load(Ordering::Relaxed) {
            self.by_match.store(true, Ordering::Relaxed);
            crate::log_line(format_args!(
                "[overlay] on for the match (Deadlock in front: {:?})",
                foreground::game_in_front()
            ));
            self.apply(app);
        } else if !in_match && was_in_match && self.by_match.swap(false, Ordering::Relaxed) {
            crate::log_line(format_args!("[overlay] off after the match"));
            self.apply(app);
        }
    }

    /// Runs for the whole session: during a match, follows the window in front.
    pub async fn follow(self: Arc<Self>, app: AppHandle) {
        loop {
            tokio::time::sleep(FOLLOW_EVERY).await;
            if self.open.load(Ordering::Relaxed) && app.get_webview_window(LABEL).is_none() {
                // Closed with its own button: not wanted again until the next match.
                self.open.store(false, Ordering::Relaxed);
                self.shown.store(false, Ordering::Relaxed);
                self.by_match.store(false, Ordering::Relaxed);
                self.by_hand.store(false, Ordering::Relaxed);
                continue;
            }
            if !self.in_match.load(Ordering::Relaxed) || !self.wanted() {
                continue;
            }
            if self.should_show() != self.shown.load(Ordering::Relaxed) {
                self.apply(&app);
            }
        }
    }
}

#[cfg(windows)]
mod foreground {
    use std::ffi::c_void;

    type ReadText = unsafe extern "system" fn(*mut c_void, *mut u16, i32) -> i32;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> *mut c_void;
        fn GetWindowThreadProcessId(window: *mut c_void, process_id: *mut u32) -> u32;
        fn GetWindowTextW(window: *mut c_void, text: *mut u16, max: i32) -> i32;
        fn GetClassNameW(window: *mut c_void, name: *mut u16, max: i32) -> i32;
    }

    fn read(window: *mut c_void, f: ReadText) -> String {
        let mut buffer = [0u16; 256];
        // SAFETY: the buffer is valid for its length; the call writes at most `max` units.
        let len = unsafe { f(window, buffer.as_mut_ptr(), buffer.len() as i32) };
        String::from_utf16_lossy(&buffer[..len.clamp(0, buffer.len() as i32) as usize])
    }

    /// Whether Deadlock's game window is in front. Its title is "Deadlock"; a folder of the
    /// same name in Explorer (class CabinetWClass) does not count.
    pub fn game_in_front() -> Option<bool> {
        // SAFETY: no arguments; returns null when no window is in front.
        let window = unsafe { GetForegroundWindow() };
        if window.is_null() {
            return Some(false);
        }
        let mut process_id = 0u32;
        // SAFETY: the window handle came from Windows; the id is written to a local.
        unsafe { GetWindowThreadProcessId(window, &mut process_id) };
        // Statlock's own windows: reading their title would send a message to our own UI
        // thread and wait for it, so they are recognised by the process id alone.
        if process_id == std::process::id() {
            return Some(false);
        }
        if read(window, GetWindowTextW) != "Deadlock" {
            return Some(false);
        }
        Some(read(window, GetClassNameW) != "CabinetWClass")
    }
}

#[cfg(not(windows))]
mod foreground {
    /// Not known on this system: the overlay simply stays visible.
    pub fn game_in_front() -> Option<bool> {
        None
    }
}
