// Writes src/data/contributors.json: everyone with commits on main, most commits first,
// without bots and without the core team (src/lib/team.ts lists those). The app ships the
// list instead of asking GitHub at runtime, so it makes no request outside deadlock-api.com.
// Run with: pnpm contributors (needs the GitHub CLI, signed in: the repository is private).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const REPO = "PharellJay/deadlock-stats";
const teamSource = readFileSync(new URL("../src/lib/team.ts", import.meta.url), "utf8");
const core = new Set([...teamSource.matchAll(/login: "([^"]+)"/g)].map((m) => m[1].toLowerCase()));

const raw = execFileSync("gh", ["api", "--paginate", `repos/${REPO}/contributors?per_page=100`], { encoding: "utf8" });
const contributors = JSON.parse(raw.replace(/\]\s*\[/g, ","))
  .filter((c) => c.type === "User" && !core.has(c.login.toLowerCase()))
  .map((c) => ({ login: c.login, commits: c.contributions }))
  .sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login));

writeFileSync(new URL("../src/data/contributors.json", import.meta.url), `${JSON.stringify(contributors, null, 2)}\n`);
console.log(`${contributors.length} contributors written`);
