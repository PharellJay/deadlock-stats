import { useMemo } from "react";
import { MIN_SCORED, overallGrade } from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";

/** One grade against players of the own rank, and the way to the strengths behind it. */
export function PlayerGrade({ state, rankName, onDetails }: { state: ReadingsState; rankName: string; onDetails: () => void }) {
  const overall = useMemo(() => overallGrade(state.readings), [state.readings]);
  // Without an answer or enough matches there is no grade; the Strengths page says why.
  if (state.error || (!state.pending && !overall)) return null;
  const title = overall
    ? `Better than ${overall.score} of 100 players in ${rankName}, last ${overall.matches} matches`
    : `Needs ${MIN_SCORED} matches`;
  return (
    <button className="player-grade" type="button" disabled={!overall} title={title} aria-label={overall ? `Grade ${overall.grade}. ${title}` : "Grade loading"} onClick={onDetails}>
      <span className={overall ? `grade tier-${overall.grade[0]}` : "grade"}>{overall ? overall.grade.replace("-", "\u2212") : "\u2026"}</span>
      <span className="small muted">vs {rankName}</span>
    </button>
  );
}
