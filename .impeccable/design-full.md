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
`DESIGN.md` wins. Only `/tips` and `/model` in `public/` still use the older look, kept at the end of this file as
"Appendix: shipped look (legacy)".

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
- Breakpoints used by mock-up D: 1100, 1000 and 760 px. Phone layout is approved but not designed (see
  `docs/design-language.md` section 9).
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

## Appendix: shipped look (legacy)

### Overview

**Creative North Star: "The Working Timetable"**

The companion reads like a railway working timetable laid over a survey map. The map owns the whole viewport; ruled
sheets of blue-black paper float over it carrying the figures. Columns never move; only values change, so a glance from
the game lands on the same place every time. Density is high and quiet: counts, rates and states in condensed tabular
figures, separated by hairline rules rather than boxes or cards.

Exceptions are typeset, not decorated. A problem carries a printer's reference mark (dagger, section, pilcrow, asterisk)
in signal amber, and the same mark sits beside the same thing on the map, so the eye matches sheet to spot by shape.
Idle is noted with a ring (○), the same ring the map draws. Hue is never the only carrier of state: every machine state
has its own glyph shape on the canvas, and on the map amber and red appear only as marks and faults.

The system refuses the KPI-card row and the game-HUD sidebar: no cards, no tiles, no rounded panels, no shadows, no
gradients.

**Key Characteristics:**

- Full-bleed canvas map; flat ruled sheets float over it at 94% opacity.
- One typeface, Archivo variable, driven along its width axis (62% to 100%) instead of mixing families.
- Tabular lining numerals, right-aligned in fixed-width columns.
- Reference marks († § ¶, plus ○ for idle and * for supply in notes) shared between sheet and map.
- Square corners everywhere; hairlines for structure, a 2px paper rule under each masthead.
- Dark and light themes from one token set (`prefers-color-scheme`, overridable with `data-theme`).

### Colors

A near-monochrome ink-and-paper palette with exactly one signal colour; everything else on the map is a muted survey
ink.

#### Primary

- **Paper White** (paper): all type, the selection ring, the player marker, pressed buttons, the power meter fill and
  focus outline. In this world the "accent" is the paper itself.

#### Secondary

- **Signal Amber** (signal-amber): "needs attention" and nothing else: reference marks, a meter running hot (90%+), the
  paused-source status, and the brief settle flash on a fresh note.

#### Tertiary

- **Fault Red** (fault-red): reserved for no power and derailed trains, on the map and in detail values.
- **Running Green** (ok-green): live connection status; the same hue as the producing ink.

#### Neutral

- **Blue-Black Ink** (ink): page ground and the knock-out stroke behind map glyphs and marks.
- **Floating Sheet** (sheet): ink at 94% alpha, so the map reads faintly through every sheet.
- **Slate Rule** (rule): sheet borders, button borders, section-head underlines, scrollbars.
- **Soft Row Rule** (rule-soft): row separators, meter track.
- **Graphite Muted** (muted): secondary text, section heads, zero rows, timestamps.
- **Node Grey** (map-node): resource nodes, neutral so only marks carry colour; purity is shown by size, exploited by a
  paper ring.
- **Survey inks** (map-*): water and two land tones re-ink the world raster; belts, pipes, rails, hypertubes, power
  lines, poles and storage each get one desaturated ink; machine states use map-producing, map-blocked, map-idle,
  map-paused, map-off. Light-theme counterparts of every token are defined in `public/sheet.css` and the sidecar.

#### Named Rules

**The One Signal Rule.** Amber means "needs attention" and nothing else. Never use it for branding, links, hover, or
decoration.

**The Red Is Power Rule.** Fault red is reserved for no power and derailed. A merely slow or idle thing is never red.

**The Paper Accent Rule.** Selection and the player are marked in paper white, not a hue. No blue "active" colour
exists.

### Typography

**Display Font:** Archivo variable (weight 100 to 900, width axis 62% to 125%, carried by the self-hosted woff2
subsets), falling back to Segoe UI, system-ui. **Body Font:** the same Archivo at normal width.

**Character:** One grotesque used like a timetable compositor would: narrowed for figures and mastheads, normal width
for reading text. Width, not family, sets the hierarchy.

#### Hierarchy

- **Display** (700, 48px, width 62%, line-height 1): the single headline figure, power in MW; 36px under 760px.
- **Headline** (800, 22px, width 62%, uppercase, 0.03em): sheet masthead (world name). The tips page uses 18px at width
  68%.
- **Title** (700, 17px, width 75%, line-height 1.15): the detail entry's heading.
- **Body** (400, 13px/1.4): table labels and notes.
- **Label** (700, 11px, width 80%, 0.12em, uppercase, muted): section heads, with a lowercase count or unit set flush
  right in the same rule.
- **Numeral** (tabular lining figures, width 75%, right-aligned): every count, rate and time.
- **Mark** (800, width 75%, amber): reference marks inline and on the canvas.

#### Named Rules

**The Tabular Figures Rule.** Every number is set in tabular lining figures at condensed width, right-aligned in a fixed
column, so changing values never shift the layout.

**The Width Axis Rule.** Hierarchy comes from Archivo's width axis and weight; never introduce a second family.

### Layout

The canvas is fixed full-bleed. On desktop the health sheet is pinned to the left edge, full height, 360px wide (22px
24px 28px padding). Tools (Fit, Player, Refresh, Section, Work, Layers, Settings, Sheet) sit top right at 16px from the
edges with 6px gaps; the Layers, Work and Settings sheets open beneath them in one shared spot (300px, top 62px); the
detail entry pins bottom right (330px, max 50vh).

Inside sheets, content is one shared column grid: a 22px key/mark column, a flexible label column and a 72px
right-aligned figure column. Rows are 5px top and bottom with a soft rule below; sections open with 20px above the
section head. Notes use a 20px mark gutter, text, and a trailing time.

Under 760px the health sheet becomes a top band (max 48vh, 14px 16px padding), tools move to the bottom right, and
Layers and the entry span the width with 16px gutters above the tools (bottom 64px).

### Elevation & Depth

Flat. There are no shadows anywhere. Depth is the single layering of translucent sheets over the map: the 94%-opaque
sheet and a 1px slate border separate surface from ground. Map glyphs and marks gain legibility from a 1.5 to 3px ink
knock-out stroke, not from shadow.

#### Named Rules

**The Flat Sheet Rule.** Sheets are paper on a table: border and translucency only, never box-shadow or blur.

### Shapes

Square corners throughout (0px); the only circles are map glyphs and the 7px status dot. Structure comes from rules: 1px
slate for sheet edges and section heads, 1px soft for rows, 2px paper under each masthead and entry header. On the map,
shape carries meaning: filled dot (producing, no power), target, a small filled dot inside a ring (backed up, output
full), ring (idle), filled square (paused, storage), small dot (not configured), neutral dot sized by purity with a
paper ring when exploited (resource node), diamond (train), outlined square on ink (station), arrowhead in a soft halo
(player). The sheet key draws the same shapes as 12px SVGs.

### Components

#### Buttons

- **Shape:** square (0px), 1px slate border, min-height 32px.
- **Default:** floating-sheet background, paper text, button type (600, 12px, width 85%), 8px 12px padding.
- **Hover / Focus:** border turns paper; focus is a 2px paper outline at 2px offset.
- **Pressed / Expanded:** inverts to paper ground with ink text.
- **Disabled:** muted text on a soft-rule border, no hover change (Player while the section view is open, Refresh while
  it reads "Refreshing").
- **Text button:** no ground or border, 11px, underlined with a slate underline that turns paper on hover (used for
  paired All/None controls).

#### Inputs / Fields

- **Checkbox:** native, 14px, accent paper; always inside a label row at least 24px tall.
- **Number and time fields (Settings sheet):** transparent ground, 1px slate border, square, 13px tabular numerals at
  75% width; numbers right-aligned, 3.6em wide, unit in muted text after. An invalid value turns the border amber.
  Disabled fields go muted.

#### Cards / Containers

- **Sheet:** the only container. Floating-sheet ground, 1px slate border (edge-only where pinned), square, scrolls
  internally with contained overscroll.
- **Entry:** a sheet with a header row (title left, close right) over a 2px paper rule, then a two-column label/value
  table (labels muted at 40%).

#### Navigation

- No navigation chrome. The tools row of three buttons is the only control strip.

#### Timetable (signature)

- Ruled rows with a key glyph (12px SVG of the map shape), a mark column, label and right-aligned figure. Zero rows go
  muted with a half-opacity key; alert rows set label and figure bold in paper, never in colour. A changed figure gets a
  brief settle (the same 18% amber wash to transparent over 1.2s as a fresh note; off under reduced motion).
- **Save mode:** a save holds no machine state, so the state rows show dashes and the Machines head reads "n in save ·
  state live only" instead of "count".
- **Logistics rows:** "Storage just filled" is an alert row marked ¶, and the same ¶ is drawn on the map; "Storage full"
  is a plain count with no mark and no alert.
- **Finding rows:** every Machines and Logistics row is a toggle (role button, aria-pressed). Hover lays a soft-rule
  wash; pressed inverts to paper ground with ink text, bold, like a pressed button, with the fill run 6px past the row
  on each side. On the map, everything else drops to 30% opacity and each match is drawn at full strength inside a 2px
  paper ring on a 4px ink knock-out (the Paper Accent Rule, never a hue). One row at a time; Esc or a second click
  clears it.
- **Section head:** label type, muted, 1px slate underline, with a lowercase count or unit flush right.
- **Power meter:** 6px bar on a soft-rule track; fill is paper, amber when hot; a 2px muted tick marks the peak. Fill
  eases over 0.6s with cubic-bezier (.16, 1, .3, 1); no transition under reduced motion.

#### Notes (signature)

- Footnote list: amber mark, text, muted 11px time, soft rule between. A fresh note settles from an 18% amber wash to
  transparent over 1.2s (disabled under reduced motion). The map's notes omit item-shortage tips (the Short supply table
  carries those); the tips page shows them with *.

#### Settings sheet

- Opens from the Settings tool in the Layers spot (300px). An Alerts section lists a master "Show alerts" checkbox, then
  one checkbox row per alert kind; a Timing section holds the battery warning and reminder minutes and a Quiet hours
  checkbox with its two time fields on the row below, indented 24px. A muted lede under each section; a status line at
  the bottom says whether the change was saved. With alerts off, every other row goes muted and disabled.

#### Alert view (toast click-through)

- Clicking a Windows notification opens the detail entry with the alert title as its heading, a Problem row first, then
  the target's rows (a circuit adds Circuit, Machines, Generators, Power, Batteries). Every thing the alert is about
  gets a wide double ring (6px ink under 3px paper, radius 15px), wider than the 11px selection ring, so it reads at any
  zoom. The view fits to the rings. Closing the entry or picking something else removes them. Opening an alert closes
  Layers, Work or Settings, so the entry never sits over another sheet.

#### Work areas

- An area is a 1px paper outline, square, padded 25 m around its machines: solid at 85% when it has open tasks, dashed
  at 40% when not. The label sits above the top-left corner (code, name, task count) in 700 Archivo with a 3px ink
  knock-out. It is paper when there is work and muted when there isn't. Selection is a 2px paper outline. Work carries
  no amber: these are plans, not alerts.
- The Work sheet shares the Layers spot with Layers and Settings (opening one closes the others). Phases are numbered
  700 headings at 75% width. Each task is a row: a checkbox (accent paper) then a button with the area code in a 34px
  column, the area name in bold and the task in muted text. Checked tasks sink to the bottom of their phase, muted and
  struck through; the phase heading adds "n of m done". Area boxes and label counts use open (unchecked) tasks only.

- **Floor stack:** an inline SVG side elevation per building with elevator floors, full sheet width, at
  equal horizontal and vertical scale unless that falls outside 120 to 320px tall (the lede then says
  stretched or squeezed). Muted 1px height rules every 50 m with 9px condensed figures at the right edge;
  elevators as muted verticals with a 6px tick per stop; floors as 1.5px paper slabs at 55%. Machines and
  storage use the map's state shapes at about 4px. The floor table below (Floor, Producing, Unused) uses
  finding-row toggles: the picked floor's slab goes 2.5px full paper, everything else in the drawing drops
  to 25%, and the map focuses its machines. No amber here either.

- **Section view:** the toolbar's Section button (pressed state like any toggle) swaps the map canvas for a
  side-view canvas on ink. A bar at the top-left of the free space carries the building name in headline type,
  "seen from the" in muted 12px and four side buttons (South, West, North, East; pressed = paper). Height
  rules in rule-soft with muted 11px figures at the right, at a step that keeps them 36px+ apart. Floors are
  2px paper slabs at 55% with a 700 12px paper name and a muted 11px line of height and counts under the slab;
  machine groups get 600 11px paper labels above their glyphs, placed only where they don't overlap (floor names win).
  Glyphs are the map's state shapes, scaled with zoom (2.5 to 10px). Hover writes kind,
  recipe and state beside the glyph; selection is the map's 2px paper ring. A focused floor is a 3px full
  slab, everything else 22%. All text has the 3px ink knock-out. With no elevator building the side buttons
  hide and two centred lines sit in the free space: a 700 13px paper statement and a muted 12px reason.
  Under the drawing, between the sheets, a sheet-coloured strip with a 1px slate top rule: a 700 12px uppercase
  "3D models" label with a muted lowercase "factories to rebuild", then one toggle button per factory (name
  without "factory", pressed = paper). A pressed factory opens its 3D page (embed variant: 280px sheet, no hint,
  "Full page" in place of the back link) in the strip, about 55% of the free height; the drawing refits above it.

- **3D model page** (`/model?f=<slug>`): full-bleed three.js scene on map-water, one 360px ruled sheet on the
  right (the same masthead, `.sec` heads and `.tt` rows). Two pressed-state buttons switch **As built** and **Rebuild**.
  As built: machines are boxes at their real footprint and yaw, filled with the map's state inks (red only for no
  power); a machine under 80% productive gets a 1px amber edge outline, so attention reads by
  shape as well as colour. Foundations are land-hi slabs, walls rule ink at 35%, belts map-belt tubes, pipes
  map-pipe, poles map-pole. Rebuild: planned machines in the idle ink on an 8 m land-hi foundation grid.
  Required inputs list ores and fluids in bold; a part brought in from elsewhere carries the amber `*` supply mark.
  Hover shows kind, recipe, clock, state and rates in a sheet-ink tip. No other colours.

- Unused storage (empty, or unchanged for 30+ min) keeps its storage-ink square but is drawn hollow (1.2px outline), so
  the state reads by shape.

#### Map Glyphs and Marks (signature)

- Reference marks are drawn on the canvas in amber 800 Archivo with a 3px ink knock-out, offset up-right of the glyph
  they annotate. Selection is a 2px paper ring (11px radius) or a 2px paper stroke along a line.

### Do's and Don'ts

#### Do:

- **Do** give every exception a reference mark († power, ○ idle, § trains, ¶ storage just filled, * supply) and put the
  same mark on the sheet and the map.
- **Do** read canvas inks from the CSS tokens so both themes stay in sync.
- **Do** set numbers in tabular lining figures, condensed, right-aligned in a fixed column.
- **Do** give every map state a distinct shape so it reads without hue.
- **Do** separate with rules, not boxes: 1px row rules, 2px paper under mastheads.

#### Don't:

- **Don't** use amber for anything except "needs attention".
- **Don't** use red for anything except no power and derailed.
- **Don't** colour map features by category (no per-resource hues); amber and red on the map are marks and faults only.
- **Don't** add cards, KPI tiles, rounded corners, shadows or gradients.
- **Don't** add a second typeface or a hue accent for selection.
- **Don't** let a changing value move a column.
