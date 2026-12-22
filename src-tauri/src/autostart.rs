//! Start Deadlock Stats when the user signs in. Windows: a value under
//! HKCU\Software\Microsoft\Windows\CurrentVersion\Run; Linux: ~/.config/autostart/statlock.desktop;
//! macOS: ~/Library/LaunchAgents/dev.local.statlock.plist. Started that way, Deadlock Stats gets the
//! argument `--autostart` and opens minimized.

use std::io;
use std::path::PathBuf;

pub const ARG: &str = "--autostart";

/// The program to start: the running executable (on Linux the AppImage, when it runs as one).
fn program() -> io::Result<PathBuf> {
    if cfg!(target_os = "linux")
        && let Some(image) = std::env::var_os("APPIMAGE")
    {
        return Ok(PathBuf::from(image));
    }
    std::env::current_exe()
}

/// Deadlock Stats was started by the system at sign-in.
pub fn started_by_system() -> bool {
    std::env::args().any(|a| a == ARG)
}

#[cfg(windows)]
pub use platform::registry_string;
pub use platform::{is_enabled, set_enabled};

#[cfg(windows)]
mod platform {
    use super::{ARG, program};
    use std::ffi::c_void;
    use std::io;

    type Hkey = *mut c_void;

    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn RegSetKeyValueW(key: Hkey, sub: *const u16, name: *const u16, kind: u32, data: *const c_void, len: u32) -> i32;
        fn RegDeleteKeyValueW(key: Hkey, sub: *const u16, name: *const u16) -> i32;
        fn RegGetValueW(key: Hkey, sub: *const u16, name: *const u16, flags: u32, kind: *mut u32, data: *mut c_void, len: *mut u32) -> i32;
    }

    // HKEY_CURRENT_USER is the sign-extended 0x80000001.
    fn hkcu() -> Hkey {
        (0x8000_0001u32 as i32 as isize) as Hkey
    }
    const REG_SZ: u32 = 1;
    const RRF_RT_REG_SZ: u32 = 2;
    const ERROR_FILE_NOT_FOUND: i32 = 2;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

    /// Statlock until the rename; the installer hook (`windows/hooks.nsh`) carries an old entry over.
    const NAME: &str = "Deadlock Stats";

    fn command() -> io::Result<String> {
        Ok(format!("\"{}\" {ARG}", program()?.display()))
    }

    /// A text value under HKEY_CURRENT_USER.
    pub fn registry_string(key: &str, name: &str) -> Option<String> {
        let (key, name) = (wide(key), wide(name));
        let mut buf = vec![0u16; 2048];
        let mut len = (buf.len() * 2) as u32;
        // SAFETY: the buffer is len bytes long; the strings are NUL-terminated.
        let status = unsafe {
            RegGetValueW(hkcu(), key.as_ptr(), name.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr().cast(), &mut len)
        };
        if status != 0 {
            return None;
        }
        let units = &buf[..(len as usize / 2)];
        let end = units.iter().position(|&u| u == 0).unwrap_or(units.len());
        Some(String::from_utf16_lossy(&units[..end]))
    }

    /// On, and pointing at this copy of Deadlock Stats.
    pub fn is_enabled() -> bool {
        registry_string(RUN_KEY, NAME).is_some_and(|value| command().is_ok_and(|c| c == value))
    }

    pub fn set_enabled(on: bool) -> io::Result<()> {
        let (key, name) = (wide(RUN_KEY), wide(NAME));
        // SAFETY: all strings are NUL-terminated; the data is the value's bytes with its NUL.
        let status = unsafe {
            if on {
                let value = wide(&command()?);
                RegSetKeyValueW(hkcu(), key.as_ptr(), name.as_ptr(), REG_SZ, value.as_ptr().cast(), (value.len() * 2) as u32)
            } else {
                match RegDeleteKeyValueW(hkcu(), key.as_ptr(), name.as_ptr()) {
                    ERROR_FILE_NOT_FOUND => 0,
                    other => other,
                }
            }
        };
        if status == 0 { Ok(()) } else { Err(io::Error::from_raw_os_error(status)) }
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{ARG, program};
    use std::io;
    use std::path::PathBuf;

    fn home() -> io::Result<PathBuf> {
        std::env::var_os("HOME").map(PathBuf::from).ok_or_else(|| io::Error::other("HOME is not set"))
    }

    fn entry() -> io::Result<PathBuf> {
        if cfg!(target_os = "macos") {
            return Ok(home()?.join("Library/LaunchAgents/dev.local.statlock.plist"));
        }
        let config = match std::env::var_os("XDG_CONFIG_HOME") {
            Some(dir) if !dir.is_empty() => PathBuf::from(dir),
            _ => home()?.join(".config"),
        };
        Ok(config.join("autostart/statlock.desktop"))
    }

    fn content() -> io::Result<String> {
        let program = program()?.display().to_string();
        if cfg!(target_os = "macos") {
            let escaped = program.replace('&', "&amp;").replace('<', "&lt;");
            return Ok(format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
                 <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
                 <plist version=\"1.0\"><dict>\n\
                 <key>Label</key><string>dev.local.statlock</string>\n\
                 <key>ProgramArguments</key><array><string>{escaped}</string><string>{ARG}</string></array>\n\
                 <key>RunAtLoad</key><true/>\n\
                 </dict></plist>\n"
            ));
        }
        let quoted = program.replace('\\', "\\\\").replace('"', "\\\"");
        Ok(format!(
            "[Desktop Entry]\nType=Application\nName=Deadlock Stats\nExec=\"{quoted}\" {ARG}\nX-GNOME-Autostart-enabled=true\nTerminal=false\n"
        ))
    }

    /// On, and pointing at this copy of Deadlock Stats.
    pub fn is_enabled() -> bool {
        match (entry(), content()) {
            (Ok(path), Ok(expected)) => std::fs::read_to_string(path).is_ok_and(|c| c == expected),
            _ => false,
        }
    }

    pub fn set_enabled(on: bool) -> io::Result<()> {
        let path = entry()?;
        if on {
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir)?;
            }
            std::fs::write(&path, content()?)
        } else {
            match std::fs::remove_file(&path) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
                other => other,
            }
        }
    }
}
