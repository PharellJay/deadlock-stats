import { useMemo, useRef, useState } from "react";
import type { Hero, Rank } from "../lib/api";
import { rankLabel } from "../lib/assets";
import { timeAgo } from "../lib/format";
import { SUBRANKS, type RankPoint } from "../lib/rankHistory";

const W = 320;
const H = 150;
const PAD = { left: 78, right: 10, top: 10, bottom: 18 };

/**
 * The rank after each ranked match as a step line: a rank holds until the next match moves it.
 * Hover or arrow keys show the match behind each step.
 */
export function RankHistory({ points, ranks, heroById }: { points: RankPoint[]; ranks: Rank[] | undefined; heroById: Map<number, Hero> }) {
  const [active, setActive] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const geo = useMemo(() => {
    const steps = points.map((p) => p.step);
    let lo = Math.min(...steps) - 1;
    let hi = Math.max(...steps) + 1;
    if (hi - lo < SUBRANKS) {
      const pad = (SUBRANKS - (hi - lo)) / 2;
      lo -= Math.floor(pad);
      hi += Math.ceil(pad);
    }
    lo = Math.max(0, lo);
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (points.length === 1 ? plotW : (i / (points.length - 1)) * plotW);
    const y = (step: number) => PAD.top + plotH - ((step - lo) / (hi - lo)) * plotH;
    // Tier starts when the range spans tiers, otherwise every other subrank.
    let ticks: number[] = [];
    for (let s = Math.ceil(lo); s <= hi; s++) if (s % SUBRANKS === 0) ticks.push(s);
    if (ticks.length < 2) {
      ticks = [];
      for (let s = Math.ceil(lo); s <= hi; s++) if (s % 2 === 0) ticks.push(s);
    }
    let d = "";
    points.forEach((p, i) => {
      d += i === 0 ? `M${x(i)},${y(p.step)}` : `H${x(i)}V${y(p.step)}`;
    });
    return { x, y, ticks, d };
  }, [points]);

  const badgeOf = (step: number) => (Math.floor(step / SUBRANKS) + 1) * 10 + (step % SUBRANKS) + 1;
  // The profile renders this with two points or more.
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const shown = active != null ? points[active] : null;

  const pick = (clientX: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const px = ((clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((_, i) => {
      if (Math.abs(geo.x(i) - px) < Math.abs(geo.x(best) - px)) best = i;
    });
    setActive(best);
  };

  const change = last.step - first.step;
  const summary = `Rank from ${rankLabel(ranks, first.badge)} to ${rankLabel(ranks, last.badge)} over ${points.length} ranked matches`;

  return (
    <div className="rank-history">
      <div className="rank-history-head">
        <span className="small muted">
          Last {points.length} ranked {points.length === 1 ? "match" : "matches"}
        </span>
        <span className={`small strong num ${change > 0 ? "good" : change < 0 ? "bad" : "muted"}`}>
          {change === 0 ? "no change" : `${change > 0 ? "+" : "−"}${Math.abs(change)} ${Math.abs(change) === 1 ? "subrank" : "subranks"}`}
        </span>
      </div>
      <div className="chart">
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={summary}
          tabIndex={0}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const at = active ?? points.length - 1;
            setActive(Math.min(points.length - 1, Math.max(0, at + (e.key === "ArrowRight" ? 1 : -1))));
          }}
        >
          {geo.ticks.map((s) => (
            <g key={s}>
              <line className="chart-grid" x1={PAD.left} x2={W - PAD.right} y1={geo.y(s)} y2={geo.y(s)} />
              <text className="chart-tick" x={PAD.left - 6} y={geo.y(s) + 3.5} textAnchor="end">
                {rankLabel(ranks, badgeOf(s))}
              </text>
            </g>
          ))}
          <path className="chart-line" d={geo.d} />
          {shown && active != null && <line className="chart-cross" x1={geo.x(active)} x2={geo.x(active)} y1={PAD.top} y2={H - PAD.bottom} />}
          {(shown ? [active as number] : [points.length - 1]).map((i) => (
            <circle key={i} className="chart-dot" cx={geo.x(i)} cy={geo.y(points[i]!.step)} r={4} />
          ))}
          <text className="chart-tick" x={PAD.left} y={H - 4}>
            {timeAgo(first.startTime)}
          </text>
          <text className="chart-tick" x={W - PAD.right} y={H - 4} textAnchor="end">
            {timeAgo(last.startTime)}
          </text>
        </svg>
        {shown && active != null && (
          <div className="chart-tip" style={{ left: `${(geo.x(active) / W) * 100}%`, transform: `translateX(${active > points.length / 2 ? "-100%" : "0"})` }}>
            <strong>{rankLabel(ranks, shown.badge)}</strong>
            <span>
              {shown.won ? "Win" : "Loss"} on {heroById.get(shown.heroId)?.name ?? "?"} · {timeAgo(shown.startTime)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
