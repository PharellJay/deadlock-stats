# Deadlock Stats

A desktop app for Deadlock in the style of Blitz.gg, Porofessor or MetaTFT, **without Overwolf**. It shows the meta, player profiles and, during a match, the players on both teams with their rank and win rate.

> **No Overwolf. No ads. No account. No tracking.**
> Deadlock Stats is built around your privacy. It has no login and no server of its own, sends no telemetry or usage data, and shows no ads. Everything it learns about you, your matches and your settings stays on your computer. It only talks to the public [deadlock-api.com](https://deadlock-api.com) for match data, and to GitHub for its own updates and the team page. Deadlock Stats was called Statlock until December 2026; it has nothing to do with Statlocker or the "Statlocked Overlay" on Overwolf. It is a fan project and not affiliated with Valve.

## Your privacy

- **No account, no backend.** There is nothing to sign up for, and no Deadlock Stats server that could collect anything.
- **No telemetry.** Deadlock Stats does not count clicks, does not report crashes and does not phone home. The only automatic requests go to deadlock-api.com (public match data) and to this repository's GitHub releases (is there a new version?).
- **Your data stays local.** Settings, the matches found in your `console.log`, cached match details, the app's own log file and backups of the few game and Steam files Deadlock Stats changes on your click all live in the app's own folder on your computer.
- **No secrets stored.** An optional API key is read from an environment variable and never written to disk. Steam's `localconfig.vdf`, which holds login tickets, is only read for the launch options and never sent anywhere.
- **Nothing about other players is shared.** Deadlock Stats shows what the public API shows, keeps it only in its local cache, and never rates, tags or reports other players.
- **Open source.** Every line is in this repository, so all of the above can be checked.

- **Live:** detects main menu, queue, match and post-match from the game's `console.log`. At the top is the build for your hero against the enemy team, split into Lane, Mid Game, Late Game, Counter and Optional, plus the skill order. "Copy build for Deadlock" puts the build on the clipboard, and the game's build editor takes it with its Paste button. The app also suggests the closest published build, with its ID to copy. Below that are the 12 players: portrait, rank, win rate and KDA on their hero, main hero, games played with you, and links to their profile in the app and on Steam.
- **Build loader (optional):** a small mod, installed from Settings, that adds a "Load Deadlock Stats build" button to the shop. In a match the mod reads the enemy heroes from the top bar at match start and loads the build with counters against them when you open the shop, into one Deadlock Stats build per hero. The game only takes builds from the clipboard, so Deadlock Stats borrows it for about a second and then puts back what you had copied.
- **Overlay:** a borderless window over the game, with no scrolling, at the top left below the game's top bar until you move it. It opens by itself when a match starts (Settings can turn that off) and is only visible while Deadlock is in front. Shows both teams and the build (Lane, Mid, Late, Counter) with a copy button.
- **Overlay hotkeys:** `Ctrl+Shift+O` folds the overlay down to its title bar and back, `Ctrl+Shift+M` frees the mouse cursor so you can click the overlay without opening the game menu; press it again or click into the game to play on. Both can be changed or turned off in Settings. The overlay only takes focus from the game while the cursor is free.
- **Profile:** opens your own profile automatically. Overall, Ranked, Normal or Street Brawl at one click. Tiles (win rate, KDA, souls per minute, streak), form curve, the rank points to the next subrank with placement matches and demotion protection, short notes (losing runs, form, the hero that wins most and the one that loses most), how your win rate changes over a play session, your typical match next to players of your rank, recent matches including today's from `console.log`, most played heroes, most frequent teammates, Steam link. A match opens with the souls lead, the lanes at 9:00, purchases, deaths and damage to heroes by weapon, ability and item.
- **Builds:** pick a hero, enemies and allies, then see the skill order, core and situational items per game phase, items against the whole team and against single enemies, and matchup win rates in the Build explorer. Best builds and High elo builds (only matches from Phantom up) list the published builds that win most; Details opens one with its notes, imbue targets and skill order. Every build has its ID to copy and search in game.
- **Meta:** Heroes has the tier list of all heroes (win rate, pick rate, filters for rank and time range), and per hero its core items, matchups and partners. Items lists every shop item with its win rate, also against items of the same price, how often and when it is bought, and which heroes buy it and win with it.

The data comes from the community API [deadlock-api.com](https://deadlock-api.com). It is **not from Valve**.

## Fair play

The app reads files (`console.log`, Steam's `libraryfolders.vdf` and `loginusers.vdf`, Deadlock's launch options, the game's hero name translations) and only calls `api.deadlock-api.com`, plus `api.github.com` for the public profiles of the Deadlock Stats team when you open the team dialog, and this repository's GitHub releases to look for a new version of Deadlock Stats (installing it is your click). It does not read game memory or inject anything into the game. The only file it puts into the game folder is the optional build loader mod (`game/citadel/addons/pakNN_dir.vpk`), and only when you install it in Settings; Remove takes it out again. When a Deadlock Stats update brings a new version of the mod, Deadlock Stats replaces that one file by itself while Deadlock is closed. A game update can reset `game/citadel/gameinfo.gi` so that Deadlock ignores all mods; Deadlock Stats then says so and, when you click "Turn mods back on", adds the one line `Game citadel/addons` to its search paths (after a backup, nothing else in the file changes). When you click "Add -condebug in Steam", it also adds that launch option to Steam's `localconfig.vdf` (with Steam closed, after a backup). The mod is plain Panorama UI script: it presses the shop's own buttons, nothing else. Everything the app shows is public through the API.

## Setup

Deadlock Stats runs on Windows and Linux. Installers (a Windows setup, and `.deb`, `.rpm` and AppImage for Linux) are built by GitHub Actions for every `v*` tag and land as a draft release.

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

Without this option Deadlock writes no `console.log` and the Live page stays empty. Settings (and the setup) can add it with one click: Steam only keeps the change while it is closed, so Deadlock Stats closes Steam, and Deadlock if it runs and you agree, backs up Steam's `localconfig.vdf` to its own folder, adds `-condebug` to Deadlock's launch options and starts Steam again. The Deadlock Mod Manager adds the option only when you start the game with its Play button and never changes this file, so the two get along.

By hand:

1. Steam → Library → right-click Deadlock → Properties
2. Enter `-condebug` under "Launch Options"
3. Restart Deadlock

The app finds the game folder through Steam. If Deadlock is installed elsewhere, set the folder in Settings.

On the first start, a short setup walks through these settings: the game folder, `-condebug`, the build loader, and whether Deadlock Stats starts minimized when you sign in. It can be run again from Settings.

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
cargo run --manifest-path src-tauri/Cargo.toml --example roster_spike -- auto
```

## Limits

- The roster arrives once the live broadcast runs, so a short while after the match starts. There is no roster on the loading screen like Porofessor has.
- A player's rank is their standing after their last ranked match.
- The overlay sits over the game only in borderless window mode. On Linux under Wayland the compositor decides whether a window may stay on top; under X11 it does.
- deadlock-api.com picks up matches with up to a day of delay. The app reports your own matches after they end (can be turned off in Settings) and shows them from `console.log` until then. "Refresh" on the profile loads name, avatar, rank and stats again; it syncs the match history with Steam at most once per hour.
- Without the build loader you paste the build in game yourself (shop → Browse builds → Create new build → Paste → Save). If Valve changes the format, the button stops working.
- The build loader needs Deadlock to start once after installing. The mod asks for the build through `console.log`, and the build reaches the game through the clipboard, because Panorama has no network access and the game's own Paste button is the only way to import a build. On Windows, whatever was on the clipboard (text, images, files) is put back afterwards; on Linux and macOS only text, so with an image or files on it nothing is loaded there. A game patch that changes the shop layout can hide the button until Deadlock Stats ships an update.
- Build recommendations are statistics, not a coach's advice. Items are compared with purchases from the same game phase, which reduces the bias toward expensive late items but does not remove it.
- The app depends entirely on deadlock-api.com. If the API goes down or changes, the data is missing.

Details on structure, endpoints and limits (in German): [ARCHITECTURE.md](ARCHITECTURE.md).

## License

GPL-3.0. Parts of the log parser come from [Deadlock Mod Manager](https://github.com/deadlock-mod-manager/deadlock-mod-manager) (GPL-3.0). The ported files name their origin in their header.

The display font [Big Shoulders](https://github.com/xotypeco/big_shoulders) is under the SIL Open Font License 1.1 ([src/assets/fonts/OFL-BigShoulders.txt](src/assets/fonts/OFL-BigShoulders.txt)).
