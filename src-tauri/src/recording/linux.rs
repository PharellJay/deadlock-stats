//! Recording on Linux: `gpu-screen-recorder`, which the user installs, does the work on the graphics
//! card. On X11 it gets the game's window. On Wayland no program can pick a window by itself:
//! the desktop asks the user once which one to share and remembers it.
//!
//! Not tried on a real Linux machine yet.

use super::{Options, Sound, Summary};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const PROGRAM: &str = "gpu-screen-recorder";
const MISSING: &str = "Recording on Linux needs gpu-screen-recorder. Install it from your distribution or Flathub.";

fn output(program: &str, arguments: &[&str]) -> Option<String> {
    let out = Command::new(program).args(arguments).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The id in "_NET_ACTIVE_WINDOW(WINDOW): window id # 0x3a00007".
fn window_id(line: &str) -> Option<&str> {
    line.rsplit("# ").next().map(|id| id.trim().trim_end_matches(',')).filter(|id| id.starts_with("0x") && *id != "0x0")
}

/// The game's window on X11, if it is in front.
fn x11_window() -> Option<String> {
    let active = output("xprop", &["-root", "_NET_ACTIVE_WINDOW"])?;
    let id = window_id(&active)?.to_string();
    output("xprop", &["-id", &id, "WM_NAME"])?.contains("= \"Deadlock\"").then_some(id)
}

/// The game among the programs that play sound, by the name PipeWire has for it.
fn game_sound(list: &str) -> Option<&str> {
    list.lines().map(str::trim).find(|name| name.to_lowercase().contains("deadlock"))
}

fn arguments(options: &Options, path: &Path, window: &str, token: &Path, game: Option<&str>) -> Vec<String> {
    let mut a: Vec<String> = ["-w", window, "-f", &options.fps.to_string(), "-k", "h264", "-ac", "aac", "-bm", "cbr"].map(String::from).into();
    a.extend(["-q".into(), (options.mbit * 1000).to_string(), "-keyint".into(), "2".into(), "-c".into(), "mp4".into()]);
    if window == "portal" {
        a.extend(["-restore-portal-session".into(), "yes".into(), "-portal-session-token-filepath".into(), token.display().to_string()]);
    }
    if let Some(h) = options.max_height {
        // The program keeps the shape; the width only has to be large enough.
        a.extend(["-s".into(), format!("{}x{h}", h * 4)]);
    }
    let sound = match options.sound {
        Sound::Game => game.map(|name| format!("app:{name}")),
        Sound::Everything => Some("default_output".into()),
        Sound::Off => None,
    };
    let sources: Vec<String> = sound.into_iter().chain(options.microphone.then(|| "default_input".into())).collect();
    if !sources.is_empty() {
        a.extend(["-a".into(), sources.join("|")]);
    }
    a.extend(["-o".into(), path.display().to_string()]);
    a
}

/// Asks the program to finish the file; only a program that ignores that is ended hard.
fn finish(child: &mut Child) {
    let _ = Command::new("kill").args(["-INT", &child.id().to_string()]).status();
    let asked = Instant::now();
    while asked.elapsed() < Duration::from_secs(30) {
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Same contract as on Windows; there is no window handle or process id to pass.
pub fn record(path: &Path, options: &Options, _window: isize, _process_id: u32, stop: &AtomicBool, started: impl FnOnce(Instant)) -> Result<Summary, String> {
    output(PROGRAM, &["--version"]).ok_or(MISSING)?;
    let wayland = std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland") || std::env::var_os("WAYLAND_DISPLAY").is_some();
    let window = if wayland { "portal".to_string() } else { x11_window().ok_or("Deadlock's window was not found. On X11 this needs xprop.")? };
    let playing = if options.sound == Sound::Game { output(PROGRAM, &["--list-application-audio"]) } else { None };
    let game = playing.as_deref().and_then(game_sound);
    let token = path.with_file_name(".window-choice");
    let mut child = Command::new(PROGRAM)
        .args(arguments(options, path, &window, &token, game))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    // The video starts when the first bytes are there: the user may have to pick the window first.
    let mut begin = None;
    let mut started = Some(started);
    while !stop.load(Ordering::Relaxed) {
        if let Ok(Some(status)) = child.try_wait() {
            if begin.is_some() && status.success() {
                break;
            }
            return Err(format!("{PROGRAM} ended: {status}"));
        }
        if begin.is_none() && std::fs::metadata(path).is_ok_and(|m| m.len() > 0) {
            let now = Instant::now();
            begin = Some(now);
            if let Some(started) = started.take() {
                started(now);
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    finish(&mut child);
    let sound = match (options.sound, game) {
        (Sound::Game, None) => "the game was not found among the programs with sound".to_string(),
        (sound, _) => format!("{sound:?}"),
    };
    Ok(Summary { seconds: begin.map_or(0.0, |b| b.elapsed().as_secs_f64()), sound, ..Default::default() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_game_and_builds_the_call() {
        assert_eq!(window_id("_NET_ACTIVE_WINDOW(WINDOW): window id # 0x3a00007\n"), Some("0x3a00007"));
        assert_eq!(window_id("_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0"), None);
        assert_eq!(game_sound("Firefox\n  deadlock.exe\nDiscord"), Some("deadlock.exe"));
        let options = Options { max_height: Some(720), fps: 60, mbit: 12, sound: Sound::Game, microphone: true };
        let call = arguments(&options, Path::new("/v/m.mp4"), "portal", Path::new("/v/t"), Some("deadlock.exe")).join(" ");
        assert!(call.starts_with("-w portal -f 60 -k h264"), "{call}");
        assert!(call.contains("-q 12000") && call.contains("-a app:deadlock.exe|default_input") && call.ends_with("-o /v/m.mp4"), "{call}");
        // Without the game's name nothing else is recorded in its place.
        let quiet = arguments(&Options { microphone: false, ..options }, Path::new("m"), "0x1", Path::new("t"), None);
        assert!(!quiet.contains(&"-a".to_string()));
    }
}
