// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { placeTip } from "../src/lib/tooltip.ts";

const view = { width: 400, height: 300 };
const tip = { width: 120, height: 24 };

test("a tip sits below the pointer and stays inside the window", () => {
  assert.deepEqual(placeTip({ x: 50, y: 50 }, tip, view), { x: 50, y: 68 });
  assert.deepEqual(placeTip({ x: 390, y: 50 }, tip, view), { x: 274, y: 68 });
});

test("a tip goes above the pointer at the bottom edge", () => {
  assert.deepEqual(placeTip({ x: 50, y: 290 }, tip, view), { x: 50, y: 260 });
});

test("a tip that fits nowhere, as in the folded overlay, is left out", () => {
  assert.equal(placeTip({ x: 50, y: 15 }, tip, { width: 400, height: 30 }), null);
});
