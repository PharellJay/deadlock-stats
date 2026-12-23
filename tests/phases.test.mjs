// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { phaseRow } from "../src/lib/phases.ts";

const at = (souls, damage, objectives, deaths) => ({ souls, damage, objectives, deaths });
const rank = new Map([[540, at(6000, 4000, 600, 1)], [1500, at(24000, 16000, 3000, 4)], [2100, at(38000, 28000, 4200, 6)]]);

test("a phase counts what was gained in it, from matches that reached its end", () => {
  const short = { snapshots: new Map([[540, at(6000, 4800, 600, 2)]]) };
  const long = { snapshots: new Map([...short.snapshots, [1500, at(24000, 16000, 2400, 5)]]) };
  const [lane, mid, late] = phaseRow("damage", [...Array(5).fill(long), ...Array(3).fill(short)], rank);
  assert.deepEqual(lane, { own: 4800, usual: 4000, matches: 8, tone: "good" });
  assert.deepEqual(mid, { own: 11200, usual: 12000, matches: 5, tone: "even" });
  assert.equal(late, null);
});

test("more deaths than usual are bad", () => {
  const m = { snapshots: new Map([[540, at(6000, 4000, 600, 2)]]) };
  assert.equal(phaseRow("deaths", Array(5).fill(m), rank)[0].tone, "bad");
  assert.deepEqual(phaseRow("deaths", Array(5).fill(m), new Map()), [null, null, null]);
});
