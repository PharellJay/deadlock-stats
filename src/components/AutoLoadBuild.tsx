import { useEffect, useMemo, useRef, useState } from "react";
import { call, type GameState } from "../lib/api";
import { heroByCodename, indexById, useHeroes } from "../lib/assets";
import { buildCode } from "../lib/buildCode";
import { useAbilityOrder, useImbueTargets, useRecommendedBuild } from "../lib/builds";
import { defaultFilters } from "../lib/filters";
import { useMatchTeams } from "../lib/enemies";
import { isMatchPhase } from "../lib/live";
import { toGameBuild } from "./RecommendedBuild";

/** How long to wait for the enemy team before the build goes out without counters. */
const TEAM_WAIT_MS = 90_000;

/**
 * Hands the live build to the build loader mod: in a match the Rust side keeps it once the
 * enemy team is known (the mod reads it from the game's top bar at match start; without it the
 * live broadcast names it later, or the build goes out without counters after TEAM_WAIT_MS), and puts it on the clipboard for a moment when the mod asks for it
 * (see `autoload.rs`). Renders nothing.
 */
export function AutoLoadBuild({ game }: { game: GameState | null }) {
  const heroes = useHeroes();
  const teams = useMatchTeams(game);
  const hero = useMemo(() => heroByCodename(heroes.data, game?.heroKey ?? null), [heroes.data, game?.heroKey]);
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
  const heroes = useHeroes();
  const heroById = useMemo(() => indexById(heroes.data), [heroes.data]);
  const { build, countersPending } = useRecommendedBuild(heroId, enemyIds, defaultFilters);
  const abilities = useAbilityOrder(heroId, defaultFilters);
  const imbue = useImbueTargets(heroId, defaultFilters);
  const sent = useRef(false);
  const hero = heroById.get(heroId);
  const ready = build != null && hero != null && !countersPending && !abilities.isPending && !imbue.isPending;

  useEffect(() => {
    if (!ready || sent.current || !build || !hero) return;
    sent.current = true;
    const text = buildCode(toGameBuild(build, hero, enemyIds, heroById, abilities.order, imbue.targets));
    call("offer_live_build", { text, enemies: enemyIds.length }).catch(() => {
      sent.current = false;
    });
  }, [ready, build, hero, enemyIds, heroById, abilities.order, imbue.targets]);

  return null;
}
