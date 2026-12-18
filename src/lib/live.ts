import { useQuery } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { z } from "zod";
import {
  apiGet,
  call,
  enemyStatsSchema,
  mateStatsSchema,
  playerHeroStatsSchema,
  query,
  steamProfileSchema,
  type GameState,
  type LiveRoster,
  type ModTeam,
} from "./api";

/** Follows a Rust-side value: initial read via `command`, then every `event`. */
export function useBackendValue<T>(command: string, event: string): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    call<T>(command).then((v) => alive && setValue(v), () => {});
    const unlisten = listen<T>(event, (e) => setValue(e.payload));
    return () => {
      alive = false;
      unlisten.then((stop) => stop());
    };
  }, [command, event]);
  return value;
}

export function useGameState(): GameState | null {
  return useBackendValue<GameState>("get_game_state", "game-state");
}

/** The enemy team from the build loader mod, read in game; empty until the mod reports it. */
export function useModTeam(): ModTeam | null {
  return useBackendValue<ModTeam>("get_mod_team", "mod-team");
}

/** The roster is fetched by the Rust side (with retries) and shared by all windows. */
export function useLiveRoster(): LiveRoster | null {
  return useBackendValue<LiveRoster>("get_live_roster", "live-roster");
}

export function isMatchPhase(game: GameState | null): game is GameState & { matchId: number } {
  return !!game && game.matchId != null && (game.phase === "MatchIntro" || game.phase === "InMatch");
}

/** Players in a full match: 8 in Street Brawl, else 12 (like `GameState::expected_players`). */
export function expectedPlayers(game: GameState | null): number {
  return game?.matchMode === "StreetBrawl" ? 8 : 12;
}

const accountRankSchema = z.object({ account_id: z.number(), badge: z.number().nullish() }).loose();
const TEN_MIN = 10 * 60 * 1000;

/** Ranks and hero stats for everyone in the roster: two batched requests. */
export function useRosterStats(accountIds: number[]) {
  const ids = [...accountIds].sort((a, b) => a - b).join(",");
  const ranks = useQuery({
    queryKey: ["ranks", ids],
    enabled: ids.length > 0,
    queryFn: () => apiGet(`/v1/players/rank${query({ account_ids: ids })}`, z.array(accountRankSchema)),
    staleTime: TEN_MIN,
  });
  const heroStats = useQuery({
    queryKey: ["player-hero-stats", ids],
    enabled: ids.length > 0,
    queryFn: () => apiGet(`/v1/players/hero-stats${query({ account_ids: ids })}`, z.array(playerHeroStatsSchema)),
    staleTime: TEN_MIN,
  });
  // The top-match list has no names; one batched request fills them in.
  const names = useQuery({
    queryKey: ["steam-profile", ids],
    enabled: ids.length > 0,
    queryFn: () => apiGet(`/v1/players/steam${query({ account_ids: ids })}`, z.array(steamProfileSchema)),
    staleTime: TEN_MIN,
  });
  return { ranks, heroStats, names };
}

/** Who the local player has played with and against before. */
export function useHistoryWith(ownAccountId: number | null) {
  const mates = useQuery({
    queryKey: ["mate-stats", ownAccountId],
    enabled: ownAccountId != null,
    queryFn: () => apiGet(`/v1/players/${ownAccountId}/mate-stats`, z.array(mateStatsSchema)),
    staleTime: TEN_MIN,
  });
  const enemies = useQuery({
    queryKey: ["enemy-stats", ownAccountId],
    enabled: ownAccountId != null,
    queryFn: () => apiGet(`/v1/players/${ownAccountId}/enemy-stats`, z.array(enemyStatsSchema)),
    staleTime: TEN_MIN,
  });
  return { mates, enemies };
}

export function useLocalMatches() {
  return useBackendValue<import("./api").LocalMatch[]>("local_matches", "local-matches") ?? [];
}
