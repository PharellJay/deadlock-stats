import { useMemo } from "react";
import type { GameState } from "./api";
import { heroByName, useHeroes } from "./assets";
import { useLiveRoster, useModTeam } from "./live";
import { rosterTeams } from "../pages/RosterView";

export type MatchTeams = {
  enemies: number[];
  allies: number[];
  /** All enemies are known. */
  complete: boolean;
  /** "game": read in game by the build loader mod, at match start. "broadcast": the live roster. */
  source: "game" | "broadcast";
};

/**
 * The enemy heroes of the current match. The build loader mod reads them from the game's top
 * bar at match start; without the mod they come from the live broadcast, which starts later.
 */
export function useMatchTeams(game: GameState | null): MatchTeams {
  const live = useLiveRoster();
  const mod = useModTeam();
  const heroes = useHeroes();
  return useMemo(() => {
    const roster = rosterTeams(live, game?.localAccountId ?? null);
    const fromGame = (mod?.enemies ?? [])
      .map((name) => heroByName(heroes.data, name)?.id)
      .filter((id): id is number => id != null)
      .sort((a, b) => a - b);
    if (fromGame.length > 0 && mod) {
      return { enemies: fromGame, allies: roster.allies, complete: fromGame.length >= mod.total, source: "game" };
    }
    return { enemies: roster.enemies, allies: roster.allies, complete: !!live?.roster?.complete, source: "broadcast" };
  }, [live, mod, heroes.data, game?.localAccountId]);
}
