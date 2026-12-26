// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { fightEvents, killEvents, objectiveEvents, objectiveLabel, objectivePlace, onThisMap, positionAt, sampleIndex, tracks, replayMoments, soulsCurves, statesAt } from "../src/lib/replay.ts";

const death = (time, respawn, x = 0, y = 0, killer = 7) => ({ game_time_s: time, death_duration_s: respawn, killer_player_slot: killer, death_pos: { x, y } });

test("one sample per second needs no alignment, whatever the deaths look like", () => {
  const x = Array.from({ length: 101 }, () => 5);
  assert.deepEqual([...sampleIndex(x, [death(40, 10)], 100)], x.map((_, i) => i));
});

test("a track with extra samples is put right at every death", () => {
  // 100 s, 6 samples too many: 2 before the first death (30 s) and 4 before the second (70 s).
  const x = Array.from({ length: 107 }, () => 5);
  x.fill(-1, 33, 43);
  x.fill(-1, 77, 87);
  const index = sampleIndex(x, [death(30, 10), death(70, 10)], 100);
  assert.equal(index[31], 33);
  assert.equal(index[41], 43);
  assert.equal(index[71], 77);
  assert.equal(index[100], 106);
  assert.equal(index[15], 16);
});

test("a gap that is no death moves nothing", () => {
  const x = Array.from({ length: 103 }, () => 5);
  x.fill(-1, 20, 24);
  x.fill(-1, 52, 72);
  const index = sampleIndex(x, [death(50, 20)], 100);
  assert.equal(index[51], 52);
});

test("positions between two seconds, across a teleport and while dead", () => {
  const [track] = tracks(
    { radius: 100, steps: 100, players: [{ player_slot: 1, x: [10, 12, 90, -1], y: [50, 50, 50, -1] }] },
    [{ player_slot: 1, hero_id: 3, team: 0, death_details: [] }, { player_slot: 2, hero_id: 4, team: 1 }],
    3,
  );
  assert.ok(Math.abs(positionAt(track, 0.5).x - 0.11) < 1e-6);
  assert.ok(Math.abs(positionAt(track, 1.5).x - 0.12) < 1e-6);
  assert.equal(positionAt(track, 3), null);
});

test("fights need three kills close in time and place", () => {
  const players = [
    { player_slot: 1, hero_id: 1, team: 0, death_details: [death(100, 10, 0, 0), death(300, 10)] },
    { player_slot: 2, hero_id: 2, team: 0, death_details: [death(110, 10, 500, 0)] },
    { player_slot: 7, hero_id: 7, team: 1, death_details: [death(125, 10, 900, 0, 2), death(108, 10, 10000, 9000, 1)] },
  ];
  const kills = killEvents(players, 10752);
  assert.deepEqual(kills.map((k) => [k.time, k.team]), [[100, 1], [108, 0], [110, 1], [125, 0], [300, 1]]);
  assert.deepEqual(fightEvents(kills), [{ kind: "fight", time: 100, until: 125, kills: [1, 2], slots: [7, 1, 2] }]);
});

test("a death without an enemy hero names no killer", () => {
  const [kill] = killEvents([{ player_slot: 1, hero_id: 1, team: 1, death_details: [death(50, 8, 0, 0, 0)] }], 10752);
  assert.equal(kill.killer, null);
  assert.equal(kill.team, 0);
});

test("objectives go to the team that took them; standing ones are left out", () => {
  const events = objectiveEvents(
    [
      { team: 1, team_objective_id: 3, destroyed_time_s: 500 },
      { team: 0, team_objective_id: 8, destroyed_time_s: 0 },
    ],
    [{ team_killed: 1, destroyed_time_s: 400 }],
  );
  assert.deepEqual(events.map((e) => [e.time, e.team, e.label]), [
    [400, 1, "Mid boss"],
    [500, 0, "Guardian, blue lane"],
  ]);
  assert.equal(objectiveLabel(5), "Walker, yellow lane");
  assert.equal(objectiveLabel(15), "Base guardians, purple lane");
});

test("a match from a map with another lane does not fit", () => {
  const positions = { team0_tier1_1: { left_relative: 0.1, top_relative: 0.5 } };
  assert.deepEqual(objectivePlace(positions, 0, 1), { x: 0.15000000000000002, y: 0.55 });
  assert.equal(onThisMap(positions, [{ team: 0, team_objective_id: 1 }, { team: 0, team_objective_id: 12 }]), true);
  assert.equal(onThisMap(positions, [{ team: 0, team_objective_id: 2 }]), false);
});

test("the timeline shows one player's kills and deaths, or the home team's", () => {
  const death = (t, killer) => ({ game_time_s: t, killer_player_slot: killer, death_duration_s: 20, death_pos: { x: 0, y: 0 } });
  const players = [
    { player_slot: 1, hero_id: 11, team: 0, death_details: [death(300, 7)] },
    { player_slot: 2, hero_id: 12, team: 0, death_details: [] },
    { player_slot: 7, hero_id: 17, team: 1, death_details: [death(100, 1), death(200, 2)] },
  ];
  const kills = killEvents(players, 100);
  const taken = [{ kind: "objective", time: 400, team: 1, id: 1, label: "Guardian" }];
  const fight = [{ kind: "fight", time: 100, until: 300, kills: [2, 1], slots: [] }];
  const brief = (slot, home) => replayMoments(players, kills, taken, fight, slot, home).map((m) => [m.kind, m.at, m.ours, m.heroId ?? m.label]);
  assert.deepEqual(brief(1, 0), [["kill", 100, true, 17], ["fight", 100, true, "2 : 1"], ["death", 300, false, 17], ["objective", 400, false, "Guardian"]]);
  // An enemy in focus turns the sides around, whoever's match it is.
  assert.deepEqual(brief(7, 0), [["death", 100, false, 11], ["fight", 100, false, "1 : 2"], ["death", 200, false, 12], ["kill", 300, true, 11], ["objective", 400, true, "Guardian"]]);
  assert.deepEqual(brief(null, 0).filter(([kind]) => kind !== "fight" && kind !== "objective"), [["kill", 100, true, 17], ["kill", 200, true, 17], ["death", 300, false, 17]]);
});

test("everyone's numbers stand as they were at that moment", () => {
  const players = [
    { player_slot: 1, hero_id: 11, team: 0, death_details: [], stats: [{ time_stamp_s: 180, net_worth: 1800 }, { time_stamp_s: 540, net_worth: 6000 }] },
    { player_slot: 7, hero_id: 17, team: 1, death_details: [{ game_time_s: 100, killer_player_slot: 1, death_duration_s: 20, death_pos: null }], stats: [] },
  ];
  const kills = killEvents(players, 100);
  const at = (time) => statesAt(players, kills, soulsCurves(players), time);
  assert.deepEqual(at(10).map((s) => [s.kills, s.deaths, s.souls, s.back]), [[0, 0, 600, null], [0, 0, 600, null]]);
  assert.deepEqual([at(105)[0].kills, at(105)[1].deaths, at(105)[1].back], [1, 1, 15]);
  assert.equal(at(120)[1].back, null);
  assert.equal(at(180)[0].souls, 1800);
  assert.equal(at(900)[0].souls, 6000);
});
