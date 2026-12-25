import { useMemo } from "react";
import { timeAgo } from "../lib/format";
import { performanceTrend, TREND_MATCHES } from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";
import { TrendChart } from "./TrendChart";
import { Empty } from "./ui";

/** Where a letter begins on the scale of 100, and the middle of its band for the label. */
const BANDS = [15, 40, 70, 90];
const LETTERS = [
  { at: 95, text: "S" },
  { at: 80, text: "A" },
  { at: 55, text: "B" },
  { at: 27, text: "C" },
  { at: 7, text: "D" },
];
const CHANGE = { up: ["Better", "good"], down: ["Worse", "bad"], same: ["No clear change", "muted"] } as const;

/** The grade over the last matches: is the player getting better? */
export function PerformanceTrend({ state, rankName }: { state: ReadingsState; rankName: string }) {
  const { matches, points, change } = useMemo(() => performanceTrend(state.readings), [state.readings]);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || !change)
    return (
      <Empty>
        Needs {2 * TREND_MATCHES} finished 6v6 matches, {matches} so far.
      </Empty>
    );
  const [text, tone] = CHANGE[change];
  const time = (index: number) => state.matches[index]?.startTime ?? 0;
  return (
    <div>
      <div className="chart-head">
        <span className="small muted" title={`Each point is the grade over ${TREND_MATCHES} matches, against ${rankName}.`}>
          Last {matches} matches
        </span>
        <span className={`small strong ${tone}`} title="The newer half of these matches against the older half. Small differences can be luck.">
          {text}
        </span>
      </div>
      <TrendChart
        label={`Grade from ${first.grade} to ${last.grade} over ${matches} matches. ${text}.`}
        points={points.map((p) => ({ value: p.score, time: time(p.index) }))}
        lo={0}
        hi={100}
        lines={BANDS}
        ticks={LETTERS}
        left={22}
        tip={(i) => {
          const p = points[i];
          return (
            p && (
              <>
                <strong>{p.grade}</strong>
                <span>
                  {TREND_MATCHES} matches up to {timeAgo(time(p.index))}
                </span>
              </>
            )
          );
        }}
      />
    </div>
  );
}
