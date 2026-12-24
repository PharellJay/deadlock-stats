import { useMemo } from "react";
import { atAGlance, strengths, type MatchReadings } from "../lib/strengths";
import { ScoreLine } from "./ScoreLine";
import { Radar } from "./StrengthsPanel";
import { Panel } from "./ui";

/** The answer to "what am I good at, what do I work on": the six scores, two strengths and two weaknesses. */
export function StrengthsSummary({
  readings,
  rankName,
}: {
  /** The last matches against the own rank. */
  readings: MatchReadings[];
  rankName: string;
}) {
  const { good, weak } = useMemo(() => atAGlance(readings), [readings]);
  const scores = useMemo(() => strengths(readings), [readings]);
  return (
    <Panel title={`Last ${readings.length} matches`} aside={<span title={`70 means: better than 70 of 100 players in ${rankName}`}>vs {rankName}</span>}>
      <div className="summary-top">
        <div className="strengths-small">
          <Radar now={scores} before={null} />
        </div>
        <div className="two-sides">
          <section>
            <h3 className="good">Good at</h3>
            {good.length ? good.map((n) => <ScoreLine key={n.id} {...n} />) : <p className="small muted flat">Nothing stands out yet.</p>}
          </section>
          <section>
            <h3 className="bad">Work on</h3>
            {weak.length ? weak.map((n) => <ScoreLine key={n.id} {...n} />) : <p className="small muted flat">No clear weakness.</p>}
          </section>
        </div>
      </div>
    </Panel>
  );
}
