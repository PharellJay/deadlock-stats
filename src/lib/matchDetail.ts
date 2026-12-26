// What a match detail view derives from `/v1/matches/{id}/metadata`: the souls lead over time,
// how each lane went, and one player's purchases and deaths. Pure functions, so they are tested.
import { LANE_END_S } from "./phases.ts";

export type Snapshot = {
  time_stamp_s: number;
  net_worth: number;
  player_damage?: number | null;
  player_damage_taken?: number | null;
  player_healing?: number | null;
  shots_hit?: number | null;
  shots_missed?: number | null;
  deaths?: number | null;
  boss_damage?: number | null;
  neutral_damage?: number | null;
  hero_bullets_hit?: number | null;
  hero_bullets_hit_crit?: number | null;
};

export type DetailPlayer = {
  account_id: number;
  hero_id: number;
  team: number;
  player_slot?: number | null;
  assigned_lane?: number | null;
  last_hits?: number | null;
  denies?: number | null;
  net_worth: number;
  stats?: Snapshot[] | null;
  items?: { game_time_s: number; item_id: number; sold_time_s?: number | null }[] | null;
  death_details?: { game_time_s: number; killer_player_slot?: number | null; time_to_kill_s?: number | null }[] | null;
};

export type LeadPoint = { time: number; souls: [number, number]; lead: number };

/** Team souls at each snapshot, and team 0's lead (negative: team 1 ahead). Starts at 0:00 even. */
export function soulsLead(players: DetailPlayer[]): LeadPoint[] {
  const byTime = new Map<number, [number, number]>();
  for (const p of players) {
    if (p.team !== 0 && p.team !== 1) continue;
    for (const s of p.stats ?? []) {
      const sum = byTime.get(s.time_stamp_s) ?? [0, 0];
      sum[p.team] += s.net_worth;
      byTime.set(s.time_stamp_s, sum);
    }
  }
  const points = [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([time, souls]) => ({ time, souls, lead: souls[0] - souls[1] }));
  return points.length ? [{ time: 0, souls: [0, 0], lead: 0 }, ...points] : [];
}

/** The game's lane colors (CMsgLaneColor). */
export const LANE_NAMES: Record<number, string> = { 1: "Yellow", 3: "Green", 4: "Blue", 6: "Purple" };

/**
 * Relative souls lead at 9:00 that counts as winning or stomping a lane. Measured on 54 lanes of
 * high-rank matches: the middle lane lead was 13 %, a quarter stayed under 8 %, a fifth went over 20 %.
 */
export const LANE_WIN = 0.08;
export const LANE_STOMP = 0.2;

export type LaneOutcome = "stomp" | "won" | "even" | "lost" | "stomped";

export type LaneResult = {
  lane: number;
  name: string;
  heroes: [number[], number[]];
  souls: [number, number];
  /** Team 0's lead relative to the lane's average souls; negative when team 1 leads. */
  lead: number;
  /** From team 0's side. */
  outcome: LaneOutcome;
};

/** How each lane stood at 9:00, by souls. Lanes without a snapshot for both teams are left out. */
export function laneResults(players: DetailPlayer[], at = LANE_END_S): LaneResult[] {
  const lanes = new Map<number, { heroes: [number[], number[]]; souls: [number, number] }>();
  for (const p of players) {
    if (p.assigned_lane == null || (p.team !== 0 && p.team !== 1)) continue;
    const snap = (p.stats ?? []).find((s) => s.time_stamp_s === at);
    if (!snap) continue;
    const lane = lanes.get(p.assigned_lane) ?? { heroes: [[], []], souls: [0, 0] };
    lane.heroes[p.team].push(p.hero_id);
    lane.souls[p.team] += snap.net_worth;
    lanes.set(p.assigned_lane, lane);
  }
  const out: LaneResult[] = [];
  for (const [lane, { heroes, souls }] of [...lanes.entries()].sort((a, b) => a[0] - b[0])) {
    if (!souls[0] || !souls[1]) continue;
    const lead = (souls[0] - souls[1]) / ((souls[0] + souls[1]) / 2);
    out.push({ lane, name: LANE_NAMES[lane] ?? `Lane ${lane}`, heroes, souls, lead, outcome: outcomeOf(lead) });
  }
  return out;
}

export function outcomeOf(lead: number): LaneOutcome {
  const size = Math.abs(lead);
  if (size < LANE_WIN) return "even";
  if (size < LANE_STOMP) return lead > 0 ? "won" : "lost";
  return lead > 0 ? "stomp" : "stomped";
}

/** The same outcome seen from the other team. */
export function flipOutcome(outcome: LaneOutcome): LaneOutcome {
  return ({ stomp: "stomped", won: "lost", even: "even", lost: "won", stomped: "stomp" } as const)[outcome];
}

export type PlayerSummary = {
  soulsPerMin: number;
  damage: number | null;
  damageTaken: number | null;
  healing: number | null;
  /** Share of shots that hit anything, 0..1. */
  accuracy: number | null;
};

/** End-of-match numbers from the last snapshot. */
export function playerSummary(p: DetailPlayer, durationS: number): PlayerSummary {
  const stats = p.stats ?? [];
  const last = stats.length ? stats.reduce((a, b) => (b.time_stamp_s > a.time_stamp_s ? b : a)) : null;
  const shots = (last?.shots_hit ?? 0) + (last?.shots_missed ?? 0);
  return {
    soulsPerMin: durationS > 0 ? p.net_worth / (durationS / 60) : 0,
    damage: last?.player_damage ?? null,
    damageTaken: last?.player_damage_taken ?? null,
    healing: last?.player_healing ?? null,
    accuracy: shots > 0 ? (last?.shots_hit ?? 0) / shots : null,
  };
}

export type Purchase = { itemId: number; time: number; sold: number | null };

/** Shop purchases in order, with sell times; `isShopItem` drops abilities and other entries. */
export function purchases(p: DetailPlayer, isShopItem: (id: number) => boolean): Purchase[] {
  return (p.items ?? [])
    .filter((i) => isShopItem(i.item_id))
    .map((i) => ({ itemId: i.item_id, time: i.game_time_s, sold: i.sold_time_s ? i.sold_time_s : null }))
    .sort((a, b) => a.time - b.time);
}

export type Death = { time: number; killerHeroId: number | null; timeToKill: number | null };

/** One player's deaths with the killer's hero, found through the killer's player slot. */
export function deaths(p: DetailPlayer, players: DetailPlayer[]): Death[] {
  const heroBySlot = new Map(players.filter((q) => q.player_slot != null).map((q) => [q.player_slot!, q.hero_id]));
  return (p.death_details ?? [])
    .map((d) => ({
      time: d.game_time_s,
      killerHeroId: d.killer_player_slot != null ? (heroBySlot.get(d.killer_player_slot) ?? null) : null,
      timeToKill: d.time_to_kill_s ?? null,
    }))
    .sort((a, b) => a.time - b.time);
}

// ---------------------------------------------------------------- damage by source

/** The parts of the match's damage matrix the detail reads (`CMsgMatchPlayerDamageMatrix`). */
export type DamageMatrix = {
  damage_dealers?:
    | {
        dealer_player_slot: number;
        damage_sources?: { source_details_index: number; damage_to_players?: { target_player_slot: number; damage?: number[] | null }[] | null }[] | null;
      }[]
    | null;
  source_details?: { stat_type?: number[] | null; source_name?: string[] | null } | null;
};

/** `EStatType`: only damage counts here (healing, mitigation and crowd control are other rows). */
const STAT_DAMAGE = 0;
/**
 * Rows that add the named sources up again by the game's own grouping. Their sum is the
 * player's hero damage; the named rows can miss a little ("UnknownAbility").
 */
const SUM_ROWS = new Set(["Bullet", "Ability", "Melee", "Misc"]);

export type DamageSource = { name: string; damage: number; crit: number };
export type DamageBreakdown = { total: number; sources: DamageSource[] };

/**
 * One player's damage to enemy heroes by named source: weapon, each ability, each item. Each
 * dealer's rows hold a running total per target; the last value is the match total. A source's
 * `_crit` row is its critical part and is folded into the source.
 */
export function damageBySource(matrix: DamageMatrix | null | undefined, player: DetailPlayer, players: DetailPlayer[]): DamageBreakdown | null {
  const names = matrix?.source_details?.source_name;
  const types = matrix?.source_details?.stat_type;
  const dealer = matrix?.damage_dealers?.find((d) => d.dealer_player_slot === player.player_slot);
  if (!names || !types || !dealer || player.player_slot == null) return null;
  const enemySlots = new Set(players.filter((p) => p.team !== player.team && p.player_slot != null).map((p) => p.player_slot!));
  let summed = 0;
  const sources = new Map<string, DamageSource>();
  for (const source of dealer.damage_sources ?? []) {
    const i = source.source_details_index;
    if (types[i] !== STAT_DAMAGE) continue;
    const name = names[i];
    if (!name) continue;
    let damage = 0;
    for (const target of source.damage_to_players ?? []) {
      const series = target.damage;
      if (enemySlots.has(target.target_player_slot) && series?.length) damage += series[series.length - 1]!;
    }
    if (!damage) continue;
    if (SUM_ROWS.has(name)) {
      summed += damage;
      continue;
    }
    if (name === "UnknownAbility") continue;
    const crit = name.endsWith("_crit");
    const base = crit ? name.slice(0, -"_crit".length) : name;
    const entry = sources.get(base) ?? { name: base, damage: 0, crit: 0 };
    entry.damage += damage;
    if (crit) entry.crit += damage;
    sources.set(base, entry);
  }
  const total = summed || [...sources.values()].reduce((a, s) => a + s.damage, 0);
  if (!total) return null;
  return { total, sources: [...sources.values()].sort((a, b) => b.damage - a.damage) };
}
