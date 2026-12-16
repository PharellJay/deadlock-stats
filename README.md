# Statlock

A desktop app for Deadlock in the style of Blitz.gg, Porofessor or MetaTFT, **without Overwolf**. It shows the meta, player profiles and, during a match, the players on both teams with their rank and win rate.

- **Live:** detects main menu, queue, match and post-match from the game's `console.log`. At the top is the build for your hero against the enemy team, split into Lane, Mid Game, Late Game, Counter and Optional, plus the skill order. "Copy build for Deadlock" puts the build on the clipboard, and the game's build editor takes it with its Paste button. The app also suggests the closest published build, with its ID to copy. Below that are the 12 players: portrait, rank, win rate and KDA on their hero, main hero, games played with you, and links to their profile in the app and on Steam.
- **Overlay:** a borderless window over the game, with no scrolling, that never takes focus from the game. Shows both teams and the build (Lane, Mid, Late, Counter) with a copy button.
- **Profile:** opens your own profile automatically. Tiles (win rate, KDA, souls per minute, streak), form curve, recent matches including today's from `console.log`, a scoreboard per match, most played heroes, most frequent teammates, Steam link.
- **Builds:** pick a hero, enemies and allies, then see the skill order, core and situational items per game phase, items against the whole team and against single enemies, matchup win rates and community builds: the most successful ones of all ranks, and a High elo builds tab with only matches from Phantom up. Every build has its ID to copy and search in game.
- **Meta:** tier list of all heroes (win rate, pick rate, filters for rank and time range), and per hero its core items, matchups and partners.

The data comes from the community API [deadlock-api.com](https://deadlock-api.com). It is **not from Valve**.

## Fair play

The app only reads files (`console.log`, Steam's `libraryfolders.vdf`) and only calls `api.deadlock-api.com`. It does not read game memory, inject anything into the game or change game files. Everything it shows is public through the API.

## Setup

Statlock runs on Windows and Linux. Installers (a Windows setup, and `.deb`, `.rpm` and AppImage for Linux) are built by GitHub Actions for every `v*` tag and land as a draft release.

Requirements to build it yourself: Node.js 20 or newer, pnpm and Rust (stable).

- **Windows:** WebView2, included in Windows 10/11.
- **Linux:** the WebKitGTK libraries, on Debian/Ubuntu `sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev patchelf`. Copying builds needs `wl-clipboard` (Wayland) or `xclip`/`xsel` (X11).

```powershell
pnpm install
pnpm app:dev            # app in development mode
pnpm app:build          # Windows installer under src-tauri/target/release/bundle
pnpm app:build:linux    # .deb, .rpm and AppImage on Linux
```

On Linux the app finds Steam in the native, Debian, Flatpak and Snap locations, the same list the Deadlock Mod Manager uses. Deadlock runs through Proton there and writes `console.log` to the same place in the game folder.

### Launch option `-condebug`

Without this option Deadlock writes no `console.log` and the Live page stays empty:

1. Steam → Library → right-click Deadlock → Properties
2. Enter `-condebug` under "Launch Options"
3. Restart Deadlock

The app finds the game folder through Steam. If Deadlock is installed elsewhere, set the folder in Settings.

### Optional: API key

Without a key the API allows 6 live lookups per hour per IP. That is enough for one per match. The app reads a key only from an environment variable and never stores it:

```powershell
$env:DEADLOCK_API_KEY = "<your key>"; pnpm app:dev
```

## Tests

GitHub Actions runs these on Windows and Linux for every push and pull request.

```powershell
pnpm test:rust     # parser, roster, API and fixture tests
pnpm typecheck
pnpm test:web
```

Test the roster against a real match in progress (uses one of the 6 lookups per hour):

```powershell
cargo run --manifest-path src-tauri/Cargo.toml --bin roster_spike -- auto
```

## Limits

- The roster arrives once the live broadcast runs, so a short while after the match starts. There is no roster on the loading screen like Porofessor has.
- A player's rank is their standing after their last ranked match.
- The overlay sits over the game only in borderless window mode. On Linux under Wayland the compositor decides whether a window may stay on top; under X11 it does.
- deadlock-api.com picks up matches with up to a day of delay. The app reports your own matches after they end (can be turned off in Settings) and shows them from `console.log` until then. "Refresh" on the profile loads name, avatar, rank and stats again; it syncs the match history with Steam at most once per hour.
- You paste the build in game yourself (shop → Browse builds → Create new build → Paste → Save). The app writes nothing into the game. If Valve changes the format, the button stops working.
- Build recommendations are statistics, not a coach's advice. Items are compared with purchases from the same game phase, which reduces the bias toward expensive late items but does not remove it.
- The app depends entirely on deadlock-api.com. If the API goes down or changes, the data is missing.

Details on structure, endpoints and limits (in German): [ARCHITECTURE.md](ARCHITECTURE.md).

## License

GPL-3.0. Parts of the log parser come from [Deadlock Mod Manager](https://github.com/deadlock-mod-manager/deadlock-mod-manager) (GPL-3.0). The ported files name their origin in their header.
