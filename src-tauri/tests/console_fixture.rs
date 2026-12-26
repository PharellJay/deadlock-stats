//! Replays a whole session (menu → queue → match with id → post-match → hideout) line by
//! line, then through the file follower in uneven chunks, and checks every phase.

use deadlock_stats_lib::log::state::{GamePhase, MatchMode};
use deadlock_stats_lib::log::watcher::LogFollower;
use std::io::Write;

const FIXTURE: &str = include_str!("fixtures/console_session.log");

/// Feeds the fixture up to (and including) the first line containing `marker`.
fn follower_until(marker: &str) -> LogFollower {
    let mut follower = LogFollower::new();
    for line in FIXTURE.lines() {
        follower.feed(format!("{line}\n").as_bytes());
        if line.contains(marker) {
            return follower;
        }
    }
    panic!("marker not in fixture: {marker}");
}

#[test]
fn session_walks_through_every_phase() {
    let f = follower_until("Map: \"dl_hideout\"");
    assert_eq!(f.state.phase, GamePhase::Hideout);
    assert_eq!(f.state.local_account_id, Some(411_314_128));

    let f = follower_until("StartMatchmaking");
    assert_eq!(f.state.phase, GamePhase::InQueue);

    let f = follower_until("for Match 81374442 created");
    assert_eq!(f.state.phase, GamePhase::MatchIntro);
    assert_eq!(f.state.match_id, Some(81_374_442));

    // The lobby is open, but the game still connects and loads.
    assert!(!f.state.loaded);
    assert!(!follower_until("Map: \"dl_midtown\"").state.loaded);
    assert!(follower_until("OnGameStateChanged: MatchIntro").state.loaded);

    let f = follower_until("Players: 12");
    assert_eq!(f.state.match_mode, MatchMode::Unranked);

    let f = follower_until("inferno.vmdl");
    assert_eq!(f.state.hero_key.as_deref(), Some("inferno"));

    let f = follower_until("GameInProgress");
    assert_eq!(f.state.phase, GamePhase::InMatch);
    assert_eq!(f.state.match_id, Some(81_374_442));

    let mut f = follower_until("destroyed");
    assert_eq!(f.state.phase, GamePhase::PostMatch);
    assert!(!f.state.loaded);
    assert_eq!(f.take_ended().map(|e| e.match_id), Some(81_374_442));

    let mut f = LogFollower::new();
    f.feed(FIXTURE.as_bytes());
    assert_eq!(f.state.phase, GamePhase::Hideout);
}

#[test]
fn follower_reads_appended_chunks_from_disk() {
    let dir = std::env::temp_dir().join(format!("deadlock-stats-fixture-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("console.log");
    let mut file = std::fs::File::create(&path).unwrap();
    let mut follower = LogFollower::new();

    // Split mid-line on purpose: the follower must wait for the rest.
    let split = FIXTURE.find("for Match 81374442 created").unwrap() + 10;
    file.write_all(&FIXTURE.as_bytes()[..split]).unwrap();
    file.flush().unwrap();
    follower.poll(&path).unwrap();
    assert_eq!(follower.state.phase, GamePhase::InQueue);
    assert_eq!(follower.state.match_id, None);

    file.write_all(&FIXTURE.as_bytes()[split..]).unwrap();
    file.flush().unwrap();
    assert!(follower.poll(&path).unwrap());
    assert_eq!(follower.state.phase, GamePhase::Hideout);

    // A rewritten (shorter) log starts a new session.
    drop(file);
    std::fs::write(&path, "12/15 19:00:00 [Client] Map: \"dl_hideout\"\n").unwrap();
    follower.poll(&path).unwrap();
    assert_eq!(follower.state.phase, GamePhase::Hideout);
    assert_eq!(follower.state.match_id, None);

    std::fs::remove_dir_all(&dir).ok();
}

/// A failed connect at the start and a lost connection later: the match keeps its id through
/// both, although the log names it only once.
#[test]
fn rejoining_keeps_the_match() {
    let mut f = LogFollower::new();
    let mut in_game = 0;
    let mut lost = Vec::new();
    for line in include_str!("fixtures/console_rejoin.log").lines() {
        f.feed(format!("{line}\n").as_bytes());
        lost.extend(f.take_lost());
        if line.contains("OnGameStateChanged: GameInProgress") {
            in_game += 1;
            assert_eq!(f.state.phase, GamePhase::InMatch);
            assert_eq!(f.state.match_id, Some(81_374_442), "time in the game no. {in_game}");
            assert_eq!(f.state.match_mode, MatchMode::Unranked);
        }
        if line.contains("destroyed") {
            let ended = f.take_ended().expect("the match ended");
            assert_eq!((ended.match_id, ended.hero_key.as_deref()), (81_374_442, Some("warden")));
        }
    }
    assert_eq!(in_game, 2);
    assert_eq!(lost, ["NETWORK_DISCONNECT_SHUTDOWN (while loading)", "NETWORK_DISCONNECT_LOCALPROBLEM_MANYRELAYS (in the match)"]);
    // The next server is a new match (or a party's hideout) and has no id yet.
    assert_eq!(f.state.match_id, None);
}
