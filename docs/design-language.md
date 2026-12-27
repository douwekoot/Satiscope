# Satiscope design language

Status: agreed in draft with Douwe on 2026-11-28, drawn from mock-up direction D. Open points are in section 8b. Only the
`/tips` and `/model` pages still use the older look.

## 1. Principles

1. Glanceable on a second monitor. The top of the screen answers "is anything wrong?" in one look.
2. Problems first, then figures. Every figure leads to the problem behind it, and every problem leads to the place on
   the map.
3. Orange means "look here". Teal means "selected" or "running". Side menus, the brand and the title bar keep grey with
   orange text for the open page. Red means no power or derailed, nothing else.
4. State is never colour alone. Every state has its own icon shape and a text label.
5. Rule-based advice only. Each problem carries one plain "What to do" sentence. No AI.
6. Ant Design components only. The map drawing and the History charts are the only custom surfaces.
7. No gradients, glows, or hero-plus-cards layouts. Flat surfaces, thin borders.

## 2. Tokens

Colour (dark only for now)

| Token   | Value                          | Use                                                                                                                          |
|---------|--------------------------------|------------------------------------------------------------------------------------------------------------------------------|
| ground  | `#1a1a1c`                      | page background, map background                                                                                              |
| surface | `#202023`                      | cards, rail, header                                                                                                          |
| raised  | `#28282c`                      | hover, open page in a side menu                                                                                 |
| border  | `#303034`                      | dividers, card borders                                                                                                       |
| line    | `#6b6b70`                      | control borders, belts, idle marks                                                                                           |
| text    | `#f5f5f5`                      | primary text                                                                                                                 |
| text2   | `#d4d4d4`                      | secondary text, producing marks                                                                                              |
| text3   | `#a3a3a3`                      | labels, captions                                                                                                             |
| text4   | `#8f8f94`                      | tertiary, disabled                                                                                                           |
| orange  | `#ff6f00`                      | attention: problem marks, rings on the map, the Dashboard band when something has stopped, and the open page in a side menu. Never a button fill, with one deliberate exception: the rail's Play Satisfactory button (like the launcher's Play). |
| primary | `#f5f5f5` fill, `#1d1d1d` text | primary button (as in D v22)                                                                                                 |
| teal    | `#1f5b69`, `#3a8ea3`, row `#1b3a42` | selection outside the side menus, and running |
| red     | `#ff4d4f`                      | no power, derailed                                                                                                           |
| ink     | `#1d1d1d`                      | text on orange fills                                                                                                         |

Type: Roboto; Roboto Flex, wide, for the page title, the status band and card titles, as on the website. 13 px body,
12 px labels and captions, 20 px page title, 18 px figures. Tabular numbers for every
figure.
Shape: square corners; the side menus and the title bar buttons keep 6 px. Control height 30 px, 24 px when small. Spacing steps 4, 8, 12, 16, 24.
Motion: off by default. Exceptions: the 150 ms check pop on Resolve, and the pixel factory in the Dashboard band, which moves while machines are lit and stands still when paused or off. Respect reduced motion and the Animations setting (Settings > Display).
Density: Comfortable or Compact, a setting (Ant compact algorithm).
Antd theme: colorPrimary teal for focus and selection tokens, `Menu` overrides it with grey and orange, but Button overrides primary to `#f5f5f5` with `#1d1d1d`
text and no shadow (as in mock-up D v22).

## 3. Status vocabulary

| State                  | Icon                                             | Colour | Label                      |
|------------------------|--------------------------------------------------|--------|----------------------------|
| Producing              | filled check circle                              | text2  | Producing                  |
| Backed up              | filled pause circle                              | text3  | Backed up                  |
| Idle                   | outlined minus circle                            | text3  | Idle                       |
| No power, fuse tripped | filled warning triangle                          | red    | No power †, Fuse tripped † |
| Derailed               | filled close circle (map: red disc with a cross) | red    | Derailed ‡                 |
| Train stopped          | filled stop                                      | orange | Train stopped §            |
| Train docked           | grey filled square                               | text3  | Docked                     |
| Storage unchanged      | outlined clock                                   | text3  | Unchanged                  |
| Needs attention        | filled exclamation circle                        | orange | Short, starved             |
| Paused game            | pause                                            | text3  | Paused                     |

Reference marks stay: † no power, ‡ derailed, § stopped train. They appear on the sheet and on the map so the two can be
matched. Orange is not used for "ok".

## 4. Layout

- App shell: Ant Layout with a left rail (default) or top tabs, a setting. Brand mark top left. A "Start on" setting
  picks the opening screen (Dashboard default).
- Page head: title on the left, status line (Live, Paused, Game closed, Connecting) and Refresh on the right.
- Banner area under the head for game states (paused, closed). Ant Alert, no icon.
- Page body: full screen width, no maximum width. Cards stand apart as boxes with their own border, 12 px between them
  and 24 px from the edge (12 px on a phone); the page's toolbar stays an edge-to-edge band under the head. Dashboard and Resources are the exceptions: edge to edge,
  cards sharing their borders. From 1100 px the page is one window
  high; the list and its detail sit in an Ant Splitter (drag the bar to resize, double-click it to reset) and scroll
  inside. Below that they stack.
- Dashboard order, top to bottom: status band (the website's tile field with its pixel factory: orange when something
  has stopped, teal when it runs, grey while the game is off; the lit machines show the share producing), figure strip,
  then the problem list beside its detail.
- Simple mode (Dashboard header button, remembered): no rail and no tables, for a window beside the game or a second
  monitor. Exactly one window high, no scroll. The map fills the free space (fitted to the factory, the top problem
  ringed, zoom and whole-factory buttons). A strip under it holds the most urgent problem (What to do at 20 px, Open in
  Dashboard and Show on map), the Next problems as one-line rows (as many as fit, then "N more in the Dashboard") and
  the figures (power with its meter, machines, trains, items short, storage full). Below 900 px the strip stacks; in a
  small window the figures give way to the map. A Work column (300 px, `pages/SimpleWork.jsx`) sits beside the map and
  the strip: open tasks grouped by phase, area or project, tick to check off (the list scrolls inside), right-click for
  Open in Work and Show on map. Its Filter button sets Project (All tasks, a project, Uncategorised, Suggested) and
  Group by; Show done and Show suggested are the Work page's own switches. Open or closed and the choice are remembered
  (`sc-simple-work`); closed leaves a small button on the map. Hidden below 900 px. Any click leaves Simple mode and
  opens the full app at that problem. Full storage and backed-up machines are grey with their own shape everywhere;
  orange stays for problems on the Dashboard list.

## 5. Components and patterns

Figure strip (`Figs`). One row of figures under the head, the same on Dashboard, Power, Resources and AWESOME Sink. On
the Dashboard the user chooses which figures sit here and in what order, editing on the strip itself. Default: power,
machines, items short, trains, storage. Each one is a button that opens its topic. The selected one gets a 3 px teal
underline.

Problem list. One Ant Table, one line per problem: mark and name with its reference mark, Where and Type (wide windows),
Loss. Repeats of one kind fold into a "N more" row. Right in the card head: "N hidden", a text button that opens a Popover
list with "Show again", and Select. Arrow keys step through problems.

Detail panel. Ant Card, small. Title: status icon, problem name, reference mark. Extra (right): small buttons Mark fixed
Snooze and Dismiss, then the primary "Show on map" (light fill, not orange). Body: "What to do" as one large sentence with a thin
left rule (red only for no power and derailed, otherwise orange), then the facts as label and value on one wrapping line,
the affected machines in a small Table, and a map crop that rings them and takes the height that is left. No Alert box.

Problem actions. Always small buttons, the same as a Doctor diagnosis: Mark fixed (check icon), Snooze (clock, for the
time set in Settings, default 1 hour, with 15 minutes, 1 hour, 4 hours and 1 day in its arrow) and Dismiss. Mark fixed
hides the problem until the game stops reporting it; if it comes back it shows again. A snooze ends at its time. Dismiss
stays until you choose "Show again" in the "N hidden" popover. All of it is remembered across reloads. After an action the
panel jumps to the next problem in the same type and an Ant message offers Undo.

Select on the problem list turns on row checkboxes, shows "2 of 3 selected", and the same actions with counts ("Mark 2
fixed"), plus Cancel.

Tables. Ant Table, small, no pagination, header on surface with text3 labels, numbers right-aligned and tabular,
rows clickable with a pointer cursor. A picked row gets the dark teal fill and a 3 px teal left edge. Sorting on numeric
columns. Long tables scroll inside the card.

Coverage bars. Ant Progress, small. Grey while covered, orange when below 100%.

Figure and filter controls. Segmented, small, for view switches (Short, Surplus, All). Counts go inside the label.

Map page. A toolbar above the map: an AutoComplete search grouped by Areas, Trains and stations, and Machines (selecting
flies to the result), Pin, an All / Problems only Segmented and Hide panel (Key and layers when hidden). A 300 px panel
docked right of the map switches between Key and Layers (grouped checkboxes: Factory, Transport, Power, World); nothing
floats over the factories. It starts open from 992 px. Below the detail zoom only large areas (8 machines or a power
plant) carry their name, and zoomed out each area has one problem count. The map fills the rest of the window. Vertical zoom buttons (+, −, whole map, go to player)
top right, a scale bar with the grid cell and metre readout bottom left, and a "Colour map / Dark map" Segmented bottom
right. A 360 px detail card floats over the left of the map while the zoom buttons stay top right, so the map keeps its
size (a bottom Drawer on narrow screens); it is built like the Dashboard detail: action sentence, facts, machine rows.
Adding or editing a pin opens a small form card next to the pin's point on the map, not a dialog. Selection is an orange
ring, heavier than the highlight ring. A dismissible info Alert says what is being shown when the map was opened from a
figure ("2 machines without power in Concrete factory."). Highlighted things get an orange ring. Without the world image
an Alert says "World map not downloaded".

Predicted speed layer (Map). A switch at the top of the Layers panel, off by default; while it is on the panel has a third
tab, Causes, and the layer takes the place of the live machine marks, problem marks and storage badges. Each machine is a
gauge filled to its predicted speed: light grey at full speed, orange when held back, a rounded grey gauge when its product
is not needed, a dashed outline when off, the red disc without power, a small ring when it was built after the save. Belts
are thicker and lighter the fuller they are and dotted when stopped. Zoomed out, an area shows how many of its machines
are below full speed. Causes lists what holds machines back, most machines first. Picking a cause or a machine dims the rest
and draws the way between them in orange with numbered steps; the card says the cause in one sentence, then predicted against
measured speed and what its inputs need and get.

Notifications. Two kinds, never mixed. In-app feedback (Mark fixed, Snooze, Dismiss, bulk actions) uses the Ant
message API, at most 3 stacked, about 6 seconds, with Undo as a small link-style Button inside the message (message has
no action slot). Mark fixed is message.success, the others message.info. Alerts raised while the Satiscope window is not
focused (fuse blown, batteries low or empty, train derailed, storage full) use the Ant notification API at the bottom
right with a "Show" action, and stay until closed. Windows shows Electron's toast as well.

Work page. Projects on the left (All tasks, your projects, Uncategorised, then Suggested for rule tasks, set apart by a
divider), the task list on the right. One row above the list: a small add-task input in a Space.Compact with an "Add"
button (max 420 px, Enter also adds), then Show done and Add phase buttons. Tasks group by phase or area; By project is
an additional grouping available only on All tasks. Project grouping includes Uncategorised and Suggested when they have
visible tasks. While Show done is off, a phase whose tasks are all done is hidden too; a phase with no tasks stays. Rule
phases are fixed; inside a project you can add, rename, reorder and delete your own phases from the "…" menu on each
phase header, and pick a task's phase in its side panel. Suggested tasks carry a dashed "Rule" tag. A task opens an Ant
Drawer with phase, why, project and subtasks. Each phase ends in a quiet "Add task" text button that opens an input for
a task straight in that phase (Enter adds and stays open, Escape closes). Tasks move by dragging a row onto another
phase or onto a project in the list on the left (valid targets get a dashed outline, the one under the pointer the
raised fill), or through the "…" button on each row (Move to phase, split into this project's phases, No phase and the
rule phases; Move to project, including Uncategorised). Every move shows a message with Undo. Your tasks can sit in any
phase or in "No phase"; a rule task stays in its rule phase or one of its project's own phases.

History charts live on Power; there is no History page
(mock-up: https://claude.ai/artifact/PC9drwWnFaouPHENXJZitY). Power: the figure strip (with the time to the limit and the batteries), the Power
forecast card only when it warns, then power over time in the look of
the in-game power graph: a dark panel with plain solid lines (Consumption orange, Max consumption cyan, Capacity light grey, the game's
colours, the one exception to the colour rules), a legend under it with the live values, and a segmented battery gauge
on the right; then Generators, Networks and Consumption by area as three tables. Picking networks narrows the other two.
The chart card carries a small Segmented range (5 min, 10 min, 30 min, Custom with Last 1 h, 24 h, 7 d inside its picker),
one shared choice. No taglines or explainer lines under card titles. Overview is described in `docs/design-system.md` 4.6b.

Right-click menu (`web/src/contextmenu.jsx`): one Ant Dropdown opened at the pointer, plain menu items with Ant icons,
no colour, nothing destructive. Items: Refresh data, Copy link to this page, Go to (every page). The browser's own menu
stays on text fields, selected text and the map canvas, and with Shift held. Elements add their own groups with
`withContext(items, onSelect)` on `onContextMenu` (innermost element first); the app-wide items show only on plain
background, never beside an element's own options, so the menu offers what the "…" menus offer: on the Work page a task
gives Mark done, Open details, Show on map, Move to phase and Move to project, and a phase adds Rename, Move up, Move
down and Delete. On the Work page All tasks, Uncategorised and Suggested show only Open details, a project in the list
adds Open details, Rename and Delete project, your own tasks add Rename and Delete task, and every phase adds Open phase
details. Details of a task, a phase and a project open as a centred window (Ant Modal), never as a side drawer. Add
items to this menu, not a second one. Charts are the second custom surface after the map: hand-drawn SVG, thin lines, a
recessive grid on border, axis text in text3, tabular figures. Series on the Overview charts never differ by colour
alone: each has a dash pattern (solid, dashed, dotted) and its own end marker (circle, ring, square, triangle), a legend
in the card header and a direct label at the right end. Greys for ordinary series (text2, text3, #7d7d83), red only for
No power † and fuse trips (red triangles on the baseline). Lines break at gaps (game closed or paused). One crosshair is
shared by every chart on the page; the hovered chart shows a raised tooltip with the time and each value. Arrow keys
step the crosshair on a focused chart. States: Skeleton while loading, Empty with "Open Settings" when history is off,
an info Alert when there are fewer than 3 samples.

Power forecast. A small card: level icon and word (On track check circle, Watch clock, Needs attention orange
exclamation), the first rule note as "What to do" (orange rule only at Needs attention), then facts: used now, headroom,
use trend, capacity trend, limit in, batteries. As a Dashboard favourite ("Power forecast") the tile shows the time to
the limit and one line with the trend and battery time; it opens History.

Settings page. A left section Menu (208 px, horizontal below 768 px) with one section's divided rows on the right (max 720 px). Switches save at once, whole-number fields save on blur or Enter, and each section has Reset to recommended.

Empty, loading and closed states. Skeleton while connecting, Empty with one sentence when the game is closed, the map
falls back to the newest save.

Navigation. Click a figure: detail. Click a problem: detail. "Show on map": map with the problems highlighted. Back: the
browser-style back returns to the same dashboard selection (to be built; see gaps).

## 6. Map drawing rules

Machines: filled circle producing, ringed dot backed up, dashed ring idle, red triangle with † no power. Trains: filled
arrow moving, grey square docked, hatched orange square with § stopped. Belts line grey 2 px, rails dashed, power lines
dotted. Storage small squares. Players ringed arrow. Hatching is allowed because it carries meaning. Orange rings mark
the current selection.

## 7. Accessibility baseline

Text contrast at least 4.5:1 on ground and surface (text3 on raised needs a check). Every icon-only button has an
aria-label. Focus shows a 2 px light outline. Touch and click targets 30 px. Meters use role="meter" with a value text.
Arrow-key paging does not fire inside inputs.

## 8. Decisions (Douwe, 2026-11-28)

1. Dark theme only. No light theme.
2. The Electron app uses real Ant Design components (React + Vite, `web/`, built into `public/app/`). The mock-up's antd
   theme tokens carry over directly (`web/src/theme.js`). The existing map stays as the Map tab until its own mock-up is
   approved.
3. Orange only for attention and the open page in a side menu, never button fills. Teal for selection elsewhere and for
   running (2026-12-22). Primary buttons follow mock-up D v22: `#f5f5f5` fill
   with `#1d1d1d` text.
4. No separate problem types for storage or area. Types stay Power, Trains, Supply.
5. The top bar is a set of favourites, configurable by the user. It pins dashboard figures only (not single items or
   areas) and is edited on the bar itself, as in mock-up v23.
6. Resolved problems come back as a new problem if the rule fires again.
7. Full screen width, no maximum. Comparable sections sit side by side from 1600 px in a resizable Splitter.
8. In-app feedback is an Ant message (max 3 stacked), in Ant Design's dark showcase shape (`#1f1f1f` surface,
   square corners; `theme.js` `components.Message`) that comes in with a quiet 160 ms fade and a 4 px drop (`styles.css`
   `sc-msg-in`, off under reduced motion), with icon colours from the app palette (orange warning, red
   error, grey info and success); alerts while the window is not focused are an Ant notification.
9. The Map background is drawn from our own game data (grid, terrain tint, resource nodes), in a colour and a dark
   version with a toggle. It gets its own mock-up first.

## 8b. Still open

- Top bar favourites: how many fit before it wraps? Default set: Power, Machines, Items short, Trains, Storage full.
  Copy the exact edit interaction from mock-up v23 into section 5.

## 9. Gaps in direction D

- Only the dashboard and map are drawn. Work, Trains, Power, Storage, Multiplayer and Server pages are placeholders.
- No mobile or phone layout. The phone view is an approved feature.
- No form for the control actions (FRM token) and no confirm pattern for risky actions.
- Chart pattern: drafted for the History page (section 5); not yet reviewed against mock-up D.
- No alert history pattern (the Notification and message rules above cover live feedback only).
- No keyboard map of shortcuts, no focus order spec.- Copy rules (tone, number and unit formats, naming) are only
  implied. Proposed: sentence case, "No power" not "Unpowered", units after the number with a space.
- Second-monitor layout: built as the Dashboard's Simple mode (section 4).

## 10. Next steps

1. Douwe reviews this draft and answers the open points.
2. Rewrite `DESIGN.md` (tokens and named rules) and `CLAUDE.md` design line to match.
3. Move component and layout detail into `.impeccable/design-full.md`.
4. Fill the gaps in order: Work page, Trains and Power pages, charts, phone view.
