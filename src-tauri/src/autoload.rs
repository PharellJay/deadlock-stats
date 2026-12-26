//! Build loading, the app's half. In a match Deadlock Stats keeps the live build ready. When the build
//! loader mod (`buildmod`) is about to load, it logs "[DeadlockStats] want build (auto)" or
//! "(button)" to console.log; Deadlock Stats then puts the build on the clipboard for that one load,
//! the mod pastes it and logs "[DeadlockStats] done ok" (or "done failed"), and Deadlock Stats puts back
//! what the player had on the clipboard. So the clipboard is borrowed for a few seconds only.
//! When no build is ready yet, Deadlock Stats remembers the request for a few seconds and answers it
//! as soon as the build is offered.
//!
//! The mod also logs the enemy team's heroes from the game's top bar ("[DeadlockStats] enemies 6/6:
//! Abrams, Haze, ..."); Deadlock Stats uses them for the counters, long before the live broadcast
//! names the players. At the start of a match the top bar can still show the hideout (its bot)
//! or the previous match; a team seen there is not taken for the new match.
//!
//! On Linux only text can be put back, so a clipboard holding anything else (an image, files) is
//! left alone there and nothing is loaded.

use crate::clipboard::{self, Content};
use crate::heronames;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The longest the clipboard stays borrowed when the mod never reports back.
const LEND_TIMEOUT: Duration = Duration::from_secs(45);
/// How long a request without a ready build is remembered; the mod waits up to 30 s.
const WANT_TIMEOUT: Duration = Duration::from_secs(30);

/// The enemy team as the mod read it from the top bar: hero names as the game shows them.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModTeam {
    pub enemies: Vec<String>,
    /// Enemy players in the top bar, also those whose hero is not shown yet.
    pub total: u32,
}

fn is_target_dummy(name: &str) -> bool {
    let plain: String = name.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
    plain.starts_with("targetdummy")
}

impl ModTeam {
    /// The team as a comparable key: names ignore case (the game shows "Abrams" and "ABRAMS").
    fn key(&self) -> String {
        let mut names: Vec<String> = self.enemies.iter().map(|n| n.to_lowercase()).collect();
        names.sort();
        format!("{}:{}", self.total, names.join(","))
    }
}

/// Parses "[DeadlockStats] enemies 5/6: Abrams, Haze, ..." (the part after "enemies").
pub fn parse_team(line: &str) -> Option<ModTeam> {
    let rest = line.split("[DeadlockStats] enemies ").nth(1)?;
    let (count, names) = rest.split_once(':')?;
    let (_, total) = count.trim().split_once('/')?;
    let total = total.trim().parse().ok()?;
    let enemies = names.split(',').map(str::trim).filter(|n| !n.is_empty()).map(String::from).collect();
    Some(ModTeam { enemies, total })
}

/// The clipboard while it holds the build for the mod.
struct Lent {
    id: u64,
    build: String,
    original: clipboard::Saved,
}

#[derive(Default)]
pub struct AutoLoad {
    /// The build for the current match.
    pending: Mutex<Option<String>>,
    lent: Mutex<Option<Lent>>,
    /// Hero names in the language of the game client → English names.
    names: heronames::Translator,
    /// When the mod asked for a build that was not ready yet.
    wanted: Mutex<Option<Instant>>,
    next_lend: AtomicU64,
    /// Automatic loading is on (Settings); without it only the shop button gets a build.
    auto: AtomicBool,
    /// A match runs; the enemy team is only taken then (the hideout has a top bar too).
    in_match: AtomicBool,
    team: Mutex<ModTeam>,
    /// Teams that belong to no new match: the last one read outside a match (the hideout) and
    /// the last match's. Keys from `ModTeam::key`, before translation.
    stale: Mutex<Stale>,
}

#[derive(Default)]
struct Stale {
    outside: Option<String>,
    previous: Option<String>,
    /// Key of the current match's team, and the last key that was ignored (logged once).
    current: Option<String>,
    ignored: Option<String>,
    /// The match `current` and `previous` belong to.
    match_id: Option<u64>,
    /// The team of a match the player came back to (the game was restarted): never stale.
    resumed: Option<String>,
}

impl AutoLoad {
    pub fn set_auto(&self, enabled: bool) {
        self.auto.store(enabled, Ordering::Relaxed);
    }

    pub fn auto(&self) -> bool {
        self.auto.load(Ordering::Relaxed)
    }

    pub fn in_match(&self) -> bool {
        self.in_match.load(Ordering::Relaxed)
    }

    /// Keeps `build` ready for the automatic load and for the shop button. A newer build (the
    /// enemy team became known) replaces the older one; the match end clears it.
    pub fn offer(self: &Arc<Self>, build: String, enemies: usize) {
        let len = build.len();
        let old = self.pending.lock().expect("lock").replace(build);
        let what = if old.is_none() { "ready" } else { "replaced" };
        crate::log_line(format_args!("[autoload] build {what} ({len} characters, against {enemies} enemies)"));
        let waiting = self.wanted.lock().expect("lock").take().is_some_and(|at| at.elapsed() < WANT_TIMEOUT);
        if waiting {
            self.lend();
        }
    }

    /// The enemy team the mod reported for this match (empty before it did).
    pub fn team(&self) -> ModTeam {
        self.team.lock().expect("lock").clone()
    }

    /// Called on every game state change.
    pub fn set_in_match(&self, in_match: bool, match_id: Option<u64>) {
        let was_in_match = self.in_match.swap(in_match, Ordering::Relaxed);
        if !in_match || match_id.is_none() {
            return;
        }
        let mut stale = self.stale.lock().expect("lock");
        if stale.match_id != match_id {
            stale.match_id = match_id;
            stale.resumed = None;
        } else if !was_in_match && stale.current.is_none() && stale.previous.is_some() {
            // Back in the same match: its team is this match's team, not the last one's.
            stale.resumed = stale.previous.take();
            crate::log_line(format_args!("[autoload] back in the same match"));
        }
    }

    /// Called for every "[DeadlockStats] ..." line of console.log. Returns the enemy team when the
    /// line changed it.
    /// `game` is the game folder; its localization files turn hero names from a client in another
    /// language into the English names the API uses.
    pub fn on_mod_line(self: &Arc<Self>, line: &str, game: Option<&Path>) -> Option<ModTeam> {
        if line.contains("[DeadlockStats] enemies ") {
            let mut team = parse_team(line)?;
            // The hideout's and the practice range's target dummies are no enemy team.
            if !team.enemies.is_empty() && team.enemies.iter().all(|n| is_target_dummy(n)) {
                return None;
            }
            let key = team.key();
            {
                let mut stale = self.stale.lock().expect("lock");
                if !self.in_match.load(Ordering::Relaxed) {
                    stale.outside = Some(key);
                    return None;
                }
                let known_stale = stale.outside.as_ref() == Some(&key) || stale.previous.as_ref() == Some(&key);
                if known_stale && stale.resumed.as_ref() != Some(&key) {
                    if stale.ignored.as_ref() != Some(&key) {
                        crate::log_line(format_args!(
                            "[autoload] ignored the top bar of the hideout or the last match ({}/{})",
                            team.enemies.len(),
                            team.total
                        ));
                        stale.ignored = Some(key);
                    }
                    return None;
                }
                stale.current = Some(key);
            }
            team.enemies = self.names.to_english(game, team.enemies);
            let mut current = self.team.lock().expect("lock");
            if *current == team {
                return None;
            }
            *current = team.clone();
            crate::log_line(format_args!(
                "[autoload] enemy team from the game: {}/{}: {}",
                team.enemies.len(),
                team.total,
                team.enemies.join(", ")
            ));
            return Some(team);
        }
        if line.contains("[DeadlockStats] want build") {
            if line.contains("(auto)") && !self.auto.load(Ordering::Relaxed) {
                return None;
            }
            self.lend();
        } else if line.contains("[DeadlockStats] done ") {
            *self.wanted.lock().expect("lock") = None;
            self.take_back();
        }
        None
    }

    /// The match is over (or the game closed): no build is kept for it any more. Returns true
    /// when this cleared a reported enemy team.
    pub fn on_match_over(&self) -> bool {
        if self.pending.lock().expect("lock").take().is_some() {
            crate::log_line(format_args!("[autoload] match over, build dropped"));
        }
        *self.wanted.lock().expect("lock") = None;
        self.take_back();
        {
            let mut stale = self.stale.lock().expect("lock");
            if let Some(current) = stale.current.take() {
                stale.previous = Some(current);
            }
            stale.ignored = None;
        }
        let mut team = self.team.lock().expect("lock");
        let had = *team != ModTeam::default();
        *team = ModTeam::default();
        had
    }

    /// Puts the build on the clipboard for the mod and remembers what the player had there.
    fn lend(self: &Arc<Self>) {
        let ready = self.pending.lock().expect("lock").clone();
        let Some(build) = ready else {
            crate::log_line(format_args!("[autoload] the mod asked for a build, none is ready yet"));
            *self.wanted.lock().expect("lock") = Some(Instant::now());
            return;
        };
        let mut lent = self.lent.lock().expect("lock");
        if lent.as_ref().is_some_and(|l| l.build == build) {
            return; // Still on the clipboard from an earlier request.
        }
        let original = match lent.take() {
            Some(old) => old.original,
            None => match clipboard::save() {
                Ok(saved) => saved,
                Err(error) => {
                    crate::log_line(format_args!("[autoload] saving the clipboard: {error}; the build is not loaded"));
                    return;
                }
            },
        };
        if let Err(error) = clipboard::write(&build) {
            crate::log_line(format_args!("[autoload] copying the build: {error}"));
            let _ = clipboard::put_back(&original);
            return;
        }
        let id = self.next_lend.fetch_add(1, Ordering::Relaxed);
        crate::log_line(format_args!("[autoload] build on the clipboard for the mod"));
        *lent = Some(Lent { id, build, original });
        drop(lent);

        // Takes the clipboard back if the mod never reports.
        let this = self.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(LEND_TIMEOUT).await;
            let expired = {
                let mut lent = this.lent.lock().expect("lock");
                if lent.as_ref().is_some_and(|l| l.id == id) { lent.take() } else { None }
            };
            if let Some(lent) = expired {
                give_back(lent);
            }
        });
    }

    /// Gives the player's clipboard back now, also when the app ends.
    pub fn take_back(&self) {
        let lent = self.lent.lock().expect("lock").take();
        if let Some(lent) = lent {
            give_back(lent);
        }
    }
}

/// Puts the player's clipboard back, unless they copied something new in the meantime.
fn give_back(lent: Lent) {
    match clipboard::read() {
        Ok(Content::Text(text)) if text == lent.build => {
            match clipboard::put_back(&lent.original) {
                Ok(()) => crate::log_line(format_args!("[autoload] clipboard given back")),
                Err(error) => crate::log_line(format_args!("[autoload] putting the clipboard back: {error}")),
            }
        }
        Ok(_) => {}
        Err(error) => crate::log_line(format_args!("[autoload] reading the clipboard: {error}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_enemy_team() {
        let team = parse_team("12/16 18:59:41 [PanoramaScript] [DeadlockStats] enemies 2/6: Abrams, Mo & Krill").unwrap();
        assert_eq!(team, ModTeam { enemies: vec!["Abrams".into(), "Mo & Krill".into()], total: 6 });
        let none = parse_team("[DeadlockStats] enemies 0/6: ").unwrap();
        assert_eq!(none, ModTeam { enemies: vec![], total: 6 });
        assert!(parse_team("[DeadlockStats] want build (auto)").is_none());
    }

    #[test]
    fn takes_the_team_only_in_a_match() {
        let load = Arc::new(AutoLoad::default());
        assert!(load.on_mod_line("[DeadlockStats] enemies 1/1: Abrams", None).is_none());
        load.set_in_match(true, Some(1));
        assert!(load.on_mod_line("[DeadlockStats] enemies 2/6: Haze, Abrams", None).is_some());
        assert!(load.on_mod_line("[DeadlockStats] enemies 2/6: Haze, Abrams", None).is_none());
        assert!(load.on_match_over());
        assert_eq!(load.team(), ModTeam::default());
    }

    #[test]
    fn ignores_the_hideout_and_the_last_match() {
        let load = Arc::new(AutoLoad::default());
        // The hideout's bot, then a match against six heroes.
        assert!(load.on_mod_line("[DeadlockStats] enemies 1/1: Abrams", None).is_none());
        load.set_in_match(true, Some(1));
        assert!(load.on_mod_line("[DeadlockStats] enemies 1/1: ABRAMS", None).is_none());
        let six = "[DeadlockStats] enemies 6/6: Graves, Bebop, Grey Talon, Mirage, Rat King, Seven";
        assert_eq!(load.on_mod_line(six, None).unwrap().enemies.len(), 6);
        load.set_in_match(false, None);
        load.on_match_over();
        // The next match starts while the top bar still shows the last one.
        load.set_in_match(true, Some(2));
        assert!(load.on_mod_line(&six.to_uppercase().replace("[DEADLOCKSTATS] ENEMIES", "[DeadlockStats] enemies"), None).is_none());
        let next = load.on_mod_line("[DeadlockStats] enemies 6/6: Dynamo, Haze, Calico, Vindicta, Yamato, Graves", None);
        assert_eq!(next.unwrap().enemies[0], "Dynamo");
    }

    #[test]
    fn takes_the_same_team_again_after_a_reconnect() {
        let load = Arc::new(AutoLoad::default());
        let six = "[DeadlockStats] enemies 6/6: Graves, Bebop, Grey Talon, Mirage, Rat King, Seven";
        load.set_in_match(true, Some(1));
        assert!(load.on_mod_line(six, None).is_some());
        // The game closes and starts again; its top bar is read before the app knows the match runs.
        load.set_in_match(false, None);
        assert!(load.on_match_over());
        assert!(load.on_mod_line(six, None).is_none());
        load.set_in_match(true, Some(1));
        assert_eq!(load.on_mod_line(six, None).unwrap().enemies.len(), 6);
        // The match after that must not take it over.
        load.set_in_match(false, None);
        load.on_match_over();
        load.set_in_match(true, Some(2));
        assert!(load.on_mod_line(six, None).is_none());
    }

    #[test]
    fn ignores_target_dummies() {
        let load = Arc::new(AutoLoad::default());
        load.set_in_match(true, Some(1));
        assert!(load.on_mod_line("[DeadlockStats] enemies 3/3: TargetDummy, TargetDummy, Target Dummy", None).is_none());
        let team = load.on_mod_line("[DeadlockStats] enemies 5/6: Drifter, Mo & Krill, Graves, Silver, Seven", None);
        assert_eq!(team.unwrap().enemies.len(), 5);
    }
}
