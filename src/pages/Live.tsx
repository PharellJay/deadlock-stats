import { useMemo } from "react";
import { AddonsWarning } from "../components/AddonsWarning";
import { BuildCard } from "../components/BuildPanel";
import { AbilityOrderView, ClosestBuilds, CopyBuildButton, UseInGame } from "../components/RecommendedBuild";
import { Empty, ErrorNote, HeroIcon, HeroPortrait, Icon, Note, PageHeader, Panel, Sample, Skeleton, WinRate } from "../components/ui";
import { call, type GamePhase, type GameState, type Hero } from "../lib/api";
import { useCurrentHero, useHeroById } from "../lib/assets";
import { defaultFilters, useHeroStats } from "../lib/filters";
import { duration, timeAgo, wilsonLower } from "../lib/format";
import { useMatchTeams } from "../lib/enemies";
import { expectedPlayers, isMatchPhase, modPresent, useLiveRoster, useMatchHistory, useSettingsView } from "../lib/live";
import { EnemyLedger, RosterStatus, RosterView } from "./RosterView";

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
  const live = useLiveRoster();
  const heroById = useHeroById();
  const hero = useCurrentHero(game);
  const inMatch = isMatchPhase(game);
  const { allies, enemies } = useMatchTeams(game);
  const expected = expectedPlayers(game);
  const settings = useSettingsView();
  const modInstalled = modPresent(settings);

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
          {hero.images.icon_hero_card_webp && (
            <img className="live-hero-art" src={hero.images.icon_hero_card_webp} alt="" aria-hidden="true" decoding="async" />
          )}
          <HeroPortrait hero={hero} height={80} />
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
            game.phase !== "NotRunning"
              ? `${phaseText[game.phase]}. Pick a hero and the build for it shows up here.`
              : settings?.consoleLogExists
                ? "Ready. Start Deadlock; the build and both teams show up here once you pick a hero."
                : "Deadlock needs the launch option -condebug once, so Deadlock Stats can follow the game. Settings adds it for you."
          }
          actions={overlayButton}
        />
      )}

      {modInstalled && <AddonsWarning />}

      {inMatch && <RosterStatus live={live} expected={expected} />}

      {inMatch && <EnemyLedger game={game} live={live} onOpenProfile={onOpenProfile} />}

      {hero && (
        <BuildCard
          heroId={hero.id}
          enemyIds={enemies}
          allyIds={allies}
          filters={defaultFilters}
          heroById={heroById}
          aside={
            <button
              className="btn ghost tiny"
              type="button"
              onClick={() => onOpenBuilds({ heroId: hero.id, enemyIds: enemies, allyIds: allies })}
            >
              Details in Builds
            </button>
          }
        />
      )}

      {!hero && game != null && (
        <div className="grid-even">
          <LastMatches accountId={game.localAccountId} heroById={heroById} onOpenProfile={onOpenProfile} />
          <StrongHeroes heroById={heroById} onOpenBuilds={onOpenBuilds} />
        </div>
      )}

      {hero && (
        <div className="grid-2">
          <Panel title="Skill order">
            <AbilityOrderView heroId={hero.id} filters={defaultFilters} />
          </Panel>
          <Panel title="Use it in game">
            <UseInGame modInstalled={modInstalled} />
          </Panel>
        </div>
      )}

      {inMatch ? (
        <RosterView game={game} live={live} onOpenProfile={onOpenProfile} foldOwn />
      ) : (
        <Note plain>
          Once a match starts, the enemies show up here first, sorted by how dangerous they are on their hero, then both teams.
        </Note>
      )}

      {hero && (
        <Panel title="Published builds that come close">
          <ClosestBuilds heroId={hero.id} enemyIds={enemies} filters={defaultFilters} />
        </Panel>
      )}
    </>
  );
}

/** The own last matches, for the time between games. Same request as the Profile page, so it shares its cache. */
function LastMatches({
  accountId,
  heroById,
  onOpenProfile,
}: {
  accountId: number | null;
  heroById: Map<number, Hero>;
  onOpenProfile: (accountId: number) => void;
}) {
  const history = useMatchHistory(accountId);
  const last = (history.data ?? []).slice().sort((a, b) => b.start_time - a.start_time).slice(0, 8);
  return (
    <Panel
      title="Your last matches"
      flush
      aside={
        accountId != null && (
          <button className="btn ghost tiny" type="button" onClick={() => onOpenProfile(accountId)}>
            Open profile
          </button>
        )
      }
    >
      {accountId == null ? (
        <Empty>Shows up once Deadlock has run with -condebug and Deadlock Stats knows your account.</Empty>
      ) : history.isPending ? (
        <Skeleton rows={8} height={30} />
      ) : history.error ? (
        <ErrorNote error={history.error} prefix="Match history could not be loaded. " />
      ) : last.length === 0 ? (
        <Empty>No matches on deadlock-api.com yet.</Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Hero</th>
              <th>Result</th>
              <th className="n">K/D/A</th>
              <th className="n">Length</th>
              <th className="n">When</th>
            </tr>
          </thead>
          <tbody>
            {last.map((m) => {
              const won = m.match_result === m.player_team;
              return (
                <tr key={m.match_id}>
                  <td>
                    <span className="inline">
                      <HeroIcon hero={heroById.get(m.hero_id)} size={26} />
                      <span className="ellipsis">{heroById.get(m.hero_id)?.name ?? "Unknown"}</span>
                    </span>
                  </td>
                  <td>
                    <span className={`result ${won ? "win" : "loss"}`}>{won ? "Win" : "Loss"}</span>
                  </td>
                  <td className="n num">
                    {m.player_kills}/{m.player_deaths}/{m.player_assists}
                  </td>
                  <td className="n num muted">{duration(m.match_duration_s)}</td>
                  <td className="n muted">{timeAgo(m.start_time)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

/** Heroes that win most right now, by the lower bound of their win rate, one click from their build. */
function StrongHeroes({ heroById, onOpenBuilds }: { heroById: Map<number, Hero>; onOpenBuilds: (preset: BuildPreset) => void }) {
  const stats = useHeroStats(defaultFilters);
  const top = useMemo(
    () =>
      (stats.data ?? [])
        .filter((r) => heroById.has(r.hero_id) && r.matches > 0)
        .map((r) => ({ ...r, score: wilsonLower(r.wins, r.matches) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 6),
    [stats.data, heroById],
  );
  return (
    <Panel title="Strongest heroes right now" aside={<span>last 14 days, all ranks</span>} flush>
      {stats.isPending ? (
        <Skeleton rows={6} height={30} />
      ) : stats.error ? (
        <ErrorNote error={stats.error} prefix="Hero stats could not be loaded. " />
      ) : (
        <table>
          <thead>
            <tr>
              <th>Hero</th>
              <th className="n">Win rate</th>
              <th className="n">Matches</th>
              <th className="n" aria-label="Open build" />
            </tr>
          </thead>
          <tbody>
            {top.map((r) => {
              const open = () => onOpenBuilds({ heroId: r.hero_id, enemyIds: [], allyIds: [] });
              return (
                <tr key={r.hero_id} className="clickable" onClick={open}>
                  <td>
                    <button
                      type="button"
                      className="link inline"
                    >
                      <HeroIcon hero={heroById.get(r.hero_id)} size={26} />
                      <span className="ellipsis">{heroById.get(r.hero_id)?.name}</span>
                    </button>
                  </td>
                  <td className="n">
                    <WinRate rate={r.wins / r.matches} digits={1} />
                  </td>
                  <td className="n">
                    <Sample n={r.matches} />
                  </td>
                  <td className="n">
                    <span className="small muted">Build ›</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
