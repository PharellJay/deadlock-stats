//! Finds the Deadlock install through Steam's library list. Read-only.

use regex::Regex;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

static LIBRARY_PATH: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#""path"\s+"([^"]+)""#).expect("regex"));

fn steam_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Ok(dir) = std::env::var(var) {
            roots.push(PathBuf::from(dir).join("Steam"));
        }
    }
    roots.push(PathBuf::from(r"C:\Program Files (x86)\Steam"));
    roots.dedup();
    roots
}

/// Library folders listed in `steamapps/libraryfolders.vdf`, the Steam root first.
pub fn library_folders(steam_root: &Path) -> Vec<PathBuf> {
    let mut libraries = vec![steam_root.to_path_buf()];
    if let Ok(text) = std::fs::read_to_string(steam_root.join("steamapps").join("libraryfolders.vdf")) {
        libraries.extend(parse_library_paths(&text));
    }
    libraries.dedup();
    libraries
}

pub fn parse_library_paths(vdf: &str) -> Vec<PathBuf> {
    LIBRARY_PATH
        .captures_iter(vdf)
        .map(|caps| PathBuf::from(caps[1].replace(r"\\", r"\")))
        .collect()
}

pub fn is_game_dir(path: &Path) -> bool {
    path.join("game").join("citadel").is_dir()
}

pub fn detect_game_path() -> Option<PathBuf> {
    steam_roots()
        .into_iter()
        .filter(|root| root.is_dir())
        .flat_map(|root| library_folders(&root))
        .map(|library| library.join("steamapps").join("common").join("Deadlock"))
        .find(|candidate| is_game_dir(candidate))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_library_paths_from_vdf() {
        let vdf = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"C:\\\\Program Files (x86)\\\\Steam\"\n\t}\n\t\"1\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\SteamLibrary\"\n\t}\n}\n";
        let paths = parse_library_paths(vdf);
        assert_eq!(paths, vec![
            PathBuf::from(r"C:\Program Files (x86)\Steam"),
            PathBuf::from(r"D:\SteamLibrary"),
        ]);
    }
}
