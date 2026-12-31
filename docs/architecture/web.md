# Web app, map and websites

Detail for agents, moved from CLAUDE.md. Update it with the code.

- Rebuild page (`#/rebuild?show=<area id>`, from the area card on the Map, host only): `web/src/rebuild.js` (pure, `test/rebuild.test.js`) makes an area's lines from `live.factories` (per building and recipe, rates back to 100%), balances them, and lays floors out automatically; `rebuild3d.jsx` (three.js) draws the stacked floors with the same buildings as the 3D Map (`map/models.js`: your own game models, else drawn shapes; `classNamed` finds a model by building name, `planTurn` faces its output), `rebuildview.jsx` the top and as-built views in SVG and the isometric one without WebGL. Plans per world in `sc-rebuild`. `GET /api/recipes` (game docs) feeds Add line. No planner or solver: the counts are the user's. Export is in the `rebuild.json` shape of `src/model.js`.
- Predicted speed layer (the simulator on the Map): `src/flowview.js` (pure) `flowView(objects, book)` turns the prediction
  into what the map draws: machines, belts with their line in metres (`linePath` in `src/save.js`), and `causes` with their
  sentence and the machines each one slows. `src/flowrun.js` `FlowRunner` runs it in a worker (`src/flowworker.js`, about 7 s
  for 500 machines), only when `GET /api/flow` is asked, one save at a time, and keeps the answer until a newer save; never
  run it on the companion's own thread or on a timer. On the share port's deny list. `--demo`: `src/demoflow.js`, made-up
  lines over the fixtures solved by the real simulator. Web: `web/src/map/flowcore.js` (pure: `prepFlow` joins it to the live
  machines by id, `causeGroups`, the way from a machine to its cause), `flowdraw.js` (canvas), `flow.jsx` (`useFlow`, switch,
  key, Causes tab, card parts). `flow` in `sc-map-layers`, off by default; `MapCanvas` takes `flow` and `flowWay`, skips the
  live machine and belt marks while it is on and writes `data-flow` (`off`, `on`, `way`) on its wrapper for the browser tests.
- 3D Map view (`web/src/map/View3D.jsx`, `models.js`, `buildings3d.js`, `docs/3d-view.md`): the 2D/3D switch in the Map toolbar; machines and belts at real heights from `/api/flow` (`cls`, `z`, `yaw`); local game models from `/assets/models/` (never committed or shipped), hand-built shapes as fallback. `src/gamemodels.js` extracts them on the user's PC with the bundled exe (`npm run extractor:build` into `build/extractor`, `extraResources`), only while the game is closed, again after a game or Satiscope update; stopped after 20 minutes.
- Resource node images: `scripts/fetch-map.js` also downloads the game's item images from the wiki into `assets/res/`
  (`public/assets/`, or `%APPDATA%/Satiscope/assets/res` through the installer); `web/src/map/nodeicons.js`
  loads them, and the canvas and key fall back to coloured discs without them.
- Detail by zoom: `web/src/map/zoom.js` (pure, `test/zoom.test.js`) turns the model and scale into a plan (`planOf`:
  band overview / area / detail, hidden ids, counted badges grouped on a world-fixed grid that changes only at
  power-of-two zoom steps, area icons and loose marks nudged apart (`placeClear`) so dense clusters never overlap, problem marks). `MapCanvas.jsx` draws it (problem marks last; `planFor` returns
  null without a `detail` prop, so mini maps are unchanged) and writes `data-band/icons/badges/marks` on its wrapper
  for the browser tests. Area icons: `map/areaicons.js` (draw, defaults) and `map/areaicon.jsx` (editor, hooks), saved
  per world in `sc-area-icons-<world>` by position; thresholds and problem types in `sc-map-detail` (Settings > Map).
- Collectibles (`map/collect.jsx`): FRM `getPowerSlug`, `getArtifacts` (Mercer Sphere, Somersloop) and `getDropPod` are
  static endpoints; `geometry.js` `collectKind` sorts them by Name/ClassName (`BP_Crystal_C`/`_mk2`/`_mk3`, `BP_WAT1_C`
  Somersloop, `BP_WAT2_C` Mercer Sphere) into `/api/static` `collectibles` (pods keep `opened`, `looted`, `need`,
  `powerMw`). Whether FRM drops picked-up slugs and artifacts from its lists is unverified (docs say nothing); pods are
  flagged. Layer `collect` (off by default), filter `collect` in `sc-map-filters` (kinds hidden, `pods: open|all`),
  search group "Nearest …" from the online player, card with Next nearest (a trail of visited ids since the last
  search). None from a save. Images: the wiki's slug/sphere/sloop PNGs in `assets/res/` via `map:fetch`, loaded by
  `nodeicons.js`.
- Network colours (`map/netcore.js` pure logic, `map/networks.jsx` UI): clicking a power line, belt, pipe, rail or
  hypertube shows a Network block (name, any colour except reserved orange and red (`isReservedNetColor`/`safeNetColor`) from an Ant ColorPicker with five preset swatches, Through machines,
  Colour this network). Lines are joined by their end points (power lines the newest save lists carry `n` (real wiring:
  shared connectors, one building's connectors, switch sides apart) and `s` (ends on a switch) from `loadWireNets` in
  `src/save.js`, applied by `server.js` `#annotateWires` (save reread at most every 2 min, line ids match FRM's) and
  joined by `n`, with the two sides of a switch joined only by its Through toggle; lines without `n` (built since the
  last autosave) fall back to the distance rule until a save lists them; FRM has no wire data. Power Tower Platform
  wires end up to 28 m above the tower, so ends directly above a tower join it (`TOWER_R`/`TOWER_H`); union-find over a
  grid; `JOIN` metres per layer, `THROUGH` for machines; power lines carry end heights `z` from FRM `location0/1` or the
  save and join only within `JOIN_3D` 0.8 m in 3D, since stacked outlets of different circuits are within 3 m on the
  map; lines without `z` keep the 2D rule); saved per world in `sc-nets-<world>` as
  `{ id, name, color, layer, seeds, through }` and resolved by position on every static load, so new pieces take the
  colour. The Layers panel lists them (tick, All/None, Manage) and the canvas redraws them thicker with the name once.
- Network editing (a7): a network can be edited by hand (`custom: true`, `lines: [ids]`): the Edit lines by hand button,
  or New in the Layers Networks group, puts the map in editing mode (click a line, drag a box to add, Shift-drag to
  remove, Alt-drag pans; `edit` prop of `MapCanvas`, `linesInBox` in `netcore.js`); Done saves it, Back to automatic
  restores the seeds. Power networks keep the two sides of a Power Switch (and a Priority Power Switch) apart unless
  Through power switches / Through priority power switches is on: the line ends around a switch (`live.switches` from
  `getSwitches`: Primary and Secondary circuit, Priority >= 0) are split into two groups by position. Switches draw with
  the poles layer. Drawings have resize handles when selected (`handlesOf`/`resizedBox` in `draw.jsx`).
- Area categories (`map/cats.jsx`): names you create to sort areas, per world in `sc-cats-<world>`
  (`{ cats, of: { areaKey: catId } }`; key `a:<area id>` for factory areas, the pin id for areas you drew) and the
  hidden ones in `sc-cats-hidden-<world>`. The Layers panel has an Area categories group (tick, All/None, Manage), an
  area's card has a Category select with New category, the map labels carry the category name, and Work gets By category
  once a category exists.
- Map drawings (`map/draw.jsx`): rectangles, ellipses, lines, arrows and text boxes are pins with a `shape` (+ `box`,
  `color` from five muted colours, `dash`, `fill`, `size`), on their own Drawings layer; the Pin menu starts them (two
  clicks, one for a text box) and `DrawForm` edits them. They export, import and take tasks like pins.
- Map user areas are pins with a `box` (kind Area, drawn by two clicks from the Pin menu). The Area boxes layer outlines
  the factory areas; their names on the map are clickable.
- Multiplayer page (`#/mp`, host only): `pages/Multiplayer.jsx` lays out three cards, beside each other from 1100 px (`.mpgrid` in `pages.css`). `pages/SharingCard.jsx` has `useSharing` (one poll of `/api/share` for all cards), `ShareCard` (the switch starts sharing and the tunnel together; the drawing shows where the way to friends breaks; Discord and the tunnel open in a window) and `FriendsCard`. `pages/PlayersCard.jsx` is the table of players; the last seen and all time columns show from 1500 px. The strip of `sharebanner.jsx` stays away here. Every card is about the world picked in the menu: the page is remounted per world and every share request names it (`src/sharehub.js`).
- Flow page (`#/flow?show=item:<name>`, from Overview; friends see it too): `resourcesOf` also gives `lines` for the world and each area (`linesOf`: per recipe what goes in and out now, stopped recipes left out, generators as one `sink` line) and `fullLines` (the same with every machine and generator at full speed, for the page's Now / Full speed switch, `sc-flow-full`; items then use `makeMax`/`useMax`, and Doctor text is hidden). `src/fuel.js` `burnOf` works out what a generator burns from its FuelInventory (FRM's `FuelResource` is only the form) and the game's rates; `live.generators[].burn/waste`; a save brings its own through `Burned`. Web: `web/src/flowlayout.js` (pure: `graphOf`, `layoutFlow`, `traceOf`), `flowchart.jsx` (SVG, hover), `pages/Flow.jsx`. The order of a column is searched once per scope and then kept (`order`), so polls never move an item; loops (`loop: true`) run back under the columns, and a mined item always stays on the left. World ribbons come from the machines and the amounts from the game's item table, so differences under 2% are ignored. `--demo`: `src/demolines.js` (`live.lines`), since the 40 recorded machines do not cover the recorded item table. Stores `sc-flow-area` (per world), `sc-flow-water`. Tests: `test/flowlayout.test.js` with a made-up late-game factory (`test/helpers/lategame.js`).
- Problem lists (Dashboard and Doctor): severity is order and grouping, not colour (one orange stays). `web/src/problemfold.js` (pure, `test/problemfold.test.js`) ranks (`rankProblems`: no power and derailed, stopped, then by loss `size`, set in `model.jsx`) and folds repeats (`foldRows`: each family from `famOfIssue`/`famOfDiagnosis` — belt limits, pipe limits, items not arriving, starved lines, items short — keeps its biggest `FOLD_SHOW` rows; the rest become one "N more …" row that opens in place, and the picked row's family is always open). Names wrap to two lines (`.clamp2`) instead of being cut. `buildModel` sets `stale`/`lastTime` while the game is off and a last known state is shown: `Banner` (App.jsx) dates it, the Dashboard pager says "as of", and `useForecast` returns nothing (no forecast wording about a dead game). Overview cells of a factory with a problem are 14 px and its header counts "n need attention". Map problem names try four spots and no power / derailed names win.
- Web build: every page except the Dashboard (and Simple mode) is a `React.lazy` chunk (`App.jsx`, Suspense fallback `.pageload`); antd and react are their own chunks (`manualChunks` in `web/vite.config.js`). Constants that Simple mode and `workdata.js` share with Map and Work (`LAYERS0`, `PHASE_LABEL`, `PHASE_ORDER`, `headOf`) live in `web/src/shared.js`, so those pages stay out of the main chunk; import them from there, not from the page files. Tests that open a page by hash should wait for its heading before clicking (e2e `Settings changes what the map marks`).
- A factory a friend shares with you is a world named `shared:<id>`: the same switcher, rail and pages, no page of theirs
  is loaded. `useCompanion()` gives `guest` (this page is a friend's link to someone else's Satiscope), `friend`
  (`{id, scope, state}`: your own app shows a friend's factory) and `limited` (either one). Use `limited` for what needs
  the PC the world is played on (Timeline, Recap, Rebuild, Improvements, Transport analytics, 3D, Predicted speed, floor
  names, area edits), `guest` only for what the share port refuses (Settings, icons, Plans). `worldKey(status)` in
  `worldscope.js` names the per-world stores and the board, so a friend's factory never uses your own.
  `friendfactories.jsx` lists, re-checks and removes them, `sharedview.jsx` holds the desktop app's question before one is
  added. Names and labels are a stranger's words: React text only, never in `href`, `src` or HTML.
- The Work board of a friend's factory is theirs (`boardstore.js`): `configureBoard({friend})` runs with every status, before
  that board loads. This browser's own Work data never moves there, an answer for the wrong kind of world is dropped, and
  an edit still waiting for your own board is sent to it after the switch, also when the friend's is view only.
- `ErrorBoundary.jsx`: when the whole app crashes with a friend's factory on screen it offers Back to your own world.
- `site/` + `scripts/build-website.js` (`npm run website`): the public website (satiscope.app), a static home page, the Releases page (`releases.js` runs in the build and in the browser) and `join/`, with self-hosted fonts, published to GitHub Pages by
  `.github/workflows/site.yml`, run by hand only, with Douwe's OK. The design is the "Keep track of your factory" artifact
  (`claude.ai/artifact/Vh2u1nRxoJZHEYw1AaVuDz`): take its current version as the source. No version number on the page: the Download buttons open `releases/latest/download/Satiscope-Setup.exe`, a fixed-name copy that `release.yml` adds.
- `docs-site/` + `scripts/build-docs-site.js` (`npm run docs:site`): docs.satiscope.app, built from the files in `GROUPS` in that script, so those are public pages: keep them for players. `search.js` is the search (own code, no library, also used by the tests), `docs.js` its dialog, `skyline.js` the factory behind each title. The build writes the index to `search.json`, one entry per heading. Hosting and the comments that steer it: `docs/website.md`.
- `web/`: the new app, React 19 + Ant Design 6 + Vite (`web/vite.config.js`, output `public/app/`, served at `/` and
  `/app`). Hash routing (`#/dashboard`,
  `#/map?show=<alert>`). `companion.jsx` is the data provider (`/api/live`, `/api/alerts`, SSE `/api/events`, lazy
  `/api/static`); `model.jsx` turns live data into the problem list and the detail selections (metres, y down), holds
  every "What to do" sentence (`RULES`) and the shared definitions every page uses (`needsAttn` for short items,
  `storage[].full` from `health.storageFullIds`); fuse and battery problems come from `health.power.circuits`
  (`src/analysis.js` `healthOf`); `common.jsx` `DetailLead` is the one detail lead (place, What to do, facts) for
  Dashboard, Trains and Map, `Mark` the state icons (each state its own shape: derailed ✕, docked square, unchanged
  clock); `pages/` holds Doctor (`pages/Doctor.jsx` + `doctor.jsx`: Problems list with type filter and a Show menu (Root
  causes only, Backed up, Filling up, Hidden), By factory in the same split, fixes as a table with Now and Target (`fixes[2..3]`); detail with What to do, needed vs arrives meter, fixes with Add to Work (own task in phase
  Fix, `sc-work-user`), chain as a Timeline, machines; a map preview with the diagnosis' belts and pipes highlighted
  (`DiagMap`); Resolve/Snooze/Dismiss and the fix ticks live in `doctorstate.jsx` (shared `sc-hidden` as the
  Dashboard's, `sc-work-done` for fixes as `fix:<diagnosis>:<n>`, `sc-doc-snooze` set on Settings; `useDoctorLifecycle`
  in the shell resolves a diagnosis when all its fixes are ticked, and forgets ticks from before it came back (`doctorseen.js`, `sc-doc-seen`); Add to Work tasks carry `doctor` and show a Doctor
  tag on Work); `doctorKeyFor` gives Dashboard problems their Open in Doctor button; `#/doctor?show=<key>`; remembered
  `sc-doc-view/type/roots/filling`), Dashboard (with Simple mode: `pages/Simple.jsx`, toggled in the page head and
  remembered as `sc-simple`; App.jsx then drops the rail; the page is one window high with no scroll: the map
  (`MapCanvas`, user's layers and background, fitted to the factory, the top problem ringed) fills the free space and a
  strip under it holds the top problem, the Next rows that fit and the figures; a Work column beside it
  (`pages/SimpleWork.jsx`, data from `workdata.js`, which repeats the Work page's project/phase rules read-only; choices
  in `sc-simple-work`, done and suggested shared with Work) lists open tasks; any click leaves it and opens
  `#/dashboard?show=<key>`, which the Dashboard reads as its first selection), Overview (six cards in `pages/OverviewCards.jsx`: Factories with one tile per machine,
  Problems, Power, Transport, Resources, Work, each opening its page; All n opens the factory list: one row per factory
  (`rowsOf`; areas with machines, extractors or generators, plus your own groups in
  `sc-factories`), sorted by state, with what it makes, its What to do sentence (`RULES`), a box per machine type with
  counts (problem types first) and Open details, and a Problems only switch (`sc-ov-problems`); generators take the smallest area box that holds
  them. A card tile, a row or the right-click menu opens the centred factory window, which lists its doctor
  diagnoses and opens from `#/overview?show=area:<id>`. Power switches are a table on Power), Transport, Power, Work, Resources (Items, and Containers at `#/storage`, `pages/Containers.jsx`: one tile per container with
  full/stale/empty from `StorageWatch`; Show on map sends `store:<id>`), Settings (`pages/Settings.jsx`:
  alerts, history retention and backups among its sections) and the Map tab. The rail order is Dashboard,
  Overview, Doctor, Map, Work, Power, Transport (the `trains` route), Resources, AWESOME Sink. `parts.jsx` holds the figure strip (`Figs`), the tiles (`Tiles`, `TileKey`) and the Dashboard's `StatusBand`; page layouts are in `pages.css` (one window high from 1100 px, `.pgfill`, `.pgsplit` with `Split cls="pgtwo"`). Power uses the game's words (Consumption, Max consumption, Capacity, Production), not
  Used/Peak/Headroom. Its Networks table (`networksOf` in `Power.jsx`, one per circuit with machine, generator and MW counts) is a multi-select that narrows Generators and Consumption by area; the grid figures and chart stay world-wide. On a save (game closed, or another world) the chart and forecast are hidden and a banner says the figures are from the save. There is no History page: the saved-history charts live on Power (`Figs`, `ForecastCard` only when it warns, then "Power over
  time" in the in-game power graph look: `PowerGraph`, plain game-coloured lines, live-value legend, battery gauge) . Data comes from `/api/history` (5 / 10 / 30 min, or Custom: a from-to RangePicker with Last 1 h / 24 h / 7 d kept in `sc-history-custom`,
  polled every 30 s); charts are `chart.jsx` `TimeChart` (hand-drawn SVG, shared crosshair, lines broken at nulls and
  time gaps); `forecast.jsx` `ForecastCard` reads `/api/forecast` and hides on 404/503, `ForecastFigure` is the
  Dashboard favourite `forecast`. `history.jsx` holds `useHistory`, the shared range (`sc-history-range`, `RangePick`)
  and `HistoryGate` (loading, off, none, empty and few-samples states); `#/history` opens Power; the Dashboard forecast
  favourite opens Power. The Map tab (`pages/MapPage.jsx` + `map/`; Key and Layers in a panel docked beside the map,
  `sc-map-panel`, `sc-map-tab`; below the detail band only areas of `LARGE_AREA` machines or power plants are named) is drawn by `MapCanvas.jsx`, which
  draws the world image, grid, belts, rails, power lines, resource nodes (from `/api/static` `resourceNodes`) and
  markers on one canvas in metres (`WORLD` bounds, an 8 x 8 grid A to H by 1 to 8), skips line
  points under 0.7 px apart, and hit-tests clicks by hand; `worldbg.js` loads `/assets/world-map.jpg` (never committed;
  `npm run map:fetch` or the installer) and, for the dark map, re-inks it in the `public/ink.js` worker. Layers are
  saved as `sc-map-layers`, the colour/dark choice as `sc-map-bg`. Show on map arrives as `#/map?show=<target>` (an
  issue key such as `np-A9`, `train-<id>`, `area:<id>`, `trains`, or an alert JSON) and rings the target. Layers include
  pipes and hypertubes (with entrances; power poles are small squares from `POLE_MIN_SCALE` zoom, off by default,
  clickable; `prepStatic` keeps id, name and length of every line so a click finds the nearest line within 6 px) and the
  Layers panel's Filters (`FILTERS0`/`mergeFilters` in `MapCanvas.jsx`, saved as `sc-map-filters` as hidden lists; nodes
  by resource, purity and miner, machines and generators by state and type; hydro sites hidden by default; the key lists mod nodes only in a world that has them, `web/src/modnodes.js`). Resource
  nodes: colour per resource, shape per form, size per purity; FRM's `Name` is the resource (`NodeType` is only Node,
  Fracking Satellite, Geyser). Every marker, node, line and player opens a small card floating top left over the map
  (`MapInfo`, `.mapfloat`). Remembered: `sc-page` (last page), `sc-map-view`, `sc-map-only-problems`, `sc-map-filters`,
  `sc-work-scope/group/show-done`, `sc-st-area`. Map pins are light, large heads with a Tabler glyph per kind
  (`map/pins.jsx`, glyph paths from `tabler.jsx`, which reads `@tabler/icons` svg files as raw text; a number badge
  shows open linked tasks). The Layers panel groups and every filter list have All / None. Tasks link to pins and areas:
  a Work task (`sc-work-user`) carries `pin` or `area`; `map/tasks.jsx` `TaskBlock` under a pin's or area's card lists
  them, creates one in place and opens it in Work with `#/work?show=task:<key>&from=<map target>` (Back returns to
  `from`); Work's task window has View on map and Add pin on map (`#/map?show=newpin:<task key>` places the next pin and
  links it). Map pins (`map/pins.jsx`: store, glyphs, form, detail card, export/import) are per world in
  `sc-pins-<world>` (world name from `/api/status` health, else `default`; id, x, y in metres, title, note, kind,
  created), drawn on top by `drawPins` and hit-tested first; no server write. Tokens in `theme.js` follow `docs/design-language.md`. The logo (`Logo` in `App.jsx`, favicon
  `web/logo.svg`) is the app icon from `scripts/app-icon.js`, which writes the svg: change it there and run `npm run app:icon`. Show it at 16, 32 or 48 px, or at 24 px (sidebar) with its own drawing `web/logo-24.svg`. react, antd, icons and the
  font are devDependencies because the bundle contains them. Alerts while the window is not focused are Ant
  notifications (`App.jsx`); in-app feedback is an Ant message, max 3. On All tasks the rule-based suggestions show
  until "Show suggested" is switched off (`sc-work-show-suggested`, on by default; the Suggested and project views
  always show them). `contextmenu.jsx` is the app-wide right-click menu (Ant Dropdown at the pointer; Refresh data, Copy
  link, Go to, only on plain background; elements add groups, which replace them, with `withContext(items, onSelect)`,
  used by Work tasks, phases and projects (details of a task, phase or project are centred Modals, not drawers; only
  your own tasks and projects can be renamed or deleted); the browser menu stays on inputs, selections, the map canvas
  and Shift+right-click). Work page tasks are added per phase (`PhaseAdd`) and moved by drag and drop onto a phase or a
  project, or the row's "…" menu (`setPhase`, `setProject`, each with Undo); `phaseOf` decides where a task shows (own
  phases are per project, rule tasks keep their rule phase otherwise, `own` = No phase). Dashboard hidden and snoozed
  problems and the Work page (projects, own tasks, phases, check-offs) live in localStorage (`sc-hidden`, `sc-work-*`,
  `sc-favs`, `sc-factories`, `sc-simple`). `e2e/app.spec.js` tests it on `--demo`.
- `public/`: `ink.js` (worker: decodes and re-inks the world map off the main thread) and the plugin SDK
  (`plugin-sdk.js`, `plugin-sdk.css`).
Map performance: line layers skip points under 0.7 px apart on screen (`MIN_STEP`), so a zoomed-out redraw
costs ~7 ms instead of ~100 ms; clicks test a line's box before its segments. Keep new per-frame work in `draw()` cheap.
The new app's `web/src/map/MapCanvas.jsx` keeps two pictures 40% larger than the window (`MARGIN`): the ground (world image)
and the scene (ground plus everything on it). A drag only shifts the scene; new data, layers or a selection redraw the
scene on the ground as it is. While the wheel turns, the ground is scaled and the overlay is drawn live, only on frames
where the view changed, and nothing is rebuilt until the wheel rests (`ZOOM_IDLE`); then ground and scene follow in two
frames. The zoom plan (`planOf`) runs on every zoom step, so `placeClear` looks obstacles up on a grid (`Obstacles`) and
`BoxGrid` does the same for names; checking every pair there froze big saves for seconds. The world image is used at its
own size, or at a half or quarter (`smaller`, made in `public/ink.js`) when zoomed out; only its visible part is copied. Keep
React state out of pointer moves and zoom steps (the cursor readout writes the DOM directly, `ScaleBar` renders alone).
`/api/static` answers that did not change keep the same objects (`companion.jsx`), so nothing is redrawn for them.
Trains, vehicles and players are not part of the scene: `drawMovers` draws them on every frame, on top of the kept
picture, with positions from `moves.js` (the `move` event, kept outside React state). So something moving redraws one
frame and renders nothing. Area icons, badges and problem marks still win over what passes under them, and names keep
clear of a train or vehicle that stands still. A new snapshot that arrives during a drag is drawn when the button comes
up. Pages with their own figures reload on `changed` (`useOnChange`) or on a new snapshot (`updatedAt`).
`npm run map:bench` measures all this on a made-up factory of 4,000 machines (`test/helpers/bigfactory.js`; run it before and
after a change to the drawing, on the same machine). The Map page's detail card and pin form float over the map, so the canvas never changes size.

`web/src/itemmodal.jsx` is the item window (made, used, in containers, history, where it is) that Progression, Fluids and
Inventory open; `itemMenu` and `itemRow` give anything that stands for an item its right-click menu and click. The "Where
it is" table is in `web/src/whereblock.jsx`, shared with Resources. `#/map?show=collect:<kind|all>` shows collectibles.
