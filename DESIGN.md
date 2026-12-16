---
name: Statlock
description: A dark Deadlock stats dashboard for Windows. You can read it at a glance during a match, and it is dense enough to study between matches.
colors:
  bg: "#0f0d0c"
  sidebar: "#0b0a09"
  panel: "#171412"
  panel-2: "#1f1b18"
  panel-3: "#282320"
  line: "#2c2723"
  line-strong: "#3d3630"
  line-hover: "#4d453d"
  text: "#f4ede2"
  muted: "#a39b90"
  faint: "#7c736a"
  gold: "#e8cf9a"
  gold-hover: "#f1dcad"
  gold-ink: "#1b150c"
  gold-soft: "#e8cf9a1f"
  amber: "#e8993a"
  sapphire: "#5d8ff0"
  good: "#5ccb8b"
  good-ink: "#08160e"
  close: "#c42b1c"
  bad: "#ef6b61"
  warn: "#e8b24a"
  slot-weapon: "#7a4a1c"
  slot-weapon-edge: "#b4712f"
  slot-vitality: "#3a5a22"
  slot-vitality-edge: "#5f8f37"
  slot-spirit: "#4b2f6b"
  slot-spirit-edge: "#7b55a8"
typography:
  display:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 650
    lineHeight: 1.45
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: 1.45
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.45
  stat:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 650
    lineHeight: 1.25
    fontFeature: "\"tnum\" 1"
  body:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  control:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.45
  body-sm:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: "0.06em"
  mono:
    fontFamily: "Cascadia Mono, Consolas, monospace"
    fontSize: "0.92em"
    fontWeight: 400
rounded:
  card: "12px"
  ctl: "8px"
  sm: "6px"
  chip: "5px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "10px"
  lg: "14px"
  xl: "16px"
  2xl: "24px"
  page-x: "28px"
components:
  button:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.text}"
    typography: "{typography.control}"
    rounded: "{rounded.ctl}"
    padding: "0 14px"
    height: "34px"
  button-hover:
    backgroundColor: "{colors.panel-3}"
  button-primary:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.gold-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.ctl}"
    padding: "0 14px"
    height: "34px"
  button-primary-hover:
    backgroundColor: "{colors.gold-hover}"
  button-primary-done:
    backgroundColor: "{colors.good}"
    textColor: "{colors.good-ink}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
  button-ghost-hover:
    backgroundColor: "{colors.panel-3}"
    textColor: "{colors.text}"
  button-tiny:
    rounded: "{rounded.sm}"
    padding: "0 9px"
    height: "26px"
  button-lg:
    padding: "0 18px"
    height: "40px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    width: "26px"
    height: "24px"
  input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.ctl}"
    padding: "0 11px"
    height: "34px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.ctl}"
    padding: "9px 10px"
  nav-item-hover:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
  nav-item-active:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.text}"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    padding: "14px 16px 16px"
  tile:
    backgroundColor: "{colors.panel}"
    typography: "{typography.stat}"
    rounded: "{rounded.card}"
    padding: "12px 14px"
  badge:
    backgroundColor: "{colors.panel-3}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "20px"
  badge-live:
    backgroundColor: "#5ccb8b1f"
    textColor: "{colors.good}"
  tag:
    backgroundColor: "{colors.panel-3}"
    textColor: "{colors.muted}"
    rounded: "{rounded.chip}"
    padding: "0 7px"
    height: "20px"
  tag-accent:
    backgroundColor: "{colors.gold-soft}"
    textColor: "{colors.gold}"
  note:
    backgroundColor: "{colors.panel-2}"
    textColor: "{colors.text}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.ctl}"
    padding: "10px 12px"
  note-warn:
    backgroundColor: "#e8b24a14"
  note-error:
    backgroundColor: "#ef6b6114"
  table-header:
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    padding: "8px 10px"
  table-row-selected:
    backgroundColor: "{colors.gold-soft}"
  item-tile-weapon:
    backgroundColor: "{colors.slot-weapon}"
    rounded: "{rounded.sm}"
  item-tile-vitality:
    backgroundColor: "{colors.slot-vitality}"
    rounded: "{rounded.sm}"
  item-tile-spirit:
    backgroundColor: "{colors.slot-spirit}"
    rounded: "{rounded.sm}"
---

# Design System: Statlock

## Overview

**Creative North Star: "The Lamplit Ledger"**

Statlock is the category standard, a dark esports stats dashboard, built straight and finished to the level of Blitz.gg, inside the warm desktop shell of the Deadlock Mod Manager. The ground is a warm near-black, not a cold blue-grey. Cream text and a single pale gold sit on it like lamplight on a ledger page. The system changes nothing about how the category arranges a stats dashboard. It wins on three things: density, numbers that always carry their sample, and finish in the parts nobody draws (selection, caret, scrollbar, focus ring, tabular numerals).

The density is real. One screen holds the hero header, a five-column build, matchups, skill order and both teams, with little scrolling. Hierarchy comes from tone steps, hairlines and type weight, not from whitespace or decoration. Game imagery is the only illustration: hero portraits, item tiles on their shop-slot colours, rank badges and ability icons. Each one is shown as the game supplies it.

The app has two windows that follow two motion rules. The main window moves only to confirm a change of state (160 ms on colour, border and shadow) and shimmers while it loads. The overlay window sits above a running game and never moves at all.

**Key Characteristics:**
- Warm near-black ground with three raised tones and two hairline strengths.
- One accent, pale gold. It marks the action, the selection, the focus and the player themself.
- Segoe UI throughout, in weights 400 to 700, with tabular numerals on every figure.
- Every rate sits next to its sample size, and win/loss colour always comes with a number, a sign or a word.
- Real game imagery is the only illustration.
- Cards at 12 px, controls at 8 px, chips at 5 to 6 px, each with a 1 px hairline.
- Motion is brief and functional in the main window. There is none in the overlay.

## Colors

The palette is a warm charcoal ledger lit by one pale gold. A small set of semantic colours comes from the game: team colours, win and loss, and item-slot colours.

### Primary
- **Lamplight Gold** (gold): The primary button fill, the active nav icon, focus outlines, the caret and `accent-color`, links, the "You" tag, your own name in rosters, and the selected-row tint (as **Gold Wash**, gold-soft). It is also the fill ramp of the skill-order grid (25%, 55% and 100% gold) and the S tier. On the primary button it carries **Ledger Ink** (gold-ink) text at 11.9:1.
- **Bright Lamplight** (gold-hover): The hover fill of the primary button only.

### Secondary
- **Amber Hand** (amber) and **Sapphire Flame** (sapphire): The two in-game teams. They appear only as the 10 px rounded swatch before a team heading and as the faint left-to-right wash across the team head (12% alpha, fading out by 70%).

### Tertiary
- **Win Green** (good): Win rates of 50% and above, positive deltas, the Win result, the live badge and live status dot, and the copied state of the primary button.
- **Loss Red** (bad): Win rates below 50%, negative deltas, the Loss result, error notes, the D tier, the enemy picker state and the counter column rule.
- **Caution Amber** (warn): Warning notes only (8% fill, 27% border, full-strength icon).
- **Slot colours** (slot-weapon, slot-vitality, slot-spirit, each with an `-edge` border): Item tiles use their in-game shop category colours, a burnt orange, a moss green and a violet, with a lighter edge. These are game facts, not brand colours.

### Neutral
- **Ledger Black** (bg): The window ground, input fills, skill-grid empty cells and the overlay ground.
- **Spine Black** (sidebar): The sidebar and the overlay title bar, one step below the ground.
- **Panel** (panel), **Panel Raised** (panel-2), **Panel High** (panel-3): The three raised tones. Panel is the card surface. Panel Raised is the default button, the active nav item, inset wells and row hover. Panel High is the button hover, the badge, tag and tier fill, and the image placeholder.
- **Hairline** (line) and **Strong Hairline** (line-strong): Card and table borders, and control and tile borders. **Hover Hairline** (line-hover) is the border of a hovered control.
- **Cream** (text): All primary text, 16.7:1 on the ground.
- **Dust** (muted): Secondary text, labels, table headers and sample sizes, 6.7:1 on Panel and 5.7:1 on Panel High.
- **Ash** (faint): Non-text marks only, such as the idle status dot and the search icon (4.2:1).

### Named Rules
**The Gold Means You Rule.** Pale gold marks the primary action, the current selection, keyboard focus and the player themself. The S tier and the skill-order fill ramp are its only data uses. It never colours a section, a heading or decoration.

**The Never Alone Rule.** Green and red never carry meaning by themselves. A win rate shows its percentage, a delta shows its + or − sign, and a result says Win or Loss. Team colours always sit next to the team's name.

**The Team Colours Stay Home Rule.** Amber Hand and Sapphire Flame appear only in team heads. They are never used for an accent, a chart series or a state.

## Typography

**Display Font:** Segoe UI Variable Text (with Segoe UI, system-ui)
**Body Font:** the same family
**Label/Mono Font:** Cascadia Mono (with Consolas), for inline code only

**Character:** Statlock uses the Windows platform face, as the world chose, so the app reads as native to the desktop shell it sits in. Hierarchy comes from size and weight steps (400, 500, 600, 650, 700), never from a second family.

### Hierarchy
- **Display** (650, 26px, 1.45, -0.01em): The hero name in the Live hero header. The profile name uses the same voice at 22px.
- **Headline** (650, 24px, 1.45, -0.01em): Page titles in the page header, with a muted subtitle capped at 72ch.
- **Title** (600, 16px): Card and team headings. Team headings use 650.
- **Stat** (650, 22px, 1.25, tabular): Profile tile values. Roster stat values use the same weight at 16px with 1.2 line height.
- **Body** (400, 14px, 1.45): Default text and table cells. Item names are 600 at 13px, and the brand word is 700 at 19px.
- **Body small** (400, 12.5px): Card intros (max 90ch), notes, card asides, meta lines and compact rows.
- **Label** (600, 11px, 0.06em, uppercase): Table headers (0.05em) and the names of item groups or rows ("Core", "Situational", "Lane", "Form").
- **Sample** (400, 11px, muted, tabular): The compact count beside a rate (for example "12.3k"). It shows the full figure on hover.

### Named Rules
**The Number Carries Its Weight Rule.** Every figure uses tabular numerals, numeric table columns are right-aligned, and a rate never appears without its sample nearby. Numbers are readable without hovering. A tooltip only adds the exact count.

**The One Family Rule.** One family covers the whole app. Emphasis is weight 600 to 700, never a new face, italics or gradient text. Monospace is for code only.

## Layout

The main window is a two-column grid: a 216px sidebar beside a fluid main column that scrolls on its own. The main column is padded 24px at the top, 28px at the sides and 40px at the bottom, with 16px between blocks. A page header (headline plus subtitle on the left, actions on the right, aligned to the bottom edge) sits 20px above the first card. The window's minimum size is 900 × 600 and its default is 1200 × 780.

Content composes from a few grids: a weighted two-up (1.35fr / 1fr), an even two-up, the five-column build grid (Lane, Mid game, Late game, Counter, Optional) with 14px gaps, three phase columns, auto-filling item grids (minimum 230px) and closest-build cards (minimum 330px). The roster uses a seven-column player row (portrait, name, rank, win rate on hero, KDA, total, actions). Tables run full-bleed inside flush cards, with 16px edge padding on the first and last cells.

Spacing is tight inside groups and wider between them: 2 to 6px inside an item row or between tiles, 8 to 10px between related controls, and 14 to 16px between cards and inside card padding. Breakpoints only reduce density. Below 1320px the profile grid stacks and its side column becomes two columns. Below 1100px the roster drops its total column. Below 1080px the build grid goes from five columns to three.

The overlay is a separate 400px-wide window. It sizes its height to its content (capped at 1000px), never scrolls and never takes focus. It has a 1px strong-hairline frame, a draggable spine-black title bar (4px vertical padding) and an 8 to 10px body with 8px gaps.

## Elevation & Depth

Depth is mostly tonal. Each surface is a step lighter than the one beneath it (ground, Panel, Panel Raised, Panel High), and each has a 1px hairline. On top of that sits one quiet ambient shadow, used only by top-level cards and profile tiles. Gradients are used only as faint washes that mark identity: gold behind the Live hero and behind your own row, and amber or sapphire behind team heads.

### Shadow Vocabulary
- **Ambient lift** (`box-shadow: 0 1px 2px #00000066, 0 10px 28px -18px #000000cc`): Cards and tiles at rest. It is a contact edge plus a low, soft pool beneath.
- **Focus glow** (`box-shadow: 0 0 0 3px #e8cf9a26`): Inputs and selects on focus, together with a gold border.
- **Live halo** (`box-shadow: 0 0 0 3px #5ccb8b33`): The status dot while a match is live.
- **Unlock ring** (`box-shadow: inset 0 0 0 1px var(--gold)`): The skill cell where an ability is unlocked.

### Named Rules
**The Hairline First Rule.** Every surface has a 1px hairline. The shadow is a quiet lift for top-level cards and tiles only. Inner groupings (enemy counters, closest builds, match scoreboards) step up one tone, carry no shadow and keep their hairline.

## Shapes

Corners are softly rounded and get smaller as the element gets smaller: 12px for cards and tiles, 10px for avatars, 8px for controls, nav items, notes, inset wells and the hero picker, 6px for tiny buttons, item tiles and hero icons, 5px for tags, results and skill cells, and full pills for badges. Circles are kept for ability icons, status dots and empty rank placeholders. Borders are always 1px solid hairlines. The only exceptions are the dashed outline of an empty picker slot and the 2px coloured ring that marks a picked hero (gold for your hero, red for an enemy, green for an ally). Hero portraits keep the game's 0.78 aspect ratio, and item images fill 72% of their tile.

## Components

### Buttons
Buttons feel solid and quiet: medium height, bold labels and an icon on the left.
- **Shape:** gently rounded (8px). The tiny size uses 6px.
- **Default:** Panel Raised fill, strong-hairline border, Cream 600 label at 14px, 34px tall, 14px side padding, 7px icon gap.
- **Primary:** Lamplight Gold fill and border with Ledger Ink text. Only one per view: "Copy build for Deadlock".
- **Hover / Focus:** The default button lifts to Panel High with a hover-hairline border. The primary button brightens to Bright Lamplight. Press nudges the button down 1px. Focus is a 2px gold outline offset by 2px. Disabled is 45% opacity with no press.
- **Ghost:** Transparent and Dust-coloured, filling to Panel High on hover. Used for card-aside actions, Steam and Profile.
- **Sizes:** tiny (26px, 9px padding, 12.5px at weight 500) and large (40px, 18px padding, 14px).
- **Icon button:** 26 × 24, transparent, Dust. Turns gold when its toggle is on (the overlay's always-on-top pin).

### Copy Build (signature)
The primary large button, at least 330px wide. When pressed, it confirms in place without moving. The copy icon becomes a check, the label becomes "Copied, paste it in the build editor", and the fill turns Win Green with dark green ink for 3 seconds. On failure the icon becomes an alert and the label reads "Copy failed, try again". In the overlay it appears as a tiny default button that reads "Copy build", then "Copied".

### Chips
- **Badge:** a 20px pill, Panel High, Dust, 11px at 600. The live variant is green-tinted with a 6px dot in its own colour. Badges carry phase, mode and party size, and the Live count in the nav.
- **Tag:** 20px tall with a 5px radius, Panel High, Dust, 11px at 500. The accent tag uses Gold Wash and gold text ("You", "% match"). The ok and missing tags are green or red tinted.
- **Result:** 22px tall with a 5px radius. Win and Loss use green or red tints, and the open state is Panel High.
- **Tier:** a 26 × 24 square. S is gold-tinted, A green-tinted, B neutral with Cream text, D red-tinted, and C keeps the muted default.

### Cards / Containers
- **Corner Style:** 12px.
- **Background:** Panel, with Hairline border.
- **Shadow Strategy:** Ambient lift (see Elevation & Depth).
- **Internal Padding:** head 14px 16px 0, with a 16px title at 600 and a Dust aside at 12.5px. Body 14px 16px 16px. Flush bodies (8px 0 6px) hold full-bleed tables and lists.
- **Tile:** Panel, 12px radius, 12px 14px padding, a 22px stat value over a 12.5px Dust label.
- **Inset well:** Panel Raised with an 8px radius. It has a hairline border when it groups content (closest build, whose best match gets a gold-tinted border) and no border for a simple row (enemy counter).

### Inputs / Fields
- **Style:** Ledger Black fill, strong-hairline border, 8px radius, 34px tall, 11px side padding, Dust placeholder. Search fields put a 16px Ash icon 11px from the left.
- **Hover / Focus:** The border goes to Hover Hairline on hover. On focus the native outline is replaced by a gold border plus the focus glow.
- **Field label:** Dust 12.5px text sits inline before the select ("Period", "Rank from", "to").

### Navigation
- **Sidebar:** Spine Black with a hairline right edge. At the top is the gold Logo Mark (a lock body holding a rising bar chart under its shackle) and "Statlock" at 19px/700. Below it is a vertical list of 18px stroke icons with 500 labels. Game status and the data credit sit at the foot.
- **States:** Dust at rest. Hover fills to Panel with Cream text. The current page is Panel Raised with Cream text and a gold icon. Focus is a 2px gold outline with no offset.
- **Status:** an 8px dot that is Ash when idle, gold while the game runs and green with the live halo during a match.

### Icons
The icons are one authored set on a 24-unit grid, drawn as 1.8 stroke with round caps and joins in `currentColor`. They are 18px in the nav, 16px in buttons, 13 to 15px in tiny buttons and notes, and 14px in the overlay bar. There are no icon fonts and no emoji.

### Tables and Rows
Headers are labels (11px, 600, uppercase, Dust, no wrap) above a hairline. Cells are 7px 10px with hairline separators. Clickable rows fill to Panel Raised on hover, and the selected row takes Gold Wash. Build items are a 32 to 36px item tile beside a 13px/600 name and an 11px stats line (win rate or delta, then sample, then buy time or "vs" hero icons). They fill to Panel Raised on hover. Your own player or scoreboard row carries an 8% gold wash, fading by 60%, and your name in gold.

### Feedback
- **Note:** an inline row with a 15px leading icon on Panel Raised with a strong hairline, 10px 12px padding and 12.5px text. The info icon is gold. Warn and error variants tint the fill and border and colour the icon. Errors use `role="alert"`, and roster waits use `role="status"` with a "Load now" tiny button.
- **Skeleton:** stacked bars with a 6px radius and staggered widths, shimmering from Panel Raised to Panel High over 1.4s linear, with `aria-busy`. Shimmer runs only in the main window and only when the user has not asked for reduced motion.
- **Empty:** Dust paragraph text that says what is missing and how to change it.

### Overlay
The compact twin of the Live page: team heads become 13px titles over a hairline with no wash or card, player rows become a five-column compact grid (30px hero, 24px rank, name, win rate, KDA), and the build becomes rows of 28px item tiles behind 68px labels.

**The Still Overlay Rule.** Nothing in the overlay animates or scrolls. Transitions and animations are forced off for every descendant. It must never cost the game a frame or the player's attention.

## Do's and Don'ts

### Do:
- **Do** put a Sample (11px Dust, compact count, full figure on hover) next to every win rate and delta.
- **Do** use tabular numerals for every figure and right-align numeric table columns.
- **Do** show game imagery as the game supplies it: portraits at 0.78 aspect, item tiles on their slot colours with a lighter edge, rank badges, and ability icons in circles.
- **Do** build surfaces from tone steps plus a 1px hairline: cards at 12px with the ambient lift, controls at 8px, chips at 5 to 6px.
- **Do** confirm an action in place: swap the icon, change the label, and for the primary copy turn Win Green for 3 seconds.
- **Do** name loading, waiting, rate limits and errors in plain words with the next step, using Note, ErrorNote or a Skeleton.
- **Do** keep main-window motion to 160ms on background, border, colour and shadow with `cubic-bezier(0.22, 1, 0.36, 1)`, and only under `prefers-reduced-motion: no-preference`.
- **Do** theme the browser surfaces from the palette: gold focus outline, gold caret and accent colour, gold-tinted selection, and strong-hairline scrollbar thumb.

### Don't:
- **Don't** animate, transition or scroll anything in the overlay window.
- **Don't** let green, red, amber or sapphire carry meaning without a number, a sign or a word.
- **Don't** use Amber Hand or Sapphire Flame anywhere but team heads.
- **Don't** use gold as decoration or as a section colour. It means action, selection, focus or "you".
- **Don't** introduce a second typeface. Cascadia Mono is for inline code only.
- **Don't** place an uppercase label above a heading as a kicker. Labels name a group of items or a row, never a heading.
- **Don't** put a shadowed card inside a card. Inner groupings step up one tone with no shadow.
- **Don't** hide numbers behind hover. A tooltip may only add the exact count or a name.
