# glass.timul DESIGN.md

How glass.timul looks and feels. Read this before changing the interface. It follows the DESIGN.md format from
[awesome-design-md](https://github.com/voltagent/awesome-design-md), blending two of its references: **Raycast**
(calm near-black canvas, surface ladder, hairlines, white primary pill) and **Spotify** (art-forward tiles, pills,
tactile hover). Hallmark's floor rules still apply on top (tokens only, no eyebrows or tracked capitals, visible
focus rings, reduced motion). The tokens live in the `:root` block at the top of `index.html`.

## 1. Visual theme & atmosphere

A quiet, dark room with one bright toy in it. The interface is near-black and nearly colourless so the games,
and the camera behind them, carry all the colour. Each day's game brings its own accent colour. Calm, tactile,
kind to kids, never loud or childish.

## 2. Colour palette & roles

All colours are OKLCH tokens. Neutrals have a faint cool tint (hue 265).

| Token | Value | Role |
|---|---|---|
| `--paper` | `oklch(13% 0.006 265)` | canvas |
| `--surface` | `oklch(16.5% 0.007 265)` | panels, tiles |
| `--well` | `oklch(20% 0.008 265)` | inputs, wells, hover |
| `--well-2` | `oklch(24% 0.009 265)` | active tab, pressed |
| `--rule` | `oklch(26% 0.008 265)` | 1px hairlines |
| `--rule-strong` | `oklch(36% 0.009 265)` | outlined buttons |
| `--ink` | `oklch(96% 0.004 265)` | headings, primary text |
| `--ink-muted` | `oklch(80% 0.006 265)` | body text |
| `--ink-faint` | `oklch(64% 0.008 265)` | meta, captions |
| `--accent` | per day (default `oklch(82% 0.10 230)`) | focus ring, active states, today's art |
| `--primary` | `oklch(96% 0.004 265)` | the one filled button per screen |
| `--ok` / `--warn` / `--danger` | green / amber / coral | status text with soft wells |

The accent is a signal: focus rings, toggles, the selected plan, today's art panel. Never decoration on chrome.

## 3. Typography rules

- **UI and body:** Inter (`font-feature-settings: "calt", "kern", "liga", "ss03"`), 400 and 700.
- **Display:** the rounded system face (SF Pro Rounded, Nunito elsewhere) at 800, for the logo, game titles and
  headings. That keeps it friendly for kids.
- **Scale:** 1.25 from 16px: label 14, body 16, lead 20, h3 25, h2 40 to 52, display 44 to 84, poster up to 9rem.
- **Rules:** sentence case everywhere; no tracked capitals; headings tracked -0.02 to -0.04em; body line-height 1.5;
  tabular numbers for scores and prices.

## 4. Component stylings

- **Primary button:** white pill (`--primary`), dark text, 52px tall, one per screen.
- **Secondary button:** transparent pill with a 1px `--rule-strong` border; hover fills `--well`.
- **Tabs and segmented controls:** pill group on `--surface`; the active item is `--well-2` with ink text, not white.
- **Panels:** `--surface`, 1px `--rule`, 16px radius, no shadow.
- **Game tiles (album-art style):** a large colour art block (the game's colour, big icon) on top, title and day
  below. Hover lightens and lifts 2px. Locked tiles fade their art.
- **Inputs:** `--well` fill, 1px `--rule`, 10px radius; focus is a 2px accent outline (never a border swap).
- **Keycaps:** keyboard shortcuts sit in small 1px-bordered caps, 6px radius.
- **Dialogs:** a single panel over a dark scrim, one primary button.

## 5. Layout principles

- Container 1200px, 40px gutters (16px on phones); the grid keeps gaps of 16 to 24px.
- Section heads are at least 40px; head to content 40px.
- Today's card is a two-column hero: text on the left, a large art panel for the game on the right.

## 6. Depth & elevation

No drop shadows. Elevation is the surface ladder: paper → surface → well → well-2, plus 1px hairlines.
Raised things are always lighter than what they sit on.

## 7. Do's and don'ts

- Do keep the chrome colourless and let games bring colour.
- Do use pills for actions and tabs, and the white pill only for the main action.
- Don't use gradients, glows, blur, emoji as icons, eyebrow labels, "·" joined meta lines or em dashes.
- Don't put a card inside a card; a tile inside a panel goes flat.

## 8. Responsive behaviour

Under 820px: one column, the hero art panel moves above the text, tabs wrap. Under 560px: icon-only in-game
buttons, no keycaps on the mode bar, plans stack.

## 9. Agent prompt guide

"Use glass.timul's DESIGN.md: near-black Raycast-style surfaces with hairlines and no shadows, Inter UI text with
rounded 800 display headings, art-forward Spotify-style game tiles, one white primary pill, and the day's accent
used only as a signal."
