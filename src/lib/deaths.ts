/** Where, when and to whom a player died over their last matches. Pure logic, tested in Node. */
import type { DeathMatch } from "./api";
import { LANE_END_S, MID_END_S } from "./phases.ts";

export type DeathPhase = "lane" | "mid" | "late";

export type Death = {
  matchId: number;
  time: number;
  /** On the map, 0..1 from the top left, turned so the player's base is always at the bottom. */
  at: { x: number; y: number } | null;
  killerHero: number | null;
};

export type DeathSummary = {
  matches: number;
  deaths: Death[];
  /** Average time spent dead per match, in minutes. */
  deadMinutes: number;
  /** Deaths by enemy hero, most first, with the matches that hero was in. */
  killers: { heroId: number; deaths: number; matches: number }[];
};

/** The fourth lane of the older map, where positions do not fit today's picture. */
const OLD_LANE = 3;

export const phaseOf = (time: number): DeathPhase => (time < LANE_END_S ? "lane" : time < MID_END_S ? "mid" : "late");

/** `radius` is half the side of the map in game units. */
export function summarizeDeaths(matches: DeathMatch[], accountId: number, radius: number): DeathSummary {
  const deaths: Death[] = [];
  const met = new Map<number, number>();
  const by = new Map<number, number>();
  let played = 0;
  let deadS = 0;
  for (const m of matches) {
    const me = m.players.find((p) => p.account_id === accountId);
    if (!me || m.not_scored) continue;
    played++;
    const enemies = m.players.filter((p) => p.team !== me.team);
    for (const hero of new Set(enemies.map((p) => p.hero_id))) met.set(hero, (met.get(hero) ?? 0) + 1);
    const onThisMap = m.players.every((p) => p.assigned_lane !== OLD_LANE);
    const side = me.team === "Team0" ? 1 : -1;
    for (const d of me.death_details ?? []) {
      deadS += d.death_duration_s ?? 0;
      const killer = enemies.find((p) => p.player_slot === d.killer_player_slot)?.hero_id ?? null;
      if (killer != null) by.set(killer, (by.get(killer) ?? 0) + 1);
      const [x, y] = d.death_pos ?? [];
      deaths.push({
        matchId: m.match_id,
        time: d.game_time_s,
        at: onThisMap && x != null && y != null ? { x: (radius + x * side) / (2 * radius), y: (radius - y * side) / (2 * radius) } : null,
        killerHero: killer,
      });
    }
  }
  return {
    matches: played,
    deaths,
    deadMinutes: played ? deadS / 60 / played : 0,
    killers: [...by]
      .map(([heroId, n]) => ({ heroId, deaths: n, matches: met.get(heroId) ?? 0 }))
      .sort((a, b) => b.deaths - a.deaths || a.matches - b.matches),
  };
}

/** The death closest to a point on the map, if one is within `reach` (a share of the map's side). */
export function nearestDeath(deaths: Death[], x: number, y: number, reach: number): Death | null {
  let best: Death | null = null;
  let distance = reach;
  for (const d of deaths) {
    if (!d.at) continue;
    const away = Math.hypot(d.at.x - x, d.at.y - y);
    if (away <= distance) [best, distance] = [d, away];
  }
  return best;
}
