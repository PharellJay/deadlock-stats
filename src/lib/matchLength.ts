// Which matches lasted long enough to say something. One that ends far too soon was decided by a
// player who never connected or left, not by how anyone played, so the statistics leave it out.
// Pure functions, so they are tested (tests/matchLength.test.mjs).
import type { MatchModeKind } from "./profileStats";

/**
 * Of 2,500 short 6v6 matches (December 2026) 96% of those under 15 minutes had a player who
 * abandoned; from 20 minutes on it is one in three and falling, where a real stomp is as likely.
 */
export const MIN_MATCH_S = 15 * 60;
/** Street Brawl is over in 5 to 20 minutes, and hardly anyone leaves. */
export const MIN_BRAWL_S = 5 * 60;

/** Ended too soon to count. An unknown length is not early. */
export function endedEarly(durationS: number | null | undefined, mode: MatchModeKind | null): boolean {
  return durationS != null && durationS < (mode === "brawl" ? MIN_BRAWL_S : MIN_MATCH_S);
}

/** When a player never connects, the game gives up after about two minutes. */
const NEVER_BEGAN_S = 3 * 60;

/** For a match only the local log knows: over so soon that it probably never began. */
export function mayNeverHaveBegun(durationS: number | null): boolean {
  return durationS != null && durationS < NEVER_BEGAN_S;
}

/** A game and match mode filter of the player stats endpoints; without a game mode they take 6v6. */
export type StatsModeParams = { game_mode?: string; match_mode?: string };

/** The filter split by game mode, each part with its own shortest length: one request can only have one. */
export function fullMatchParams(mode: StatsModeParams = {}): (StatsModeParams & { min_duration_s: number })[] {
  return (mode.game_mode ?? "normal").split(",").map((game_mode) => ({ ...mode, game_mode, min_duration_s: game_mode === "street_brawl" ? MIN_BRAWL_S : MIN_MATCH_S }));
}

type Counted = { wins: number; matches_played: number };

/** The answers per game mode added up again: one row per `key`. */
export function mergeCounts<T extends Counted>(lists: T[][], key: (row: T) => string | number, add: (a: T, b: T) => T = (a) => a): T[] {
  const out = new Map<string | number, T>();
  for (const row of lists.flat()) {
    const id = key(row);
    const seen = out.get(id);
    out.set(id, seen ? { ...add(seen, row), wins: seen.wins + row.wins, matches_played: seen.matches_played + row.matches_played } : row);
  }
  return [...out.values()];
}

type HeroCounts = Counted & {
  kills: number;
  deaths: number;
  assists: number;
  time_played?: number | null;
  networth_per_min?: number | null;
  damage_per_min?: number | null;
  last_hits_per_min?: number | null;
  accuracy?: number | null;
  crit_shot_rate?: number | null;
};

/** Two rows of one hero as the API itself would combine them: rates by time played, shares by matches. */
export function addHeroStats<T extends HeroCounts>(a: T, b: T): T {
  const mean = (x: number | null | undefined, y: number | null | undefined, wx: number, wy: number) =>
    x == null ? y : y == null ? x : wx + wy > 0 ? (x * wx + y * wy) / (wx + wy) : x;
  const [ta, tb] = [a.time_played ?? 0, b.time_played ?? 0];
  const [ma, mb] = [a.matches_played, b.matches_played];
  return {
    ...a,
    kills: a.kills + b.kills,
    deaths: a.deaths + b.deaths,
    assists: a.assists + b.assists,
    time_played: ta + tb,
    networth_per_min: mean(a.networth_per_min, b.networth_per_min, ta, tb),
    damage_per_min: mean(a.damage_per_min, b.damage_per_min, ta, tb),
    last_hits_per_min: mean(a.last_hits_per_min, b.last_hits_per_min, ta, tb),
    accuracy: mean(a.accuracy, b.accuracy, ma, mb),
    crit_shot_rate: mean(a.crit_shot_rate, b.crit_shot_rate, ma, mb),
  };
}
