//! Hero names as the game shows them, in every language it ships.
//!
//! The build loader mod reads the enemy heroes from the HUD, in the language of the game client
//! ("ПЕЛЕНА" for Haze). The API knows them by their English names. The game's own localization
//! files (`citadel_gc_hero_names_<language>.txt`) give the way back: localized name → token →
//! English name. Only read, never written.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const FOLDER: &str = "game/citadel/resource/localization/citadel_gc_hero_names";
const PREFIX: &str = "citadel_gc_hero_names_";
/// A name the files do not know reloads them at most this often (a game update may add a hero).
const RELOAD_AFTER: Duration = Duration::from_secs(60);

/// Folds case the way the HUD may have changed it ("GREY TALON", Turkish "İ", German "ß").
pub fn fold(name: &str) -> String {
    name.trim().to_lowercase().replace('ß', "ss").replace('ı', "i").replace('\u{307}', "")
}

/// The `(token, name)` pairs of one localization file: `hero_inferno` → `Infernus`.
/// Search and sort variants and the test hero are left out; gender marks (`#|m|#`) are removed.
pub fn parse(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let quoted = quoted_strings(line);
        let [key, value] = quoted.as_slice() else { continue };
        let Some(token) = key.strip_suffix(":n") else { continue };
        if !token.starts_with("hero_")
            || token == "hero_test"
            || token.ends_with("_search")
            || token.ends_with("_sort")
        {
            continue;
        }
        let name = strip_gender(value).trim();
        if !name.is_empty() {
            out.push((token.to_string(), name.to_string()));
        }
    }
    out
}

/// `#|f|#Vampire` → `Vampire`.
fn strip_gender(value: &str) -> &str {
    if let Some(rest) = value.strip_prefix("#|")
        && let Some(end) = rest.find("|#")
    {
        return &rest[end + 2..];
    }
    value
}

/// The strings between double quotes on one line; `//` outside quotes ends the line.
fn quoted_strings(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                let mut s = String::new();
                while let Some(c) = chars.next() {
                    match c {
                        '\\' => {
                            if let Some(next) = chars.next() {
                                s.push(next);
                            }
                        }
                        '"' => break,
                        _ => s.push(c),
                    }
                }
                out.push(s);
            }
            '/' if chars.peek() == Some(&'/') => break,
            _ => {}
        }
    }
    out
}

/// Separates the English names when a translation fits more than one hero (French "Céleste" is
/// both Celeste and the unreleased Skyrunner); the app keeps the one that is playable.
pub const ALTERNATIVES: char = '|';

/// Folded name in any language → English names, best first.
#[derive(Default)]
pub struct HeroNames {
    english: HashMap<String, Vec<String>>,
}

impl HeroNames {
    /// Builds the table from the files of every language; `english` is the English file.
    /// English names win over a translation that happens to be spelled the same.
    pub fn from_files(english: &str, others: &[String]) -> Self {
        let by_token: HashMap<String, String> = parse(english).into_iter().collect();
        let mut table: HashMap<String, Vec<String>> = HashMap::new();
        let mut add = |shown: &str, english: &str| {
            let names = table.entry(fold(shown)).or_default();
            if !names.iter().any(|n| n == english) {
                names.push(english.to_string());
            }
        };
        for (_, name) in parse(english) {
            add(&name, &name);
        }
        for text in others {
            for (token, name) in parse(text) {
                if let Some(english) = by_token.get(&token) {
                    add(&name, english);
                }
            }
        }
        HeroNames { english: table }
    }

    /// Reads the files from the game folder. None when the English file is missing.
    pub fn load(game: &Path) -> Option<Self> {
        let dir = game.join(FOLDER);
        let english = std::fs::read_to_string(dir.join(format!("{PREFIX}english.txt"))).ok()?;
        let mut others = Vec::new();
        for entry in std::fs::read_dir(&dir).ok()?.flatten() {
            let file = entry.file_name().to_string_lossy().into_owned();
            if file.starts_with(PREFIX)
                && file.ends_with(".txt")
                && !file.ends_with("english.txt")
                && let Ok(text) = std::fs::read_to_string(entry.path())
            {
                others.push(text);
            }
        }
        Some(Self::from_files(&english, &others))
    }

    /// The English name for a name as the HUD shows it; several, joined by [`ALTERNATIVES`],
    /// when the name fits more than one hero.
    pub fn english(&self, shown: &str) -> Option<String> {
        let names = self.english.get(&fold(shown))?;
        Some(names.join(&ALTERNATIVES.to_string()))
    }

    pub fn is_empty(&self) -> bool {
        self.english.is_empty()
    }
}

/// The table for the current game folder, loaded on first use.
#[derive(Default)]
pub struct Translator {
    state: Mutex<Loaded>,
}

#[derive(Default)]
struct Loaded {
    game: Option<PathBuf>,
    at: Option<Instant>,
    names: HeroNames,
}

impl Translator {
    /// English names for the names the HUD showed; a name the game files do not know stays as is.
    pub fn to_english(&self, game: Option<&Path>, shown: Vec<String>) -> Vec<String> {
        let Some(game) = game else { return shown };
        let Ok(mut state) = self.state.lock() else { return shown };
        let stale = state.game.as_deref() != Some(game)
            || (shown.iter().any(|n| state.names.english(n).is_none())
                && state.at.is_none_or(|at| at.elapsed() >= RELOAD_AFTER));
        if stale {
            let names = HeroNames::load(game).unwrap_or_default();
            if names.is_empty() {
                crate::log_line(format_args!("[heronames] no hero names under {}", game.join(FOLDER).display()));
            }
            *state = Loaded { game: Some(game.to_path_buf()), at: Some(Instant::now()), names };
        }
        shown.into_iter().map(|n| state.names.english(&n).unwrap_or(n)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ENGLISH: &str = "\u{feff}\"lang\"\n{\n\t\"Language\"\t\t\"english\"\n\t\"Tokens\"\n\t{\n\
        \t\t// Hero names (tokens match the hero name directly)\n\
        \t\t\"hero_haze:n\" \"Haze\"\n\t\t\"hero_haze_search:n\" \"Haze\"\n\
        \t\t\"hero_orion:n\" \"Grey Talon\"\n\t\t\"hero_test:n\" \"Test Hero\"\n\
        \t\t\"Steam_RP_hero_haze\"\t\t\"Haze\"\n\t}\n}\n";
    const RUSSIAN: &str = "\t\t\"hero_haze:n\" \"#|f|#Пелена\"\n\
        \t\t\"hero_haze_search:n\" \"#|f|#Пелена Хейз Haze\"\n\
        \t\t\"hero_orion:n\" \"#|m|#Серый Коготь\"\n";
    const GERMAN: &str = "\t\t\"hero_orion:n\" \"#|m|#Grauer Kralle\"\n\t\t\"hero_strasse:n\" \"Straße\"\n";

    #[test]
    fn parses_a_localization_file() {
        assert_eq!(
            parse(ENGLISH),
            vec![("hero_haze".into(), "Haze".into()), ("hero_orion".into(), "Grey Talon".into())]
        );
        assert_eq!(parse(RUSSIAN)[0], ("hero_haze".into(), "Пелена".into()));
    }

    #[test]
    fn finds_the_english_name_in_any_case() {
        let names = HeroNames::from_files(ENGLISH, &[RUSSIAN.into(), GERMAN.into()]);
        assert_eq!(names.english("ПЕЛЕНА").as_deref(), Some("Haze"));
        assert_eq!(names.english("СЕРЫЙ КОГОТЬ").as_deref(), Some("Grey Talon"));
        assert_eq!(names.english("GRAUER KRALLE").as_deref(), Some("Grey Talon"));
        assert_eq!(names.english("GREY TALON").as_deref(), Some("Grey Talon"));
        assert_eq!(names.english("Haze Хейз"), None);
        // A token the English file lacks gives no name.
        assert_eq!(names.english("STRASSE"), None);
    }

    #[test]
    fn keeps_every_hero_a_translation_fits() {
        let english = "\"hero_skyrunner:n\" \"Skyrunner\"\n\"hero_unicorn:n\" \"Celeste\"\n";
        let french = "\"hero_skyrunner:n\" \"#|m|#Céleste\"\n\"hero_unicorn:n\" \"#|f|#Céleste\"\n";
        let names = HeroNames::from_files(english, &[french.into()]);
        assert_eq!(names.english("CÉLESTE").as_deref(), Some("Skyrunner|Celeste"));
        assert_eq!(names.english("CELESTE").as_deref(), Some("Celeste"));
    }

    #[test]
    fn folds_special_cases() {
        assert_eq!(fold(" STRASSE "), fold("Straße"));
        assert_eq!(fold("İVY"), fold("ivy"));
    }

    #[test]
    fn keeps_unknown_names_without_a_game_folder() {
        let names = Translator::default().to_english(None, vec!["ПЕЛЕНА".into()]);
        assert_eq!(names, vec!["ПЕЛЕНА".to_string()]);
    }

    /// Reads the real files of the installed game; run with `--ignored` on a machine with Deadlock.
    #[test]
    #[ignore]
    fn reads_the_installed_game() {
        let game = crate::steam::detect_game_path().expect("Deadlock is installed");
        let names = HeroNames::load(&game).expect("hero names");
        assert_eq!(names.english("ПЕЛЕНА").as_deref(), Some("Haze"));
        assert_eq!(names.english("INFERNUS").as_deref(), Some("Infernus"));
        assert!(names.english("CÉLESTE").is_some_and(|n| n.split(ALTERNATIVES).any(|n| n == "Celeste")));
    }
}
