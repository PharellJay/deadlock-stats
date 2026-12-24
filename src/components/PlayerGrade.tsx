import { useMemo } from "react";
import { MIN_SCORED, overallGrade } from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";

/** A grade from S+ to D. Its + or − hangs beside the letter, so letters line up in a column. */
export function GradeText({ grade, title }: { grade: string; title?: string }) {
  const sign = grade.slice(1).replace("-", "\u2212");
  return (
    <span className={`grade tier-${grade[0]}`} title={title}>
      {grade[0]}
      {sign && <span className="grade-sign">{sign}</span>}
    </span>
  );
}

/** One grade against players of the own rank, and the way to the strengths behind it. */
export function PlayerGrade({ state, rankName, onDetails }: { state: ReadingsState; rankName: string; onDetails: () => void }) {
  const overall = useMemo(() => overallGrade(state.readings), [state.readings]);
  // Without an answer or enough matches there is no grade; the Performance page says why.
  if (state.error || (!state.pending && !overall)) return null;
  const title = overall
    ? `Better than ${overall.score} of 100 players in ${rankName}, last ${overall.matches} matches`
    : `Needs ${MIN_SCORED} matches`;
  return (
    <button className="player-grade" type="button" disabled={!overall} title={title} aria-label={overall ? `Grade ${overall.grade}. ${title}` : "Grade loading"} onClick={onDetails}>
      {overall ? <GradeText grade={overall.grade} /> : <span className="grade">\u2026</span>}
      <span className="small muted">vs {rankName}</span>
    </button>
  );
}
