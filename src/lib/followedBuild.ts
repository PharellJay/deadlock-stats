// How far a player followed the recommended build: its items against the match's purchases.
// Pure functions, so they are tested.

import type { Purchase } from "./matchDetail";

export type FollowedItem = {
  itemId: number;
  /** Match time of the purchase; null when it was not bought. */
  time: number | null;
  /** Set when not the item itself was bought but this one, which is built from it. */
  within: number | null;
};

export type FollowedSection = {
  id: string;
  items: FollowedItem[];
  bought: number;
  /** False when the match ended before this part of the build was due. */
  reached: boolean;
};

/**
 * `componentsOf` names the items an item is built from, `startOf` the match time a section is
 * meant for. Buying an upgrade directly leaves no purchase of its parts, so a part counts as
 * bought with the first item that contains it.
 */
export function followedBuild(
  sections: { id: string; items: number[] }[],
  bought: Purchase[],
  durationS: number,
  componentsOf: (itemId: number) => number[],
  startOf: (sectionId: string) => number,
): FollowedSection[] {
  const got = new Map<number, { time: number; within: number | null }>();
  const add = (itemId: number, time: number, within: number | null) => {
    if (got.has(itemId)) return;
    got.set(itemId, { time, within });
    for (const part of componentsOf(itemId)) add(part, time, within ?? itemId);
  };
  for (const p of [...bought].sort((a, b) => a.time - b.time)) add(p.itemId, p.time, null);

  return sections.map(({ id, items }) => {
    const list = items.map((itemId) => {
      const hit = got.get(itemId);
      return { itemId, time: hit?.time ?? null, within: hit?.within ?? null };
    });
    const count = list.filter((i) => i.time != null).length;
    return { id, items: list, bought: count, reached: count > 0 || durationS > startOf(id) };
  });
}

/** Bought and recommended items over `ids`, without the sections the match did not reach. */
export function followedCount(sections: FollowedSection[], ids: string[]): { bought: number; total: number } {
  const counted = sections.filter((s) => s.reached && ids.includes(s.id));
  return {
    bought: counted.reduce((sum, s) => sum + s.bought, 0),
    total: counted.reduce((sum, s) => sum + s.items.length, 0),
  };
}
