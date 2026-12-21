//! The overlay window: borderless, always on top, never takes focus. Taking focus away from a
//! game in borderless windowed mode makes it drop to its background frame rate, so neither a
//! click on the overlay nor showing it may activate it.
//!
//! During a match the overlay is only visible while Deadlock is the window in front: tabbing
//! out hides it, tabbing back shows it again. Which window is in front comes from Windows
//! (title and class of the foreground window); Deadlock Stats does not touch the game process.
//!
//! With the setting on, the overlay also opens by itself when a match starts and goes away
//! when it ends, unless the player had opened it by hand: then it stays.
//!
//! Hotkeys (`hotkeys`): one folds the overlay in and out (the page does that), one frees the
//! mouse cursor. The game only lets go of the cursor when another window is in front, so the
//! cursor mode makes the overlay focusable and brings it to the front; the same hotkey, or a
//! click into the game, ends it and Deadlock's window is put in front again. While the cursor
//! is free, the game runs at its background frame rate.
//!
//! The overlay first opens at the top left, below the game's top bar, and from then on where
//! the player left it.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use foreground::Front;

const LABEL: &str = "overlay";
const WIDTH: f64 = 400.0;
/// How often the foreground window is checked during a match.
const FOLLOW_EVERY: Duration = Duration::from_millis(300);
/// Gap to the left screen edge, and how far down the screen the overlay starts, so it sits
/// below the top bar (which grows when Tab shows the scoreboard).
const EDGE_GAP: f64 = 16.0;
const TOP_SHARE: f64 = 0.2;
/// How long after the cursor hotkey the game may still be in front.
const CURSOR_SETTLE: Duration = Duration::from_millis(1500);

/// Top left of the primary screen, below the top bar, in logical pixels.
fn default_position(app: &AppHandle) -> Option<(f64, f64)> {
    let monitor = app.primary_monitor().ok().flatten()?;
    let scale = monitor.scale_factor();
    let (x, y) = (f64::from(monitor.position().x) / scale, f64::from(monitor.position().y) / scale);
    let h = f64::from(monitor.size().height) / scale;
    Some((x + EDGE_GAP, y + (h * TOP_SHARE).round()))
}

/// A saved position is used only while its top left corner is on a screen.
fn on_a_screen(app: &AppHandle, (x, y): (f64, f64)) -> bool {
    app.available_monitors().unwrap_or_default().iter().any(|m| {
        let scale = m.scale_factor();
        let (mx, my) = (f64::from(m.position().x) / scale, f64::from(m.position().y) / scale);
        let (mw, mh) = (f64::from(m.size().width) / scale, f64::from(m.size().height) / scale);
        x >= mx && y >= my && x < mx + mw - 40.0 && y < my + mh - 40.0
    })
}

fn set_visible(app: &AppHandle, visible: bool, overlay: &AutoOverlay) -> Result<(), String> {
    match app.get_webview_window(LABEL) {
        Some(window) if visible => window.show().map_err(|e| e.to_string()),
        Some(window) => window.hide().map_err(|e| e.to_string()),
        None if visible => overlay.create(app),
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
    /// The cursor is free: the overlay is in front and takes clicks.
    cursor_mode: AtomicBool,
    /// Deadlock's window when the cursor mode began, to put it in front again afterwards.
    game_window: AtomicUsize,
    cursor_since: Mutex<Option<std::time::Instant>>,
    /// Settings folder, for the position the player left the overlay at.
    config_dir: PathBuf,
    position: Arc<Mutex<Option<(f64, f64)>>>,
    /// Counts moves, so only the last one of a drag is saved.
    moves: Arc<AtomicU64>,
}

impl AutoOverlay {
    pub fn new(enabled: bool, config_dir: PathBuf, position: Option<(f64, f64)>) -> Self {
        let auto = Self { config_dir, position: Arc::new(Mutex::new(position)), ..Self::default() };
        auto.enabled.store(enabled, Ordering::Relaxed);
        auto
    }

    fn create(&self, app: &AppHandle) -> Result<(), String> {
        let saved = *self.position.lock().unwrap_or_else(|e| e.into_inner());
        let (x, y) = saved
            .filter(|p| on_a_screen(app, *p))
            .or_else(|| default_position(app))
            .unwrap_or((100.0, 100.0));
        let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
            .title("Deadlock Stats – Overlay")
            .inner_size(WIDTH, 520.0)
            .min_inner_size(320.0, 24.0)
            .position(x, y)
            .decorations(false)
            .shadow(true)
            .skip_taskbar(true)
            .always_on_top(true)
            .focused(false)
            .focusable(false)
            .build()
            .map_err(|e| e.to_string())?;
        self.remember_moves(&window);
        Ok(())
    }

    /// Saves where the player drags the overlay, a second after the last move.
    fn remember_moves(&self, window: &WebviewWindow) {
        let moves = self.moves.clone();
        let config_dir = self.config_dir.clone();
        let remembered = self.position.clone();
        let handle = window.clone();
        window.on_window_event(move |event| {
            let WindowEvent::Moved(physical) = event else { return };
            let Ok(scale) = handle.scale_factor() else { return };
            let logical = physical.to_logical::<f64>(scale);
            let position = (logical.x.round(), logical.y.round());
            *remembered.lock().unwrap_or_else(|e| e.into_inner()) = Some(position);
            let this_move = moves.fetch_add(1, Ordering::Relaxed) + 1;
            let moves = moves.clone();
            let config_dir = config_dir.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(1)).await;
                if moves.load(Ordering::Relaxed) == this_move
                    && let Err(error) = crate::settings::update(&config_dir, |s| s.overlay_position = Some(position))
                {
                    crate::log_line(format_args!("[overlay] could not save the position: {error}"));
                }
            });
        });
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }

    fn wanted(&self) -> bool {
        self.by_match.load(Ordering::Relaxed) || self.by_hand.load(Ordering::Relaxed)
    }

    /// Visible now: during a match only while Deadlock is in front, or the overlay itself in
    /// the cursor mode.
    fn should_show(&self) -> bool {
        if !self.wanted() {
            return false;
        }
        if !self.in_match.load(Ordering::Relaxed) {
            return true;
        }
        match foreground::front() {
            None | Some(Front::Game(_)) => true,
            Some(Front::Own) => self.cursor_mode.load(Ordering::Relaxed),
            Some(Front::Other) => false,
        }
    }

    fn apply(&self, app: &AppHandle) {
        let _gate = self.gate.lock().unwrap_or_else(|e| e.into_inner());
        let show = self.should_show();
        match set_visible(app, show, self) {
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
        set_visible(app, true, self)?;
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
                "[overlay] on for the match (in front: {:?})",
                foreground::front()
            ));
            self.apply(app);
        } else if !in_match && was_in_match && self.by_match.swap(false, Ordering::Relaxed) {
            crate::log_line(format_args!("[overlay] off after the match"));
            self.apply(app);
        }
    }

    /// The fold hotkey: folds a visible overlay in or out; opens it when it is closed.
    pub fn on_fold_hotkey(&self, app: &AppHandle) {
        if app.get_webview_window(LABEL).is_none() {
            if let Err(error) = self.open_by_hand(app) {
                crate::log_line(format_args!("[overlay] could not open: {error}"));
            }
        } else if self.shown.load(Ordering::Relaxed) {
            let _ = app.emit_to(LABEL, "overlay-fold", ());
        }
    }

    /// The cursor hotkey: frees the cursor for the overlay, or gives it back to the game.
    pub fn on_cursor_hotkey(&self, app: &AppHandle) {
        if self.cursor_mode.load(Ordering::Relaxed) {
            self.end_cursor_mode(app, true);
            return;
        }
        if !self.shown.load(Ordering::Relaxed) {
            return;
        }
        let Some(Front::Game(game)) = foreground::front() else { return };
        let Some(window) = app.get_webview_window(LABEL) else { return };
        self.game_window.store(game, Ordering::Relaxed);
        *self.cursor_since.lock().unwrap_or_else(|e| e.into_inner()) = Some(std::time::Instant::now());
        self.cursor_mode.store(true, Ordering::Relaxed);
        let focused = window.set_focusable(true).and_then(|()| window.set_focus());
        if let Err(error) = focused {
            crate::log_line(format_args!("[overlay] could not take the cursor: {error}"));
            self.end_cursor_mode(app, false);
            return;
        }
        let _ = app.emit_to(LABEL, "overlay-cursor", true);
    }

    /// Ends the cursor mode; with `give_back`, Deadlock's window goes in front again.
    fn end_cursor_mode(&self, app: &AppHandle, give_back: bool) {
        if !self.cursor_mode.swap(false, Ordering::Relaxed) {
            return;
        }
        if let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.set_focusable(false);
            let _ = app.emit_to(LABEL, "overlay-cursor", false);
        }
        if give_back {
            foreground::bring_to_front(self.game_window.load(Ordering::Relaxed));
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
            // The player clicked into the game or switched to another program. Right after the
            // hotkey the game may still be in front for a moment.
            let settled = self.cursor_since.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|t| t.elapsed() > CURSOR_SETTLE);
            if self.cursor_mode.load(Ordering::Relaxed)
                && settled
                && let Some(Front::Game(_) | Front::Other) = foreground::front()
            {
                self.end_cursor_mode(&app, false);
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

    /// The window in front.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Front {
        /// Deadlock's game window (its handle).
        Game(usize),
        /// One of Deadlock Stats' own windows.
        Own,
        Other,
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn SetForegroundWindow(window: *mut c_void) -> i32;
        fn IsWindow(window: *mut c_void) -> i32;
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

    /// Puts a window in front again (Deadlock's, after the cursor mode). Only the window is
    /// activated, as a click on it would; the game process is not touched.
    pub fn bring_to_front(window: usize) {
        let window = window as *mut c_void;
        // SAFETY: IsWindow accepts any value; SetForegroundWindow only runs on a live window.
        unsafe {
            if !window.is_null() && IsWindow(window) != 0 {
                SetForegroundWindow(window);
            }
        }
    }

    /// Which window is in front. Deadlock's has the title "Deadlock"; a folder of the same
    /// name in Explorer (class CabinetWClass) does not count.
    pub fn front() -> Option<Front> {
        // SAFETY: no arguments; returns null when no window is in front.
        let window = unsafe { GetForegroundWindow() };
        if window.is_null() {
            return Some(Front::Other);
        }
        let mut process_id = 0u32;
        // SAFETY: the window handle came from Windows; the id is written to a local.
        unsafe { GetWindowThreadProcessId(window, &mut process_id) };
        // Deadlock Stats' own windows: reading their title would send a message to our own UI
        // thread and wait for it, so they are recognised by the process id alone.
        if process_id == std::process::id() {
            return Some(Front::Own);
        }
        if read(window, GetWindowTextW) != "Deadlock" || read(window, GetClassNameW) == "CabinetWClass" {
            return Some(Front::Other);
        }
        Some(Front::Game(window as usize))
    }
}

#[cfg(not(windows))]
mod foreground {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Front {
        Game(usize),
        Own,
        Other,
    }

    /// Not known on this system: the overlay simply stays visible.
    pub fn front() -> Option<Front> {
        None
    }

    pub fn bring_to_front(_window: usize) {}
}
