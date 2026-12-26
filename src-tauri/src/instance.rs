//! One Deadlock Stats at a time (Windows). The running app owns a named event. A second start sets
//! it, waits until the first has answered by bringing its window to the front, and ends. A first app
//! that is closing no longer answers, so the second waits until it is gone and starts normally.

#[cfg(windows)]
pub use platform::{Instance, claim, to_front};

#[cfg(windows)]
mod platform {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};
    use windows::Win32::Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE, HWND, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{CreateEventW, INFINITE, ResetEvent, SetEvent, WaitForSingleObject};
    use windows::Win32::UI::WindowsAndMessaging::{
        ASFW_ANY, AllowSetForegroundWindow, IsIconic, IsWindowVisible, SW_RESTORE, SW_SHOW, SetForegroundWindow, ShowWindow,
    };
    use windows::core::HSTRING;

    /// A development build runs next to the installed app.
    const NAME: &str =
        if cfg!(debug_assertions) { r"Local\io.github.deadlock-stats.dev" } else { r"Local\io.github.deadlock-stats" };
    /// Closing can take a while: the app completes a running recording first.
    const PATIENCE: Duration = Duration::from_secs(20);
    const LOOK_EVERY: Duration = Duration::from_millis(50);

    struct Event(HANDLE);

    // SAFETY: event handles may be used and closed from any thread.
    unsafe impl Send for Event {}
    unsafe impl Sync for Event {}

    impl Event {
        /// The event, and whether another process already had it.
        fn open(name: &str) -> windows::core::Result<(Self, bool)> {
            // SAFETY: the name outlives the call; the handle is closed on drop.
            unsafe {
                let handle = CreateEventW(None, true, false, &HSTRING::from(name))?;
                let existed = GetLastError() == ERROR_ALREADY_EXISTS;
                Ok((Self(handle), existed))
            }
        }

        fn is_set(&self, wait_ms: u32) -> bool {
            // SAFETY: the handle is open as long as self.
            unsafe { WaitForSingleObject(self.0, wait_ms) == WAIT_OBJECT_0 }
        }
    }

    impl Drop for Event {
        fn drop(&mut self) {
            // SAFETY: opened in `open`, closed once.
            let _ = unsafe { CloseHandle(self.0) };
        }
    }

    /// Held by the running app.
    #[derive(Clone)]
    pub struct Instance {
        event: Arc<Event>,
        closing: Arc<AtomicBool>,
    }

    impl Instance {
        /// Runs `on_second_start` whenever the app is started again.
        pub fn listen(&self, on_second_start: impl Fn() + Send + 'static) -> std::io::Result<()> {
            let me = self.clone();
            std::thread::Builder::new().name("instance".into()).spawn(move || {
                while me.event.is_set(INFINITE) && !me.closing.load(Ordering::Acquire) {
                    on_second_start();
                    // SAFETY: the handle is open as long as `me`.
                    let _ = unsafe { ResetEvent(me.event.0) };
                }
            })?;
            Ok(())
        }

        /// From here on a second start waits for this app to end instead of ending itself.
        pub fn close(&self) {
            self.closing.store(true, Ordering::Release);
        }
    }

    /// `None`: Deadlock Stats already runs and this start is done. A start at sign-in (`quiet`)
    /// leaves the running window where it is.
    pub fn claim(quiet: bool) -> Option<Instance> {
        claim_named(NAME, quiet, PATIENCE)
    }

    fn claim_named(name: &str, quiet: bool, patience: Duration) -> Option<Instance> {
        let since = Instant::now();
        loop {
            let (event, existed) = match Event::open(name) {
                Ok(opened) => opened,
                Err(e) => {
                    // Without the event the app still has to start.
                    crate::log_line(format_args!("[app] could not look for a running Deadlock Stats -> {e}"));
                    return Some(Instance { event: Arc::new(Event(HANDLE::default())), closing: Arc::default() });
                }
            };
            // An app that does not answer must not keep the user from starting a new one.
            if !existed || since.elapsed() > patience {
                return Some(Instance { event: Arc::new(event), closing: Arc::default() });
            }
            if quiet {
                return None;
            }
            // SAFETY: plain calls; the handle is open. This process was started by the user, so it
            // may pass on the right to come to the front.
            unsafe {
                let _ = AllowSetForegroundWindow(ASFW_ANY);
                let _ = SetEvent(event.0);
            }
            std::thread::sleep(LOOK_EVERY);
            if !event.is_set(0) {
                return None;
            }
            // Closing its handle here lets the event go away together with the first app.
        }
    }

    /// Tauri's `set_focus` presses Alt when Windows refuses; this never touches the keyboard.
    pub fn to_front(window: HWND) {
        // SAFETY: plain calls; a window that is gone makes them fail.
        unsafe {
            if IsIconic(window).as_bool() {
                let _ = ShowWindow(window, SW_RESTORE);
            } else if !IsWindowVisible(window).as_bool() {
                // Closed into the tray (`background`).
                let _ = ShowWindow(window, SW_SHOW);
            }
            let _ = SetForegroundWindow(window);
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::atomic::AtomicU32;

        fn name(test: &str) -> String {
            format!(r"Local\deadlock-stats-test-{test}-{}", std::process::id())
        }

        #[test]
        fn a_second_start_calls_the_first_and_ends() {
            let name = name("second");
            let first = claim_named(&name, false, PATIENCE).expect("nothing runs yet");
            let calls = Arc::new(AtomicU32::new(0));
            let seen = calls.clone();
            let count = move || {
                seen.fetch_add(1, Ordering::SeqCst);
            };
            first.listen(count).unwrap();
            assert!(claim_named(&name, false, PATIENCE).is_none());
            assert!(claim_named(&name, false, PATIENCE).is_none());
            assert_eq!(calls.load(Ordering::SeqCst), 2);
            assert!(claim_named(&name, true, PATIENCE).is_none());
            assert_eq!(calls.load(Ordering::SeqCst), 2, "a start at sign-in stays quiet");
        }

        #[test]
        fn a_second_start_waits_for_a_closing_app() {
            let name = name("closing");
            let first = claim_named(&name, false, PATIENCE).expect("nothing runs yet");
            first.close();
            let gone = Arc::new(AtomicBool::new(false));
            let set_gone = gone.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(300));
                set_gone.store(true, Ordering::SeqCst);
                drop(first);
            });
            assert!(claim_named(&name, false, PATIENCE).is_some());
            assert!(gone.load(Ordering::SeqCst), "it started while the first was still there");
        }

        #[test]
        fn an_app_that_hangs_does_not_block_forever() {
            let name = name("hangs");
            let _first = claim_named(&name, false, PATIENCE).expect("nothing runs yet");
            assert!(claim_named(&name, false, Duration::from_millis(200)).is_some());
        }
    }
}
