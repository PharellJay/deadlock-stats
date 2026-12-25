import { useMemo } from "react";
import type { Hero, Rank } from "../lib/api";
import { rankLabel } from "../lib/assets";
import { timeAgo } from "../lib/format";
import { stepBadge, stepRange, SUBRANKS, type RankPoint } from "../lib/rankHistory";
import { TrendChart } from "./TrendChart";

/** The rank after each ranked match as a step line: a rank holds until the next match moves it. */
export function RankHistory({ points, ranks, heroById }: { points: RankPoint[]; ranks: Rank[] | undefined; heroById: Map<number, Hero> }) {
  const { lo, hi, steps } = useMemo(() => {
    const range = stepRange(points.map((p) => p.step));
    const all: number[] = [];
    for (let s = Math.ceil(range.lo); s <= range.hi; s++) all.push(s);
    // Tier starts when the range spans tiers, otherwise every other subrank.
    const tiers = all.filter((s) => s % SUBRANKS === 0);
    return { ...range, steps: tiers.length < 2 ? all.filter((s) => s % 2 === 0) : tiers };
  }, [points]);

  // The profile renders this with two points or more.
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const change = last.step - first.step;

  return (
    <div>
      <div className="chart-head">
        <span className="small muted">Last {points.length} ranked matches</span>
        <span className={`small strong num ${change > 0 ? "good" : change < 0 ? "bad" : "muted"}`}>
          {change === 0 ? "no change" : `${change > 0 ? "+" : "−"}${Math.abs(change)} ${Math.abs(change) === 1 ? "subrank" : "subranks"}`}
        </span>
      </div>
      <TrendChart
        label={`Rank from ${rankLabel(ranks, first.badge)} to ${rankLabel(ranks, last.badge)} over ${points.length} ranked matches`}
        points={points.map((p) => ({ value: p.step, time: p.startTime }))}
        lo={lo}
        hi={hi}
        lines={steps}
        ticks={steps.map((s) => ({ at: s, text: rankLabel(ranks, stepBadge(s)) }))}
        left={78}
        steps
        tip={(i) => {
          const p = points[i];
          return (
            p && (
              <>
                <strong>{rankLabel(ranks, p.badge)}</strong>
                <span>
                  {p.won ? "Win" : "Loss"} on {heroById.get(p.heroId)?.name ?? "?"} · {timeAgo(p.startTime)}
                </span>
              </>
            )
          );
        }}
      />
    </div>
  );
}
