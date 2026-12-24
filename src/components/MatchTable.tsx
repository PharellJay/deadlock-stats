import type { Hero } from "../lib/api";
import { duration, timeAgo } from "../lib/format";
import type { MatchModeKind } from "../lib/profileStats";
import type { MatchGrade } from "../lib/strengths";
import { GradeText } from "./PlayerGrade";
import { HeroIcon } from "./ui";

/** One line of the match list, from the API history or from the local log. */
export type MatchRow = {
  matchId: number;
  heroId: number | null;
  startTime: number;
  durationS: number | null;
  won: boolean | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  netWorth: number | null;
  mode: MatchModeKind | null;
  /** `pending` is only in the local log so far; `fresh` came from the match itself, before the history had it. */
  source: "history" | "fresh" | "pending";
  /** Local matches only: how often Deadlock Stats has reported it, and when it ended. */
  reports?: number;
  endedAt?: number;
};

/** After a day without data a match is no longer being processed: Valve rarely hands it out later. */
const DAY_S = 24 * 60 * 60;

function pendingTitle(m: MatchRow): string {
  const tries = m.reports ?? 0;
  return tries ? `Not on deadlock-api.com yet · reported ${tries} ${tries === 1 ? "time" : "times"}` : "Not on deadlock-api.com yet";
}

/** A player's matches, newest first; a click opens one. */
export function MatchTable({
  rows,
  heroById,
  oneHero = false,
  grades: all,
  rankName,
  onOpen,
}: {
  rows: MatchRow[];
  heroById: Map<number, Hero>;
  /** All rows are on the hero named above the table: only the picture, not the name again. */
  oneHero?: boolean;
  /** By match id, against the rank `rankName`; the column is left out where no listed match has one. */
  grades?: Map<number, MatchGrade>;
  rankName: string;
  onOpen: (matchId: number) => void;
}) {
  const grades = all && rows.some((m) => all.has(m.matchId)) ? all : undefined;
  return (
    <table className="table-tight match-table">
      <thead>
        <tr>
          <th className="outcome" aria-label="Result" />
          <th>Hero</th>
          {grades && (
            <th className="grade-cell" title={`All six strengths in this match, against ${rankName}`}>
              Grade
            </th>
          )}
          <th className="n">K/D/A</th>
          <th className="n souls">Souls</th>
          <th className="n length">Length</th>
          <th className="n">When</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => {
          const h = m.heroId != null ? heroById.get(m.heroId) : undefined;
          const pending = m.source === "pending";
          const outcome = m.won == null ? "open" : m.won ? "win" : "loss";
          const resultName = m.won == null ? "No result" : m.won ? "Win" : "Loss";
          const result = <span className="outcome-bar" role="img" aria-label={resultName} />;
          const grade = grades?.get(m.matchId);
          /** What opens the match from the keyboard: the hero in its row. */
          const opener = (content: React.ReactNode) =>
            pending ? (
              <span className="inline">{content}</span>
            ) : (
              <button type="button" className="link inline strong" data-match={m.matchId}>
                {content}
              </button>
            );
          return (
            <tr
              key={m.matchId}
              className={pending ? undefined : "clickable"}
              onClick={() => !pending && onOpen(m.matchId)}
              title={pending ? pendingTitle(m) : "Show details"}
            >
              <td className={`outcome ${outcome}`} title={resultName}>{result}</td>
              <td>
                {opener(
                  <>
                    <HeroIcon hero={h} />
                    {!oneHero && (h?.name ?? "Unknown hero")}
                  </>,
                )}
              </td>
              {grades && (
                <td className="grade-cell">
                  {grade ? (
                    <GradeText grade={grade.grade} title={`Better than ${grade.score} of 100 matches in ${rankName}`} />
                  ) : (
                    <span className="muted">–</span>
                  )}
                </td>
              )}
              <td className="n">
                {m.kills != null ? (
                  `${m.kills}/${m.deaths}/${m.assists}`
                ) : (
                  <span className="muted">{Date.now() / 1000 - (m.endedAt ?? m.startTime) > DAY_S ? "No data" : "Processing"}</span>
                )}
              </td>
              <td className="n souls">{m.netWorth != null ? `${(m.netWorth / 1000).toFixed(1)}k` : "–"}</td>
              <td className="n length">{m.durationS ? duration(m.durationS) : "–"}</td>
              <td className="n muted">{timeAgo(m.startTime)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
