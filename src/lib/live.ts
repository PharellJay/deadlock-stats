import { useQuery } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { z } from "zod";
import {
  apiGet,
  call,
  type SettingsView,
  enemyStatsSchema,
  matchHistorySchema,
  mateStatsSchema,
  playerHeroStatsSchema,
  query,
  steamProfileSchema,
  type GameState,
  type LiveRoster,
  type ModTeam,
} from "./api";

/** Calls `handle` with the payload of every `event` the Rust side sends, for as long as the component lives. */
export function useTauriEvent<T>(event: string, handle: (payload: T) => void) {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => {
    const stop = listen<T>(event, (e) => latest.current(e.payload));
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, [event]);
}

type BackendStore = { value: unknown; fromEvent: boolean; listeners: Set<() => void> };
const backendStores = new Map<string, BackendStore>();

/**
 * One store per Rust-side value and window: the first reader asks `command` once and listens to
 * `event` for as long as the window lives; every later reader shares that listener and value.
 */
function backendStore(command: string, event: string): BackendStore {
  let store = backendStores.get(event);
  if (!store) {
    const s: BackendStore = { value: null, fromEvent: false, listeners: new Set() };
    const set = (value: unknown) => {
      s.value = value;
      for (const notify of s.listeners) notify();
    };
    // An event that arrives first is newer than the answer to the initial read.
    call(command).then((v) => !s.fromEvent && set(v), () => {});
    void listen(event, (e) => {
      s.fromEvent = true;
      set(e.payload);
    });
    backendStores.set(event, s);
    store = s;
  }
  return store;
}

/** Follows a Rust-side value: initial read via `command`, then every `event`. */
export function useBackendValue<T>(command: string, event: string): T | null {
  const store = backendStore(command, event);
  const subscribe = useCallback(
    (notify: () => void) => {
      store.listeners.add(notify);
      return () => store.listeners.delete(notify);
    },
    [store],
  );
  return useSyncExternalStore(subscribe, () => store.value as T | null);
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

/** A player's stored matches; the Live and Profile pages share this cache entry. */
export function useMatchHistory(accountId: number | null) {
  return useQuery({
    queryKey: ["match-history", accountId],
    enabled: accountId != null,
    queryFn: () => apiGet(`/v1/players/${accountId}/match-history`, z.array(matchHistorySchema)),
  });
}

/** The hero of the player's newest stored match. */
export function useLastHero(accountId: number | null): number | null {
  const history = useMatchHistory(accountId);
  return useMemo(() => {
    let newest: { start_time: number; hero_id: number } | null = null;
    for (const m of history.data ?? []) if (!newest || m.start_time > newest.start_time) newest = m;
    return newest?.hero_id ?? null;
  }, [history.data]);
}

export const settingsViewKey = ["settings-view"];

/**
 * Deadlock Stats' own settings and what it found on disk (console.log, build loader). One cache entry per
 * window: Settings and the setup write each new view into it, so every page sees a change at once.
 */
export function useSettingsQuery() {
  return useQuery({ queryKey: settingsViewKey, queryFn: () => call<SettingsView>("get_settings"), staleTime: 10_000 });
}

/** The build loader is in the game folder, current or not. */
export function modPresent(view: SettingsView | null): boolean {
  return view?.buildMod.state === "installed" || view?.buildMod.state === "outdated";
}

export function useSettingsView(): SettingsView | null {
  return useSettingsQuery().data ?? null;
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

/** Account ids as one cache key part: sorted as numbers, so every caller with the same players shares the entry. */
const idList = (ids: number[]) => [...new Set(ids)].sort((a, b) => a - b).join(",");
export const steamProfilesKey = (ids: number[]) => ["steam-profile", idList(ids)];
/** A game and match mode filter for the player stats endpoints; none means the API's default. */
export type StatsModeParams = { game_mode?: string; match_mode?: string };
export const playerHeroStatsKey = (ids: number[], mode?: StatsModeParams) =>
  mode ? ["player-hero-stats", idList(ids), mode.game_mode ?? "", mode.match_mode ?? ""] : ["player-hero-stats", idList(ids)];
export const mateStatsKey = (id: number | null, mode?: StatsModeParams) =>
  mode ? ["mate-stats", id, mode.game_mode ?? "", mode.match_mode ?? ""] : ["mate-stats", id];

/** Steam names and avatars, one batched request. */
export function useSteamProfiles(accountIds: number[]) {
  const ids = idList(accountIds);
  return useQuery({
    queryKey: steamProfilesKey(accountIds),
    enabled: ids.length > 0,
    queryFn: () => apiGet(`/v1/players/steam${query({ account_ids: ids })}`, z.array(steamProfileSchema)),
    staleTime: TEN_MIN,
  });
}

/** Every hero each player has played, one batched request. */
export function usePlayerHeroStats(accountIds: number[], mode?: StatsModeParams) {
  const ids = idList(accountIds);
  return useQuery({
    queryKey: playerHeroStatsKey(accountIds, mode),
    enabled: ids.length > 0,
    queryFn: () => apiGet(`/v1/players/hero-stats${query({ account_ids: ids, ...mode })}`, z.array(playerHeroStatsSchema)),
    staleTime: TEN_MIN,
  });
}

/** Who a player has played with, and how it went. */
export function useMateStats(accountId: number | null, mode?: StatsModeParams) {
  return useQuery({
    queryKey: mateStatsKey(accountId, mode),
    enabled: accountId != null,
    queryFn: () => apiGet(`/v1/players/${accountId}/mate-stats${query({ ...mode })}`, z.array(mateStatsSchema)),
    staleTime: TEN_MIN,
  });
}

/** Ranks and hero stats for everyone in the roster: batched requests. */
export function useRosterStats(accountIds: number[]) {
  const ids = idList(accountIds);
  const ranks = useQuery({
    queryKey: ["ranks", ids],
    enabled: ids.length > 0,
    queryFn: () => apiGet(`/v1/players/rank${query({ account_ids: ids })}`, z.array(accountRankSchema)),
    staleTime: TEN_MIN,
  });
  const heroStats = usePlayerHeroStats(accountIds);
  // The top-match list has no names; one batched request fills them in.
  const names = useSteamProfiles(accountIds);
  return { ranks, heroStats, names };
}

/** Who the local player has played with and against before. */
export function useHistoryWith(ownAccountId: number | null) {
  const mates = useMateStats(ownAccountId);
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
