# CLAUDE.md

Agent context for Satiscope, a Satisfactory companion. Read this first; the files it points to hold the detail.

## What this is

A local Node.js companion for Satisfactory, for any player's world and mod list (public repo
douwekoot/Satiscope, MIT). It polls the Ficsit Remote Monitoring (FRM) mod at `http://127.0.0.1:8080`, prints a compact
summary with short tips and serves a canvas map at `http://127.0.0.1:8091/`. When the game isn't
running, the map falls back to the newest `.sav` file. Windows only (Startup folder, save path, Electron app).

## Docs map

| File                                               | What it holds                                                                                                                                                                                      |
|----------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `README.md`                                        | User-facing: run flags, autostart, map usage, tips. Keep it in sync with behaviour.                                                                                                                |
| `docs/agent-context.md`                            | **Read first.** Project rules for every agent: roadmap order, working rules, game safety, copy rule, design summary, parked items.                                                                  |
| `docs/roadmap.md`, `docs/decisions.md`             | Source of truth for done/open/next work and for settled decisions. Update in the same change that finishes or settles something.                                                                   |
| `docs/bugs.md`, `docs/test-slot.md`                | One bug list (date, area, what, status) and the weekly untested-features routine.                                                                                                                  |
| `docs/sharing.md`                                  | Sharing with friends: tunnels, invites, what friends can see and do. Update with `src/share.js` and `src/tunnel.js`. The bare address is public: guests read, and write the board only while the host picked Editor.                                                                                |
| `docs/design-system.md`                            | **Read before any UI work in `web/`.** The design system rulebook: tokens, component rules, patterns, writing rules, do and don't, checklist. Also available as the `satiscope-design` skill.      |
| `PRODUCT.md`                                       | Users, purpose, constraints and product principles (Impeccable product context).                                                                                                                   |
| `docs/website.md` | The public website (`site/`, satiscope.app): what is done and the launch steps. |
| `docs/installer.md` | The Windows installer: our own screens on Inno Setup, the game setup steps, how it is tested. Update with `build/installer/` and `scripts/setup.js`. |
| `docs/video.md` | The launch video: how to film it again, add a scene, put it in the README. |
| `docs/versioning.md`                               | Version numbers: SemVer stored form and short display form (`0.1-a2`, `0.1-b1`, `0.1`), when they go up, release tags, dev build tags, the demo fake update.                                       |
| `docs/work-list-format.md`                         | The `.stsc` work list file format (export/import of the Work page, `web/src/workfile.js`). Update with it.                                                                                         |
| `docs/plugins.md` | The plugin system: manifest, permissions, safety, API, pages, curated list. Update with `src/plugins/`. |
| `docs/client-api.md`                               | The client API: every `/api/*` endpoint, SSE events, settings, history. Update with `src/server.js`.                                                                                               |
| `docs/licences.md`                                 | Licences of everything that ships, game art position. Run `node scripts/third-party-notices.js` after a library change.                                                                            |
| `docs/user-guide.md`                               | Short guide for players. Keep it in step with the README.                                                                                                                                         |
| `docs/design-language.md`                          | The redesign direction (mock-up D): tokens, layout, components, notification and Work rules. The new app in `web/` follows it.                                                                     |
| `DESIGN.md`                                        | Design system map: tokens, named rules, do's and don'ts (compact; read first). Dark, Ant Design, Roboto with Roboto Flex titles, orange for attention, teal for selection.                                               |
| `docs/design-language.md`                          | Full design language: tokens, status icons, layout, component patterns, open points.                                                                                                               |
| `.impeccable/design-full.md`                       | Old (amber, Archivo) design detail, stale until regenerated. Full design system: every section and component in detail (section view, work areas, 3D page). Edit component and layout detail here. |
| `.impeccable/design.json`, `.impeccable/surfaces/` | Machine-readable design tokens and the map surface's direction contract.                                                                                                                           |
| `docs/design-references.md`                        | Redesign references: Ant Design components and its agent tools (MCP server in `.mcp.json`, CLI, llms.txt), ficsit.app colours and the antd theme, Impeccable for audits, banned clichés.           |

## Commands

```sh
npm start                  # builds the new app, then poll + summary + tips, server on 127.0.0.1:8091 (app at /, old map at /map)
npm start -- --once        # one cycle, no server (quick live check)
npm test                   # node --test, uses fixtures in test/fixtures (no game needed)
                           # CI: .github/workflows/test.yml runs it and test:e2e on PRs into dev (Linux, Node 24)
npm run demo               # companion on the recorded fixtures (--demo): map, tips, Work layer, any OS, no game
                           # add -- --demo-alerts for a looping script of problems that raises every alert
npm run test:e2e           # Playwright map tests in e2e/ against --demo on port 8191 (npx playwright install chromium once)
npm run web:build          # new app (web/, React + Ant Design + Vite) into public/app/ (gitignored); start, demo, app, the packaged builds and test:e2e run it first
npm run web:watch          # rebuild public/app on every change while working on web/
npm run dev                # web:watch plus the companion (scripts/dev.js): edit, press F5, no restart; dev:demo uses the recorded data; flags pass through
npm run testing            # dev:demo plus --demo-update (a made-up newer release shows the rail update button); for the testing branch
npm run map:bench          # times dragging, zooming and polls of the Map page on a made-up big factory (--machines, --zoom, --profile, --shots; build first)
npm run demo:site          # public demo as static files in dist/demo-site (app + web/demo/shim.js: replays a recorded round of --demo-alerts and answers the buttons in the browser); not published anywhere. Fetches the game art into the built site only. A new app /api call or game image path needs a look there
npm run video              # films the launch video from dist/demo-site into dist/video (docs/video.md); scenes in scripts/video/scenes.js, the music (a CC0 track) and computed sound effects in sound.js; run demo:site first; -- --sound redoes only the sound
npm run docs:site          # docs.satiscope.app as static files in dist/docs-site, from docs/user-guide.md and docs/sharing.md
npm run map:fetch          # download world map image to public/assets/ (gitignored)
npm run map:extract        # HD world map (8192 px) from the installed game's own files into %APPDATA%/Satiscope/assets/world-map-hd.jpg (needs .NET 10 SDK; tools/map-extract; the map prefers it over world-map.jpg)
npm run buildings:extract  # real building models from the installed game's Paks into %APPDATA%/Satiscope/assets/models (.NET 10 SDK; docs/3d-view.md)
npm run extractor:build    # publish tools/building-export as a self-contained exe into build/extractor (.NET 10 SDK); app:installer runs it
npm run model:extract -- <slug>  # as-built 3D model from the newest save + running companion; --save, --live-file
npm run flow:check         # factory simulator against the newest save: predicted machine speeds next to the ones the save measured (reads files only; --save, --state, --docs, --why <id>, --json)
npm run flow:suggest       # rebuild suggestions for the newest save, ranked by predicted gain (reads files only; --save, --state, --docs, --top, --seconds, --json)
npm run watch              # autostart watcher (src/autostart.js)
npm run app                # desktop app: Electron window on the map, starts or reuses the companion; from source it
                           # rebuilds web/ on change (scripts/dev-app.js), reloads the window and restarts its own companion on src/ changes
npm run app:once           # the same window without watching
npm run app:icon           # redraw electron/icon.png + icon.ico
npm run app:build          # portable exe in dist/ (electron-builder, config in package.json "build", asar off)
npm run app:installer      # release installer dist/Satiscope-Setup-<version>.exe (Inno Setup 6.7+, build/satiscope.iss)
npm run app:installer-art  # redraw the installer's pictures (build/installer/img) with Playwright's Chromium
npm run app:shortcuts      # Desktop + Start menu .lnk to dist/win-unpacked/Satiscope.exe (-- remove)
npm run autostart:install  # / autostart:uninstall, Startup-folder launcher
```

## Architecture

- `src/frm.js`: read-only FRM client. Never reads, logs or sends the FRM auth token.
- `src/source.js`: `FrmSource`, the one path to FRM (poller and server take `source.fetch` as their `fetchFn`; the demo
  fetch is wrapped too). Shape check per endpoint (a list of objects, `getSessionInfo` may be one object), health per
  endpoint (`status.sources`), quarantine. Every HTTP request runs one at a time (a queue in `fetch`, with or without
  push); a request is never cancelled while it waits. `src/blame.js` `blameEndpoint`: when a poll's data makes processing throw
  (the poller emits `process-error` instead of dying), core.js reruns the pure steps without each endpoint, quarantines
  the culprit for 10 min (or until FRM comes back) and processes the poll without it.
- `src/poller.js`: polls endpoints, non-overlapping cycles, exponential backoff when offline, short history.
  Live (off by default since the 2026-12-22 FRM crash, issue 337: `push: true` in the config or `--push` turns it on, `--no-push` forces it off; polling stays at `interval`, 10 s, with no faster catch-up): `src/frmsocket.js` `FrmSocket` subscribes on `ws://<FRM host>/` (array form only;
  FRM's single-string unsubscribe indexes its map unchecked) and turns each burst of pushed endpoints into a snapshot
  (`via: 'push'`, data through `FrmSource.accept`, same shape check and quarantine). FRM pushes on a timer, not on
  change: `uWS.PushCycle` in GameUserSettings.ini (default 5 s, read each cycle; setup `--frm-push` is now a no-op and the installer task `frmpush` is gone,
  `withFrmPushCycle` in deps.js stays unused until a fixed FRM is released). HTTP polling runs only while pushes
  stop for `staleMs` (15 s). Endpoints FRM does not push (measured: `getSessionInfo`) are fetched at `interval` and
  merged (`#topUp`, logged once). Older snapshots keep only what `analyze` reads (`compactSnapshot` in analysis.js: add a field there when analysis starts reading it). History keeps about `interval` between pushed snapshots (the newest replaces the
  last) so analysis streaks and tip poll thresholds keep their meaning; pages get every push. Status `feed`.
  `src/frmgate.js` `FrmGate` (set as `source.gate` by core.js whenever the socket exists): FRM crashed in uWS
  `AsyncSocket::cork()` answering an HTTP request while its push loop ran (game log 2026-12-07; an earlier crash was in
  `PushUpdatedData`). While the socket is live every FRM HTTP request (poller top-up, `/api/static` layers) runs one at
  a time and only in the gap right after a push burst (`windowMs` 250); with no live socket nothing waits. Never add an
  FRM request that bypasses `source.fetch`, and never query FRM beside the companion while the game runs (its crashes
  take the game down). `--no-push` avoids the push side entirely.
- `src/analysis.js`: history to `Summary` (power, items, machines, storage, trains); `formatSummary`
  for the terminal; `healthOf` for the map's timetable sheet.
- `src/tips.js`: deterministic rule engine with dedupe and grouping. It is the only source of tips.
- `src/alerts.js`: Windows-notification alerts (fuse, batteries low/empty, derailed, storage full), rule-based from
  the same Summary. `AlertEngine` fires once per problem, reminds every `remindMin`, counts a problem fixed after
  `clearMin`, holds during quiet hours and pauses. Options: config key `alerts` (`ALERT_DEFAULTS`), changed live by
  the map's Settings sheet through `POST /api/settings` (a write endpoint, like `POST /api/backups/now`: same-Origin
  JSON only, saved to
  the settings file in use, in memory only under `--demo`). `electron/notify.cjs` turns an alert batch into one
  toast; `electron/main.cjs` listens on `/api/events?only=alerts` and shows it with Electron's `Notification`
  (window and tray mode, not while the map window has focus). A toast click opens `/#show=<alert JSON>`
  (kind, title, body, target); `map.js` `readShow` opens the detail entry on the alert and rings its target
  (`alertMarks`): the train or storage, or every machine and generator on the circuit, with the view fitted to them.
- `src/config.js`: optional settings file (`--config`, `SATISCOPE_CONFIG`, `companion.config.json` in the
  project, `%APPDATA%/Satiscope/config.json`): world, host, port, interval, saveDir, app (false = browser + tray instead
  of a window), `areas`, `alerts`, `history`, `backups`, `plugins`. `USER_DIR` is `%APPDATA%/Satiscope` (settings, window state,
  installed logs, `assets/world-map.jpg` that the server also serves).
  Flags override it. `companion.config.json` is gitignored; `companion.config.example.json` documents the keys.
  `electron/main.cjs` repeats the lookup (sync, CJS) for the port and `app`.
- Worlds (`src/worlds.js`, `src/worldviews.js`, `src/saveheader.js`): a world is a save's session name. `detectPlaying`
  takes FRM's session name, else the world of a save written since the game started. The server keeps polling and
  recording the followed world; a picked one is a second read-only state (`server.shown`, `WorldViews.view`) that
  `/api/live`, `/api/static`, `/api/doctor` and `status` answer from. `worlds.json` beside the last state holds the pick,
  your names, hidden worlds and `owner`, the world all older data belongs to (chosen once, never again; history rows
  with `world` NULL and unscoped browser keys are the owner's). `history.js` copies the database (`.pre-worlds.sqlite`,
  checked) before adding the column; last states are also kept per world in `last-states/`. Web: `web/src/worlds.jsx`
  (switcher, status line, Worlds window, first run), `web/src/worldscope.js` (per-world store keys, `WORLD_KEYS`: add
  new per-world `useStore` keys there; one backup `sc-backup-pre-worlds`). Pages remount when the shown world changes.
  Demo: `createDemoWorlds`; its server and joined-game entries are placeholders. e2e `worlds.spec.js` has its own
  companion (port 8192), since the shown world is server state.
- `src/backups.js`: local save backups. `SaveBackups` copies the newest save of each of the 3 most recently played
  worlds (`saveFiles` in `src/save.js`, so `ServerManager*.sav` is skipped) to
  `<dir>/<save name>/<YYYYMMDD-HHMMSS>-<file>.sav`
  (temp name, then rename; the copy keeps the save's mtime), at startup and every `intervalMin`, only when file, mtime
  or
  size differ from the newest copy. Trims each folder to `keep`, deleting only its own copies, and refuses a backups
  folder inside the save folder. Only reads the game's save folder during backup; `restore()` (and `POST /api/backups/restore`, same guard as settings) refuses while the game runs, copies the current save into the backups folder before overwriting, and writes only a copy with the original name (never deleting in the save folder). Config key `backups`
  (`BACKUP_DEFAULTS`: enabled, intervalMin 30, keep 20, dir null = `USER_DIR/backups`); `enabled`, `intervalMin` and
  `keep`
  change live through `POST /api/settings` (`dir` only in the file). `DemoBackups` is the in-memory stand-in under
  `--demo`.
- Dedicated server (Server page): `src/dedicated.js` is the HTTPS API client (certificate pinned by SHA-256, each
  request its own TLS connection checked before anything is written; token with address and fingerprint DPAPI-protected
  in `USER_DIR/server-token.dat`, never logged or returned). `src/serverwatch.js` `ServerWatch` polls it, keeps history
  (`server-history.json`), activity, alerts (kinds `server*`), backups (`src/servercopies.js`, `server-backups/`; a `<copy>.keep` file marks copies rotation never takes, made before a delete on the server or by Copy to this PC) and
  does the changing actions. Rules, don't weaken: one action at a time; load, restart and upload-and-load need
  `confirm` and the unchanged player count; a save is verified in the server's list before Shutdown or load; Restart
  needs `autoRestart` (the user states the server comes back); a 401/403 or another certificate stops all calls; upload
  never sets load-on-upload. The server's world joins the world switcher (`WorldViews` `source.remote`, built from its
  newest save) and never becomes the owner or the played world. With `server.live` on, `src/serverfeed.js` reads FRM on
  the server (its own `FrmSource`, one request at a time) only while that world is picked; it is a second read-only view,
  never the followed world (no history, alerts or ownership). Don't ask FRM on the server outside that queue or
  `probeFrm` (both sequential inside the watch tick). `src/serverstart.js` starts a stopped server over the system ssh:
  one fixed command, strict name checks, no stored keys, no new listener. `--demo` and the tests use `src/demoserver.js`;
  never test against a real server. Config key `server`. Not ported: the server's daily restart time (format undocumented).
  Web: `pages/Server.jsx` and `web/src/server/`; tabs are also a rail submenu (`#/server?show=<tab>`) with the active tab named in the page head; Performance uses `TimeChart`; graphs stay small.
- `src/areas.js`: groups machines into areas (150 m single-link clusters) and derives tasks per area and phase
  for the Work layer. Each task has a stable `key` and, for stock, local and starved tasks, `needs` (`[{name, perMin?}]`, shown as Needs in the Work task window); the map stores check-offs by it in `localStorage`. Floors are
  named after the Personnel Elevator stops (`getElevators`). World-specific plan options come from the config's
  `areas` (defaults generic): `hubName` (default "Main factory"; the hub is the area with that name, else the
  largest production area), `halls` (stops that take all storage in their height band), `stockFloor` (null = no
  delivery tasks; else outposts deliver `makes` to that hub floor and the `stock` task clears once its storage
  holds them), `suppliers` (no stock task; their products may come into hub floors), `localParts` (each non-raw
  part a hub floor takes in gives a `local:<floor>` task). `phasesOf(opts)` gives the map's phase labels
  (`live.phases`); `stockList` is the Building stock table (`live.stock`, shown only with a stock floor).
  Each floor carries `box` and `ids`, each area `lifts` (elevator x, y, stop heights in m), for the Work
  sheet's floor-stack side view.
  Your edits (Edit area on the map card, `POST /api/areas/edit`, settings key `areaEdits` per world) go in as
  `opts.edits`: `applyEdits` gives an area your name and box, remembered by an anchor in cm, and exactly the machines
  inside the box count as that area (the rest re-cluster).
  `StorageWatch` (held by the server) marks storage as empty or stale (unchanged for 30+ min, paused time excluded).
- Area ids (`src/areaids.js` `AreaIds`): ids last. Each world remembers which machines every id has held (`USER_DIR/area-ids/`), so `A1` stays the same factory when another outgrows it; the first run takes the ids of the last known state. Always get areas in the server through `areasFor(live, ctx, world)`; plain `areasOf` numbers by size.
- `src/levels.js`: floors of an area, `floorLevels` (`areas[].levels`, separate from the Work layer's `floors`): one floor per Personnel Elevator stop where the area has an elevator (the stop's name), else height levels merged within 4.5 m (storage shelves stack in 4 m steps; machines on one floor share the same Z). A floor carries `id` (its bottom in m), `number`, `z0`/`z1` (m), `name` (yours, else the stop's, else empty: the client shows `Floor n`), `ids` (machines, generators, extractors, storage), counts and `few` (under 3 items). Your names are per world in settings key `floorNames` (`[{x, y, z, name}]` cm), set by `POST /api/floors/name` and matched to a floor by position (30 m, 3 m). The map's area card lists the floors (`map/floors.jsx`; `FloorsPanel`: on the Map card and the Overview factory window the list is a panel attached to the right edge, hidden into a tab, remembered as `sc-floors-open`): click one or Select several, the rest of the map is dimmed (`floorIds` prop of `MapCanvas`), rename with the pencil. Foundations are not used: the save parser returns none.
- `src/savesource.js` (FRM adapter step 2): the save as a data source. `frmFromSave(save, book)` answers the FRM
  endpoints (`getFactory`, `getExtractor`, `getGenerators`, `getStorageInv`, `getSwitches`, `getElevators`,
  `getTrainStation`, `getTrains`, `getPlayer`, `getProdStats`, `getSessionInfo`) in FRM's shapes from `src/savefacts.js`
  (per machine recipe, clock, productivity over the last measured window, inventories; storage stacks; switches;
  elevator floor names; station names), so `server.js` `#applySave` runs the live pipeline (liveLayers, areasOf, stock,
  analyze, healthOf) on it. Rates: full rate at the clock × productivity, an estimate; generators count fuel and water
  burned; raw resources are left out of `getProdStats` while any extractor's rate is unknown. No power figures, train
  speeds (trains carry `saved`, drawn as parked), tips, alerts, history or doctor from a save. `src/recipes.js`
  `RecipeBook`: recipe rates, item and building names, stack sizes, generator burn, read at runtime from the installed
  game's `CommunityResources/Docs/en-US.json` (UTF-16, found via `deps.js` `findGameDirs`; nothing committed), plus
  rates learned from live FRM data (`learn`, `learnLayers`: modded recipes, and each extractor's 100% rate by id, since
  a save has no node purity). `save.js` `readNewestSave` parses once per file and mtime for layers, wires and facts, in a worker (`saveworker.js`) so the server never stalls.
- Factory simulator (tried on five saves of one real world, see below; shown as the Map's Predicted speed layer, next item): predicts belt and machine speeds from a
  save alone. `src/flowgraph.js` `flowGraph(objects, book)` builds the connected model from the game's own connection
  records (`mConnectedComponent` on `FGFactoryConnectionComponent` / `FGPipeConnection*`), never from distances: nodes, belt
  runs (belts and lifts joined end to end, cap of the slowest), pipe networks, and `report` with everything assumed or not
  read. `src/flowsolve.js` `solveFlow(model, {horizonMin})` gives each belt's flow per item and each machine's rate with what
  limits it (full belts back up, splitters and mergers share evenly, a machine runs at its scarcest input or fullest output;
  `horizonMin` lets container stock count for that long, default is the settled state); `whatIf` returns a changed copy.
  `src/flowcause.js` `causeOf` follows a slow machine along the belts to the first cause. The Doctor works from live rates
  per area and stays the source of advice; the simulator complements it. `src/flowscore.js` and `src/flowreport.js` compare a
  prediction with the productivity and belt items the same save holds (never fed to the solver) and with two simple guesses;
  `npm run flow:check` prints it. First real save (modded, 351 machines, 2026-12-21): machine speeds 9.0 points off on
  average on the first run, against 36.3 for the best simple guess; 4.5 after reading errors found on that same save were
  fixed, so that second number is not independent.
  First run on four older saves of the same world: 9.3, 6.4, 2.7 and 4.7 points off, against 31 to 38 for the best simple
  guess. Checked there: smart splitter rules, valves, tanks, liquid platforms,
  train platforms (one that no train used for an hour is `idle`: it gives nothing and only fills up), power circuits (a
  circuit without a generator, across closed switches, is `unpowered`), and mod belts and pipes, which are known by their
  ports, not their names. Not seen yet: priority mergers. Limits: belts with mixed items through plain splitters are an
  average; vehicles are assumed to keep up (stations are one pool per kind); liquid is shared evenly within a network (no
  head lift, no pressure), while the game favours some machines; a line that ran dry just before the save still measures its
  old speed; fuses are not worked out; node purity comes from the last known state, else normal. Tests: `test/flow.test.js`
  compares random factories with an item-by-item simulation (`test/helpers/beltsim.js`).
- Rebuild suggestions (Doctor > Improvements through `GET /api/suggest`, `web/src/improve.jsx`; also `npm run flow:suggest`): `src/flowsuggest.js` (pure) `suggestFlow(model, book)` follows
  each cause up to four changes deep (faster belts and pipes, clocks, more machines or a better miner, power, resume, an
  overflow to an AWESOME Sink), solves each try, cuts it down to what is used and ranks by gain, the lower of now (5 min) and
  after an hour. Gain is sink points per minute of net products plus MW, as part of the whole factory; raw resources, liquids
  and sunk items count 0. It only suggests tiers and clocks the save already uses (`limitsOf`). Machines whose speed never
  settles in the solver (`restless`) don't count. Not tried: other recipes, new lines, trains. About 50 s for 534 machines,
  bounded by `budgetMs` (`complete: false` when cut short), so run it in a worker and only on request. `solveFlow` takes
  `from` (continue from an earlier result) and `quick` for the trials. `src/flowadvice.js` holds the wording. Promised gains
  are checked against the item-by-item simulation (`test/flowsuggest.test.js`), not yet against a real rebuild.
- Rebuild page (`#/rebuild?show=<area id>`, from the area card on the Map, host only): `web/src/rebuild.js` (pure, `test/rebuild.test.js`) makes an area's lines from `live.factories` (per building and recipe, rates back to 100%), balances them, and lays floors out automatically; `rebuild3d.jsx` (three.js) draws the stacked floors with the same buildings as the 3D Map (`map/models.js`: your own game models, else drawn shapes; `classNamed` finds a model by building name, `planTurn` faces its output), `rebuildview.jsx` the top and as-built views in SVG and the isometric one without WebGL. Plans per world in `sc-rebuild`. `GET /api/recipes` (game docs) feeds Add line. No planner or solver: the counts are the user's. Export is in the `rebuild.json` shape of `src/model.js`.
- Save on/off settings: the save parser (4.1.2) reads every on/off property of current saves as false. Read them with `isOn`
  (`src/savefacts.js`), which looks at the flag, never with `.value` directly.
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
- `src/saverepair.js` (+ `scripts/repair-save.js`): small repairs on a copy of a save; moving a player to the
  HUB and removing a player (character, its components, the `BP_PlayerState_C` whose `mOwnedPawn` is it). Every run first
  requires an unchanged rewrite to give a byte-identical body; a move may then differ only in the 12 position bytes; a
  removal is refused if a removed name is left anywhere in the body, and never removes the only player. Source never
  written. The player state link is assumed, not seen in a real co-op save. Tested only on a made-up save (`test/saverepair.test.js`). Screen: Settings > Save
  repair, `GET`/`POST /api/repair` (`src/repairservice.js`, worker `src/saverepairworker.js`; `DemoSaveRepair` under `--demo`).
- `src/geometry.js`: FRM responses to 2D map layers (machines also carry z, circuit, MW, inputs and outputs).
  `src/save.js` builds the same shapes from a `.sav`
  (newest world save; skips `ServerManager*.sav`, falls back to the next of the newest 3 if one fails to parse).
- `src/model.js`: 3D models. `extractArea` turns save objects in an area box (plus live state and rates) into
  `public/models/<slug>/as-built.json`; `balance` checks a hand-made `rebuild.json` (lines × clock, declared
  inputs, targets, placed machines, belt tiers). `test/models.test.js` checks every model in that folder. Models are
  optional and local (`public/models/` is gitignored; the repo ships none). The feature is early and due to grow.
  `public/model.html/js/css` is the three.js viewer at `/model?f=<slug>` (As built / Rebuild, required inputs,
  `notes.md`);
  `&embed=1` is the narrow-sheet variant the Section view shows in an iframe.
- `src/laststate.js`: last known state. `CompanionServer` writes `live` + `health` to `USER_DIR/last-state.json` (at
  most every 20 s, and once when FRM goes away); `loadCached()` (called by `core.js`) reads it at start so the app shows
  the last known factory before or without the game (`status.last`, header "Last known state, <time>"). A save only
  replaces it when the save is more than a minute newer. Not under `--demo`. Poll interval is 10 s by default (with push, FRM's push cycle sets the pace); offline
  probing retries every 2-10 s, so a loading world shows up within seconds.
- `src/game.js`: game process check (`tasklist`) and launcher URL (Steam `steam://rungameid/526870`, Epic manifest
  `AppName`); the server looks every 10 s while FRM is unreachable (`status.game`) and `POST /api/game/launch` starts it
  (the banner's Play Satisfactory button, only when the game is not running at all).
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
- Minimap overlay: `src/overlay.js` (defaults, `cleanOverlaySettings`, `validHotkey`; settings key `overlay`, `POST /api/settings`, SSE `settings`). `electron/main.cjs` `watchOverlay` follows it and keeps a second small `BrowserWindow` (frameless, transparent, always on top at `screen-saver` level, not focusable, `setOpacity`, `setIgnoreMouseEvents` for click through, `setShape` with `electron/overlaywin.cjs` `circleRects` for the round frame) placed by `cornerPosition` on the chosen display; the hotkey is a `globalShortcut` that flips `enabled` through the companion. The window loads `#/overlay` (`web/src/pages/Overlay.jsx`, App.jsx renders it without the shell): the Map page's `MapCanvas` centred on the player at `size / viewM` px per metre, a facing arrow from `players[].rot` (FRM `location.rotation`, degrees clockwise from north: 0 when facing north, checked by hand in the game; the direction of turning is assumed clockwise), CSS rotation for Turn with player. A separate window; never hooks or injects into the game; exclusive fullscreen hides it (Windows). Settings page section Overlay. Not yet tried in a real Electron window.
- `src/players.js` `PlayerWatch`: per world and player, online time as seen by the companion (today, all time, last seen) and join/leave events (30 s leave delay, none on the first look), saved in `USER_DIR/players/` (memory under `--demo`). `core.js` puts the figures on `live.players` and raises `playerJoin`/`playerLeave` alerts (alert option `players`). Shown on the Multiplayer page and the map's player card. A Work task's assignee is `extra[key].who` in `sc-work-extra`, so it needs no server code.
- `src/server.js`: static pages plus `/api/static`, `/api/live`, `/api/status`, `/api/tips`, `/api/alerts`,
  `/api/settings`, `/api/history`, `/api/history/info`, `/api/backups` (list of copies, options, folder),
  `POST /api/backups/now`, `POST /api/backups/restore` (same guard as settings), `/api/models`
  (local models in `public/models/`), `/api/refresh` (reload layers now; the map's Refresh button), `/api/events` (SSE;
  `?only=alerts,status` limits the events).
  `/api/static` is stale-while-revalidate (60 s TTL, the map asks every minute): loaded at startup (`warm`), an expired
  copy is served at once while a
  fresh one loads, then SSE `static` tells open maps to refetch. Layers from a save reload as soon as FRM is back.
- `src/share.js` + `src/tunnel.js`: sharing with friends (`docs/sharing.md`, routes in `docs/client-api.md` Share port). `ShareGate` runs a second listener on `127.0.0.1:8092`, off at every start. Rules, don't weaken: friends read the followed state (`host.live`, `host.static`), never `host.shown`; friends never trigger work (cached replies, no FRM request, no custom history query); friends get their own event stream, never the main `clients` map; the Host header must equal the address the host set, and everything but `/join` needs the `__Host-sc_share` cookie; error replies are fixed strings; `test/share.test.js` reads the source and fails when a route is in neither the allow nor the deny list. `Tunnel` starts cloudflared (config `share.cloudflared`, settings file only since it names a program to run; else the one Satiscope installed; else a full path found on the PATH) and stops only its own process. `src/cloudflared.js` `CloudflaredInstaller` is the built-in system plugin (not a folder plugin, which may not run binaries): `/api/system/cloudflared` check, install and remove. Don't weaken: official release only, installs only the version the user confirmed, size, SHA-256 and a valid Cloudflare signature before it is kept, rehashed before each use, never run during install; `DemoCloudflared` under `--demo`. Web: `web/src/cloudflared.jsx` (shared hook, confirm modal, progress bar and install button), `web/src/pages/Multiplayer.jsx` (rail tab `mp`: missing-plugin gate or `SharingCard` plus installed status/remove), and the tunnel row in `web/src/pages/SharingCard.jsx`.
- `src/board.js` (`BoardStore`) + `web/src/boardstore.js`: the Work data lives on the host. Five stores (`sc-work-done/extra/projects/user/phases`, `BOARD_KEYS`) are one JSON value per key with a revision, per world, in `USER_DIR/boards/board-<hash of world>.json`; `GET/POST /api/board` (host, same-origin guard) and the same path on the share port (board scope only). `useStore` sends those keys to the board while `/api/board` answers (404 = old localStorage behaviour); a stale write gets 409 with the current values and the page merges from the value both started with (`web/src/boardmerge.js` `merge3`: both sides' additions, removals and edits are kept) and retries. Every write names its world. The host's local data moves to the board once (copied first to `sc-backup-pre-board:<key>` in localStorage, never deleted). `--demo` has no board unless `--demo-board` (e2e `share.spec.js`, own companion on 8193/8194), so the other browser tests keep Work in the browser.
- `src/discord.js` (`DiscordHook`): the host's Discord webhook (`POST /api/share/discord`); the address is DPAPI-protected in `USER_DIR/share-discord.dat`, only `discord.com` webhook paths are accepted, no redirects, no mentions, and no reply or log ever holds it. `addAlerts` posts each alert batch to it.
- `src/core.js`: headless core, `startCore(opts)`: poller, analysis, tips, alerts, history, save backups and the HTTP
  server, no UI and no `process.exit`; options are resolved by the caller and output goes through `log`. Electron,
  browser and phone are thin clients of its HTTP API (`docs/client-api.md`).
- `src/index.js`: thin CLI entry: flags and config into `startCore`, console output, `--open`, signals. `--headless`: no
  per-poll summary, no `--open`.
- `src/history.js`: saved history in SQLite (built-in `node:sqlite`, Node >= 22.13, CI on 24). `HistoryStore` samples
  compact metrics (`metricsOf`) at most once per `sampleSeconds` (paused game: none), prunes to `retentionDays` on every
  write (0 = off, deletes), and answers `query()` as columnar buckets for `/api/history`. File: `config.historyFile()`
  (`USER_DIR/history.sqlite`, gitignored in the project folder); `--demo` uses memory seeded by `demo.seedDemoHistory`.
  `sessions()` splits the samples into play sessions for `GET /api/history/sessions` (session recap; not on the share port).
  Table `item_samples` holds made and used per item from `getProdStats`, averaged over 5 minutes (`ITEM_SECONDS`), for
  `GET /api/history/items` (Resources item chart, `web/src/itemhistory.jsx`) and `recap()` (`GET /api/history/recap`;
  Recap tabs While away and Week, `web/src/recapperiod.jsx`; "away" starts at `sc-recap-seen`, `recapseen.js`). Config key `history`; changed through `POST /api/settings` (`cleanHistorySettings`). If `node:sqlite` fails to load
  the companion runs without history.
- `src/eventlog.js` `EventWatch` (fed by core.js after `updateSnapshot`): building, fuse, derail and full-storage events and train station visits, stored in two more history tables. Never measures across a gap or a pause. Web: `pages/Timeline.jsx` (from Overview; periods Last session, 7 days, All = everything the history keeps), `analytics.jsx` + pure `trainstats.js` (Transport > Analytics). Host only.
- `src/forecast.js`: rule-based power forecast, `forecastOf` (least-squares trend of `powerUsedMW` over `windowMin` of
  history + live battery flow from the Summary: level ok/watch/warn, minutes to the limit, battery time left). Served at
  `GET /api/forecast`; config key `forecast` (`windowMin`, `watchMinutes`, `warnMinutes`), changed through
  `POST /api/settings` (`cleanForecastSettings`).
- `src/resources.js`: resource tracking. `resourcesOf(live, areas)` sums per item what machines make and use (current
  productivity and full speed), extractor output and container stock (`storage[].stock` from `geometry.js`), for the
  world, each area and each floor (`levels[].ids`). `checkNeeds(book, scope, needs)` is the shortfall check (amounts
  against stock in the scope, rates against the world's full-speed surplus; `buildFirst` puts raw items first). Served
  at `GET /api/resources`; pure, so the planner and Work list call it directly. UI: `web/src/pages/Resources.jsx` (rail item Resources: items table with Made/Used/Net/In containers/State, one item's by-area split, Check a build through the same endpoint; Add to Work makes `res:` tasks in phase Fix). Shortfall wording is terse and lives in `web/src/resourcetext.js` (`−42/min Iron Plate, build more lines`; no sentences, `test/resourcetext.test.js`). Stores `sc-res-area/check/where` are per world.
- Flow page (`#/flow?show=item:<name>`, from Overview; friends see it too): `resourcesOf` also gives `lines` for the world and each area (`linesOf`: per recipe what goes in and out now, stopped recipes left out, generators as one `sink` line) and `fullLines` (the same with every machine and generator at full speed, for the page's Now / Full speed switch, `sc-flow-full`; items then use `makeMax`/`useMax`, and Doctor text is hidden). `src/fuel.js` `burnOf` works out what a generator burns from its FuelInventory (FRM's `FuelResource` is only the form) and the game's rates; `live.generators[].burn/waste`; a save brings its own through `Burned`. Web: `web/src/flowlayout.js` (pure: `graphOf`, `layoutFlow`, `traceOf`), `flowchart.jsx` (SVG, hover), `pages/Flow.jsx`. The order of a column is searched once per scope and then kept (`order`), so polls never move an item; loops (`loop: true`) run back under the columns, and a mined item always stays on the left. World ribbons come from the machines and the amounts from the game's item table, so differences under 2% are ignored. `--demo`: `src/demolines.js` (`live.lines`), since the 40 recorded machines do not cover the recorded item table. Stores `sc-flow-area` (per world), `sc-flow-water`. Tests: `test/flowlayout.test.js` with a made-up late-game factory (`test/helpers/lategame.js`).
- `src/sftplan.js` + `web/src/pages/Plans.jsx`: Satisfactory Tools plans. `parseSft` reads an `.sft` export (comment lines, then a format character + base64 of zlib JSON: `1` current tools `{type:'sftools-plans', roots}`, folders walked, subplans skipped; `0` old tools `{type:'tabs', tabs}`; only the request is read, not the solved graph); `comparePlans` sets each per-minute target against `resourcesOf` items (met/short/missing, gap). `POST /api/plans/import {text}` (write guard, share-port deny list). Resources page view Plans: import file, files kept per world in `sc-res-plans` and compared again every 30 s, Add gaps to Work. No planner or solver in Satiscope (docs/decisions.md). Share links are not readable (stored on their server).
- `src/icons.js` `IconStore`: item icons from FRM's own `Icons` folder in the game install (disk read, never an FRM request), copied to `USER_DIR/assets/icons`, served at `/api/icon/<name|class>`; web `itemicon.jsx` `ItemIcon` shows one before an item name and nothing when there is none. Item search: Resources page, `whereItem` in `src/resources.js` (`/api/resources?where=`), Show on map through `#/map?show=ids:<id,...>`.
- `src/vehicles.js` and `src/sink.js`: FRM `getVehicles`, `getDrone`, `getDroneStation`, `getTruckStation` and `getResourceSink` (in `FAST_ENDPOINTS`); `stationsOf` makes `live.dronePorts` and `live.truckStations`, and a drone's fuel comes from its home port. `VehicleWatch` (made in core.js) numbers vehicles per type, works out state (stuck after 150 s still on Autopilot, no fuel from `HasFuel`) and round trip (time between a vehicle's next stop returning to the first); `SinkWatch` gives points per minute and time to the next coupon from the points between polls. Both ride into the server as `live.vehicles` / `live.sink` through `updateSnapshot`'s `extra`; the summary's `vehicles` feeds two tip rules. Field names are from FRM's docs, not yet checked against real data. Web: `pages/Transport.jsx` lists trains, vehicles, ports and stations in one table (All / Trains / Vehicles / Ports and stations; words and stop list in `web/src/vehicles.jsx`; `#/trains?show=train-<id>` or `vehicle-<id>` picks a row), map layer `vehicles` (`#/map?show=vehicle-<id>`), page `pages/Sink.jsx`.
- `src/doctor.js`: factory doctor, rule-based. `diagnose(data, areas)` groups `getFactory` machines into lines (area +
  building + recipe) and finds starved lines (`limit`: input at a belt/pipe tier rate, flagged `likely`; `supply`: world
  makes too little; `delivery`: enough made, too little arrives), backed-up lines (`blocked`) and generators (`fuel`,
  `water`, `waste`), each with a What to do sentence and fixes with exact numbers (clock for the same output, machines
  that run, rate to add). Supply problems link to the slowed line that makes their input (`causedBy`, across areas) and
  carry a `chain` from the first cause down. Lines that get >= 98% in total are `filling`, not problems. `Doctor` adds
  first-seen times and shows a diagnosis after `persistMs` (2 min; 0 under `--demo`), held while paused. The server runs
  it on every poll: `live.doctor` and `GET /api/doctor`. Unlike tips and alerts, its sentences are built in the core
  (they need the numbers).
- Plugins (`src/plugins/`, `docs/plugins.md`): folders in `USER_DIR/plugins` (`SATISCOPE_PLUGINS_DIR`) with a `plugin.json`. `manifest.js` validates it and owns the permission names and the API paths each opens (pure, `test/plugins.test.js`). `host.js` `PluginHost` (made by core.js, passed to the server as `plugins`) runs one child process per active plugin with a `core` (`child.js`; environment holds nothing of the companion's, Node's `--permission` flags allow reading only the plugin's folder, `lockDown` allows only its own ES modules outside `data/` and `SAFE_MODULES` and removes `process`, `fetch` and sockets; don't weaken either), answers its requests only within the approved permissions (`ctx.fetch` https and approved hosts only, `ctx.get` read paths, `ctx.store`), and collects problems, alerts and tips: `tick` after each poll, problems (at most 5 per plugin) go out as `live.plugins` and join the Problems list last through `buildModel` (group `Plugins`, keys `plugin:<id>:<key>`; `goneFrom` keeps Mark fixed until the plugin has answered; `server.setPluginProblems` drops them at once when a plugin stops; never written to the last state), then `AlertEngine.update` and `TipEngine.update` take them as `extra`; `server.addAlerts` hands every batch to `deliver`. A plugin that throws, times out or answers the wrong shape fails alone and restarts after 10 min. Settings key `plugins` (`checkList`, `items` per id: `enabled`, `granted`, `settings`), written through `POST /api/plugins/<id>`. Pages are served by `routes.js` at `/plugins/<id>/...` with a sandbox CSP and shown in a sandboxed iframe (`web/src/pages/PluginPage.jsx`) that reaches data through a `postMessage` bridge with the same path-to-permission table. The curated list (`plugins/curated.json` on GitHub) is fetched only when `checkList` is on; it sets the Verified badge, everything else shows the uncurated warning. Never add a plugin request that bypasses the permission check, and never give plugins a write endpoint.
- `src/updater.js`: update check and install. `Updater` asks GitHub Releases (`updates` config: `enabled`, `auto` off,
  `repo`, `checkHours`) for a newer `Satiscope-Setup-<version>.exe`, downloads it with its `.sha256` asset (refuses
  without or on mismatch), runs it silently (`/VERYSILENT ... /relaunch=1`). Token (fine-grained, Contents read, only
  while the repo is private) is stored with Windows DPAPI in `USER_DIR/update-token.dat` via `POST /api/update/token`,
  never returned or logged (`SATISCOPE_UPDATE_TOKEN` overrides). Public launch: make the repo public, nothing else
  changes. Not created under `--demo`/`--once`. Settings page Updates card, the update button in the rail (`RailFoot` in
  App.jsx).
- `src/demo.js`: `--demo` fetchFn for Poller and CompanionServer. Answers the fast endpoints from `test/fixtures`
  (session name "Demo world") and draws the static layers (belts, rails, power lines, poles) from the recorded
  positions. No save fallback. Imported only under `--demo`, since packaged builds leave out `test/`.
- `e2e/` + `playwright.config.js`: browser tests on the demo data (map loads, layers toggle and persist, clicking a
  machine selects it). They reach map.js globals (`data`, `on`, `sx`, `pick`, `selected`) through `page.evaluate`,
  so renaming those breaks the tests. `PLAYWRIGHT_CHROMIUM` points them at a Chromium outside Playwright.
- `electron/quitscript.cjs`: the PowerShell behind Quit Satiscope completely. Compares full paths as plain text; never widen it to process names alone.
- `src/watchsession.js`: the watcher asks a running companion which world is loaded, and FRM only when no companion runs.
- `src/autostart.js` + `scripts/autostart.js`: start the companion while a world (or the configured `world`) is loaded,
  and open the
  map app with `--attach` (no own companion, shown inactive, quits ~15 s after the companion stops). `--no-app` skips
  it.
  Under the installed app it runs as `Satiscope.exe --watch` (Electron as Node), logs to `USER_DIR/logs` and opens
  `Satiscope.exe --attach` itself.
- `public/section.js`: full-screen side view of a building's floors (toolbar Section) with a 3D models strip (factories
  to rebuild, `/api/models`, embedded model page), loaded after
  `map.js` and using its globals (data, focus, select, setFocus, STATE, T).
- `electron/main.cjs`: desktop app (Electron, devDependency). Reuses a companion that answers `/api/status` on
  `--port`, else spawns `src/index.js` with the given flags via Electron's binary with
  `ELECTRON_RUN_AS_NODE`, and stops only the one it started. Window state in `%APPDATA%/Satiscope/window-state.json`.
  Icon from `scripts/app-icon.js` (pure Node PNG/ICO: Sunrise, a white sun behind a dark factory on orange, 16 x 16 pixels, with its own drawing for 24 px). Packaged with
  asar off; builds leave out `public/assets/` (game art). `--watch` runs the watcher detached and exits.
  App id `local.satiscope` packaged, `local.satiscope.dev` from source; from source the app gives Electron's own Start menu
  shortcut (`Electron.lnk`) the Satiscope icon, since the taskbar button takes its icon from it.
  `"app": false`: no window; opens the browser and keeps a tray icon while it owns the companion (attached: tray +
  notification only, nothing over the game).
- Update restart (fixed in 0.1-a5): Setup is 32-bit, so its stop step must use the `sysnative` (64-bit) PowerShell and
  CIM `ExecutablePath`; the 32-bit one cannot read 64-bit process paths and stopped nothing, Restart Manager's close
  then failed, Setup cancelled and rolled back and no app came back. `CloseApplications=no` (Setup stops Satiscope
  itself, in a loop), the updater no longer passes `/CLOSEAPPLICATIONS`, and `DeinitializeSetup` restarts the installed
  app if a `/relaunch=1` update aborts. The uninstaller uses the same stop step (fixed names, folder compared as plain text); the release workflow uninstalls a running copy and checks that look-alikes keep running. Test it for real with two installers built with a different `/DAppGuid` and
  `/DSourceDir`, installed to a temp folder with `SATISCOPE_USER_DATA` (electron/main.cjs) set so the second instance
  has its own lock; start the app, companion and watcher, then run the newer setup with the updater's flags and no
  `ELECTRON_RUN_AS_NODE`.
- Signing: `release.yml` signs `v*` tags through SignPath once the repo variable `SIGNPATH_ORGANIZATION_ID` exists (`build-installer.js --prepare-signing`, then `--signed`). Policy and artifact configurations: `docs/code-signing.md`. Launch order: `docs/launch.md`.
- Installer (`npm run app:installer` = `scripts/build-installer.js`: electron-builder `--win dir`, then ISCC on
  `build/satiscope.iss`, version from package.json, e.g. 0.1.0-alpha.1): Inno Setup, per user, no admin; ticked tasks
  and the world/port page are remembered by Inno for the next install or update (silent: `/VERYSILENT`, `/World=`,
  `/FrmPort=`, `/Port=`, `/relaunch=1` starts the app again). The screens are our own (`build/installer/wizard.iss`, `docs/installer.md`): panels
  over Inno's pages that copy each choice to Inno's controls, never built in a silent run; the world map is always
  downloaded; another folder first uninstalls the old copy (`PrepareToInstall`). Startup shortcut `Satiscope.exe --watch`; it runs
  `scripts/setup.js` through
  Satiscope.exe as Node: merges settings into `USER_DIR/config.json`, FRM via Satisfactory Mod Manager
  (`smmanager://install?modID=FicsitRemoteMonitoring`; downloads SMM's setup only if missing, runs it only when
  checksum and SignPath signature match), FRM autostart (`FicsitRemoteMonitoring.uWS.Autostart` in the game's
  GameUserSettings.ini, backed up, never while the game runs), firewall rule (UAC), world map.
  `.github/workflows/release.yml` builds it on GitHub (test artifact, or a draft release on a `v*` tag;
  `docs/versioning.md`). `src/deps.js` holds
  the detection (Steam/Epic installs, mods, SMM) and the ini edit (`test/deps.test.js`). Never read or print other
  entries of GameUserSettings.ini: it holds the FRM token.
- Problem lists (Dashboard and Doctor): severity is order and grouping, not colour (one orange stays). `web/src/problemfold.js` (pure, `test/problemfold.test.js`) ranks (`rankProblems`: no power and derailed, stopped, then by loss `size`, set in `model.jsx`) and folds repeats (`foldRows`: each family from `famOfIssue`/`famOfDiagnosis` — belt limits, pipe limits, items not arriving, starved lines, items short — keeps its biggest `FOLD_SHOW` rows; the rest become one "N more …" row that opens in place, and the picked row's family is always open). Names wrap to two lines (`.clamp2`) instead of being cut. `buildModel` sets `stale`/`lastTime` while the game is off and a last known state is shown: `Banner` (App.jsx) dates it, the Dashboard pager says "as of", and `useForecast` returns nothing (no forecast wording about a dead game). Overview cells of a factory with a problem are 14 px and its header counts "n need attention". Map problem names try four spots and no power / derailed names win.
- Web build: every page except the Dashboard (and Simple mode) is a `React.lazy` chunk (`App.jsx`, Suspense fallback `.pageload`); antd and react are their own chunks (`manualChunks` in `web/vite.config.js`). Constants that Simple mode and `workdata.js` share with Map and Work (`LAYERS0`, `PHASE_LABEL`, `PHASE_ORDER`, `headOf`) live in `web/src/shared.js`, so those pages stay out of the main chunk; import them from there, not from the page files. Tests that open a page by hash should wait for its heading before clicking (e2e `Settings changes what the map marks`).
- `site/`: the public website (satiscope.app), one static page with self-hosted fonts, published to GitHub Pages by
  `.github/workflows/site.yml`, run by hand only (not before public launch). The design is the "Keep track of your factory" artifact
  (`claude.ai/artifact/Vh2u1nRxoJZHEYw1AaVuDz`): take its current version as the source. Its GitHub links only work once
  the repo is public. No version number on the page: the Download buttons open `releases/latest/download/Satiscope-Setup.exe`, a fixed-name copy that `release.yml` adds.
- `docs-site/` + `scripts/build-docs-site.js` (`npm run docs:site`): docs.satiscope.app, built from `docs/user-guide.md` and `docs/sharing.md`, so those two files are public pages. Hosting: `docs/website.md`.
- `web/`: the new app, React 18 + Ant Design 6 + Vite (`web/vite.config.js`, output `public/app/`, served at `/` and
  `/app`; `/map` is the old map page, and `/` falls back to it until the app is built). Hash routing (`#/dashboard`,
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
  in the shell resolves a diagnosis when all its fixes are ticked; Add to Work tasks carry `doctor` and show a Doctor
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
  History retention and Backups; alert options are still in the old map) and the Map tab. The rail order is Dashboard,
  Overview, Doctor, Map, Work, Power, Transport (the `trains` route), Resources, AWESOME Sink. `parts.jsx` holds the figure strip (`Figs`), the tiles (`Tiles`, `TileKey`) and the Dashboard's `StatusBand`; page layouts are in `pages.css` (one window high from 1100 px, `.pgfill`, `.pgsplit` with `Split cls="pgtwo"`). Power uses the game's words (Consumption, Max consumption, Capacity, Production), not
  Used/Peak/Headroom. Its Networks table (`networksOf` in `Power.jsx`, one per circuit with machine, generator and MW counts) is a multi-select that narrows Generators and Consumption by area; the grid figures and chart stay world-wide. There is no History page: the saved-history charts live on Power (`Figs`, `ForecastCard` only when it warns, then "Power over
  time" in the in-game power graph look: `PowerGraph`, plain game-coloured lines, live-value legend, battery gauge) . Data comes from `/api/history` (5 / 10 / 30 min, or Custom: a from-to RangePicker with Last 1 h / 24 h / 7 d kept in `sc-history-custom`,
  polled every 30 s); charts are `chart.jsx` `TimeChart` (hand-drawn SVG, shared crosshair, lines broken at nulls and
  time gaps); `forecast.jsx` `ForecastCard` reads `/api/forecast` and hides on 404/503, `ForecastFigure` is the
  Dashboard favourite `forecast`. `history.jsx` holds `useHistory`, the shared range (`sc-history-range`, `RangePick`)
  and `HistoryGate` (loading, off, none, empty and few-samples states); `#/history` opens Power; the Dashboard forecast
  favourite opens Power. The Map tab (`pages/MapPage.jsx` + `map/`; Key and Layers in a panel docked beside the map,
  `sc-map-panel`, `sc-map-tab`; below the detail band only areas of `LARGE_AREA` machines or power plants are named) is a new map, not the old page: `MapCanvas.jsx`
  draws the world image, grid, belts, rails, power lines, resource nodes (from `/api/static` `resourceNodes`) and
  markers on one canvas in metres (world bounds as in `public/map.js`, an 8 x 8 grid A to H by 1 to 8), skips line
  points under 0.7 px apart, and hit-tests clicks by hand; `worldbg.js` loads `/assets/world-map.jpg` (never committed;
  `npm run map:fetch` or the installer) and, for the dark map, re-inks it in the `public/ink.js` worker. Layers are
  saved as `sc-map-layers`, the colour/dark choice as `sc-map-bg`. Show on map arrives as `#/map?show=<target>` (an
  issue key such as `np-A9`, `train-<id>`, `area:<id>`, `trains`, or an alert JSON) and rings the target. Layers include
  pipes and hypertubes (with entrances; power poles are small squares from `POLE_MIN_SCALE` zoom, off by default,
  clickable; `prepStatic` keeps id, name and length of every line so a click finds the nearest line within 6 px) and the
  Layers panel's Filters (`FILTERS0`/`mergeFilters` in `MapCanvas.jsx`, saved as `sc-map-filters` as hidden lists; nodes
  by resource, purity and miner, machines and generators by state and type; hydro sites hidden by default). Resource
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
  created), drawn on top by `drawPins` and hit-tested first; no server write. The old map page stays at `/map` until it
  is retired. Tokens in `theme.js` follow `docs/design-language.md`. The logo (`Logo` in `App.jsx`, favicon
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
- `public/`: `map.html/js/css`, `ink.js` (worker: decodes and re-inks the world map off the main thread), `tips.html`,
  shared `common.js` (reference marks, number formatting)
  and `sheet.css`, self-hosted Archivo fonts (OFL; to be replaced by Roboto in the redesign).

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
`npm run map:bench` measures all this on a made-up factory of 4,000 machines (`test/helpers/bigfactory.js`; run it before and
after a change to the drawing, on the same machine). The Map page's detail card and pin form float over the map, so the canvas never changes size.

## Rules (don't re-ask, don't break)

- **Security:** every local server binds to `127.0.0.1`, never `0.0.0.0`, including the share listener on 8092, which is reachable only through a tunnel the host starts. FRM listens on all
  interfaces; the README tells users to block its port inbound in Windows Firewall. Keep that advice. Never print or
  copy the FRM token.
- **Electron renderer stays sandboxed:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no
  preload, no permissions. The window is frameless (`frame: false`): `web/src/main.jsx` draws the title bar and
  caption buttons, which navigate to `/__window/minimize|maximize|close`; `harden()` in `electron/main.cjs` cancels that
  navigation and acts (no preload, no IPC). Only `http://127.0.0.1:<port>` loads in app windows; other http (s) links go to
  `shell.openExternal`, everything else is dropped. Don't add a preload or IPC without a clear need.
- **No AI in the product.** Tips and advice are rule-based only. Don't add or pitch LLM features.
- **3D models:** slugs are area names lowercased with dashes (`slugOf`). three.js is served from node_modules by a
  fixed list in `src/server.js` (`VENDOR`), never from a CDN. Rebuild designs must pass `balance` in `npm test`.
- **Any world, any install:** no world names, personal plans, paths or factory models in code or defaults; put
  them behind config keys with generic defaults.
- **Game art stays local:** the wiki world map goes to `public/assets/` (gitignored). Don't commit it.
- Trust live FRM responses over FRM docs; inspect real values before setting thresholds.
- Paused game: keep the summary, hold tips (data is frozen).
- UI work: load the `satiscope-design` skill (or read `docs/design-system.md`) first and run its checklist at the end.
- UI design follows `DESIGN.md` and `docs/design-language.md`: Ant Design components only, dark only, Roboto with
  Roboto Flex titles, square corners, orange for attention (never button fills), teal for selection and running except in side menus, brand and title bar (grey and orange), red only for no power / derailed,
  states differ by shape too, exceptions carry reference marks († §) on sheet and map. No gradients, glows or
  hero-plus-cards layouts. The shipped `public/` map still uses the older amber look until it is migrated.
- Icons: Ant Design Icons stay for every icon already in use; new icons come from Tabler Icons (`@tabler/icons-react`, a
  devDependency like the other bundled libraries). Never swap an existing icon for a Tabler one.
- Git: work directly on `a1-test`; no feature branches or worktrees (Douwe, 2026-12-12). Commit only when asked. `.impeccable/` local state (mocks, review,
  audit, questions, caches, `config.local.json`) is ignored by Impeccable's own `.gitignore` files.

## Keeping docs current

When behaviour, flags, endpoints or design rules change, update the matching doc in the same change:
`README.md` for users, this file for agent context,
`.impeccable/design-full.md` for visual detail (and the `DESIGN.md` map when tokens or named rules change),
then refresh `.impeccable/design.json` (`/impeccable document`).
