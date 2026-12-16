import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiGet, heroSchema, itemSchema, rankSchema, type Hero, type Item, type Rank } from "./api";

const DAY = 24 * 60 * 60 * 1000;

export function useHeroes() {
  return useQuery({
    queryKey: ["assets", "heroes"],
    queryFn: () => apiGet("/v1/assets/heroes?only_active=true", z.array(heroSchema)),
    staleTime: DAY,
    select: (heroes) => heroes.filter((h) => h.player_selectable !== false && !h.disabled && !h.in_development),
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

/**
 * Resolves a log codename (`inferno`, `mirage_v2`, `gigawatt_prisoner`) to a hero, by
 * trying `hero_<key>` and then ever shorter `_` prefixes — as the fork's HeroDataStore did.
 */
export function heroByCodename(heroes: Hero[] | undefined, key: string | null): Hero | undefined {
  if (!heroes || !key) return undefined;
  const byClass = new Map(heroes.map((h) => [h.class_name.toLowerCase(), h]));
  const parts = key.toLowerCase().split("_");
  for (let i = parts.length; i > 0; i--) {
    const hero = byClass.get(`hero_${parts.slice(0, i).join("_")}`);
    if (hero) return hero;
  }
  return heroes.find((h) => h.name.toLowerCase() === key.toLowerCase());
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
