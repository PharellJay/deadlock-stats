import type { AbilityOrderStats, Hero, Item } from "./api";
import { wilsonLower } from "./format";

/** After the unlock, the three upgrades cost 1, 2 and 5 ability points. */
const UPGRADE_COST = [1, 2, 5] as const;
const ABILITY_POINTS = 4 * (1 + UPGRADE_COST.length);

export type AbilityStep = {
  ability: Item;
  /** 0 = unlock, 1..3 = upgrade tier. */
  level: number;
  avgTimeS: number | null;
};

export type AbilityOrder = {
  /** The hero's four abilities in in-game order (signature1 … signature4). */
  abilities: Item[];
  steps: AbilityStep[];
  /** Abilities by the step at which they get their last upgrade. */
  maxOrder: Item[];
  winRate: number;
  matches: number;
  /** Share of comparable orders (same length) that follow exactly this one. */
  share: number;
};

/** The hero's four abilities, in the order the game shows them. */
export function heroAbilities(hero: Hero, items: Item[]): Item[] {
  const byClass = new Map(items.filter((i) => i.type === "ability").map((i) => [i.class_name, i]));
  return ["signature1", "signature2", "signature3", "signature4"]
    .map((slot) => byClass.get(hero.items?.[slot] ?? ""))
    .filter((i): i is Item => i != null);
}

/**
 * Win rates of orders of different length can't be compared: only long, mostly won games
 * reach the last points. Orders are compared within the longest length that still has
 * enough games, by the lower bound of their win rate.
 */
export function pickAbilityOrder(stats: AbilityOrderStats[], abilities: Item[]): AbilityOrder | null {
  if (abilities.length !== 4) return null;
  const known = new Set(abilities.map((a) => a.id));
  const valid = stats.filter(
    (r) => r.abilities.length <= ABILITY_POINTS && r.abilities.every((id) => known.has(id)) && isValidOrder(r.abilities),
  );
  const byLength = new Map<number, AbilityOrderStats[]>();
  for (const r of valid) byLength.set(r.abilities.length, [...(byLength.get(r.abilities.length) ?? []), r]);
  const lengths = [...byLength.keys()].sort((a, b) => b - a);
  const games = (l: number) => (byLength.get(l) ?? []).reduce((n, r) => n + r.matches, 0);
  const length = lengths.find((l) => games(l) >= 2000) ?? lengths[0];
  if (length == null) return null;
  const group = byLength.get(length) ?? [];
  const total = games(length);
  const best = group
    .filter((r) => r.matches >= Math.max(100, total * 0.02))
    .sort((a, b) => wilsonLower(b.wins, b.matches) - wilsonLower(a.wins, a.matches))[0];
  if (!best) return null;

  const abilityById = new Map(abilities.map((a) => [a.id, a]));
  const level = new Map<number, number>();
  const steps: AbilityStep[] = best.abilities.map((id, i) => {
    const n = level.get(id) ?? 0;
    level.set(id, n + 1);
    return { ability: abilityById.get(id) as Item, level: n, avgTimeS: best.avg_upgrade_times_s?.[i] ?? null };
  });
  const maxedAt = new Map<number, number>();
  steps.forEach((s, i) => {
    if (s.level === UPGRADE_COST.length) maxedAt.set(s.ability.id, i);
  });
  // Maxed abilities by when they were maxed, then the rest by how far they got.
  const rank = (a: Item) => maxedAt.get(a.id) ?? 100 - (level.get(a.id) ?? 0);
  const maxOrder = [...abilities].sort((a, b) => rank(a) - rank(b));
  return { abilities, steps, maxOrder, winRate: best.wins / best.matches, matches: best.matches, share: total ? best.matches / total : 0 };
}

/** At most one unlock and three upgrades per ability. */
function isValidOrder(ids: number[]) {
  const count = new Map<number, number>();
  for (const id of ids) {
    const n = (count.get(id) ?? 0) + 1;
    if (n > 1 + UPGRADE_COST.length) return false;
    count.set(id, n);
  }
  return true;
}

/** The order as the game's build format stores it: an unlock costs an unlock, upgrades 1, 2, 5 points. */
export function abilityCurrencyChanges(order: AbilityOrder) {
  return order.steps.map((s) => ({
    abilityId: s.ability.id,
    currencyType: s.level === 0 ? 2 : 1,
    delta: s.level === 0 ? -1 : -(UPGRADE_COST[s.level - 1] as number),
    annotation: s.avgTimeS != null ? `~${Math.max(1, Math.round(s.avgTimeS / 60))} min` : undefined,
  }));
}
