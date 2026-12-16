import { useMemo } from "react";
import { MatchupStrip } from "../components/BuildPanel";
import { AbilityOrderView, BuildImport, ClosestBuilds, CopyBuildButton, RecommendedBuildView } from "../components/RecommendedBuild";
import { HeroPortrait, Icon, Note, PageHeader, Panel, Skeleton } from "../components/ui";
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

  const overlayButton = (
    <button className="btn" type="button" onClick={() => call("open_overlay").catch(() => {})}>
      <Icon name="overlay" size={16} />
      Open overlay
    </button>
  );

  return (
    <>
      {game == null ? (
        <div className="card live-hero">
          <Skeleton rows={2} height={22} />
        </div>
      ) : hero ? (
        <div className="card live-hero">
          <HeroPortrait hero={hero} height={84} />
          <div className="live-hero-text">
            <div className="chips">
              <span className={`badge${inMatch ? " live" : ""}`}>{phaseText[game.phase]}</span>
              {game.matchMode !== "Unknown" && <span className="badge">{modeText[game.matchMode] ?? game.matchMode}</span>}
              {game.partySize > 1 && <span className="badge">Party of {game.partySize}</span>}
            </div>
            <h1>{hero.name}</h1>
            <span className="meta num">
              {enemies.length > 0 ? `Build against ${enemies.length} known enemies` : "Build from recent matches"}
              {game.matchId ? ` · Match ${game.matchId}` : ""}
            </span>
          </div>
          <div className="page-actions">
            <CopyBuildButton heroId={hero.id} enemyIds={enemies} filters={defaultFilters} />
            {overlayButton}
          </div>
        </div>
      ) : (
        <PageHeader
          title="Live"
          subtitle={
            game.phase === "NotRunning"
              ? "Start Deadlock with the launch option -condebug. Statlock follows the game through its console log."
              : `${phaseText[game.phase]}. Pick a hero and the build for it shows up here.`
          }
          actions={overlayButton}
        />
      )}

      {inMatch && <RosterStatus live={live} expected={expected} />}

      {hero && (
        <Panel
          title={enemies.length > 0 ? "Build against this team" : "Build"}
          aside={
            <button
              className="btn ghost tiny"
              type="button"
              onClick={() => onOpenBuilds({ heroId: hero.id, enemyIds: enemies, allyIds: allies })}
            >
              Details in Builds
            </button>
          }
        >
          {(enemies.length > 0 || allies.length > 0) && (
            <div style={{ marginBottom: 16 }}>
              <MatchupStrip heroId={hero.id} enemyIds={enemies} allyIds={allies} filters={defaultFilters} heroById={heroById} size={30} />
            </div>
          )}
          <RecommendedBuildView heroId={hero.id} enemyIds={enemies} filters={defaultFilters} heroById={heroById} />
        </Panel>
      )}

      {inMatch ? (
        <RosterView game={game} live={live} onOpenProfile={onOpenProfile} />
      ) : (
        <Note>
          Once a match starts, both teams show up here with rank, win rate on their hero, KDA and games played with you.
          {hero ? " The build then adapts to the enemy team." : " A build for your hero and the enemy team shows up too."}
        </Note>
      )}

      {hero && (
        <div className="grid-2">
          <Panel title="Skill order">
            <AbilityOrderView heroId={hero.id} filters={defaultFilters} />
          </Panel>
          <Panel title="Use it in game">
            <BuildImport heroId={hero.id} enemyIds={enemies} filters={defaultFilters} />
          </Panel>
        </div>
      )}

      {hero && (
        <Panel title="Published builds that come close">
          <ClosestBuilds heroId={hero.id} enemyIds={enemies} filters={defaultFilters} />
        </Panel>
      )}
    </>
  );
}
