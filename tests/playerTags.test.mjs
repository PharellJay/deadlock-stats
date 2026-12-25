// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { habitTags, rosterTags, streakOf, styleTags } from "../src/lib/playerTags.ts";

const NOW = 1_800_000_000;
const DAY = 86400;
const list = (results, hero = (i) => i % 5) =>
  [...results].map((r, i) => ({ startTime: NOW - (i + 1) * 3600, durationS: 2000, won: r === "W" ? true : r === "L" ? false : null, heroId: hero(i) }));
const ids = (tags) => tags.map((t) => t.id);
const sum = (score, value = 1, usual = 1) => ({ score, average: 50, matches: 20, value, usual });
const fmt = (id, value, usual) => `${id}: ${value}, usual is ${usual}`;

test("a streak skips matches without a result", () => {
  assert.deepEqual(streakOf(list("?WWLW")), { won: true, n: 2 });
  assert.equal(streakOf(list("??")), null);
});

test("streak tags start at three", () => {
  assert.deepEqual(ids(habitTags(list("WWL"), 1, NOW)), []);
  assert.deepEqual(ids(habitTags(list("WWWL"), 1, NOW)), ["win-streak"]);
  const [losing] = habitTags(list("LLLLW"), 1, NOW);
  assert.equal(losing.label, "4 losses in a row");
  assert.equal(losing.tone, "bad");
});

test("one hero most of the time is a one-trick, many heroes are flexible", () => {
  const wl = "WL".repeat(15);
  const [one] = habitTags(list(wl, (i) => (i % 10 < 7 ? 25 : i)), 1, NOW);
  assert.equal(one.id, "one-trick");
  assert.deepEqual(one.heroIds, [25]);
  assert.deepEqual(ids(habitTags(list(wl, (i) => i % 12), 1, NOW)), ["flexible"]);
  assert.deepEqual(ids(habitTags(list("WLWLWL", () => 25), 1, NOW)), []);
});

test("a long session only counts while it is going", () => {
  const recent = list("WLWLWLW").map((m, i) => ({ ...m, startTime: NOW - 2400 - i * 2500 }));
  assert.ok(ids(habitTags(recent, 7, NOW)).includes("marathon"));
  assert.ok(!ids(habitTags(recent, 7, NOW + DAY)).includes("marathon"));
});

test("the first match after two weeks is a comeback", () => {
  const [first, ...rest] = list("WLWL");
  const back = [first, ...rest.map((m) => ({ ...m, startTime: m.startTime - 20 * DAY }))];
  assert.deepEqual(ids(habitTags(back, 1, NOW)), ["back"]);
});

test("style tags need the top or bottom of the rank", () => {
  assert.deepEqual(styleTags({ souls: sum(84), deaths: sum(16) }, fmt), []);
  assert.deepEqual(ids(styleTags({ souls: sum(90), laneDeaths: sum(5) }, fmt)), ["dies-early", "high-income"]);
});

test("damage bought with deaths is one tag, not two", () => {
  assert.deepEqual(ids(styleTags({ damage: sum(90), deaths: sum(10) }, fmt)), ["glass-cannon"]);
  assert.deepEqual(ids(styleTags({ damage: sum(90), deaths: sum(50) }, fmt)), ["damage"]);
});

test("a split pusher hits objectives away from the fights", () => {
  const [tag] = styleTags({ objectives: sum(90, 300, 180), takedowns: sum(20, 11, 16) }, fmt);
  assert.equal(tag.id, "split-pusher");
  assert.equal(tag.reason, "objectives: 300, usual is 180; takedowns: 11, usual is 16.");
  assert.deepEqual(ids(styleTags({ objectives: sum(90), takedowns: sum(60) }, fmt)), ["siege"]);
});

test("at most the two clearest weaknesses are named", () => {
  const tags = styleTags({ souls: sum(9), objectives: sum(4), deaths: sum(12), laneDeaths: sum(2), denies: sum(90) }, fmt);
  assert.deepEqual(ids(tags), ["dies-early", "ignores-objectives", "denier"]);
});

test("KDA and deaths need enough matches and count by the minute", () => {
  const played = (n, k, d, a, durationS = 2100) => list("WL".repeat(n / 2)).map((m) => ({ ...m, kills: k, deaths: d, assists: a, durationS }));
  assert.ok(ids(habitTags(played(10, 10, 4, 10), 1, NOW)).includes("high-kda"));
  assert.ok(!ids(habitTags(played(6, 10, 4, 10), 1, NOW)).includes("high-kda"));
  assert.ok(ids(rosterTags(played(10, 5, 9, 5), 1, NOW)).includes("dies-a-lot"));
  assert.ok(!ids(rosterTags(played(10, 5, 9, 5, 4200), 1, NOW)).includes("dies-a-lot"));
});

test("a player in a match gets at most three tags, the streak first", () => {
  const matches = list("L".repeat(20), () => 25).map((m) => ({ ...m, kills: 1, deaths: 12, assists: 1, durationS: 2000 }));
  assert.deepEqual(ids(rosterTags(matches, 1, NOW)), ["losing-streak", "one-trick", "dies-a-lot"]);
});
