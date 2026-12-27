---
name: Satiscope
description: Dark, flat factory-monitoring UI built from Ant Design components, with one attention colour.
colors:
  ground: "#1a1a1c"
  surface: "#202023"
  raised: "#28282c"
  border: "#303034"
  line: "#6b6b70"
  text: "#f5f5f5"
  text2: "#d4d4d4"
  text3: "#a3a3a3"
  text4: "#8f8f94"
  orange: "#ff6f00"
  red: "#ff4d4f"
  ink: "#1d1d1d"
typography:
  body:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
  caption:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
  title:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
  figure:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "24px"
    fontFeature: "'tnum'"
rounded:
  sm: "2px"
  md: "4px"
  lg: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
---

# Design System: Satiscope

Status: target design, agreed in draft with Douwe on 2026-11-28 (direction D). Source of truth for the proposal and open
points: `docs/design-language.md`. Token and rule summary: `DESIGN.md`. This file holds the component and layout detail.
It predates the redesign of 2026-12-22 (teal for selection, square corners, Roboto Flex titles): where they differ,
`DESIGN.md` wins. Only `/tips` and `/model` in `public/` still use the older look.

## Overview

**North Star: "The Quiet Control Room".** A flat, dark dashboard built from Ant Design parts. The top of the screen
answers "is anything wrong?" in one look, every figure leads to the problem behind it, and every problem leads to its
place on the map. The map drawing is the only custom surface.

**Key characteristics:**

- One attention colour: orange for "look here" and "selected". Red only for no power and derailed trains.
- State is never colour alone: each state has its own icon shape and a text label.
- Dark only. Flat surfaces, thin borders, no gradients, glows or shadows.
- Rule-based advice: each problem carries one plain "What to do" sentence.

## Colors

Neutral ramp (dark only):

- ground `#1a1a1c`: page and map background.
- surface `#202023`: cards, rail, header.
- raised `#28282c`: hover, selected row, table header, pager bar.
- border `#303034`: dividers and card borders.
- line `#6b6b70`: control borders, belts, idle marks.
- text `#f5f5f5`, text2 `#d4d4d4` (secondary, producing marks), text3 `#a3a3a3` (labels, captions), text4 `#8f8f94`
  (tertiary, disabled).

Signals:

- orange `#ff6f00`: attention and selection only (selection underline, selected row edge, map rings, problem alerts).
  Never a button fill.
- red `#ff4d4f`: no power, derailed.
- ink `#1d1d1d`: text on orange fills and on the primary button.
- primary button: `#f5f5f5` fill, `#1d1d1d` text.

### Named Rules

- **The One Attention Colour Rule.** Orange means "look here" or "selected". Not ok states, not decoration.
- **The Red Is Power Rule.** Red only for no power and derailed.
- **The Primary Button Rule.** Light fill, dark text, no shadow.

## Typography

Roboto, self-hosted when it ships (no CDN: the product runs offline). Tabular numbers for every figure.

- Page title: 20 px, weight 600.
- Figure: 24 px, tabular.
- Body: 14 px, line height 1.5715.
- Label and caption: 12 px, text3.

### Named Rules

- **The Tabular Figures Rule.** Figures use tabular numbers and sit right-aligned in tables.
- **The Sentence Case Rule.** Sentence case and plain nouns ("No power", not "Unpowered"). Units after the number with a
  space.

## Layout

- App shell: Ant Layout with a left rail (default, 80 px collapsed) or top tabs, a setting. Brand mark top left. "Start
  on" picks the opening screen (Dashboard default).
- Page head: title left, status line (Live, Paused, Game closed, Connecting) and Refresh right.
- Banner area under the head for game states, Ant Alert without an icon.
- Page body: one column, full width, 16 px gaps, max width 1440.
- Dashboard order: favourites bar, then problem pager attached to the detail panel, then a full-width table.
- Breakpoints used by mock-up D: 1100, 1000 and 760 px. The phone layout is parked.
- Density: Comfortable or Compact (Ant compact algorithm), a setting.

## Elevation & Depth

None. Surfaces are told apart by fill (ground, surface, raised) and a 1 px border. No shadows, no blur, no translucency.

### Named Rules

- **The Flat Rule.** No gradients, glows or box shadows. Hatching is allowed where it carries meaning (stopped train).

## Shapes

Radius 4 px for controls and tags, 2 px small (bars, chips), 6 px for cards and frames. Control height 32 px. Spacing
steps 4, 8, 12, 16, 24. Motion is off by default; the one exception is the 150 ms check pop on Resolve, removed under
reduced motion.

## Components

### Buttons

Ant Button, 32 px. Primary is the light fill (`#f5f5f5` on `#1d1d1d` text). Default is outlined with `line`. Text
buttons for quiet actions (Dismiss, Edit, N hidden). Icon-only buttons carry an `aria-label`.

### Favourites bar

One Ant Card with a grid of Statistic cells, each a button. The user picks which figures sit there and in what order,
editing on the bar through an Edit popover (checkbox list, up to 6, Reset). Default: power (Progress with peak),
machines, items short, trains, storage. The selected cell gets the raised fill and a 2 px orange underline. A cell opens
its topic in the detail panel; trains jumps to the map.

### Problem pager

A bar attached to the top of the detail panel (square bottom corners). Segmented control with problem types and counts
(Power, Trains, Supply), each with its status icon. Right: "N hidden" text button opening a Popover list with "Show
again". Arrow keys step through problems, wrapping, and do nothing inside inputs.

### Detail panel

Ant Card, small. Title: status icon, problem name, reference mark, place as grey caption. Extra: small Resolve, Remind
later, Dismiss, then the primary "Show on map". Body: bordered Descriptions beside a map crop that rings the affected
machines; under it a warning or error Alert titled "What to do."; then a table of affected machines.

### Problem actions

Small buttons in a fixed order: Resolve (check icon, plays the check pop and a toast), Remind later (clock, Popover with
15 min, 1 hour, 4 hours or a time), Dismiss (eye-off, tooltip says it moves to Hidden). After an action the panel jumps
to the next problem of the same type.

### Per-type problem list

A caption ("Power problems 3"), a Select button, then an Ant Table (Problem, Where, How bad). Select turns on row
checkboxes, shows "2 of 3 selected" and the three actions with counts, plus Cancel. The current row has an orange left
edge and a "Showing" Tag.

### Tables

Ant Table, small, no pagination, header on raised fill with text3 labels, numbers right-aligned and tabular, rows
clickable. A picked row gets the raised fill and a 2 px orange left edge. Sorting on numeric columns. Long tables scroll
inside the card.

### Coverage bars

Ant Progress, small. Grey while covered, orange below 100%.

### Status vocabulary

Producing: filled check circle, text2. Backed up: filled pause circle, text3. Idle: outlined minus circle, text3. No
power: filled warning triangle, red, mark †. Train stopped: filled stop, orange, mark §. Needs attention: filled
exclamation circle, orange. Paused game: pause, text3. The reference marks † and § appear on the sheet and on the map so
the two can be matched.

### Map page

Full-bleed canvas with floating Ant parts: toolbar (Space.Compact Fit, Player, Refresh), Layers card (Checkbox group),
Key card, details card on the right (Descriptions, close button). A dismissible info Alert says what is shown when the
map was opened from a figure. Highlighted things get an orange ring.

### Map glyphs

Machines: filled circle producing, ringed dot backed up, dashed ring idle, red triangle with † no power. Trains: filled
arrow moving, grey square docked, hatched orange square with § stopped. Belts grey 2 px, rails dashed, power lines
dotted. Storage small squares. Players: ringed arrow. Orange rings mark the current selection.

### Settings page

Cards of Form items in a two-column grid, max 900 px: Switches for alerts, InputNumber for reminders, TimePicker range
for quiet hours, Segmented for navigation and density.

### Empty, loading and closed states

Skeleton while connecting. Empty with one sentence when the game is closed; the map falls back to the newest save.

## Do's and Don'ts

### Do:

- Put the same reference mark on the sheet and the map.
- Give every icon-only button an aria-label; keep controls at 32 px.
- Keep problem types to Power, Trains and Supply.
- Bring a resolved problem back as a new problem if its rule fires again.
- Use `role="meter"` with a value text for meters.

### Don't:

- Don't build a custom control when an Ant component exists.
- Don't use orange for ok states, decoration or button fills.
- Don't add a light theme, a second typeface, gradients, glows or shadows.
- Don't rely on colour alone for a state.
