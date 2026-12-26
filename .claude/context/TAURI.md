# Tauri conventions

Tauri 2 everywhere: Rust crates, `@tauri-apps/*` packages, config schema and APIs.

## Dependencies

- Rust `tauri` and `tauri-build` stay on `"2"`; JavaScript `@tauri-apps/api` and `@tauri-apps/cli` on 2.x.
- A plugin needs the user's yes first (see AGENTS.md). Add both sides when it has both, and its permissions to the capability file.

## Windows

- `main`: 1200 × 780 default, 900 × 600 minimum. Every page must work at the minimum without horizontal scrolling.
- `overlay`: created by the `open_overlay` command. Borderless, always on top, `focusable(false)` so it never takes focus from the game, 440 px wide, height set by `Overlay.tsx` from its content. Because it cannot take focus, browser APIs that need focus (such as `navigator.clipboard`) fail there; use the `copy_text` command.
- The frontend decides which page to render from `getCurrentWindow().label`.

## Capabilities and CSP

- Permissions live in `src-tauri/capabilities/default.json` and cover both windows. Add only what a feature needs.
- The CSP in `tauri.conf.json` allows images from the deadlock-api asset bucket and Steam avatars, and no remote scripts or connections: all network goes through Rust. A new image host is added to `img-src` deliberately, never with a wildcard.

## Commands and events

- Commands are `#[tauri::command]` functions in `lib.rs`, registered in `generate_handler!`. Arguments arrive camelCase from JavaScript (`accountId`) and snake_case in Rust.
- Commands that spawn processes (`open_steam_profile`, `copy_text`) build their arguments themselves and validate input; never pass a string from the frontend to a shell.
- Background services emit state as events, such as `game-state`, `live-roster`, `live-board`, `recorder-state` and `local-matches`; each of these has a `get_*` command for the initial value.

## Before finishing

- `pnpm check:rust` and `pnpm test:rust` pass.
- The changed command or window was tried in the running debug app; ask the user before starting it if their own instance may be open.
