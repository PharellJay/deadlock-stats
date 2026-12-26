import { formatNumber } from "../lib/format";
import { NUMBERS, verdict, type NumberId } from "../lib/strengths";

/** The class that colours a score by its word. */
export const scoreTone = (score: number) => `is-${verdict(score).toLowerCase()}`;

/** A single match counts in whole kills; only an average needs the tenth. */
export function matchNumber(id: NumberId, value: number, single = true): string {
  const { kind } = NUMBERS[id];
  return formatNumber(kind === "tenth" && single ? "whole" : kind, value);
}

/** One number as a point between weak and strong, with the middle of the rank marked. */
export function ScoreLine({
  id,
  value,
  usual,
  score,
}: {
  id: NumberId;
  value: number;
  usual: number;
  score: number;
}) {
  const { label, kind } = NUMBERS[id];
  return (
    <div className={`score-line ${scoreTone(score)}`}>
      <div className="score-line-head">
        <span className="strong">{label}</span>
        <span className="score num" title={`Better than ${score} of 100 players`}>
          {score}
        </span>
      </div>
      <div className="score-track" aria-hidden="true">
        <span style={{ left: `${score}%` }} />
      </div>
      <div className="score-line-foot small muted num">
        <span>
          {formatNumber(kind, value)}, usual {formatNumber(kind, usual)}
        </span>
      </div>
    </div>
  );
}
