import contributors from "../data/contributors.json";

export type CoreMember = { name: string; login: string; role: "creator" | "core" };

/** The Deadlock Stats team, shown first. New team members go here; `pnpm contributors` then leaves them out of the list below. */
export const CORE_TEAM: CoreMember[] = [
  { name: "PharellJay", login: "PharellJay", role: "creator" },
  { name: "zenbiscuitslol", login: "zenbiscuitslol", role: "core" },
];

export const ROLE_LABEL: Record<CoreMember["role"], string> = { creator: "Creator", core: "Team" };

export type Contributor = { login: string; commits: number };

/** Everyone else with accepted commits, most first. Written by `pnpm contributors`. */
export const CONTRIBUTORS: Contributor[] = contributors;
