import { useMemo } from "react";
import { formatNumber } from "../lib/format";
import { gapShare, NUMBERS, rankGaps } from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";
import { SUMMARY_MATCHES } from "./StrengthsPanel";
import { ErrorNote, Panel, Skeleton } from "./ui";

const SHOWN = 6;

/** What separates a player from the next rank: a bar per number, filled up to where they are, red for the rest. */
export function RankGaps({ state, title, rankName, who }: { state: ReadingsState; title: string; rankName: string; who: string }) {
  const { gaps, reached, total } = useMemo(() => rankGaps(state.readings.slice(0, SUMMARY_MATCHES)), [state.readings]);
  if (state.error) return <ErrorNote error={state.error} prefix="The next rank could not be loaded. " />;
  if (!state.pending && total === 0) return null;
  return (
    <Panel
      title={title}
      aside={
        !state.pending && (
          <span className="gap-legend">
            <span>
              <i className="you" /> {who}
            </span>
            <span>
              <i className="missing" /> Gap to {rankName}
            </span>
            <span className="strong num" title={`Numbers at or above the usual in ${rankName}`}>
              {reached} of {total} reached
            </span>
          </span>
        )
      }
    >
      {state.pending ? (
        <Skeleton rows={3} height={28} />
      ) : gaps.length === 0 ? (
        <p className="small muted flat">Every number is there.</p>
      ) : (
        <div className="gap-bars">
          {gaps.slice(0, SHOWN).map(({ id, value, usual }) => {
            const { label, kind } = NUMBERS[id];
            return (
              <div key={id}>
                <div className="gap-bar-head">
                  <span className="strong">{label}</span>
                  <span className="num" title={`${who} / usual in ${rankName}`}>
                    <strong>{formatNumber(kind, value)}</strong> <span className="muted">/ {formatNumber(kind, usual)}</span>
                  </span>
                </div>
                <div className="gap-bar" aria-hidden="true">
                  <span className="you" style={{ width: `${gapShare(value, usual) * 100}%` }} />
                  <span className="missing" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
