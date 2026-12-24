// The rank after each ranked match, from the match history. Pure, so `pnpm test:web` runs it.

export type HistoryRow = {
  match_id: number;
  hero_id: number;
  start_time: number;
  match_result: number;
  player_team: number;
  ranked_display_badge?: number | null;
};

export type RankPoint = {
  matchId: number;
  heroId: number;
  startTime: number;
  won: boolean;
  /** Badge as the API writes it: tier × 10 + subrank (64 = tier 6, subrank 4). */
  badge: number;
  /** The badge on one even scale: six subranks per tier, so the steps are equal. */
  step: number;
};

export const SUBRANKS = 6;
/** Eternus 6; nothing comes after it. */
const TOP_STEP = 11 * SUBRANKS - 1;

export function rankStep(badge: number): number {
  return (Math.floor(badge / 10) - 1) * SUBRANKS + ((badge % 10) - 1);
}

/** The badge at a step, the way back from `rankStep`. */
export function stepBadge(step: number): number {
  return (Math.floor(step / SUBRANKS) + 1) * 10 + (step % SUBRANKS) + 1;
}

/** The middle of several badges; null without any. Badges themselves jump from 66 to 71, their steps do not. */
export function averageBadge(badges: (number | null)[]): number | null {
  const steps = badges.filter((b): b is number => (b ?? 0) > 10).map(rankStep);
  return steps.length ? stepBadge(Math.round(steps.reduce((a, b) => a + b, 0) / steps.length)) : null;
}

/** The last `limit` ranked matches with a badge, oldest first. */
export function rankHistory(rows: HistoryRow[], limit = 40): RankPoint[] {
  return rows
    .filter((r) => (r.ranked_display_badge ?? 0) > 10)
    .sort((a, b) => a.start_time - b.start_time)
    .slice(-limit)
    .map((r) => {
      const badge = r.ranked_display_badge as number;
      return {
        matchId: r.match_id,
        heroId: r.hero_id,
        startTime: r.start_time,
        won: r.match_result === r.player_team,
        badge,
        step: rankStep(badge),
      };
    });
}

/** The part of the scale a chart shows: a step of air around the ranks, at least one tier, never past the ends of the scale. */
export function stepRange(steps: number[]): { lo: number; hi: number } {
  let lo = Math.max(0, Math.min(...steps) - 1);
  let hi = Math.min(TOP_STEP, Math.max(...steps) + 1);
  const missing = Math.max(0, SUBRANKS - (hi - lo));
  hi = Math.min(TOP_STEP, hi + Math.ceil(missing / 2));
  lo = Math.max(0, Math.min(lo, hi - SUBRANKS));
  hi = Math.max(hi, lo + SUBRANKS);
  return { lo, hi };
}
