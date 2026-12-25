import assert from "node:assert/strict";
import { test } from "node:test";
import { matchNames, rankPlayers } from "../src/lib/search.ts";

const names = (list) => list.map((x) => x.name ?? x.personaname);

test("heroes and items: the start of a name beats a word inside it, that beats the middle of a word", () => {
  const list = ["Bushwhack", "Weapon Shielding", "Shiv", "The Shredder", null].map((name) => ({ name }));
  assert.deepEqual(names(matchNames(list, " SH ", 9)), ["Shiv", "Weapon Shielding", "The Shredder", "Bushwhack"]);
  assert.deepEqual(names(matchNames(list, "sh", 1)), ["Shiv"]);
  assert.deepEqual(matchNames(list, "  ", 9), []);
});

test("players: the exact name leads however far down the answer has it", () => {
  const players = [
    { personaname: "Lamp", matches_played_last_30d: 90 },
    { personaname: "old lamp keeper too", matches_played_last_30d: 3 },
    { personaname: "Old Lamp Keeper", matches_played_last_30d: 1 },
    { personaname: "OLD LAMP KEEPER", matches_played_last_30d: 47 },
    { personaname: null },
  ];
  assert.deepEqual(names(rankPlayers(players, "old lamp keeper", 4)), ["OLD LAMP KEEPER", "Old Lamp Keeper", "old lamp keeper too", "Lamp"]);
});
