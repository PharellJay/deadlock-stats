import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiGet, rankedSeasonSchema, type Hero, type Rank } from "../lib/api";
import { badgeParts, rankLabel } from "../lib/assets";
import { count, timeAgo } from "../lib/format";
import {
  ETERNUS_TIER,
  MIN_SLOT_MATCHES,
  SESSION_SLOTS,
  type CurrentSession,
  type Insight,
  type ModeFilter,
  type ModeId,
  type RankProgress,
  type SessionSlot,
} from "../lib/profileStats";
import { HeroIcon, WinRate } from "./ui";

/** Overall, Ranked, Normal, Street Brawl. */
export function ModeTabs({ modes, value, onChange }: { modes: ModeFilter[]; value: ModeId; onChange: (id: ModeId) => void }) {
  return (
    <div className="tabs" role="tablist" aria-label="Game mode">
      {modes.map((m) => (
        <button key={m.id} type="button" role="tab" className="tab" aria-selected={value === m.id} onClick={() => onChange(m.id)}>
          {m.label}
        </button>
      ))}
    </div>
  );
}

/** Subrank sizes and the points a win gives, from the current normal ranked season. */
export function useRankedSeason() {
  return useQuery({
    queryKey: ["ranked-seasons"],
    queryFn: () => apiGet("/v1/assets/ranked-seasons", z.array(rankedSeasonSchema)),
    staleTime: Infinity,
    select: (seasons) => {
      const season = [...seasons].reverse().find((s) => (s.ranked_type ?? "normal") === "normal");
      return {
        subrankPoints: season?.rank_info?.find((r) => r.sub_rank_xp?.length)?.sub_rank_xp ?? undefined,
        winGrant: season?.base_win_loss_point_grant ?? null,
      };
    },
  });
}

function nextBadge(badge: number): number {
  const parts = badgeParts(badge);
  if (!parts) return badge;
  return parts.subrank >= 6 ? (parts.tier + 1) * 10 + 1 : badge + 1;
}

/** "640 / 1000 to Ascendant 5 · about 2 wins", with a bar; placement and demotion protection below. */
export function RankPoints({ progress, badge, ranks }: { progress: RankProgress; badge: number; ranks: Rank[] | undefined }) {
  const share = progress.into / progress.size;
  return (
    <div className="rank-points">
      <div className="rank-points-bar" role="img" aria-label={`${progress.into} of ${progress.size} points to ${rankLabel(ranks, nextBadge(badge))}`}>
        <span style={{ width: `${Math.max(2, share * 100)}%` }} />
      </div>
      <span className="small muted num">
        {count(progress.into)} / {count(progress.size)} to {rankLabel(ranks, nextBadge(badge))}
        {progress.winsToNext != null && ` · about ${progress.winsToNext} ${progress.winsToNext === 1 ? "win" : "wins"}`}
      </span>
      {(progress.calibrationLeft > 0 || progress.protectionLeft > 0) && (
        <span className="small muted">
          {progress.calibrationLeft > 0 && `${progress.calibrationLeft} placement ${progress.calibrationLeft === 1 ? "match" : "matches"} left`}
          {progress.calibrationLeft > 0 && progress.protectionLeft > 0 && " · "}
          {progress.protectionLeft > 0 && `protected for ${progress.protectionLeft} ${progress.protectionLeft === 1 ? "loss" : "losses"}`}
        </span>
      )}
    </div>
  );
}

export function isEternus(badge: number | null | undefined): boolean {
  return (badgeParts(badge)?.tier ?? 0) >= ETERNUS_TIER;
}

const ORDINAL = ["1st", "2nd", "3rd", "4th", "5th"];

/** Win rate by match number within a play session, and how the current session stands. */
export function SessionPanel({ slots, current }: { slots: SessionSlot[]; current: CurrentSession | null }) {
  const enough = slots.filter((s) => s.matches >= MIN_SLOT_MATCHES);
  return (
    <div className="stack tight">
      {current && (
        <div className="row nowrap" style={{ gap: 8 }}>
          <span className="label">{current.active ? "This session" : "Last session"}</span>
          <span className="small num">
            <span className="good">{current.wins}W</span> <span className="bad">{current.losses}L</span>
          </span>
          <span className="small muted">started {timeAgo(current.startedAt)}</span>
        </div>
      )}
      {enough.length >= 2 ? (
        <div className="session-bars" role="list" aria-label="Win rate by match of the session" title="Win rate by match of a session. A session ends after a break of 90 minutes.">
          {slots.map((s) => {
            const rate = s.matches ? s.wins / s.matches : null;
            const shown = s.matches >= MIN_SLOT_MATCHES && rate != null;
            return (
              <div key={s.slot} className="session-bar" role="listitem" title={`${s.wins} of ${s.matches} won`}>
                <span className="small num">{shown ? <WinRate rate={rate} /> : <span className="muted">–</span>}</span>
                <span className="session-bar-track">
                  <span className={shown ? "" : "thin"} style={{ height: `${shown ? Math.max(4, rate * 100) : 4}%` }} />
                </span>
                <span className="small muted">{s.slot === SESSION_SLOTS ? `${ORDINAL[s.slot - 1]}+` : ORDINAL[s.slot - 1]}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="small muted flat">Not enough matches yet.</p>
      )}
    </div>
  );
}

/** Short notes on streaks, form and heroes. */
export function InsightList({ items, heroById }: { items: Insight[]; heroById: Map<number, Hero> }) {
  if (!items.length) return null;
  return (
    <ul className="insights">
      {items.map((i) => (
        <li key={i.kind} className="insight">
          <InsightText insight={i} heroById={heroById} />
        </li>
      ))}
    </ul>
  );
}

function InsightText({ insight: i, heroById }: { insight: Insight; heroById: Map<number, Hero> }) {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  switch (i.kind) {
    case "streak":
      return (
        <>
          <span className={`insight-mark ${i.won ? "good" : "bad"}`}>{i.n}</span>
          <span>{i.won ? "wins in a row" : "losses in a row. Time for a break?"}</span>
        </>
      );
    case "form":
      return (
        <>
          <span className={`insight-mark ${i.recent > i.overall ? "good" : "bad"}`}>{pct(i.recent)}</span>
          <span>
            won of the last {i.n}, usually {pct(i.overall)}
          </span>
        </>
      );
    case "comfort": {
      const hero = heroById.get(i.heroId);
      return (
        <>
          <HeroIcon hero={hero} size={24} />
          <span>
            Best hero: <strong>{hero?.name ?? "Unknown"}</strong>, {pct(i.rate)} over {count(i.matches)}
          </span>
        </>
      );
    }
    case "trap": {
      const hero = heroById.get(i.heroId);
      return (
        <>
          <HeroIcon hero={hero} size={24} />
          <span>
            Weakest hero: <strong>{hero?.name ?? "Unknown"}</strong>, {pct(i.rate)} over {count(i.matches)}
          </span>
        </>
      );
    }
    case "session":
      return (
        <>
          <span className="insight-mark bad">{pct(i.later)}</span>
          <span>
            won after match {i.after} of a session, {pct(i.before)} before
          </span>
        </>
      );
  }
}
