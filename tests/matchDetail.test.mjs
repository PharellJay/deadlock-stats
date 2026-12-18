// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { deaths, flipOutcome, laneResults, outcomeOf, playerSummary, purchases, soulsLead } from "../src/lib/matchDetail.ts";

const snap = (time_stamp_s, net_worth, extra = {}) => ({ time_stamp_s, net_worth, ...extra });
const player = (slot, team, lane, hero, nw540, extra = {}) => ({
  account_id: 100 + slot,
  hero_id: hero,
  team,
  player_slot: slot,
  assigned_lane: lane,
  net_worth: nw540 * 3,
  stats: [snap(180, nw540 / 3), snap(540, nw540)],
  ...extra,
});

test("souls lead sums each team per snapshot and starts even", () => {
  const lead = soulsLead([player(1, 0, 1, 10, 5000), player(2, 0, 1, 11, 4000), player(3, 1, 1, 12, 3000)]);
  assert.deepEqual(lead.map((p) => p.time), [0, 180, 540]);
  assert.deepEqual(lead[2].souls, [9000, 3000]);
  assert.equal(lead[2].lead, 6000);
  assert.equal(lead[0].lead, 0);
});

test("lane results compare both teams at 9:00 and grade the lead", () => {
  const players = [
    player(1, 0, 1, 10, 5000), player(2, 0, 1, 11, 5000), player(3, 1, 1, 12, 5000), player(4, 1, 1, 13, 4900),
    player(5, 0, 4, 14, 6000), player(6, 1, 4, 15, 4000),
    player(7, 0, 6, 16, 4000), player(8, 1, 6, 17, 4600),
    player(9, 0, 3, 18, 4000),
  ];
  const lanes = laneResults(players);
  assert.deepEqual(lanes.map((l) => [l.name, l.outcome]), [["Yellow", "even"], ["Blue", "stomp"], ["Purple", "lost"]]);
  assert.deepEqual(lanes[0].heroes, [[10, 11], [12, 13]]);
  assert.equal(flipOutcome("stomp"), "stomped");
  assert.equal(outcomeOf(-0.25), "stomped");
});

test("summary, purchases and deaths read one player's match", () => {
  const killer = player(7, 1, 1, 42, 3000);
  const me = player(1, 0, 1, 10, 3000, {
    net_worth: 30000,
    stats: [snap(540, 3000), snap(1800, 30000, { player_damage: 40000, shots_hit: 300, shots_missed: 700, player_healing: 500 })],
    items: [
      { game_time_s: 400, item_id: 2 },
      { game_time_s: 10, item_id: 1, sold_time_s: 900 },
      { game_time_s: 20, item_id: 99 },
    ],
    death_details: [{ game_time_s: 700, killer_player_slot: 7, time_to_kill_s: 2.5 }, { game_time_s: 300, killer_player_slot: 12 }],
  });
  const s = playerSummary(me, 1800);
  assert.equal(s.soulsPerMin, 1000);
  assert.equal(s.damage, 40000);
  assert.equal(s.accuracy, 0.3);
  assert.equal(s.damageTaken, null);
  assert.deepEqual(purchases(me, (id) => id !== 99), [{ itemId: 1, time: 10, sold: 900 }, { itemId: 2, time: 400, sold: null }]);
  assert.deepEqual(deaths(me, [me, killer]), [
    { time: 300, killerHeroId: null, timeToKill: null },
    { time: 700, killerHeroId: 42, timeToKill: 2.5 },
  ]);
});
