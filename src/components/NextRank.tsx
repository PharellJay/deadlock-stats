import { useMemo } from "react";
import type { Rank } from "../lib/api";
import { formatNumber } from "../lib/format";
import { MIN_SCORED, NUMBERS, rankGaps } from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";
import { Empty, ErrorNote, Panel, Skeleton } from "./ui";

const SHOWN = 5;

/** The numbers that separate a player most from a rank, the biggest gap first. */
export function NextRank({
  state,
  size,
  tier,
  onTier,
  ranks,
}: {
  state: ReadingsState;
  size: number;
  tier: number | null;
  onTier: (tier: number) => void;
  ranks: Rank[] | undefined;
}) {
  const { gaps, reached, total } = useMemo(() => rankGaps(state.readings.slice(0, size)), [state.readings, size]);
  const name = ranks?.find((r) => r.tier === tier)?.name ?? "this rank";
  return (
    <Panel
      title="Next rank"
      aside={
        <select className="select tiny" aria-label="Rank to reach" value={tier ?? ""} onChange={(e) => onTier(Number(e.target.value))}>
          {tier == null && <option value="">Pick a rank</option>}
          {(ranks ?? [])
            .filter((r) => r.tier > 0)
            .map((r) => (
              <option key={r.tier} value={r.tier}>
                {r.name}
              </option>
            ))}
        </select>
      }
      flush
    >
      {tier == null ? (
        <Empty>Pick a rank to compare with.</Empty>
      ) : state.error ? (
        <ErrorNote error={state.error} prefix="The comparison could not be loaded. " />
      ) : state.pending ? (
        <Skeleton rows={6} height={28} />
      ) : total === 0 ? (
        <Empty>Needs {MIN_SCORED} finished 6v6 matches.</Empty>
      ) : (
        <table className="table-tight">
          <thead>
            <tr>
              <th title={`Compared with ${name} players on the same heroes`}>
                {reached} of {total} reached
              </th>
              <th className="n">You</th>
              <th className="n">{name}</th>
            </tr>
          </thead>
          <tbody>
            {gaps.slice(0, SHOWN).map((g) => {
              const { label, kind } = NUMBERS[g.id];
              return (
                <tr key={g.id}>
                  <td>{label}</td>
                  <td className="n strong">{formatNumber(kind, g.value)}</td>
                  <td className="n muted">{formatNumber(kind, g.usual)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
