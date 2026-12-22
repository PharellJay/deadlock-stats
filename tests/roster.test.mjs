import assert from "node:assert/strict";
import { test } from "node:test";
import { rosterTeams } from "../src/lib/roster.ts";

const player = (accountId, team, heroId) => ({ accountId, team, heroId, name: null });
const live = (players) => ({ roster: { players } });

test("splits the heroes into own team and enemies", () => {
  const t = rosterTeams(live([player(1, 1, 7), player(2, 1, 8), player(3, 0, 9)]), 1);
  assert.deepEqual([t.allies, t.enemies, t.order], [[7, 8], [9], [1, 0]]);
});

test("leaves out players whose hero is not known yet", () => {
  const t = rosterTeams(live([player(1, 0, 7), player(2, 0, 0), player(3, 1, 0), player(4, 1, 9)]), 1);
  assert.deepEqual([t.allies, t.enemies], [[7], [9]]);
  assert.equal(t.players.length, 4, "they still show in the list");
});

test("without the own player the sides are unknown", () => {
  const t = rosterTeams(live([player(3, 1, 9)]), 1);
  assert.deepEqual([t.myTeam, t.allies, t.enemies], [null, [], []]);
});
