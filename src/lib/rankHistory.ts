// The rank after each ranked match, from the match history. Pure, so `pnpm test:web` runs it.

export type HistoryRow = {
  match_id: number;
  hero_id: number;
  start_time: number;
  match_result: number;
  player_team: number;
  ranked_display_badge?: number | null;
  ranked_delta?: number | null;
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

export function rankStep(badge: number): number {
  return (Math.floor(badge / 10) - 1) * SUBRANKS + ((badge % 10) - 1);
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
