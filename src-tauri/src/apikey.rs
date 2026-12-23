//! The optional key for deadlock-api.com. The one saved in Settings lies in a file of its own
//! (`api-key.txt` in the config directory), apart from `settings.json`, which people attach to
//! bug reports; without it the `DEADLOCK_API_KEY` environment variable counts. The key is never
//! logged and never handed to the UI, which only learns where it comes from.

use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const API_KEY_ENV: &str = "DEADLOCK_API_KEY";
const MAX_LEN: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum KeySource {
    Saved,
    Env,
}

fn file(config_dir: &Path) -> PathBuf {
    config_dir.join("api-key.txt")
}

/// The key without the spaces a paste brings along. Anything that cannot be sent as a header is
/// refused here, because it would fail every request.
pub fn clean(input: &str) -> Result<String, String> {
    let key = input.trim();
    if key.is_empty() {
        return Err("Paste a key first.".into());
    }
    if key.len() > MAX_LEN || !key.chars().all(|c| c.is_ascii_graphic()) {
        return Err("This does not look like an API key.".into());
    }
    Ok(key.to_string())
}

pub fn from_env() -> Option<String> {
    clean(&std::env::var(API_KEY_ENV).ok()?).ok()
}

/// The key to use and where it comes from: the saved one first, then the environment.
pub fn load(config_dir: &Path) -> Option<(String, KeySource)> {
    let saved = std::fs::read_to_string(file(config_dir)).ok().and_then(|text| clean(&text).ok());
    saved.map(|key| (key, KeySource::Saved)).or_else(|| from_env().map(|key| (key, KeySource::Env)))
}

pub fn save(config_dir: &Path, key: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(config_dir)?;
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    // On Windows the user's AppData folder is already closed to other accounts.
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(file(config_dir))?.write_all(key.as_bytes())
}

pub fn remove(config_dir: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(file(config_dir)) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// What deadlock-api.com's answer on a route that needs a key says about the key. It answers
/// every request with 403 when a key has the right form but does not exist, so saving a mistyped
/// one would take the whole app offline; a key of another form it ignores without a word.
pub fn verdict(status: u16, body: &str) -> Result<(), String> {
    match status {
        403 if body.contains("Invalid API key") => Err("deadlock-api.com does not know this key. Check that you copied all of it.".into()),
        401 if body.contains("Missing authentication") => Err("deadlock-api.com does not recognize this as an API key. Check that you copied all of it.".into()),
        429 | 500.. => Err(format!("deadlock-api.com could not check the key right now (HTTP {status}). Try again in a minute.")),
        // A key without a Patreon membership may be refused on that route and is still valid.
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pasted_key_is_trimmed_and_checked() {
        assert_eq!(clean("  abc-123\r\n").as_deref(), Ok("abc-123"));
        for bad in ["", "   ", "two words", "line\nbreak", "schlüssel", &"x".repeat(MAX_LEN + 1)] {
            assert!(clean(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn a_saved_key_survives_until_it_is_removed() {
        let dir = std::env::temp_dir().join(format!("deadlock-stats-key-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        remove(&dir).expect("nothing to remove is fine");
        save(&dir, "a-longer-first-key").expect("save");
        save(&dir, "second").expect("save again");
        assert_eq!(load(&dir), Some(("second".into(), KeySource::Saved)));
        remove(&dir).expect("remove");
        assert_ne!(load(&dir).map(|(_, source)| source), Some(KeySource::Saved));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_a_refused_key_is_refused() {
        // Answers seen on 2026-12-23 for a made-up UUID and for "invalid".
        assert!(verdict(403, r#"{"status":403,"error":"Invalid API key"}"#).is_err());
        assert!(verdict(401, r#"{"status":401,"error":"Missing authentication token"}"#).is_err());
        assert!(verdict(503, "").is_err());
        assert!(verdict(200, "[]").is_ok());
        assert!(verdict(403, r#"{"status":403,"error":"No active membership"}"#).is_ok());
    }
}
