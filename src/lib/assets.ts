import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import { apiGet, heroSchema, itemSchema, rankSchema, type Hero, type Item, type Rank } from "./api";

const DAY = 24 * 60 * 60 * 1000;

// Module level, so TanStack Query does not run it again on every render.
const playableHeroes = (heroes: Hero[]) =>
  heroes.filter((h) => h.player_selectable !== false && !h.disabled && !h.in_development);

export function useHeroes() {
  return useQuery({
    queryKey: ["assets", "heroes"],
    queryFn: () => apiGet("/v1/assets/heroes?only_active=true", z.array(heroSchema)),
    staleTime: DAY,
    select: playableHeroes,
  });
}

export function useItems() {
  return useQuery({
    queryKey: ["assets", "items"],
    queryFn: () => apiGet("/v1/assets/items", z.array(itemSchema)),
    staleTime: DAY,
  });
}

export function useRanks() {
  return useQuery({
    queryKey: ["assets", "ranks"],
    queryFn: () => apiGet("/v1/assets/ranks", z.array(rankSchema)),
    staleTime: DAY,
  });
}

export function indexById<T extends { id: number }>(rows: T[] | undefined): Map<number, T> {
  return new Map((rows ?? []).map((row) => [row.id, row]));
}

/** The playable heroes by id. */
export function useHeroById(): Map<number, Hero> {
  const heroes = useHeroes();
  return useMemo(() => indexById(heroes.data), [heroes.data]);
}

/** The hero the local player plays, from the codename in console.log. */
export function useCurrentHero(game: { heroKey: string | null } | null): Hero | undefined {
  const heroes = useHeroes();
  return useMemo(() => heroByCodename(heroes.data, game?.heroKey ?? null), [heroes.data, game?.heroKey]);
}

/**
 * The hero for a codename from console.log. The log names the hero's model folder
 * (`models/heroes_wip/geist/…`), which is often the class name without `hero_` (`inferno`), sometimes
 * with a suffix (`kelvin_v2`), and for some heroes a different word (Lady Geist is `hero_ghost`).
 */
export function heroByCodename(heroes: Hero[] | undefined, key: string | null): Hero | undefined {
  if (!heroes || !key) return undefined;
  const byClass = new Map(heroes.map((h) => [h.class_name.toLowerCase(), h]));
  const byFolder = new Map<string, Hero>();
  for (const h of heroes) {
    const folder = modelFolder(h);
    if (folder) byFolder.set(folder, h);
  }
  const parts = key.toLowerCase().split("_");
  for (let i = parts.length; i > 0; i--) {
    const name = parts.slice(0, i).join("_");
    const hero = byClass.get(`hero_${name}`) ?? byFolder.get(name);
    if (hero) return hero;
  }
  return heroes.find((h) => h.name.toLowerCase() === key.toLowerCase());
}

/**
 * The hero for a name as the game shows it ("Grey Talon", "GREY TALON"). Names from the mod's
 * enemy line may list alternatives ("Skyrunner|Celeste", from a translation that fits two heroes);
 * the first one among the playable heroes wins.
 */
export function heroByName(heroes: Hero[] | undefined, name: string): Hero | undefined {
  for (const option of name.split("|")) {
    const key = option.trim().toLowerCase();
    const hero = heroes?.find((h) => h.name.toLowerCase() === key);
    if (hero) return hero;
  }
  return undefined;
}

/** The hero's model folder, from the path of its hero select model: `geist` for Lady Geist. */
function modelFolder(hero: Hero): string | null {
  const url = hero.models?.hero_select ?? "";
  return /\/models\/heroes(?:_wip|_staging)?\/(\w+)\//.exec(url)?.[1]?.toLowerCase() ?? null;
}

/** Badges encode tier and subrank: 116 = tier 11, subrank 6. */
export function badgeParts(badge: number | null | undefined): { tier: number; subrank: number } | null {
  if (badge == null || badge <= 0) return null;
  return { tier: Math.floor(badge / 10), subrank: badge % 10 };
}

export function rankLabel(ranks: Rank[] | undefined, badge: number | null | undefined): string {
  const parts = badgeParts(badge);
  if (!parts) return "Unranked";
  const rank = ranks?.find((r) => r.tier === parts.tier);
  return rank ? `${rank.name} ${parts.subrank}` : `Tier ${parts.tier}.${parts.subrank}`;
}

export function rankImage(ranks: Rank[] | undefined, badge: number | null | undefined): string | undefined {
  const parts = badgeParts(badge);
  if (!parts) return undefined;
  const images = ranks?.find((r) => r.tier === parts.tier)?.images;
  return images?.[`small_subrank${parts.subrank}`] ?? images?.small ?? images?.large;
}

export function shopItems(items: Item[] | undefined): Item[] {
  return (items ?? []).filter((i) => i.type === "upgrade" && i.shopable);
}
