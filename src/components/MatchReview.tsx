import { goalMet, matchReview, type MatchReadings, type NumberId, type ReviewLine } from "../lib/strengths";
import { matchNumber, ScoreLine } from "./ScoreLine";
import { goalText } from "./StrengthsSummary";

/** One match in four numbers: what went well, what went badly, and whether the goal was met. */
export function MatchReview({
  readings,
  goal,
  laneDeathAt,
  deathAt,
  onWatch,
}: {
  readings: MatchReadings;
  goal: NumberId | null;
  /** Match second of the first death in the lane and of the first death at all. */
  laneDeathAt: number | null;
  deathAt: number | null;
  /** Opens the map replay at this second. */
  onWatch: (time: number) => void;
}) {
  const { good, bad } = matchReview(readings);
  const reading = goal && readings[goal];
  const line = ({ id, value, usual, percentile }: ReviewLine) => {
    const at = id === "laneDeaths" ? laneDeathAt : id === "deaths" ? deathAt : null;
    return (
      <ScoreLine key={id} id={id} value={value} usual={usual} score={percentile} single>
        {at != null && (
          <button className="btn tiny" type="button" onClick={() => onWatch(at)}>
            Watch
          </button>
        )}
      </ScoreLine>
    );
  };
  return (
    <>
      <div className="two-sides">
        <section>
          <h3 className="good">Went well</h3>
          {good.length ? good.map(line) : <p className="small muted flat">Nothing stood out.</p>}
        </section>
        <section>
          <h3 className="bad">Went badly</h3>
          {bad.length ? bad.map(line) : <p className="small muted flat">Nothing stood out.</p>}
        </section>
      </div>
      {goal && reading && (
        <p className="review-goal">
          <span className={`tag ${goalMet(goal, reading) ? "ok" : "missing"}`}>{goalMet(goal, reading) ? "Goal met" : "Goal missed"}</span>
          {goalText(goal, [readings])}
          <span className="muted num">{matchNumber(goal, (reading.played ?? reading).value)}</span>
        </p>
      )}
    </>
  );
}
