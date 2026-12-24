import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiGet, playerRankSchema, type GameState, type LiveRoster, type LiveSouls } from "../lib/api";
import { useRanks } from "../lib/assets";
import { isMatchPhase, usePlayerRanks, useTauriEvent } from "../lib/live";
import { levelOf, shortSouls, signedSouls, soulsAt } from "../lib/souls";
import { useSoulsCurve } from "../lib/strengthsData";
import { RankBadge } from "./ui";

/** Modes with other souls than a 6v6 match against players. */
const OTHER_SOULS = ["StreetBrawl", "BotMatch", "Sandbox", "Tutorial", "HeroLabs", "PrivateLobby"];

/**
 * The own souls right now and how far they lie from the average of the own rank at this minute.
 * Without a rank the average rank of the match counts. Shows nothing until the mod reports souls.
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
  const players = usePlayerRanks((live?.roster?.players ?? []).map((p) => p.accountId));
  const ranks = useRanks();
  const tier = levelOf([own.data?.badge]) ?? levelOf((players.data ?? []).map((r) => r.badge));
  const { data: curve } = useSoulsCurve(tier, now != null && !own.isPending);
  if (!now) return null;

  const usual = soulsAt(curve, now.clockS);
  const diff = usual == null ? null : now.souls - usual;
  const rankName = tier == null ? "all ranks" : (ranks.data?.find((r) => r.tier === tier)?.name ?? "your rank");
  const title =
    usual == null ? `${now.souls} souls` : `${now.souls} souls. Average of ${rankName} at this minute: ${Math.round(usual)}`;
  return (
    <span className="live-souls num" title={title}>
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
