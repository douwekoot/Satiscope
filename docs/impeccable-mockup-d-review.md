# Impeccable review of mock-up D

Date: 2026-11-28. Target: mock-up D v23 (https://claude.ai/artifact/7S4i6hoqYvjyn3qphsn5ZM) against
`docs/design-language.md` and `DESIGN.md`.

What ran:

- `init`: PRODUCT.md already existed, so only durable facts were added (a "Direction" section). No interview was needed.
- `document`: `.impeccable/design-full.md` and `.impeccable/design.json` regenerated from the new `DESIGN.md` and
  `docs/design-language.md`. The old amber and Archivo detail is kept in design-full.md as "Appendix: shipped look
  (legacy)", and the map surface brief is marked legacy.
- `detect` on the rendered mock-up page, plus screenshots at 1440 and 390 px (dashboard, live state, rail layout).
- `audit` and `critique`: manual pass against the Impeccable criteria and the design language. Not run: interaction
  through every state (paused, closed, all hidden), a screen-reader pass, pixel contrast scan. Ratios below are
  calculated from the hex values.

## Critical

1. **Phone layout is broken, not just missing.** At 390 px the rail stays on screen, Descriptions and the machine tables
   collapse to one-character-wide columns, and the Items table is unreadable. Phone view is an approved feature. Under
   760 px: rail becomes a bottom tab bar or drawer, Descriptions go vertical, tables become stacked rows.
2. **Orange is wallpaper in the Supply table.** All 9 short items get an orange icon, an orange Net figure and an orange
   bar, even at 99.9% covered and −0.1/min. The one-attention-colour rule stops meaning anything when nine rows shout
   equally. Colour only rows below a threshold (for example under 90% covered, or the top three), and let the rest sit
   in text2. Same for the "Supply 9" pager count outranking the single stopped train.
3. **The same problems show up three or four times.** Short items: the "Items short 9" favourite, the "Supply 9" pager
   tab and the "Short 9" table. Power problems: pager, detail panel, "Power problems 2" list and the machine table. This
   breaks "problems first, then figures" by making the player read each twice. Drop the per-type list (the pager already
   pages through it) or the figure; keep the Items table as the Supply detail only.

## High

4. **Global arrow-key handler.** ArrowLeft and ArrowRight are bound on `window` and only skip inputs and comboboxes.
   They also fire on the Segmented control (which uses arrows itself), on scrollable tables and Popover contents, and
   `preventDefault` blocks horizontal scroll. Scope them to the detail region or use roving focus on the pager.
5. **Favourite cells are inconsistent.** Cards with `role="button"` hold nested Statistic content; four cells open the
   detail panel but Trains jumps to the map with no hint (no arrow, no label). Say so on the cell or make all cells
   behave the same.
6. **"Resolve" is a lie for rule-driven problems.** The button reads "Resolved" (a status, not an action) in the
   mock-up, and decision 6 says a resolved problem comes back if its rule fires again. A player who clicks Resolve on an
   unpowered machine that is still unpowered sees it return. Name it for what it does (for example "Mark fixed" or fold
   it into Remind later) and show Resolved, Snoozed and Dismissed apart in the Hidden list, not one pile.
7. **Dismiss has no undo.** The toast says "Find it under Hidden" but offers no Undo; the only way back is a popover
   that appears only when something is hidden.
8. **Token drift.** The mock-up uses `#3a3a3e`, `#44444a`, `#5a7b78` (pipe) and orange tints that are not in
   `DESIGN.md`. `colorSuccess` is text3 and `colorInfo` is text4, so Success and Info tags look like disabled text. Add
   the extra tokens to the design system or remove them.
9. **Detector findings on the rendered page:**
    - side-tab: the 2 px orange left edge on the picked table row. The design language specifies it, but Impeccable
      flags it as a stripe on one side. A raised fill plus the "Showing" Tag already says "selected"; consider dropping
      the edge or using a full 1 px orange outline.
    - nested-cards: Card inside Card in the detail panel (twice). Flatten with dividers.
    - overused-font: Roboto at 100% of text. Accepted: it comes from the ficsit.app reference. Record it as a decision
      so it is not re-litigated.
    - bounce easing in Ant's own components; motion is otherwise off.

## Medium

10. **Contrast.** text3 on raised is about 5.8:1, so the open item in the design language ("text3 on raised needs a
    check") passes. text4 on raised is about 4.4:1, which fails 4.5:1; it is only used for disabled items, so allowed,
    but do not use it for readable text. The `line` control border on surface is about 3.0:1, borderline.
11. **Detail panel proportions.** The map crop shows a ~20 px ring in a ~560×200 box with large empty areas; the
    Descriptions column leaves dead space under its three rows. Zoom the crop to the affected machines.
12. **Rail costs 200 px on a second monitor.** Default to a collapsed rail or top tabs for the always-on view; the rail
    suits a full-screen session.
13. **Meters.** Design language says `role="meter"` with value text. The favourites power bar uses Ant Progress
    (progressbar role) and the peak sits in a hover-only tooltip beside the visible text. Use the meter pattern from
    direction A.
14. **States not verified.** Paused, Game closed and Connecting are drawn. Not checked: the dashboard with every problem
    hidden or resolved (empty problem list), FRM error, and save fallback.
15. **PRODUCT.md tension.** Positioning says "a quiet advisor next to the game, not a dashboard you have to read", but
    the product now has a Dashboard page with favourites. Decide the wording: the Dashboard is a problem inbox, or the
    claim changes.

## Low

16. **Build constraints.** The mock-up loads React, antd and Roboto from CDNs. The product must bundle them (no CDN,
    local only, renderer stays sandboxed with no preload).
17. **Legacy detector hits.** 13 design-system drift hits in `public/` against the new `DESIGN.md` (Archivo, 11 px, 36
    px, off-palette sheet colours). Expected until the migration; CI does not run `detect`.

## What works

- Attention first: the top bar and pager answer "is anything wrong?" before any figure detail.
- State is shape plus label throughout; red only for no power; hatching only for the stopped train.
- Flat surfaces, no gradients or glows, no hero, no identical card grid.
- The light primary button keeps orange for attention.
- One plain "What to do" sentence per problem.
- Editable favourites on the bar itself.

## My feedback in short

The direction is strong and close. The biggest gain is subtraction: show each problem once, colour only what truly needs
the player, and trim three actions per problem to two. Fix the phone layout and keyboard handling before more screens
are drawn, because every later page inherits them.
