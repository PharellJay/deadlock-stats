//! The system's own dialogs for choosing a video or a folder, and showing a file in its folder.

use std::path::{Path, PathBuf};

/// Asks for a video (or a folder). None when the user cancelled. Blocks until the dialog closes.
#[cfg(windows)]
pub fn ask(owner: isize, folder: bool) -> Result<Option<PathBuf>, String> {
    use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize};
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, FileOpenDialog, IFileOpenDialog, SIGDN_FILESYSPATH};
    use windows::core::{HRESULT, w};
    let show = move || -> windows::core::Result<PathBuf> {
        // SAFETY: calls on a dialog created here; the returned string is freed after it is copied.
        unsafe {
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            let options = dialog.GetOptions()? | FOS_FORCEFILESYSTEM;
            if folder {
                dialog.SetOptions(options | FOS_PICKFOLDERS)?;
            } else {
                dialog.SetOptions(options | FOS_FILEMUSTEXIST)?;
                dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: w!("MP4 videos"), pszSpec: w!("*.mp4;*.m4v;*.mov") }])?;
            }
            dialog.Show(Some(HWND(owner as *mut _)))?;
            let name = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = PathBuf::from(name.to_hstring().to_os_string());
            CoTaskMemFree(Some(name.0.cast()));
            Ok(path)
        }
    };
    // A thread of its own: the dialog needs another kind of thread than the app's workers are.
    let answer = std::thread::spawn(move || {
        // SAFETY: balanced below on the same thread.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let answer = show();
            CoUninitialize();
            answer
        }
    })
    .join()
    .map_err(|_| "the dialog did not open")?;
    match answer {
        Ok(path) => Ok(Some(path)),
        Err(e) if e.code() == HRESULT::from_win32(ERROR_CANCELLED.0) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(not(windows))]
pub fn ask(_owner: isize, folder: bool) -> Result<Option<PathBuf>, String> {
    use std::process::Command;
    let zenity: &[&str] = if folder { &["--file-selection", "--directory"] } else { &["--file-selection", "--file-filter=*.mp4 *.m4v *.mov"] };
    let kdialog: &[&str] = if folder { &["--getexistingdirectory", "."] } else { &["--getopenfilename", ".", "*.mp4 *.m4v *.mov"] };
    let out = Command::new("zenity").args(zenity).output().or_else(|_| Command::new("kdialog").args(kdialog).output());
    let out = out.map_err(|_| "Choosing files needs zenity or kdialog")?;
    let path = String::from_utf8_lossy(&out.stdout).trim_end_matches('\n').to_string();
    Ok((out.status.success() && !path.is_empty()).then(|| PathBuf::from(path)))
}

/// Opens the folder with the file selected.
#[cfg(windows)]
pub fn reveal(file: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    // Explorer reads its command line itself; a path cannot contain a quote.
    crate::start(std::process::Command::new("explorer").raw_arg(format!("/select,\"{}\"", file.display()))).map_err(|e| e.to_string())
}

/// Opens the file in the system's own player.
#[cfg(windows)]
pub fn open(file: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    crate::start(std::process::Command::new("explorer").raw_arg(format!("\"{}\"", file.display()))).map_err(|e| e.to_string())
}

#[cfg(not(windows))]
pub fn reveal(file: &Path) -> Result<(), String> {
    open(file.parent().unwrap_or(file))
}

/// Opens the file in the system's own player.
#[cfg(not(windows))]
pub fn open(file: &Path) -> Result<(), String> {
    crate::start(std::process::Command::new("xdg-open").arg(file)).map_err(|e| e.to_string())
}
