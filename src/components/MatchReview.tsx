import type { Place } from "../lib/matchRanking";
import { matchReview, NUMBERS, type ReviewLine } from "../lib/strengths";
import { GradeText } from "./PlayerGrade";
import { matchNumber } from "./ScoreLine";

/** One player's match: the place, and what went well and badly in up to four numbers. */
export function MatchReview({
  place,
  of,
  against,
  laneDeathAt,
  deathAt,
  onWatch,
}: {
  place: Place;
  /** How many players have a place. */
  of: number;
  /** Whom the numbers are compared with. */
  against: string;
  /** Match second of the first death in the lane and of the first death at all. */
  laneDeathAt: number | null;
  deathAt: number | null;
  /** Opens the map replay at this second. */
  onWatch: (time: number) => void;
}) {
  const { good, bad } = matchReview(place.readings);
  const line = (tone: "good" | "bad") => ({ id, value, usual, percentile }: ReviewLine) => {
    const at = id === "laneDeaths" ? laneDeathAt : id === "deaths" ? deathAt : null;
    const { label } = NUMBERS[id];
    const than = `usual ${matchNumber(id, usual, false)}`;
    return (
      <div key={id} className="review-line" title={`${label}: ${matchNumber(id, value)}, ${than}. Better than ${percentile} of 100 ${against}`}>
        <span className="strong ellipsis">{label}</span>
        <span className="small muted num">
          {matchNumber(id, value)}
          <span className="usual">, {than}</span>
        </span>
        {at != null && (
          <button className="btn tiny" type="button" onClick={() => onWatch(at)}>
            Watch
          </button>
        )}
        <span className={`score num ${tone}`}>{percentile}</span>
      </div>
    );
  };
  return (
    <>
      <div className="review-place" title={`Better than ${place.score} of 100 ${against}`}>
        <strong className="num">{place.place}</strong>
        <span className="small muted">of {of}</span>
        <GradeText grade={place.grade} />
        <span className="small muted">better than {place.score}%</span>
      </div>
      <h3 className="good">Went well</h3>
      {good.length ? good.map(line("good")) : <p className="small muted flat">Nothing stood out.</p>}
      <h3 className="bad">Went badly</h3>
      {bad.length ? bad.map(line("bad")) : <p className="small muted flat">Nothing stood out.</p>}
    </>
  );
}
