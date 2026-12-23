import assert from "node:assert/strict";
import { test } from "node:test";
import { nearestDeath, phaseOf, summarizeDeaths } from "../src/lib/deaths.ts";

const player = (account_id, hero_id, team, player_slot, death_details = [], assigned_lane = 1) => ({ account_id, hero_id, team, player_slot, assigned_lane, death_details });
const death = (game_time_s, killer_player_slot, death_pos, death_duration_s = 30) => ({ game_time_s, killer_player_slot, death_pos, death_duration_s });

test("deaths are counted per killer and turned to the player's side", () => {
  const matches = [
    { match_id: 1, players: [player(7, 1, "Team0", 1, [death(100, 9, [50, -100, 0]), death(600, null, [0, 0, 0])]), player(8, 5, "Team1", 9), player(9, 6, "Team1", 10)] },
    { match_id: 2, players: [player(7, 1, "Team1", 1, [death(1600, 9, [50, -100, 0])]), player(8, 5, "Team0", 9)] },
    // Left early or not the player's: not counted.
    { match_id: 3, not_scored: true, players: [player(7, 1, "Team0", 1, [death(5, 9, [0, 0, 0])])] },
    { match_id: 4, players: [player(8, 5, "Team0", 9)] },
  ];
  const s = summarizeDeaths(matches, 7, 100);
  assert.equal(s.matches, 2);
  assert.equal(s.deadMinutes, 0.75);
  assert.deepEqual(s.killers, [{ heroId: 5, deaths: 2, matches: 2 }]);
  assert.deepEqual(s.deaths.map((d) => d.at), [{ x: 0.75, y: 1 }, { x: 0.5, y: 0.5 }, { x: 0.25, y: 0 }]);
  assert.deepEqual(s.deaths.map((d) => d.killerHero), [5, null, 5]);
  assert.deepEqual(s.deaths.map((d) => phaseOf(d.time)), ["lane", "mid", "late"]);
});

test("a match on the map with four lanes has no places", () => {
  const s = summarizeDeaths([{ match_id: 1, players: [player(7, 1, "Team0", 1, [death(100, 9, [50, 50, 0])], 3)] }], 7, 100);
  assert.equal(s.deaths[0].at, null);
});

test("the nearest death within reach is picked", () => {
  const d = [{ at: { x: 0.5, y: 0.5 } }, { at: { x: 0.52, y: 0.5 } }, { at: null }];
  assert.equal(nearestDeath(d, 0.53, 0.5, 0.03), d[1]);
  assert.equal(nearestDeath(d, 0.8, 0.5, 0.03), null);
});
