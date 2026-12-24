import type { Hero } from "../lib/api";
import { duration, timeAgo } from "../lib/format";
import type { MatchModeKind } from "../lib/profileStats";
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

/** A player's matches, newest first; a click opens one. Without `heroById` they are all on one hero, named above the table. */
export function MatchTable({ rows, heroById, onOpen }: { rows: MatchRow[]; heroById?: Map<number, Hero>; onOpen: (matchId: number) => void }) {
  return (
    <table className="table-tight match-table">
      <thead>
        <tr>
          {heroById && <th>Hero</th>}
          <th>Result</th>
          <th className="n">K/D/A</th>
          <th className="n">Souls</th>
          <th className="n">Length</th>
          <th className="n">When</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => {
          const h = m.heroId != null ? heroById?.get(m.heroId) : undefined;
          const pending = m.source === "pending";
          const result = (
            <span className={`result ${m.won == null ? "open" : m.won ? "win" : "loss"}`}>
              {m.won == null ? (Date.now() / 1000 - (m.endedAt ?? m.startTime) > DAY_S ? "No data" : "Processing") : m.won ? "Win" : "Loss"}
            </span>
          );
          /** What opens the match from the keyboard: the first cell of the row. */
          const first = (content: React.ReactNode) =>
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
              {heroById && (
                <td>
                  {first(
                    <>
                      <HeroIcon hero={h} />
                      {h?.name ?? "Unknown hero"}
                    </>,
                  )}
                </td>
              )}
              <td>{heroById ? result : first(result)}</td>
              <td className="n">{m.kills != null ? `${m.kills}/${m.deaths}/${m.assists}` : "–"}</td>
              <td className="n">{m.netWorth != null ? `${(m.netWorth / 1000).toFixed(1)}k` : "–"}</td>
              <td className="n">{m.durationS ? duration(m.durationS) : "–"}</td>
              <td className="n muted">{timeAgo(m.startTime)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
