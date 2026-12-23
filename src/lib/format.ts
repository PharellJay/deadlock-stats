import { ApiCallError } from "./api";

// Kept, because making a formatter is slow and the tables format hundreds of numbers per render.
const WHOLE = new Intl.NumberFormat("en-US");
const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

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

/** A whole count with thousands separators: `12345` → `12,345`. */
export function count(n: number): string {
  return WHOLE.format(n);
}

/** A number in the way it is read: souls whole, kills with one decimal, accuracy as a share. */
export function formatNumber(kind: "whole" | "tenth" | "share", n: number): string {
  return kind === "share" ? `${(n * 100).toFixed(1)}%` : kind === "tenth" ? n.toFixed(1) : count(Math.round(n));
}

/** Kills plus assists per death. */
export function kda(s: { kills: number; deaths: number; assists: number }, digits = 2): string {
  return ((s.kills + s.assists) / Math.max(1, s.deaths)).toFixed(digits);
}

/** A rough time in whole minutes: `437` → `~7 min`. */
export function aboutMinutes(seconds: number): string {
  return `~${Math.max(1, Math.round(seconds / 60))} min`;
}

export function compact(n: number): string {
  return COMPACT.format(n);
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
    if (error.status === 429) return `Too many requests. Try again ${error.retryAfterS ? `in ${error.retryAfterS} s` : "in a moment"}.`;
    if (error.status && error.status >= 500) return "deadlock-api.com is not answering. Try again in a moment.";
    const prefix = error.status ? `HTTP ${error.status}: ` : "";
    const retry = error.retryAfterS ? ` (retry possible in ${error.retryAfterS} s)` : "";
    return `${prefix}${error.message}${retry}`;
  }
  return error instanceof Error ? error.message : String(error);
}
