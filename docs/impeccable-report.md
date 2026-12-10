# Impeccable review of the redesign direction

Date: 2026-11-28. Scope: `DESIGN.md`, `docs/design-references.md`, the running UI in `npm run demo` (1440 and 390 px),
and the Control room board on the Claude Design canvas (the Signal board and Drafting sheet boards were read too).

Method: `impeccable detect` on `public/` and on the demo URL, `impeccable shot` at two widths, then a manual critique
and audit against the Impeccable criteria and the design references. Contrast ratios for the canvas are hand
calculations from the hex values. Not run: keyboard walkthrough of the live UI, a pixel-level contrast scan,
Impeccable's delegated critique sub-agent (the skill is not invocable as a slash command from this session).

## Critical

1. **`DESIGN.md` contradicts the new direction.** It says paper `#e8e4da`, amber `#f0a73a`, Archivo, radius 0, "no
   cards, no KPI tiles, no rounded corners", and a paper-white selection accent. The references and the Control room use
   ficsit orange `#ff6f00`, Roboto, 4 to 6 px radius and cards. Every new screen will trip the detector's design-system
   drift checks, and `CLAUDE.md` repeats the old rules ("one attention colour (amber)"). Rewrite the tokens and named
   rules first, then run `/impeccable document`.
2. **"Needs attention" is third on the Control room.** The map surface brief is Operate mode: first glance is health and
   what is wrong. Move the attention list (Ant Alert banner plus table) above Power and Machines. Today a player
   scanning from the game sees a power tile first while three machines have no power.
3. **The canvas has no Map.** The map is the product. Its colour language (blue "backed up", green producing, purple
   rails `#a08bd0`, amber marks) has no mapping onto the ficsit palette, and `map.js` reads canvas inks from CSS tokens.
   Decide the map layer colours and the dark theme for sheets and the details entry before more dashboard work.
4. **Reference marks are gone.** The current UI pairs every exception with a mark († power, ○ idle, § trains, ¶ storage)
   on the sheet and the map. The canvas uses a red triangle and an orange square instead, with no link to the map.
   Either keep the marks or define the replacement and change both sides together.

## High

5. **Severity ladder is muddy.** Orange `#ff6f00` is "Medium" in the table and "stopped train" in the tile, red is
   "High", and the references add amber `#d97706`, which is too close to orange to tell apart. Define one ladder: red
   for no power and derailed, orange for everything else that needs attention, drop amber.
6. **Fonts.** The canvas loads Roboto from Google Fonts. The product is local and works offline, so Roboto must be
   self-hosted (OFL, with `tnum`), as Archivo is today. No CDN.
7. **Off-scale sizes and spacing.** Canvas uses 34, 22, 15, 13 and 18 px type and paddings of 6, 10, 14, 18 and 22 px.
   The references say 4 px steps and a 12/14/16/20/24/30 ramp. Snap to them; the detector already flags 36, 18, 15 and
   14 px in the current CSS.
8. **Small and ambiguous targets.** Three "Show on map" links share one name and are about 22 px high. Nav items are
   about 42 px. Give each link an `aria-label` that names its row, and use the 32 px control height (44 px on touch).
9. **Gradients.** The stopped-train square uses `repeating-linear-gradient` for its hatch, and the Drafting sheet board
   draws a grid with `linear-gradient`. Both break the no-gradient rule even though the hatch is functional. Use an SVG
   pattern or a shape change.
10. **Power bar is not exposed.** It is `aria-hidden` with no `meter` role, and the peak tick has no label on the bar.
    Use `<meter>` or `role="meter"` with a text value, and label the tick.

## Medium

11. **Missing states.** Nothing for game closed, paused, save fallback, loading, no alerts, or a long list (Short supply
    shows 4 rows; the demo has 6 and real worlds more). The references already name Alert banner and Empty for these.
12. **Trains and Storage share one tile with two headings.** Split them, or use one Descriptions block, so each heading
    owns one tile.
13. **Radius is inconsistent.** Tiles 6 px, active nav 4 px, inactive nav 0, all bars 0. Pick one rule: tiles 6,
    controls and tags 4, bars 2.
14. **Surface separation is thin.** Ground `#1a1a1c` to surface `#202023` is about 1.1:1 and the `#303034` border is
    about 1.3:1 on the surface. Fine for panels, but form controls in Settings (Segmented, Select, Switch) need an
    outline of at least 3:1.
15. **Orange fill needs dark text.** White on `#ff6f00` is about 2.9:1. The canvas badge correctly uses `#1d1d1d`; keep
    that rule for every orange fill, including Ant-style primary buttons.

## Low

16. **Signal board and Drafting sheet do not use the references.** Signal board has a full-width orange banner with a 64
    px triangle (hero-like), five near-identical tiles, Overpass and 2 px borders. Drafting sheet uses Chivo, a grid
    background and a hand-drawn map. Treat Control room as the only candidate for the reference system, or rebuild the
    others on the tokens.
17. Control room fits the banned-cliché list cleanly otherwise: no glow, no hero, no icon-title-sentence card grid, no
    emoji, no invented stats. Contrast of `#a3a3a3` (about 6.7:1) and `#8f8f94` (about 5:1) on `#202023` passes.

## Current UI (demo, detector and screenshots)

- Detector: one real finding, 11 px text (`public/map.html` line 88 and `button.text` in `public/map.css`). Advisories:
  font sizes 36, 18, 15, 14 px off the DESIGN.md ramp; a few literal colours outside the palette
  (`rgba(247,248,248,.95)` sheet ground, `rgb(217,226,231)` model canvas).
- At 390 px the top toolbar overflows to the left ("Refresh" is clipped) and the sheet takes about 45% of the screen
  height. Toolbar buttons are about 28 px tall.
- The demo map is empty without the gitignored world image, so the layout looks sparser than a real run.

## Suggested order

1. Rewrite `DESIGN.md` and `.impeccable/design-full.md` tokens (items 1, 5, 6, 7), then `/impeccable document`.
2. Rework the canvas: attention first (2), exposed meter (10), states (11), split tiles (12), marks (4).
3. Add a Map board with layer colours (3).
4. Re-run `impeccable detect` against the demo and fix the toolbar overflow and 11 px text.
