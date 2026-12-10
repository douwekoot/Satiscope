# Satiscope design system

The one place Claude sessions and people check before building or changing UI in `web/`. It is the rulebook; the sources
it points to hold the detail.

| Need                                           | Source of truth                                                                   |
|------------------------------------------------|-----------------------------------------------------------------------------------|
| Token values in code                           | `web/src/theme.js` (`C`, `themeConfig`). Never hard-code a colour in a component. |
| Token names and named rules, compact           | `DESIGN.md`                                                                       |
| Layout, page patterns, status table, decisions | `docs/design-language.md`                                                         |
| Ant Design tooling, ficsit.app palette         | `docs/design-references.md`                                                       |
| This file                                      | Component rules, patterns, writing rules, do and don't, checklist                 |

If two sources disagree, `theme.js` wins for values and `docs/design-language.md` wins for patterns. Fix the other one
in the same change.

## 1. Principles

1. Glanceable on a second monitor: the top of the screen answers "is anything wrong?".
2. Problems first, then figures. Every figure leads to its problem, every problem to the map.
3. One attention colour. Red only for no power and derailed.
4. State is never colour alone: own icon shape plus a text label.
5. Rule-based advice only, no AI.
6. Real Ant Design components. Map and charts are the only custom surfaces.
7. Flat: thin borders, no gradients, glows, shadows or hero-plus-cards layouts.

## 2. Tokens

Dark only. Roboto only. Values live in `theme.js`.

| Token                        | Value                                         | Use                                               |
|------------------------------|-----------------------------------------------|---------------------------------------------------|
| ground                       | `#1a1a1c`                                     | page and map background                           |
| surface                      | `#202023`                                     | cards, rail, header                               |
| raised                       | `#28282c`                                     | hover, selected row, table header, tooltips       |
| border                       | `#303034`                                     | dividers, card borders                            |
| line                         | `#6b6b70`                                     | control borders, belts, idle marks                |
| text / text2 / text3 / text4 | `#f5f5f5` / `#d4d4d4` / `#a3a3a3` / `#8f8f94` | primary, secondary, labels and captions, disabled |
| orange                       | `#ff6f00`                                     | attention and selection only                      |
| red                          | `#ff4d4f`                                     | no power, derailed                                |
| ink                          | `#1d1d1d`                                     | text on a light or orange fill                    |

Type: 14 px body, 12 px captions and labels, 20 px page title (600), 24 px figures, 16 px brand. Every figure uses
`font-variant-numeric: tabular-nums` (`.num`), right-aligned in tables.
Shape: radius 2 / 4 / 6 (small / default / cards and frames). Controls 32 px high.
Spacing: 4, 8, 12, 16, 24 only. Page gap 16, page padding 16 24 24.
Motion: off (`motion: false`). Only exception: the 150 ms check pop on Mark fixed. Respect `prefers-reduced-motion`.
Colours of the in-game power graph (Consumption orange, Max consumption cyan, Capacity light grey) are the one sanctioned exception to the
colour rules, inside that chart only.

## 3. Component rules

Use the Ant component, then set the token in `theme.js`, then (last) a small CSS class in `styles.css`. A custom control
is a last resort and needs a reason in a comment.

| Need                                     | Use                                               | Rule                                                                                                                                                  |
|------------------------------------------|---------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| Primary action                           | `Button type="primary"`                           | Fill `#f5f5f5`, text ink, no shadow. Never orange. One per view.                                                                                      |
| Secondary action                         | `Button` (default), `size="small"` in cards       | Icon plus label.                                                                                                                                      |
| Destructive action                       | `Button` (plain in rows/menus; `danger` in modals) | Plain neutral buttons in rows, cards, lists and menus. `danger` is reserved for `Modal` footers, irreversible `Popconfirm` actions, and rail `Quit Satisfactory`. |
| Icon-only action                         | `Button` + `aria-label`                           | 32 px target.                                                                                                                                         |
| Link-like action                         | `Button type="link"` or `type="text"`             | Colour text, not orange.                                                                                                                              |
| View switch, filter, range               | `Segmented size="small"`                          | Counts inside the label.                                                                                                                              |
| On/off setting                           | `Switch`                                          | Light grey, never orange.                                                                                                                             |
| Tables                                   | `Table size="small"`, no pagination               | Header on raised, text3 labels, right-aligned tabular numbers, clickable rows with pointer cursor, picked row = raised fill + 2 px orange left edge.  |
| Figures                                  | `Card` + `Statistic`                              | Selected cell: raised fill + 2 px orange underline.                                                                                                   |
| Coverage, meters                         | `Progress size="small"`                           | Grey while covered, orange below 100%. `role="meter"` with value text.                                                                                |
| Two sections side by side                | `Splitter` via `Split` in `common.jsx`            | Side by side from 1600 px (Trains 1100), stacked below.                                                                                               |
| Details of a task, phase, project, alert | `Modal`, centred                                  | Never a side `Drawer`. A map object's details are the exception: a small card floating top left over the map (`.mapfloat`), never a blocking window.  |
| Banners (paused, closed, map info)       | `Alert`, `showIcon={false}` for game states       | Dismissible only when it explains a map filter.                                                                                                       |
| Search                                   | `AutoComplete` grouped                            | Select flies to the result.                                                                                                                           |
| Forms and Settings                       | `Form` + `Form.Item`; `Menu` + `.setrow`          | Settings has a left section `Menu` (208 px, horizontal below 768 px) and one section's divided rows on the right (max 720 px); switches save at once, whole-number fields (`NumField`) save on blur or Enter, each section has `Reset to recommended`. |
| Empty, loading                           | `Empty` with one sentence, `Skeleton`             | Never a spinner over content.                                                                                                                         |
| Menus on elements                        | `Dropdown` via `withContext` in `contextmenu.jsx` | See 4.4.                                                                                                                                              |
| Icons                                    | `@ant-design/icons` (existing) + `Tabler` (new)   | Keep existing Ant icons (never swap one); new icons use Tabler Icons (`tabler.jsx`). Status icons come from `Mark` in `common.jsx`.                   |

Orange is allowed on: the selection underline or edge, map rings, "What to do" rule (non-power problems), Needs
attention and Train stopped marks, coverage below 100%, the Menu selected item. Nowhere else.

## 4. Patterns

### 4.1 Problems

- Types: Power, Trains (shown as Transport: trains plus the factory doctor's belt, pipe and delivery problems), Supply.
  No others.
- Detail lead is always `DetailLead`: place as grey caption, "What to do" as one large sentence with a thin left rule
  (red for no power and derailed, else orange), then facts as label-over-value pairs. No Alert box, no Descriptions
  table.
- Actions are small buttons: Mark fixed, Snooze (Popover: 15 minutes, 1 hour, 4 hours, a time of day, Hide for good),
  then primary Show on map.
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

### 4.2 Feedback and alerts

- In-app feedback (Mark fixed, Snooze, Hide, moves, bulk actions): Ant `message`, `maxCount: 3`, about 6 s, with Undo as
  a small link-style Button inside. Mark fixed is `message.success`, the rest `message.info`. Failures `message.error`
  with the reason.
- Alerts while the window is not focused (fuse, batteries, derailed, storage full): Ant `notification`, bottom right,
  with a Show action, stays until closed. Hidden or minimised window: Electron toast.
- Never mix the two. Never use `Modal.confirm` for something Undo can fix.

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

Doctor page (`pages/Doctor.jsx`, parts in `doctor.jsx`): one toolbar row (Diagnoses / By factory, type Segmented with
counts, a **Show** Dropdown with Root causes only, Backed up lines, Filling up and Hidden with their counts, and an "n
extra on" `Tag`). Below it the list beside the picked one's detail (Split from 1100 px, filling the window, each
scrolling inside its card). List columns: Problem (mark, title, "type · area · line") and Loss, with a tooltip. Detail
order: place, What to do, a meter named after the item with a label at each end (Arrives now, Needed for full output;
orange below 100%, grey for backed up), facts, Fixes (`Table`: tick (the Work check-off), fix and effect, Now, Target,
Add to Work as a toggle: Task added, then grey, hover shows Remove from tasks), a `Collapse` with Cause chain (`Timeline`,
Root cause `Tag`), Machines (`Table`) and Map preview, all closed at first and remembered, then Resolve, Snooze (time set
in Settings, default 1 hour) and Dismiss with Show on map; hidden diagnoses are listed under Hidden with Restore. Ticking
every fix resolves it. Guesses carry a grey "Likely" `Tag` with a tooltip. Backed up is grey (`blocked` mark) and stays
off the Dashboard. Factory windows list their diagnoses with Open in Doctor.

### 4.6b Overview

A strip with power (one bar: consumption fill, max consumption tick, capacity end), trains (pills: moving filled, parked
hollow, stopped orange square, derailed red square) and storage (one square per container, full ones light), each
opening its page. Then Factories: one key row, then one row per factory sorted by state (no power, needs attention,
backed up, idle, producing): state `Mark`, name and what it makes, the What to do sentence ("Nothing to do." when there
is none), a box per machine type with its count and how many are not simply producing (border orange for needs
attention, red for no power, grey otherwise, always with a mark and words), types with a problem first, worst first; then Open details (text `Button` with an eye icon, text3). No in/out lines or explainer text.
Problems only (`Switch`) keeps no power, needs attention and backed up. A row opens the centred factory window.

### 4.7 Pages

Full width, no maximum, 16 px gaps. Page head: title left, status line and Refresh right. Dashboard order: figure bar,
problem pager and detail, Items table. Simple mode is one window high with no scroll. Tables and lists scroll inside
their card, problems never do.

## 5. Writing rules

- Sentence case everywhere. Plain nouns: "No power", not "Unpowered".
- Game terms: Consumption, Max consumption, Capacity, Production. Not Used, Peak, Headroom.
- One "What to do" sentence per problem, imperative, rule-based, no jargon.
- Units after the number with a space: `120 MW`, `45 /min`, `3 min`.
- No taglines, card subtitles, footnotes or "how this works" lines. Keep only labels, empty states, errors and the one
  "What to do".
- Buttons say the action ("Mark fixed", "Show on map"), not "OK" or "Submit".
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
| `Segmented` for views                | custom tab buttons                                               |
| one "What to do" sentence            | a paragraph, an Alert box, a Descriptions table                  |
| grey for ok, full, backed up         | green for ok, orange for ok                                      |
| dash and marker per chart series     | colour-only series                                               |
| `aria-label` on icon buttons         | an icon button with no name                                      |

Never: gradients, glows, box shadows, a light theme, a second typeface, a hero banner with three cards and a footer,
emoji as icons, orange button fills (the rail's Play Satisfactory button and the Server alert's Install FRM button are the deliberate exceptions).

## 7. Checklist before you finish UI work

1. Only Ant components, `@ant-design/icons` (kept where already used) and Tabler Icons via `tabler.jsx` (for new icons); colours via `C` or tokens.
2. Orange used only where section 3 allows; red only for no power, derailed, and the sanctioned `danger` confirmations in section 3.
3. Every state has a shape and a label.
4. Every interactive element works by keyboard, icon-only buttons have `aria-label`, text contrast at least 4.5:1, focus
   visible.
5. Loading, empty, error and game-closed or paused states exist.
6. No taglines or over-explaining text; game terms used.
7. Rendered and checked in `npm run demo` or `npm run dev:demo` (screenshot, narrow and wide).
8. `npm run test:e2e` passes; update `e2e/app.spec.js` if you changed a flow.
9. Docs updated in the same change: this file if a rule changed, `docs/design-language.md` if a pattern changed,
   `docs/client-api.md` if an endpoint changed, `README.md` if user-facing.
