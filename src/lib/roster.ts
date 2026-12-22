import type { LiveRoster } from "./api";

/** Players split into teams, the local player's team first. */
export function rosterTeams(live: LiveRoster | null, ownAccountId: number | null) {
  const players = live?.roster?.players ?? [];
  const myTeam = players.find((p) => p.accountId === ownAccountId)?.team ?? null;
  const order = myTeam === 1 ? [1, 0] : [0, 1];
  // Hero 0: read from the game before their hero was known.
  const withHero = myTeam == null ? [] : players.filter((p) => p.heroId > 0);
  const allies = withHero.filter((p) => p.team === myTeam).map((p) => p.heroId);
  const enemies = withHero.filter((p) => p.team !== myTeam).map((p) => p.heroId);
  return { players, myTeam, order, allies, enemies };
}
