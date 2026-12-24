// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { levelOf, ownCurve, rankCurve, shortSouls, signedSouls, soulsAt } from "../src/lib/souls.ts";

const curve = rankCurve([
  { game_time: 540, net_worth_avg: 6472, samples: 32436 },
  { game_time: 180, net_worth_avg: 1842, samples: 32472 },
  { game_time: 900, net_worth_avg: 13119, samples: 32268 },
  { game_time: 1500, net_worth_avg: 26201, samples: 30552 },
  { game_time: 3300, net_worth_avg: 70025, samples: 96 },
]);

test("the curve meets the snapshots and starts at 600 souls with the first troopers", () => {
  assert.equal(soulsAt(curve, 0), null);
  assert.equal(soulsAt(curve, 44), null);
  assert.equal(soulsAt(curve, 45), 600);
  assert.equal(soulsAt(curve, 180), 1842);
  assert.equal(soulsAt(curve, 900), 13119);
  assert.equal(soulsAt(curve, 1500), 26201);
});

test("between snapshots it rises and stays below the straight line", () => {
  let before = -1;
  for (let t = 45; t <= 1500; t += 15) {
    const v = soulsAt(curve, t);
    assert.ok(v > before, `rises at ${t}`);
    before = v;
  }
  assert.ok(soulsAt(curve, 720) < (6472 + 13119) / 2);
  assert.ok(soulsAt(curve, 720) > 9200);
});

test("past the last point with enough players there is no value", () => {
  assert.equal(soulsAt(curve, 1501), null);
  assert.equal(soulsAt([], 100), null);
  assert.equal(soulsAt(rankCurve([{ game_time: 180, net_worth_avg: 1842, samples: 10 }]), 100), null);
});

test("souls are written short and signed", () => {
  assert.equal(shortSouls(12345), "12.3k");
  assert.equal(shortSouls(998), "1.0k");
  assert.equal(signedSouls(853), "+850");
  assert.equal(signedSouls(-1234), "−1.2k");
  assert.equal(signedSouls(-3), "±0");
});

test("the level of a match without an own rank", () => {
  assert.equal(levelOf([71, 74, 76, null, 0]), 7);
  assert.equal(levelOf([66, 71]), 6);
  assert.equal(levelOf([null, 0, undefined]), null);
});

test("the own curve only has times enough matches reached", () => {
  const m = (...pairs) => ({ snapshots: new Map(pairs.map(([t, souls]) => [t, { souls }])) });
  const list = [1000, 2000, 3000, 4000, 5000].map((v, i) => (i < 4 ? m([180, v], [540, v * 3]) : m([180, v])));
  assert.deepEqual(ownCurve(list), [{ timeS: 180, souls: 3000, matches: 5 }]);
});
