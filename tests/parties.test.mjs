import assert from "node:assert/strict";
import { test } from "node:test";
import { findParties, partiesTogether, partyLabel, partyTag } from "../src/lib/parties.ts";

const NOW = 1_800_000_000;
const roster = [[1, 0], [2, 0], [3, 0], [4, 0], [5, 1], [6, 1]].map(([accountId, team]) => ({ accountId, team }));
/** `n` matches some hours ago: the first list on one team, the second on the other. */
const played = (n, one, other = [], hours = 5) =>
  Array.from({ length: n }, () => ({
    startTime: NOW - hours * 3600,
    players: [...one.map((accountId) => ({ accountId, team: "Team0" })), ...other.map((accountId) => ({ accountId, team: "Team1" }))],
  }));
const members = (matches) => findParties(roster, matches, NOW).map((p) => p.members);

test("three matches together in two days make a duo, two do not", () => {
  assert.deepEqual(members(played(3, [1, 3])), [[1, 3]]);
  assert.deepEqual(members(played(2, [1, 3])), []);
  assert.deepEqual(members(played(3, [1, 3], [], 60)), []);
});

test("players linked through a third one are one party", () => {
  assert.deepEqual(members([...played(3, [1, 2]), ...played(4, [2, 4])]), [[1, 2, 4]]);
});

test("several parties stay apart, and only players of one team belong together", () => {
  assert.deepEqual(members([...played(3, [1, 2]), ...played(3, [3, 4]), ...played(5, [4, 5])]), [[1, 2], [3, 4]]);
});

test("who meets as often on opposing teams just plays at the same time", () => {
  assert.deepEqual(members([...played(3, [1, 2]), ...played(3, [1], [2])]), []);
});

test("the tag shows the others", () => {
  assert.deepEqual([2, 3, 4].map(partyLabel), ["Duo", "Trio", "4 stack"]);
  const [party] = findParties(roster, [...played(3, [1, 2]), ...played(4, [2, 4])], NOW);
  const tag = partyTag(party, 1, (id) => ({ label: `P${id}`, heroId: id === 4 ? 0 : id * 10 }));
  assert.equal(tag.label, "Trio");
  assert.deepEqual(tag.heroIds, [20], "a hero not known yet has no picture");
  assert.equal(tag.reason, "Together in the last 2 days: P2 (3 matches), P4.");
});

test("party members are listed next to each other", () => {
  const parties = findParties(roster, played(3, [1, 4]), NOW);
  assert.deepEqual(partiesTogether(roster, parties).map((p) => p.accountId), [1, 4, 2, 3, 5, 6]);
});
