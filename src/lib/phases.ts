// How a player does in the lane, the mid game and the late game against the usual of a rank. Pure,
// tested in tests/phases.test.mjs.
import type { Snapshot } from "./strengths";

/** Laning ends around here. Like the end of the mid game, a time at which the game takes a snapshot. */
export const LANE_END_S = 540;
export const MID_END_S = 1500;

export const PHASES = [
  { id: "lane", label: "Lane", from: 0, to: LANE_END_S },
  { id: "mid", label: "Mid game", from: LANE_END_S, to: MID_END_S },
  { id: "late", label: "Late game", from: MID_END_S, to: 2100 },
] as const;

export type PhaseNumber = keyof Snapshot;
/** `tone` stays "even" while the difference is under a tenth of the usual. */
export type PhaseCell = { own: number; usual: number; matches: number; tone: "good" | "bad" | "even" };

/** Matches that ended before a phase did say nothing about it, and this many are needed for an average. */
const MIN_MATCHES = 5;
const EVEN = 0.1;

/** One number per phase: what the player gained in it on average beside the rank; null without enough matches. */
export function phaseRow(id: PhaseNumber, matches: { snapshots: Map<number, Snapshot> }[], rank: Map<number, Snapshot>): (PhaseCell | null)[] {
  const gained = (at: Map<number, Snapshot>, from: number, to: number): number | null => {
    const end = at.get(to);
    const start = from === 0 ? null : at.get(from);
    return end && start !== undefined ? end[id] - (start?.[id] ?? 0) : null;
  };
  return PHASES.map(({ from, to }) => {
    const usual = gained(rank, from, to);
    const own = matches.map((m) => gained(m.snapshots, from, to)).filter((v): v is number => v != null);
    if (usual == null || usual <= 0 || own.length < MIN_MATCHES) return null;
    const average = own.reduce((a, b) => a + b, 0) / own.length;
    const ahead = ((average - usual) / usual) * (id === "deaths" ? -1 : 1);
    return { own: average, usual, matches: own.length, tone: ahead >= EVEN ? "good" : ahead <= -EVEN ? "bad" : "even" };
  });
}
