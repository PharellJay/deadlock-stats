import { useRef, useState, type ReactNode } from "react";
import { timeAgo } from "../lib/format";

const W = 320;
const H = 150;
const PAD = { right: 10, top: 10, bottom: 18 };

type Props = {
  /** What the picture says in a sentence, for screen readers. */
  label: string;
  /** Oldest first, two or more; `time` in unix seconds. */
  points: { value: number; time: number }[];
  lo: number;
  hi: number;
  lines: number[];
  ticks: { at: number; text: string }[];
  /** Room for the tick texts. */
  left: number;
  /** A value holds until the next point moves it. */
  steps?: boolean;
  tip: (index: number) => ReactNode;
};

/** One line over matches, evenly spaced. Hover or the arrow keys show what is behind each point. */
export function TrendChart({ label, points, lo, hi, lines, ticks, left, steps, tip }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const last = points.length - 1;
  const x = (i: number) => left + (i / last) * (W - left - PAD.right);
  const y = (value: number) => H - PAD.bottom - ((value - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const path = points.map((p, i) => (i === 0 ? `M${x(i)},${y(p.value)}` : steps ? `H${x(i)}V${y(p.value)}` : `L${x(i)},${y(p.value)}`)).join("");
  const marked = Math.min(active ?? last, last);
  const dot = points[marked];

  const pick = (clientX: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const at = (((clientX - box.left) / box.width) * W - left) / (W - left - PAD.right);
    setActive(Math.min(last, Math.max(0, Math.round(at * last))));
  };

  return (
    <div className="chart">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          setActive(Math.min(last, Math.max(0, marked + (e.key === "ArrowRight" ? 1 : -1))));
        }}
      >
        {lines.map((value) => (
          <line key={value} className="chart-grid" x1={left} x2={W - PAD.right} y1={y(value)} y2={y(value)} />
        ))}
        {ticks.map((t) => (
          <text key={t.at} className="chart-tick" x={left - 6} y={y(t.at) + 3.5} textAnchor="end">
            {t.text}
          </text>
        ))}
        <path className="chart-line" d={path} />
        {active != null && <line className="chart-cross" x1={x(marked)} x2={x(marked)} y1={PAD.top} y2={H - PAD.bottom} />}
        {dot && <circle className="chart-dot" cx={x(marked)} cy={y(dot.value)} r={4} />}
        <text className="chart-tick" x={left} y={H - 4}>
          {points[0] && timeAgo(points[0].time)}
        </text>
        <text className="chart-tick" x={W - PAD.right} y={H - 4} textAnchor="end">
          {points[last] && timeAgo(points[last].time)}
        </text>
      </svg>
      {active != null && (
        <div className="chart-tip" style={{ left: `${(x(marked) / W) * 100}%`, transform: `translateX(${marked > last / 2 ? "-100%" : "0"})` }}>
          {tip(marked)}
        </div>
      )}
    </div>
  );
}
