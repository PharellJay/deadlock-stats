pub mod api;
pub mod log;
pub mod matches;
pub mod roster;
pub mod settings;
pub mod steam;

use api::{ApiClient, ApiError};
use log::state::GameState;
use log::watcher::EndedMatch;
use matches::{LocalMatch, LocalMatches};
use roster::{LiveRoster, RosterService};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::{Mutex, RwLock};

/// Writes a diagnostic line to stderr. Unlike `eprintln!` it never panics, which matters
/// when stderr is a closed pipe (app outliving the terminal that started it).
pub fn log_line(args: std::fmt::Arguments<'_>) {
    use std::io::Write;
    let _ = writeln!(std::io::stderr(), "{args}");
}

/// `force_refetch` is limited to 1 request per hour per IP (10 per hour for everyone).
const FORCE_REFETCH_EVERY: Duration = Duration::from_secs(3600);

pub struct AppState {
    api: Arc<ApiClient>,
    roster: Arc<RosterService>,
    local_matches: Arc<LocalMatches>,
    report_matches: Arc<AtomicBool>,
    last_force_refetch: Mutex<Option<Instant>>,
    game_path: Arc<RwLock<Option<PathBuf>>>,
    game_state: Arc<RwLock<GameState>>,
    config_dir: PathBuf,
}

#[tauri::command]
async fn api_get(state: State<'_, AppState>, path: String) -> Result<serde_json::Value, ApiError> {
    state.api.get_json(&path).await.map(|body| (*body).clone())
}

#[tauri::command]
async fn get_game_state(state: State<'_, AppState>) -> Result<GameState, ()> {
    Ok(state.game_state.read().await.clone())
}

#[tauri::command]
async fn get_live_roster(state: State<'_, AppState>) -> Result<LiveRoster, ()> {
    Ok(state.roster.live().await)
}

#[tauri::command]
async fn refresh_live_roster(state: State<'_, AppState>) -> Result<(), ()> {
    state.roster.request_refresh().await;
    Ok(())
}

#[tauri::command]
async fn local_matches(state: State<'_, AppState>) -> Result<Vec<LocalMatch>, ()> {
    Ok(state.local_matches.list().await)
}

/// Asks deadlock-api.com to fetch the player's history from Steam again, at most once an
/// hour. Later plain `match-history` requests get the fresh answer from the cache.
#[tauri::command]
async fn refetch_history(state: State<'_, AppState>, account_id: u32) -> Result<serde_json::Value, ApiError> {
    {
        let mut last = state.last_force_refetch.lock().await;
        if let Some(at) = *last
            && at.elapsed() < FORCE_REFETCH_EVERY
        {
            return Err(ApiError {
                status: Some(429),
                message: "Steam sync is only possible once per hour".into(),
                retry_after_s: Some((FORCE_REFETCH_EVERY - at.elapsed()).as_secs()),
            });
        }
        *last = Some(Instant::now());
    }
    let plain = format!("/v1/players/{account_id}/match-history");
    let forced = format!("{plain}?force_refetch=true");
    state.api.get_json_fresh(&forced, &plain).await.map(|body| (*body).clone())
}

/// Opens the player's Steam community page in the default browser. The URL is built
/// here from the numeric id, so no caller-supplied URL is ever opened.
#[tauri::command]
fn open_steam_profile(account_id: u32) -> Result<(), String> {
    let url = format!("https://steamcommunity.com/profiles/{}", u64::from(account_id) + roster::STEAM_ID64_BASE);
    open_url(&url).map_err(|e| e.to_string())
}

#[cfg(windows)]
fn open_url(url: &str) -> std::io::Result<()> {
    // explorer.exe hands URLs to the default browser; its exit code is always 1.
    std::process::Command::new("explorer").arg(url).spawn().map(|_| ())
}

#[cfg(target_os = "macos")]
fn open_url(url: &str) -> std::io::Result<()> {
    std::process::Command::new("open").arg(url).spawn().map(|_| ())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn open_url(url: &str) -> std::io::Result<()> {
    std::process::Command::new("xdg-open").arg(url).spawn().map(|_| ())
}

/// Puts text on the clipboard. Done here, not in the page: the overlay never takes focus,
/// and the browser clipboard API refuses to write from an unfocused page.
#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    // Build codes and IDs only: plain ASCII keeps every clipboard tool happy.
    if text.len() > 64 * 1024 || !text.is_ascii() {
        return Err("Only short ASCII text can be copied".into());
    }
    copy_to_clipboard(&text).map_err(|e| e.to_string())
}

fn pipe_to(mut command: std::process::Command, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut child = command.stdin(std::process::Stdio::piped()).spawn()?;
    child.stdin.take().expect("stdin is piped").write_all(text.as_bytes())?;
    let status = child.wait()?;
    if status.success() {
        Ok(())
    } else {
        Err(std::io::Error::other(format!("clipboard tool exited with {status}")))
    }
}

#[cfg(windows)]
fn copy_to_clipboard(text: &str) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut command = std::process::Command::new("clip");
    command.creation_flags(CREATE_NO_WINDOW);
    pipe_to(command, text)
}

#[cfg(target_os = "macos")]
fn copy_to_clipboard(text: &str) -> std::io::Result<()> {
    pipe_to(std::process::Command::new("pbcopy"), text)
}

#[cfg(all(unix, not(target_os = "macos")))]
fn copy_to_clipboard(text: &str) -> std::io::Result<()> {
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        return pipe_to(std::process::Command::new("wl-copy"), text);
    }
    let mut x11 = std::process::Command::new("xclip");
    x11.args(["-selection", "clipboard"]);
    pipe_to(x11, text)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsView {
    game_path: Option<String>,
    detected_game_path: Option<String>,
    effective_game_path: Option<String>,
    console_log_path: Option<String>,
    console_log_exists: bool,
    api_key_set: bool,
    report_matches: bool,
}

fn settings_view(state: &AppState) -> SettingsView {
    let stored = settings::load(&state.config_dir);
    let effective = settings::effective_game_path(&stored);
    let log_path = effective.as_deref().map(log::watcher::console_log_path);
    SettingsView {
        game_path: stored.game_path.clone(),
        detected_game_path: steam::detect_game_path().map(|p| p.display().to_string()),
        effective_game_path: effective.map(|p| p.display().to_string()),
        console_log_exists: log_path.as_deref().is_some_and(|p| p.is_file()),
        console_log_path: log_path.map(|p| p.display().to_string()),
        api_key_set: state.api.has_api_key(),
        report_matches: stored.report_matches(),
    }
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<SettingsView, ()> {
    Ok(settings_view(&state))
}

#[tauri::command]
async fn set_game_path(state: State<'_, AppState>, path: Option<String>) -> Result<SettingsView, String> {
    let path = path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty());
    if let Some(p) = &path
        && !steam::is_game_dir(std::path::Path::new(p))
    {
        return Err(format!("Not a Deadlock folder (game\\citadel is missing): {p}"));
    }
    let new_settings = settings::Settings {
        game_path: path,
        ..settings::load(&state.config_dir)
    };
    settings::save(&state.config_dir, &new_settings).map_err(|e| e.to_string())?;
    *state.game_path.write().await = settings::effective_game_path(&new_settings);
    Ok(settings_view(&state))
}

#[tauri::command]
async fn set_report_matches(state: State<'_, AppState>, enabled: bool) -> Result<SettingsView, String> {
    let new_settings = settings::Settings {
        report_matches: Some(enabled),
        ..settings::load(&state.config_dir)
    };
    settings::save(&state.config_dir, &new_settings).map_err(|e| e.to_string())?;
    state.report_matches.store(enabled, Ordering::Relaxed);
    Ok(settings_view(&state))
}

/// The overlay: borderless, always on top, never takes focus. Taking focus away from a
/// game in borderless windowed mode makes it drop to its background frame rate, so a
/// click on the overlay must not activate it.
#[tauri::command]
async fn open_overlay(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("overlay") {
        return window.show().map_err(|e| e.to_string());
    }
    WebviewWindowBuilder::new(&app, "overlay", WebviewUrl::App("index.html".into()))
        .title("Deadlock Companion – Overlay")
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

fn emit_local_matches(handle: AppHandle, store: Arc<LocalMatches>) {
    tauri::async_runtime::spawn(async move {
        let _ = handle.emit("local-matches", store.list().await);
    });
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let stored = settings::load(&config_dir);
            let game_path = Arc::new(RwLock::new(settings::effective_game_path(&stored)));
            let game_state = Arc::new(RwLock::new(GameState::new()));
            let api = Arc::new(ApiClient::from_env());
            let roster = Arc::new(RosterService::default());
            let local_matches = Arc::new(LocalMatches::load(&config_dir));
            let report_matches = Arc::new(AtomicBool::new(stored.report_matches()));

            let handle = app.handle().clone();
            let match_handle = app.handle().clone();
            let match_store = local_matches.clone();
            tauri::async_runtime::spawn(log::watcher::run(
                game_path.clone(),
                game_state.clone(),
                move |state| {
                    let _ = handle.emit("game-state", state);
                },
                move |ended: EndedMatch| {
                    let store = match_store.clone();
                    let handle = match_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        let entry = LocalMatch {
                            match_id: ended.match_id,
                            account_id: ended.account_id,
                            hero_key: ended.hero_key,
                            match_mode: ended.match_mode,
                            started_at: ended.started_at,
                            ended_at: ended.ended_at.unwrap_or_else(matches::now_s),
                            known: false,
                            reports: 0,
                            last_report_at: None,
                        };
                        if store.record(entry).await {
                            emit_local_matches(handle, store);
                        }
                    });
                },
            ));

            let reporter_handle = app.handle().clone();
            let reporter_store = local_matches.clone();
            let reporter_flag = report_matches.clone();
            tauri::async_runtime::spawn(matches::run_reporter(
                api.clone(),
                local_matches.clone(),
                move || reporter_flag.load(Ordering::Relaxed),
                move || emit_local_matches(reporter_handle.clone(), reporter_store.clone()),
            ));

            let roster_handle = app.handle().clone();
            tauri::async_runtime::spawn(roster::track(roster.clone(), api.clone(), game_state.clone(), move |live| {
                let _ = roster_handle.emit("live-roster", live);
            }));

            app.manage(AppState {
                api,
                roster,
                local_matches,
                report_matches,
                last_force_refetch: Mutex::new(None),
                game_path,
                game_state,
                config_dir,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api_get,
            get_game_state,
            get_live_roster,
            refresh_live_roster,
            local_matches,
            refetch_history,
            open_steam_profile,
            copy_text,
            get_settings,
            set_game_path,
            set_report_matches,
            open_overlay
        ])
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
