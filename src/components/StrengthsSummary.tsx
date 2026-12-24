import { useMemo } from "react";
import { atAGlance, type MatchReadings } from "../lib/strengths";
import { ScoreLine } from "./ScoreLine";
import { Panel } from "./ui";

/** The answer to "what am I good at, what do I work on": two strengths and two weaknesses. */
export function StrengthsSummary({
  readings,
  rankName,
  onDeaths,
}: {
  /** The last matches against the own rank. */
  readings: MatchReadings[];
  rankName: string;
  /** Opens the deaths page on the lane. */
  onDeaths: () => void;
}) {
  const { good, weak } = useMemo(() => atAGlance(readings), [readings]);
  return (
    <Panel title={`Last ${readings.length} matches`} aside={<span title={`70 means: better than 70 of 100 players in ${rankName}`}>vs {rankName}</span>}>
      <div className="two-sides">
        <section>
          <h3 className="good">Good at</h3>
          {good.length ? good.map((n) => <ScoreLine key={n.id} {...n} />) : <p className="small muted flat">Nothing stands out yet.</p>}
        </section>
        <section>
          <h3 className="bad">Work on</h3>
          {weak.length ? (
            weak.map((n) => (
              <ScoreLine key={n.id} {...n}>
                {n.id === "laneDeaths" && (
                  <button className="btn tiny" type="button" onClick={onDeaths}>
                    Show on map
                  </button>
                )}
              </ScoreLine>
            ))
          ) : (
            <p className="small muted flat">No clear weakness.</p>
          )}
        </section>
      </div>
    </Panel>
  );
}
