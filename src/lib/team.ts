import contributors from "../data/contributors.json";

export type CoreMember = { name: string; login: string; role: "founder" | "core" };

/** The Deadlock Stats team, shown first. New team members go here; `pnpm contributors` then leaves them out of the list below. */
export const CORE_TEAM: CoreMember[] = [
  { name: "PharellJay", login: "PharellJay", role: "founder" },
  { name: "zenbiscuitslol", login: "zenbiscuitslol", role: "founder" },
];

export const ROLE_LABEL: Record<CoreMember["role"], string> = { founder: "Founder", core: "Team" };

export type Contributor = { login: string; commits: number };

/** Everyone else with accepted commits, most first. Written by `pnpm contributors`. */
export const CONTRIBUTORS: Contributor[] = contributors;
