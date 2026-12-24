//! Deadlock loads mods only when `game/citadel/gameinfo.gi` lists `Game citadel/addons` in its
//! `SearchPaths`. Mod managers add that line, and a Steam update that replaces the file takes it
//! out again: from then on the build loader stays silent without an error.
//!
//! `addons_state` only reads the file. `enable_addons`, the player's click in Settings, adds the
//! one line inside `SearchPaths` and nothing else: the game refuses matchmaking when other parts
//! of the file change. A copy of the file goes to Deadlock Stats' backups folder first.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const ADDONS: &str = "citadel/addons";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AddonsState {
    /// `Game citadel/addons` is in the search paths: mods load.
    Enabled,
    /// The line is missing: Deadlock ignores every mod in the addons folder.
    Missing,
    /// No readable `gameinfo.gi` with a `SearchPaths` block.
    Unknown,
}

pub fn gameinfo_path(game: &Path) -> PathBuf {
    crate::steam::citadel_dir(game).join("gameinfo.gi")
}

pub fn addons_state(game: &Path) -> AddonsState {
    match std::fs::read_to_string(gameinfo_path(game)) {
        Ok(text) => state_of(&text),
        Err(_) => AddonsState::Unknown,
    }
}

fn state_of(text: &str) -> AddonsState {
    let Some((start, end)) = search_paths(text) else {
        return AddonsState::Unknown;
    };
    if text[start..end].lines().any(is_addons_line) {
        AddonsState::Enabled
    } else {
        AddonsState::Missing
    }
}

/// The text between the braces of the first `SearchPaths` block, as byte offsets.
fn search_paths(text: &str) -> Option<(usize, usize)> {
    let mut offset = 0;
    let mut found = None;
    for line in text.split_inclusive('\n') {
        if strip_comment(line).trim().trim_matches('"').eq_ignore_ascii_case("SearchPaths") {
            found = Some(offset + line.len());
            break;
        }
        offset += line.len();
    }
    let after = found?;
    let open = after + text[after..].find('{')?;
    let close = open + text[open..].find('}')?;
    Some((open + 1, close))
}

fn strip_comment(line: &str) -> &str {
    line.split("//").next().unwrap_or("")
}

fn tokens(line: &str) -> Vec<String> {
    strip_comment(line).split_whitespace().map(|t| t.trim_matches('"').to_ascii_lowercase()).collect()
}

fn is_addons_line(line: &str) -> bool {
    let t = tokens(line);
    t.len() >= 2 && t[0] == "game" && t[1] == ADDONS
}

/// The file with `Game citadel/addons` added, or None when it is there already or the file has no
/// `SearchPaths`. The line goes before the first path that is not a language or low-violence
/// entry (in an untouched file that is `Game citadel`), with that line's indentation.
pub fn with_addons(text: &str) -> Option<String> {
    if state_of(text) != AddonsState::Missing {
        return None;
    }
    let (start, end) = search_paths(text)?;
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let block = &text[start..end];
    let mut offset = start;
    let mut insert_at = None;
    let mut indent = "\t\t\t";
    for line in block.split_inclusive('\n') {
        let t = tokens(line);
        if let Some(first) = t.first()
            && !first.starts_with("game_")
        {
            insert_at = Some(offset);
            indent = &line[..line.len() - line.trim_start().len()];
            break;
        }
        offset += line.len();
    }
    // A block with only language entries: add the line at its end.
    let at = insert_at.unwrap_or_else(|| {
        let before_close = text[..end].rfind('\n').map_or(end, |i| i + 1);
        before_close.max(start)
    });
    let line = format!("{indent}Game                {ADDONS}{newline}");
    let mut out = String::with_capacity(text.len() + line.len());
    out.push_str(&text[..at]);
    out.push_str(&line);
    out.push_str(&text[at..]);
    Some(out)
}

/// Adds `Game citadel/addons` to `gameinfo.gi`, keeping a copy of the old file in `backup_dir`.
/// Takes effect the next time Deadlock starts.
pub fn enable_addons(game: &Path, backup_dir: &Path) -> Result<AddonsState, String> {
    let file = gameinfo_path(game);
    let text = std::fs::read_to_string(&file).map_err(|e| format!("Could not read {}: {e}", file.display()))?;
    let Some(changed) = with_addons(&text) else {
        return match state_of(&text) {
            AddonsState::Enabled => Ok(AddonsState::Enabled),
            _ => Err("gameinfo.gi has no SearchPaths block. Verify the game files in Steam, then try again.".into()),
        };
    };
    std::fs::create_dir_all(backup_dir).map_err(|e| format!("Could not create {}: {e}", backup_dir.display()))?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let backup = backup_dir.join(format!("gameinfo-{stamp}.gi"));
    std::fs::write(&backup, &text).map_err(|e| format!("Could not back up gameinfo.gi: {e}"))?;
    let temp = file.with_extension("gi.deadlock-stats");
    std::fs::write(&temp, &changed).map_err(|e| format!("Could not write {}: {e}", temp.display()))?;
    std::fs::rename(&temp, &file).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        format!("Could not replace {}: {e}", file.display())
    })?;
    crate::log_line(format_args!("[gameinfo] added Game citadel/addons, backup at {}", backup.display()));
    Ok(addons_state(game))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The search paths as Valve ships them (GameTracking-Deadlock), comments included.
    const VANILLA: &str = "\"GameInfo\"\n{\n\tFileSystem\n\t{\n\t\t// Search paths are relative to the exe directory\\..\\\n\t\tSearchPaths\n\t\t{\n\t\t\t// These are optional language paths.\n\t\t\tGame_UILanguage\t\tcitadel_*LANGUAGE*\n\n\t\t\t// These are optional low-violence paths.\n\t\t\tGame_LowViolence\tcitadel_lv\n\n\t\t\tGame\t\t\t\tcitadel\n\t\t\tGame\t\t\t\tcore\n\t\t}\n\n\t\t\"UserSettingsPathID\"\t\t\"USRLOCAL\"\n\t}\n}\n";

    #[test]
    fn finds_the_addons_line() {
        assert_eq!(state_of(VANILLA), AddonsState::Missing);
        let modded = VANILLA.replace("\t\t\tGame\t\t\t\tcitadel\n", "\t\t\tGame citadel/addons\n\t\t\tGame\t\t\t\tcitadel\n");
        assert_eq!(state_of(&modded), AddonsState::Enabled);
        assert_eq!(state_of("\"GameInfo\" { }"), AddonsState::Unknown);
        // A commented-out line does not count.
        let commented = VANILLA.replace("\t\t\tGame\t\t\t\tcitadel\n", "\t\t\t// Game citadel/addons\n\t\t\tGame\t\t\t\tcitadel\n");
        assert_eq!(state_of(&commented), AddonsState::Missing);
    }

    #[test]
    fn adds_one_line_before_game_citadel() {
        let fixed = with_addons(VANILLA).expect("changed");
        assert_eq!(state_of(&fixed), AddonsState::Enabled);
        assert_eq!(fixed.len(), VANILLA.len() + "\t\t\tGame                citadel/addons\n".len());
        assert!(fixed.contains("citadel_lv\n\n\t\t\tGame                citadel/addons\n\t\t\tGame\t\t\t\tcitadel\n"));
        // Everything outside the added line is unchanged.
        assert_eq!(fixed.replace("\t\t\tGame                citadel/addons\n", ""), VANILLA);
        assert_eq!(with_addons(&fixed), None);
    }

    #[test]
    fn keeps_crlf_line_endings() {
        let crlf = VANILLA.replace('\n', "\r\n");
        let fixed = with_addons(&crlf).expect("changed");
        assert!(fixed.contains("Game                citadel/addons\r\n"));
        assert_eq!(fixed.matches('\n').count(), fixed.matches("\r\n").count());
    }

    #[test]
    fn writes_a_backup_first() {
        let game = std::env::temp_dir().join(format!("deadlock-stats-gameinfo-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&game);
        std::fs::create_dir_all(crate::steam::citadel_dir(&game)).unwrap();
        std::fs::write(gameinfo_path(&game), VANILLA).unwrap();
        let backups = game.join("backups");
        assert_eq!(enable_addons(&game, &backups).unwrap(), AddonsState::Enabled);
        assert_eq!(addons_state(&game), AddonsState::Enabled);
        let saved: Vec<_> = std::fs::read_dir(&backups).unwrap().filter_map(Result::ok).collect();
        assert_eq!(saved.len(), 1);
        assert_eq!(std::fs::read_to_string(saved[0].path()).unwrap(), VANILLA);
        // A second click changes nothing and writes no second backup.
        assert_eq!(enable_addons(&game, &backups).unwrap(), AddonsState::Enabled);
        assert_eq!(std::fs::read_dir(&backups).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&game);
    }
}
