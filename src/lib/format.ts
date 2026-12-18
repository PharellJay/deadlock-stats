import { ApiCallError } from "./api";

export function pct(wins: number, total: number, digits = 1): string {
  if (!total) return "–";
  return `${((wins / total) * 100).toFixed(digits)}%`;
}

/** A rate from 0 to 1 as a percentage: `0.523` → `52.3%`. */
export function percent(rate: number, digits = 1): string {
  return `${(rate * 100).toFixed(digits)}%`;
}

/** A difference of rates in percentage points, signed, ASCII only (it ends up in build codes). */
export function signedPoints(delta: number, digits = 1): string {
  return `${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(digits)}`;
}

/** The game's name for team 0 or 1. */
export function teamName(team: number): string {
  return team === 0 ? "Amber Hand" : "Sapphire Flame";
}

export function compact(n: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function duration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function timeAgo(unixSeconds: number): string {
  const diff = Date.now() / 1000 - unixSeconds;
  if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  const days = Math.round(diff / 86400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** Wilson lower bound, so heroes with few matches don't top the list by luck. */
export function wilsonLower(wins: number, total: number, z = 1.96): number {
  if (!total) return 0;
  const p = wins / total;
  const denom = 1 + (z * z) / total;
  const centre = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return (centre - margin) / denom;
}

export function errorText(error: unknown): string {
  if (error instanceof ApiCallError) {
    const prefix = error.status ? `HTTP ${error.status}: ` : "";
    const retry = error.retryAfterS ? ` (retry possible in ${error.retryAfterS} s)` : "";
    return `${prefix}${error.message}${retry}`;
  }
  return error instanceof Error ? error.message : String(error);
}
