//! Follows `<game>/game/citadel/console.log` (written when Deadlock runs with -condebug)
//! and reports every state change. Polling, like the fork's watcher: the game appends
//! in bursts and file notifications on Windows are unreliable for a file another
//! process holds open.

use super::parser::LogParser;
use super::state::{GamePhase, GameState, MatchMode};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};
use tokio::sync::RwLock;

/// Short, because the build loader mod waits on Statlock's answer to its log lines.
const POLL_INTERVAL: Duration = Duration::from_millis(100);
const RESYNC_MAX_BYTES: u64 = 10 * 1024 * 1024;
/// A log written to this recently belongs to a running game. A normal exit logs a
/// shutdown line; this only catches crashes, so it is generous to survive idle menus.
const RECENT_WRITE: Duration = Duration::from_secs(15 * 60);

pub fn console_log_path(game_path: &Path) -> PathBuf {
    game_path.join("game").join("citadel").join("console.log")
}

/// Incremental reader: owns the parser, the state and the read position.
pub struct LogFollower {
    parser: LogParser,
    pub state: GameState,
    offset: u64,
    partial: String,
    /// Lines of the build loader mod ("[Statlock] ..."), waiting for `take_mod_lines`.
    mod_lines: Vec<String>,
    /// False until the first poll. What that poll reads was written before Statlock started,
    /// so its mod lines are old requests that nobody waits for anymore.
    started: bool,
}

impl LogFollower {
    pub fn new() -> Self {
        Self {
            parser: LogParser::new(),
            state: GameState::new(),
            offset: 0,
            partial: String::new(),
            mod_lines: Vec::new(),
            started: false,
        }
    }

    /// Feeds text that may end mid-line; the unfinished tail waits for the next chunk.
    pub fn feed_text(&mut self, text: &str) -> bool {
        self.partial.push_str(text);
        let mut changed = false;
        while let Some(pos) = self.partial.find('\n') {
            let line: String = self.partial.drain(..=pos).collect();
            let line = line.trim();
            if line.contains("[Statlock] ") {
                self.mod_lines.push(line.to_string());
            } else if !line.is_empty() {
                changed |= self.parser.process_line(line, &mut self.state);
            }
        }
        changed
    }

    /// Reads what was appended since the last call. Returns true when the state changed.
    pub fn poll(&mut self, path: &Path) -> std::io::Result<bool> {
        let meta = match std::fs::metadata(path) {
            Ok(meta) => meta,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                self.started = true;
                return Ok(self.mark_not_running());
            }
            Err(error) => return Err(error),
        };
        let size = meta.len();
        let first_read = self.offset == 0;
        let replay = !self.started;
        self.started = true;

        if size < self.offset {
            // The game rewrites the log at startup: a new session begins.
            self.parser.reset_tracking();
            self.state.reset();
            self.offset = 0;
            self.partial.clear();
        }
        if size == self.offset {
            if !first_read && !written_recently(&meta) {
                return Ok(self.mark_not_running());
            }
            return Ok(false);
        }

        let start = if self.offset == 0 {
            size.saturating_sub(RESYNC_MAX_BYTES)
        } else {
            self.offset
        };
        let mut file = File::open(path)?;
        file.seek(SeekFrom::Start(start))?;
        let mut bytes = Vec::with_capacity((size - start) as usize);
        file.take(size - start).read_to_end(&mut bytes)?;
        self.offset = start + bytes.len() as u64;

        let before = self.state.clone();
        self.feed_text(&String::from_utf8_lossy(&bytes));
        if replay {
            self.mod_lines.clear();
        }

        // The parser only leaves NotRunning on specific lines; fresh output means the
        // game runs, so show at least the main menu.
        if self.state.phase == GamePhase::NotRunning && written_recently(&meta) {
            self.state.enter_main_menu();
        }
        Ok(self.state != before)
    }

    pub fn take_mod_lines(&mut self) -> Vec<String> {
        std::mem::take(&mut self.mod_lines)
    }

    pub fn take_ended_match(&mut self) -> Option<u64> {
        self.parser.take_ended_match()
    }

    pub fn take_ended(&mut self) -> Option<super::parser::EndedMatchInfo> {
        self.parser.take_ended()
    }

    pub fn last_clock(&self) -> Option<i64> {
        self.parser.last_clock()
    }

    fn mark_not_running(&mut self) -> bool {
        if self.state.phase == GamePhase::NotRunning {
            return false;
        }
        self.parser.reset_tracking();
        self.state.reset();
        true
    }
}

impl Default for LogFollower {
    fn default() -> Self {
        Self::new()
    }
}

fn written_recently(meta: &std::fs::Metadata) -> bool {
    meta.modified()
        .ok()
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .is_some_and(|age| age < RECENT_WRITE)
}

/// What the watcher knew about a match when its lobby closed.
#[derive(Debug, Clone)]
pub struct EndedMatch {
    pub match_id: u64,
    pub account_id: Option<u64>,
    pub hero_key: Option<String>,
    pub match_mode: String,
    pub started_at: Option<u64>,
    /// None when the log gave no usable time; the caller then uses "now".
    pub ended_at: Option<u64>,
}

/// Runs until the process ends. `game_path` can change at runtime (settings page).
pub async fn run(
    game_path: Arc<RwLock<Option<PathBuf>>>,
    shared_state: Arc<RwLock<GameState>>,
    on_change: impl Fn(&GameState) + Send + 'static,
    on_match_end: impl Fn(EndedMatch) + Send + 'static,
    on_mod_line: impl Fn(&str) + Send + 'static,
) {
    let mut follower = LogFollower::new();
    let mut current_path: Option<PathBuf> = None;
    // The state clears hero and start time when a match ends, so keep the last in-match view.
    let mut last_in_match: Option<EndedMatch> = None;

    loop {
        let path = game_path.read().await.as_deref().map(console_log_path);
        if path != current_path {
            follower = LogFollower::new();
            current_path = path.clone();
            last_in_match = None;
        }

        if let Some(path) = &current_path {
            match follower.poll(path) {
                Ok(true) => {
                    *shared_state.write().await = follower.state.clone();
                    on_change(&follower.state);
                }
                Ok(false) => {}
                Err(error) => crate::log_line(format_args!("[watcher] reading {}: {error}", path.display())),
            }
            for line in follower.take_mod_lines() {
                on_mod_line(&line);
            }
            let state = &follower.state;
            if let Some(match_id) = state.match_id
                && matches!(state.phase, GamePhase::MatchIntro | GamePhase::InMatch)
            {
                let entry = last_in_match.get_or_insert_with(|| EndedMatch {
                    match_id,
                    account_id: None,
                    hero_key: None,
                    match_mode: String::new(),
                    started_at: None,
                    ended_at: None,
                });
                if entry.match_id != match_id {
                    *entry = EndedMatch { match_id, account_id: None, hero_key: None, match_mode: String::new(), started_at: None, ended_at: None };
                }
                entry.account_id = state.local_account_id;
                entry.hero_key = state.hero_key.clone().or(entry.hero_key.take());
                entry.match_mode = format!("{:?}", state.match_mode);
                entry.started_at = state.match_start_time.map(|t| t as u64).or(entry.started_at);
            }
            if let Some(info) = follower.take_ended() {
                let seen = last_in_match.take().filter(|seen| seen.match_id == info.match_id);
                // Line times have no year or zone; anchor them on the file's last write.
                let anchor = std::fs::metadata(path)
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs() as i64);
                let ago = |clock: Option<i64>| -> Option<u64> {
                    let diff = follower.last_clock()? - clock?;
                    let at = anchor? - diff;
                    (0..=7 * 86_400).contains(&diff).then_some(at.max(0) as u64)
                };
                let ended_at = ago(info.end_clock);
                let started_at = ago(info.start_clock).or(seen.as_ref().and_then(|s| s.started_at));
                let mode = format!("{:?}", info.match_mode);
                on_match_end(EndedMatch {
                    match_id: info.match_id,
                    account_id: follower.state.local_account_id,
                    hero_key: info.hero_key.or(seen.as_ref().and_then(|s| s.hero_key.clone())),
                    match_mode: if info.match_mode == MatchMode::Unknown {
                        seen.map(|s| s.match_mode).unwrap_or(mode)
                    } else {
                        mode
                    },
                    started_at,
                    ended_at,
                });
            }
        }

        tokio::time::sleep(POLL_INTERVAL).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_mod_lines_written_before_start() {
        let dir = std::env::temp_dir().join(format!("statlock-watcher-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("console.log");
        std::fs::write(&path, "12/16 17:34:14 [PanoramaScript] [Statlock] want build (auto)\n").unwrap();

        let mut follower = LogFollower::new();
        follower.poll(&path).unwrap();
        assert!(follower.take_mod_lines().is_empty());

        let mut file = std::fs::OpenOptions::new().append(true).open(&path).unwrap();
        std::io::Write::write_all(&mut file, b"12/16 17:40:00 [PanoramaScript] [Statlock] want build (button)\n").unwrap();
        follower.poll(&path).unwrap();
        assert_eq!(follower.take_mod_lines().len(), 1);

        std::fs::remove_dir_all(&dir).ok();
    }
}
