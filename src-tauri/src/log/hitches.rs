//! Deadlock's own performance notes in console.log. For every frame that took far too long the
//! game writes a "Framerate spike report": the frame's length, then where the time went, biggest
//! part first. After a match it writes the average frame rate.
//!
//! The app keeps them in its log file together with whether the overlay was visible, so a match
//! shows afterwards if the overlay has anything to do with them.

use regex::Regex;
use std::sync::LazyLock;
use std::time::Duration;

static FRAME_TOTAL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"FrameTotal:\s+(\d+(?:\.\d+)?)ms, tolerance").expect("valid"));
static PART: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s(\d+(?:\.\d+)?)ms\s+[\d.]+%\s+[\d.]+ms\s+(\S.*)$").expect("valid"));

/// Matches shorter than this get no summary: connecting to a party's hideout looks like a match
/// for a second.
const MIN_MATCH: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq)]
pub enum PerfNote {
    /// A frame that took far too long, and the part that took most of it.
    Hitch { ms: f32, part: String, part_ms: f32 },
    /// "Avg=118.8, P1=69.5", after a match.
    Fps(String),
}

/// Reads the notes line by line; a report spans several lines.
#[derive(Default)]
pub struct PerfReader {
    /// Length of the frame whose biggest part is still to come.
    pending: Option<f32>,
}

impl PerfReader {
    pub fn read(&mut self, line: &str) -> Option<PerfNote> {
        if let Some(ms) = self.pending {
            if let Some(caps) = PART.captures(line) {
                self.pending = None;
                return Some(PerfNote::Hitch { ms, part: caps[2].to_string(), part_ms: caps[1].parse().ok()? });
            }
        }
        // Plain searches first: this runs for every line of the log.
        if line.contains("FrameTotal:") {
            self.pending = FRAME_TOTAL.captures(line).and_then(|caps| caps[1].parse().ok());
        } else if line.contains("[VProf] FPS: ") {
            return line.split("[VProf] FPS: ").nth(1).map(|rest| PerfNote::Fps(rest.to_string()));
        }
        None
    }
}

/// What the player had on screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum View {
    WithOverlay,
    WithoutOverlay,
    /// Another window is in front; Deadlock then runs slower on purpose.
    OtherWindow,
}

impl View {
    fn text(self) -> &'static str {
        match self {
            View::WithOverlay => "overlay visible",
            View::WithoutOverlay => "no overlay",
            View::OtherWindow => "another window in front",
        }
    }
}

/// Hitches and time of the current match, per view.
#[derive(Default)]
pub struct HitchTally {
    seen: [(u32, Duration); 3],
}

impl HitchTally {
    pub fn add_time(&mut self, view: View, time: Duration) {
        self.seen[view as usize].1 += time;
    }

    /// Counts a hitch and returns its line for the log file. `view` is None outside a match.
    pub fn add_hitch(&mut self, ms: f32, part: &str, part_ms: f32, view: Option<View>) -> String {
        if let Some(view) = view {
            self.seen[view as usize].0 += 1;
        }
        format!("{ms:.0} ms frame ({part} {part_ms:.0} ms), {}", view.map_or("not in a match", View::text))
    }

    /// The match is over: its summary, and a fresh start for the next one.
    pub fn finish(&mut self) -> Option<String> {
        let seen = std::mem::take(self).seen;
        if seen.iter().map(|(_, time)| *time).sum::<Duration>() < MIN_MATCH {
            return None;
        }
        let parts: Vec<String> = [View::WithOverlay, View::WithoutOverlay, View::OtherWindow]
            .into_iter()
            .map(|view| {
                let (count, time) = seen[view as usize];
                format!("{count} in {:.1} min with {}", time.as_secs_f32() / 60.0, view.text())
            })
            .collect();
        Some(format!("long frames this match: {}", parts.join(", ")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_spike_report_and_the_frame_rate() {
        let mut reader = PerfReader::default();
        let notes: Vec<PerfNote> = [
            "12/23 00:25:18 Framerate spike report",
            "12/23 00:25:18 FrameTotal:  205.38ms, tolerance:   20.54ms",
            "12/23 00:25:18",
            "12/23 00:25:18 excl ms   excl %   incl ms   group",
            "12/23 00:25:18 --------  -------  --------  --------------",
            "12/23 00:25:18 201.90ms   98.31%  203.94ms  Client Rendering",
            "12/23 00:25:18   1.40ms    0.68%    1.90ms  PanoramaUI",
            "12/23 01:11:54 [VProf] FPS: Avg=118.8, P1=69.5",
            "12/23 01:11:54 [VProf]           FrameTotal   8.42  14.40   325052   8.42  14.40",
        ]
        .iter()
        .filter_map(|line| reader.read(line))
        .collect();
        assert_eq!(
            notes,
            vec![
                PerfNote::Hitch { ms: 205.38, part: "Client Rendering".into(), part_ms: 201.9 },
                PerfNote::Fps("Avg=118.8, P1=69.5".into()),
            ]
        );
    }

    #[test]
    fn sums_up_a_match_by_view() {
        let mut tally = HitchTally::default();
        tally.add_time(View::WithOverlay, Duration::from_secs(90));
        tally.add_time(View::WithoutOverlay, Duration::from_secs(30));
        let line = tally.add_hitch(205.38, "Client Rendering", 201.9, Some(View::WithOverlay));
        assert_eq!(line, "205 ms frame (Client Rendering 202 ms), overlay visible");
        tally.add_hitch(110.0, "PanoramaUI", 101.0, None);
        assert_eq!(
            tally.finish().as_deref(),
            Some("long frames this match: 1 in 1.5 min with overlay visible, 0 in 0.5 min with no overlay, 0 in 0.0 min with another window in front")
        );
        assert_eq!(tally.finish(), None, "starts over");
    }
}
