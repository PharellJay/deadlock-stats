import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { z } from "zod";
import { apiGet, rankedSeasonSchema, type Rank } from "../lib/api";
import { badgeParts, rankLabel } from "../lib/assets";
import { count, timeAgo } from "../lib/format";
import {
  ETERNUS_TIER,
  MIN_SLOT_MATCHES,
  SESSION_SLOTS,
  type CurrentSession,
  type RankProgress,
  type SessionSlot,
} from "../lib/profileStats";
import { WinRate } from "./ui";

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

/** "640 / 1,000 · 2 wins" below a bar; the tooltip has the next rank, placement and demotion protection. */
export function RankPoints({ progress, badge, ranks }: { progress: RankProgress; badge: number; ranks: Rank[] | undefined }) {
  const { into, size, winsToNext, calibrationLeft, protectionLeft } = progress;
  const next = rankLabel(ranks, nextBadge(badge));
  const title = [
    `${count(into)} of ${count(size)} points to ${next}`,
    winsToNext != null && `About ${winsToNext} ${winsToNext === 1 ? "win" : "wins"} to go`,
    calibrationLeft > 0 && `${calibrationLeft} placement ${calibrationLeft === 1 ? "match" : "matches"} left`,
    protectionLeft > 0 && `Protected for ${protectionLeft} ${protectionLeft === 1 ? "loss" : "losses"}`,
  ].filter(Boolean);
  return (
    <div className="rank-points" title={title.join("\n")}>
      <div className="rank-points-bar" role="img" aria-label={title[0] || undefined}>
        <span style={{ width: `${Math.max(2, (into / size) * 100)}%` }} />
      </div>
      <span className="small muted num">
        {count(into)} / {count(size)}
        {winsToNext != null && ` · ${winsToNext} ${winsToNext === 1 ? "win" : "wins"}`}
      </span>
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

/** A warning in one line, its number first. */
export function ShortNote({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <p className="insight">
      <span className="insight-mark bad">{mark}</span>
      <span>{children}</span>
    </p>
  );
}
