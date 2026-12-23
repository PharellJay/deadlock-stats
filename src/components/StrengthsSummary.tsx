import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { call, type SettingsView } from "../lib/api";
import { errorText, formatNumber } from "../lib/format";
import { settingsViewKey } from "../lib/live";
import { atAGlance, goalMet, GOALS, NUMBERS, numberSummary, type MatchReadings, type NumberId } from "../lib/strengths";
import { matchNumber, ScoreLine } from "./ScoreLine";
import { Panel } from "./ui";

/** How many matches the goal looks back on. */
const GOAL_MATCHES = 10;

/** "At most 1 death by 9:00" where the usual is the same on every hero, else better than the usual. */
export function goalText(id: NumberId, readings: MatchReadings[]): string {
  const { label, lowerIsBetter } = NUMBERS[id];
  const usual = id === "laneDeaths" ? readings.find((r) => r.laneDeaths)?.laneDeaths?.usual : null;
  if (usual != null) {
    const most = Math.floor(usual);
    return most === 0 ? "No death by 9:00" : `At most ${most} ${most === 1 ? "death" : "deaths"} by 9:00`;
  }
  return `${label} ${lowerIsBetter ? "below" : "above"} usual`;
}

/**
 * The answer to "what am I good at, what do I work on": two strengths, one weakness, and on the own
 * profile a goal that is checked after every match.
 */
export function StrengthsSummary({
  readings,
  own,
  goal,
  canPick,
  onDeaths,
}: {
  /** The matches in the chosen stretch, against the chosen rank. */
  readings: MatchReadings[];
  /** Newest first against the own rank, so the goal does not move with the rank picked above. */
  own: MatchReadings[];
  goal: NumberId | null;
  canPick: boolean;
  /** Opens the deaths page on the lane. */
  onDeaths: () => void;
}) {
  const { good, weak } = useMemo(() => atAGlance(readings), [readings]);
  const focusId = (canPick ? goal : null) ?? weak?.id ?? null;
  const focus = focusId && numberSummary(focusId, readings);
  return (
    <Panel title={`Last ${readings.length} matches`} aside="Better than x of 100 players">
      <div className="two-sides">
        <section>
          <h3 className="good">Good at</h3>
          {good.length ? good.map((n) => <ScoreLine key={n.id} {...n} />) : <p className="small muted flat">Nothing stands out yet.</p>}
        </section>
        <section>
          <h3 className="bad">Work on</h3>
          {focusId && focus ? (
            <ScoreLine id={focusId} {...focus}>
              {focusId === "laneDeaths" && (
                <button className="btn tiny" type="button" onClick={onDeaths}>
                  Show on map
                </button>
              )}
            </ScoreLine>
          ) : (
            <p className="small muted flat">No clear weakness.</p>
          )}
          {canPick && <Goal goal={goal} suggested={weak?.id ?? null} own={own} />}
        </section>
      </div>
    </Panel>
  );
}

function Goal({ goal, suggested, own }: { goal: NumberId | null; suggested: NumberId | null; own: MatchReadings[] }) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const id = goal ?? suggested;
  // Oldest first, so the newest match stands at the end.
  const last = id ? own.slice(0, GOAL_MATCHES).flatMap((r) => r[id] ?? []).reverse() : [];
  const met = id ? last.filter((r) => goalMet(id, r)).length : 0;
  const pick = async (next: string) => {
    setError(null);
    try {
      client.setQueryData(settingsViewKey, await call<SettingsView>("set_goal", { goal: next }));
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="goal">
      {id && last.length > 0 && (
        <>
          <div className="goal-head">
            <span className="strong">{id === "laneDeaths" ? goalText(id, own) : NUMBERS[id].lowerIsBetter ? "Below usual" : "Above usual"}</span>
            <span className="num">
              {met} of {last.length}
            </span>
          </div>
          <div className="goal-dots" role="img" aria-label={`Goal met in ${met} of the last ${last.length} matches, newest last`} title="Newest on the right">
            {last.map((r, i) => {
              const ok = goalMet(id, r);
              const shown = r.played ?? r;
              return (
                <span key={i} className={ok ? "met" : undefined} title={`${matchNumber(id, shown.value)}, usual ${formatNumber(NUMBERS[id].kind, shown.usual)}`}>
                  {id === "laneDeaths" ? r.value : ok ? "✓" : ""}
                </span>
              );
            })}
          </div>
        </>
      )}
      <div className="row" style={{ gap: 8 }}>
        {goal == null && suggested && (
          <button className="btn tiny" type="button" onClick={() => void pick(suggested)}>
            Set as goal
          </button>
        )}
        <select className="select tiny" aria-label="Your goal" value={goal ?? ""} onChange={(e) => void pick(e.target.value)}>
          {goal == null && <option value="">Other goal</option>}
          {GOALS.map((g) => (
            <option key={g} value={g}>
              {NUMBERS[g].label}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="small bad" role="alert">{error}</p>}
    </div>
  );
}
