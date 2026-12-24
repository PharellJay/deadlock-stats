// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { averageBadge, rankHistory, rankStep, stepBadge, stepRange } from "../src/lib/rankHistory.ts";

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

test("the chart's scale never leaves the ranks", () => {
  const top = rankStep(116);
  assert.deepEqual(stepRange([rankStep(115)]), { lo: top - 6, hi: top });
  assert.deepEqual(stepRange([top, rankStep(103)]), { lo: rankStep(103) - 1, hi: top });
  assert.deepEqual(stepRange([rankStep(11)]), { lo: 0, hi: 6 });
  assert.deepEqual(stepRange([rankStep(64)]), { lo: rankStep(64) - 3, hi: rankStep(64) + 3 });
});

test("steps turn back into badges", () => {
  for (const badge of [11, 16, 21, 64, 116]) assert.equal(stepBadge(rankStep(badge)), badge);
});

test("an average rank is always one that exists", () => {
  assert.equal(averageBadge([61, 75]), 66, "the plain average is 68, which is no rank");
  assert.equal(averageBadge([86, 85, 85, 84, 83, 75]), 84);
  assert.equal(averageBadge([null, 64, 0]), 64, "players without a rank do not count");
  assert.equal(averageBadge([null, null]), null);
});
