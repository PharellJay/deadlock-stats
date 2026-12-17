# Changelog

## Unreleased

### New

- **`-condebug` with one click:** Settings and the setup can add the launch option in Steam. Steam only keeps the change while it is closed, so Statlock closes Steam (and Deadlock, after you agree), keeps a copy of Steam's `localconfig.vdf` in its own folder, adds `-condebug` to Deadlock's launch options and starts Steam again. Before, the log only existed when the game was started through the Deadlock Mod Manager or the option was set by hand.

- **Builds menu:** Builds folds out in the sidebar into Build explorer, Best builds and High elo builds. The hero you pick carries over between the three.
- **Items under Meta:** Meta folds out into Heroes (the tier list) and Items. Items lists every shop item with win rate, win rate against items of the same price, how often it is bought and when, filtered by slot, price and name. A click shows which heroes buy it most and on which heroes it wins most and least. Both pages share the period and rank filters.
- **Tier lists as tiers:** Heroes and Items show rows S to F with the heroes or items as icons, so a whole list fits on about one screen. Heroes are tiered by their win rate, items by their win rate against items of the same price. The sortable table is one click away under List.
- **Published builds in detail:** Best builds and High elo builds open with Details into the whole build: the author's description and notes, every category with its items, notes and imbue targets, and the skill order the build sets.

### Changed

- **Smaller windows:** below 1000 pixels the two-column pages stack into one column and the sidebar gets slimmer. On Meta the chosen hero stays in view while the tier list scrolls and the Matches column steps aside, the five profile tiles stay in one row, and Settings is split into Deadlock and Statlock.
- **Build pipeline:** the GitHub Actions run on Node 24 (checkout v7, setup-node v7, pnpm/action-setup v6, tauri-action v1).

### Fixed

- **Live player list stayed empty:** when the API's live broadcast was busy it reported "too many live queries" inside the stream, and Statlock read that as a match without players. It now shows the reason, waits a minute before the next try, and says when it has stopped trying. Load now tries again at any time.
- **Live player list stopped at 8 players:** while players load into a match, the log can count few enough of them to look like Street Brawl, and the roster counted as complete at 8. It is now checked again once the match shows its real size, and Statlock loads the missing players.
- **Target dummies as enemy team:** the top bar of the hideout or practice range showed target dummies, and Statlock briefly took them for the enemy team. They are now ignored.
- **Counters against the wrong team:** at the start of a match the game's top bar can still show the hideout's bot or the previous match, and Statlock took that as the enemy team. Teams seen there are now ignored for the new match.

- **Counters with the game in any language:** the game shows hero names in the language of the client, and Statlock only knew the English ones, so the enemy team stayed unknown until the live broadcast. Statlock now maps the names with the game's own translation files, and the build loader (version 12) also passes names in Cyrillic, Chinese, Japanese, Korean and Thai. Update the mod in Settings.

## 0.2.0 (2026-12-16)

The first release with installers: a setup for Windows, and .deb, .rpm and AppImage for Linux.

### New

- **Build loader (optional):** a small mod, installed and removed from Settings, adds a "Load Statlock build" button to the shop. In every match it loads the build for your hero into one Statlock build per hero as soon as you open the shop; older Statlock builds of that hero are deleted.
- **Counters before the first purchase:** the mod reads the enemy heroes from the game's top bar a few seconds after the match starts, so the build already counters the enemy team when you first open the shop. Without the mod, the enemy team still comes from the live broadcast.
- **Your clipboard stays yours:** the game only takes builds from the clipboard, so Statlock borrows it for about a second and then puts back what was on it. On Windows that includes images and files.
- **Setup on the first start:** game folder, the `-condebug` launch option, the build loader, and the start options, one step at a time. It can be run again from Settings.
- **Start with your computer:** Statlock can start minimized when you sign in.
- **High elo builds:** community builds from matches at Phantom and above, in their own tab.
- **Team dialog:** the Statlock team and contributors with their GitHub profile pictures.

### Fixed

- Seven heroes whose model folder differs from their name (Lady Geist, Abrams, McGinnis, Grey Talon, Mo & Krill, Ivy, Pocket) were not detected from the game log.
- Old build requests from before the app started are no longer answered.
