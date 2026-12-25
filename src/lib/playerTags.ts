// Short tags that describe how a player plays: streaks and habits from the match list, and what
// they do clearly more or less than others of their rank. Pure, tested in tests/playerTags.test.mjs.
//
// A play style tag needs a place in the top or bottom 15 of 100 players, so most players get two
// or three and a tag still says something.

import type { NumberId, NumberSummary } from "./strengths";

export type TagTone = "good" | "bad" | "style";

export type TagId =
  | "win-streak"
  | "losing-streak"
  | "one-trick"
  | "flexible"
  | "high-kda"
  | "marathon"
  | "back"
  | "sharpshooter"
  | "headhunter"
  | "damage"
  | "team-player"
  | "hard-to-kill"
  | "dies-a-lot"
  | "wins-lane"
  | "dies-early"
  | "high-income"
  | "jungler"
  | "denier"
  | "siege"
  | "split-pusher"
  | "glass-cannon"
  | "ignores-objectives"
  | "low-income"
  | "party";

export type PlayerTag = {
  id: TagId;
  label: string;
  tone: TagTone;
  /** The numbers behind the tag, as a sentence. */
  reason: string;
  /** For the overlay: "4W", "3L". */
  short?: string;
  /** Heroes the tag is about, shown as pictures. */
  heroIds?: number[];
};

/** Newest first. */
export type TagMatch = {
  startTime: number;
  durationS: number | null;
  won: boolean | null;
  heroId: number | null;
  kills?: number | null;
  deaths?: number | null;
  assists?: number | null;
};

export const TOP = 85;
export const BOTTOM = 15;
export const MIN_STREAK = 3;
/** Only the clearest weaknesses: a wall of them helps nobody get better. */
const MAX_BAD = 2;
/** Matches the hero tags look at, and how many of them are needed. */
const HERO_WINDOW = 30;
const MIN_HERO_WINDOW = 15;
/** Matches the KDA and deaths look at, and how many of them are needed. */
const RECORD_WINDOW = 20;
const MIN_RECORD = 8;
/** Reached by about one in seven Emissary players over 20 matches, and by fewer below. */
const HIGH_KDA = 4;
/** Deaths in a match of 35 minutes that only about one in seven players exceeds. */
const MANY_DEATHS = 8;
const DAY_S = 24 * 60 * 60;

/** Matches won or lost in a row, newest first; null without a decided match. */
export function streakOf(matches: { won: boolean | null }[]): { won: boolean; n: number } | null {
  const decided = matches.filter((m) => m.won != null);
  const won = decided[0]?.won;
  if (won == null) return null;
  let n = 0;
  while (n < decided.length && decided[n]!.won === won) n++;
  return { won, n };
}

/** Kills, deaths and assists over the last matches; null with too few of them. */
function record(matches: TagMatch[]): { kda: number; deaths: number; n: number } | null {
  const window = matches.filter((m) => m.kills != null && (m.durationS ?? 0) > 0).slice(0, RECORD_WINDOW);
  if (window.length < MIN_RECORD) return null;
  const sum = (f: (m: TagMatch) => number | null | undefined) => window.reduce((acc, m) => acc + (f(m) ?? 0), 0);
  const deaths = sum((m) => m.deaths);
  return {
    kda: (sum((m) => m.kills) + sum((m) => m.assists)) / Math.max(1, deaths),
    deaths: (deaths / sum((m) => m.durationS)) * 35 * 60,
    n: window.length,
  };
}

/** Tags for a player in a running match, where only the match list is loaded: the most telling first. */
export function rosterTags(matches: TagMatch[], sessionLength: number, now: number, limit = 3): PlayerTag[] {
  const out = habitTags(matches, sessionLength, now);
  const r = record(matches);
  if (r && r.deaths >= MANY_DEATHS) {
    out.push({ id: "dies-a-lot", label: "Dies a lot", tone: "bad", reason: `${r.deaths.toFixed(1)} deaths per 35 minutes over the last ${r.n} matches.` });
  }
  return out.slice(0, limit);
}

/** Tags from the match list alone: streaks, KDA, hero pool, and how much they play. */
export function habitTags(matches: TagMatch[], sessionLength: number, now: number): PlayerTag[] {
  const out: PlayerTag[] = [];
  const streak = streakOf(matches);
  if (streak && streak.n >= MIN_STREAK) {
    out.push(
      streak.won
        ? { id: "win-streak", label: `${streak.n} wins in a row`, short: `${streak.n}W`, tone: "good", reason: `Won the last ${streak.n} matches.` }
        : { id: "losing-streak", label: `${streak.n} losses in a row`, short: `${streak.n}L`, tone: "bad", reason: `Lost the last ${streak.n} matches.` },
    );
  }
  const r = record(matches);
  if (r && r.kda >= HIGH_KDA) out.push({ id: "high-kda", label: "High KDA", tone: "good", reason: `KDA ${r.kda.toFixed(1)} over the last ${r.n} matches.` });
  const heroes = new Map<number, number>();
  const window = matches.filter((m) => m.heroId != null).slice(0, HERO_WINDOW);
  for (const m of window) if (m.heroId != null) heroes.set(m.heroId, (heroes.get(m.heroId) ?? 0) + 1);
  const [top] = [...heroes].sort((a, b) => b[1] - a[1]);
  if (top && window.length >= MIN_HERO_WINDOW) {
    const [heroId, games] = top;
    if (games / window.length >= 0.6) {
      out.push({ id: "one-trick", label: "One-trick", tone: "style", heroIds: [heroId], reason: `Played the same hero in ${games} of the last ${window.length} matches.` });
    } else if (heroes.size >= 10 && games / window.length <= 0.25) {
      out.push({ id: "flexible", label: "Flexible", tone: "good", reason: `Played ${heroes.size} heroes in the last ${window.length} matches.` });
    }
  }
  const newest = matches[0];
  if (newest) {
    const ended = newest.startTime + (newest.durationS ?? 0);
    if (sessionLength >= 6 && now - ended < 90 * 60) {
      out.push({ id: "marathon", label: "Long session", tone: "style", reason: `${sessionLength} matches without a longer break.` });
    }
    const previous = matches[1];
    if (previous && newest.startTime - previous.startTime >= 14 * DAY_S && now - newest.startTime < 3 * DAY_S) {
      const days = Math.round((newest.startTime - previous.startTime) / DAY_S);
      out.push({ id: "back", label: "Back from a break", tone: "style", reason: `First match after ${days} days without one.` });
    }
  }
  return out;
}

export type Summaries = Partial<Record<NumberId, NumberSummary | null>>;

/** Tags for what a player does clearly more or less than others of the rank, most unusual first. */
export function styleTags(numbers: Summaries, describe: (id: NumberId, value: number, usual: number) => string): PlayerTag[] {
  const score = (id: NumberId) => numbers[id]?.score ?? 50;
  const high = (id: NumberId) => score(id) >= TOP;
  const low = (id: NumberId) => score(id) <= BOTTOM;
  const out: (PlayerTag & { weight: number })[] = [];
  const add = (id: TagId, label: string, tone: TagTone, basis: NumberId[]) => {
    const parts = basis.flatMap((b) => {
      const n = numbers[b];
      return n ? [describe(b, n.value, n.usual)] : [];
    });
    const main = basis[0];
    out.push({ id, label, tone, reason: `${parts.join("; ")}.`, weight: main ? Math.abs(score(main) - 50) : 0 });
  };

  if (high("accuracy") && score("headshots") >= 40) add("sharpshooter", "Sharpshooter", "good", ["accuracy"]);
  if (high("headshots")) add("headhunter", "Headhunter", "good", ["headshots"]);
  // Damage bought with deaths is its own style, not a strength and a weakness side by side.
  const glass = score("damage") >= 75 && score("deaths") <= 25;
  if (glass) add("glass-cannon", "Glass cannon", "style", ["damage", "deaths"]);
  else {
    if (high("damage")) add("damage", "Damage dealer", "good", ["damage"]);
    if (low("deaths")) add("dies-a-lot", "Dies a lot", "bad", ["deaths"]);
  }
  if (high("deaths")) add("hard-to-kill", "Hard to kill", "good", ["deaths"]);
  if (high("assists")) add("team-player", "Team player", "good", ["assists"]);
  if (high("laneSouls")) add("wins-lane", "Wins lane", "good", ["laneSouls"]);
  if (low("laneDeaths")) add("dies-early", "Dies early", "bad", ["laneDeaths"]);
  if (high("souls")) add("high-income", "High income", "good", ["souls"]);
  if (low("souls")) add("low-income", "Low income", "bad", ["souls"]);
  if (high("jungle")) add("jungler", "Jungler", "style", ["jungle"]);
  if (high("denies")) add("denier", "Denier", "good", ["denies"]);
  // Hits buildings while the team fights elsewhere.
  if (score("objectives") >= 75 && score("takedowns") <= 35) add("split-pusher", "Split pusher", "style", ["objectives", "takedowns"]);
  else if (high("objectives")) add("siege", "Takes objectives", "good", ["objectives"]);
  if (low("objectives")) add("ignores-objectives", "Skips objectives", "bad", ["objectives"]);
  let bad = 0;
  return out
    .sort((a, b) => b.weight - a.weight)
    .filter((t) => t.tone !== "bad" || ++bad <= MAX_BAD)
    .map(({ weight: _weight, ...tag }) => tag);
}
