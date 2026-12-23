//! Which build Deadlock Stats recommended in each match, kept in the app's own folder. After the
//! match the match details compare it with what was bought.
//!
//! The recommendation can change while players load in. What counts is the build that went into
//! the game; until one did, the latest recommendation.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const FILE_NAME: &str = "recommended_builds.json";
const KEEP: usize = 100;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildSection {
    /// The app's name for it: lane, mid, late, counter, ahead or optional.
    pub id: String,
    pub items: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecommendedBuild {
    pub match_id: u64,
    pub hero_id: u32,
    pub enemy_ids: Vec<u32>,
    pub sections: Vec<BuildSection>,
    /// Whose match it was; the backend fills it in.
    #[serde(default)]
    pub account_id: Option<u64>,
    /// The build loader put it into the game.
    #[serde(default)]
    pub loaded: bool,
}

pub struct BuildLog {
    path: PathBuf,
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    /// Newest first, one per match.
    builds: Vec<RecommendedBuild>,
    /// The latest recommendation, also when an older one is already in the game.
    latest: Option<RecommendedBuild>,
}

impl BuildLog {
    pub fn load(config_dir: &Path) -> Self {
        let path = config_dir.join(FILE_NAME);
        let builds = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self { path, inner: Mutex::new(Inner { builds, latest: None }) }
    }

    pub fn get(&self, match_id: u64) -> Option<RecommendedBuild> {
        self.inner.lock().expect("lock").builds.iter().find(|b| b.match_id == match_id).cloned()
    }

    /// A build was recommended for the running match.
    pub fn recommend(&self, build: RecommendedBuild) {
        let mut inner = self.inner.lock().expect("lock");
        inner.latest = Some(build.clone());
        if !inner.builds.iter().any(|b| b.match_id == build.match_id && b.loaded) {
            self.keep(&mut inner, build);
        }
    }

    /// The build loader reported that the latest recommendation is in the game.
    pub fn loaded(&self) {
        let mut inner = self.inner.lock().expect("lock");
        if let Some(latest) = inner.latest.clone() {
            self.keep(&mut inner, RecommendedBuild { loaded: true, ..latest });
        }
    }

    fn keep(&self, inner: &mut Inner, build: RecommendedBuild) {
        if inner.builds.contains(&build) {
            return;
        }
        inner.builds.retain(|b| b.match_id != build.match_id);
        inner.builds.insert(0, build);
        inner.builds.truncate(KEEP);
        let saved = serde_json::to_string(&inner.builds)
            .map_err(|e| e.to_string())
            .and_then(|text| crate::settings::replace_file(&self.path, text.as_bytes()).map_err(|e| e.to_string()));
        if let Err(error) = saved {
            crate::log_line(format_args!("[builds] saving {}: {error}", self.path.display()));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build(match_id: u64, item: u32) -> RecommendedBuild {
        RecommendedBuild {
            match_id,
            hero_id: 25,
            enemy_ids: vec![1, 2],
            sections: vec![BuildSection { id: "lane".into(), items: vec![item] }],
            account_id: Some(7),
            loaded: false,
        }
    }

    #[test]
    fn keeps_the_build_that_went_into_the_game() {
        let dir = std::env::temp_dir().join(format!("deadlock-stats-builds-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let log = BuildLog::load(&dir);
        log.loaded();
        assert_eq!(log.get(1), None, "nothing was recommended yet");

        log.recommend(build(1, 10));
        log.recommend(build(1, 11));
        assert_eq!(log.get(1), Some(build(1, 11)), "not loaded yet: the latest");
        log.loaded();
        log.recommend(build(1, 12));
        assert_eq!(log.get(1), Some(RecommendedBuild { loaded: true, ..build(1, 11) }), "still the one in the game");
        log.loaded();
        assert_eq!(log.get(1), Some(RecommendedBuild { loaded: true, ..build(1, 12) }), "loaded again");

        log.recommend(build(2, 20));
        let reloaded = BuildLog::load(&dir);
        assert_eq!(reloaded.get(1), log.get(1));
        assert_eq!(reloaded.get(2), Some(build(2, 20)));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
