import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { z } from "zod";
import { Empty, ErrorNote, HeroIcon, Icon, ItemIcon, Note, PageHeader, Panel, ProfileButton, RankBadge, Skeleton, SteamButton, WinRate } from "../components/ui";
import {
  ApiCallError,
  apiGet,
  bulkMatchSchema,
  call,
  matchHistorySchema,
  matchMetadataSchema,
  mateStatsSchema,
  playerHeroStatsSchema,
  playerRankSchema,
  query,
  steamProfileSchema,
  type Hero,
  type MatchHistoryEntry,
} from "../lib/api";
import { heroByCodename, indexById, rankLabel, shopItems, useHeroById, useHeroes, useItems, useRanks } from "../lib/assets";
import { duration, errorText, teamName, timeAgo } from "../lib/format";
import { useLocalMatches } from "../lib/live";
import { rankHistory } from "../lib/rankHistory";
import { RankHistory } from "../components/RankHistory";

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
    queryFn: () =>
      apiGet(`/v1/players/steam-search${query({ search_query: search, limit: 10 })}`, z.array(steamProfileSchema)),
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
            <div style={{ padding: "4px 16px 10px" }}>
              <Skeleton rows={3} height={30} />
            </div>
          ) : results.error ? (
            <div style={{ padding: "4px 16px 10px" }}>
              <ErrorNote error={results.error} prefix="Search failed. " />
            </div>
          ) : results.data.length === 0 ? (
            <div style={{ padding: "0 16px" }}>
              <Empty>No players found. Try the exact Steam name, or paste a profile link.</Empty>
            </div>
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
                      <span className="inline strong">
                        {p.avatar ? <img className="hero-icon" src={p.avatar} alt="" /> : <span className="hero-icon" />}
                        {p.personaname ?? p.account_id}
                      </span>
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
          Your own profile shows up here once Statlock has found your account ID in console.log; start Deadlock once. Until then,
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
  source: "history" | "fresh" | "pending";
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
  const [refetchMsg, setRefetchMsg] = useState<string | null>(null);
  const [refetching, setRefetching] = useState(false);
  // A hero clicked under "Most played heroes": the matches show only that hero, with its stats.
  const [focusHero, setFocusHero] = useState<number | null>(null);

  const profile = useQuery({
    queryKey: ["steam-profile", accountId],
    queryFn: () => apiGet(`/v1/players/steam${query({ account_ids: accountId })}`, z.array(steamProfileSchema)),
  });
  const rank = useQuery({
    queryKey: ["rank", accountId],
    queryFn: () => apiGet(`/v1/players/${accountId}/rank`, playerRankSchema),
  });
  const history = useQuery({
    queryKey: ["match-history", accountId],
    queryFn: () => apiGet(`/v1/players/${accountId}/match-history`, z.array(matchHistorySchema)),
  });
  const heroStats = useQuery({
    queryKey: ["player-hero-stats", String(accountId)],
    queryFn: () => apiGet(`/v1/players/hero-stats${query({ account_ids: accountId })}`, z.array(playerHeroStatsSchema)),
  });
  const mates = useQuery({
    queryKey: ["mate-stats", accountId],
    queryFn: () => apiGet(`/v1/players/${accountId}/mate-stats`, z.array(mateStatsSchema)),
  });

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
          source: "pending",
        });
      }
    }
    return out.sort((a, b) => b.startTime - a.startTime);
  }, [history.data, fresh.data, missing, accountId, heroes.data]);

  const recent = rows.slice(0, 30);
  const listed = focusHero == null ? recent : rows.filter((r) => r.heroId === focusHero).slice(0, 30);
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

  const mateProfiles = useQuery({
    queryKey: ["steam-profile", topMates.map((m) => m.mate_id).join(",")],
    enabled: topMates.length > 0,
    queryFn: () =>
      apiGet(`/v1/players/steam${query({ account_ids: topMates.map((m) => m.mate_id).join(",") })}`, z.array(steamProfileSchema)),
  });
  const mateName = new Map((mateProfiles.data ?? []).map((p) => [p.account_id, p]));

  const steam = profile.data?.[0];
  const pendingCount = rows.filter((r) => r.source === "pending").length;

  const refresh = async () => {
    setRefetching(true);
    setRefetchMsg(null);
    try {
      const result = await call<{ historySynced: boolean; historyWaitMin: number | null }>("refresh_profile", { accountId });
      await Promise.all(
        [["steam-profile", accountId], ["rank", accountId], ["match-history", accountId], ["player-hero-stats", String(accountId)], ["mate-stats", accountId]].map(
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
            <span className="muted small">Rank after the last ranked match</span>
          </div>
        </div>
      </div>

      <div className="tiles">
        <Tile label={`Win rate, last ${decided.length}`} value={decided.length ? <WinRate rate={wins / decided.length} /> : "–"} />
        <Tile label="Avg KDA" value={avgKda != null ? avgKda.toFixed(2) : "–"} />
        <Tile label="Avg souls per minute" value={soulsPerMin != null ? Math.round(soulsPerMin).toLocaleString("en-US") : "–"} />
        <Tile
          label="Streak"
          value={streak ? <span className={streak.won ? "good" : "bad"}>{streak.n} {streak.won ? (streak.n === 1 ? "win" : "wins") : (streak.n === 1 ? "loss" : "losses")}</span> : "–"}
        />
        <Tile label="Matches" value={totalMatches ? totalMatches.toLocaleString("en-US") : "–"} sub={totalMatches ? <><WinRate rate={totalWins / totalMatches} digits={1} /> won</> : undefined} />
      </div>

      {decided.length > 0 && (
        <div className="row" style={{ gap: 10 }}>
          <span className="label">Form</span>
          <div className="form-strip" aria-label="Results of recent matches, newest first">
          {recent.map((r) => (
            <span key={r.matchId} className={`form-dot ${r.won == null ? "open" : r.won ? "win" : "loss"}`} title={`${r.won == null ? "pending" : r.won ? "Win" : "Loss"} · ${timeAgo(r.startTime)}`} />
          ))}
          </div>
          <span className="small muted">newest first</span>
        </div>
      )}

      {openMatch != null && <MatchDetail matchId={openMatch} heroById={heroById} highlight={accountId} onClose={() => setOpenMatch(null)} onSelect={onSelect} />}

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
          {(refetchMsg || (isOwn && pendingCount > 0)) && (
            <div className="stack tight" style={{ padding: "4px 16px 8px" }}>
              {refetchMsg && <Note>{refetchMsg}</Note>}
              {isOwn && pendingCount > 0 && (
                <Note>
              {pendingCount === 1 ? "1 match" : `${pendingCount} matches`} from your console.log {pendingCount === 1 ? "is" : "are"} not on
              deadlock-api.com yet. Statlock reports {pendingCount === 1 ? "it" : "them"} there; {pendingCount === 1 ? "it usually shows" : "they usually show"} up within a few minutes.
                </Note>
              )}
            </div>
          )}
          {history.isPending ? (
            <div style={{ padding: "4px 16px 10px" }}>
              <Skeleton rows={8} height={30} />
            </div>
          ) : history.error ? (
            <div style={{ padding: "4px 16px 10px" }}>
              <ErrorNote error={history.error} prefix="Match history could not be loaded. " />
            </div>
          ) : listed.length === 0 ? (
            <div style={{ padding: "0 16px" }}>
              <Empty>
                {focusHero == null
                  ? "No stored matches. The profile may be private or not tracked yet."
                  : "None of the stored matches is on this hero."}
              </Empty>
            </div>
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
                      title={m.source === "pending" ? "Not on deadlock-api.com yet" : "Show details"}
                    >
                      <td>
                        <span className="inline">
                          <HeroIcon hero={h} />
                          <span className="strong">{h?.name ?? "?"}</span>
                          {m.source !== "history" && <span className="tag">{m.source === "fresh" ? "new" : "from log"}</span>}
                        </span>
                      </td>
                      <td>
                        <span className={`result ${m.won == null ? "open" : m.won ? "win" : "loss"}`}>
                          {m.won == null ? "Processing" : m.won ? "Win" : "Loss"}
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
          {rankPoints.length > 1 && (
            <Panel title="Rank">
              <RankHistory points={rankPoints} ranks={ranks.data} heroById={heroById} />
            </Panel>
          )}
          <Panel title="Most played heroes" aside={<span>click one for its matches</span>} flush>
            {heroStats.isPending ? (
              <div style={{ padding: "4px 16px 10px" }}>
                <Skeleton rows={6} height={30} />
              </div>
            ) : heroStats.error ? (
              <div style={{ padding: "4px 16px 10px" }}>
                <ErrorNote error={heroStats.error} prefix="Hero stats could not be loaded. " />
              </div>
            ) : topHeroes.length === 0 ? (
              <div style={{ padding: "0 16px" }}>
                <Empty>No hero stats for this player yet.</Empty>
              </div>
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
                          <button type="button" className="link inline strong" aria-pressed={on} onClick={(e) => {
                            e.stopPropagation();
                            setFocusHero(on ? null : s.hero_id);
                          }}>
                            <HeroIcon hero={h} />
                            {h?.name ?? s.hero_id}
                          </button>
                        </td>
                        <td className="n">{s.matches_played}</td>
                        <td className="n">
                          <WinRate rate={s.wins / s.matches_played} digits={1} />
                        </td>
                        <td className="n">{((s.kills + s.assists) / Math.max(1, s.deaths)).toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Frequent teammates" flush>
            {mates.isPending ? (
              <div style={{ padding: "4px 16px 10px" }}>
                <Skeleton rows={4} height={30} />
              </div>
            ) : mates.error ? (
              <div style={{ padding: "4px 16px 10px" }}>
                <ErrorNote error={mates.error} prefix="Teammates could not be loaded. " />
              </div>
            ) : topMates.length === 0 ? (
              <div style={{ padding: "0 16px" }}>
                <Empty>Nobody with at least 3 matches together.</Empty>
              </div>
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
                        <WinRate rate={m.wins / m.matches_played} />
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
    ["KDA", ((stats.kills + stats.assists) / Math.max(1, stats.deaths)).toFixed(2)],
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
        Over all {games.toLocaleString("en-US")} {games === 1 ? "match" : "matches"} on this hero
      </span>
    </div>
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

/** Scoreboard of one match: both teams with K/D/A, souls and final items. */
function MatchDetail({
  matchId,
  heroById,
  highlight,
  onClose,
  onSelect,
}: {
  matchId: number;
  heroById: Map<number, Hero>;
  highlight: number;
  onClose: () => void;
  onSelect: (id: number) => void;
}) {
  const items = useItems();
  const itemById = useMemo(() => indexById(shopItems(items.data)), [items.data]);
  const meta = useQuery({
    queryKey: ["match-metadata", matchId],
    // Without the Steam fallback: opening a match must not use the API's scarce Steam budget.
    queryFn: () => apiGet(`/v1/matches/${matchId}/metadata${query({ disable_steam: "true" })}`, matchMetadataSchema),
    staleTime: Infinity,
  });
  const players = meta.data?.match_info.players ?? [];
  const names = useQuery({
    queryKey: ["steam-profile", players.map((p) => p.account_id).sort().join(",")],
    enabled: players.length > 0,
    queryFn: () =>
      apiGet(`/v1/players/steam${query({ account_ids: players.map((p) => p.account_id).join(",") })}`, z.array(steamProfileSchema)),
  });
  const nameOf = new Map((names.data ?? []).map((p) => [p.account_id, p.personaname ?? null]));
  const info = meta.data?.match_info;

  const finalItems = (list: { item_id: number; sold_time_s?: number | null }[] | null | undefined) =>
    (list ?? []).filter((i) => !i.sold_time_s && itemById.has(i.item_id)).map((i) => i.item_id);

  return (
    <Panel
      title={
        <>
          Match <span className="num">{matchId}</span>
          {info && (
            <span className="muted small num" style={{ fontWeight: 400 }}>
              {duration(info.duration_s)} · {timeAgo(info.start_time)}
            </span>
          )}
        </>
      }
      aside={
        <button className="btn ghost tiny" type="button" onClick={onClose}>
          <Icon name="close" size={13} />
          Close
        </button>
      }
    >
      {meta.isPending ? (
        <Skeleton rows={6} height={40} />
      ) : meta.error ? (
        <ErrorNote error={meta.error} prefix="Details not available. " />
      ) : (
        <div className="grid-even">
          {[0, 1].map((team) => (
            <div key={team} className={`team team-t${team} scoreboard-team`}>
              <div className="team-head">
                <h2>{teamName(team)}</h2>
                <span className={`result ${info?.winning_team === team ? "win" : "loss"}`}>{info?.winning_team === team ? "Win" : "Loss"}</span>
              </div>
              {players
                .filter((p) => p.team === team)
                .sort((a, b) => b.net_worth - a.net_worth)
                .map((p) => (
                  <div key={p.account_id} className={`scoreboard-row${p.account_id === highlight ? " me" : ""}`}>
                    <HeroIcon hero={heroById.get(p.hero_id)} size={32} />
                    <div style={{ minWidth: 0 }}>
                      <button type="button" className="link name" onClick={() => onSelect(p.account_id)}>
                        {nameOf.get(p.account_id) ?? `Account ${p.account_id}`}
                      </button>
                      <div className="row" style={{ gap: 2, marginTop: 2 }}>
                        {finalItems(p.items).slice(0, 16).map((id, i) => (
                          <ItemIcon key={`${i}-${id}`} item={itemById.get(id)} size={20} />
                        ))}
                      </div>
                    </div>
                    <span className="num small">{p.kills}/{p.deaths}/{p.assists}</span>
                    <span className="num small muted" style={{ textAlign: "right" }}>{(p.net_worth / 1000).toFixed(1)}k</span>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
