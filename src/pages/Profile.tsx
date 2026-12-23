import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { z } from "zod";
import { Empty, ErrorNote, HeroIcon, Icon, Note, PageHeader, Panel, ProfileButton, RankBadge, Skeleton, SteamButton, WinRate } from "../components/ui";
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
import { heroByCodename, rankLabel, useHeroById, useHeroes, useRanks } from "../lib/assets";
import { count, duration, errorText, kda, timeAgo } from "../lib/format";
import {
  mateStatsKey,
  playerHeroStatsKey,
  steamProfilesKey,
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
  inMode,
  insights,
  modeOfHistory,
  modeOfName,
  rankProgress,
  sessionSlots,
  sessions,
  type MatchModeKind,
  type ModeId,
} from "../lib/profileStats";
import { InsightList, ModeTabs, RankBenchmark, RankPoints, SessionPanel, isEternus, useRankedSeason } from "../components/ProfileExtras";
import { rankHistory } from "../lib/rankHistory";
import { RankHistory } from "../components/RankHistory";
import { MatchDetail } from "../components/MatchDetail";

const STEAM_ID64_BASE = 76561197960265728n;

/** Accepts an account id, a SteamID64, or a profile URL that contains one. */
function parseAccountId(text: string): number | null {
  const digits = text.match(/\d{5,20}/)?.[0];
  if (!digits) return null;
  const n = BigInt(digits);
  if (n > STEAM_ID64_BASE) return Number(n - STEAM_ID64_BASE);
  return n < 4294967296n ? Number(n) : null;
}

type Props = {
  accountId: number | null;
  onSelect: (id: number) => void;
  ownAccountId: number | null;
};

export function ProfilePage({ accountId, onSelect, ownAccountId }: Props) {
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
      <PageHeader title="Profile" subtitle="Search players by Steam name, or paste an account ID, SteamID64 or profile link." />
      <form className="row" onSubmit={submit}>
        <div className="search">
          <Icon name="search" size={16} />
          <input
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Steam name, account ID or profile link"
            aria-label="Search players"
          />
        </div>
        <button className="btn primary" type="submit" disabled={!text.trim()}>
          Search
        </button>
        {ownAccountId != null && shown !== ownAccountId && (
          <button className="btn" type="button" onClick={() => onSelect(ownAccountId)}>My profile</button>
        )}
      </form>

      {search && (
        <Panel title={`Players matching “${search}”`} flush>
          {results.isPending ? (
            <Skeleton rows={3} height={30} />
          ) : results.error ? (
            <ErrorNote error={results.error} prefix="Search failed. " />
          ) : results.data.length === 0 ? (
            <Empty>No players found. Try the exact Steam name, or paste a profile link.</Empty>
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
        <PlayerProfile key={shown} accountId={shown} isOwn={shown === ownAccountId} onSelect={onSelect} />
      ) : (
        <Note>
          Your own profile shows up here once Deadlock Stats has found your account ID in console.log; start Deadlock once. Until then,
          search above.
        </Note>
      )}
    </>
  );
}

/** One line of the match list, from the API history or from the local log. */
type MatchRow = {
  matchId: number;
  heroId: number | null;
  startTime: number;
  durationS: number | null;
  won: boolean | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  netWorth: number | null;
  mode: MatchModeKind | null;
  source: "history" | "fresh" | "pending";
  /** Local matches only: how often Deadlock Stats has reported it, and when it ended. */
  reports?: number;
  endedAt?: number;
};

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

function PlayerProfile({ accountId, isOwn, onSelect }: { accountId: number; isOwn: boolean; onSelect: (id: number) => void }) {
  const heroes = useHeroes();
  const ranks = useRanks();
  const heroById = useHeroById();
  const queryClient = useQueryClient();
  const localMatches = useLocalMatches();
  const [openMatch, setOpenMatch] = useState<number | null>(null);
  /** Closes the match detail and puts focus back on the row that opened it. */
  const closeMatch = useCallback(() => {
    setOpenMatch((id) => {
      if (id != null) window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-match="${id}"]`)?.focus());
      return null;
    });
  }, []);
  const [refetchMsg, setRefetchMsg] = useState<string | null>(null);
  const [refetching, setRefetching] = useState(false);
  // A hero clicked under "Most played heroes": the matches show only that hero, with its stats.
  const [focusHero, setFocusHero] = useState<number | null>(null);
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
  const recent = modeRows.slice(0, 30);
  const listed = focusHero == null ? recent : modeRows.filter((r) => r.heroId === focusHero).slice(0, 30);
  const playSessions = useMemo(() => sessions(modeRows), [modeRows]);
  const slots = useMemo(() => sessionSlots(playSessions), [playSessions]);
  const session = currentSession(playSessions, Date.now() / 1000);
  const notes = useMemo(
    () => insights(modeRows, (heroStats.data ?? []).map((h) => ({ heroId: h.hero_id, matches: h.matches_played, wins: h.wins })), slots),
    [modeRows, heroStats.data, slots],
  );
  const points = rankProgress(rank.data?.badge, rank.data?.last_match, season.data?.subrankPoints, season.data?.winGrant ?? 350);
  const focusStats = focusHero == null ? undefined : (heroStats.data ?? []).find((s) => s.hero_id === focusHero);
  const rankPoints = useMemo(() => rankHistory(history.data ?? []), [history.data]);
  const decided = recent.filter((r) => r.won != null);
  const scored = recent.filter((r) => r.kills != null);
  const sum = (f: (r: MatchRow) => number) => scored.reduce((acc, r) => acc + f(r), 0);
  const wins = decided.filter((r) => r.won).length;
  const avgKda = scored.length ? (sum((r) => (r.kills ?? 0) + (r.assists ?? 0)) / Math.max(1, sum((r) => r.deaths ?? 0))) : null;
  const timed = scored.filter((r) => r.durationS && r.netWorth != null);
  const soulsPerMin = timed.length
    ? timed.reduce((acc, r) => acc + (r.netWorth ?? 0) / ((r.durationS ?? 1) / 60), 0) / timed.length
    : null;
  const streak = (() => {
    const first = decided[0]?.won;
    if (first == null) return null;
    let n = 0;
    for (const r of decided) {
      if (r.won !== first) break;
      n++;
    }
    return { won: first, n };
  })();
  const totalMatches = (heroStats.data ?? []).reduce((a, s) => a + s.matches_played, 0);
  const totalWins = (heroStats.data ?? []).reduce((a, s) => a + s.wins, 0);
  const topHeroes = (heroStats.data ?? []).slice().sort((a, b) => b.matches_played - a.matches_played).slice(0, 10);
  const topMates = (mates.data ?? []).filter((m) => m.matches_played >= 3).sort((a, b) => b.matches_played - a.matches_played).slice(0, 6);

  const mateProfiles = useSteamProfiles(topMates.map((m) => m.mate_id));
  const mateName = new Map((mateProfiles.data ?? []).map((p) => [p.account_id, p]));

  const steam = profile.data?.[0];
  const pending = rows.filter((r) => r.source === "pending");

  const refresh = async () => {
    setRefetching(true);
    setRefetchMsg(null);
    try {
      const result = await call<{ historySynced: boolean; historyWaitMin: number | null }>("refresh_profile", { accountId });
      await Promise.all(
        [steamProfilesKey([accountId]), ["rank", accountId], ["match-history", accountId], playerHeroStatsKey([accountId]), mateStatsKey(accountId)].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
      setRefetchMsg(
        result.historySynced
          ? "Profile refreshed. Steam name, avatar, rank and match history are up to date."
          : `Profile refreshed. The match history was synced with Steam recently; it can sync again in ${result.historyWaitMin ?? 60} min.`,
      );
    } catch (e) {
      setRefetchMsg(errorText(e));
    } finally {
      setRefetching(false);
    }
  };

  return (
    <div className="stack">
      <div className="card profile-head">
        {steam?.avatarmedium ? <img className="avatar" src={steam.avatarmedium} alt="" /> : <span className="avatar" />}
        <div className="stack tight" style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <div className="row nowrap" style={{ gap: 8, minWidth: 0 }}>
            <h1 className="ellipsis">{steam?.personaname ?? `Account ${accountId}`}</h1>
            {isOwn && <span className="tag accent">You</span>}
          </div>
          <span className="muted small num">
            Account ID {accountId}
            {steam?.countrycode ? ` · ${steam.countrycode}` : ""}
          </span>
          <div className="row" style={{ gap: 6 }}>
            <SteamButton accountId={accountId} label="Open Steam profile" />
            <button
              className="btn tiny"
              type="button"
              disabled={refetching}
              onClick={refresh}
              title="Loads Steam name, avatar, rank and stats again, and syncs the match history with Steam (once per hour)"
            >
              <Icon name="refresh" size={13} />
              {refetching ? "Refreshing …" : "Refresh"}
            </button>
          </div>
        </div>
        <div className="profile-rank">
          <RankBadge ranks={ranks.data} badge={rank.data?.badge} size={52} />
          <div>
            <div className="strong" style={{ fontSize: "var(--fs-lg)" }}>{rank.isPending ? "…" : rankLabel(ranks.data, rank.data?.badge)}</div>
            <span className="muted small">
              {rank.data?.badge
                ? isEternus(rank.data.badge)
                  ? "after the last ranked match · Eternus subranks go by percentile"
                  : "after the last ranked match"
                : "no ranked match yet"}
            </span>
            {points && rank.data?.badge && <RankPoints progress={points} badge={rank.data.badge} ranks={ranks.data} />}
          </div>
        </div>
      </div>

      <div className="row" style={{ justifyContent: "space-between", gap: 10 }}>
        <ModeTabs modes={MODES} value={mode} onChange={(id) => { setMode(id); setFocusHero(null); }} />
        {mode !== "all" && <span className="small muted">Matches, heroes and teammates show {modeFilter.label} only.</span>}
      </div>

      <div className="tiles">
        <Tile
          label={`Win rate, last ${decided.length} ${decided.length === 1 ? "match" : "matches"}`}
          value={decided.length ? <WinRate rate={wins / decided.length} /> : "–"}
        />
        <Tile label="Avg KDA" value={avgKda != null ? avgKda.toFixed(2) : "–"} />
        <Tile label="Avg souls per minute" value={soulsPerMin != null ? count(Math.round(soulsPerMin)) : "–"} />
        <Tile
          label="Streak"
          value={streak ? <span className={streak.won ? "good" : "bad"}>{streak.n} {streak.won ? (streak.n === 1 ? "win" : "wins") : (streak.n === 1 ? "loss" : "losses")}</span> : "–"}
        />
        <Tile
          label={mode === "all" ? "Matches, all time" : `${modeFilter.label} matches, all time`}
          value={totalMatches ? count(totalMatches) : "–"}
          sub={totalMatches ? <><WinRate rate={totalWins / totalMatches} digits={1} /> won</> : undefined}
        />
      </div>

      {decided.length > 0 && (
        <div className="row" style={{ gap: 10 }}>
          <span className="label">Form</span>
          <div className="form-strip" role="img" aria-label={`Last ${decided.length} matches: ${wins} wins, ${decided.length - wins} losses, newest first`}>
          {recent.map((r) => (
            <span key={r.matchId} className={`form-dot ${r.won == null ? "open" : r.won ? "win" : "loss"}`} title={`${r.won == null ? "pending" : r.won ? "Win" : "Loss"} · ${timeAgo(r.startTime)}`} />
          ))}
          </div>
          <span className="small num">
            <span className="good">{wins}W</span> <span className="bad">{decided.length - wins}L</span>
          </span>
          <span className="small muted">newest first</span>
        </div>
      )}

      <InsightList items={notes} heroById={heroById} />

      {openMatch != null && <MatchDetail key={openMatch} matchId={openMatch} heroById={heroById} highlight={accountId} onClose={closeMatch} onSelect={onSelect} />}

      <div className="grid-2 profile-grid">
        <Panel
          title={focusHero == null ? "Recent matches" : `Recent matches on ${heroById.get(focusHero)?.name ?? "this hero"}`}
          aside={
            focusHero != null && (
              <button className="btn ghost tiny" type="button" onClick={() => setFocusHero(null)}>
                All heroes
              </button>
            )
          }
          flush
        >
          {focusStats && <HeroFocus stats={focusStats} />}
          {(refetchMsg || (isOwn && pending.length > 0)) && (
            <div className="stack tight" style={{ padding: "4px 16px 8px" }}>
              {refetchMsg && <Note plain>{refetchMsg}</Note>}
              {isOwn && pending.length > 0 && <Note plain>{pendingText(pending, settings?.reportMatches ?? true)}</Note>}
            </div>
          )}
          {history.isPending ? (
            <Skeleton rows={8} height={30} />
          ) : history.error ? (
            <ErrorNote error={history.error} prefix="Match history could not be loaded. " />
          ) : listed.length === 0 ? (
            <Empty>
              {focusHero == null
                ? "No stored matches. The profile may be private or not tracked yet."
                : "None of the stored matches is on this hero."}
            </Empty>
          ) : (
            <table className="table-tight">
              <thead>
                <tr>
                  <th>Hero</th>
                  <th>Result</th>
                  <th className="n">K/D/A</th>
                  <th className="n">Souls</th>
                  <th className="n">Duration</th>
                  <th className="n">When</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((m) => {
                  const h = m.heroId != null ? heroById.get(m.heroId) : undefined;
                  return (
                    <tr
                      key={m.matchId}
                      className={`${m.source === "pending" ? "" : "clickable"}${openMatch === m.matchId ? " selected" : ""}`}
                      onClick={() => m.source !== "pending" && setOpenMatch(m.matchId)}
                      title={m.source === "pending" ? pendingTitle(m) : "Show details"}
                    >
                      <td>
                        <span className="inline">
                          {m.source === "pending" ? (
                            <>
                              <HeroIcon hero={h} />
                              <span className="strong">{h?.name ?? "Unknown hero"}</span>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="link inline strong"
                              data-match={m.matchId}
                              aria-expanded={openMatch === m.matchId}
                            >
                              <HeroIcon hero={h} />
                              {h?.name ?? "?"}
                            </button>
                          )}
                          {m.source !== "history" && <span className="tag">{m.source === "fresh" ? "new" : "from log"}</span>}
                        </span>
                      </td>
                      <td>
                        <span className={`result ${m.won == null ? "open" : m.won ? "win" : "loss"}`}>
                          {m.won == null ? (Date.now() / 1000 - (m.endedAt ?? m.startTime) > DAY_S ? "No data" : "Processing") : m.won ? "Win" : "Loss"}
                        </span>
                      </td>
                      <td className="n">{m.kills != null ? `${m.kills}/${m.deaths}/${m.assists}` : "–"}</td>
                      <td className="n">{m.netWorth != null ? `${(m.netWorth / 1000).toFixed(1)}k` : "–"}</td>
                      <td className="n">{m.durationS ? duration(m.durationS) : "–"}</td>
                      <td className="n muted">{timeAgo(m.startTime)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>

        <div className="profile-side">
          {rankPoints.length > 1 && (mode === "all" || mode === "ranked") && (
            <Panel title="Rank">
              <RankHistory points={rankPoints} ranks={ranks.data} heroById={heroById} />
            </Panel>
          )}
          <Panel title="Sessions">
            <SessionPanel slots={slots} current={session} />
          </Panel>
          <Panel title="Against your rank" aside={<span>typical match</span>}>
            <RankBenchmark accountId={accountId} badge={rank.data?.badge} ranks={ranks.data} />
          </Panel>
          <Panel title="Most played heroes" aside={<span>click one for its matches</span>} flush>
            {heroStats.isPending ? (
              <Skeleton rows={6} height={30} />
            ) : heroStats.error ? (
              <ErrorNote error={heroStats.error} prefix="Hero stats could not be loaded. " />
            ) : topHeroes.length === 0 ? (
              <Empty>No hero stats for this player yet.</Empty>
            ) : (
              <table>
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
                    const on = focusHero === s.hero_id;
                    return (
                      <tr key={s.hero_id} className={`clickable${on ? " selected" : ""}`} onClick={() => setFocusHero(on ? null : s.hero_id)}>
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

          <Panel title="Frequent teammates" flush>
            {mates.isPending ? (
              <Skeleton rows={4} height={30} />
            ) : mates.error ? (
              <ErrorNote error={mates.error} prefix="Teammates could not be loaded. " />
            ) : topMates.length === 0 ? (
              <Empty>Nobody with at least 3 matches together.</Empty>
            ) : (
              <div>
                {topMates.map((m) => {
                  const p = mateName.get(m.mate_id);
                  return (
                    <div key={m.mate_id} className="mate-row">
                      <span className="inline" style={{ minWidth: 0 }}>
                        {p?.avatar ? <img className="hero-icon" src={p.avatar} alt="" /> : <span className="hero-icon" />}
                        <span className="ellipsis strong">{p?.personaname ?? `Account ${m.mate_id}`}</span>
                      </span>
                      <span className="row nowrap small" style={{ gap: 8 }}>
                        <span className="muted num">{m.matches_played}×</span>
                        <WinRate rate={m.wins / m.matches_played} games={m.matches_played} />
                        <ProfileButton onClick={() => onSelect(m.mate_id)} />
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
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
      <span className="small muted hero-focus-note num">
        Over all {count(games)} {games === 1 ? "match" : "matches"} on this hero
      </span>
    </div>
  );
}

/** Why matches from the log are not listed with results yet, and what happens next. */
function pendingText(pending: MatchRow[], reporting: boolean): string {
  const n = pending.length;
  const these = n === 1 ? "1 match" : `${n} matches`;
  const now = Date.now() / 1000;
  const oldestEnd = Math.min(...pending.map((m) => m.endedAt ?? now));
  const hours = (now - oldestEnd) / 3600;
  if (!reporting) {
    return `${these} from your console.log ${n === 1 ? "is" : "are"} not on deadlock-api.com yet. Deadlock Stats does not report matches (Settings → Report matches), so ${n === 1 ? "it shows" : "they show"} up only once Valve's data reaches the API, which can take hours.`;
  }
  if (hours < 1) {
    return `${these} from your console.log ${n === 1 ? "is" : "are"} not on deadlock-api.com yet. Deadlock Stats reports ${n === 1 ? "it" : "them"} there; ${n === 1 ? "it usually shows" : "they usually show"} up within a few minutes.`;
  }
  return `${these} from your console.log ${n === 1 ? "is" : "are"} still missing after ${hours < 24 ? `${Math.floor(hours)} h` : `${Math.floor(hours / 24)} d`}. Deadlock Stats keeps reporting ${n === 1 ? "it" : "them"}, but deadlock-api.com can only store a match once Valve hands out its data, and for some matches it never does.`;
}

/** After a day without data a match is no longer being processed: Valve rarely hands it out later. */
const DAY_S = 24 * 60 * 60;

function pendingTitle(m: MatchRow): string {
  const tries = m.reports ?? 0;
  return tries ? `Not on deadlock-api.com yet · reported ${tries} ${tries === 1 ? "time" : "times"}` : "Not on deadlock-api.com yet";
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
