import { useMemo } from "react";
import { FEW_GAMES, HeroIcon, HeroPortrait, Icon, ProfileButton, RankBadge, SteamButton, WinRate } from "../components/ui";
import { call, type GameState, type LiveRoster, type PlayerHeroStats, type RosterPlayer } from "../lib/api";
import { rankLabel, useHeroById, useRanks } from "../lib/assets";
import { errorText, kda, wilsonLower } from "../lib/format";
import { useHistoryWith, useRosterStats } from "../lib/live";
import { rosterTeams } from "../lib/roster";

type Props = {
  game: GameState;
  live: LiveRoster | null;
  onOpenProfile?: (accountId: number) => void;
  compact?: boolean;
  /** Folds the own team away below the enemies (the Live page shows the enemies first). */
  foldOwn?: boolean;
};

type PlayerView = RosterPlayer & {
  badge: number | null;
  onHero: PlayerHeroStats | undefined;
  total: { matches: number; wins: number };
  main: PlayerHeroStats | undefined;
  withMe: { matches: number; wins: number } | null;
  againstMe: { matches: number; wins: number } | null;
  /** Their hero is known, their stats are loaded, and there is no match on it. */
  newOnHero: boolean;
};

export function RosterStatus({ live, expected }: { live: LiveRoster | null; expected: number }) {
  const count = live?.roster?.players.length ?? 0;
  if (live?.roster?.complete) return null;
  let text: string;
  const allFromGame = count >= expected && live?.roster?.source === "Hud";
  if (allFromGame) text = live?.error ? "All players read from the game. Heroes are missing: the live broadcast did not start." : "All players read from the game. Their heroes follow with the live broadcast.";
  else if (live?.loading) text = count ? `Only ${count} of ${expected} players known, still loading …` : "Loading players from the live broadcast …";
  else if (live?.error && !count) text = `Players not available${live.nextRetryS != null ? " yet" : ""}: ${errorText(live.error)}`;
  else if (live && live.attempts > 0 && live.nextRetryS == null) text = `${count ? `Only ${count} of ${expected} players known.` : "No players from the live broadcast."} Deadlock Stats stopped after ${live.attempts} ${live.attempts === 1 ? "try" : "tries"}.`;
  else if (count && live?.roster?.source === "Hud") text = `Only ${count} of ${expected} players read from the game so far.`;
  else if (count) text = `Only ${count} of ${expected} players known. The broadcast starts with a delay.`;
  else text = "Waiting for the live broadcast …";
  const failed = !!live?.error && !count;
  return (
    <div className={`note ${failed ? "error" : "info"}`} role="status">
      <Icon name={failed ? "alert" : "info"} size={15} />
      <span style={{ flex: 1 }}>
        {text}
        {live?.nextRetryS != null && !live.loading && <span className="muted"> Next try in ~{live.nextRetryS} s.</span>}
        {live?.error && !count && live.nextRetryS == null && !live.loading && <span className="muted"> Deadlock Stats stopped trying.</span>}
      </span>
      {!live?.loading && (
        <button className="btn tiny" type="button" onClick={() => call("refresh_live_roster").catch(() => {})}>
          <Icon name="refresh" size={13} />
          Load now
        </button>
      )}
    </div>
  );
}

/** Every player in the roster with rank, hero stats and shared history. */
function useRosterViews(game: GameState, live: LiveRoster | null) {
  const own = game.localAccountId;
  // Memoised, so the player views below are only rebuilt when the roster or its stats change.
  const { players, myTeam, order } = useMemo(() => rosterTeams(live, own), [live, own]);
  const { ranks: playerRanks, heroStats, names } = useRosterStats(players.map((p) => p.accountId));
  const history = useHistoryWith(own);

  const views: PlayerView[] = useMemo(() => {
    const badgeOf = new Map((playerRanks.data ?? []).map((r) => [r.account_id, r.badge ?? null]));
    const mates = new Map((history.mates.data ?? []).map((m) => [m.mate_id, m]));
    const enemies = new Map((history.enemies.data ?? []).map((m) => [m.enemy_id, m]));
    const steamName = new Map((names.data ?? []).map((n) => [n.account_id, n.personaname ?? null]));
    const statsOf = new Map<number, PlayerHeroStats[]>();
    for (const s of heroStats.data ?? []) {
      const list = statsOf.get(s.account_id);
      if (list) list.push(s);
      else statsOf.set(s.account_id, [s]);
    }
    return players.map((p) => {
      const all = statsOf.get(p.accountId) ?? [];
      const total = all.reduce((acc, s) => ({ matches: acc.matches + s.matches_played, wins: acc.wins + s.wins }), { matches: 0, wins: 0 });
      const mate = p.accountId !== own ? mates.get(p.accountId) : undefined;
      const enemy = p.accountId !== own ? enemies.get(p.accountId) : undefined;
      const onHero = all.find((s) => s.hero_id === p.heroId);
      return {
        ...p,
        name: p.name ?? steamName.get(p.accountId) ?? null,
        badge: badgeOf.get(p.accountId) ?? null,
        onHero,
        newOnHero: p.heroId > 0 && heroStats.data != null && !onHero,
        total,
        main: all.slice().sort((a, b) => b.matches_played - a.matches_played)[0],
        withMe: mate ? { matches: mate.matches_played, wins: mate.wins } : null,
        againstMe: enemy ? { matches: enemy.matches_played, wins: enemy.wins } : null,
      };
    });
  }, [players, playerRanks.data, heroStats.data, names.data, history.mates.data, history.enemies.data, own]);
  return { own, myTeam, order, views };
}

/**
 * How dangerous an enemy is on the hero they play: the lower bound of their win rate on it,
 * so 60% over 200 games outranks 80% over 5. A player with no games on it sits at 45%.
 */
function threat(p: PlayerView): number {
  const s = p.onHero;
  return s && s.matches_played > 0 ? wilsonLower(s.wins, s.matches_played) : 0.45;
}

/**
 * The enemy team at a glance, most dangerous first: one ruled column per enemy with their
 * hero, rank and win rate on that hero. The answer to "who do I watch out for" in one look.
 */
export function EnemyLedger({ game, live, onOpenProfile }: { game: GameState; live: LiveRoster | null; onOpenProfile?: (accountId: number) => void }) {
  const { myTeam, views } = useRosterViews(game, live);
  const rankAssets = useRanks();
  const heroById = useHeroById();
  const enemies = useMemo(
    () => (myTeam == null ? [] : views.filter((p) => p.team !== myTeam).sort((a, b) => threat(b) - threat(a))),
    [views, myTeam],
  );
  if (enemies.length === 0) return null;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Enemies, most dangerous first</h2>
        <span className="card-aside">by win rate on their hero, weighted by games</span>
      </div>
      <ol className="ledger" aria-label="Enemy players, most dangerous first">
        {enemies.map((p) => {
          const hero = heroById.get(p.heroId);
          const games = p.onHero?.matches_played ?? 0;
          const strong = games >= 30 && threat(p) >= 0.5;
          const mainHero = p.main && p.main.hero_id !== p.heroId ? heroById.get(p.main.hero_id) : undefined;
          const body = (
            <>
              <HeroPortrait hero={hero} height={64} />
              <span className="ledger-hero">{hero?.name ?? "Unknown hero"}</span>
              <span className="ledger-player ellipsis">{p.name ?? "Unknown player"}</span>
              <span className="ledger-wr">{p.onHero ? <WinRate rate={p.onHero.wins / games} tone={false} games={games} /> : <span className="muted">–</span>}</span>
              <span className="stat-label num">{games ? `${games} ${games === 1 ? "game" : "games"} on hero` : p.newOnHero ? "first game on hero" : "on hero"}</span>
              <span className="ledger-rank-badge">
                <RankBadge ranks={rankAssets.data} badge={p.badge} size={20} label />
              </span>
              <span className="ledger-tags">
                {strong && <span className="tag danger">Strong on hero</span>}
                {(p.newOnHero || (games > 0 && games < FEW_GAMES)) && <span className="tag">New on hero</span>}
                {mainHero && (
                  <span className="tag" title={`Plays ${mainHero.name} most`}>
                    main <HeroIcon hero={mainHero} size={14} />
                  </span>
                )}
                {p.againstMe && <span className="tag">{p.againstMe.matches}× vs you</span>}
              </span>
            </>
          );
          return (
            <li key={p.accountId} className={strong ? "ledger-cell danger" : "ledger-cell"}>
              {onOpenProfile ? (
                <button type="button" className="ledger-open" onClick={() => onOpenProfile(p.accountId)} title="Open profile">
                  {body}
                </button>
              ) : (
                <div className="ledger-open">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function RosterView({ game, live, onOpenProfile, compact, foldOwn }: Props) {
  const { own, myTeam, order, views } = useRosterViews(game, live);
  const rankAssets = useRanks();
  const heroById = useHeroById();

  if (views.length === 0) return null;

  const teamAverage = (team: PlayerView[]) => {
    const badges = team.map((p) => p.badge).filter((b): b is number => b != null && b > 0);
    const avgBadge = badges.length ? Math.round(badges.reduce((a, b) => a + b, 0) / badges.length) : null;
    // Every game counts once, so two lost games of a newcomer do not drag the whole team down.
    const games = team.reduce((a, p) => a + (p.onHero?.matches_played ?? 0), 0);
    const wins = team.reduce((a, p) => a + (p.onHero?.wins ?? 0), 0);
    return { avgBadge, wr: games ? wins / games : null, games };
  };

  const known = (p: PlayerView) => {
    const tags: string[] = [];
    if (p.withMe) tags.push(`${p.withMe.matches}× with you`);
    if (p.againstMe) tags.push(`${p.againstMe.matches}× against you`);
    return tags.length ? <span className="tag" title="From your match history">{tags.join(" · ")}</span> : null;
  };

  const fullRow = (p: PlayerView) => {
    const hero = heroById.get(p.heroId);
    const mainHero = p.main && p.main.hero_id !== p.heroId ? heroById.get(p.main.hero_id) : undefined;
    const isMe = p.accountId === own;
    return (
      <div key={p.accountId} className={`player-row${isMe ? " me" : ""}`}>
        <HeroPortrait hero={hero} height={56} />
        <div className="player-main">
          <div className="row nowrap" style={{ gap: 6, minWidth: 0 }}>
            {onOpenProfile ? (
              <button type="button" className="link name" onClick={() => onOpenProfile(p.accountId)} title="Open profile">
                {p.name ?? `Account ${p.accountId}`}
              </button>
            ) : (
              <span className="name">{p.name ?? `Account ${p.accountId}`}</span>
            )}
            {isMe && <span className="tag accent">You</span>}
            {known(p)}
          </div>
          <div className="small muted inline">
            {hero?.name ?? "Unknown hero"}
            {mainHero && p.main && (
              <>
                <span>· main</span> <HeroIcon hero={mainHero} size={16} /> <span className="num">{p.main.matches_played}</span>
              </>
            )}
          </div>
        </div>
        <div className="rank-cell">
          <RankBadge ranks={rankAssets.data} badge={p.badge} size={34} />
          <span className="stat-label">{rankLabel(rankAssets.data, p.badge)}</span>
        </div>
        <div className="stat">
          <span className="stat-value">{p.onHero ? <WinRate rate={p.onHero.wins / p.onHero.matches_played} games={p.onHero.matches_played} /> : <span className="muted">{p.newOnHero ? "new" : "–"}</span>}</span>
          <span className="stat-label">{p.onHero ? `${p.onHero.matches_played} on hero` : "on hero"}</span>
        </div>
        <div className="stat">
          <span className="stat-value">{p.onHero ? kda(p.onHero, 1) : "–"}</span>
          <span className="stat-label">KDA</span>
        </div>
        <div className="stat total">
          <span className="stat-value">{p.total.matches ? <WinRate rate={p.total.wins / p.total.matches} games={p.total.matches} /> : "–"}</span>
          <span className="stat-label">{p.total.matches ? `${p.total.matches} total` : "total"}</span>
        </div>
        <div className="player-actions">
          {onOpenProfile && <ProfileButton onClick={() => onOpenProfile(p.accountId)} />}
          <SteamButton accountId={p.accountId} />
        </div>
      </div>
    );
  };

  /** One line per player for the overlay; what does not fit is in the tooltip. */
  const anyRank = views.some((p) => p.badge);
  const compactRow = (p: PlayerView) => {
    const hero = heroById.get(p.heroId);
    const name = p.name ?? `Account ${p.accountId}`;
    const games = p.onHero?.matches_played ?? 0;
    const facts = [
      `${name}, ${hero?.name ?? "unknown hero"}`,
      p.onHero ? `${games} ${games === 1 ? "game" : "games"} on this hero, KDA ${kda(p.onHero, 1)}` : p.newOnHero ? "First game on this hero" : null,
      p.withMe && `${p.withMe.matches}× with you`,
      p.againstMe && `${p.againstMe.matches}× against you`,
    ];
    return (
      <div key={p.accountId} className={`player-compact${p.accountId === own ? " me" : ""}`} title={facts.filter(Boolean).join("\n")}>
        <HeroIcon hero={hero} size={22} />
        {anyRank && (
          <span className="compact-rank">
            <RankBadge ranks={rankAssets.data} badge={p.badge} size={20} />
          </span>
        )}
        <span className="name">{name}</span>
        {p.onHero ? (
          <>
            <span className="num muted">{games}×</span>
            <span className="compact-rate">
              <WinRate rate={p.onHero.wins / games} games={games} />
            </span>
          </>
        ) : (
          p.newOnHero && <span className="muted">new</span>
        )}
      </div>
    );
  };

  // Enemies first when the own team folds away below them.
  const teams = foldOwn && myTeam != null ? order.slice().reverse() : order;
  return (
    <div className={compact ? "teams compact" : "teams"}>
      {teams.map((team) => {
        const members = views.filter((p) => p.team === team);
        const avg = teamAverage(members);
        const title = myTeam == null ? `Team ${team + 1}` : team === myTeam ? "Your team" : "Enemy team";
        const head = (
          <>
            <h2>{title}</h2>
            <span className="team-avg">
              {avg.avgBadge != null && (
                <>
                  avg <RankBadge ranks={rankAssets.data} badge={avg.avgBadge} size={compact ? 18 : 22} label={!compact} />
                </>
              )}
              {!compact && avg.wr != null && (
                <>
                  {avg.avgBadge != null && "·"} on their heroes <WinRate rate={avg.wr} games={avg.games} />
                </>
              )}
            </span>
          </>
        );
        if (foldOwn && team === myTeam)
          return (
            <details key={team} className={`card team team-t${team}`}>
              <summary className="team-head">{head}</summary>
              {members.map(fullRow)}
            </details>
          );
        return (
          <div key={team} className={`${compact ? "" : "card "}team team-t${team}`}>
            <div className="team-head">{head}</div>
            {members.map(compact ? compactRow : fullRow)}
          </div>
        );
      })}
    </div>
  );
}
