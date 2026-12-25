import { useMemo, useState } from "react";
import type { Rank } from "../lib/api";
import { formatNumber } from "../lib/format";
import {
  atAGlance,
  AXES,
  GRADE_MATCHES,
  MIN_SCORED,
  NUMBERS,
  numberSummary,
  standouts,
  strengths,
  trend,
  type Axis,
  type AxisId,
  type MatchReadings,
  type Strengths,
} from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";
import { Panel, Skeleton } from "./ui";

export const WINDOWS = [10, 20, 50] as const;
export type WindowSize = (typeof WINDOWS)[number];

/** How many of the last matches count. */
export function WindowTabs({ size, onSize }: { size: WindowSize; onSize: (n: WindowSize) => void }) {
  return (
    <span className="tabs" role="group" aria-label="Last matches">
      {WINDOWS.map((n) => (
        <button key={n} type="button" className="tab" aria-pressed={size === n} title={`Last ${n} matches`} onClick={() => onSize(n)}>
          {n}
        </button>
      ))}
    </span>
  );
}

/** One thing to try per axis. */
const ADVICE: Record<AxisId, string> = {
  fighting: "Join the fight when your team starts it, not halfway through.",
  aim: "Close the distance first, then shoot.",
  objectives: "After a won fight, take the next Guardian or Walker.",
  farming: "Clear the wave on the way to a camp, and the camp on the way back.",
  laning: "At low health go back to base. A death costs the troopers too.",
  survival: "Look at the deaths in your last matches: who, where, how fast.",
};

/** The overview card and the summary look at the same matches, so they always agree. */
export const SUMMARY_MATCHES = 20;

const W = 360;
const H = 312;
const CX = W / 2;
const CY = 156;
const R = 108;

function corner(i: number, share: number): [number, number] {
  const angle = (Math.PI * 2 * i) / AXES.length - Math.PI / 2;
  return [CX + Math.cos(angle) * R * share, CY + Math.sin(angle) * R * share];
}

const path = (points: [number, number][]) => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
const ring = (share: number) => path(AXES.map((_, i) => corner(i, share)));
const shape = (s: Strengths) => AXES.flatMap((a, i) => (s[a.id] ? [corner(i, s[a.id]!.score / 100)] : []));

/** `results`: `now` are the wins and `before` the losses. Without `onPick` it is a picture only. */
export function Radar({ now, before, results, active, onPick }: { now: Strengths; before: Strengths | null; results?: boolean; active?: AxisId; onPick?: (id: AxisId) => void }) {
  const summary = AXES.map(
    (a) => `${a.label} ${now[a.id]?.score ?? "unknown"}${before?.[a.id] ? `, ${results ? "in losses" : "before"} ${before[a.id]!.score}` : ""}`,
  ).join("; ");
  const points = shape(now);
  return (
    <svg className="radar" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Strengths out of 100${results ? " in wins" : ""}. ${summary}`}>
      {[0.25, 0.75, 1].map((r) => (
        <polygon key={r} className="radar-ring" points={ring(r)} />
      ))}
      {AXES.map((a, i) => {
        const [x, y] = corner(i, 1);
        return <line key={a.id} className="radar-ring" x1={CX} y1={CY} x2={x} y2={y} />;
      })}
      <polygon className="radar-middle" points={ring(0.5)} />
      {!results && before && <polygon className="radar-before" points={path(shape(before))} />}
      <polygon className={results ? "radar-wins" : "radar-now"} points={path(points)} />
      {results && before && <polygon className="radar-losses" points={path(shape(before))} />}
      {!results && points.map(([x, y], i) => <circle key={i} className="radar-dot" cx={x} cy={y} r={3.5} />)}
      {AXES.map((a, i) => {
        const [x, y] = corner(i, 1);
        const anchor = Math.abs(x - CX) < 1 ? "middle" : x > CX ? "start" : "end";
        const dx = anchor === "start" ? 9 : anchor === "end" ? -9 : 0;
        const top = y < CY - R + 1;
        const bottom = y > CY + R - 1;
        const ty = top ? y - 32 : bottom ? y + 20 : y - 6;
        return (
          <g key={a.id} className={`radar-label${a.id === active ? " active" : ""}`} onClick={onPick && (() => onPick(a.id))}>
            <text x={x + dx} y={ty} textAnchor={anchor}>
              {a.label}
            </text>
            <text className="radar-score" x={x + dx} y={ty + 24} textAnchor={anchor}>
              {results ? (
                <>
                  <tspan className="up">{now[a.id]?.score ?? "–"}</tspan>
                  <tspan className="down" dx={7}>
                    {before?.[a.id]?.score ?? "–"}
                  </tspan>
                </>
              ) : (
                (now[a.id]?.score ?? "–")
              )}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** The six scores as a small picture for the overview, over the same matches as the summary. */
export function RadarCard({ state, rankName }: { state: ReadingsState; rankName: string }) {
  const readings = useMemo(() => state.readings.slice(0, SUMMARY_MATCHES), [state.readings]);
  const scores = useMemo(() => strengths(readings), [readings]);
  if (!state.pending && (state.error || state.readings.length < MIN_SCORED)) return null;
  return (
    <Panel title="Performance" aside={!state.pending && <span title={`70 means: better than 70 of 100 players in ${rankName}`}>Last {readings.length}</span>} className="radar-card">
      <div className="strengths-small">{!state.pending && <Radar now={scores} before={null} />}</div>
    </Panel>
  );
}

/** The answer for the overview: two numbers that are good, two that are weak, as scores against the own rank. */
export function GlanceCard({ state, rankName }: { state: ReadingsState; rankName: string }) {
  const { good, weak } = useMemo(() => atAGlance(state.readings.slice(0, SUMMARY_MATCHES)), [state.readings]);
  if (state.pending)
    return (
      <Panel title="Good at">
        <Skeleton rows={5} height={20} />
      </Panel>
    );
  // Too few matches or no answer: the Performance tab says why, the overview just leaves the card out.
  if (state.error || state.readings.length < MIN_SCORED || good.length + weak.length === 0) return null;
  const list = (title: string, numbers: typeof good) =>
    numbers.length > 0 && (
      <div className="glance">
        <h2>{title}</h2>
        {numbers.map((n) => (
          <div key={n.id} className="glance-line" title={`Better than ${n.score} of 100 players in ${rankName}`}>
            <span>{NUMBERS[n.id].label}</span>
            <strong className={`num ${title === "Good at" ? "good" : "bad"}`}>{n.score}</strong>
          </div>
        ))}
      </div>
    );
  return (
    <section className="card glance-card">
      {list("Good at", good)}
      {list("Work on", weak)}
    </section>
  );
}

/** The rank compared with, as a tier; null for all ranks. */
export function RankSelect({ tier, onTier, ranks }: { tier: number | null; onTier: (tier: number | null) => void; ranks: Rank[] | undefined }) {
  return (
    <label className="field">
      Against
      <select className="select" value={tier ?? ""} onChange={(e) => onTier(e.target.value ? Number(e.target.value) : null)}>
        <option value="">All ranks</option>
        {(ranks ?? [])
          .filter((r) => r.tier > 0)
          .map((r) => (
            <option key={r.tier} value={r.tier}>
              {r.name}
            </option>
          ))}
      </select>
    </label>
  );
}

/** What an axis is made of: the player's average beside the usual at the rank and before, or in wins and in losses. */
function AxisDetail({ axis, now, before, results, rankName }: { axis: Axis; now: MatchReadings[]; before: MatchReadings[] | null; results: boolean; rankName: string }) {
  const rows = axis.parts.flatMap(([id]) => {
    const n = numberSummary(id, now);
    return n ? [{ id, n, b: before ? numberSummary(id, before) : null }] : [];
  });
  return (
    <div className="strength-detail">
      <table className="table-tight">
        <thead>
          <tr>
            <th>{axis.label}</th>
            <th className="n">{results ? "Wins" : "You"}</th>
            {!results && <th className="n">{rankName}</th>}
            {before && <th className="n">{results ? "Losses" : "Before"}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, n, b }) => (
            <tr key={id}>
              <td>{NUMBERS[id].label}</td>
              <td className="n strong">{formatNumber(NUMBERS[id].kind, n.value)}</td>
              {!results && <td className="n">{formatNumber(NUMBERS[id].kind, n.usual)}</td>}
              {before && <td className={results ? "n strong" : "n muted"}>{b ? formatNumber(NUMBERS[id].kind, b.value) : "–"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!results && <p className="small muted">{ADVICE[axis.id]}</p>}
    </div>
  );
}

type Props = {
  state: ReadingsState;
  size: WindowSize;
  onSize: (n: WindowSize) => void;
  /** The rank compared with. */
  rankName: string;
};

type Compare = "before" | "results";

/** The last `size` matches split into wins and losses, or null when one side has too few. */
function byResult({ readings, matches }: ReadingsState, size: number): { wins: MatchReadings[]; losses: MatchReadings[] } | null {
  const pick = (result: boolean) => readings.slice(0, size).filter((_, i) => matches[i]?.won === result);
  const wins = pick(true);
  const losses = pick(false);
  return wins.length >= MIN_SCORED && losses.length >= MIN_SCORED ? { wins, losses } : null;
}

/**
 * Strengths and weaknesses as a radar: six scores against players of a rank for the last matches,
 * beside the same number of matches before them, or the wins beside the losses.
 */
export function StrengthsPanel({ state, size, onSize, rankName }: Props) {
  const [compare, setCompare] = useState<Compare | null>("before");
  const [picked, setPicked] = useState<AxisId | null>(null);
  const { readings } = state;
  const recent = useMemo(() => readings.slice(0, size), [readings, size]);
  const earlier = useMemo(() => readings.slice(size, size * 2), [readings, size]);
  const split = useMemo(() => byResult(state, size), [state, size]);
  const canCompare = earlier.length >= MIN_SCORED;
  // The smallest stretch from here on with enough wins and losses; "Wins and losses" switches to it.
  const splitSize = WINDOWS.find((n) => n >= size && byResult(state, n));
  const results = compare === "results" && split != null;
  const nowReadings = results ? split.wins : recent;
  const beforeReadings = results ? split.losses : compare === "before" && canCompare ? earlier : null;
  const now = useMemo(() => strengths(nowReadings), [nowReadings]);
  const before = useMemo(() => (beforeReadings ? strengths(beforeReadings) : null), [beforeReadings]);
  const { best, worst } = standouts(now);
  const gap = (id: AxisId) => (now[id]?.score ?? 0) - (before?.[id]?.score ?? 0);
  const axes = results ? [...AXES].sort((a, b) => gap(b.id) - gap(a.id)) : AXES;
  const active = picked ?? (results ? axes[0]!.id : (worst?.id ?? best?.id ?? AXES[0]!.id));
  const activeAxis = AXES.find((a) => a.id === active) ?? AXES[0]!;

  const body = (
      <div className="strengths">
        <div className="strengths-chart">
          <Radar now={now} before={before} results={results} active={active} onPick={setPicked} />
          <div className="radar-legend small">
            <span>
              <svg width="18" height="10" aria-hidden="true">
                <rect className={results ? "radar-wins" : "radar-now"} x="1" y="1" width="16" height="8" />
              </svg>
              {results ? `${nowReadings.length} wins` : `Last ${recent.length}`}
            </span>
            {beforeReadings && (
              <span>
                <svg width="18" height="10" aria-hidden="true">
                  <line className={results ? "radar-losses" : "radar-before"} x1="0" x2="18" y1="5" y2="5" />
                </svg>
                {beforeReadings.length} {results ? "losses" : "before"}
              </span>
            )}
            <span className="muted">
              <svg width="18" height="10" aria-hidden="true">
                <line className="radar-middle" x1="0" x2="18" y1="5" y2="5" />
              </svg>
              {rankName}
            </span>
          </div>
        </div>
        <div className="strengths-side">
          <table className="table-tight strengths-table">
            <thead>
              <tr>
                <th title={`Better than this many of 100 players in ${rankName}`}>Out of 100</th>
                <th className="n">{results ? "Wins" : "Now"}</th>
                {before && <th className="n">{results ? "Losses" : "Before"}</th>}
                {before && (
                  <th className="n" title={results ? "Almost every number is higher in wins. The widest and the narrowest gaps tell most." : undefined}>
                    {results ? "Gap" : "Change"}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {axes.map((a) => {
                const n = now[a.id];
                const b = before?.[a.id] ?? null;
                const t = trend(a, n, b);
                const diff = n && b ? n.score - b.score : null;
                return (
                  <tr key={a.id} className={`clickable${a.id === active ? " selected" : ""}`} onClick={() => setPicked(a.id)}>
                    <td>
                      <button type="button" className="link inline strong" aria-pressed={a.id === active}>
                        {a.label}
                      </button>
                    </td>
                    <td className="n strong">{n?.score ?? "–"}</td>
                    {before && <td className={results ? "n strong" : "n muted"}>{b?.score ?? "–"}</td>}
                    {before && (
                      <td className="n">
                        {diff == null ? (
                          "–"
                        ) : t === "same" ? (
                          <span className="muted" title="Could be luck">
                            {signed(diff)}
                          </span>
                        ) : (
                          <span className={results ? undefined : t === "up" ? "good" : "bad"}>{signed(diff)}</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <AxisDetail axis={activeAxis} now={nowReadings} before={beforeReadings} results={results} rankName={rankName} />
        </div>
        <details className="why strengths-help">
          <summary>How to read this</summary>
          <p className="small muted">
            70 means: better than 70 of 100 players in {rankName}, measured on the same heroes. A coloured change is more than luck, a grey one may not
            be. The grade on the profile takes all six over the last {GRADE_MATCHES} matches: S+ is the best 2 of 100, S the best 10, A 30, B 60, C 85.
          </p>
        </details>
      </div>
  );

  return (
    <Panel
      title={`Last ${recent.length} matches`}
      aside={
            <span className="tabs" role="group" aria-label="Compare">
              <button
                type="button"
                className="tab"
                aria-pressed={compare === "before" && canCompare}
                disabled={!canCompare}
                title={canCompare ? `The ${earlier.length} matches before` : `Needs ${MIN_SCORED} matches before the last ${size}`}
                onClick={() => setCompare(compare === "before" ? null : "before")}
              >
                Before
              </button>
              <button
                type="button"
                className="tab"
                aria-pressed={results}
                disabled={splitSize == null}
                title={splitSize == null ? `Needs ${MIN_SCORED} wins and ${MIN_SCORED} losses` : undefined}
                onClick={() => {
                  if (results || splitSize == null) return setCompare(null);
                  onSize(splitSize);
                  setCompare("results");
                }}
              >
                Wins and losses
              </button>
            </span>
      }
    >
      {body}
    </Panel>
  );
}

function signed(n: number): string {
  return n === 0 ? "±0" : `${n > 0 ? "+" : "−"}${Math.abs(n)}`;
}
