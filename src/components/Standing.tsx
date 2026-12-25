import type { Rank } from "../lib/api";
import { rankLabel } from "../lib/assets";
import { count, percent } from "../lib/format";
import { placeText, topText, type RankCount, type Standing } from "../lib/standing";
import { RankBadge } from "./ui";

export function standingTitle(standing: Standing): string {
  const place = standing.exact ? `Place ${count(standing.place)}` : `About place ${count(standing.place)}`;
  return `${place} of ${count(standing.total)} players worldwide with a ranked match this season`;
}

/** In the profile head: the share of players above, and the place itself. */
export function StandingMark({ standing, pending }: { standing: Standing | null; pending: boolean }) {
  if (!standing && !pending) return null;
  return (
    <div className="mark standing-mark" title={standing ? standingTitle(standing) : undefined}>
      <span className="mark-value">{standing ? topText(standing) : "…"}</span>
      <span className="mark-label">{standing ? placeText(standing) : "World"}</span>
    </div>
  );
}

/** Every ranked player as one bar per subrank; the own one in gold. */
export function RankSpread({ counts, own, ranks }: { counts: RankCount[]; own: number | null; ranks: Rank[] | undefined }) {
  const most = Math.max(...counts.map((c) => c.players));
  const total = counts.reduce((sum, c) => sum + c.players, 0);
  const tiers = [...new Set(counts.map((c) => Math.floor(c.badge / 10)))].sort((a, b) => a - b);
  return (
    <div className="rank-spread" role="img" aria-label={`Players per rank${own ? `, you are in ${rankLabel(ranks, own)}` : ""}`}>
      {tiers.map((tier) => {
        const subranks = counts.filter((c) => Math.floor(c.badge / 10) === tier).sort((a, b) => a.badge - b.badge);
        return (
          <div key={tier} className="rank-spread-tier">
            <div className="rank-spread-bars">
              {subranks.map((c) => (
                <span key={c.badge} className={c.badge === own ? "own" : undefined} title={`${rankLabel(ranks, c.badge)} · ${count(c.players)} players · ${percent(c.players / total)}`}>
                  <i style={{ height: `${Math.max(2, (c.players / most) * 100)}%` }} />
                </span>
              ))}
            </div>
            <RankBadge ranks={ranks} badge={tier * 10} size={22} />
          </div>
        );
      })}
    </div>
  );
}
