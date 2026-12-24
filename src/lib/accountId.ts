// Which account a search text means. Pure, so `pnpm test:web` runs it.

const STEAM_ID64_BASE = 76561197960265728n;

/** Reads an account id, a SteamID64, a [U:1:…] id, or a profile link with one of them; null for a name, also one with digits in it. */
export function parseAccountId(text: string): number | null {
  const digits = text.trim().match(/^(\d{5,20})$|^\[?U:1:(\d{5,20})\]?$|\/(\d{5,20})(?=[/?#]|$)/i);
  const id = digits?.[1] ?? digits?.[2] ?? digits?.[3];
  if (!id) return null;
  const n = BigInt(id);
  if (n > STEAM_ID64_BASE) return Number(n - STEAM_ID64_BASE);
  return n < 4294967296n ? Number(n) : null;
}
