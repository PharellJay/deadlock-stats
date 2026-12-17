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

/// The path the watcher uses: the user's choice if it is a game folder, else detection.
pub fn effective_game_path(settings: &Settings) -> Option<PathBuf> {
    settings
        .game_path
        .as_deref()
        .map(PathBuf::from)
        .filter(|path| crate::steam::is_game_dir(path))
        .or_else(crate::steam::detect_game_path)
}
