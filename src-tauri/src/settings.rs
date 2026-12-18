//! Settings stored as JSON in the app's config directory.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// Chosen by the user; None means "use auto-detection".
    pub game_path: Option<String>,
    /// Report finished matches to deadlock-api.com so they show up sooner. None = on.
    #[serde(default)]
    pub report_matches: Option<bool>,
    /// Copy the live build for the build loader mod when a match starts. None = on; it only
    /// does something while the mod is installed.
    #[serde(default)]
    pub auto_load: Option<bool>,
    /// Open the overlay when a match starts and hide it afterwards. None = on.
    #[serde(default)]
    pub auto_overlay: Option<bool>,
    /// The first-start setup was finished or skipped.
    #[serde(default)]
    pub setup_done: bool,
    /// Hotkey that folds the overlay in and out. None = default, "" = off.
    #[serde(default)]
    pub hotkey_overlay: Option<String>,
    /// Hotkey that frees the mouse cursor for the overlay. None = default, "" = off.
    #[serde(default)]
    pub hotkey_cursor: Option<String>,
    /// Where the player left the overlay (logical pixels, top left corner).
    #[serde(default)]
    pub overlay_position: Option<(f64, f64)>,
}

impl Settings {
    pub fn report_matches(&self) -> bool {
        self.report_matches.unwrap_or(true)
    }

    pub fn auto_load(&self) -> bool {
        self.auto_load.unwrap_or(true)
    }

    pub fn auto_overlay(&self) -> bool {
        self.auto_overlay.unwrap_or(true)
    }

    /// The hotkeys to register, by id; off ones are left out.
    pub fn hotkeys(&self) -> Vec<(u32, String)> {
        use crate::hotkeys::{CURSOR, DEFAULT_CURSOR, DEFAULT_OVERLAY_TOGGLE, OVERLAY_TOGGLE};
        [
            (OVERLAY_TOGGLE, self.hotkey_overlay.as_deref().unwrap_or(DEFAULT_OVERLAY_TOGGLE)),
            (CURSOR, self.hotkey_cursor.as_deref().unwrap_or(DEFAULT_CURSOR)),
        ]
        .into_iter()
        .filter(|(_, combo)| !combo.trim().is_empty())
        .map(|(id, combo)| (id, combo.trim().to_string()))
        .collect()
    }
}

pub fn load(config_dir: &Path) -> Settings {
    std::fs::read_to_string(config_dir.join("settings.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(config_dir: &Path, settings: &Settings) -> std::io::Result<()> {
    std::fs::create_dir_all(config_dir)?;
    let text = serde_json::to_string_pretty(settings).map_err(std::io::Error::other)?;
    std::fs::write(config_dir.join("settings.json"), text)
}

/// Loads the settings, changes them with `change` and saves them. Returns what was saved.
pub fn update(config_dir: &Path, change: impl FnOnce(&mut Settings)) -> Result<Settings, String> {
    let mut settings = load(config_dir);
    change(&mut settings);
    save(config_dir, &settings).map_err(|e| e.to_string())?;
    Ok(settings)
}

/// The path the watcher uses: the user's choice if it is a game folder, else detection.
pub fn effective_game_path(settings: &Settings) -> Option<PathBuf> {
    settings
        .game_path
        .as_deref()
        .map(PathBuf::from)
        .filter(|path| crate::steam::is_game_dir(path))
        .or_else(crate::steam::detect_game_path)
}
