//! A finished match never changes, so its metadata (`/v1/matches/{id}/metadata`) is kept on disk
//! in Deadlock Stats' own folder and asked for only once. Only the parts the app shows are kept: the
//! full answer is about 1.5 MB, the kept part about a quarter of that. The newest `KEEP` matches
//! stay; older files are deleted.

use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

const KEEP: usize = 60;

const MATCH_FIELDS: &[&str] = &["match_id", "start_time", "duration_s", "winning_team", "game_mode", "match_mode", "damage_matrix"];
const PLAYER_FIELDS: &[&str] = &[
    "account_id",
    "hero_id",
    "team",
    "kills",
    "deaths",
    "assists",
    "net_worth",
    "last_hits",
    "denies",
    "level",
    "player_slot",
    "assigned_lane",
    "items",
    "stats",
    "death_details",
];
const SNAPSHOT_FIELDS: &[&str] = &["time_stamp_s", "net_worth", "player_damage", "player_damage_taken", "player_healing", "shots_hit", "shots_missed"];

/// The match id of a `/v1/matches/{id}/metadata` path (any query), else None.
pub fn match_id_of(path: &str) -> Option<u64> {
    let path = path.split('?').next()?;
    let id = path.strip_prefix("/v1/matches/")?.strip_suffix("/metadata")?;
    id.parse().ok()
}

fn pick(object: &Map<String, Value>, fields: &[&str]) -> Map<String, Value> {
    fields.iter().filter_map(|f| object.get(*f).map(|v| ((*f).to_string(), v.clone()))).collect()
}

/// The metadata with only the fields the app reads.
pub fn trim(body: &Value) -> Value {
    let Some(info) = body.get("match_info").and_then(Value::as_object) else {
        return body.clone();
    };
    let mut kept = pick(info, MATCH_FIELDS);
    let players: Vec<Value> = info
        .get("players")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_object)
                .map(|p| {
                    let mut player = pick(p, PLAYER_FIELDS);
                    if let Some(stats) = p.get("stats").and_then(Value::as_array) {
                        let snaps = stats.iter().filter_map(Value::as_object).map(|s| Value::Object(pick(s, SNAPSHOT_FIELDS))).collect();
                        player.insert("stats".into(), Value::Array(snaps));
                    }
                    Value::Object(player)
                })
                .collect()
        })
        .unwrap_or_default();
    kept.insert("players".into(), Value::Array(players));
    let mut out = Map::new();
    out.insert("match_info".into(), Value::Object(kept));
    Value::Object(out)
}

fn file(dir: &Path, id: u64) -> PathBuf {
    dir.join(format!("{id}.json"))
}

pub fn load(dir: &Path, id: u64) -> Option<Value> {
    let bytes = std::fs::read(file(dir, id)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Writes the trimmed metadata and deletes the oldest files beyond `KEEP`.
pub fn store(dir: &Path, id: u64, trimmed: &Value) {
    if std::fs::create_dir_all(dir).is_err() {
        return;
    }
    let Ok(bytes) = serde_json::to_vec(trimmed) else { return };
    if std::fs::write(file(dir, id), bytes).is_err() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .filter_map(|p| Some((std::fs::metadata(&p).ok()?.modified().ok()?, p)))
        .collect();
    if files.len() <= KEEP {
        return;
    }
    files.sort();
    for (_, old) in &files[..files.len() - KEEP] {
        let _ = std::fs::remove_file(old);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn match_ids() {
        assert_eq!(match_id_of("/v1/matches/123/metadata?disable_steam=true"), Some(123));
        assert_eq!(match_id_of("/v1/matches/123/metadata"), Some(123));
        assert_eq!(match_id_of("/v1/matches/metadata?match_ids=1,2"), None);
        assert_eq!(match_id_of("/v1/matches/active"), None);
    }

    #[test]
    fn keeps_only_what_the_app_reads() {
        let body = json!({"match_info": {
            "match_id": 1, "duration_s": 1800, "match_paths": [1, 2, 3], "damage_matrix": {"x": 1},
            "players": [{"account_id": 5, "pings": [1], "stats": [{"time_stamp_s": 180, "net_worth": 900, "gold_player": 4}]}]
        }});
        let trimmed = trim(&body);
        let info = &trimmed["match_info"];
        assert!(info.get("match_paths").is_none());
        assert_eq!(info["damage_matrix"]["x"], 1);
        assert_eq!(info["players"][0]["account_id"], 5);
        assert!(info["players"][0].get("pings").is_none());
        assert_eq!(info["players"][0]["stats"][0], json!({"time_stamp_s": 180, "net_worth": 900}));
    }

    #[test]
    fn stores_and_prunes() {
        let dir = std::env::temp_dir().join(format!("statlock-matchcache-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        for id in 0..(KEEP as u64 + 3) {
            store(&dir, id, &json!({"match_info": {"match_id": id}}));
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), KEEP);
        store(&dir, 7, &json!({"match_info": {"match_id": 7}}));
        assert_eq!(load(&dir, 7).unwrap()["match_info"]["match_id"], 7);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
