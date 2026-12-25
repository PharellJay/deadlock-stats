import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Empty, ErrorNote, HeroIcon, Icon, Note, Panel, RankBadge, Skeleton, WinRate } from "../components/ui";
import {
  ApiCallError,
  apiGet,
  bulkMatchSchema,
  call,
  playerRankSchema,
  query,
} from "../lib/api";
import { badgeParts, heroByCodename, rankLabel, useHeroById, useHeroes, useRanks } from "../lib/assets";
import { count, errorText, formatNumber, kda, timeAgo } from "../lib/format";
import {
  mateStatsKey,
  playerHeroStatsKey,
  steamProfilesKey,
  useLevelFromOpponents,
  useLocalMatches,
  useMatchHistory,
  useMateStats,
  usePlayerHeroStats,
  useSettingsView,
  useSteamProfiles,
} from "../lib/live";
import {
  ETERNUS_TIER,
  MODES,
  currentSession,
  form,
  inMode,
  modeOfName,
  rankProgress,
  losingRun,
  sessionDrop,
  sessionSlots,
  sessions,
  type FormValue,
  type ModeId,
} from "../lib/profileStats";
import { ShortNote, RankPoints, SessionPanel, isEternus, useRankedSeason } from "../components/ProfileExtras";
import { habitTags, styleTags } from "../lib/playerTags";
import { rankHistory } from "../lib/rankHistory";
import { matchGrade, NUMBERS, numberSummary, type NumberId } from "../lib/strengths";
import { useReadings } from "../lib/strengthsData";
import { PlayerGrade } from "../components/PlayerGrade";
import { PlayerTags } from "../components/PlayerTags";
import { GlanceCard, RankSelect, type WindowSize } from "../components/StrengthsPanel";
import type { DeathPhase } from "../lib/deaths";
import { HeroStrengthsTab, rankNameOf, StrengthsPage, type StrengthsTab } from "../components/StrengthsPage";
import { RankHistory } from "../components/RankHistory";
import { HeroFocus } from "../components/HeroFocus";
import { PageTabs, SubjectHead } from "../components/SubjectHead";
import { DeathsPanel } from "../components/DeathsPanel";
import { MatchDetail } from "../components/MatchDetail";
import { fromHistory, isEarly, MatchTable, type MatchRow } from "../components/MatchTable";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "strengths", label: "Performance" },
  { id: "heroes", label: "Heroes" },
  { id: "deaths", label: "Deaths" },
  { id: "mates", label: "Teammates" },
] as const;
export type ProfileSection = (typeof TABS)[number]["id"];

type Props = {
  accountId: number | null;
  section: ProfileSection;
  onSection: (section: ProfileSection) => void;
  onSelect: (id: number) => void;
  ownAccountId: number | null;
};

export function ProfilePage({ accountId, section, onSection, onSelect, ownAccountId }: Props) {
  const shown = accountId ?? ownAccountId;
  if (shown == null) return <Note>Start Deadlock once, so your account is known. Until then, search for a player at the top.</Note>;
  return <PlayerProfile key={shown} section={section} onSection={onSection} accountId={shown} ownAccountId={ownAccountId} onSelect={onSelect} />;
}

/** Beside twelve heroes this many matches on one of them end at about the same height. */
/** Lower windows show fewer (.hero-stats). */
const HERO_MATCHES = 10;

/** Style tags look at this many matches: enough to be more than luck, few enough to be about now. */
const TAG_MATCHES = 20;

/** The teammates played with most. */
const MATES = 24;

/** The form strip and the figures beside it look at this many matches. */
const RECENT_MATCHES = 30;
/** They are compared with this many of the player's matches before. */
const BEFORE_MATCHES = 100;

/** The overview's list; lower windows show fewer (.first-matches), so it ends with the window. */
const FIRST_MATCHES = 20;
/** The whole history comes in steps of this many. */
const MORE_MATCHES = 50;

function utc(text: string): number {
  return Math.floor(Date.parse(`${text.replace(" ", "T")}Z`) / 1000);
}

function PlayerProfile({
  accountId,
  section,
  onSection,
  ownAccountId,
  onSelect,
}: Omit<Props, "accountId"> & { accountId: number }) {
  const isOwn = accountId === ownAccountId;
  const heroes = useHeroes();
  const ranks = useRanks();
  const heroById = useHeroById();
  const queryClient = useQueryClient();
  const localMatches = useLocalMatches();
  /** The match on screen instead of the page; `at` opens its replay at that second. */
  const [openMatch, setOpenMatch] = useState<{ id: number; at?: number } | null>(null);
  const showMatch = (id: number) => setOpenMatch({ id });
  /** Closes the match detail and puts focus back on the row that opened it. */
  const closeMatch = useCallback(() => {
    setOpenMatch((open) => {
      if (open) window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-match="${open.id}"]`)?.focus());
      return null;
    });
  }, []);
  const [refetchMsg, setRefetchMsg] = useState<string | null>(null);
  const [refetching, setRefetching] = useState(false);
  // The note stands in place of the tags for a moment.
  useEffect(() => {
    if (!refetchMsg) return;
    const timer = window.setTimeout(() => setRefetchMsg(null), 6000);
    return () => window.clearTimeout(timer);
  }, [refetchMsg]);
  useEffect(() => setOpenMatch(null), [section]);
  /** Null: the short list. Else this many of all matches. */
  const [allMatches, setAllMatches] = useState<number | null>(null);
  // The hero picked on the heroes page; until then the one played most.
  const [pickedHero, setPickedHero] = useState<number | null>(null);
  const [mode, setMode] = useState<ModeId>("all");
  const modeFilter = MODES.find((m) => m.id === mode) ?? MODES[0]!;

  const profile = useSteamProfiles([accountId]);
  const rank = useQuery({
    queryKey: ["rank", accountId],
    queryFn: () => apiGet(`/v1/players/${accountId}/rank`, playerRankSchema),
  });
  const history = useMatchHistory(accountId);
  const heroStats = usePlayerHeroStats([accountId], modeFilter.params);
  const mates = useMateStats(section === "mates" ? accountId : null, modeFilter.params);
  const season = useRankedSeason();
  const settings = useSettingsView();

  // Matches from the local log that the stored history does not have yet (own profile only).
  const historyIds = useMemo(() => new Set((history.data ?? []).map((m) => m.match_id)), [history.data]);
  const missing = useMemo(
    () => (isOwn ? localMatches.filter((m) => (m.accountId == null || m.accountId === accountId) && !historyIds.has(m.matchId)) : []),
    [isOwn, localMatches, accountId, historyIds],
  );
  const missingIds = missing.map((m) => m.matchId).join(",");
  const fresh = useQuery({
    queryKey: ["fresh-matches", accountId, missingIds, missing.filter((m) => m.known).length],
    enabled: missing.length > 0,
    queryFn: async () => {
      try {
        return await apiGet(
          `/v1/matches/metadata${query({
            match_ids: missingIds,
            include_info: "true",
            include_player_info: "true",
            account_ids: accountId,
            only_filtered_players: "true",
          })}`,
          z.array(bulkMatchSchema),
        );
      } catch (error) {
        // 404: none of them is stored yet.
        if (error instanceof ApiCallError && error.status === 404) return [];
        throw error;
      }
    },
  });

  const rows: MatchRow[] = useMemo(() => {
    const out = (history.data ?? []).map(fromHistory);
    const freshById = new Map((fresh.data ?? []).map((m) => [m.match_id, m]));
    for (const local of missing) {
      const meta = freshById.get(local.matchId);
      const me = meta?.players?.find((p) => p.account_id === accountId);
      if (meta && me) {
        out.push({
          matchId: local.matchId,
          heroId: me.hero_id,
          startTime: utc(meta.start_time),
          durationS: meta.duration_s ?? null,
          won: meta.winning_team ? meta.winning_team === me.team : null,
          kills: me.kills ?? null,
          deaths: me.deaths ?? null,
          assists: me.assists ?? null,
          netWorth: me.net_worth ?? null,
          mode: modeOfName(meta.match_mode, meta.game_mode),
          source: "fresh",
        });
      } else {
        out.push({
          matchId: local.matchId,
          heroId: heroByCodename(heroes.data, local.heroKey)?.id ?? null,
          startTime: local.startedAt ?? local.endedAt,
          durationS: local.startedAt ? local.endedAt - local.startedAt : null,
          won: null,
          kills: null,
          deaths: null,
          assists: null,
          netWorth: null,
          mode: modeOfName(local.matchMode),
          source: "pending",
          reports: local.reports,
          endedAt: local.endedAt,
        });
      }
    }
    return out.sort((a, b) => b.startTime - a.startTime);
  }, [history.data, fresh.data, missing, accountId, heroes.data]);

  const modeRows = useMemo(() => rows.filter((r) => inMode(r.mode, mode)), [rows, mode]);
  /** What the numbers read: a match that ended too soon is listed, but says nothing about the player. */
  const counted = useMemo(() => modeRows.filter((r) => !isEarly(r)), [modeRows]);
  const recent = counted.slice(0, RECENT_MATCHES);
  const listed = modeRows.slice(0, allMatches ?? FIRST_MATCHES);
  const playSessions = useMemo(() => sessions(counted), [counted]);
  const slots = useMemo(() => sessionSlots(playSessions), [playSessions]);
  const session = currentSession(playSessions, Date.now() / 1000);
  const losses = useMemo(() => losingRun(counted), [counted]);
  const drop = useMemo(() => sessionDrop(slots), [slots]);


  // Strengths and tags: against the player's own rank unless another one is picked.
  const [size, setSize] = useState<WindowSize>(20);
  const [pickedTier, setPickedTier] = useState<number | null | undefined>(undefined);
  const ownTier = badgeParts(rank.data?.badge)?.tier || null;
  const rankKnown = !rank.isPending;
  const compared = useReadings(accountId, modeFilter, pickedTier === undefined ? ownTier : pickedTier, rankKnown || pickedTier !== undefined);
  const own = useReadings(accountId, modeFilter, ownTier, rankKnown);
  const shownTier = pickedTier === undefined ? ownTier : pickedTier;
  const [strengthsTab, setStrengthsTab] = useState<StrengthsTab>("summary");
  const [heroesTab, setHeroesTab] = useState<"stats" | "strengths">("stats");
  const [deathPhase, setDeathPhase] = useState<DeathPhase | "all">("all");
  const reviewed = openMatch ? own.readings[own.matches.findIndex((m) => m.matchId === openMatch.id)] : undefined;
  const nextRankOpen = section === "strengths" && strengthsTab === "summary";
  // The next rank up from the own one, without one from the rank of the opponents.
  const guessed = useLevelFromOpponents(nextRankOpen && rankKnown && ownTier == null ? accountId : null);
  const level = ownTier ?? guessed;
  const nextTier = level == null ? null : Math.min(ETERNUS_TIER, level + 1);
  const nextRank = useReadings(accountId, modeFilter, nextTier, nextRankOpen && rankKnown && nextTier != null);
  const tags = useMemo(() => {
    const last = own.readings.slice(0, TAG_MATCHES);
    const numbers = Object.fromEntries((Object.keys(NUMBERS) as NumberId[]).map((id) => [id, numberSummary(id, last)]));
    return [
      ...habitTags(counted, playSessions[0]?.length ?? 0, Date.now() / 1000),
      ...styleTags(numbers, (id, value, usual) => {
        const { label, kind } = NUMBERS[id];
        return `${label}: ${formatNumber(kind, value)}, usual is ${formatNumber(kind, usual)}`;
      }),
    ];
  }, [own.readings, counted, playSessions]);
  const points = rankProgress(rank.data?.badge, rank.data?.last_match, season.data?.subrankPoints, season.data?.winGrant ?? 350);
  const rankPoints = useMemo(() => rankHistory(history.data ?? []), [history.data]);
  const decided = recent.filter((r) => r.won != null);
  const wins = decided.filter((r) => r.won).length;
  // Over all modes KDA and souls leave Street Brawl out: its short matches would move them more than the player does.
  const shape = useMemo(
    () => form(counted.slice(0, RECENT_MATCHES), counted.slice(RECENT_MATCHES, RECENT_MATCHES + BEFORE_MATCHES), (m) => mode === "brawl" || m.mode !== "brawl"),
    [counted, mode],
  );
  const grades = useMemo(
    () => new Map(own.readings.flatMap((r, i) => {
      const grade = matchGrade(r);
      const match = own.matches[i];
      return grade && match ? [[match.matchId, grade] as const] : [];
    })),
    [own.readings, own.matches],
  );
  const gradeProps = { grades: mode === "brawl" ? undefined : grades, rankName: rankNameOf(ranks.data, ownTier) };
  // A hero tried once or twice says nothing, unless there is nothing else.
  const byMatches = (heroStats.data ?? []).slice().sort((a, b) => b.matches_played - a.matches_played);
  const often = byMatches.filter((h) => h.matches_played >= 3);
  const topHeroes = (often.length ? often : byMatches).slice(0, 12);
  const focusStats = topHeroes.find((s) => s.hero_id === pickedHero) ?? topHeroes[0];
  const focusRows = modeRows.filter((r) => r.heroId === focusStats?.hero_id).slice(0, HERO_MATCHES);
  const topMates = (mates.data ?? []).filter((m) => m.matches_played >= 3).sort((a, b) => b.matches_played - a.matches_played).slice(0, MATES);

  const mateProfiles = useSteamProfiles(topMates.map((m) => m.mate_id));
  const mateName = new Map((mateProfiles.data ?? []).map((p) => [p.account_id, p]));

  const steam = profile.data?.[0];
  const pending = rows.filter((r) => r.source === "pending");

  /** Another player always opens on their overview, whatever page the click came from. */
  const openPlayer = (id: number) => {
    onSection("overview");
    onSelect(id);
  };

  const refresh = async () => {
    setRefetching(true);
    setRefetchMsg(null);
    try {
      const result = await call<{ historySynced: boolean; historyWaitMin: number | null }>("refresh_profile", { accountId });
      await Promise.all(
        [steamProfilesKey([accountId]), ["rank", accountId], ["match-history", accountId], ["stat-matches", accountId], ["death-matches", accountId], playerHeroStatsKey([accountId]), mateStatsKey(accountId)].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
      setRefetchMsg(
        result.historySynced
          ? "Up to date."
          : `Refreshed. New matches can load again in ${result.historyWaitMin ?? 60} min.`,
      );
    } catch (e) {
      setRefetchMsg(errorText(e));
    } finally {
      setRefetching(false);
    }
  };

  if (openMatch != null)
    return <MatchDetail key={openMatch.id} matchId={openMatch.id} replayAt={openMatch.at} review={reviewed} heroById={heroById} highlight={accountId} onClose={closeMatch} onSelect={openPlayer} />;

  const rankName = rankNameOf(ranks.data, ownTier);
  const badge = rank.data?.badge;

  return (
    <div className="stack">
      <SubjectHead
        picture={steam?.avatarmedium ? <img className="subject-avatar" src={steam.avatarmedium} alt="" /> : <span className="subject-avatar" />}
        back={!isOwn && ownAccountId != null ? { label: "My profile", onClick: () => openPlayer(ownAccountId) } : undefined}
        name={
          <>
            <h1 className="ellipsis" title={steam?.personaname ?? undefined}>{steam?.personaname ?? `Account ${accountId}`}</h1>
            {isOwn && <span className="tag accent">You</span>}
            <span className="subject-tools">
              <button className="icon-btn" type="button" title="Open the Steam profile in your browser" onClick={() => call("open_steam_profile", { accountId }).catch(() => {})}>
                <Icon name="external" size={14} />
              </button>
              <button className="icon-btn" type="button" disabled={refetching} title={refetching ? "Refreshing …" : "Load name, rank and new matches again"} onClick={refresh}>
                <Icon name="refresh" size={14} />
              </button>
            </span>
          </>
        }
        below={
          refetchMsg ? (
            <span className="small muted ellipsis" role="status">
              {refetchMsg}
            </span>
          ) : (
            <PlayerTags tags={tags} heroById={heroById} />
          )
        }
        marks={
          <>
            {mode !== "brawl" && <PlayerGrade state={own} rankName={rankName} onDetails={() => onSection("strengths")} />}
            <div className="mark subject-rank">
              <RankBadge ranks={ranks.data} badge={badge} size={46} />
              <div>
                <div className="strong" title={isEternus(badge) ? "Eternus subranks go by percentile" : undefined}>
                  {rank.isPending ? "…" : rankLabel(ranks.data, badge)}
                </div>
                {points && badge && <RankPoints progress={points} badge={badge} ranks={ranks.data} />}
              </div>
            </div>
          </>
        }
        tabs={
          <PageTabs
            tabs={TABS}
            value={section}
            onChange={onSection}
            label="Profile"
            aside={
              <select className="select quiet" value={mode} aria-label="Game mode" onChange={(e) => setMode(MODES.find((m) => m.id === e.target.value)?.id ?? "all")}>
                {MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            }
          />
        }
      />

      {section === "overview" && (
        <div className={allMatches ? undefined : "list-side"}>
          <Panel
            title="Matches"
            aside={
              modeRows.length > FIRST_MATCHES && (
                <button className="btn ghost tiny" type="button" aria-expanded={allMatches != null} onClick={() => setAllMatches(allMatches ? null : MORE_MATCHES)}>
                  {allMatches ? "Show less" : `All ${count(modeRows.length)}`}
                </button>
              )
            }
            className={allMatches ? "" : "first-matches"}
            flush
          >
            {isOwn && pending.length > 0 && (
              <div className="match-note">
                <Note plain>{pendingText(pending, settings?.reportMatches ?? true)}</Note>
              </div>
            )}
            {history.isPending ? (
              <Skeleton rows={8} height={30} />
            ) : history.error ? (
              <ErrorNote error={history.error} prefix="Match history could not be loaded. " />
            ) : listed.length === 0 ? (
              <Empty>No stored matches.</Empty>
            ) : (
              <MatchTable rows={listed} heroById={heroById} {...gradeProps} onOpen={showMatch} />
            )}
            {allMatches != null && modeRows.length > allMatches && (
              <button className="more" type="button" onClick={() => setAllMatches(allMatches + MORE_MATCHES)}>
                Show {Math.min(MORE_MATCHES, modeRows.length - allMatches)} more
                <Icon name="chevron" size={15} />
              </button>
            )}
          </Panel>
          {allMatches == null && (
            <div className="list-side-column">
              <Panel
                title={decided.length ? `Last ${decided.length}` : "Form"}
                aside={
                  decided.length > 0 && (
                    <span className="num strong">
                      <span className="good">{wins}W</span> <span className="bad">{decided.length - wins}L</span>
                    </span>
                  )
                }
              >
                {decided.length > 0 && (
                  <div className="form-strip" role="img" aria-label={`Last ${decided.length} matches: ${wins} wins, ${decided.length - wins} losses, newest first`}>
                    {recent.map((r) => (
                      <span key={r.matchId} className={`form-dot ${r.won == null ? "open" : r.won ? "win" : "loss"}`} title={`${r.won == null ? "Pending" : r.won ? "Win" : "Loss"} · ${timeAgo(r.startTime)}`} />
                    ))}
                  </div>
                )}
                <div className="figures">
                  <FormFigure label="Win rate" form={shape.winRate} show={(v) => `${Math.round(v * 100)}%`} change={(d) => String(Math.round(d * 100))} />
                  <FormFigure label="KDA" form={shape.kda} show={(v) => v.toFixed(2)} change={(d) => d.toFixed(2)} />
                  <FormFigure label="Souls / min" form={shape.souls} show={(v) => count(Math.round(v))} change={(d) => String(Math.round(d))} />
                  <Figure
                    label={session?.active ? "This session" : "Last session"}
                    value={session ? `${session.wins}W ${session.losses}L` : "–"}
                    title={session ? `Started ${timeAgo(session.startedAt)}` : undefined}
                  />
                </div>
                {losses >= 3 && <ShortNote mark={losses}>losses in a row. Time for a break?</ShortNote>}
              </Panel>
              {mode !== "brawl" && <GlanceCard state={own} rankName={rankName} />}
            </div>
          )}
        </div>
      )}

      {section === "strengths" && (
        <StrengthsPage
          tab={strengthsTab}
          onTab={setStrengthsTab}
          accountId={accountId}
          mode={modeFilter}
          state={compared}
          own={own}
          ownTier={ownTier}
          next={nextRank}
          nextTier={nextTier}
          size={size}
          onSize={setSize}
          tier={shownTier}
          onTier={setPickedTier}
          rankReady={rankKnown || pickedTier !== undefined}
          ranks={ranks.data}
          trend={
            <div className="trend">
              {rankPoints.length > 1 && (mode === "all" || mode === "ranked") && (
                <Panel title="Rank">
                  <RankHistory points={rankPoints} ranks={ranks.data} heroById={heroById} />
                </Panel>
              )}
              <Panel title="Sessions">
                <SessionPanel slots={slots} current={session} />
                {drop && (
                  <ShortNote mark={`${Math.round(drop.later * 100)}%`}>
                    won after match {drop.after} of a session, {Math.round(drop.before * 100)}% before
                  </ShortNote>
                )}
              </Panel>
            </div>
          }
        />
      )}

      {section === "deaths" && (
        <DeathsPanel
          accountId={accountId}
          mode={modeFilter}
          state={compared}
          phase={deathPhase}
          onPhase={setDeathPhase}
          tier={shownTier}
          onTier={setPickedTier}
          ranks={ranks.data}
          heroById={heroById}
          onOpen={(id, at) => setOpenMatch({ id, at })}
        />
      )}

      {section === "mates" &&
        (mates.isPending ? (
          <Skeleton rows={8} height={34} />
        ) : mates.error ? (
          <ErrorNote error={mates.error} prefix="Teammates could not be loaded. " />
        ) : topMates.length === 0 ? (
          <Empty>Nobody played with three times or more.</Empty>
        ) : (
          <Panel title="Played with most" aside="Matches and win rate together" flush>
            <div className="mates">
              {topMates.map((m) => {
                const p = mateName.get(m.mate_id);
                return (
                  <button key={m.mate_id} type="button" className="mate-row" title="Open the profile" onClick={() => openPlayer(m.mate_id)}>
                    {p?.avatar ? <img className="mate-avatar" src={p.avatar} alt="" loading="lazy" decoding="async" /> : <span className="mate-avatar" />}
                    <span className="ellipsis">{p?.personaname ?? `Account ${m.mate_id}`}</span>
                    <span className="muted num">{count(m.matches_played)}×</span>
                    <WinRate rate={m.wins / m.matches_played} games={m.matches_played} />
                  </button>
                );
              })}
            </div>
          </Panel>
        ))}

      {section === "heroes" && (
        <>
          <div className="row between">
            <div className="tabs" role="tablist" aria-label="Heroes">
              <button type="button" role="tab" className="tab" aria-selected={heroesTab === "stats"} onClick={() => setHeroesTab("stats")}>
                Stats
              </button>
              <button type="button" role="tab" className="tab" aria-selected={heroesTab === "strengths"} onClick={() => setHeroesTab("strengths")}>
                Performance
              </button>
            </div>
            {heroesTab === "strengths" && (
              <div className="strengths-controls">
                <RankSelect tier={shownTier} onTier={setPickedTier} ranks={ranks.data} />
              </div>
            )}
          </div>
          {heroesTab === "strengths" ? (
            <HeroStrengthsTab state={compared} mode={modeFilter} heroById={heroById} />
          ) : (
            <div className="grid-even hero-stats">
              <Panel flush>
                {heroStats.isPending ? (
                  <Skeleton rows={8} height={30} />
                ) : heroStats.error ? (
                  <ErrorNote error={heroStats.error} prefix="Hero stats could not be loaded. " />
                ) : topHeroes.length === 0 ? (
                  <Empty>No hero stats yet.</Empty>
                ) : (
                  <table className="table-tight">
                    <thead>
                      <tr>
                        <th>Hero</th>
                        <th className="n">Matches</th>
                        <th className="n">Win rate</th>
                        <th className="n">KDA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topHeroes.map((s) => {
                        const h = heroById.get(s.hero_id);
                        const on = focusStats?.hero_id === s.hero_id;
                        return (
                          <tr key={s.hero_id} className={`clickable${on ? " selected" : ""}`} onClick={() => setPickedHero(s.hero_id)}>
                            <td>
                              <button type="button" className="link inline strong" aria-pressed={on}>
                                <HeroIcon hero={h} />
                                {h?.name ?? s.hero_id}
                              </button>
                            </td>
                            <td className="n">{s.matches_played}</td>
                            <td className="n">
                              <WinRate rate={s.wins / s.matches_played} digits={1} games={s.matches_played} />
                            </td>
                            <td className="n">{kda(s)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </Panel>
              {focusStats && (
                <Panel
                  title={
                    <>
                      <HeroIcon hero={heroById.get(focusStats.hero_id)} size={36} />
                      {heroById.get(focusStats.hero_id)?.name ?? "Hero"}
                    </>
                  }
                  aside={<span className="num">{count(focusStats.matches_played)} matches</span>}
                  flush
                >
                  <HeroFocus stats={focusStats} />
                  {focusRows.length > 0 && <MatchTable rows={focusRows} heroById={heroById} oneHero {...gradeProps} onOpen={showMatch} />}
                </Panel>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Why matches from the log are not listed with results yet. */
function pendingText(pending: MatchRow[], reporting: boolean): string {
  const n = pending.length;
  const matches = n === 1 ? "1 match has" : `${n} matches have`;
  const now = Date.now() / 1000;
  const hours = (now - Math.min(...pending.map((m) => m.endedAt ?? now))) / 3600;
  if (!reporting) return `${matches} no data yet. Reporting is off in Settings, so it can take a day.`;
  return hours < 1 ? `${matches} no data yet, usually a few minutes.` : `${matches} no data yet. Valve does not hand out every match.`;
}

/** A number of the last matches with its change against the player's own matches before; grey where it could be luck. */
function FormFigure({ label, form: f, show, change }: { label: string; form: FormValue | null; show: (value: number) => string; change: (diff: number) => string }) {
  if (!f) return <Figure label={label} value="–" />;
  const { value, before, diff, real } = f;
  const size = diff == null ? "" : change(Math.abs(diff));
  return (
    <Figure
      label={label}
      value={
        <>
          {show(value)}
          {diff != null && Number(size) !== 0 && (
            <span
              className={`figure-change ${real ? (diff > 0 ? "good" : "bad") : "muted"}`}
              title={before ? `${show(before.value)} in the ${before.matches} matches before${real ? "" : ". Could be luck"}` : undefined}
            >
              {diff > 0 ? "+" : "−"}
              {size}
            </span>
          )}
        </>
      }
    />
  );
}

function Figure({ label, value, title }: { label: string; value: React.ReactNode; title?: string }) {
  return (
    <div className="figure" title={title}>
      <span className="figure-value">{value}</span>
      <span className="small muted">{label}</span>
    </div>
  );
}
