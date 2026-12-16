import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import { MatchupStrip } from "../components/BuildPanel";
import { AbilityOrderView, BuildImport, ClosestBuilds, CopyBuildButton, RecommendedBuildView } from "../components/RecommendedBuild";
import { Empty, ErrorNote, HeroIcon, HeroPortrait, Icon, Note, PageHeader, Panel, Sample, Skeleton, WinRate } from "../components/ui";
import { apiGet, call, matchHistorySchema, type GamePhase, type GameState, type Hero } from "../lib/api";
import { heroByCodename, indexById, useHeroes } from "../lib/assets";
import { defaultFilters, useHeroStats } from "../lib/filters";
import { duration, timeAgo, wilsonLower } from "../lib/format";
import { useMatchTeams } from "../lib/enemies";
import { isMatchPhase, useLiveRoster } from "../lib/live";
import { RosterStatus, RosterView } from "./RosterView";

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
  const { allies, enemies } = useMatchTeams(game);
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
          {hero.images.background_image_webp && (
            <img className="live-hero-art" src={hero.images.background_image_webp} alt="" aria-hidden="true" />
          )}
          <HeroPortrait hero={hero} height={96} />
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

      {!hero && game != null && (
        <div className="grid-even">
          <LastMatches accountId={game.localAccountId} heroById={heroById} onOpenProfile={onOpenProfile} />
          <StrongHeroes heroById={heroById} onOpenBuilds={onOpenBuilds} />
        </div>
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
  const history = useQuery({
    queryKey: ["match-history", accountId],
    enabled: accountId != null,
    queryFn: () => apiGet(`/v1/players/${accountId}/match-history`, z.array(matchHistorySchema)),
  });
  const last = (history.data ?? []).slice().sort((a, b) => b.start_time - a.start_time).slice(0, 6);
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
        <div style={{ padding: "0 16px" }}>
          <Empty>Shows up once Deadlock has run with -condebug and Statlock knows your account.</Empty>
        </div>
      ) : history.isPending ? (
        <div style={{ padding: "4px 16px 12px" }}>
          <Skeleton rows={6} height={30} />
        </div>
      ) : history.error ? (
        <div style={{ padding: "4px 16px 12px" }}>
          <ErrorNote error={history.error} prefix="Match history could not be loaded. " />
        </div>
      ) : last.length === 0 ? (
        <div style={{ padding: "0 16px" }}>
          <Empty>No matches on deadlock-api.com yet.</Empty>
        </div>
      ) : (
        <table>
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
    <Panel title="Strongest heroes right now" aside={<span>last 14 days</span>} flush>
      {stats.isPending ? (
        <div style={{ padding: "4px 16px 12px" }}>
          <Skeleton rows={6} height={30} />
        </div>
      ) : stats.error ? (
        <div style={{ padding: "4px 16px 12px" }}>
          <ErrorNote error={stats.error} prefix="Hero stats could not be loaded. " />
        </div>
      ) : (
        <table>
          <tbody>
            {top.map((r) => (
              <tr key={r.hero_id} className="clickable" onClick={() => onOpenBuilds({ heroId: r.hero_id, enemyIds: [], allyIds: [] })}>
                <td>
                  <span className="inline">
                    <HeroIcon hero={heroById.get(r.hero_id)} size={26} />
                    <span className="ellipsis">{heroById.get(r.hero_id)?.name}</span>
                  </span>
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
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
