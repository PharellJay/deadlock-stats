// Run with: pnpm test:web
import assert from "node:assert/strict";
import { test } from "node:test";
import { atAGlance, AXES, gapShare, gradeOf, matchGrade, matchReview, NUMBERS, normalShare, numberSummary, overallGrade, percentileIn, performanceTrend, rankGaps, readMatch, scoreOf, standouts, strengths, strengthsByHero, trend } from "../src/lib/strengths.ts";

const spread = (p1, p50, p99) => {
  const at = (p) => (p <= 50 ? p1 + ((p50 - p1) * (p - 1)) / 49 : p50 + ((p99 - p50) * (p - 50)) / 49);
  const out = { avg: p50 };
  for (const p of [1, 5, 10, 25, 50, 75, 90, 95, 99]) out[`percentile${p}`] = at(p);
  return out;
};

const hero = {
  net_worth: { avg: 42000 },
  net_worth_per_min: spread(800, 1200, 1600),
  player_damage_per_min: spread(200, 800, 1400),
  kills_plus_assists: spread(2, 16, 30),
  kills: spread(0, 6, 17),
  assists: spread(1, 10, 22),
  accuracy: spread(0.3, 0.5, 0.7),
  crit_shot_rate: spread(0.02, 0.12, 0.3),
  boss_damage_per_min: spread(10, 200, 700),
  last_hits: spread(60, 120, 200),
  neutral_damage_per_min: spread(100, 800, 1800),
  denies: spread(0, 3, 14),
  deaths: spread(0, 6, 14),
};
const bench = { heroes: new Map([[25, hero]]), lane: { souls: { avg: 6600, std: 1000 }, deaths: { avg: 1.3, std: 1.1 } } };

/** A match that sits on the hero's median everywhere, 35 minutes long. */
const typical = {
  matchId: 1, startTime: 0, heroId: 25, durationS: 35 * 60, won: true,
  kills: 6, deaths: 6, assists: 10, netWorth: 42000, lastHits: 120, denies: 3,
  heroDamage: 28000, objectiveDamage: 7000, neutralDamage: 28000,
  shotsHit: 500, shotsMissed: 500, heroHits: 100, heroCrits: 12, laneSouls: 6600, laneDeaths: 1.3,
};

test("a value lands between the published percentiles", () => {
  const s = spread(0, 50, 100);
  assert.equal(percentileIn(s, -5), 1);
  assert.equal(percentileIn(s, 500), 99);
  assert.ok(Math.abs(percentileIn(s, 50) - 50) < 0.01);
  assert.ok(percentileIn(s, 60) > 55 && percentileIn(s, 60) < 65);
  assert.equal(percentileIn(undefined, 5), null);
  assert.equal(percentileIn({ percentile50: 5 }, 5), null);
  assert.equal(percentileIn(s, Number.NaN), null);
});

test("equal counts take the middle of their run", () => {
  const denies = { percentile1: 0, percentile5: 0, percentile10: 0, percentile25: 0, percentile50: 1, percentile75: 3, percentile90: 6, percentile95: 8, percentile99: 12 };
  assert.equal(percentileIn(denies, 0), 13);
  assert.equal(percentileIn(denies, 1), 50);
});

test("the normal share is right at the usual points", () => {
  assert.ok(Math.abs(normalShare(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(normalShare(1.96) - 0.975) < 1e-3);
  assert.ok(Math.abs(normalShare(-1) - 0.1587) < 1e-3);
});

test("a typical match scores the middle on every axis", () => {
  const r = readMatch(typical, bench);
  const s = strengths(Array.from({ length: 20 }, () => r));
  for (const axis of AXES) assert.ok(Math.abs(s[axis.id].score - 50) <= 1, `${axis.id}: ${s[axis.id].score}`);
  assert.deepEqual(standouts(s), { best: null, worst: null });
});

test("a longer match does not count as more deaths", () => {
  const long = readMatch({ ...typical, durationS: 70 * 60, deaths: 12 }, bench);
  assert.ok(Math.abs(long.deaths.percentile - 50) < 0.1);
  assert.equal(long.deaths.value, 6);
});

test("fewer deaths are better, and more", () => {
  const safe = readMatch({ ...typical, deaths: 2, laneDeaths: 0 }, bench);
  assert.ok(safe.deaths.percentile > 75);
  assert.ok(safe.laneDeaths.percentile > 75);
});

test("matches without a benchmark and missing parts stay out", () => {
  assert.equal(readMatch({ ...typical, heroId: 99 }, bench), null);
  const noShots = readMatch({ ...typical, shotsHit: 0, shotsMissed: 0, laneSouls: null }, bench);
  assert.equal(noShots.accuracy, null);
  const s = strengths(Array.from({ length: 20 }, () => noShots));
  assert.equal(s.aim, null);
  assert.equal(s.laning, null);
  assert.ok(s.farming);
});

test("the score needs enough matches and grows surer with more", () => {
  const axis = AXES[0];
  assert.equal(scoreOf(axis, Array(7).fill(70)), null);
  const ten = scoreOf(axis, Array(10).fill(60)).score;
  const fifty = scoreOf(axis, Array(50).fill(60)).score;
  assert.ok(ten > 50 && fifty > ten);
  assert.equal(scoreOf(axis, Array(50).fill(99)).score, 99);
});

test("grades follow the share of players beaten", () => {
  const at = [99, 98, 97, 90, 89, 70, 69, 50, 40, 39, 15, 14, 1].map(gradeOf);
  assert.deepEqual(at, ["S+", "S+", "S", "S", "A+", "A-", "B+", "B", "B-", "C+", "C-", "D", "D"]);
});

test("the overall grade needs enough whole matches and looks at the newest", () => {
  const usual = readMatch(typical, bench);
  const strong = readMatch({ ...typical, kills: 9, deaths: 4, heroDamage: 34000, objectiveDamage: 11000, netWorth: 47000, lastHits: 140, laneSouls: 7200 }, bench);
  const noLane = readMatch({ ...typical, laneSouls: null }, bench);
  const times = (n, r) => Array.from({ length: n }, () => r);
  assert.equal(overallGrade(times(7, usual)), null);
  assert.equal(overallGrade([...times(7, usual), ...times(9, noLane)]), null);
  assert.equal(overallGrade(times(20, usual)).grade, "B");
  assert.ok(overallGrade(times(20, strong)).score > 90);
  assert.deepEqual(overallGrade([...times(50, usual), ...times(50, strong)]), overallGrade(times(50, usual)));
});

test("the performance line runs from old to new and skips matches without a whole reading", () => {
  const usual = readMatch(typical, bench);
  const strong = readMatch({ ...typical, kills: 9, deaths: 4, heroDamage: 34000, objectiveDamage: 11000, netWorth: 47000, lastHits: 140, laneSouls: 7200 }, bench);
  const noLane = readMatch({ ...typical, laneSouls: null }, bench);
  const times = (n, r) => Array.from({ length: n }, () => r);
  assert.deepEqual(performanceTrend([...times(39, usual), ...times(9, noLane)]), { matches: 39, points: [], change: null });
  const better = performanceTrend([noLane, ...times(20, strong), ...times(20, usual)]);
  assert.equal(better.points.length, 21);
  assert.deepEqual([better.points[0].index, better.points.at(-1).index], [21, 1]);
  assert.ok(better.points[0].score < better.points.at(-1).score);
  assert.equal(better.change, "up");
  assert.equal(performanceTrend(times(40, usual)).change, "same");
  assert.equal(performanceTrend([...times(20, usual), ...times(20, strong)]).change, "down");
});

test("a small change is luck, a large one is a trend", () => {
  const axis = AXES[0];
  const at = (average, matches = 20) => ({ score: 0, average, matches });
  assert.equal(trend(axis, at(54), at(50)), "same");
  assert.equal(trend(axis, at(64), at(50)), "up");
  assert.equal(trend(axis, at(36), at(50)), "down");
  assert.equal(trend(axis, at(54, 400), at(50, 400)), "up");
  assert.equal(trend(axis, null, at(50)), null);
});

test("a summary carries the average and what is usual", () => {
  const readings = Array.from({ length: 10 }, () => readMatch({ ...typical, netWorth: 49000 }, bench));
  const souls = numberSummary("souls", readings);
  assert.equal(Math.round(souls.value), 1400);
  assert.equal(souls.usual, 1200);
  assert.ok(souls.score > 80);
  assert.ok(Object.values(NUMBERS).every((n) => n.within > 0 && n.between > 0));
});

test("the gaps to a rank list what lies below its middle, the biggest first", () => {
  const readings = Array.from({ length: 12 }, () => readMatch({ ...typical, shotsHit: 330, shotsMissed: 670, deaths: 8 }, bench));
  const { gaps, reached, total } = rankGaps(readings);
  assert.deepEqual(gaps.map((g) => g.id).slice(0, 2), ["accuracy", "deaths"]);
  assert.ok(gaps.every((g) => g.average < 50 && g.id !== "takedowns"));
  assert.ok(gaps.every((g) => (NUMBERS[g.id].lowerIsBetter ? g.value > g.usual : g.value < g.usual)));
  assert.equal(reached + gaps.length, total);
  assert.deepEqual(rankGaps(readings.slice(0, 3)), { gaps: [], reached: 0, total: 0 });
});

test("a gap's bar is filled up to the player, or up to the usual where less is better", () => {
  assert.equal(gapShare(9, 12), 0.75);
  assert.equal(gapShare(8, 6), 0.75);
  assert.equal(gapShare(0, 6), 0);
  assert.equal(gapShare(0, 0), 1);
});

const list = (n, change = {}) => Array.from({ length: n }, () => readMatch({ ...typical, ...change }, bench));

test("the summary names strengths of different axes and two weaknesses", () => {
  // Souls, last hits and jungle are all farming: only one of them may show.
  const { good, weak } = atAGlance(list(20, { netWorth: 52000, lastHits: 180, neutralDamage: 56000, heroDamage: 42000, laneDeaths: 4, deaths: 12 }));
  assert.equal(good.length, 2);
  assert.ok(good.some((n) => n.id === "damage"));
  assert.equal(good.filter((n) => ["souls", "lastHits", "jungle"].includes(n.id)).length, 1);
  assert.deepEqual(weak.map((n) => n.id).sort(), ["deaths", "laneDeaths"]);
  assert.ok(weak[0].score <= weak[1].score);
  assert.deepEqual(atAGlance(list(20)), { good: [], weak: [] });
});

test("a review shows the match's own numbers, not the ones brought to the usual length", () => {
  const [long] = list(1, { durationS: 70 * 60, deaths: 24, kills: 12 });
  const { bad } = matchReview(long);
  const deaths = bad.find((n) => n.id === "deaths");
  assert.equal(deaths.value, 24);
  assert.ok(Math.abs(deaths.usual - 12) < 0.01);
});

test("a single match has a grade of its own", () => {
  const [usual, good, bad] = [{}, { netWorth: 52000, lastHits: 180, heroDamage: 42000, deaths: 2, kills: 14, objectiveDamage: 18000 }, { netWorth: 30000, lastHits: 70, heroDamage: 14000, deaths: 13, kills: 1 }].map((c) => matchGrade(list(1, c)[0]));
  assert.match(usual.grade, /^[BC]/);
  assert.match(good.grade, /^[SA]/);
  assert.match(bad.grade, /^[CD]/);
  assert.ok(good.score > usual.score && usual.score > bad.score);
});

test("heroes with too few matches are left out", () => {
  const heroes = strengthsByHero(list(20), [...Array(12).fill(25), ...Array(7).fill(6), 25]);
  assert.deepEqual(heroes.map((h) => [h.heroId, h.matches]), [[25, 13]]);
});
