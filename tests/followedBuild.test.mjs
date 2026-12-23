// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { followedBuild, followedCount } from "../src/lib/followedBuild.ts";

const buy = (itemId, time) => ({ itemId, time, sold: null });
// 12 is built from 11, which is built from 10.
const parts = { 12: [11], 11: [10] };
const starts = { mid: 600, late: 1500 };
const follow = (sections, bought, duration) =>
  followedBuild(sections, bought, duration, (id) => parts[id] ?? [], (id) => starts[id] ?? 0);

test("an item counts when it was bought itself or as part of another", () => {
  const [lane] = follow([{ id: "lane", items: [10, 11, 20, 30] }], [buy(12, 700), buy(20, 300), buy(10, 100)], 1800);
  assert.deepEqual(lane.items, [
    { itemId: 10, time: 100, within: null },
    { itemId: 11, time: 700, within: 12 },
    { itemId: 20, time: 300, within: null },
    { itemId: 30, time: null, within: null },
  ]);
  assert.equal(lane.bought, 3);
});

test("sections the match did not reach do not count against the player", () => {
  const sections = [{ id: "lane", items: [10, 20] }, { id: "mid", items: [30] }, { id: "late", items: [40, 41] }, { id: "counter", items: [50] }];
  const early = follow(sections, [buy(10, 100)], 1200);
  assert.deepEqual(early.map((s) => s.reached), [true, true, false, true]);
  assert.deepEqual(followedCount(early, ["lane", "mid", "late"]), { bought: 1, total: 3 });
  // Bought anyway: then it counts, however short the match was.
  const rich = follow(sections, [buy(40, 1100)], 1200);
  assert.deepEqual(followedCount(rich, ["late"]), { bought: 1, total: 2 });
});
