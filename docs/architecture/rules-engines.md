# Analysis, rules and save tools

Detail for agents, moved from CLAUDE.md. Update it with the code.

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
  (window and tray mode, not while the map window has focus). A toast click opens `#/map?show=<alert JSON>`
  (kind, title, body, target; `openTarget` in `electron/main.cjs`), and the Map page rings the target.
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
- `src/levels.js`: floors of an area, `floorLevels` (`areas[].levels`, separate from the Work layer's `floors`): one floor per Personnel Elevator stop where the area has an elevator (the stop's name), else height levels merged within 4.5 m (storage shelves stack in 4 m steps; machines on one floor share the same Z). A floor carries `id` (its bottom in m), `number`, `z0`/`z1` (m), `name` (yours, else the stop's, else empty: the client shows `Floor n`), `ids` (machines, generators, extractors, storage), counts and `few` (under 3 items). Your names are per world in settings key `floorNames` (`[{x, y, z, name}]` cm), set by `POST /api/floors/name` and matched to a floor by position (150 m, 3 m). The map's area card lists the floors (`map/floors.jsx`; `FloorsPanel`: on the Map card and the Overview factory window the list is a panel attached to the right edge, hidden into a tab, remembered as `sc-floors-open`): click one or Select several, the rest of the map is dimmed (`floorIds` prop of `MapCanvas`), rename with the pencil. Foundations are not used: the save parser returns none.
- Factory simulator (tried on five saves of one real world, see below; shown as the Map's Predicted speed layer, next item): predicts belt and machine speeds from a
  save alone. `src/flowgraph.js` `flowGraph(objects, book)` builds the connected model from the game's own connection
  records (`mConnectedComponent` on `FGFactoryConnectionComponent` / `FGPipeConnection*`), never from distances: nodes, belt
  runs (belts and lifts joined end to end, cap of the slowest), pipe networks, and `report` with everything assumed or not
  read. `src/flowsolve.js` `solveFlow(model, {horizonMin})` gives each belt's flow per item and each machine's rate with what
  limits it (full belts back up, splitters and mergers share evenly, a machine runs at its scarcest input or fullest output;
  `horizonMin` lets container stock, and what a hand-filled building holds, count for that long, default is the settled state); `whatIf` returns a changed copy.
  `src/flowcause.js` `causeOf` follows a slow machine along the belts to the first cause. The Doctor works from live rates
  per area and stays the source of advice; the simulator complements it. `src/flowscore.js` and `src/flowreport.js` compare a
  prediction with the productivity and belt items the same save holds (never fed to the solver) and with two simple guesses;
  `npm run flow:check` prints it. First real save (modded, 351 machines, 2026-12-21): machine speeds 9.0 points off on
  average on the first run, against 36.3 for the best simple guess; 4.5 after reading errors found on that same save were
  fixed, so that second number is not independent.
  First run on four older saves of the same world: 9.3, 6.4, 2.7 and 4.7 points off, against 31 to 38 for the best simple
  guess. Checked there: smart splitter rules, valves, tanks, liquid platforms,
  train platforms (one that no train used for an hour is `idle`: it gives nothing and only fills up), power circuits (a
  circuit without a generator, across closed switches, is `unpowered`; `src/powercause.js` names the cause: wire, switch or
  source, also used for save and live `NoPower`), and mod belts and pipes, which are known by their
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
- Save on/off settings: the save parser (4.1.2) reads every on/off property of current saves as false. Read them with `isOn`
  (`src/savefacts.js`), which looks at the flag, never with `.value` directly.
- `src/saverepair.js` (+ `scripts/repair-save.js`): small repairs on a copy of a save; moving a player to the
  HUB and removing a player (character, equipment whose `parentObject` is it, the `BP_PlayerState_C` whose `mOwnedPawn`
  is it, all their components, and their entries in per-player lists and maps). Every run first requires an unchanged
  rewrite to give a byte-identical body; a move may then differ only in the 12 position bytes; a removal is refused if a
  removed name is left anywhere in the body, and never removes the only player. Source never written. The new save's
  header carries its own name. `keepEmptyStrings` patches the parser so a text's zero-byte empty string (FicsIt-Wiremod)
  is written back as read. Run on one real modded save; no repaired save has been loaded in the game yet. Tests use
  made-up saves (`test/saverepair.test.js`). Screen: Settings > Save
  repair, `GET`/`POST /api/repair` (`src/repairservice.js`, worker `src/saverepairworker.js`; `DemoSaveRepair` under `--demo`).
- `src/model.js`: 3D models. `extractArea` turns save objects in an area box (plus live state and rates) into
  `public/models/<slug>/as-built.json`; `balance` checks a hand-made `rebuild.json` (lines × clock, declared
  inputs, targets, placed machines, belt tiers). `test/models.test.js` checks every model in that folder. Models are
  optional and local (`public/models/` is gitignored; the repo ships none). The feature is early and due to grow.
  `public/model.html/js/css` is the three.js viewer at `/model?f=<slug>` (As built / Rebuild, required inputs,
  `notes.md`);
- `src/forecast.js`: rule-based power forecast, `forecastOf` (least-squares trend of `powerUsedMW` over `windowMin` of
  history + live battery flow from the Summary: level ok/watch/warn, minutes to the limit, battery time left). Served at
  `GET /api/forecast`; config key `forecast` (`windowMin`, `watchMinutes`, `warnMinutes`), changed through
  `POST /api/settings` (`cleanForecastSettings`).
- `src/resources.js`: resource tracking. `resourcesOf(live, areas)` sums per item what machines make and use (current
  productivity and full speed), extractor output and container stock (`storage[].stock` from `geometry.js`), for the
  world, each area and each floor (`levels[].ids`). `checkNeeds(book, scope, needs)` is the shortfall check (amounts
  against stock in the scope, rates against the world's full-speed surplus; `buildFirst` puts raw items first). Served
  at `GET /api/resources`; pure, so the planner and Work list call it directly. UI: `web/src/pages/Resources.jsx` (rail item Resources: items table with Made/Used/Net/In containers/State, one item's by-area split, Check a build through the same endpoint; Add to Work makes `res:` tasks in phase Fix). Shortfall wording is terse and lives in `web/src/resourcetext.js` (`−42/min Iron Plate, build more lines`; no sentences, `test/resourcetext.test.js`). Stores `sc-res-area/check/where` are per world.
- `src/sftplan.js` + `web/src/pages/Plans.jsx`: Satisfactory Tools plans. `parseSft` reads an `.sft` export (comment lines, then a format character + base64 of zlib JSON: `1` current tools `{type:'sftools-plans', roots}`, folders walked, subplans skipped; `0` old tools `{type:'tabs', tabs}`; only the request is read, not the solved graph); `comparePlans` sets each per-minute target against `resourcesOf` items (met/short/missing, gap). `POST /api/plans/import {text}` or `{plans}` (write guard, share-port deny list). Resources page view Plans: import file, the plans read from it (not the file) kept per world in `sc-res-plans` and compared again every 30 s, Add gaps to Work. No planner or solver in Satiscope (docs/decisions.md). Share links are not readable (stored on their server).
- `src/vehicles.js` and `src/sink.js`: FRM `getVehicles`, `getDrone`, `getDroneStation`, `getTruckStation` and `getResourceSink` (in `FAST_ENDPOINTS`); `stationsOf` makes `live.dronePorts` and `live.truckStations`, and a drone's fuel comes from its home port. `VehicleWatch` (made in core.js) numbers vehicles per type, works out state (stuck after 150 s still on Autopilot, no fuel from `HasFuel`) and round trip (time between a vehicle's next stop returning to the first); `SinkWatch` gives points per minute and time to the next coupon from the points between polls. Both ride into the server as `live.vehicles` / `live.sink` through `updateSnapshot`'s `extra`; the summary's `vehicles` feeds two tip rules. Field names are from FRM's docs, not yet checked against real data. Web: `pages/Transport.jsx` lists trains, vehicles, ports and stations in one table (All / Trains / Vehicles / Ports and stations; words and stop list in `web/src/vehicles.jsx`; `#/trains?show=train-<id>` or `vehicle-<id>` picks a row), map layer `vehicles` (`#/map?show=vehicle-<id>`), page `pages/Sink.jsx`.
- `src/doctor.js`: factory doctor, rule-based. `diagnose(data, areas)` groups `getFactory` machines into lines (area +
  building + recipe) and finds starved lines (`limit`: input at a belt/pipe tier rate, flagged `likely`; `supply`: world
  makes too little, or all of it is used while machines ask for more and no maker is backed up; `delivery`: enough made, too little arrives), backed-up lines (`blocked`) and generators (`fuel`,
  `water`, `waste`), each with a What to do sentence and fixes with exact numbers (clock for the same output, machines
  that run, rate to add). Supply problems link to the slowed line that makes their input (`causedBy`, across areas; one cause per item, never in a circle) and
  carry a `chain` from the first cause down, capped in length (`PATH_MAX`, `SLOWED_MAX`). Lines that get >= 98% in total are `filling`, not problems. `Doctor` adds
  first-seen times and shows a diagnosis after `persistMs` (2 min; 0 under `--demo`), held while paused; `pendingKeys` are the ones still waiting. The server runs
  it on every poll: `live.doctor` and `GET /api/doctor`. Unlike tips and alerts, its sentences are built in the core
  (they need the numbers).
