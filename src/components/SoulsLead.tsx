import { useId, useMemo, useRef, useState } from "react";
import { compact, duration } from "../lib/format";
import type { LeadPoint } from "../lib/matchDetail";
import { signedSouls } from "../lib/souls";
import { Panel } from "./ui";

const W = 280;
const H = 84;
const PAD = { left: 2, right: 6, top: 7, bottom: 18 };

/** The home team's souls lead over the match: above the line it leads, below the enemy team. */
export function SoulsLead({ points, homeTeam, homeName }: { points: LeadPoint[]; homeTeam: number; homeName: string }) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);

  const geo = useMemo(() => {
    const end = points[points.length - 1]!.time;
    const leads = points.map((p) => p.lead);
    // Only as high as the match went, but a small lead must not look like a landslide.
    const top = Math.max(1000, ...leads);
    const bottom = Math.min(-1000, ...leads);
    const x = (t: number) => PAD.left + (t / end) * (W - PAD.left - PAD.right);
    const y = (v: number) => PAD.top + ((top - v) / (top - bottom)) * (H - PAD.top - PAD.bottom);
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.time)},${y(p.lead)}`).join("");
    return { x, y, line, area: `${line}L${x(end)},${y(0)}L${x(0)},${y(0)}Z`, end };
  }, [points]);

  const pick = (clientX: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const px = ((clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(geo.x(p.time) - px) < Math.abs(geo.x(points[best]!.time) - px)) best = i;
    });
    setActive(best);
  };

  const last = points[points.length - 1]!;
  const at = active != null ? points[active]! : last;
  const leader = at.lead === 0 ? "Even" : `${at.lead > 0 ? homeName : "Enemy team"} ahead`;

  return (
    <Panel
      title="Souls lead"
      aside={
        <span className={`lead-value num${at.lead === 0 ? "" : ` t${at.lead > 0 ? homeTeam : 1 - homeTeam}`}`} title={`${leader}: ${compact(at.souls[0])} vs ${compact(at.souls[1])} souls`}>
          {active != null && <span className="muted">{duration(at.time)}</span>}
          {signedSouls(at.lead)}
        </span>
      }
    >
      <svg
        ref={svg}
        className="lead-chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Souls lead over the match. At ${duration(at.time)}: ${leader}, ${signedSouls(at.lead)}.`}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const from = active ?? points.length - 1;
          setActive(Math.min(points.length - 1, Math.max(0, from + (e.key === "ArrowRight" ? 1 : -1))));
        }}
      >
        <defs>
          <clipPath id={`${id}-up`}>
            <rect x={0} y={0} width={W} height={geo.y(0)} />
          </clipPath>
          <clipPath id={`${id}-down`}>
            <rect x={0} y={geo.y(0)} width={W} height={H} />
          </clipPath>
        </defs>
        <path className={`lead-area t${homeTeam}`} d={geo.area} clipPath={`url(#${id}-up)`} />
        <path className={`lead-area t${1 - homeTeam}`} d={geo.area} clipPath={`url(#${id}-down)`} />
        <line className="chart-zero" x1={PAD.left} x2={W - PAD.right} y1={geo.y(0)} y2={geo.y(0)} />
        <path className="chart-line" d={geo.line} />
        {active != null && <line className="chart-cross" x1={geo.x(at.time)} x2={geo.x(at.time)} y1={PAD.top} y2={H - PAD.bottom} />}
        <circle className="chart-dot" cx={geo.x(at.time)} cy={geo.y(at.lead)} r={4} />
        <text className="chart-tick" x={PAD.left} y={H - 3}>
          0:00
        </text>
        <text className="chart-tick" x={W - PAD.right + 4} y={H - 3} textAnchor="end">
          {duration(geo.end)}
        </text>
      </svg>
    </Panel>
  );
}
