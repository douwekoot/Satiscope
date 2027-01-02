# Satiscope design system

The one place Claude sessions and people check before building or changing UI in `web/`. It is the rulebook; the sources
it points to hold the detail.

| Need                                           | Source of truth                                                                   |
|------------------------------------------------|-----------------------------------------------------------------------------------|
| Token values in code                           | `web/src/theme.js` (`C`, `themeConfig`). Never hard-code a colour in a component. |
| Token names and named rules, compact           | `DESIGN.md`                                                                       |
| Layout, page patterns, status table, decisions | `docs/design-language.md`                                                         |
| Ant Design tooling, banned clichés             | `docs/design-references.md`                                                       |
| This file                                      | Component rules, patterns, writing rules, do and don't, checklist                 |

If two sources disagree, `theme.js` wins for values and `docs/design-language.md` wins for patterns. Fix the other one
in the same change.

## 1. Principles

1. Glanceable on a second monitor: the top of the screen answers "is anything wrong?".
2. Problems first, then figures. Every figure leads to its problem, every problem to the map.
3. Orange for attention, teal for selection and running. Red only for no power and derailed.
4. State is never colour alone: own icon shape plus a text label.
5. Rule-based advice only, no AI.
6. Real Ant Design components. Map and charts are the only custom surfaces.
7. Flat: thin borders, no gradients, glows, shadows or hero-plus-cards layouts.

## 2. Tokens

Dark only. Roboto for text, Roboto Flex for titles. Values live in `theme.js`.

| Token                        | Value                                         | Use                                               |
|------------------------------|-----------------------------------------------|---------------------------------------------------|
| ground                       | `#1a1a1c`                                     | page and map background                           |
| surface                      | `#202023`                                     | cards, rail, header                               |
| raised                       | `#28282c`                                     | hover, open page in a side menu, tooltips         |
| border                       | `#303034`                                     | dividers, card borders                            |
| line                         | `#6b6b70`                                     | control borders, belts, idle marks                |
| text / text2 / text3 / text4 | `#f5f5f5` / `#d4d4d4` / `#a3a3a3` / `#8f8f94` | primary, secondary, labels and captions, disabled |
| orange                       | `#ff6f00`                                     | attention; the open page in a side menu           |
| red                          | `#ff4d4f`                                     | no power, derailed                                |
| ink                          | `#1d1d1d`                                     | text on a light or orange fill                    |
| teal / tealLit               | `#1f5b69` / `#3a8ea3`                         | selected Segmented and calm band / focus, tabs, picked edge, running tiles |
| picked (`--picked`)          | `#1b3a42`                                     | the picked row                                    |

Type: 13 px body, 12 px captions and labels, 20 px page title and 14 px card titles in Roboto Flex (wide: `font-stretch` 125% and 112%), 18 px figures, 16 px brand (Roboto). Every figure uses
`font-variant-numeric: tabular-nums` (`.num`), right-aligned in tables.
Shape: square corners everywhere. Only the side menus and the title bar buttons keep a radius (6), and round dots stay round. Controls 30 px high, 24 px when small.
Spacing: 4, 8, 12, 16, 24 only. Cards are spaced boxes, each with its own border, 12 px apart and 24 px from the edge (12 px on a phone). Dashboard and Resources are the exceptions: they run edge to edge, their cards sharing borders.
Motion: off (`motion: false`). Exceptions: the 150 ms check pop on Mark fixed, and the pixel factory in the Dashboard band (belt, miner and smoke move in whole steps while machines are lit; still when paused or off). Respect `prefers-reduced-motion` and Settings > Display > Animations (`motion.js`: off while unfocused by default, always off, or always on).
Colours of the in-game power graph (Consumption orange, Max consumption cyan, Capacity light grey) are the one sanctioned exception to the
colour rules, inside that chart only.

## 3. Component rules

Use the Ant component, then set the token in `theme.js`, then (last) a small CSS class in `styles.css` (shell and older parts) or `pages.css` (page layouts and `parts.jsx`). A custom control
is a last resort and needs a reason in a comment.

| Need                                     | Use                                               | Rule                                                                                                                                                  |
|------------------------------------------|---------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| Primary action                           | `Button type="primary"`                           | Fill `#f5f5f5`, text ink, no shadow. Never orange. One per view.                                                                                      |
| Secondary action                         | `Button` (default), `size="small"` in cards       | Icon plus label.                                                                                                                                      |
| Destructive action                       | `Button` (plain in rows/menus; `danger` in modals) | Plain neutral buttons in rows, cards, lists and menus. `danger` is reserved for `Modal` footers, irreversible `Popconfirm` actions, and rail `Quit Satisfactory`. |
| Icon-only action                         | `Button` + `aria-label`                           | 30 px target.                                                                                                                                         |
| Link-like action                         | `Button type="link"` or `type="text"`             | Colour text, not orange.                                                                                                                              |
| Page or view switch                      | `PageTabs` (`web/src/pagetabs.jsx`)               | Ant Tabs with an orange underline, in a band under the page head.                                                                                     |
| Filter, range                            | `Segmented size="small"`                          | Counts inside the label.                                                                                                                              |
| On/off setting                           | `Switch`                                          | Light grey, never orange.                                                                                                                             |
| Tables                                   | `Table size="small"`, no pagination               | Header on surface, text3 labels, right-aligned tabular numbers, clickable rows with pointer cursor, one line per row, picked row = `--picked` fill + 3 px teal left edge.  |
| Figures                                  | `Figs` in `parts.jsx`, one strip under the head    | At most one short note per figure. Selected cell: 3 px teal underline. Dashboard only (`fit`): each figure shows its icon beside its name; when the names do not fit on one line, the names move to tooltips and only the icons stay. When the icons do not fit either, cells tighten and the "/ total" part moves to the tooltip.                                                          |
| Coverage, meters                         | `Progress size="small"`                           | Grey while covered, orange below 100%. `role="meter"` with value text.                                                                                |
| Two sections side by side                | `Splitter` via `Split` in `common.jsx`            | `cls="pgtwo"` inside `.pgsplit`: side by side from 1100 px, filling the window, stacked below.                                                                                               |
| Details of a task, phase, project, alert | `Modal`, centred                                  | Never a side `Drawer`. A map object's details are the exception: a small card floating top left over the map (`.mapfloat`), never a blocking window.  |
| Banners (paused, closed, map info)       | `Alert`, `showIcon={false}` for game states       | Dismissible only when it explains a map filter.                                                                                                       |
| Search                                   | `AutoComplete` grouped                            | Select flies to the result.                                                                                                                           |
| Forms and Settings                       | `Form` + `Form.Item`; `Menu` + `.setrow`          | Settings has a left section `Menu` (208 px, horizontal below 768 px) and one section's divided rows on the right (max 720 px); switches save at once, whole-number fields (`NumField`) save on blur or Enter, each section has `Reset to recommended`. |
| Empty, loading                           | `Empty` with one sentence, `Skeleton`             | Never a spinner over content.                                                                                                                         |
| Menus on elements                        | `Dropdown` via `withContext` in `contextmenu.jsx` | See 4.4.                                                                                                                                              |
| Icons                                    | `@ant-design/icons` (existing) + `Tabler` (new)   | Keep existing Ant icons (never swap one); new icons use Tabler Icons (`tabler.jsx`). Status icons come from `Mark` in `common.jsx`.                   |

Orange is allowed on: map rings, the Dashboard band when something has stopped, "What to do" rule (non-power problems), Needs
attention and Train stopped marks, coverage below 100%, the selected item of a side menu. Nowhere else.
Teal is allowed on: picked rows, `Segmented`, `Tabs`, focus, progress towards a goal, running tiles, the calm band. Never in a side menu, the brand or the title bar.

## 4. Patterns

### 4.1 Problems

- Types: Power, Trains (shown as Transport: trains plus the factory doctor's belt, pipe and delivery problems), Supply.
  No others.
- Detail lead is always `DetailLead`: place as grey caption, "What to do" as one large sentence with a thin left rule
  (red for no power and derailed, else orange), then facts as label-over-value pairs. No Alert box, no Descriptions
  table.
- Actions are small buttons: Mark fixed, Snooze (the time set in Settings, default 1 hour; 15 minutes, 1 hour,
  4 hours and 1 day in its arrow), Dismiss, then primary Show on map.
- A resolved problem returns as a new one if its rule fires again.
- Rule sentences live in `RULES` in `model.jsx`. One sentence, plain, rule-based.
- State marks come from `Mark`, reference marks † no power, ‡ derailed, § stopped train on sheet and map.

| State                  | Shape                     | Colour |
|------------------------|---------------------------|--------|
| Producing              | filled check circle       | text2  |
| Backed up              | filled pause circle       | text3  |
| Idle                   | outlined minus circle     | text3  |
| No power, fuse tripped | filled warning triangle   | red    |
| Derailed               | filled close circle       | red    |
| Train stopped          | filled stop               | orange |
| Docked                 | grey square               | text3  |
| Unchanged              | outlined clock            | text3  |
| Needs attention        | filled exclamation circle | orange |

Where a place has many machines, `Tiles` draws one square per machine, train or container (at most 20, keeping the
proportions), with `TileKey` as its key: running solid teal, backed up half filled grey, idle or docked outlined, needs
attention or stopped orange with a dark centre, producing but needing attention teal with an orange corner, no power or derailed red with a slash, containers filled as far as they are full.

### 4.2 Feedback and alerts

- In-app feedback (Mark fixed, Snooze, Hide, moves, bulk actions): Ant `message`, `maxCount: 3`, about 6 s, with Undo as
  a small link-style Button inside. Mark fixed is `message.success`, the rest `message.info`. Failures `message.error`
  with the reason.
- Alerts while the window is not focused (fuse, batteries, derailed, storage full): Ant `notification`, bottom right,
  with a Show action, stays until closed. The desktop app shows an Electron toast as well.
- Never mix the two. Never use `Modal.confirm` for something Undo can fix.

**Announcements** (`announcement.jsx`) are the one pop-up that opens by itself: picture left when there is one, title
and text, a 1 px `text3` border and a darker backdrop (82% black) than other windows.

### 4.3 Details windows

Details of a task, phase, project or alert open in a centred `Modal`. Map object details (marker, line, node, pin) float
as a card top left over the map instead, so the map and right-hand zoom controls stay usable. Edit in place where the row allows it. Footer
buttons: secondary left of primary, Cancel as text.

### 4.4 Right-click menus

One menu, `contextmenu.jsx`. Plain Ant menu items with icons, no colour, nothing destructive on plain background.

- Plain background: Refresh data, Copy link, Go to.
- On an element: only that element's actions (the same as its "…" menu), never mixed with the app-wide items. Add with
  `withContext(items, onSelect)`.
- Built-in groups (All tasks, Uncategorised, Suggested) offer Open details only. Your own tasks, phases and projects add
  Rename, Delete, Move.
- The browser menu stays on text fields, selected text, the map canvas and with Shift.

### 4.5 Charts

Hand-drawn SVG in `chart.jsx` (`TimeChart`). Thin lines, recessive grid on border, axis text text3, tabular figures,
shared crosshair, lines break at gaps.

- Multi-series charts: series differ by dash (solid, dashed, dotted) and end marker (circle, ring, square, triangle), a
  legend in the card header and a direct label at the line end. Greys for ordinary series, red only for No power † and
  fuse trips.
- Power over time: the in-game power graph look. Dark panel, plain solid lines (Consumption orange, Capacity light
  grey), legend under it with live values, segmented battery gauge on the right.
- Range is a small Segmented (5 min, 10 min, 30 min, Custom; the Custom picker has Last 1 h, 24 h, 7 d), one shared choice (`sc-history-range`).
- States: Skeleton loading, Empty with "Open Settings" when history is off, info Alert under 3 samples (`HistoryGate`).

Flow (`flowchart.jsx`, page `pages/Flow.jsx`) is the second drawn chart: items in columns from raw to finished, joined by
ribbons as wide as what they carry per minute now.

- Ribbons are grey. The picked item is bold and its share of every ribbon is teal, deep teal further down the line.
- Short items carry an orange edge and the missing amount as a number. In one factory the word "short" stands there.
- Hatched box on the right: no machine takes it. Open box on the left: it comes from elsewhere. A key names both.
- Water is off by default, since it dwarfs the rest. Loops run back under the columns.
- Items keep their place when new amounts arrive. A factory that does not fit scrolls inside its card.
- On a phone it shows one item with what goes in and what takes it.

### 4.6 Map

Drawn on one canvas in metres, cached per `MapCanvas.jsx` (keep per-frame work cheap, no React state on pointer moves).
Marks (`web/src/map/markers.js`, "Beacons"): healthy things are small and quiet, problems get a larger pictogram on a
stem. Machine: small solid dot running, dashed ring idle, heavy ring blocked, red bolt flag † no power. Train:
locomotive badge (round dark disc, light rim, side locomotive facing its east/west travel) moving, small grey square
parked, orange pause flag § stopped, red cross flag ‡ derailed. Station: rounded bar; generator: bolt (solid on,
outlined off); storage: tiny square. Player: round badge in the player's own colour (never orange or red) with a light
rim and a helmeted head and shoulders. Selection is a heavy orange ring. Detail card floats over the map and never
resizes it.

Detail by zoom (`map/zoom.js`): overview (areas are icons with a problem count, red with † when it includes no power or a
derailed train, else orange), area (boxes and names, healthy items merged into white counted badges on a world-fixed
grid), detail (every machine, belts, pipes, poles, local power lines, machine names). Problem marks are drawn above
everything; area icons and badges above all lines and stations, below players and pins. Backed-up marks are grey and
appear from the area band. Resource nodes show at every zoom. Collectibles (`map/collect.jsx`) also show at every zoom,
each kind its own shape and letter: hexagon B / Y / P for power slugs, ringed disc for a Mercer Sphere, four-point
star S for a Somersloop, rounded square D for a drop pod (an outline once looted); muted colours, never orange or red. In the overview your own labels
hide (pin titles, drawing, drawn-area and network names, small and medium text boxes), except on the selected or ringed
item; large text boxes stay. Dense overview area icons (and co-located badges) nudge apart around the largest area so icons and problem counts never overlap. Area icons (`AreaIconModal`) and coloured networks (`networks.jsx`) disallow the reserved orange and red. Thresholds and problem types live in Settings > Map.

### 4.6a Factory doctor

Doctor page (`pages/Doctor.jsx`, parts in `doctor.jsx`): one toolbar row (Problems / By factory tabs, type Segmented with
counts, search, and a **Show** Dropdown with Root causes only, Backed up lines, Filling up and Hidden with their counts,
and an "n extra on" `Tag`). Below it the list beside the picked one's detail; both views keep the same split. Problems
has one line per row: mark and title, Factory (wide windows), Loss, Arrives. By factory lists Machines, Productivity and
Problems per factory, no power first; picking one shows its problems, with a Select when it has several. Detail order:
title with Resolve, Snooze (time set in Settings, default 1 hour), Dismiss, Open factory, Open in window and Show on map;
place; What to do; facts on one line; a meter named after the item with a label at each end (orange below 100%, grey for
backed up); Fixes (`Table`: tick (the Work check-off), fix and effect, Now, Target, Add to Work as a toggle); then Cause
and Machines as `Tabs` beside the map. Hidden diagnoses are listed under Hidden with Restore. Ticking every fix resolves
it. Guesses carry a grey "Likely" `Tag` with a tooltip. Backed up is grey (`blocked` mark) and stays off the Dashboard.
Factory windows list their diagnoses with Open in Doctor; one without power says so there too.

### 4.6b Overview

Six cards, two per row, filling the window (`pages/OverviewCards.jsx`): Factories (state mark, name, `Tiles`, producing
of total), Problems, Power (last 30 minutes in the game's colours), Transport, Resources (made of used per short item)
and Work. A card shows as many rows as fit and its button opens the page. A factory opens the centred factory window.
All n opens the factory list: one key row, then one row per factory sorted by state (no power, needs attention, backed
up, idle, producing): state `Mark`, name and what it makes, the What to do sentence, a box per machine type with its
count and how many are not simply producing (border orange for needs attention, red for no power, grey otherwise, always
with a mark and words), then Open details. It has search, Problems only and New factory.

### 4.7 Pages

Full width, no maximum. Page head: title left, status line and Refresh right; a page's own buttons go in a `.pgtools` row below it. One exception: the Dashboard's Simple button sits in the head, left of Refresh (Douwe, 2026-12-25). Head buttons are normal outlined buttons, not full-height blocks (Douwe, 2026-12-29). From
1100 px a page is one window high: its columns fill the window and scroll inside their card; narrower it stacks and the
page scrolls. Dashboard order: status band, figure strip, problem list beside its detail. Transport is one list of
trains, vehicles, ports and stations. Resources has two views, Items and Containers (`#/storage`); there is no Storage
page. Simple mode is one window high with no scroll.

## 5. Writing rules

- Sentence case everywhere. Plain nouns: "No power", not "Unpowered".
- Game terms: Consumption, Max consumption, Capacity, Production. Not Used, Peak, Headroom.
- One "What to do" sentence per problem, imperative, rule-based, no jargon.
- Units after the number with a space: `120 MW`, `45 /min`, `3 min`.
- No taglines, card subtitles, footnotes or "how this works" lines. Keep only labels, empty states, errors and the one
  "What to do".
- Buttons say the action ("Mark fixed", "Show on map"), not "OK" or "Submit".
- Text is not selectable (`styles.css`, on `body`). Fields, commands, paths and error messages opt back in; give anything else
  people copy the `selectable` class.
- No native `title` that only repeats a control's own text (`web/src/notitles.js` removes the ones Ant Design adds). An icon button
  gets its name from `aria-label`.
- Errors say what failed and what to do. Empty states are one sentence.
- Nothing about AI. Tips are rules.

## 6. Do and don't

```jsx
// Do: Ant component, token from theme.js, state by shape and label.
<Button type="primary" onClick={showOnMap}>Show on map</Button>
<Mark sev="blocked" /> Backed up

// Don't: orange fill, hard-coded colour, colour-only state.
<Button style={{ background: '#ff6f00' }}>Show on map</Button>
<span style={{ color: 'green' }}>●</span>
```

| Do                                   | Don't                                                            |
|--------------------------------------|------------------------------------------------------------------|
| `C.orange` from `theme.js`           | a hex literal in a component                                     |
| Ant `Modal` for details              | a side `Drawer` for details                                      |
| `message` with Undo and `maxCount` 3 | a toast library, `alert()`, `Modal.confirm` for undoable actions |
| `PageTabs` for pages and views       | `Segmented` or custom tab buttons                                |
| one "What to do" sentence            | a paragraph, an Alert box, a Descriptions table                  |
| grey for ok, full, backed up         | green for ok, orange for ok                                      |
| dash and marker per chart series     | colour-only series                                               |
| `aria-label` on icon buttons         | an icon button with no name                                      |

Never: gradients, glows, box shadows, a light theme, a third typeface, a hero banner with three cards and a footer,
emoji as icons, orange button fills (the rail's Play Satisfactory button and the Server alert's Install FRM button are the deliberate exceptions).

## 7. Checklist before you finish UI work

1. Only Ant components, `@ant-design/icons` (kept where already used) and Tabler Icons via `tabler.jsx` (for new icons); colours via `C` or tokens.
2. Orange and teal used only where section 3 allows, no teal in the side menus; red only for no power, derailed, and the sanctioned `danger` confirmations in section 3.
3. Every state has a shape and a label.
4. Every interactive element works by keyboard, icon-only buttons have `aria-label`, text contrast at least 4.5:1, focus
   visible.
5. Loading, empty, error and game-closed or paused states exist.
6. No taglines or over-explaining text; game terms used.
7. Rendered and checked in `npm run demo` or `npm run dev:demo` (screenshot at 1920, 1366 and 390 px wide).
8. `npm run test:e2e` passes; update `e2e/app.spec.js` if you changed a flow.
9. Docs updated in the same change: this file if a rule changed, `docs/design-language.md` if a pattern changed,
   `docs/client-api.md` if an endpoint changed, `README.md` if user-facing.
