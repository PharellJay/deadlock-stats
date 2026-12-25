// Who queued together. Valve does not say, so it is read from the matches players shared: three on
// the same team within two days. In 36 ranked matches of all ranks (December 2026) that found 42
// pairs; pairs meeting as opponents that often, which can only be chance, came up once.
// Pure functions, tested in tests/parties.test.mjs.
import type { PlayerTag } from "./playerTags";

export const PARTY_WINDOW_S = 48 * 60 * 60;
export const PARTY_MATCHES = 3;

type Seated<Team> = { accountId: number; team: Team };
export type SharedMatch = { startTime: number; players: Seated<string>[] };

/** The players of one party, in roster order, and how often each pair played together lately. */
export type Party = { members: number[]; together: (a: number, b: number) => number };

const pairKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

/** Parties among the players of a match: only on the same team, and only from what they played before `now`. */
export function findParties(players: Seated<number>[], matches: SharedMatch[], now: number): Party[] {
  const together = new Map<string, number>();
  const against = new Map<string, number>();
  for (const m of matches) {
    if (m.startTime < now - PARTY_WINDOW_S) continue;
    m.players.forEach((a, i) => {
      for (const b of m.players.slice(i + 1)) {
        const count = a.team === b.team ? together : against;
        const key = pairKey(a.accountId, b.accountId);
        count.set(key, (count.get(key) ?? 0) + 1);
      }
    });
  }
  const times = (a: number, b: number) => together.get(pairKey(a, b)) ?? 0;
  // Top ranks meet again and again by chance, and then on both sides alike.
  const linked = (a: number, b: number) => times(a, b) >= PARTY_MATCHES && times(a, b) > (against.get(pairKey(a, b)) ?? 0);

  const out: Party[] = [];
  const seen = new Set<number>();
  for (const start of players) {
    if (seen.has(start.accountId)) continue;
    const group = new Set([start.accountId]);
    for (const id of group) {
      for (const p of players) if (p.team === start.team && !group.has(p.accountId) && linked(id, p.accountId)) group.add(p.accountId);
    }
    for (const id of group) seen.add(id);
    if (group.size > 1) out.push({ members: players.filter((p) => group.has(p.accountId)).map((p) => p.accountId), together: times });
  }
  return out;
}

export const partyLabel = (size: number) => (size === 2 ? "Duo" : size === 3 ? "Trio" : `${size} stack`);

/** The tag of one member: the others by the hero they play now, their names and matches in the tooltip. */
export function partyTag(party: Party, accountId: number, playerOf: (accountId: number) => { label: string; heroId: number } | undefined): PlayerTag {
  const mates = party.members.filter((id) => id !== accountId);
  const names = mates.map((id) => {
    const n = party.together(accountId, id);
    return `${playerOf(id)?.label ?? "Unknown"}${n ? ` (${n} matches)` : ""}`;
  });
  return {
    id: "party",
    label: partyLabel(party.members.length),
    tone: "style",
    heroIds: mates.map((id) => playerOf(id)?.heroId ?? 0).filter((id) => id > 0),
    reason: `Together in the last 2 days: ${names.join(", ")}.`,
  };
}

/** The list with the members of a party next to each other, else in its order. */
export function partiesTogether<T extends { accountId: number }>(players: T[], parties: Party[]): T[] {
  const partyOf = (p: T) => parties.find((x) => x.members.includes(p.accountId));
  const place = (p: T) => {
    const first = partyOf(p)?.members[0];
    return players.findIndex((q) => q.accountId === (first ?? p.accountId));
  };
  return players.map((p) => ({ p, at: place(p) })).sort((a, b) => a.at - b.at).map(({ p }) => p);
}
