import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useEffect, useSyncExternalStore } from "react";
import { errorText } from "./format";

// Updates come from the latest GitHub release (latest.json, signed with the project's key).
// Deadlock Stats only looks; installing is always the user's click.

export type UpdateState = {
  phase: "idle" | "checking" | "none" | "available" | "downloading" | "error";
  version?: string;
  /** 0..1 while downloading, when the size is known. */
  progress?: number;
  error?: string;
};

let state: UpdateState = { phase: "idle" };
let pending: Update | null = null;
const listeners = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  listeners.forEach((l) => l());
}

const busy = () => state.phase === "checking" || state.phase === "downloading";

export async function checkForUpdate(): Promise<void> {
  if (busy()) return;
  // An update already on offer stays there while the background check runs, and when it fails.
  const offered = state.phase === "available";
  if (!offered) set({ ...state, phase: "checking", error: undefined });
  try {
    const found = await check();
    // The one on offer can be installing by now.
    if (offered && busy()) return;
    pending = found;
    set(found ? { phase: "available", version: found.version } : { phase: "none" });
  } catch (e) {
    if (offered) return;
    set({ phase: "error", error: checkError(errorText(e)) });
  }
}

/** The plugin says "valid release JSON" when GitHub has no published release with update files. */
function checkError(text: string): string {
  return /valid release JSON/i.test(text) ? "GitHub has no published release with update files yet." : text;
}

/** Downloads and installs the update, then restarts Deadlock Stats into it. */
export async function installUpdate(): Promise<void> {
  if (!pending || state.phase !== "available") return;
  const version = pending.version;
  let total = 0;
  let done = 0;
  set({ ...state, phase: "downloading", progress: undefined });
  try {
    await pending.downloadAndInstall((event) => {
      if (event.event === "Started") total = event.data.contentLength ?? 0;
      else if (event.event === "Progress") {
        done += event.data.chunkLength;
        if (total) set({ ...state, progress: done / total });
      }
    });
    await relaunch();
  } catch (e) {
    set({ phase: "error", version, error: errorText(e) });
  }
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 6 * 3600_000;

/** Looks for a new version shortly after the start and every six hours. Main window only. */
export function useUpdateChecks() {
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const first = window.setTimeout(() => void checkForUpdate(), FIRST_CHECK_MS);
    const every = window.setInterval(() => void checkForUpdate(), EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, []);
}
