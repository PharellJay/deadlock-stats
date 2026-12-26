//! The main window while the player does not need it (Windows only). With "Keep running when closed"
//! on, closing hides it, and a tray icon opens it again or quits. When a match starts, it comes up
//! on the Live page without taking focus, so the game keeps its frame rate and keyboard, and only
//! where it does not cover Deadlock: with a single screen it stays behind the game.

#[cfg(windows)]
pub use platform::{hide, is_on, match_started, set};

#[cfg(windows)]
mod platform {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::{AppHandle, Manager};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{MONITOR_DEFAULTTONEAREST, MonitorFromWindow};
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, GetClassNameW, GetForegroundWindow, HWND_BOTTOM, HWND_NOTOPMOST, HWND_TOPMOST, IsIconic, IsWindowVisible,
        SW_HIDE, SW_SHOWNA, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, SetWindowPos, ShowWindow,
    };
    use windows::core::{PCWSTR, w};

    use crate::log_line;

    const TRAY: &str = "main";

    /// Whether closing only hides the window. The tray icon decides: without it there would be no way back.
    pub fn is_on(app: &AppHandle) -> bool {
        app.tray_by_id(TRAY).is_some()
    }

    /// Adds or removes the tray icon.
    pub fn set(app: &AppHandle, on: bool) -> Result<(), String> {
        if on == is_on(app) {
            return Ok(());
        }
        if !on {
            app.remove_tray_by_id(TRAY);
            return Ok(());
        }
        add_tray(app).map_err(|e| e.to_string())
    }

    fn add_tray(app: &AppHandle) -> tauri::Result<()> {
        let menu = Menu::with_items(
            app,
            &[&MenuItem::with_id(app, "open", "Open", true, None::<&str>)?, &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?],
        )?;
        let mut tray = TrayIconBuilder::with_id(TRAY)
            .tooltip("Deadlock Stats")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "open" => open(app),
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                    open(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            tray = tray.icon(icon.clone());
        }
        tray.build(app)?;
        Ok(())
    }

    fn main_window(app: &AppHandle) -> Option<HWND> {
        app.get_webview_window("main")?.hwnd().ok()
    }

    fn open(app: &AppHandle) {
        if let Some(window) = main_window(app) {
            crate::instance::to_front(window);
        }
    }

    // Shown and hidden past Tauri, which remembers what it did last and would skip a second time.
    pub fn hide(app: &AppHandle) {
        if let Some(window) = main_window(app) {
            // SAFETY: a plain call; a window that is gone makes it fail.
            let _ = unsafe { ShowWindow(window, SW_HIDE) };
        }
    }

    /// Deadlock's window, also while another one is in front. A folder of that name does not count.
    fn game_window() -> Option<HWND> {
        let mut last = None;
        loop {
            // SAFETY: the title is a constant; the buffer is valid for its length.
            let window = unsafe { FindWindowExW(None, last, PCWSTR::null(), w!("Deadlock")) }.ok()?;
            let mut class = [0u16; 32];
            let len = unsafe { GetClassNameW(window, &mut class) };
            if String::from_utf16_lossy(&class[..len.max(0) as usize]) != "CabinetWClass" {
                return Some(window);
            }
            last = Some(window);
        }
    }

    /// Brings the window up for a match that starts.
    pub fn match_started(app: &AppHandle) {
        let Some(window) = main_window(app) else { return };
        let stay = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
        // SAFETY: plain calls on our own window and on Deadlock's position; none reaches into the game.
        let result = unsafe {
            let monitor = |w| MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST);
            let hidden = !IsWindowVisible(window).as_bool();
            if GetForegroundWindow() == window {
                "already in front"
            } else if game_window().is_none_or(|game| monitor(game) == monitor(window)) {
                if hidden {
                    let _ = SetWindowPos(window, Some(HWND_BOTTOM), 0, 0, 0, 0, stay | SWP_SHOWWINDOW);
                }
                "behind Deadlock"
            } else {
                if IsIconic(window).as_bool() {
                    let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
                } else if hidden {
                    let _ = ShowWindow(window, SW_SHOWNA);
                }
                // Above the other windows once, without staying there.
                let _ = SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0, stay);
                let _ = SetWindowPos(window, Some(HWND_NOTOPMOST), 0, 0, 0, 0, stay);
                "up on the other screen"
            }
        };
        log_line(format_args!("[app] window at the match start -> {result}"));
    }
}
