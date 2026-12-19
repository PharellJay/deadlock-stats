import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiGet, playerMetricsSchema, query, rankedSeasonSchema, type Hero, type Rank } from "../lib/api";
import { badgeParts, rankLabel } from "../lib/assets";
import { count, timeAgo } from "../lib/format";
import {
  ETERNUS_TIER,
  MIN_SLOT_MATCHES,
  SESSION_SLOTS,
  rulerPosition,
  type CurrentSession,
  type Insight,
  type MetricValues,
  type ModeFilter,
  type ModeId,
  type RankProgress,
  type SessionSlot,
} from "../lib/profileStats";
import { HeroIcon, Skeleton, WinRate } from "./ui";

/** Overall, Ranked, Normal, Street Brawl. */
export function ModeTabs({ modes, value, onChange }: { modes: ModeFilter[]; value: ModeId; onChange: (id: ModeId) => void }) {
  return (
    <div className="tabs" role="tablist" aria-label="Game mode">
      {modes.map((m) => (
        <button key={m.id} type="button" role="tab" className="tab" aria-selected={value === m.id} onClick={() => onChange(m.id)}>
          {m.label}
        </button>
      ))}
    </div>
  );
}

/** Subrank sizes and the points a win gives, from the current normal ranked season. */
export function useRankedSeason() {
  return useQuery({
    queryKey: ["ranked-seasons"],
    queryFn: () => apiGet("/v1/assets/ranked-seasons", z.array(rankedSeasonSchema)),
    staleTime: Infinity,
    select: (seasons) => {
      const season = [...seasons].reverse().find((s) => (s.ranked_type ?? "normal") === "normal");
      return {
        subrankPoints: season?.rank_info?.find((r) => r.sub_rank_xp?.length)?.sub_rank_xp ?? undefined,
        winGrant: season?.base_win_loss_point_grant ?? null,
      };
    },
  });
}

function nextBadge(badge: number): number {
  const parts = badgeParts(badge);
  if (!parts) return badge;
  return parts.subrank >= 6 ? (parts.tier + 1) * 10 + 1 : badge + 1;
}

/** "640 / 1000 to Ascendant 5 · about 2 wins", with a bar; placement and demotion protection below. */
export function RankPoints({ progress, badge, ranks }: { progress: RankProgress; badge: number; ranks: Rank[] | undefined }) {
  const share = progress.into / progress.size;
  return (
    <div className="rank-points">
      <div className="rank-points-bar" role="img" aria-label={`${progress.into} of ${progress.size} points to ${rankLabel(ranks, nextBadge(badge))}`}>
        <span style={{ width: `${Math.max(2, share * 100)}%` }} />
      </div>
      <span className="small muted num">
        {count(progress.into)} / {count(progress.size)} to {rankLabel(ranks, nextBadge(badge))}
        {progress.winsToNext != null && ` · about ${progress.winsToNext} ${progress.winsToNext === 1 ? "win" : "wins"}`}
      </span>
      {(progress.calibrationLeft > 0 || progress.protectionLeft > 0) && (
        <span className="small muted">
          {progress.calibrationLeft > 0 && `${progress.calibrationLeft} placement ${progress.calibrationLeft === 1 ? "match" : "matches"} left`}
          {progress.calibrationLeft > 0 && progress.protectionLeft > 0 && " · "}
          {progress.protectionLeft > 0 && `demotion protection for ${progress.protectionLeft} ${progress.protectionLeft === 1 ? "loss" : "losses"}`}
        </span>
      )}
    </div>
  );
}

export function isEternus(badge: number | null | undefined): boolean {
  return (badgeParts(badge)?.tier ?? 0) >= ETERNUS_TIER;
}

const ORDINAL = ["1st", "2nd", "3rd", "4th", "5th"];

/** Win rate by match number within a play session, and how the current session stands. */
export function SessionPanel({ slots, current }: { slots: SessionSlot[]; current: CurrentSession | null }) {
  const enough = slots.filter((s) => s.matches >= MIN_SLOT_MATCHES);
  return (
    <div className="stack tight">
      {current && (
        <div className="row nowrap" style={{ gap: 8 }}>
          <span className="label">{current.active ? "This session" : "Last session"}</span>
          <span className="small num">
            <span className="good">{current.wins}W</span> <span className="bad">{current.losses}L</span>
          </span>
          <span className="small muted">started {timeAgo(current.startedAt)}</span>
        </div>
      )}
      {enough.length >= 2 ? (
        <div className="session-bars" role="list" aria-label="Win rate by match of the session">
          {slots.map((s) => {
            const rate = s.matches ? s.wins / s.matches : null;
            const shown = s.matches >= MIN_SLOT_MATCHES && rate != null;
            return (
              <div key={s.slot} className="session-bar" role="listitem" title={`${s.wins} of ${s.matches} won`}>
                <span className="small num">{shown ? <WinRate rate={rate} /> : <span className="muted">–</span>}</span>
                <span className="session-bar-track">
                  <span className={shown ? "" : "thin"} style={{ height: `${shown ? Math.max(4, rate * 100) : 4}%` }} />
                </span>
                <span className="small muted">{s.slot === SESSION_SLOTS ? `${ORDINAL[s.slot - 1]}+` : ORDINAL[s.slot - 1]}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Not enough matches yet to show how a session usually goes.
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        A session ends after a break of 90 minutes. Each bar is the win rate of that match of the session.
      </p>
    </div>
  );
}

/** Short notes on streaks, form and heroes. */
export function InsightList({ items, heroById }: { items: Insight[]; heroById: Map<number, Hero> }) {
  if (!items.length) return null;
  return (
    <ul className="insights">
      {items.map((i) => (
        <li key={i.kind} className="insight">
          <InsightText insight={i} heroById={heroById} />
        </li>
      ))}
    </ul>
  );
}

function InsightText({ insight: i, heroById }: { insight: Insight; heroById: Map<number, Hero> }) {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  switch (i.kind) {
    case "streak":
      return (
        <>
          <span className={`insight-mark ${i.won ? "good" : "bad"}`}>{i.n}</span>
          <span>{i.won ? `wins in a row.` : `losses in a row. A short break often helps more than one more match.`}</span>
        </>
      );
    case "form":
      return (
        <>
          <span className={`insight-mark ${i.recent > i.overall ? "good" : "bad"}`}>{pct(i.recent)}</span>
          <span>
            won of the last {i.n} matches, against {pct(i.overall)} usually: {i.recent > i.overall ? "in form" : "a dip"}.
          </span>
        </>
      );
    case "comfort": {
      const hero = heroById.get(i.heroId);
      return (
        <>
          <HeroIcon hero={hero} size={24} />
          <span>
            <strong>{hero?.name ?? "This hero"}</strong> wins most: {pct(i.rate)} over {count(i.matches)} matches, against {pct(i.overall)} overall.
          </span>
        </>
      );
    }
    case "trap": {
      const hero = heroById.get(i.heroId);
      return (
        <>
          <HeroIcon hero={hero} size={24} />
          <span>
            <strong>{hero?.name ?? "This hero"}</strong> wins less than your others: {pct(i.rate)} over {count(i.matches)} matches, against {pct(i.overall)} overall.
          </span>
        </>
      );
    }
    case "session":
      return (
        <>
          <span className="insight-mark bad">{pct(i.later)}</span>
          <span>
            won after the first {i.after} {i.after === 1 ? "match" : "matches"} of a session, {pct(i.before)} before.
          </span>
        </>
      );
  }
}

type Metric = { key: string; label: string; lowerIsBetter?: boolean; format: (v: number) => string };
const METRICS: Metric[] = [
  { key: "net_worth_per_min", label: "Souls / min", format: (v) => count(Math.round(v)) },
  { key: "player_damage_per_min", label: "Damage / min", format: (v) => count(Math.round(v)) },
  { key: "kda", label: "KDA", format: (v) => v.toFixed(2) },
  { key: "deaths", label: "Deaths", lowerIsBetter: true, format: (v) => v.toFixed(1) },
  { key: "accuracy", label: "Accuracy", format: (v) => `${(v * 100).toFixed(0)}%` },
];

/**
 * The player's typical match (median) placed among players of their own rank: the ruler runs
 * from the rank's 5th to its 95th percentile, the band is its middle half, the tick its median.
 * Both sides cover the last 30 days of normal matches.
 */
export function RankBenchmark({ accountId, badge, ranks }: { accountId: number; badge: number | null | undefined; ranks: Rank[] | undefined }) {
  const tier = badgeParts(badge)?.tier ?? null;
  const own = useQuery({
    queryKey: ["player-metrics", accountId],
    queryFn: () => apiGet(`/v1/analytics/player-stats/metrics${query({ account_ids: accountId })}`, playerMetricsSchema),
    staleTime: 60 * 60 * 1000,
  });
  const bracket = useQuery({
    queryKey: ["rank-metrics", tier],
    enabled: tier != null && tier > 0,
    queryFn: () =>
      apiGet(
        `/v1/analytics/player-stats/metrics${query({ min_average_badge: tier! * 10 + 1, max_average_badge: tier! * 10 + 6 })}`,
        playerMetricsSchema,
      ),
    staleTime: 60 * 60 * 1000,
  });
  if (tier == null || tier === 0) {
    return <p className="small muted" style={{ margin: 0 }}>Needs a rank: play a ranked match first.</p>;
  }
  if (own.isPending || bracket.isPending) return <Skeleton rows={5} height={22} />;
  if (own.error || bracket.error) return <p className="small muted" style={{ margin: 0 }}>The comparison could not be loaded right now.</p>;
  const rows = METRICS.map((m) => ({ m, mine: own.data[m.key]?.percentile50, range: bracket.data[m.key] })).filter(
    (r): r is { m: Metric; mine: number; range: MetricValues } => r.mine != null && r.range != null && rulerPosition(r.mine, r.range) != null,
  );
  if (!rows.length) return <p className="small muted" style={{ margin: 0 }}>No matches in the last 30 days to compare.</p>;
  const rankName = ranks?.find((r) => r.tier === tier)?.name ?? `Tier ${tier}`;
  return (
    <div className="stack tight">
      {rows.map(({ m, mine, range }) => {
        const pos = rulerPosition(mine, range)!;
        const lo = rulerPosition(range.percentile25 ?? range.percentile5!, range)!;
        const hi = rulerPosition(range.percentile75 ?? range.percentile95!, range)!;
        const mid = range.percentile50 != null ? rulerPosition(range.percentile50, range) : null;
        const above = range.percentile50 != null && (m.lowerIsBetter ? mine < range.percentile50 : mine > range.percentile50);
        return (
          <div key={m.key} className="bench-row" title={`${rankName} median ${range.percentile50 != null ? m.format(range.percentile50) : "–"}, middle half ${m.format(range.percentile25 ?? 0)} to ${m.format(range.percentile75 ?? 0)}`}>
            <span className="small">{m.label}</span>
            <span className="bench-ruler" aria-hidden="true">
              <span className="bench-band" style={{ left: `${lo * 100}%`, width: `${Math.max(1, (hi - lo) * 100)}%` }} />
              {mid != null && <span className="bench-median" style={{ left: `${mid * 100}%` }} />}
              <span className={`bench-dot${above ? " above" : ""}`} style={{ left: `${pos * 100}%` }} />
            </span>
            <span className="small num strong" style={{ textAlign: "right" }}>
              {m.format(mine)}
            </span>
          </div>
        );
      })}
      <p className="small muted" style={{ margin: 0 }}>
        The dot is your typical match, the band the middle half of {rankName} players, the line their median. Last 30 days.
      </p>
    </div>
  );
}
