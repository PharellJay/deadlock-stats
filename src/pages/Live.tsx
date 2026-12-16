import { useMemo } from "react";
import { MatchupStrip } from "../components/BuildPanel";
import { AbilityOrderView, BuildImport, RecommendedBuildView } from "../components/RecommendedBuild";
import { HeroPortrait } from "../components/ui";
import { call, type GamePhase, type GameState } from "../lib/api";
import { heroByCodename, indexById, useHeroes } from "../lib/assets";
import { defaultFilters } from "../lib/filters";
import { isMatchPhase, useLiveRoster } from "../lib/live";
import { RosterStatus, RosterView, rosterTeams } from "./RosterView";

const phaseText: Record<GamePhase, string> = {
  NotRunning: "Game not running",
  MainMenu: "Main menu",
  Hideout: "Hideout",
  PartyHideout: "Hideout with party",
  InQueue: "In queue",
  MatchIntro: "Match loading",
  InMatch: "In match",
  PostMatch: "Post match",
  Spectating: "Spectating",
};

const modeText: Record<string, string> = {
  Unknown: "unknown",
  Unranked: "Standard 6v6",
  Ranked: "Ranked 6v6",
  StreetBrawl: "Street Brawl 4v4",
  BotMatch: "vs bots",
  Sandbox: "Sandbox",
  PrivateLobby: "Private lobby",
  HeroLabs: "Hero Labs",
  Tutorial: "Tutorial",
  Calibration: "Placement",
};

export type BuildPreset = { heroId: number; enemyIds: number[]; allyIds: number[] };

type Props = {
  game: GameState | null;
  onOpenProfile: (accountId: number) => void;
  onOpenBuilds: (preset: BuildPreset) => void;
};

export function LivePage({ game, onOpenProfile, onOpenBuilds }: Props) {
  const heroes = useHeroes();
  const live = useLiveRoster();
  const heroById = useMemo(() => indexById(heroes.data), [heroes.data]);
  const hero = useMemo(() => heroByCodename(heroes.data, game?.heroKey ?? null), [heroes.data, game?.heroKey]);
  const inMatch = isMatchPhase(game);
  const { allies, enemies } = rosterTeams(live, game?.localAccountId ?? null);
  const expected = game?.matchMode === "StreetBrawl" ? 8 : 12;

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Live</h1>
        <button className="btn" type="button" onClick={() => call("open_overlay").catch(() => {})}>
          Open overlay
        </button>
      </div>
      <p className="subtitle">Reads the game's console.log. Deadlock needs the launch option -condebug for that (see Settings).</p>

      <div className="card live-head" style={{ marginBottom: 16 }}>
        {game == null ? (
          <p className="muted">Waiting for the log watcher …</p>
        ) : (
          <>
            <HeroPortrait hero={hero} height={72} />
            <div className="stack" style={{ gap: 2 }}>
              <span className="row" style={{ gap: 8 }}>
                <strong style={{ fontSize: 17 }}>{phaseText[game.phase]}</strong>
                {inMatch && <span className="pill live">live</span>}
              </span>
              <span className="muted">
                {hero?.name ?? (game.heroKey ? game.heroKey : "no hero")} · {modeText[game.matchMode] ?? game.matchMode}
                {game.partySize > 1 ? ` · party of ${game.partySize}` : ""}
              </span>
              <span className="muted small tabular">
                Match {game.matchId ?? "–"} · Account {game.localAccountId ?? "–"}
              </span>
            </div>
          </>
        )}
      </div>

      {hero && (
        <div className="stack" style={{ marginBottom: 16 }}>
          <div className="card">
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
              <div className="row" style={{ gap: 10 }}>
                <h2 style={{ margin: 0 }}>
                  Build for {hero.name}
                  {enemies.length > 0 ? " against this team" : ""}
                </h2>
              </div>
              <button
                className="btn tiny"
                type="button"
                onClick={() => onOpenBuilds({ heroId: hero.id, enemyIds: enemies, allyIds: allies })}
              >
                Details in Builds
              </button>
            </div>
            {(enemies.length > 0 || allies.length > 0) && (
              <div style={{ marginBottom: 12 }}>
                <MatchupStrip heroId={hero.id} enemyIds={enemies} allyIds={allies} filters={defaultFilters} heroById={heroById} size={26} />
              </div>
            )}
            <RecommendedBuildView heroId={hero.id} enemyIds={enemies} filters={defaultFilters} heroById={heroById} />
          </div>
          <div className="card">
            <h2>Skill order</h2>
            <AbilityOrderView heroId={hero.id} filters={defaultFilters} />
          </div>
          <div className="card">
            <h2>Use it in game</h2>
            <BuildImport heroId={hero.id} enemyIds={enemies} filters={defaultFilters} />
          </div>
        </div>
      )}

      {inMatch ? (
        <div className="stack">
          <RosterStatus live={live} expected={expected} />
          <RosterView game={game} live={live} onOpenProfile={onOpenProfile} />
        </div>
      ) : (
        <div className="card muted">
          As soon as a match starts, both teams show up here with rank, win rate on their hero and games played with you.
          {hero ? " The build above then adapts to the enemy team." : " A build for your hero and the enemy team shows up here too."}
        </div>
      )}
    </>
  );
}
