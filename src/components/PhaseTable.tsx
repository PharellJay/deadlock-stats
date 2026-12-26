import { useMemo } from "react";
import { count, duration } from "../lib/format";
import { PHASES, phaseRow, type PhaseCell, type PhaseNumber } from "../lib/phases";
import type { StrengthMatch } from "../lib/strengths";
import { useRankSnapshots } from "../lib/strengthsData";
import { ErrorNote, Panel, Skeleton } from "./ui";

/** Souls are missing here on purpose: the curve beside this table shows them. */
const ROWS: { id: PhaseNumber; label: string }[] = [
  { id: "damage", label: "Hero damage" },
  { id: "objectives", label: "Objective damage" },
  { id: "deaths", label: "Deaths" },
];

function difference(id: PhaseNumber, { own, usual }: PhaseCell): string {
  const gap = own - usual;
  const sign = gap < 0 ? "−" : "+";
  if (id === "deaths") return `${sign}${Math.abs(gap).toFixed(1)}`;
  return `${sign}${Math.round((Math.abs(gap) / usual) * 100)}%`;
}

/** Where in a match the player gains or falls behind: lane, mid and late game against the rank. */
export function PhaseTable({ matches, tier, rankName, ready, who }: { matches: StrengthMatch[]; tier: number | null; rankName: string; ready: boolean; who: string }) {
  const rank = useRankSnapshots(tier, ready);
  const rows = useMemo(() => ROWS.map((r) => ({ ...r, cells: phaseRow(r.id, matches, rank.data) })), [matches, rank.data]);
  return (
    <Panel title="Phases" flush>
      {rank.error ? (
        <ErrorNote error={rank.error} prefix="Phases could not be loaded. " />
      ) : rank.isPending ? (
        <Skeleton rows={4} height={36} />
      ) : (
        <table className="table-tight phase-table">
          <thead>
            <tr>
              <th />
              {PHASES.map((p) => (
                <th key={p.id} className="n" title={`${duration(p.from)} to ${duration(p.to)}`}>
                  {p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, label, cells }) => (
              <tr key={id}>
                <td>{label}</td>
                {cells.map((cell, i) => (
                  <td key={PHASES[i]!.id} className="n">
                    {cell ? (
                      <span title={`${who} ${show(id, cell.own)}, ${rankName} ${show(id, cell.usual)}, ${cell.matches} matches`}>
                        <span className="strong">{show(id, cell.own)}</span>
                        <span className={cell.tone === "even" ? "muted" : cell.tone}>{difference(id, cell)}</span>
                      </span>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

const show = (id: PhaseNumber, n: number) => (id === "deaths" ? n.toFixed(1) : count(Math.round(n)));
