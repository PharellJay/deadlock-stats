// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { rankHistory, rankStep } from "../src/lib/rankHistory.ts";

const row = (match_id, start_time, badge, won = true) => ({
  match_id,
  hero_id: 1,
  start_time,
  match_result: won ? 0 : 1,
  player_team: 0,
  ranked_display_badge: badge,
});

test("subranks are equal steps across tiers", () => {
  assert.equal(rankStep(11), 0);
  assert.equal(rankStep(16), 5);
  assert.equal(rankStep(21), 6, "the first subrank of the next tier follows the last of the one before");
  assert.equal(rankStep(64), 33);
});

test("keeps ranked matches with a badge, oldest first, the last ones only", () => {
  const rows = [row(3, 300, 52, false), row(1, 100, 51), row(2, 200, null), row(4, 400, 0), row(5, 500, 53)];
  const points = rankHistory(rows);
  assert.deepEqual(
    points.map((p) => p.matchId),
    [1, 3, 5],
  );
  assert.equal(points[1].won, false);
  assert.deepEqual(
    rankHistory(rows, 2).map((p) => p.matchId),
    [3, 5],
  );
});
