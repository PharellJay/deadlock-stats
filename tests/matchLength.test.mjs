// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { addHeroStats, endedEarly, fullMatchParams, mayNeverHaveBegun, mergeCounts } from "../src/lib/matchLength.ts";

test("a match that ended too soon is early, by its mode", () => {
  assert.ok(endedEarly(140, "ranked"));
  assert.ok(endedEarly(899, "normal"));
  assert.ok(!endedEarly(900, "normal"));
  assert.ok(!endedEarly(480, "brawl"));
  assert.ok(endedEarly(299, "brawl"));
  assert.ok(!endedEarly(null, "ranked"));
  assert.ok(endedEarly(600, null));
});

test("a local match the game gave up on is told from one that was played", () => {
  assert.ok(mayNeverHaveBegun(61));
  assert.ok(mayNeverHaveBegun(122));
  assert.ok(!mayNeverHaveBegun(600));
  assert.ok(!mayNeverHaveBegun(null), "an unknown length says nothing");
});

test("each game mode asks for its own shortest length", () => {
  assert.deepEqual(fullMatchParams(), [{ game_mode: "normal", min_duration_s: 900 }]);
  assert.deepEqual(fullMatchParams({ game_mode: "normal", match_mode: "ranked" }), [{ game_mode: "normal", match_mode: "ranked", min_duration_s: 900 }]);
  assert.deepEqual(fullMatchParams({ game_mode: "normal,street_brawl" }), [
    { game_mode: "normal", min_duration_s: 900 },
    { game_mode: "street_brawl", min_duration_s: 300 },
  ]);
});

test("the modes add up to one row per hero", () => {
  const row = (hero_id, matches_played, wins, time_played, networth_per_min, accuracy) => ({ hero_id, matches_played, wins, kills: 10, deaths: 5, assists: 8, time_played, networth_per_min, accuracy });
  const [a, b] = mergeCounts([[row(1, 3, 2, 300, 1000, 0.5), row(2, 1, 0, 100, 900, 0.4)], [row(1, 1, 1, 100, 3000, 0.3)]], (r) => r.hero_id, addHeroStats);
  assert.equal(a.matches_played, 4);
  assert.equal(a.wins, 3);
  assert.equal(a.kills, 20);
  assert.equal(a.networth_per_min, 1500);
  assert.ok(Math.abs(a.accuracy - 0.45) < 1e-9);
  assert.equal(b.matches_played, 1);
});

test("a rate only one mode has stays as it is", () => {
  const base = { matches_played: 1, wins: 0, kills: 0, deaths: 0, assists: 0 };
  assert.equal(addHeroStats({ ...base, accuracy: null }, { ...base, accuracy: 0.4 }).accuracy, 0.4);
});
