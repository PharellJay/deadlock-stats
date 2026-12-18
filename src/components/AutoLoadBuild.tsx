import { useEffect, useRef, useState } from "react";
import { call, type GameState } from "../lib/api";
import { useCurrentHero } from "../lib/assets";
import { defaultFilters } from "../lib/filters";
import { useMatchTeams } from "../lib/enemies";
import { isMatchPhase } from "../lib/live";
import { useGameBuildCode } from "./RecommendedBuild";

/** How long to wait for the enemy team before the build goes out without counters. */
const TEAM_WAIT_MS = 90_000;

/**
 * Hands the live build to the build loader mod: in a match the Rust side keeps it once the
 * enemy team is known (the mod reads it from the game's top bar at match start; without it the
 * live broadcast names it later, or the build goes out without counters after TEAM_WAIT_MS), and puts it on the clipboard for a moment when the mod asks for it
 * (see `autoload.rs`). Renders nothing.
 */
export function AutoLoadBuild({ game }: { game: GameState | null }) {
  const teams = useMatchTeams(game);
  const hero = useCurrentHero(game);
  if (!isMatchPhase(game) || !hero) return null;
  return <MatchBuild key={game.matchId} heroId={hero.id} enemyIds={teams.enemies} teamComplete={teams.complete} />;
}

function MatchBuild({ heroId, enemyIds, teamComplete }: { heroId: number; enemyIds: number[]; teamComplete: boolean }) {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), TEAM_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!teamComplete && !waited) return null;
  // A new team (the roster filled in) means a new build; the older one is replaced.
  return <Offer key={enemyIds.join(",")} heroId={heroId} enemyIds={enemyIds} />;
}

function Offer({ heroId, enemyIds }: { heroId: number; enemyIds: number[] }) {
  const { code, countersPending } = useGameBuildCode(heroId, enemyIds, defaultFilters);
  const sent = useRef(false);

  useEffect(() => {
    if (!code || countersPending || sent.current) return;
    sent.current = true;
    call("offer_live_build", { text: code, enemies: enemyIds.length }).catch(() => {
      sent.current = false;
    });
  }, [code, countersPending, enemyIds.length]);

  return null;
}
