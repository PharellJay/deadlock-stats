import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Empty, ErrorNote, HeroIcon, Icon, Note, PageHeader, Panel, RankBadge, Skeleton, SteamButton, WinRate } from "../components/ui";
import {
  ApiCallError,
  apiGet,
  bulkMatchSchema,
  call,
  playerHeroStatsSchema,
  playerRankSchema,
  query,
  steamProfileSchema,
  type MatchHistoryEntry,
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
  MODES,
  currentSession,
  form,
  inMode,
  insights,
  modeOfHistory,
  modeOfName,
  rankProgress,
  sessionSlots,
  sessions,
  type FormValue,
  type ModeId,
} from "../lib/profileStats";
import { InsightList, ModeTabs, RankPoints, SessionPanel, isEternus, useRankedSeason } from "../components/ProfileExtras";
import { habitTags, styleTags } from "../lib/playerTags";
import { rankHistory } from "../lib/rankHistory";
import { matchGrade, NUMBERS, numberSummary, type NumberId } from "../lib/strengths";
import { useReadings } from "../lib/strengthsData";
import { PlayerGrade } from "../components/PlayerGrade";
import { PlayerTags } from "../components/PlayerTags";
import { RankSelect, StrengthsCard, type WindowSize } from "../components/StrengthsPanel";
import type { DeathPhase } from "../lib/deaths";
import { HeroStrengthsTab, rankNameOf, StrengthsPage, type StrengthsTab } from "../components/StrengthsPage";
import { RankHistory } from "../components/RankHistory";
import { DeathsPanel } from "../components/DeathsPanel";
import { MatchDetail } from "../components/MatchDetail";
import { MatchTable, type MatchRow } from "../components/MatchTable";

const STEAM_ID64_BASE = 76561197960265728n;

/** Accepts an account id, a SteamID64, or a profile URL that contains one. */
function parseAccountId(text: string): number | null {
  const digits = text.match(/\d{5,20}/)?.[0];
  if (!digits) return null;
  const n = BigInt(digits);
  if (n > STEAM_ID64_BASE) return Number(n - STEAM_ID64_BASE);
  return n < 4294967296n ? Number(n) : null;
}

/** The profile's pages in the sidebar. */
export type ProfileSection = "overview" | "strengths" | "heroes" | "deaths";
const TITLES: Record<ProfileSection, string> = { overview: "Profile", strengths: "Strengths", heroes: "Heroes", deaths: "Deaths" };

type Props = {
  accountId: number | null;
  section: ProfileSection;
  onSection: (section: ProfileSection) => void;
  onSelect: (id: number) => void;
  ownAccountId: number | null;
};

export function ProfilePage({ accountId, section, onSection, onSelect, ownAccountId }: Props) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const shown = accountId ?? ownAccountId;

  const results = useQuery({
    queryKey: ["steam-search", search],
    enabled: search.length >= 2,
    queryFn: async () => {
      try {
        return await apiGet(`/v1/players/steam-search${query({ search_query: search, limit: 10 })}`, z.array(steamProfileSchema));
      } catch (error) {
        // The API answers "no profile found" with a 404: that is an empty result, not a failure.
        if (error instanceof ApiCallError && error.status === 404) return [];
        throw error;
      }
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const direct = parseAccountId(text);
    if (direct != null) {
      setSearch("");
      onSelect(direct);
    } else setSearch(text.trim());
  };

  return (
    <>
      <PageHeader
        title={TITLES[section]}
        actions={
          <form className="row nowrap" onSubmit={submit}>
            {ownAccountId != null && shown !== ownAccountId && (
              <button className="btn" type="button" onClick={() => onSelect(ownAccountId)}>
                My profile
              </button>
            )}
            <div className="search">
              <Icon name="search" size={16} />
              <input
                className="input"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Steam name, ID or link"
                aria-label="Search players"
              />
            </div>
            <button className="btn" type="submit" disabled={!text.trim()}>
              Search
            </button>
          </form>
        }
      />

      {search && (
        <Panel title={`Players matching “${search}”`} flush>
          {results.isPending ? (
            <Skeleton rows={3} height={30} />
          ) : results.error ? (
            <ErrorNote error={results.error} prefix="Search failed. " />
          ) : results.data.length === 0 ? (
            <Empty>No players found. Try a profile link.</Empty>
          ) : (
            <table>
              <tbody>
                {results.data.map((p) => (
                  <tr
                    key={p.account_id}
                    className="clickable"
                    onClick={() => {
                      setSearch("");
                      onSelect(p.account_id);
                    }}
                  >
                    <td>
                      <button
                        type="button"
                        className="link inline strong"
                      >
                        {p.avatar ? <img className="hero-icon" src={p.avatar} alt="" decoding="async" /> : <span className="hero-icon" />}
                        {p.personaname ?? p.account_id}
                      </button>
                    </td>
                    <td className="n muted">{p.matches_played_last_30d ?? 0} matches in 30 days</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {shown != null ? (
        <PlayerProfile key={shown} section={section} onSection={onSection} accountId={shown} isOwn={shown === ownAccountId} onSelect={onSelect} />
      ) : (
        <Note>Start Deadlock once, so your account is known. Until then, search for a player.</Note>
      )}
    </>
  );
}

/** Eternus, the highest rank tier. */
const TOP_TIER = 11;

/** Beside twelve heroes this many matches on one of them end at about the same height. */
const HERO_MATCHES = 10;

/** Style tags look at this many matches: enough to be more than luck, few enough to be about now. */
const TAG_MATCHES = 20;

/** The form strip and the tiles look at this many matches. */
const RECENT_MATCHES = 30;
/** The tiles compare them with this many of the player's matches before. */
const BEFORE_MATCHES = 100;

/** The overview starts with these many matches; one click shows more. */
const FIRST_MATCHES = 20;
const MORE_MATCHES = 50;

function fromHistory(m: MatchHistoryEntry): MatchRow {
  return {
    matchId: m.match_id,
    heroId: m.hero_id,
    startTime: m.start_time,
    durationS: m.match_duration_s,
    won: m.match_result === m.player_team,
    kills: m.player_kills,
    deaths: m.player_deaths,
    assists: m.player_assists,
    netWorth: m.net_worth,
    mode: modeOfHistory(m.match_mode, m.game_mode),
    source: "history",
  };
}

function utc(text: string): number {
  return Math.floor(Date.parse(`${text.replace(" ", "T")}Z`) / 1000);
}

function PlayerProfile({
  accountId,
  section,
  onSection,
  isOwn,
  onSelect,
}: Pick<Props, "section" | "onSection"> & { accountId: number; isOwn: boolean; onSelect: (id: number) => void }) {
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
  useEffect(() => setOpenMatch(null), [section]);
  const [allMatches, setAllMatches] = useState(false);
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
  const mates = useMateStats(accountId, modeFilter.params);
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
  const recent = modeRows.slice(0, RECENT_MATCHES);
  const listable = modeRows.slice(0, MORE_MATCHES);
  const listed = allMatches ? listable : listable.slice(0, FIRST_MATCHES);
  const playSessions = useMemo(() => sessions(modeRows), [modeRows]);
  const slots = useMemo(() => sessionSlots(playSessions), [playSessions]);
  const session = currentSession(playSessions, Date.now() / 1000);
  const notes = useMemo(
    () => insights(modeRows, (heroStats.data ?? []).map((h) => ({ heroId: h.hero_id, matches: h.matches_played, wins: h.wins })), slots),
    [modeRows, heroStats.data, slots],
  );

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
  const nextTier = level == null ? null : Math.min(TOP_TIER, level + 1);
  const nextRank = useReadings(accountId, modeFilter, nextTier, nextRankOpen && rankKnown && nextTier != null);
  const tags = useMemo(() => {
    const last = own.readings.slice(0, TAG_MATCHES);
    const numbers = Object.fromEntries((Object.keys(NUMBERS) as NumberId[]).map((id) => [id, numberSummary(id, last)]));
    return [
      ...habitTags(modeRows, playSessions[0]?.length ?? 0, Date.now() / 1000),
      ...styleTags(numbers, (id, value, usual) => {
        const { label, kind } = NUMBERS[id];
        return `${label}: ${formatNumber(kind, value)}, usual is ${formatNumber(kind, usual)}`;
      }),
    ];
  }, [own.readings, modeRows, playSessions]);
  const points = rankProgress(rank.data?.badge, rank.data?.last_match, season.data?.subrankPoints, season.data?.winGrant ?? 350);
  const rankPoints = useMemo(() => rankHistory(history.data ?? []), [history.data]);
  const decided = recent.filter((r) => r.won != null);
  const wins = decided.filter((r) => r.won).length;
  // Over all modes KDA and souls leave Street Brawl out: its short matches would move them more than the player does.
  const shape = useMemo(
    () => form(modeRows.slice(0, RECENT_MATCHES), modeRows.slice(RECENT_MATCHES, RECENT_MATCHES + BEFORE_MATCHES), (m) => mode === "brawl" || m.mode !== "brawl"),
    [modeRows, mode],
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
  const totalMatches = (heroStats.data ?? []).reduce((a, s) => a + s.matches_played, 0);
  const totalWins = (heroStats.data ?? []).reduce((a, s) => a + s.wins, 0);
  // A hero tried once or twice says nothing, unless there is nothing else.
  const byMatches = (heroStats.data ?? []).slice().sort((a, b) => b.matches_played - a.matches_played);
  const often = byMatches.filter((h) => h.matches_played >= 3);
  const topHeroes = (often.length ? often : byMatches).slice(0, 12);
  const focusStats = topHeroes.find((s) => s.hero_id === pickedHero) ?? topHeroes[0];
  const focusRows = modeRows.filter((r) => r.heroId === focusStats?.hero_id).slice(0, HERO_MATCHES);
  const topMates = (mates.data ?? []).filter((m) => m.matches_played >= 3).sort((a, b) => b.matches_played - a.matches_played).slice(0, 5);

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

  const modeTabs = <ModeTabs modes={MODES} value={mode} onChange={setMode} />;
  const name = (
    <div className="row nowrap" style={{ gap: 8, minWidth: 0 }}>
      <h1 className="ellipsis">{steam?.personaname ?? `Account ${accountId}`}</h1>
      {isOwn && <span className="tag accent">You</span>}
    </div>
  );
  const avatar = steam?.avatarmedium ? <img className="avatar" src={steam.avatarmedium} alt="" /> : <span className="avatar" />;

  if (openMatch != null)
    return <MatchDetail key={openMatch.id} matchId={openMatch.id} replayAt={openMatch.at} review={reviewed} heroById={heroById} highlight={accountId} onClose={closeMatch} onSelect={openPlayer} />;

  if (section !== "overview")
    return (
      <div className="stack">
        <div className="card profile-head slim">
          {avatar}
          {name}
          <RankBadge ranks={ranks.data} badge={rank.data?.badge} size={28} label />
          <span className="profile-modes">{modeTabs}</span>
        </div>
        {section === "strengths" ? (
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
          />
        ) : section === "deaths" ? (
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
        ) : (
          <>
            <div className="row between">
              <div className="tabs" role="tablist" aria-label="Heroes">
                <button type="button" role="tab" className="tab" aria-selected={heroesTab === "stats"} onClick={() => setHeroesTab("stats")}>
                  Stats
                </button>
                <button type="button" role="tab" className="tab" aria-selected={heroesTab === "strengths"} onClick={() => setHeroesTab("strengths")}>
                  Strengths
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
              <div className="grid-even">
                <Panel title="Heroes" flush>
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
                  <Panel title={heroById.get(focusStats.hero_id)?.name ?? "Hero"} aside={<span className="num">{count(focusStats.matches_played)} matches</span>} flush>
                    <HeroFocus stats={focusStats} />
                    {focusRows.length > 0 && <MatchTable rows={focusRows} {...gradeProps} onOpen={showMatch} />}
                  </Panel>
                )}
              </div>
            )}
          </>
        )}
      </div>
    );

  return (
    <div className="stack">
      <div className="card profile-head">
        {avatar}
        <div className="stack tight" style={{ flex: "1 1 260px", minWidth: 0 }}>
          <div className="row" style={{ gap: "6px 10px" }}>
            {name}
            <SteamButton accountId={accountId} />
            <button className="btn ghost tiny" type="button" disabled={refetching} onClick={refresh} title="Loads name, rank and new matches again">
              <Icon name="refresh" size={13} />
              {refetching ? "Refreshing …" : "Refresh"}
            </button>
            {refetchMsg && <span className="small muted" role="status">{refetchMsg}</span>}
          </div>
          <PlayerTags tags={tags} heroById={heroById} />
        </div>
        <div className="profile-marks">
          {mode !== "brawl" && (
            <PlayerGrade
              state={own}
              rankName={rankNameOf(ranks.data, ownTier)}
              onDetails={() => onSection("strengths")}
            />
          )}
          <div className="profile-rank">
            <RankBadge ranks={ranks.data} badge={rank.data?.badge} size={52} />
            <div>
              <div className="strong" style={{ fontSize: "var(--fs-lg)" }} title={isEternus(rank.data?.badge) ? "Eternus subranks go by percentile" : undefined}>
                {rank.isPending ? "…" : rankLabel(ranks.data, rank.data?.badge)}
              </div>
              {points && rank.data?.badge && <RankPoints progress={points} badge={rank.data.badge} ranks={ranks.data} />}
            </div>
          </div>
        </div>
      </div>

      <div className="row between">
        {modeTabs}
        {decided.length > 0 && (
          <span className="row" style={{ gap: 10 }}>
            <span className="small num">
              <span className="muted">Last {decided.length}</span> <span className="good">{wins}W</span> <span className="bad">{decided.length - wins}L</span>
            </span>
            <span className="form-strip" role="img" aria-label={`Last ${decided.length} matches: ${wins} wins, ${decided.length - wins} losses, newest first`}>
              {recent.map((r) => (
                <span key={r.matchId} className={`form-dot ${r.won == null ? "open" : r.won ? "win" : "loss"}`} title={`${r.won == null ? "pending" : r.won ? "Win" : "Loss"} · ${timeAgo(r.startTime)}`} />
              ))}
            </span>
          </span>
        )}
      </div>

      <div className="tiles">
        <FormTile label="Win rate" form={shape.winRate} show={(v) => `${Math.round(v * 100)}%`} change={(d) => String(Math.round(d * 100))} />
        <FormTile label="KDA" form={shape.kda} show={(v) => v.toFixed(2)} change={(d) => d.toFixed(2)} />
        <FormTile label="Souls / min" form={shape.souls} show={(v) => count(Math.round(v))} change={(d) => String(Math.round(d))} />
        <Tile
          label="Matches"
          value={totalMatches ? count(totalMatches) : "–"}
          sub={totalMatches ? <><WinRate rate={totalWins / totalMatches} digits={1} /> won</> : undefined}
        />
      </div>

      <InsightList items={notes} heroById={heroById} />

      <div className="grid-2 profile-grid">
        <Panel
          title="Matches"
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
          {listable.length > FIRST_MATCHES && (
            <button className={`more${allMatches ? " open" : ""}`} type="button" aria-expanded={allMatches} onClick={() => setAllMatches((a) => !a)}>
              {allMatches ? "Show less" : `Show ${listable.length}`}
              <Icon name="chevron" size={15} />
            </button>
          )}
        </Panel>

        <div className="profile-side">
          {mode !== "brawl" && <StrengthsCard state={own} onDetails={() => onSection("strengths")} />}
          {topMates.length > 0 && (
            <Panel title="Teammates" flush>
              <div className="mates">
                {topMates.map((m) => {
                  const p = mateName.get(m.mate_id);
                  return (
                    <button key={m.mate_id} type="button" className="mate-row" title="Open the profile" onClick={() => openPlayer(m.mate_id)}>
                      {p?.avatar ? <img className="mate-avatar" src={p.avatar} alt="" /> : <span className="mate-avatar" />}
                      <span className="ellipsis">{p?.personaname ?? `Account ${m.mate_id}`}</span>
                      <span className="muted num">{m.matches_played}×</span>
                      <WinRate rate={m.wins / m.matches_played} games={m.matches_played} />
                    </button>
                  );
                })}
              </div>
            </Panel>
          )}
          <Panel title="Sessions">
            <SessionPanel slots={slots} current={session} />
          </Panel>
          {rankPoints.length > 1 && (mode === "all" || mode === "ranked") && (
            <Panel title="Rank">
              <RankHistory points={rankPoints} ranks={ranks.data} heroById={heroById} />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

/** A player's numbers on one hero, from the hero stats the profile already loaded. */
function HeroFocus({ stats }: { stats: z.infer<typeof playerHeroStatsSchema> }) {
  const n = (key: string) => {
    const v = (stats as Record<string, unknown>)[key];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const games = stats.matches_played;
  const fixed = (v: number | null, digits = 0) => (v == null ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
  const share = (v: number | null) => (v == null ? "–" : `${(v * 100).toFixed(1)}%`);
  const cells: [string, React.ReactNode][] = [
    ["Win rate", <WinRate rate={stats.wins / Math.max(1, games)} digits={1} />],
    ["KDA", kda(stats)],
    ["Souls / min", fixed(n("networth_per_min"))],
    ["Damage / min", fixed(n("damage_per_min"))],
    ["Last hits / min", fixed(n("last_hits_per_min"), 1)],
    ["Accuracy", share(n("accuracy"))],
    ["Crit shots", share(n("crit_shot_rate"))],
    ["Deaths / match", fixed(stats.deaths / Math.max(1, games), 1)],
  ];
  return (
    <div className="hero-focus">
      {cells.map(([label, value]) => (
        <div key={label} className="hero-focus-cell">
          <span className="num strong">{value}</span>
          <span className="small muted">{label}</span>
        </div>
      ))}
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
function FormTile({ label, form: f, show, change }: { label: string; form: FormValue | null; show: (value: number) => string; change: (diff: number) => string }) {
  if (!f) return <Tile label={label} value="–" />;
  const { value, before, diff, real } = f;
  const size = diff == null ? "" : change(Math.abs(diff));
  return (
    <Tile
      label={label}
      value={
        <>
          {show(value)}
          {diff != null && Number(size) !== 0 && (
            <span
              className={`tile-change ${real ? (diff > 0 ? "good" : "bad") : "muted"}`}
              title={before ? `${show(before.value)} in your ${before.matches} matches before${real ? "" : ". Could be luck"}` : undefined}
            >
              {diff > 0 ? "+" : "\u2212"}
              {size}
            </span>
          )}
        </>
      }
    />
  );
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="tile">
      <span className="tile-value">{value}</span>
      <span className="tile-label">
        {label}
        {sub && <> · {sub}</>}
      </span>
    </div>
  );
}
