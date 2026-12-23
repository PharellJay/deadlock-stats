//! The player's own souls during a match, for the overlay's comparison with their rank.
//!
//! The build loader mod logs "[DeadlockStats] souls 754 12,345" every five seconds: the match clock in
//! seconds and the text of the player's entry in the game's top bar.

use std::sync::Mutex;

/// The player's souls at a moment of the match.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveSouls {
    pub clock_s: u32,
    pub souls: u32,
}

/// Parses the mod's line. The text is what the game shows: "600", "12,345", "12.345" or "12.3k".
pub fn parse(line: &str) -> Option<LiveSouls> {
    let (clock, text) = line.split("[DeadlockStats] souls ").nth(1)?.split_once(' ')?;
    Some(LiveSouls { clock_s: clock.parse().ok()?, souls: parse_number(text.trim())? })
}

/// Before a "k" a dot or comma is the decimal mark, otherwise it only groups the digits.
fn parse_number(text: &str) -> Option<u32> {
    if let Some(thousands) = text.strip_suffix(['k', 'K']) {
        let value: f64 = thousands.replace(',', ".").parse().ok()?;
        return (0.0..1000.0).contains(&value).then(|| (value * 1000.0).round() as u32);
    }
    let digits: String = text.chars().filter(|c| !matches!(c, ',' | '.' | '\'' | '’') && !c.is_whitespace()).collect();
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

/// How often the value goes to the app's log file, in match seconds.
const LOG_EVERY_S: u32 = 300;

#[derive(Default)]
struct Match {
    last: Option<LiveSouls>,
    highest: u32,
    logged_at: Option<u32>,
    unreliable: bool,
}

#[derive(Default)]
pub struct SoulsTracker(Mutex<Match>);

impl SoulsTracker {
    /// Takes a line of the mod; returns the value when it is new. Only call it during a match.
    pub fn on_mod_line(&self, line: &str) -> Option<LiveSouls> {
        let now = parse(line)?;
        let mut state = self.0.lock().expect("lock");
        if state.last.is_some_and(|last| now.clock_s < last.clock_s) {
            *state = Match::default();
        }
        if state.unreliable || state.last == Some(now) {
            return None;
        }
        // Souls earned over the match only dip a little (a death drops the unsecured ones). A
        // number that falls to half is something else, such as the souls left to spend.
        if state.highest >= 3000 && now.souls < state.highest / 2 {
            state.unreliable = true;
            crate::log_line(format_args!(
                "[souls] fell from {} to {} at {} s: not the souls earned, not shown in this match",
                state.highest, now.souls, now.clock_s
            ));
            return None;
        }
        state.highest = state.highest.max(now.souls);
        if state.logged_at.is_none_or(|at| now.clock_s >= at + LOG_EVERY_S) {
            state.logged_at = Some(now.clock_s);
            crate::log_line(format_args!("[souls] {} at {} s", now.souls, now.clock_s));
        }
        state.last = Some(now);
        Some(now)
    }

    /// The match is over: nothing carries over to the next one.
    pub fn reset(&self) {
        *self.0.lock().expect("lock") = Match::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_numbers_the_game_shows() {
        let line = |text: &str| parse(&format!("12/23 10:00:00 [PanoramaScript] [DeadlockStats] souls 754 {text}")).map(|s| s.souls);
        assert_eq!(line("600"), Some(600));
        assert_eq!(line("12,345"), Some(12_345));
        assert_eq!(line("12.345"), Some(12_345));
        assert_eq!(line("12\u{a0}345"), Some(12_345));
        assert_eq!(line("12.3k"), Some(12_300));
        assert_eq!(line("12,3k"), Some(12_300));
        assert_eq!(line("abc"), None);
        assert_eq!(line("-5"), None);
        assert_eq!(parse("[DeadlockStats] souls"), None);
        assert_eq!(parse("[DeadlockStats] enemies 6/6: Abrams"), None);
    }

    #[test]
    fn new_values_only_and_no_souls_to_spend() {
        let tracker = SoulsTracker::default();
        let at = |clock: u32, souls: u32| tracker.on_mod_line(&format!("[DeadlockStats] souls {clock} {souls}")).map(|s| s.souls);
        assert_eq!(at(5, 600), Some(600));
        assert_eq!(at(5, 600), None);
        assert_eq!(at(600, 6000), Some(6000));
        assert_eq!(at(605, 5200), Some(5200)); // a death
        assert_eq!(at(610, 900), None); // spent in the shop
        assert_eq!(at(615, 7000), None); // and hidden for the rest of the match
        assert_eq!(at(3, 600), Some(600)); // the clock went back: a new match
        tracker.reset();
        assert_eq!(at(3, 600), Some(600));
    }
}
