import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiGet, playerRankSchema, type GameState, type LiveRoster, type LiveSouls } from "../lib/api";
import { useCurrentHero, useRanks } from "../lib/assets";
import { isMatchPhase, useLiveBoard, usePlayerRanks, useTauriEvent } from "../lib/live";
import { levelOf, shortSouls, signedSouls, soulsAt, teamSouls } from "../lib/souls";
import { liveGrade, MIN_GRADE_S } from "../lib/strengths";
import { useHeroCurve, useSoulsCurve } from "../lib/strengthsData";
import { GradeText } from "./PlayerGrade";
import { RankBadge } from "./ui";

/** Modes with other souls than a 6v6 match against players. */
const OTHER_SOULS = ["StreetBrawl", "BotMatch", "Sandbox", "Tutorial", "HeroLabs", "PrivateLobby"];

/**
 * The grade so far on this hero, the own souls right now and how far they lie from the average of the
 * own rank at this minute. Without a rank the average rank of the match counts. Shows nothing until the mod reports souls.
 */
export function LiveSoulsView({ game, live }: { game: GameState | null; live: LiveRoster | null }) {
  const matchId = isMatchPhase(game) && !OTHER_SOULS.includes(game.matchMode) ? game.matchId : null;
  const [read, setRead] = useState<{ matchId: number; now: LiveSouls } | null>(null);
  useTauriEvent<LiveSouls>("live-souls", (now) => matchId != null && setRead({ matchId, now }));
  const now = read && read.matchId === matchId ? read.now : null;

  const ownId = game?.localAccountId ?? null;
  const own = useQuery({
    queryKey: ["rank", ownId],
    enabled: now != null && ownId != null,
    queryFn: () => apiGet(`/v1/players/${ownId}/rank`, playerRankSchema),
  });
  const ownKnown = ownId == null || !own.isPending;
  const players = usePlayerRanks((live?.roster?.players ?? []).map((p) => p.accountId));
  const ranks = useRanks();
  const tier = levelOf([own.data?.badge]) ?? levelOf((players.data ?? []).map((r) => r.badge));
  const { data: curve } = useSoulsCurve(tier, now != null && ownKnown);
  const board = useLiveBoard();
  const hero = useCurrentHero(game);
  const heroCurve = useHeroCurve(hero?.id ?? null, tier, now != null && now.clockS >= MIN_GRADE_S - 60 && ownKnown);
  if (!now) return null;

  const usual = soulsAt(curve, now.clockS);
  const diff = usual == null ? null : now.souls - usual;
  const grade = board && liveGrade(heroCurve.data ?? [], board.clockS, board.players.find((p) => p.side === "own"));
  const rankName = tier == null ? "all ranks" : (ranks.data?.find((r) => r.tier === tier)?.name ?? "your rank");
  const title =
    usual == null ? `${now.souls} souls` : `${now.souls} souls. Average of ${rankName} at this minute: ${Math.round(usual)}`;
  return (
    <span className="live-souls num" title={title}>
      {grade && (
        <GradeText
          grade={grade.grade}
          title={`So far better than ${grade.score} of 100 ${hero?.name ?? ""} players in ${rankName} at this minute: souls, kills, assists, deaths`}
        />
      )}
      <span>{shortSouls(now.souls)}</span>
      {diff != null && (
        <>
          <strong className={diff >= 0 ? "good" : "bad"}>{signedSouls(diff)}</strong>
          <span className="live-souls-rank">
            vs {tier == null ? "avg" : <RankBadge ranks={ranks.data} badge={tier * 10} size={18} />}
          </span>
        </>
      )}
    </span>
  );
}

/** Both teams' souls against each other, the own team on the left. */
export function TeamSouls({ ownTeam }: { ownTeam: number }) {
  const souls = teamSouls(useLiveBoard());
  if (!souls) return null;
  const lead = souls.own - souls.enemy;
  const share = (100 * souls.own) / (souls.own + souls.enemy);
  return (
    <div className={`team-souls num own-t${ownTeam}`} role="img" aria-label={`Souls: your team ${souls.own}, enemy team ${souls.enemy}`} title="Souls of both teams">
      <span>{shortSouls(souls.own)}</span>
      <strong className={lead >= 0 ? "good" : "bad"}>{signedSouls(lead)}</strong>
      <span>{shortSouls(souls.enemy)}</span>
      <span className="team-souls-bar">
        <span style={{ width: `${share}%` }} />
      </span>
    </div>
  );
}
