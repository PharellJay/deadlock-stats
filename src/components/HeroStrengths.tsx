import { useMemo } from "react";
import type { Hero } from "../lib/api";
import { AXES, MIN_SCORED, strengthsByHero, verdict } from "../lib/strengths";
import type { ReadingsState } from "../lib/strengthsData";
import { scoreTone } from "./ScoreLine";
import { Empty, HeroIcon, Panel } from "./ui";

/** The six scores per hero: the same player can be strong in lane on one hero and weak on another. */
export function HeroStrengths({ state, heroById }: { state: ReadingsState; heroById: Map<number, Hero> }) {
  const heroes = useMemo(() => strengthsByHero(state.readings, state.matches.map((m) => m.heroId)), [state.readings, state.matches]);
  return (
    <Panel title={`Last ${state.readings.length} matches`} aside="Better than x of 100 players" flush>
      {heroes.length === 0 ? (
        <Empty>Needs {MIN_SCORED} matches on one hero.</Empty>
      ) : (
        <table className="table-tight hero-strengths">
          <thead>
            <tr>
              <th>Hero</th>
              {AXES.map((a) => (
                <th key={a.id}>{a.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {heroes.map(({ heroId, matches, scores }) => {
              const hero = heroById.get(heroId);
              return (
                <tr key={heroId}>
                  <td>
                    <span className="inline">
                      <HeroIcon hero={hero} />
                      <span>
                        <span className="strong">{hero?.name ?? heroId}</span>
                        <span className="small muted num"> {matches}×</span>
                      </span>
                    </span>
                  </td>
                  {AXES.map((a) => {
                    const score = scores[a.id]?.score;
                    return (
                      <td key={a.id}>
                        {score == null ? (
                          <span className="muted">–</span>
                        ) : (
                          <span className={`score-cell ${scoreTone(score)}`} title={`Better than ${score} of 100 players`}>
                            <span className="score num">{score}</span>
                            {verdict(score)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
