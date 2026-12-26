// Souls over a match against the usual of a rank: the curve between the game's snapshot times, for
// the overlay's live comparison and the profile's chart. Pure, tested in tests/souls.test.mjs.
import type { LiveBoard, LivePlayer } from "./api";

/** Average souls (net worth) at a moment of the match. */
export type SoulsPoint = { timeS: number; souls: number };

/**
 * Everyone starts with these, and nobody can earn more before the first troopers meet: in 60 matches
 * from 2026-12-24 the earliest player had souls to spend at 0:44, the first death came at 0:46.
 */
export const START: SoulsPoint = { timeS: 45, souls: 600 };

/** The game takes its snapshots at these times (and at the end of the match). */
export const SNAPSHOT_TIMES_S = [180, 540, 900, 1500, 2100, 2700] as const;

/** Fewer players than this at a time are no average of a rank. */
export const MIN_CURVE_SAMPLES = 200;

export function rankCurve(points: { game_time: number; net_worth_avg: number; samples: number }[]): SoulsPoint[] {
  const known = points
    .filter((p) => p.samples >= MIN_CURVE_SAMPLES && p.game_time > 0)
    .map((p) => ({ timeS: p.game_time, souls: p.net_worth_avg }))
    .sort((a, b) => a.timeS - b.timeS);
  return known.length ? [START, ...known] : [];
}

/**
 * The curve's value at `timeS`, or null before anyone earns souls and past its last point. Income grows during a match, so a
 * straight line between two snapshots runs above the real curve; this follows the slope at both ends.
 */
export function soulsAt(curve: SoulsPoint[], timeS: number): number | null {
  const last = curve[curve.length - 1];
  if (!last || curve.length < 2 || timeS < curve[0]!.timeS || timeS > last.timeS) return null;
  const hi = Math.max(1, curve.findIndex((p) => p.timeS >= timeS));
  const slope = (i: number) => {
    const a = curve[Math.max(0, i - 1)]!;
    const b = curve[Math.min(curve.length - 1, i + 1)]!;
    return (b.souls - a.souls) / (b.timeS - a.timeS);
  };
  const a = curve[hi - 1]!;
  const b = curve[hi]!;
  const h = b.timeS - a.timeS;
  const t = (timeS - a.timeS) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * a.souls + (t3 - 2 * t2 + t) * h * slope(hi - 1) + (3 * t2 - 2 * t3) * b.souls + (t3 - t2) * h * slope(hi)
  );
}

/** `12345` → `12.3k`, `850` → `850`. */
export function shortSouls(n: number): string {
  const whole = Math.round(Math.abs(n) / 10) * 10;
  return whole >= 1000 ? `${(whole / 1000).toFixed(1)}k` : String(whole);
}

/** `850` → `+850`, `-1230` → `−1.2k`. */
export function signedSouls(n: number): string {
  const text = shortSouls(n);
  return text === "0" ? "±0" : `${n > 0 ? "+" : "−"}${text}`;
}

/** The rank tier most of these badges sit around, for players without a rank of their own. */
export function levelOf(badges: (number | null | undefined)[]): number | null {
  const known = badges.filter((b): b is number => b != null && b > 10).map((b) => Math.floor(b / 10) + ((b % 10) - 1) / 6);
  if (!known.length) return null;
  return Math.floor(known.reduce((a, b) => a + b, 0) / known.length);
}

/** A player's own average at the snapshot times, from matches that lasted that long. */
export function ownCurve(matches: { snapshots: Map<number, { souls: number }> }[], minMatches = 5): (SoulsPoint & { matches: number })[] {
  return SNAPSHOT_TIMES_S.flatMap((timeS) => {
    const values = matches.map((m) => m.snapshots.get(timeS)?.souls).filter((v): v is number => v != null);
    return values.length < minMatches ? [] : [{ timeS, souls: values.reduce((a, b) => a + b, 0) / values.length, matches: values.length }];
  });
}

/** Both teams' souls, the own team first; null while anyone's are missing. */
export function teamSouls(board: LiveBoard | null): { own: number; enemy: number } | null {
  if (!board) return null;
  let [own, enemy] = [0, 0];
  for (const p of board.players) {
    if (p.souls == null) return null;
    if (p.side === "enemy") enemy += p.souls;
    else own += p.souls;
  }
  return own > 0 && enemy > 0 ? { own, enemy } : null;
}

/** The enemy with the most souls. */
export function richestEnemy(board: LiveBoard | null): LivePlayer | null {
  const enemies = (board?.players ?? []).filter((p) => p.side === "enemy" && p.souls != null);
  return enemies.sort((a, b) => (b.souls ?? 0) - (a.souls ?? 0))[0] ?? null;
}
