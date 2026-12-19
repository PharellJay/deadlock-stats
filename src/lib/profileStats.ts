// What the profile derives from a player's matches: the game mode filter, the rank points to the
// next subrank, how the player does over a play session, and short notes on form and heroes.
// Pure functions, so they are tested (tests/profileStats.test.mjs).

export type ModeId = "all" | "ranked" | "normal" | "brawl";
/** A match's mode: private lobbies, bot matches and the like are "other" and only count in Overall. */
export type MatchModeKind = Exclude<ModeId, "all"> | "other";

export type ModeFilter = {
  id: ModeId;
  label: string;
  /** The same choice as query parameters of the API's player stats endpoints. */
  params: { game_mode?: string; match_mode?: string };
};

export const MODES: ModeFilter[] = [
  { id: "all", label: "Overall", params: { game_mode: "normal,street_brawl" } },
  { id: "ranked", label: "Ranked", params: { game_mode: "normal", match_mode: "ranked" } },
  { id: "normal", label: "Normal", params: { game_mode: "normal", match_mode: "unranked" } },
  { id: "brawl", label: "Street Brawl", params: { game_mode: "street_brawl" } },
];

/**
 * From the match history's numbers: match_mode 1 unranked, 2 private lobby, 3 bots, 4 ranked;
 * game_mode 1 normal, 4 Street Brawl.
 */
export function modeOfHistory(matchMode: number | null | undefined, gameMode: number | null | undefined): MatchModeKind {
  if (gameMode === 4) return "brawl";
  if (matchMode === 4) return "ranked";
  if (matchMode === 1) return "normal";
  return "other";
}

/** From the names the bulk metadata ("Ranked", "StreetBrawl") or the game log use. */
export function modeOfName(matchMode: string | null | undefined, gameMode?: string | null): MatchModeKind | null {
  const g = (gameMode ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const m = (matchMode ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (g === "streetbrawl" || m === "streetbrawl") return "brawl";
  if (m === "ranked" || m === "calibration") return "ranked";
  if (m === "unranked") return "normal";
  if (!m || m === "unknown") return null;
  return "other";
}

export function inMode(kind: MatchModeKind | null, mode: ModeId): boolean {
  return mode === "all" || kind === mode;
}

// ---------------------------------------------------------------- rank points

export type LastRankedMatch = {
  player_rank_final_flat_progress?: number | null;
  player_rank_initial_calibration_games?: number | null;
  player_rank_initial_demotion_protection_games?: number | null;
  player_rank_consumed_demotion_protection?: boolean | null;
};

export type RankProgress = {
  /** Points into the current subrank, and the subrank's size. */
  into: number;
  size: number;
  /** Wins at the season's base grant to the next subrank, rounded up. */
  winsToNext: number | null;
  /** Placement matches still to play. */
  calibrationLeft: number;
  /** Losses the rank is still protected against. */
  protectionLeft: number;
};

/** Default subrank sizes of Beta Season 2: five subranks of 1000 points, the sixth 1500. */
export const DEFAULT_SUBRANK_POINTS = [1000, 1000, 1000, 1000, 1000, 1500];
/** Eternus places players by percentile; it has no fixed points. */
export const ETERNUS_TIER = 11;

/**
 * Where the last ranked match left the player inside their subrank. Rank points run on from
 * 0 at Initiate I: each tier spends the sum of `subrankPoints`. None for Eternus, unranked
 * players, or when the points do not fit the badge (the API's numbers disagree).
 */
export function rankProgress(
  badge: number | null | undefined,
  last: LastRankedMatch | null | undefined,
  subrankPoints: number[] = DEFAULT_SUBRANK_POINTS,
  winGrant: number | null = 350,
): RankProgress | null {
  const flat = last?.player_rank_final_flat_progress;
  const calibrationLeft = Math.max(0, (last?.player_rank_initial_calibration_games ?? 0) - 1);
  const protectionLeft = Math.max(
    0,
    (last?.player_rank_initial_demotion_protection_games ?? 0) - (last?.player_rank_consumed_demotion_protection ? 1 : 0),
  );
  if (!badge || flat == null) return null;
  const tier = Math.floor(badge / 10);
  const sub = badge % 10;
  if (tier < 1 || tier >= ETERNUS_TIER || sub < 1 || sub > subrankPoints.length) return null;
  const perTier = subrankPoints.reduce((a, b) => a + b, 0);
  const base = (tier - 1) * perTier + subrankPoints.slice(0, sub - 1).reduce((a, b) => a + b, 0);
  const size = subrankPoints[sub - 1]!;
  const into = flat - base;
  if (into < 0 || into >= size) return null;
  return {
    into,
    size,
    winsToNext: winGrant ? Math.ceil((size - into) / winGrant) : null,
    calibrationLeft,
    protectionLeft,
  };
}

// ---------------------------------------------------------------- sessions

/** A match the session and note functions read: newest first, like the profile's list. */
export type PlayedMatch = { startTime: number; durationS: number | null; won: boolean | null; heroId: number | null };

/** A break longer than this between two matches starts a new play session. */
export const SESSION_GAP_S = 90 * 60;
/** Slots of the session chart: 1st, 2nd … and the last one for every match after. */
export const SESSION_SLOTS = 5;
/** Fewer decided matches than this in a slot is noise. */
export const MIN_SLOT_MATCHES = 5;

/** Matches grouped into play sessions, each oldest first; the newest session comes first. */
export function sessions(matches: PlayedMatch[]): PlayedMatch[][] {
  const oldestFirst = [...matches].sort((a, b) => a.startTime - b.startTime);
  const out: PlayedMatch[][] = [];
  let current: PlayedMatch[] = [];
  let lastEnd = -Infinity;
  for (const m of oldestFirst) {
    if (m.startTime - lastEnd > SESSION_GAP_S && current.length) {
      out.push(current);
      current = [];
    }
    current.push(m);
    lastEnd = m.startTime + (m.durationS ?? 0);
  }
  if (current.length) out.push(current);
  return out.reverse();
}

export type SessionSlot = { slot: number; wins: number; matches: number };

/** Win rate by position in the session: the first match of a session, the second, … the 5th and later. */
export function sessionSlots(list: PlayedMatch[][]): SessionSlot[] {
  const slots = Array.from({ length: SESSION_SLOTS }, (_, i) => ({ slot: i + 1, wins: 0, matches: 0 }));
  for (const session of list) {
    session.forEach((m, i) => {
      if (m.won == null) return;
      const s = slots[Math.min(i, SESSION_SLOTS - 1)]!;
      s.matches++;
      if (m.won) s.wins++;
    });
  }
  return slots;
}

export type CurrentSession = { wins: number; losses: number; matches: number; startedAt: number; active: boolean };

/** The newest session, and whether it is still going (its last match ended less than the gap ago). */
export function currentSession(list: PlayedMatch[][], now: number): CurrentSession | null {
  const newest = list[0];
  if (!newest?.length) return null;
  const last = newest[newest.length - 1]!;
  const wins = newest.filter((m) => m.won === true).length;
  const losses = newest.filter((m) => m.won === false).length;
  return {
    wins,
    losses,
    matches: newest.length,
    startedAt: newest[0]!.startTime,
    active: now - (last.startTime + (last.durationS ?? 0)) <= SESSION_GAP_S,
  };
}

/**
 * The slot after which the win rate falls clearly below the slots before it, if any: "after 3
 * matches you win less". Each side needs enough matches, and the drop must be 5 points or more.
 */
export function sessionDrop(slots: SessionSlot[]): { after: number; before: number; later: number } | null {
  let best: { after: number; before: number; later: number; gap: number } | null = null;
  for (let cut = 1; cut < slots.length; cut++) {
    const head = slots.slice(0, cut);
    const tail = slots.slice(cut);
    const hm = head.reduce((a, s) => a + s.matches, 0);
    const tm = tail.reduce((a, s) => a + s.matches, 0);
    if (hm < MIN_SLOT_MATCHES * 2 || tm < MIN_SLOT_MATCHES * 2) continue;
    const before = head.reduce((a, s) => a + s.wins, 0) / hm;
    const later = tail.reduce((a, s) => a + s.wins, 0) / tm;
    const gap = before - later;
    if (gap >= 0.05 && (!best || gap > best.gap)) best = { after: cut, before, later, gap };
  }
  return best && { after: best.after, before: best.before, later: best.later };
}

// ---------------------------------------------------------------- notes

export type HeroRecord = { heroId: number; matches: number; wins: number };

export type Insight =
  | { kind: "streak"; won: boolean; n: number }
  | { kind: "form"; recent: number; overall: number; n: number }
  | { kind: "comfort"; heroId: number; rate: number; matches: number; overall: number }
  | { kind: "trap"; heroId: number; rate: number; matches: number; overall: number }
  | { kind: "session"; after: number; before: number; later: number };

/** Heroes need this many matches before a note calls them a comfort pick or a trap. */
export const MIN_HERO_MATCHES = 15;

/**
 * Up to four notes worth a glance, strongest first: three or more losses in a row, recent form
 * clearly off the usual, the hero that wins most and the often played hero that loses most
 * (against the player's own win rate), and a drop over a session.
 */
export function insights(matches: PlayedMatch[], heroes: HeroRecord[], slots: SessionSlot[]): Insight[] {
  const out: Insight[] = [];
  const decided = matches.filter((m) => m.won != null);
  const first = decided[0]?.won;
  if (first != null) {
    let n = 0;
    while (n < decided.length && decided[n]!.won === first) n++;
    // The streak tile shows wins already; a losing run gets a note with advice.
    if (n >= 3 && !first) out.push({ kind: "streak", won: first, n });
  }
  const totalMatches = heroes.reduce((a, h) => a + h.matches, 0);
  const overall = totalMatches ? heroes.reduce((a, h) => a + h.wins, 0) / totalMatches : null;
  const recent = decided.slice(0, 20);
  if (overall != null && recent.length >= 10) {
    const rate = recent.filter((m) => m.won).length / recent.length;
    if (Math.abs(rate - overall) >= 0.1) out.push({ kind: "form", recent: rate, overall, n: recent.length });
  }
  if (overall != null) {
    const played = heroes.filter((h) => h.matches >= MIN_HERO_MATCHES).map((h) => ({ ...h, rate: h.wins / h.matches }));
    const comfort = played.filter((h) => h.rate >= overall + 0.04).sort((a, b) => b.rate - a.rate)[0];
    if (comfort) out.push({ kind: "comfort", heroId: comfort.heroId, rate: comfort.rate, matches: comfort.matches, overall });
    const trap = played
      .filter((h) => h.rate <= overall - 0.05 && h.heroId !== comfort?.heroId)
      .sort((a, b) => b.matches - a.matches)[0];
    if (trap) out.push({ kind: "trap", heroId: trap.heroId, rate: trap.rate, matches: trap.matches, overall });
  }
  const drop = sessionDrop(slots);
  if (drop) out.push({ kind: "session", ...drop });
  return out.slice(0, 4);
}

// ---------------------------------------------------------------- rank comparison

export type MetricValues = {
  percentile5?: number | null;
  percentile25?: number | null;
  percentile50?: number | null;
  percentile75?: number | null;
  percentile95?: number | null;
};

/** Where `value` sits on the ruler from the bracket's 5th to its 95th percentile, 0..1 (clamped). */
export function rulerPosition(value: number, bracket: MetricValues): number | null {
  const lo = bracket.percentile5;
  const hi = bracket.percentile95;
  if (lo == null || hi == null || hi <= lo) return null;
  return Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
}
