//! The app's own log file, `logs/deadlock-stats.log` in the app config folder. Every line of
//! `log_line` goes there with the time, so a failure in a real match can be looked at afterwards.
//! It stays on this computer. Above `MAX_BYTES` at startup the file moves to `.old.log`, so at
//! most two files are kept.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_BYTES: u64 = 5 * 1024 * 1024;
static FILE: OnceLock<Mutex<File>> = OnceLock::new();

/// Opens the log file in `config_dir/logs`. Logging to the file stays off if that fails.
pub fn open(config_dir: &Path) -> std::io::Result<()> {
    let dir = config_dir.join("logs");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join("deadlock-stats.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > MAX_BYTES) {
        std::fs::rename(&path, dir.join("deadlock-stats.old.log"))?;
    }
    let file = OpenOptions::new().create(true).append(true).open(path)?;
    let _ = FILE.set(Mutex::new(file));
    Ok(())
}

/// Appends one line with its time; does nothing before `open`.
pub fn write(line: &str, stamp: &str) {
    if let Some(file) = FILE.get()
        && let Ok(mut file) = file.lock()
    {
        let _ = writeln!(file, "{stamp} {line}");
    }
}

/// The current time as "2026-12-21 04:20:05Z" (UTC; no time zone data needed).
pub fn now_stamp() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    stamp(secs)
}

fn stamp(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rest = secs % 86_400;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02} {:02}:{:02}:{:02}Z", rest / 3600, rest % 3600 / 60, rest % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_utc_time() {
        assert_eq!(stamp(0), "1970-01-01 00:00:00Z");
        assert_eq!(stamp(951_782_400), "2000-02-29 00:00:00Z");
        assert_eq!(stamp(1_797_826_805), "2026-12-21 04:20:05Z");
    }

    #[test]
    fn writes_and_rotates() {
        let dir = std::env::temp_dir().join(format!("deadlock-stats-logfile-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("logs")).unwrap();
        std::fs::write(dir.join("logs/deadlock-stats.log"), vec![b'x'; MAX_BYTES as usize + 1]).unwrap();
        open(&dir).unwrap();
        write("[roster] attempt 1", "2026-12-21 03:40:05Z");
        assert!(dir.join("logs/deadlock-stats.old.log").exists());
        let text = std::fs::read_to_string(dir.join("logs/deadlock-stats.log")).unwrap();
        // Other tests log at the same time, so the line need not be the only one.
        assert!(text.lines().any(|l| l == "2026-12-21 03:40:05Z [roster] attempt 1"));
        assert!(text.len() < 10_000);
        std::fs::remove_dir_all(&dir).ok();
    }
}
