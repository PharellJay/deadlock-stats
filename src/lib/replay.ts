// The map replay of a finished match: where every player was each second, and what happened when.
// Positions come from the match metadata, made compact by `matchcache.rs`. Pure functions, so they
// are tested.

import type { Moment } from "./recordings";
import { soulsAt, START, type SoulsPoint } from "./souls.ts";

export type ReplayData = {
  /** Half the side of the map square, in game units. */
  radius: number;
  /** Largest value in `x` and `y`: the map's right and lower edge. */
  steps: number;
  /** One point per second; -1 where the player was dead. */
  players: { player_slot: number; x: number[]; y: number[] }[];
};

/** `game_mode` of the regular match; Street Brawl has a map and rounds of its own. */
export const REGULAR_MODE = 1;

type Point3 = { x: number; y: number };
export type ReplayDeath = {
  game_time_s: number;
  killer_player_slot?: number | null;
  death_duration_s?: number | null;
  death_pos?: Point3 | null;
};
export type ReplayPlayer = { player_slot?: number | null; hero_id: number; team: number; death_details?: ReplayDeath[] | null };
export type ReplayObjective = { team: number; team_objective_id: number; destroyed_time_s?: number | null };
export type ReplayMidBoss = { team_killed?: number | null; destroyed_time_s: number };

/** A place on the map, both axes from 0 to 1 (left to right, top to bottom). */
export type MapPoint = { x: number; y: number };

/** One player's way: a point per game second, NaN while dead. */
export type Track = { slot: number; heroId: number; team: number; x: Float32Array; y: Float32Array };

type Gap = { start: number; length: number };

function gapsOf(x: number[]): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 0; i < x.length; i++) {
    if (x[i]! >= 0) continue;
    const start = i;
    while (i < x.length && x[i]! < 0) i++;
    gaps.push({ start, length: i - start });
  }
  return gaps;
}

/** How far a gap may differ from the death's respawn time and still be that death. */
const GAP_TOLERANCE_S = 3;

/**
 * Which sample belongs to which game second. Most players have exactly one sample per second, but
 * some have up to two minutes too many, spread over the match, so their track runs late. A death
 * is known to the second and shows as a gap, so gaps and deaths are paired up and the drift
 * between two of them is spread evenly.
 */
export function sampleIndex(x: number[], deaths: ReplayDeath[], durationS: number): Int32Array {
  const last = x.length - 1;
  const extra = Math.max(0, last - durationS);
  const anchors: { time: number; drift: number }[] = [{ time: 0, drift: 0 }];
  if (extra > 0) {
    const gaps = gapsOf(x);
    let next = 0;
    let drift = 0;
    for (const d of [...deaths].sort((a, b) => a.game_time_s - b.game_time_s)) {
      const time = d.game_time_s + 1;
      const respawn = d.death_duration_s;
      const found = gaps.findIndex(
        (g, i) =>
          i >= next &&
          g.start - time >= drift - 1 &&
          g.start - time <= extra + 1 &&
          (respawn == null || Math.abs(g.length - respawn) <= GAP_TOLERANCE_S || g.start + g.length > last),
      );
      if (found < 0) continue;
      const gap = gaps[found]!;
      drift = Math.min(extra, Math.max(drift, gap.start - time));
      next = found + 1;
      // Nothing is added while the player is dead.
      anchors.push({ time, drift }, { time: Math.min(durationS, time + gap.length), drift });
    }
    anchors.push({ time: durationS, drift: extra });
  }
  const index = new Int32Array(durationS + 1);
  let a = 0;
  for (let t = 0; t <= durationS; t++) {
    while (a + 1 < anchors.length && anchors[a + 1]!.time <= t) a++;
    const from = anchors[a]!;
    const to = anchors[a + 1];
    const share = to && to.time > from.time ? (t - from.time) / (to.time - from.time) : 0;
    index[t] = Math.min(last, Math.round(t + from.drift + (to ? (to.drift - from.drift) * share : 0)));
  }
  return index;
}

export function tracks(data: ReplayData, players: ReplayPlayer[], durationS: number): Track[] {
  const bySlot = new Map(data.players.map((p) => [p.player_slot, p]));
  return players.flatMap((p) => {
    const path = p.player_slot != null ? bySlot.get(p.player_slot) : undefined;
    if (!path || path.x.length === 0) return [];
    const index = sampleIndex(path.x, p.death_details ?? [], durationS);
    const axis = (raw: number[]) => Float32Array.from(index, (i) => (raw[i] == null || raw[i]! < 0 ? NaN : raw[i]! / data.steps));
    return [{ slot: path.player_slot, heroId: p.hero_id, team: p.team, x: axis(path.x), y: axis(path.y) }];
  });
}

/** More than this share of the map in one second is a teleport or a respawn, not a run or a zipline. */
const JUMP = 0.12;

/** Where the player is at `time`, between two samples if they moved; null while dead. */
export function positionAt(track: Track, time: number): MapPoint | null {
  const i = Math.min(track.x.length - 1, Math.max(0, Math.floor(time)));
  const x = track.x[i]!;
  const y = track.y[i]!;
  if (Number.isNaN(x)) return null;
  const x2 = track.x[i + 1] ?? NaN;
  const y2 = track.y[i + 1] ?? NaN;
  if (Number.isNaN(x2) || Math.hypot(x2 - x, y2 - y) > JUMP) return { x, y };
  const part = time - i;
  return { x: x + (x2 - x) * part, y: y + (y2 - y) * part };
}

// ---------------------------------------------------------------- what happened

export type KillEvent = { kind: "kill"; time: number; until: number; team: number; killer: number | null; victim: number; at: MapPoint | null };
export type ObjectiveEvent = { kind: "objective"; time: number; team: number; id: number; label: string };
export type FightEvent = { kind: "fight"; time: number; until: number; kills: [number, number]; slots: number[] };
export type ReplayEvent = KillEvent | ObjectiveEvent | FightEvent;

const other = (team: number) => (team === 0 ? 1 : 0);

/** The mid boss has no objective id of its own. */
export const MID_BOSS = -1;

/** Objectives count the lanes 1 to 4 from left to right, unlike the game's lane colour numbers. */
const LANES = ["yellow", "green", "blue", "purple"];

/** `ECitadelTeamObjective`: what the id stands for. */
export function objectiveLabel(id: number): string {
  const lane = (first: number) => `, ${LANES[id - first]} lane`;
  if (id === MID_BOSS) return "Mid boss";
  if (id === 0) return "Patron";
  if (id <= 4) return `Guardian${lane(1)}`;
  if (id <= 8) return `Walker${lane(5)}`;
  if (id === 9) return "Patron weakened";
  if (id <= 11) return "Shrine";
  if (id <= 15) return `Base guardians${lane(12)}`;
  return "Objective";
}

/** `objective_positions` of `/v1/assets/map`: the upper left corner of each objective's picture. */
export type ObjectivePositions = Record<string, { left_relative: number; top_relative: number }>;

/** The middle of an objective on the map; null for the ones the map has no place for. */
export function objectivePlace(positions: ObjectivePositions, team: number, id: number): MapPoint | null {
  const name = id === 0 ? "core" : id >= 1 && id <= 4 ? `tier1_${id}` : id >= 5 && id <= 8 ? `tier2_${id - 4}` : id === 9 ? "titan" : null;
  const corner = name ? positions[`team${team}_${name}`] : undefined;
  if (!corner) return null;
  // Half the picture: 10 % of the map, the base 30 × 8 %. Checked against where attackers stood.
  const [dx, dy] = id === 0 ? [0.15, 0.04] : [0.05, 0.05];
  return { x: corner.left_relative + dx, y: corner.top_relative + dy };
}

/** Whether the match was played on the map in `positions`: older maps had a fourth lane. */
export function onThisMap(positions: ObjectivePositions, objectives: ReplayObjective[]): boolean {
  return objectives.length > 0 && objectives.every((o) => o.team_objective_id < 1 || o.team_objective_id > 8 || objectivePlace(positions, o.team, o.team_objective_id) !== null);
}

/** Every kill, in order. A death without an enemy hero behind it still counts for the other team. */
export function killEvents(players: ReplayPlayer[], radius: number): KillEvent[] {
  const slots = new Set(players.map((p) => p.player_slot));
  return players
    .flatMap((p) =>
      (p.death_details ?? []).map(
        (d): KillEvent => ({
          kind: "kill",
          time: d.game_time_s,
          until: d.game_time_s + (d.death_duration_s ?? 0),
          team: other(p.team),
          killer: d.killer_player_slot != null && slots.has(d.killer_player_slot) ? d.killer_player_slot : null,
          victim: p.player_slot ?? -1,
          at: d.death_pos ? { x: (d.death_pos.x + radius) / (2 * radius), y: (radius - d.death_pos.y) / (2 * radius) } : null,
        }),
      ),
    )
    .sort((a, b) => a.time - b.time);
}

/** Destroyed objectives and mid boss kills, in order; `team` is the side that scored. */
export function objectiveEvents(objectives: ReplayObjective[], midBoss: ReplayMidBoss[]): ObjectiveEvent[] {
  const taken = objectives
    .filter((o) => (o.destroyed_time_s ?? 0) > 0)
    .map(
      (o): ObjectiveEvent => ({
        kind: "objective",
        time: o.destroyed_time_s ?? 0,
        team: other(o.team),
        id: o.team_objective_id,
        label: objectiveLabel(o.team_objective_id),
      }),
    );
  const boss = midBoss
    .filter((b) => b.team_killed === 0 || b.team_killed === 1)
    .map((b): ObjectiveEvent => ({ kind: "objective", time: b.destroyed_time_s, team: b.team_killed ?? 0, id: MID_BOSS, label: objectiveLabel(MID_BOSS) }));
  return [...taken, ...boss].sort((a, b) => a.time - b.time);
}

/** A fight goes on while the next kill comes this soon and this close to the last one. */
const FIGHT_GAP_S = 20;
const FIGHT_DISTANCE = 0.2;
export const FIGHT_KILLS = 3;

/** Team fights: at least three kills in a row, each soon after and close to an earlier one. */
export function fightEvents(kills: KillEvent[]): FightEvent[] {
  const groups: KillEvent[][] = [];
  for (const k of kills) {
    const group = groups.find((g) =>
      g.some((o) => k.time - o.time <= FIGHT_GAP_S && (!k.at || !o.at || Math.hypot(k.at.x - o.at.x, k.at.y - o.at.y) <= FIGHT_DISTANCE)),
    );
    if (group) group.push(k);
    else groups.push([k]);
  }
  return groups
    .filter((g) => g.length >= FIGHT_KILLS)
    .map((g): FightEvent => {
      const team0 = g.filter((k) => k.team === 0).length;
      return {
        kind: "fight",
        time: g[0]!.time,
        until: g[g.length - 1]!.time,
        kills: [team0, g.length - team0],
        slots: [...new Set(g.flatMap((k) => (k.killer == null ? [k.victim] : [k.killer, k.victim])))],
      };
    });
}

/**
 * What the timeline shows, in match seconds: one player's kills and deaths, or with `slot` null those of
 * the home team; objectives and fights always, seen from that side.
 */
export function replayMoments(players: ReplayPlayer[], kills: KillEvent[], objectives: ObjectiveEvent[], fights: FightEvent[], slot: number | null, homeTeam: number): Moment[] {
  const heroOf = (of: number | null) => players.find((p) => of != null && p.player_slot === of)?.hero_id ?? null;
  const team = players.find((p) => slot != null && p.player_slot === slot)?.team ?? homeTeam;
  const moment = (kind: Moment["kind"], at: number, ours: boolean, rest: Partial<Moment> = {}): Moment => ({ kind, at, heroId: null, label: null, ours, marker: null, ...rest });
  const own = kills.flatMap((k): Moment[] => {
    if (slot == null ? k.team === team : k.killer === slot) return [moment("kill", k.time, true, { heroId: heroOf(k.victim) })];
    if (slot == null || k.victim === slot) return [moment("death", k.time, false, { heroId: heroOf(k.killer) })];
    return [];
  });
  const taken = objectives.map((o) => moment("objective", o.time, o.team === team, { label: o.label }));
  const fought = fights.map((f) => {
    const [us, them] = team === 0 ? f.kills : [f.kills[1], f.kills[0]];
    return moment("fight", f.time, us >= them, { label: `${us} : ${them}` });
  });
  return [...own, ...taken, ...fought].sort((a, b) => a.at - b.at);
}

type SnapshotSouls = { time_stamp_s: number; net_worth: number };

/** Everyone's souls over the match, in the order of `players`. */
export function soulsCurves(players: { stats?: SnapshotSouls[] | null }[]): SoulsPoint[][] {
  return players.map((p) => [START, ...(p.stats ?? []).filter((s) => s.time_stamp_s > START.timeS).map((s) => ({ timeS: s.time_stamp_s, souls: s.net_worth })).sort((a, b) => a.timeS - b.timeS)]);
}

/** One player at a moment; `back` counts the seconds until the respawn, null while alive. */
export type PlayerState<P> = { player: P; kills: number; deaths: number; souls: number | null; back: number | null };

export function statesAt<P extends ReplayPlayer>(players: P[], kills: KillEvent[], curves: SoulsPoint[][], time: number): PlayerState<P>[] {
  const so = kills.filter((k) => k.time <= time);
  return players.map((player, i) => {
    const died = so.filter((k) => k.victim === player.player_slot);
    const until = died.at(-1)?.until ?? 0;
    const curve = curves[i] ?? [];
    return {
      player,
      kills: so.filter((k) => k.killer != null && k.killer === player.player_slot).length,
      deaths: died.length,
      souls: time < START.timeS ? START.souls : (soulsAt(curve, time) ?? curve.at(-1)?.souls ?? null),
      back: until > time ? Math.ceil(until - time) : null,
    };
  });
}
