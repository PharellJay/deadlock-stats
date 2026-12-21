//! Clipboard text: read, write, clear, and save and put back whatever the clipboard holds.
//! Windows talks to user32 directly (Unicode text both ways, and every format for saving);
//! Linux uses wl-clipboard, xclip or xsel, whichever is installed; macOS pbcopy/pbpaste.

/// What the clipboard holds. `Other` is anything that is not text (an image, files).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Content {
    Empty,
    Text(String),
    Other,
}

pub use platform::{put_back, read, save, write, Saved};

/// Puts back what `read` returned earlier.
#[cfg_attr(windows, allow(dead_code))]
pub fn restore(content: &Content) -> std::io::Result<()> {
    match content {
        Content::Empty => platform::clear(),
        Content::Text(text) => write(text),
        Content::Other => Err(std::io::Error::other("only text can be put back on the clipboard")),
    }
}

#[cfg(windows)]
mod platform {
    use super::Content;
    use std::ffi::c_void;
    use std::io;
    use std::ptr::null_mut;

    type Handle = *mut c_void;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn OpenClipboard(owner: Handle) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn GetClipboardData(format: u32) -> Handle;
        fn SetClipboardData(format: u32, mem: Handle) -> Handle;
        fn IsClipboardFormatAvailable(format: u32) -> i32;
        fn CountClipboardFormats() -> i32;
        fn EnumClipboardFormats(format: u32) -> u32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GlobalAlloc(flags: u32, bytes: usize) -> Handle;
        fn GlobalLock(mem: Handle) -> *mut c_void;
        fn GlobalUnlock(mem: Handle) -> i32;
        fn GlobalFree(mem: Handle) -> Handle;
        fn GlobalSize(mem: Handle) -> usize;
    }

    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;

    /// The clipboard is open while this lives. Another program may hold it for a moment,
    /// so opening is retried for about half a second.
    struct Open;

    impl Open {
        fn new() -> io::Result<Self> {
            for _ in 0..25 {
                // SAFETY: no owner window; the clipboard is closed again in Drop.
                if unsafe { OpenClipboard(null_mut()) } != 0 {
                    return Ok(Open);
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            Err(io::Error::last_os_error())
        }
    }

    impl Drop for Open {
        fn drop(&mut self) {
            // SAFETY: only reached after OpenClipboard succeeded.
            unsafe { CloseClipboard() };
        }
    }

    pub fn read() -> io::Result<Content> {
        let _open = Open::new()?;
        // SAFETY: the clipboard is open; the handle is only used while it stays open, and
        // the locked memory is read within GlobalSize.
        unsafe {
            if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
                return Ok(if CountClipboardFormats() == 0 { Content::Empty } else { Content::Other });
            }
            let handle = GetClipboardData(CF_UNICODETEXT);
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            let ptr = GlobalLock(handle) as *const u16;
            if ptr.is_null() {
                return Err(io::Error::last_os_error());
            }
            let units = std::slice::from_raw_parts(ptr, GlobalSize(handle) / 2);
            let len = units.iter().position(|&u| u == 0).unwrap_or(units.len());
            let text = String::from_utf16_lossy(&units[..len]);
            GlobalUnlock(handle);
            Ok(Content::Text(text))
        }
    }

    pub fn write(text: &str) -> io::Result<()> {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let _open = Open::new()?;
        // SAFETY: the clipboard is open; the memory is filled while locked, and once
        // SetClipboardData succeeds it belongs to the system.
        unsafe {
            if EmptyClipboard() == 0 {
                return Err(io::Error::last_os_error());
            }
            let mem = GlobalAlloc(GMEM_MOVEABLE, wide.len() * 2);
            if mem.is_null() {
                return Err(io::Error::last_os_error());
            }
            let ptr = GlobalLock(mem) as *mut u16;
            if ptr.is_null() {
                let error = io::Error::last_os_error();
                GlobalFree(mem);
                return Err(error);
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
            GlobalUnlock(mem);
            if SetClipboardData(CF_UNICODETEXT, mem).is_null() {
                let error = io::Error::last_os_error();
                GlobalFree(mem);
                return Err(error);
            }
        }
        Ok(())
    }

    pub fn clear() -> io::Result<()> {
        let _open = Open::new()?;
        // SAFETY: the clipboard is open.
        if unsafe { EmptyClipboard() } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// Everything the clipboard held: each format with its bytes (empty when it was empty).
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct Saved(Vec<(u32, Vec<u8>)>);

    /// More is not saved (a huge image, say); the build is then not loaded.
    const MAX_SAVED: usize = 256 * 1024 * 1024;

    /// Formats whose data is not plain memory (bitmaps, metafiles, palettes and other GDI
    /// objects, owner-drawn and private data). Windows makes the bitmap and metafile formats
    /// again from the DIB and text formats that are saved.
    fn handle_format(format: u32) -> bool {
        matches!(format, 2 | 3 | 9 | 14 | 0x80 | 0x82 | 0x83 | 0x8E) || (0x200..=0x3FF).contains(&format)
    }

    pub fn save() -> io::Result<Saved> {
        let _open = Open::new()?;
        let mut formats = Vec::new();
        let mut total = 0usize;
        // SAFETY: the clipboard is open; each handle is read within GlobalSize while locked.
        unsafe {
            let mut format = EnumClipboardFormats(0);
            while format != 0 {
                if !handle_format(format) {
                    let handle = GetClipboardData(format);
                    if !handle.is_null() {
                        let size = GlobalSize(handle);
                        let ptr = GlobalLock(handle) as *const u8;
                        if !ptr.is_null() {
                            total += size;
                            if total > MAX_SAVED {
                                GlobalUnlock(handle);
                                return Err(io::Error::other("the clipboard holds too much to put back"));
                            }
                            formats.push((format, std::slice::from_raw_parts(ptr, size).to_vec()));
                            GlobalUnlock(handle);
                        }
                    }
                }
                format = EnumClipboardFormats(format);
            }
            if formats.is_empty() && CountClipboardFormats() > 0 {
                return Err(io::Error::other("the clipboard holds something Deadlock Stats cannot put back"));
            }
        }
        Ok(Saved(formats))
    }

    pub fn put_back(saved: &Saved) -> io::Result<()> {
        let _open = Open::new()?;
        // SAFETY: the clipboard is open; each block is filled while locked, and belongs to the
        // system once SetClipboardData succeeds.
        unsafe {
            if EmptyClipboard() == 0 {
                return Err(io::Error::last_os_error());
            }
            for (format, bytes) in &saved.0 {
                let mem = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
                if mem.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let ptr = GlobalLock(mem) as *mut u8;
                if ptr.is_null() {
                    GlobalFree(mem);
                    return Err(io::Error::last_os_error());
                }
                std::ptr::copy_nonoverlapping(bytes.as_ptr(), ptr, bytes.len());
                GlobalUnlock(mem);
                if SetClipboardData(*format, mem).is_null() {
                    GlobalFree(mem);
                }
            }
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod platform {
    use super::Content;
    use std::io::{self, Write};
    use std::process::{Command, Stdio};

    fn run(program: &str, args: &[&str], input: Option<&str>) -> io::Result<Vec<u8>> {
        let mut child = Command::new(program)
            .args(args)
            .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        if let Some(text) = input {
            child.stdin.take().expect("stdin is piped").write_all(text.as_bytes())?;
        }
        let output = child.wait_with_output()?;
        if output.status.success() {
            Ok(output.stdout)
        } else {
            Err(io::Error::other(format!("{program} exited with {}", output.status)))
        }
    }

    /// The first tool that is installed; NotFound moves on to the next one.
    fn first<T>(tries: Vec<Box<dyn Fn() -> io::Result<T> + '_>>) -> io::Result<T> {
        let mut last = io::Error::other("no clipboard tool found: install wl-clipboard, xclip or xsel");
        for attempt in tries {
            match attempt() {
                Ok(value) => return Ok(value),
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => last = e,
            }
        }
        Err(last)
    }

    fn wayland() -> bool {
        cfg!(target_os = "linux") && std::env::var_os("WAYLAND_DISPLAY").is_some()
    }

    fn is_text_type(t: &str) -> bool {
        let t = t.trim();
        t.starts_with("text/plain") || matches!(t, "UTF8_STRING" | "STRING" | "TEXT")
    }

    fn from_types(types: io::Result<Vec<u8>>, text: impl Fn() -> io::Result<Vec<u8>>) -> io::Result<Content> {
        let types = match types {
            Ok(types) => String::from_utf8_lossy(&types).into_owned(),
            // Both tools fail when nothing was ever copied.
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Ok(Content::Empty),
            Err(e) => return Err(e),
        };
        if types.trim().is_empty() {
            Ok(Content::Empty)
        } else if types.lines().any(is_text_type) {
            Ok(Content::Text(String::from_utf8_lossy(&text()?).into_owned()))
        } else {
            Ok(Content::Other)
        }
    }

    pub fn read() -> io::Result<Content> {
        if cfg!(target_os = "macos") {
            let text = String::from_utf8_lossy(&run("pbpaste", &[], None)?).into_owned();
            return Ok(if text.is_empty() { Content::Empty } else { Content::Text(text) });
        }
        let mut tries: Vec<Box<dyn Fn() -> io::Result<Content>>> = Vec::new();
        if wayland() {
            tries.push(Box::new(|| {
                from_types(run("wl-paste", &["--list-types"], None), || run("wl-paste", &["--no-newline"], None))
            }));
        }
        tries.push(Box::new(|| {
            from_types(run("xclip", &["-selection", "clipboard", "-t", "TARGETS", "-o"], None), || {
                run("xclip", &["-selection", "clipboard", "-o"], None)
            })
        }));
        // xsel cannot list types: whatever it gives is taken as text.
        tries.push(Box::new(|| {
            let text = String::from_utf8_lossy(&run("xsel", &["--clipboard", "--output"], None)?).into_owned();
            Ok(if text.is_empty() { Content::Empty } else { Content::Text(text) })
        }));
        first(tries)
    }

    pub fn write(text: &str) -> io::Result<()> {
        if cfg!(target_os = "macos") {
            return run("pbcopy", &[], Some(text)).map(|_| ());
        }
        let mut tries: Vec<Box<dyn Fn() -> io::Result<()> + '_>> = Vec::new();
        if wayland() {
            tries.push(Box::new(|| run("wl-copy", &[], Some(text)).map(|_| ())));
        }
        tries.push(Box::new(|| run("xclip", &["-selection", "clipboard"], Some(text)).map(|_| ())));
        tries.push(Box::new(|| run("xsel", &["--clipboard", "--input"], Some(text)).map(|_| ())));
        first(tries)
    }

    /// Only text can be saved here.
    pub type Saved = Content;

    pub fn save() -> io::Result<Saved> {
        match read()? {
            Content::Other => Err(io::Error::other("the clipboard holds no text, and only text can be put back")),
            content => Ok(content),
        }
    }

    pub fn put_back(saved: &Saved) -> io::Result<()> {
        super::restore(saved)
    }

    pub fn clear() -> io::Result<()> {
        if cfg!(target_os = "macos") || !wayland() {
            return write("");
        }
        first(vec![Box::new(|| run("wl-copy", &["--clear"], None).map(|_| ())), Box::new(|| write(""))])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Touches the real clipboard, so it only runs on request: `cargo test -- --ignored`.
    /// It puts the clipboard back the way the build loader does.
    #[test]
    #[ignore]
    fn round_trip_and_restore() {
        let before = read().unwrap();
        if before == Content::Other {
            return;
        }
        let text = "Deadlock Stats clipboard test: äöü ✓ 漢字";
        write(text).unwrap();
        assert_eq!(read().unwrap(), Content::Text(text.into()));
        restore(&Content::Empty).unwrap();
        assert_eq!(read().unwrap(), Content::Empty);
        restore(&before).unwrap();
        assert_eq!(read().unwrap(), before);
    }

    /// Saves the clipboard, whatever it holds, and puts it back: `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn save_and_put_back() {
        let saved = save().unwrap();
        let before = read().unwrap();
        write("Deadlock Stats clipboard test").unwrap();
        put_back(&saved).unwrap();
        assert_eq!(read().unwrap(), before);
    }
}
