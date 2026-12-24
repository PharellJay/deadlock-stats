import assert from "node:assert/strict";
import { test } from "node:test";
import { readableName } from "../src/lib/itemName.ts";

test("an item without a name shows its class name in words", () => {
  assert.equal(readableName("upgrade_six_geese_a_laying"), "Six Geese A Laying");
  assert.equal(readableName("Echo Shard"), "Echo Shard");
});
