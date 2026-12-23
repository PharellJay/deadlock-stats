import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import {
  abilityTreeNodeSchema,
  apiGet,
  buildSearchSchema,
  heroBuildStatsSchema,
  itemStatsRowSchema,
  query,
  type Item,
  type ItemStatsRow,
} from "./api";
import { heroAbilities, pickAbilityOrder } from "./abilityOrder";
import { shopItemIndex, useHeroes, useItems } from "./assets";
import { filterParams, sinceDays, useCounters, useHeroStats, useSynergies, type Filters } from "./filters";
import { wilsonLower } from "./format";

/**
 * An item's win rate depends heavily on when it was bought and what it cost: whoever can
 * afford a 1600 item in lane or a 6400 item at 20 minutes is usually already winning. Items
 * are therefore compared only with items of the same price bought in the same game phase.
 */
export const PHASES = [
  { id: "early", label: "Lane", range: "0–10 min", min: 0, max: 600 },
  { id: "mid", label: "Mid game", range: "10–25 min", min: 600, max: 1500 },
  { id: "late", label: "Late game", range: "25+ min", min: 1500, max: undefined },
] as const;

export type RatedItem = {
  item: Item;
  wins: number;
  matches: number;
  winRate: number;
  /** Win rate minus the average of same-price items in this phase, in percentage points / 100. */
  delta: number;
  /** Share of this hero's matches in which the item was bought in this phase. */
  pickRate: number;
  avgBuyS: number | null;
  score: number;
};

export type PhaseBuild = {
  phase: (typeof PHASES)[number];
  core: RatedItem[];
  situational: RatedItem[];
  /** Every item bought in this phase, unsorted. */
  rated: RatedItem[];
  average: number;
};

/** Early items from this price on are bought by players who are ahead. */
const AHEAD_MIN_COST = 1600;
/** A price tier needs this many purchases before its own average is trusted. */
const TIER_MIN_MATCHES = 300;

export function itemStats(params: Record<string, string | number | undefined>) {
  return apiGet(`/v1/analytics/item-stats${query(params)}`, z.array(itemStatsRowSchema));
}

/** Wins and matches summed per group, e.g. per item price. */
export function totalsBy<R extends { wins: number; matches: number }>(rows: R[], keyOf: (row: R) => number) {
  const totals = new Map<number, { wins: number; matches: number }>();
  for (const r of rows) {
    const key = keyOf(r);
    const t = totals.get(key) ?? { wins: 0, matches: 0 };
    t.wins += r.wins;
    t.matches += r.matches;
    totals.set(key, t);
  }
  return totals;
}

function rate(rows: ItemStatsRow[], itemById: Map<number, Item>, heroMatches: number) {
  const known = rows.filter((r) => itemById.has(r.item_id) && r.matches > 0);
  const wins = known.reduce((sum, r) => sum + r.wins, 0);
  const total = known.reduce((sum, r) => sum + r.matches, 0);
  const average = total ? wins / total : 0.5;
  const tiers = totalsBy(known, (r) => itemById.get(r.item_id)?.cost ?? 0);
  const tierAverage = (cost: number) => {
    const t = tiers.get(cost);
    return t && t.matches >= TIER_MIN_MATCHES ? t.wins / t.matches : average;
  };
  const rated: RatedItem[] = known.map((r) => {
    const winRate = r.wins / r.matches;
    const base = tierAverage(itemById.get(r.item_id)?.cost ?? 0);
    return {
      item: itemById.get(r.item_id) as Item,
      wins: r.wins,
      matches: r.matches,
      winRate,
      delta: winRate - base,
      pickRate: heroMatches ? r.matches / heroMatches : 0,
      avgBuyS: r.avg_buy_time_s ?? null,
      score: wilsonLower(r.wins, r.matches) - base,
    };
  });
  return { rated, average };
}

/**
 * A difference in win rate pulled toward zero by its sample: with `k` matches it counts half.
 * So a few lucky games don't top a list.
 */
function shrunk(x: { delta: number; matches: number }, k = 300): number {
  return x.delta * (x.matches / (x.matches + k));
}

// Live shows the same build in several places (build, copy button, closest builds, auto load,
// overlay); they all read the same cached response, so its rating is worked out once.
const phaseBuilds = new WeakMap<ItemStatsRow[], { itemById: Map<number, Item>; heroMatches: number; build: PhaseBuild }>();

function phaseBuild(phase: PhaseBuild["phase"], rows: ItemStatsRow[] | undefined, itemById: Map<number, Item>, heroMatches: number): PhaseBuild {
  const hit = rows && phaseBuilds.get(rows);
  if (hit && hit.itemById === itemById && hit.heroMatches === heroMatches) return hit.build;
  const { rated, average } = rate(rows ?? [], itemById, heroMatches);
  const core = rated
    .filter((r) => r.pickRate >= 0.12)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  const coreIds = new Set(core.map((r) => r.item.id));
  const situational = rated
    .filter((r) => !coreIds.has(r.item.id) && r.pickRate >= 0.02 && r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  const build = { phase, core, situational, rated, average };
  if (rows) phaseBuilds.set(rows, { itemById, heroMatches, build });
  return build;
}

/** Core and situational items per game phase for one hero. */
export function usePhaseBuild(heroId: number | null, filters: Filters) {
  const items = useItems();
  const itemById = shopItemIndex(items.data);
  const heroStats = useHeroStats(filters);
  const heroMatches = heroStats.data?.find((r) => r.hero_id === heroId)?.matches ?? 0;

  const results = useQueries({
    queries: PHASES.map((phase) => ({
      queryKey: ["item-phase", heroId, phase.id, filters],
      enabled: heroId != null,
      queryFn: () =>
        itemStats({
          ...filterParams(filters),
          hero_id: heroId ?? undefined,
          min_bought_at_s: phase.min || undefined,
          max_bought_at_s: phase.max,
          min_matches: 30,
        }),
    })),
  });

  const phases: PhaseBuild[] = useMemo(
    () => PHASES.map((phase, i) => phaseBuild(phase, results[i]?.data, itemById, heroMatches)),
    [results.map((r) => r.dataUpdatedAt).join(), itemById, heroMatches],
  );

  return {
    phases,
    isPending: heroId != null && (items.isPending || heroStats.isPending || results.some((r) => r.isPending)),
    error: items.error ?? heroStats.error ?? results.find((r) => r.error)?.error ?? null,
  };
}

export type CounterItem = RatedItem & { baseline: number; bestAgainst: number | null; bestDelta: number };
export type EnemyCounters = { heroId: number; items: { item: Item; delta: number; matches: number }[] };

/**
 * Items that win more often than usual when these enemies are on the other team. One
 * request per enemy: the API's "any of these enemies" filter would match nearly every
 * game once five or six heroes are selected.
 */
export function useCounterItems(heroId: number | null, enemyIds: number[], filters: Filters) {
  const items = useItems();
  const itemById = shopItemIndex(items.data);
  const heroStats = useHeroStats(filters);
  const heroMatches = heroStats.data?.find((r) => r.hero_id === heroId)?.matches ?? 0;
  const enemies = [...new Set(enemyIds)].sort((a, b) => a - b);

  const baseline = useQuery({
    queryKey: ["item-base", heroId, filters],
    enabled: heroId != null,
    queryFn: () => itemStats({ ...filterParams(filters), hero_id: heroId ?? undefined, min_matches: 50 }),
  });
  const perEnemy = useQueries({
    queries: enemies.map((enemy) => ({
      queryKey: ["item-vs", heroId, enemy, filters],
      enabled: heroId != null,
      queryFn: () =>
        itemStats({ ...filterParams(filters), hero_id: heroId ?? undefined, enemy_hero_ids: enemy, min_matches: 20 }),
    })),
  });

  const { counterItems, byEnemy } = useMemo(() => {
    const empty = { counterItems: [] as CounterItem[], byEnemy: [] as EnemyCounters[] };
    if (!baseline.data || enemies.length === 0) return empty;
    const base = new Map(baseline.data.map((r) => [r.item_id, r]));
    const acc = new Map<number, { wins: number; matches: number; weighted: number; best: number | null; bestDelta: number }>();
    const byEnemy: EnemyCounters[] = [];
    perEnemy.forEach((result, i) => {
      const enemy = enemies[i];
      if (enemy == null) return;
      const mine: EnemyCounters["items"] = [];
      for (const row of result.data ?? []) {
        const b = base.get(row.item_id);
        const item = itemById.get(row.item_id);
        if (!b || b.matches < 100 || !item) continue;
        const delta = row.wins / row.matches - b.wins / b.matches;
        const entry = acc.get(row.item_id) ?? { wins: 0, matches: 0, weighted: 0, best: null, bestDelta: -1 };
        entry.wins += row.wins;
        entry.matches += row.matches;
        entry.weighted += delta * row.matches;
        if (delta > entry.bestDelta && row.matches >= 100) {
          entry.best = enemy;
          entry.bestDelta = delta;
        }
        acc.set(row.item_id, entry);
        if (row.matches >= 150 && delta >= 0.01) mine.push({ item, delta, matches: row.matches });
      }
      byEnemy.push({ heroId: enemy, items: mine.sort((x, y) => shrunk(y) - shrunk(x)).slice(0, 3) });
    });
    const out: CounterItem[] = [];
    for (const [itemId, entry] of acc) {
      const b = base.get(itemId);
      if (!b || entry.matches < 300) continue;
      const delta = entry.weighted / entry.matches;
      const pickRate = heroMatches ? b.matches / heroMatches : 0;
      if (pickRate < 0.02) continue;
      out.push({
        item: itemById.get(itemId) as Item,
        wins: entry.wins,
        matches: entry.matches,
        winRate: entry.wins / entry.matches,
        delta,
        pickRate,
        avgBuyS: b.avg_buy_time_s ?? null,
        score: shrunk({ delta, matches: entry.matches }, 600),
        baseline: b.wins / b.matches,
        bestAgainst: entry.best,
        bestDelta: entry.bestDelta,
      });
    }
    return {
      counterItems: out.filter((r) => r.score > 0.0005).sort((a, b) => b.score - a.score).slice(0, 8),
      byEnemy,
    };
  }, [baseline.data, perEnemy.map((r) => r.dataUpdatedAt).join(), itemById, heroMatches, enemies.join()]);

  return {
    counterItems,
    byEnemy,
    isPending: heroId != null && enemies.length > 0 && (baseline.isPending || perEnemy.some((r) => r.isPending)),
    error: baseline.error ?? perEnemy.find((r) => r.error)?.error ?? null,
  };
}

/** Win rate of `heroId` against each enemy and with each ally. */
export function useMatchups(heroId: number | null, enemyIds: number[], allyIds: number[], filters: Filters) {
  const counters = useCounters(filters);
  const synergies = useSynergies(filters);
  const vs = useMemo(
    () =>
      enemyIds.map((enemy) => {
        const row = counters.data?.find((r) => r.hero_id === heroId && r.enemy_hero_id === enemy);
        return { heroId: enemy, winRate: row ? row.wins / row.matches_played : null, matches: row?.matches_played ?? 0 };
      }),
    [counters.data, heroId, enemyIds],
  );
  const with_ = useMemo(
    () =>
      allyIds
        .filter((ally) => ally !== heroId)
        .map((ally) => {
          const row = synergies.data?.find(
            (r) => (r.hero_id1 === heroId && r.hero_id2 === ally) || (r.hero_id2 === heroId && r.hero_id1 === ally),
          );
          return { heroId: ally, winRate: row ? row.wins / row.matches_played : null, matches: row?.matches_played ?? 0 };
        }),
    [synergies.data, heroId, allyIds],
  );
  return { vs, with: with_, isPending: counters.isPending || synergies.isPending };
}

export type CommunityBuildCategory = {
  name: string;
  description: string;
  optional: boolean;
  mods: { itemId: number; annotation: string; imbueId: number | null }[];
};

export type CommunityBuild = {
  id: number;
  name: string;
  wins: number;
  matches: number;
  players: number;
  itemIds: number[];
  description: string;
  version: number | null;
  updatedAt: number | null;
  favorites: number | null;
  categories: CommunityBuildCategory[];
  /** The build's ability order as the game stores it (see `orderFromCurrencyChanges`). */
  abilityChanges: { abilityId: number; currencyType: number; delta: number }[];
};

/** Average badge of both teams from which a match counts as high elo: Phantom 1. */
export const HIGH_ELO_BADGE = 91;

/**
 * The most successful in-game builds for a hero, with their names and items. With
 * `highElo`, only matches from Phantom up count; there are fewer of those, so the window
 * is 30 days instead of 14 and a build needs fewer matches.
 */
export function useCommunityBuilds(heroId: number | null, highElo = false) {
  const stats = useQuery({
    queryKey: ["hero-build-stats", heroId, highElo],
    enabled: heroId != null,
    queryFn: () =>
      apiGet(
        `/v1/analytics/hero-build-stats${query({
          hero_ids: heroId ?? undefined,
          min_matches: highElo ? 100 : 300,
          min_unix_timestamp: sinceDays(highElo ? 30 : 14),
          min_average_badge: highElo ? HIGH_ELO_BADGE : undefined,
        })}`,
        z.array(heroBuildStatsSchema),
      ),
  });
  const top = useMemo(
    () =>
      (stats.data ?? [])
        .filter((r) => r.hero_id === heroId)
        .map((r) => ({ ...r, score: wilsonLower(r.wins, r.matches) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5),
    [stats.data, heroId],
  );
  const details = useQueries({
    queries: top.map((r) => ({
      queryKey: ["build", r.hero_build_id],
      queryFn: () =>
        apiGet(`/v1/builds${query({ build_id: r.hero_build_id, only_latest: "true" })}`, z.array(buildSearchSchema)),
      staleTime: 60 * 60 * 1000,
    })),
  });
  const builds: CommunityBuild[] = top.map((r, i) => {
    const entry = details[i]?.data?.[0];
    const build = entry?.hero_build;
    const categories: CommunityBuildCategory[] = (build?.details?.mod_categories ?? []).map((c) => ({
      name: c.name?.trim() ?? "",
      description: c.description?.trim() ?? "",
      optional: c.optional === true,
      mods: (c.mods ?? []).map((m) => ({ itemId: m.ability_id, annotation: m.annotation?.trim() ?? "", imbueId: m.imbue_target_ability_id ?? null })),
    }));
    const itemIds = categories.flatMap((c) => c.mods.map((m) => m.itemId));
    return {
      id: r.hero_build_id,
      name: build?.name?.trim() || `Build ${r.hero_build_id}`,
      wins: r.wins,
      matches: r.matches,
      players: r.players ?? 0,
      itemIds: [...new Set(itemIds)],
      description: build?.description?.trim() ?? "",
      version: build?.version ?? null,
      updatedAt: build?.last_updated_timestamp ?? null,
      favorites: entry?.num_favorites ?? null,
      categories,
      abilityChanges: (build?.details?.ability_order?.currency_changes ?? []).map((c) => ({
        abilityId: c.ability_id,
        currencyType: c.currency_type,
        delta: c.delta,
      })),
    };
  });
  return {
    builds,
    isPending: heroId != null && stats.isPending,
    detailsPending: details.some((d) => d.isPending),
    error: stats.error,
  };
}

export type BuildEntry = {
  item: Item;
  winRate: number;
  /** Purchases behind the numbers; 0 when only the per-enemy delta is known. */
  matches: number;
  /** Win rate gain: over same-price items of the phase for core items, over the item's usual win rate for counters. */
  delta: number;
  avgBuyS: number | null;
  /** Enemies this item does notably well against. */
  against: number[];
  phase?: string;
};

export type RecommendedBuild = {
  lane: BuildEntry[];
  mid: BuildEntry[];
  late: BuildEntry[];
  counter: BuildEntry[];
  /** Items that pay off when bought early, which only a player who is ahead can afford. */
  ahead: BuildEntry[];
  optional: BuildEntry[];
};

export const BUILD_SECTIONS = [
  { id: "lane", label: "Lane", short: "Lane", hint: "0–10 min" },
  { id: "mid", label: "Mid game", short: "Mid", hint: "10–25 min" },
  { id: "late", label: "Late game", short: "Late", hint: "25+ min" },
  { id: "counter", label: "Counter", short: "Counter", hint: "vs this team" },
  { id: "ahead", label: "If ahead", short: "Ahead", hint: "spare souls" },
  { id: "optional", label: "Optional", short: "Extra", hint: "situational" },
] as const;

/**
 * One build for a hero against a specific enemy team: core items per phase, items that do
 * better than usual against these enemies, and situational picks. Every item appears once.
 */
export function useRecommendedBuild(heroId: number | null, enemyIds: number[], filters: Filters) {
  const build = usePhaseBuild(heroId, filters);
  const counter = useCounterItems(heroId, enemyIds, filters);

  const rec: RecommendedBuild | null = useMemo(() => {
    if (heroId == null || build.isPending) return null;
    const against = new Map<number, { enemies: number[]; delta: number; item: Item; matches: number }>();
    for (const e of counter.byEnemy) {
      for (const x of e.items) {
        const entry = against.get(x.item.id) ?? { enemies: [], delta: 0, item: x.item, matches: 0 };
        entry.enemies.push(e.heroId);
        entry.delta = Math.max(entry.delta, x.delta);
        entry.matches = Math.max(entry.matches, x.matches);
        against.set(x.item.id, entry);
      }
    }
    const seen = new Set<number>();
    const entry = (r: RatedItem, phase?: string): BuildEntry => ({
      item: r.item,
      winRate: r.winRate,
      matches: r.matches,
      delta: r.delta,
      avgBuyS: r.avgBuyS,
      against: against.get(r.item.id)?.enemies ?? [],
      phase,
    });
    const take = (rows: RatedItem[], n: number) =>
      rows
        .filter((r) => !seen.has(r.item.id))
        .slice(0, n)
        .map((r) => {
          seen.add(r.item.id);
          return entry(r);
        });
    const [early, mid, late] = build.phases;
    // The lane is what players actually start with: the most bought early items that do not
    // lose against items of the same price, in the order they are usually bought.
    const starters = (early?.rated ?? [])
      .filter((r) => r.pickRate >= 0.12 && r.delta >= -0.02)
      .sort((a, b) => b.pickRate - a.pickRate);
    const lane = take(starters, 6).sort((a, b) => (a.avgBuyS ?? Infinity) - (b.avgBuyS ?? Infinity));
    const midItems = take(mid?.core ?? [], 6);
    const lateItems = take(late?.core ?? [], 6);

    // Whole-team counters first, then the strongest single-enemy counters.
    const counterEntries: BuildEntry[] = [];
    for (const c of counter.counterItems) {
      if (seen.has(c.item.id)) continue;
      seen.add(c.item.id);
      const enemies = against.get(c.item.id)?.enemies ?? (c.bestAgainst != null ? [c.bestAgainst] : []);
      counterEntries.push({ item: c.item, winRate: c.winRate, matches: c.matches, delta: c.delta, avgBuyS: c.avgBuyS, against: enemies });
    }
    const single = [...against.values()].sort((a, b) => shrunk(b) - shrunk(a));
    for (const s of single) {
      if (counterEntries.length >= 6) break;
      if (seen.has(s.item.id)) continue;
      seen.add(s.item.id);
      counterEntries.push({ item: s.item, winRate: Number.NaN, matches: s.matches, delta: s.delta, avgBuyS: null, against: s.enemies });
    }

    // Bought before 10 minutes, a 1600+ item means the buyer had souls to spare. Those that win
    // more than other early items of their price turn a lead into a win (Trophy Collector).
    const ahead = take(
      (early?.rated ?? [])
        .filter((r) => (r.item.cost ?? 0) >= AHEAD_MIN_COST && r.pickRate >= 0.03 && r.score > 0)
        .sort((a, b) => b.score - a.score),
      3,
    );

    const optional = build.phases
      .flatMap((p) => p.situational.map((r) => ({ r, phase: p.phase.label })))
      .sort((a, b) => b.r.score - a.r.score)
      .filter(({ r }) => {
        if (seen.has(r.item.id)) return false;
        seen.add(r.item.id);
        return true;
      })
      .slice(0, 4)
      .map(({ r, phase }) => entry(r, phase));

    return { lane, mid: midItems, late: lateItems, counter: counterEntries.slice(0, 6), ahead, optional };
  }, [heroId, build.phases, build.isPending, counter.counterItems, counter.byEnemy]);

  return {
    build: rec,
    isPending: build.isPending,
    countersPending: counter.isPending,
    error: build.error ?? counter.error,
  };
}

export type ClosestBuild = {
  id: number;
  name: string;
  /** 0..1: how well the published build covers the recommendation. */
  match: number;
  weeklyFavorites: number | null;
  winRate: number | null;
  matches: number;
  categories: { name: string; itemIds: number[] }[];
  missing: number[];
};

const SECTION_WEIGHT: Record<keyof RecommendedBuild, number> = { lane: 1, mid: 1, late: 1, counter: 1.5, ahead: 0.5, optional: 0.5 };

/**
 * Deadlock keeps builds on Valve's servers, and writing one needs a Steam login. Instead the
 * app looks for the published build that comes closest to the recommendation; the player
 * then picks it in game by its ID.
 */
export function useClosestBuilds(heroId: number | null, rec: RecommendedBuild | null) {
  const search = useQuery({
    queryKey: ["builds-search", heroId],
    enabled: heroId != null,
    queryFn: () =>
      apiGet(
        `/v1/builds${query({
          hero_id: heroId ?? undefined,
          only_latest: "true",
          sort_by: "weekly_favorites",
          limit: 100,
          min_unix_timestamp: sinceDays(60),
        })}`,
        z.array(buildSearchSchema),
      ),
  });
  const stats = useQuery({
    queryKey: ["hero-build-stats-all", heroId],
    enabled: heroId != null,
    queryFn: () =>
      apiGet(
        `/v1/analytics/hero-build-stats${query({ hero_ids: heroId ?? undefined, min_matches: 50, min_unix_timestamp: sinceDays(30) })}`,
        z.array(heroBuildStatsSchema),
      ),
  });

  const closest: ClosestBuild[] = useMemo(() => {
    if (!rec || !search.data) return [];
    const weights = new Map<number, number>();
    for (const key of Object.keys(SECTION_WEIGHT) as (keyof RecommendedBuild)[]) {
      for (const e of rec[key]) weights.set(e.item.id, SECTION_WEIGHT[key]);
    }
    const total = [...weights.values()].reduce((a, b) => a + b, 0);
    if (total === 0) return [];
    const statById = new Map((stats.data ?? []).map((r) => [r.hero_build_id, r]));
    return search.data
      .map((b) => {
        const hb = b.hero_build;
        const categories = (hb.details?.mod_categories ?? []).map((c) => ({
          name: (c.name ?? "").replace(/^#?Citadel_HeroBuilds_/, ""),
          itemIds: [...new Set((c.mods ?? []).map((m) => m.ability_id))],
        }));
        const items = new Set(categories.flatMap((c) => c.itemIds));
        let covered = 0;
        let hits = 0;
        for (const [id, w] of weights) {
          if (items.has(id)) {
            covered += w;
            hits += 1;
          }
        }
        const recall = covered / total;
        const precision = items.size ? hits / items.size : 0;
        const match = recall + precision ? (2 * recall * precision) / (recall + precision) : 0;
        const stat = statById.get(hb.hero_build_id);
        return {
          id: hb.hero_build_id,
          name: hb.name?.trim() || `Build ${hb.hero_build_id}`,
          match,
          weeklyFavorites: b.num_weekly_favorites ?? null,
          winRate: stat && stat.matches ? stat.wins / stat.matches : null,
          matches: stat?.matches ?? 0,
          categories: categories.filter((c) => c.itemIds.length > 0),
          missing: [...weights.entries()].filter(([id, w]) => w >= 1 && !items.has(id)).map(([id]) => id),
        };
      })
      .filter((b) => b.match > 0)
      .map((b) => {
        // Prefer builds that have proven themselves: a few points of fit for a win rate
        // that holds up over many matches, a small malus for untested ones.
        const stat = statById.get(b.id);
        const proven = stat && stat.matches >= 300 ? (wilsonLower(stat.wins, stat.matches) - 0.5) * 2 : -0.02;
        return { ...b, rank: b.match + proven };
      })
      .sort((a, b) => b.rank - a.rank)
      .slice(0, 3)
      .map(({ rank: _rank, ...b }) => b);
  }, [rec, search.data, stats.data]);

  return { closest, isPending: heroId != null && search.isPending, error: search.error };
}

export type { AbilityOrder, AbilityStep } from "./abilityOrder";
export { abilityCurrencyChanges } from "./abilityOrder";

/**
 * Recommended ability order for a hero; see `pickAbilityOrder` for how the tree is walked.
 */
export function useAbilityOrder(heroId: number | null, filters: Filters) {
  const heroes = useHeroes();
  const items = useItems();
  const tree = useQuery({
    queryKey: ["ability-tree", heroId, filters],
    enabled: heroId != null,
    queryFn: () =>
      apiGet(
        `/v1/analytics/ability-order-tree${query({ ...filterParams(filters), hero_id: heroId ?? undefined, min_matches: 100 })}`,
        z.array(abilityTreeNodeSchema),
      ),
  });

  const order = useMemo(() => {
    const hero = heroes.data?.find((h) => h.id === heroId);
    if (!hero || !items.data || !tree.data) return null;
    return pickAbilityOrder(tree.data, heroAbilities(hero, items.data));
  }, [heroes.data, items.data, tree.data, heroId]);

  return { order, isPending: heroId != null && tree.isPending, error: tree.error };
}

export type ImbueTarget = { ability: Item; share: number; winRate: number; matches: number };

/**
 * Which ability players bind items like Quicksilver Reload to. The most common target per
 * item: these items are built around one ability, and players settle on it quickly.
 */
export function useImbueTargets(heroId: number | null, filters: Filters) {
  const heroes = useHeroes();
  const items = useItems();
  const stats = useQuery({
    queryKey: ["item-imbue", heroId, filters],
    enabled: heroId != null,
    queryFn: () => itemStats({ ...filterParams(filters), hero_id: heroId ?? undefined, bucket: "imbued_ability", min_matches: 20 }),
  });

  const targets = useMemo(() => {
    const result = new Map<number, ImbueTarget>();
    const hero = heroes.data?.find((h) => h.id === heroId);
    if (!hero || !items.data || !stats.data) return result;
    const abilityById = new Map(heroAbilities(hero, items.data).map((a) => [a.id, a]));
    const byItem = new Map<number, ItemStatsRow[]>();
    for (const r of stats.data) {
      if (r.bucket == null || !abilityById.has(r.bucket) || r.matches <= 0) continue;
      byItem.set(r.item_id, [...(byItem.get(r.item_id) ?? []), r]);
    }
    for (const [itemId, rows] of byItem) {
      const total = rows.reduce((sum, r) => sum + r.matches, 0);
      const top = [...rows].sort((a, b) => b.matches - a.matches)[0] as ItemStatsRow;
      result.set(itemId, {
        ability: abilityById.get(top.bucket as number) as Item,
        share: top.matches / total,
        winRate: top.wins / top.matches,
        matches: top.matches,
      });
    }
    return result;
  }, [heroes.data, items.data, stats.data, heroId]);

  return { targets, isPending: heroId != null && stats.isPending };
}
