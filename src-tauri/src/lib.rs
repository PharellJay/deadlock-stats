pub mod api;
pub mod autoload;
pub mod autostart;
pub mod buildlog;
pub mod buildmod;
pub mod hotkeys;
pub mod clipboard;
pub mod gameinfo;
pub mod github;
pub mod heronames;
pub mod launchoptions;
pub mod overlay;
pub mod log;
pub mod logfile;
pub mod matchcache;
pub mod matches;
pub mod roster;
pub mod settings;
pub mod steam;

use api::{ApiClient, ApiError};
use autoload::AutoLoad;
use buildmod::{ModState, ModStatus};
use log::state::GameState;
use log::watcher::EndedMatch;
use buildlog::{BuildLog, RecommendedBuild};
use matches::{LocalMatch, LocalMatches};
use roster::{LiveRoster, RosterService};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, RwLock};

/// Writes a diagnostic line with the time to stderr and to the app's log file (`logfile`).
/// Unlike `eprintln!` it never panics, which matters when stderr is a closed pipe (app
/// outliving the terminal that started it).
pub fn log_line(args: std::fmt::Arguments<'_>) {
    use std::io::Write;
    let line = args.to_string();
    let stamp = logfile::now_stamp();
    let _ = writeln!(std::io::stderr(), "{stamp} {line}");
    logfile::write(&line, &stamp);
}

/// `force_refetch` is limited to 1 request per hour per IP (10 per hour for everyone).
const FORCE_REFETCH_EVERY: Duration = Duration::from_secs(3600);
/// Steam profile refreshes are limited to 3 per minute and 15 per hour per IP.
const PROFILE_REFRESH_EVERY: Duration = Duration::from_secs(300);

pub struct AppState {
    api: Arc<ApiClient>,
    roster: Arc<RosterService>,
    local_matches: Arc<LocalMatches>,
    build_log: Arc<BuildLog>,
    report_matches: Arc<AtomicBool>,
    last_force_refetch: Mutex<Option<Instant>>,
    last_profile_refresh: Mutex<Option<Instant>>,
    game_path: Arc<RwLock<Option<PathBuf>>>,
    game_state: Arc<RwLock<GameState>>,
    config_dir: PathBuf,
    autoload: Arc<AutoLoad>,
    auto_overlay: Arc<overlay::AutoOverlay>,
    github: github::Github,
    /// Last known state of the build loader mod; scanning the addons folder takes a moment.
    build_mod: Arc<std::sync::Mutex<ModStatus>>,
    hotkeys: hotkeys::Hotkeys,
    /// How the hotkeys went when they were last registered.
    hotkey_status: std::sync::Mutex<Vec<hotkeys::HotkeyStatus>>,
}

#[tauri::command]
async fn api_get(state: State<'_, AppState>, path: String) -> Result<Arc<serde_json::Value>, ApiError> {
    state.api.get_json(&path).await
}

#[tauri::command]
async fn get_game_state(state: State<'_, AppState>) -> Result<GameState, ()> {
    Ok(state.game_state.read().await.clone())
}

#[tauri::command]
async fn get_live_roster(state: State<'_, AppState>) -> Result<LiveRoster, ()> {
    Ok(state.roster.live().await)
}

/// The enemy team as the build loader mod read it from the game's top bar.
#[tauri::command]
fn get_mod_team(state: State<'_, AppState>) -> autoload::ModTeam {
    state.autoload.team()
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

/// The build recommended in a match of the user's, if the app was running then (`buildlog`).
#[tauri::command]
fn recommended_build(state: State<'_, AppState>, match_id: u64) -> Option<RecommendedBuild> {
    state.build_log.get(match_id)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRefresh {
    /// False when the history was synced with Steam less than an hour ago.
    history_synced: bool,
    /// Minutes until the history can be synced with Steam again.
    history_wait_min: Option<u64>,
}

/// Loads a player's profile again past every cache: Steam name and avatar (deadlock-api.com
/// asks Steam), rank, hero stats, mates and the match history, which deadlock-api.com
/// fetches from Steam again at most once an hour. The answers are stored under the paths
/// the Profile page requests, so its next requests see them.
#[tauri::command]
async fn refresh_profile(state: State<'_, AppState>, account_id: u32) -> Result<ProfileRefresh, ApiError> {
    {
        let mut last = state.last_profile_refresh.lock().await;
        if let Some(at) = *last
            && at.elapsed() < PROFILE_REFRESH_EVERY
        {
            let wait = PROFILE_REFRESH_EVERY - at.elapsed();
            return Err(ApiError {
                status: Some(429),
                message: format!("Refreshed a moment ago. Try again in {} min.", wait.as_secs().div_ceil(60)),
                retry_after_s: Some(wait.as_secs()),
            });
        }
        *last = Some(Instant::now());
    }

    let api = &state.api;
    let steam = format!("/v1/players/steam?account_ids={account_id}");
    let rank = format!("/v1/players/{account_id}/rank");
    let heroes = format!("/v1/players/hero-stats?account_ids={account_id}");
    let mates = format!("/v1/players/{account_id}/mate-stats");
    let steam_refresh = format!("{steam}&refresh=true");
    let (a, b, c, d) = tokio::join!(
        api.get_json_fresh(&steam_refresh, &steam),
        api.get_json_fresh(&rank, &rank),
        api.get_json_fresh(&heroes, &heroes),
        api.get_json_fresh(&mates, &mates),
    );
    if let Some(error) = [&a, &b, &c, &d].into_iter().find_map(|r| r.as_ref().err()) {
        // Offline: nothing was asked of Steam, so the next try need not wait.
        if [&a, &b, &c, &d].into_iter().all(|r| r.as_ref().is_err_and(|e| e.status.is_none())) {
            *state.last_profile_refresh.lock().await = None;
        }
        return Err(error.clone());
    }

    let history = format!("/v1/players/{account_id}/match-history");
    let wait = {
        let mut last = state.last_force_refetch.lock().await;
        match *last {
            Some(at) if at.elapsed() < FORCE_REFETCH_EVERY => Some(FORCE_REFETCH_EVERY - at.elapsed()),
            _ => {
                *last = Some(Instant::now());
                None
            }
        }
    };
    let synced = wait.is_none();
    let fetch = if synced { format!("{history}?force_refetch=true") } else { history.clone() };
    if let Err(error) = state.api.get_json_fresh(&fetch, &history).await {
        if synced && error.status.is_none() {
            *state.last_force_refetch.lock().await = None;
        }
        return Err(error);
    }
    Ok(ProfileRefresh {
        history_synced: synced,
        history_wait_min: wait.map(|w| w.as_secs().div_ceil(60)),
    })
}

/// Opens the player's Steam community page in the default browser. The URL is built
/// here from the numeric id, so no caller-supplied URL is ever opened.
#[tauri::command]
fn open_steam_profile(account_id: u32) -> Result<(), String> {
    let url = format!("https://steamcommunity.com/profiles/{}", u64::from(account_id) + steam::STEAM_ID64_BASE);
    open_url(&url).map_err(|e| e.to_string())
}

/// Opens a GitHub profile. Only GitHub user names pass, so no caller-supplied URL is
/// ever opened.
#[tauri::command]
fn open_github(login: String) -> Result<(), String> {
    if !is_github_login(&login) {
        return Err("not a GitHub user name".into());
    }
    open_url(&format!("https://github.com/{login}")).map_err(|e| e.to_string())
}

/// A public GitHub profile (name, avatar, bio) for the team dialog.
#[tauri::command]
async fn github_user(state: State<'_, AppState>, login: String) -> Result<github::GithubUser, String> {
    if !is_github_login(&login) {
        return Err("not a GitHub user name".into());
    }
    state.github.user(&state.api.http, &login).await
}

/// GitHub user names: 1 to 39 letters, digits or single hyphens, not at either end.
fn is_github_login(login: &str) -> bool {
    !login.is_empty()
        && login.len() <= 39
        && login.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        && !login.starts_with('-')
        && !login.ends_with('-')
        && !login.contains("--")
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
    check_clipboard_text(&text)?;
    clipboard::write(&text).map_err(|e| e.to_string())
}

/// Build codes and IDs only: plain ASCII keeps every clipboard tool happy.
fn check_clipboard_text(text: &str) -> Result<(), String> {
    if text.len() > 64 * 1024 || !text.is_ascii() {
        return Err("Only short ASCII text can be copied".into());
    }
    Ok(())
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
    build_mod: ModStatus,
    auto_load: bool,
    auto_overlay: bool,
    autostart: bool,
    setup_done: bool,
    hotkey_overlay: String,
    hotkeys: Vec<hotkeys::HotkeyStatus>,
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
        build_mod: state.build_mod.lock().expect("lock").clone(),
        auto_load: stored.auto_load(),
        auto_overlay: stored.auto_overlay(),
        autostart: autostart::is_enabled(),
        setup_done: stored.setup_done,
        hotkey_overlay: stored.hotkey_overlay.clone().unwrap_or_else(|| hotkeys::DEFAULT_OVERLAY_TOGGLE.into()),
        hotkeys: state.hotkey_status.lock().expect("lock").clone(),
    }
}

/// Registers the hotkeys from the settings, replacing the ones registered before.
fn register_hotkeys(app: &AppHandle, keys: &hotkeys::Hotkeys, overlay: Arc<overlay::AutoOverlay>, stored: &settings::Settings) -> Vec<hotkeys::HotkeyStatus> {
    let handle = app.clone();
    let status = keys.set(&stored.hotkeys(), move |id| match id {
        hotkeys::OVERLAY_TOGGLE => overlay.on_fold_hotkey(&handle),
        _ => {}
    });
    for failed in status.iter().filter(|s| s.error.is_some()) {
        crate::log_line(format_args!("[hotkeys] {}: {}", failed.combo, failed.error.as_deref().unwrap_or("")));
    }
    status
}

/// Changes the overlay hotkey; an empty `combo` turns it off.
#[tauri::command]
async fn set_hotkey(app: AppHandle, state: State<'_, AppState>, combo: String) -> Result<SettingsView, String> {
    let combo = combo.trim().to_string();
    if !combo.is_empty() {
        hotkeys::parse(&combo)?;
    }
    let stored = settings::update(&state.config_dir, |s| s.hotkey_overlay = Some(combo.clone()))?;
    let status = register_hotkeys(&app, &state.hotkeys, state.auto_overlay.clone(), &stored);
    *state.hotkey_status.lock().expect("lock") = status;
    // An open overlay shows the hotkey in its title bar.
    let _ = app.emit("hotkeys-changed", ());
    Ok(settings_view(&state))
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<SettingsView, ()> {
    refresh_build_mod(&state).await;
    Ok(settings_view(&state))
}

async fn refresh_build_mod(state: &AppState) -> ModStatus {
    let game = state.game_path.read().await.clone();
    let status = buildmod::status(game.as_deref());
    *state.build_mod.lock().expect("lock") = status.clone();
    status
}

/// Installs or updates the build loader mod in game/citadel/addons.
#[tauri::command]
async fn install_build_mod(state: State<'_, AppState>) -> Result<SettingsView, String> {
    let game = state.game_path.read().await.clone().ok_or("Deadlock was not found. Set the game folder first.")?;
    let status = buildmod::install(&game)?;
    *state.build_mod.lock().expect("lock") = status;
    Ok(settings_view(&state))
}

#[tauri::command]
async fn remove_build_mod(state: State<'_, AppState>) -> Result<SettingsView, String> {
    let game = state.game_path.read().await.clone().ok_or("Deadlock was not found.")?;
    let status = buildmod::remove(&game)?;
    *state.build_mod.lock().expect("lock") = status;
    Ok(settings_view(&state))
}

/// Adds `Game citadel/addons` to gameinfo.gi so Deadlock loads mods again (the player's click).
#[tauri::command]
async fn enable_addons(state: State<'_, AppState>) -> Result<SettingsView, String> {
    let game = state.game_path.read().await.clone().ok_or("Deadlock was not found. Set the game folder first.")?;
    let backups = state.config_dir.join("backups");
    tauri::async_runtime::spawn_blocking(move || gameinfo::enable_addons(&game, &backups))
        .await
        .map_err(|e| e.to_string())??;
    refresh_build_mod(&state).await;
    Ok(settings_view(&state))
}

#[tauri::command]
async fn set_auto_load(state: State<'_, AppState>, enabled: bool) -> Result<SettingsView, String> {
    settings::update(&state.config_dir, |s| s.auto_load = Some(enabled))?;
    state.autoload.set_auto(enabled);
    Ok(settings_view(&state))
}

#[tauri::command]
async fn set_auto_overlay(state: State<'_, AppState>, enabled: bool) -> Result<SettingsView, String> {
    settings::update(&state.config_dir, |s| s.auto_overlay = Some(enabled))?;
    state.auto_overlay.set_enabled(enabled);
    Ok(settings_view(&state))
}

/// Deadlock's Steam launch options for the account that plays it (`launchoptions`).
#[tauri::command]
async fn get_launch_options(state: State<'_, AppState>) -> Result<launchoptions::LaunchStatus, String> {
    let played = state.game_state.read().await.local_account_id;
    tauri::async_runtime::spawn_blocking(move || launchoptions::status(played)).await.map_err(|e| e.to_string())
}

/// Adds `-condebug` to Deadlock's Steam launch options: closes Deadlock (only with
/// `close_game`, which the player confirmed) and Steam, backs up and changes the file, starts
/// Steam again.
#[tauri::command]
async fn add_condebug(state: State<'_, AppState>, close_game: bool) -> Result<launchoptions::LaunchStatus, String> {
    let played = state.game_state.read().await.local_account_id;
    let backups = state.config_dir.join("backups");
    tauri::async_runtime::spawn_blocking(move || launchoptions::add_condebug(played, close_game, &backups))
        .await
        .map_err(|e| e.to_string())?
}

/// The live build: `text` for the build loader mod, kept only while the mod is installed (it goes
/// on the clipboard when the mod asks for it, see `autoload`), and `build` for the match details
/// afterwards, with or without the mod.
#[tauri::command]
async fn offer_live_build(state: State<'_, AppState>, text: String, build: RecommendedBuild) -> Result<bool, String> {
    let account_id = state.game_state.read().await.local_account_id;
    let enemies = build.enemy_ids.len();
    state.build_log.recommend(RecommendedBuild { account_id, loaded: false, ..build });
    let installed = matches!(state.build_mod.lock().expect("lock").state, ModState::Installed | ModState::Outdated);
    if !installed {
        crate::log_line(format_args!("[autoload] build not kept: the build loader mod is not installed"));
        return Ok(false);
    }
    check_clipboard_text(&text)?;
    state.autoload.offer(text, enemies);
    Ok(true)
}

#[tauri::command]
async fn set_game_path(state: State<'_, AppState>, path: Option<String>) -> Result<SettingsView, String> {
    let path = path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty());
    if let Some(p) = &path
        && !steam::is_game_dir(std::path::Path::new(p))
    {
        return Err(format!("Not a Deadlock folder (game/citadel is missing): {p}"));
    }
    let new_settings = settings::update(&state.config_dir, |s| s.game_path = path)?;
    *state.game_path.write().await = settings::effective_game_path(&new_settings);
    refresh_build_mod(&state).await;
    Ok(settings_view(&state))
}

/// Starts Deadlock Stats at sign-in (minimized), or stops doing so.
#[tauri::command]
async fn set_autostart(state: State<'_, AppState>, enabled: bool) -> Result<SettingsView, String> {
    autostart::set_enabled(enabled).map_err(|e| format!("Could not change the autostart entry: {e}"))?;
    Ok(settings_view(&state))
}

/// The first-start setup is done (or skipped) and is not shown again.
#[tauri::command]
async fn finish_setup(state: State<'_, AppState>) -> Result<SettingsView, String> {
    settings::update(&state.config_dir, |s| s.setup_done = true)?;
    Ok(settings_view(&state))
}

#[tauri::command]
async fn set_report_matches(state: State<'_, AppState>, enabled: bool) -> Result<SettingsView, String> {
    settings::update(&state.config_dir, |s| s.report_matches = Some(enabled))?;
    state.report_matches.store(enabled, Ordering::Relaxed);
    Ok(settings_view(&state))
}

/// Opens the overlay by hand (see `overlay`); it then stays after the match.
#[tauri::command]
async fn open_overlay(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.auto_overlay.open_by_hand(&app)
}

fn emit_local_matches(handle: AppHandle, store: Arc<LocalMatches>) {
    tauri::async_runtime::spawn(async move {
        let _ = handle.emit("local-matches", store.list().await);
    });
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            if autostart::started_by_system()
                && let Some(window) = app.get_webview_window("main")
            {
                let _ = window.minimize();
            }
            let config_dir = app.path().app_config_dir()?;
            if let Err(e) = logfile::open(&config_dir) {
                log_line(format_args!("[log] no log file -> {e}"));
            }
            log_line(format_args!("[app] Deadlock Stats {} started", app.package_info().version));
            let stored = settings::load(&config_dir);
            let game_path = Arc::new(RwLock::new(settings::effective_game_path(&stored)));
            let game_state = Arc::new(RwLock::new(GameState::new()));
            let api = Arc::new(ApiClient::from_env().with_match_cache(config_dir.join("matches")));
            let roster = Arc::new(RosterService::default());
            let local_matches = Arc::new(LocalMatches::load(&config_dir));
            let build_log = Arc::new(BuildLog::load(&config_dir));
            let report_matches = Arc::new(AtomicBool::new(stored.report_matches()));

            let auto_overlay = Arc::new(overlay::AutoOverlay::new(stored.auto_overlay(), config_dir.clone(), stored.overlay_position));
            let keys = hotkeys::Hotkeys::default();
            let hotkey_status = register_hotkeys(app.handle(), &keys, auto_overlay.clone(), &stored);
            let state_overlay = auto_overlay.clone();
            let perf_overlay = auto_overlay.clone();
            let autoload = Arc::new(AutoLoad::default());
            autoload.set_auto(stored.auto_load());
            let build_mod = Arc::new(std::sync::Mutex::new(buildmod::status(
                game_path.try_read().ok().and_then(|p| p.clone()).as_deref(),
            )));
            tauri::async_runtime::spawn(buildmod::keep_current(game_path.clone(), build_mod.clone()));
            let handle = app.handle().clone();
            let match_handle = app.handle().clone();
            let state_autoload = autoload.clone();
            let line_autoload = autoload.clone();
            let team_handle = app.handle().clone();
            let team_game = game_path.clone();
            let line_roster = roster.clone();
            let match_store = local_matches.clone();
            let line_builds = build_log.clone();
            tauri::async_runtime::spawn(log::watcher::run(
                game_path.clone(),
                game_state.clone(),
                move |state| {
                    let _ = handle.emit("game-state", state);
                    let in_match = state.in_match();
                    state_autoload.set_in_match(in_match, state.match_id);
                    state_overlay.on_game_state(&handle, in_match);
                    if !in_match && state_autoload.on_match_over() {
                        let _ = handle.emit("mod-team", autoload::ModTeam::default());
                    }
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
                move |line: &str| {
                    line_roster.on_mod_line(line);
                    if line.contains("[DeadlockStats] done ok") {
                        line_builds.loaded();
                    }
                    let game = team_game.try_read().ok().and_then(|p| p.clone());
                    if let Some(team) = line_autoload.on_mod_line(line, game.as_deref()) {
                        let _ = team_handle.emit("mod-team", team);
                    }
                },
                move |note| perf_overlay.on_perf_note(note),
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

            tauri::async_runtime::spawn(auto_overlay.clone().follow(app.handle().clone()));

            let roster_handle = app.handle().clone();
            tauri::async_runtime::spawn(roster::track(roster.clone(), api.clone(), game_state.clone(), move |live| {
                let _ = roster_handle.emit("live-roster", live);
            }));

            app.manage(AppState {
                api,
                roster,
                local_matches,
                build_log,
                report_matches,
                last_force_refetch: Mutex::new(None),
                last_profile_refresh: Mutex::new(None),
                game_path,
                game_state,
                config_dir,
                autoload,
                auto_overlay,
                github: github::Github::default(),
                build_mod,
                hotkeys: keys,
                hotkey_status: std::sync::Mutex::new(hotkey_status),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api_get,
            get_game_state,
            get_live_roster,
            get_mod_team,
            get_launch_options,
            add_condebug,
            refresh_live_roster,
            local_matches,
            recommended_build,
            refresh_profile,
            open_steam_profile,
            open_github,
            github_user,
            copy_text,
            get_settings,
            set_game_path,
            set_report_matches,
            set_autostart,
            finish_setup,
            set_auto_load,
            set_auto_overlay,
            install_build_mod,
            set_hotkey,
            remove_build_mod,
            enable_addons,
            offer_live_build,
            open_overlay
        ])
        .run(tauri::generate_context!())
        .expect("error while running the app");
}

#[cfg(test)]
mod tests {
    use super::is_github_login;

    #[test]
    fn github_logins() {
        assert!(is_github_login("PharellJay"));
        assert!(is_github_login("zenbiscuitslol"));
        assert!(is_github_login("a-b"));
        assert!(!is_github_login(""));
        assert!(!is_github_login("-a"));
        assert!(!is_github_login("a--b"));
        assert!(!is_github_login("a/b"));
        assert!(!is_github_login("evil.com"));
    }
}
