# Statlock (Deadlock Companion)

Desktop companion for Deadlock in the style of Blitz.gg or Porofessor: live roster, builds, meta, profiles. Tauri 2 (Rust) + React 19, TypeScript, Vite, TanStack Query, zod, pnpm. How the parts fit: [ARCHITECTURE.md](ARCHITECTURE.md).

## Hard rules

- No Overwolf, and no other overlay SDK.
- Never touch the game process: no memory reads, injection, hooking or screen scraping. Allowed: reading `console.log`, reading Steam files, HTTP to `api.deadlock-api.com`.
- Never write into game or Steam files. Builds reach the game through the clipboard and the game's own paste button.
- No accounts, no login, no backend, no telemetry. Nothing about the user leaves the machine except requests to deadlock-api.com (and match IDs, when match reporting is on).
- No API keys or tokens in code. An optional key comes only from the `DEADLOCK_API_KEY` environment variable.
- Every API answer is cached; rate limits and `Retry-After` are respected (`src-tauri/src/api.rs`). Before adding an endpoint, check its limit in `https://api.deadlock-api.com/openapi.json` and add it to the table in ARCHITECTURE.md.
- Ask before adding a dependency beyond the stack above, Tauri plugins for fs/http/window, notify, regex, serde, reqwest and tokio.
- Code ported from `deadlock-mod-manager` keeps an origin note in its header. The project is GPL-3.0.

## Commands

```powershell
pnpm app:dev      # run the app (Vite on port 1430)
pnpm typecheck
pnpm test:web     # build code encoder (Node test runner)
pnpm test:rust
pnpm build        # typecheck + frontend build
pnpm app:build    # installer
```

Run `pnpm typecheck`, `pnpm test:web` and `pnpm test:rust` before a commit. For UI changes, also look at the screen in `pnpm app:dev`.

## Conventions

- UI text, README and code comments are English. ARCHITECTURE.md is German.
- Commits follow [git-conventions](.claude/skills/git-conventions/SKILL.md).
- Never add Claude attribution: no `Co-Authored-By: Claude`, no "Generated with Claude Code", in commits, PRs, issues, comments or code.

## Product voice

Players read every string between matches or mid-game, so it has to be quick to scan.

- Say what the player sees or gets, not how it works inside. "Copy build for Deadlock", not "Encode build to clipboard".
- Use the game's own names for heroes, items, abilities, ranks and screens (shop, Browse builds).
- Numbers carry their meaning: "56.5% WR", "+9.1 vs Haze", "~8 min".
- Be honest about the data: say when a sample is small, a number is biased, or something is still loading.
- No hype, no exclamation marks, no filler.
