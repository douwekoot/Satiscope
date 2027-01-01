# Data sources, server and storage

Detail for agents, moved from CLAUDE.md. Update it with the code.

- `src/frm.js`: read-only FRM client. Never reads, logs or sends the FRM auth token.
- `src/livesource.js`: `LiveSource`, the single-source chooser per session (`mod`, `frm` or `save`, exposed as `status.source`). Wraps two `FrmSource` instances (one for the mod at fixed loopback `http://127.0.0.1:8093`, one for FRM) so every request from the poller and server goes through one active source and two sources never mix. Probes `/getSatiscopeInfo` (short timeout, no redirects) once per session (on startup, after offline backoff, or after a world change); picks `mod` only when `schema` is known and `endpoints` covers every required endpoint. On a switch or offline event, bumps its generation so late answers from the old source are rejected (`kind: 'stale'`). Only a switch to another source clears the poller's `history`/`kept` state and the server's `staticRaw`: the same source coming back keeps them. While nothing answers, every retry chooses again, so a game started later is found. It keeps `FrmSocket`/`FrmGate` off whenever `mod` is active. Under `--demo`, mod probing is off (`enableMod: false`).
- `src/contract.js`: machine-readable schema (`CONTRACT`) and pure validator (`checkAnswer`) for all 28 FRM/mod endpoints Satiscope reads (`docs/data-contract.md`). Used by tests, not live polling.
- `src/compare.js`: `npm start -- --compare`, the mod against FRM for the contract's fields (`docs/satiscope-mod.md`, "Comparing with FRM"). Reads each through its own `FrmSource` of the `LiveSource`, so FRM stays one request at a time.
- `src/source.js`: `FrmSource`, shape check, per-endpoint health (`status.sources`), quarantine and serialized request queue (`#inTurn`) used underneath `LiveSource` and `ServerFeed`. Shape check per endpoint (a list of objects, `getSessionInfo` may be one object). Every HTTP request runs one at a time (a queue in `fetch`, with or without push; under it one queue per FRM address in `fetchEndpoint`, `src/frm.js`, which the server feed and the FRM probe share); a request is never cancelled while it waits. The poller asks one by one and counts the live source as away after 2 requests in a row without an answer. `src/blame.js` `blameEndpoint`: when a poll's data makes processing throw (the poller emits `process-error` instead of dying), core.js reruns the pure steps without each endpoint, quarantines the culprit for 10 min (or until the source comes back) and processes the poll without it.
- `src/poller.js`: polls endpoints, non-overlapping cycles, exponential backoff when offline, short history.
  Live (off by default since the 2026-12-22 FRM crash, issue 337: `push: true` in the config or `--push` turns it on, `--no-push` forces it off; polling stays at `interval`, 10 s, with no faster catch-up): `src/frmsocket.js` `FrmSocket` subscribes on `ws://<FRM host>/` (array form only;
  FRM's single-string unsubscribe indexes its map unchecked) and turns each burst of pushed endpoints into a snapshot
  (`via: 'push'`, data through `FrmSource.accept`, same shape check and quarantine). FRM pushes on a timer, not on
  change: `uWS.PushCycle` in GameUserSettings.ini (default 5 s, read each cycle; setup `--frm-push` is now a no-op and the installer task `frmpush` is gone,
  `withFrmPushCycle` in deps.js stays unused until a fixed FRM is released). HTTP polling runs only while pushes
  stop for `staleMs` (15 s). Endpoints FRM does not push (measured: `getSessionInfo`) are fetched at `interval` and
  merged (`#topUp`, logged once). Older snapshots keep only what `analyze` reads (`compactSnapshot` in analysis.js: add a field there when analysis starts reading it). History keeps about `interval` between pushed snapshots (the newest replaces the
  last) so analysis streaks and tip poll thresholds keep their meaning; pages get every push. Status `feed`.
  `src/frmgate.js` `FrmGate` (set with `setGate` of `src/frm.js` by core.js whenever the socket exists): FRM crashed in uWS
  `AsyncSocket::cork()` answering an HTTP request while its push loop ran (game log 2026-12-07; an earlier crash was in
  `PushUpdatedData`). While the socket is live every FRM HTTP request (poller top-up, `/api/static` layers) runs one at
  a time and only in the gap right after a push burst (`windowMs` 250); with no live socket nothing waits. Never add an
  FRM request that bypasses `source.fetch`, and never query FRM beside the companion while the game runs (its crashes
  take the game down). `--no-push` avoids the push side entirely.
  **Live from our mod** (on by itself while the mod is the source and lists `getChanges`; never with FRM):
  `src/modfeed.js` `ModFeed` long-polls `/getChanges` with its own request, outside the queue that would block behind
  a waiting one. The poller reads only the named endpoints and lays them over the last snapshot (`via: 'push'`, so
  history spacing stays). Whole snapshots are at least 1 s apart, and 30 times their own processing time, so a large
  factory costs little. Trains, players and vehicles also go out on their own every 0.5 s (`move`); a slower snapshot takes
  the newest answer for them, never its own older one. The server drops
  its cached figures for changed fluids, inventory and progression and tells pages (`changed`, `endpointsChanged`);
  changed static layers are reloaded at most every 30 s. Tested against a stand-in (`test/helpers/fakemod.js`,
  `test/live.test.js`), not yet against the game.
  An endpoint or map layer that answers HTTP 503 or "not ready" (right after a world loads) is asked again with a
  growing delay, through the same queue, until it answers.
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
  A factory a friend shares is a picked world too, named `shared:<id>` (`src/friendworld.js`, `server-sharing-plugins.md`);
  its pick is never saved. Demo: `createDemoWorlds`; its server and joined-game entries are placeholders. e2e `worlds.spec.js` has its own
  companion (port 8192), since the shown world is server state.
- `src/backups.js`: local save backups. `SaveBackups` copies the newest save of each of the 3 most recently played
  worlds (`saveFiles` in `src/save.js`, so `ServerManager*.sav` is skipped) to
  `<dir>/<save name>/<YYYYMMDD-HHMMSS>-<file>.sav`
  (temp name, then rename; the copy keeps the save's mtime), at startup and every `intervalMin`, only when file, mtime
  or
  size differ from the newest copy. Trims each folder to `keep`, deleting only its own copies (a copy made before a restore has a `<copy>.keep` file and its own limit of 10), and refuses a backups
  folder inside the save folder. Only reads the game's save folder during backup; `restore()` (and `POST /api/backups/restore`, same guard as settings) refuses while the game runs, copies the current save into the backups folder before overwriting, and writes only a copy with the original name (never deleting in the save folder). Config key `backups`
  (`BACKUP_DEFAULTS`: enabled, intervalMin 30, keep 20, dir null = `USER_DIR/backups`); `enabled`, `intervalMin` and
  `keep`
  change live through `POST /api/settings` (`dir` only in the file). `DemoBackups` is the in-memory stand-in under
  `--demo`.
- `src/savesource.js` (FRM adapter step 2): the save as a data source. `frmFromSave(save, book)` answers the FRM
  endpoints (`getFactory`, `getExtractor`, `getGenerators`, `getStorageInv`, `getSwitches`, `getElevators`,
  `getTrainStation`, `getTrains`, `getPlayer`, `getProdStats`, `getSessionInfo`) in FRM's shapes from `src/savefacts.js`
  (per machine recipe, clock, productivity over the last measured window, inventories; storage stacks; switches;
  elevator floor names; station names), so `server.js` `#applySave` runs the live pipeline (liveLayers, areasOf, stock,
  analyze, healthOf) on it. Rates: full rate at the clock × productivity, an estimate; generators count fuel and water
  burned; raw resources are left out of `getProdStats` while any extractor's rate is unknown. Machines without power carry `NoPower`
  (`src/powercause.js`: no wire, a power switch that is off, or a circuit nothing feeds). `getPower` comes from the save's
  circuits (joined across closed switches): capacity from the generators and Alien Power Augmenters (with their boost, which
  the save does not hold: 10% of the grid each, 30% while burning Matrix), consumption as drawn at the save, batteries
  from their store, max consumption from each building's full draw. No fuse state, train
  speeds (trains carry `saved`, drawn as parked), tips, alerts, history or doctor from a save. `src/recipes.js`
  `RecipeBook`: recipe rates, item and building names, stack sizes, generator burn, read at runtime from the installed
  game's `CommunityResources/Docs/en-US.json` (UTF-16, found via `deps.js` `findGameDirs`; nothing committed), plus
  rates learned from live FRM data (`learn`, `learnLayers`: modded recipes, and each extractor's 100% rate by id, since
  a save has no node purity). `save.js` `readNewestSave` parses once per file and mtime for layers, wires and facts, in a worker (`saveworker.js`) so the server never stalls.
- `src/modinstall.js`: puts our own game mod into the Steam and Epic installs and takes it out (watcher, companion, setup, uninstaller). Out as soon as an update is waiting; `src/modfetch.js` downloads a newer signed mod (only one signed with our key). See docs/satiscope-mod.md.
  Rules and reasons in `docs/satiscope-mod.md`, Automatic install. Never loosen them: a wrong mod stops the game from starting.
- **Linux and Steam Deck (2.0, not tried on a real one):** `userDir` follows XDG, `steamLibraryDirs` knows the usual
  and Flatpak Steam, `defaultSaveDir` reads the Proton prefix, and `src/game.js` finds the game in `/proc`, starts it
  with `xdg-open` and can quit it. Autostart is an XDG entry (`src/loginentry.js`; Desktop Mode only, not the Deck's
  Game Mode). The AppImage is in `docs/architecture/desktop.md`. Our mod: the systemd user service of
  `src/guardservice.js` runs `src/modguard.js`, which alone puts it in; it also runs in Game Mode (see
  `docs/satiscope-mod.md`, Linux and Steam Deck; untried under Proton). Still Windows only too:
  alerts' toasts, stored tokens, updating and the installer's setup step (so no world map image by itself). Tests:
  `test/linux.test.js`, `test/loginentry.test.js`, `test/guardservice.test.js`.
- `src/geometry.js`: FRM responses to 2D map layers (machines also carry z, circuit, MW, inputs and outputs).
  `src/save.js` builds the same shapes from a `.sav`
  (newest world save; skips `ServerManager*.sav`, falls back to the next of the newest 3 if one fails to parse).
- `src/laststate.js`: last known state. `CompanionServer` writes `live` + `health` to `USER_DIR/last-state.json` (at
  most every 20 s, and once when FRM goes away); `loadCached()` (called by `core.js`) reads it at start so the app shows
  the last known factory before or without the game (`status.last`, header "Last known state, <time>"). A save only
  replaces it when the save is more than a minute newer. Not under `--demo`. The file also carries `memory` (doctor
  first-seen times, storage watch, Sink rate, vehicle trips), restored on a world's first complete poll so a restart
  does not start the waiting over. Resource nodes and collectibles, which a save lists none of, are kept per world in
  `last-states/*.static.json` and merged into save layers. A shown save gets the world's last Doctor and Sink figures
  (`asOf`). Settings > Cache (`POST /api/cache/clear`) deletes all of this and nothing else. Poll interval is 10 s by default (with push, FRM's push cycle sets the pace); offline
  probing retries every 2-10 s, so a loading world shows up within seconds.
- `src/game.js`: game process check (`tasklist`, on Linux `/proc`) and launcher URL (Steam `steam://rungameid/526870`, Epic manifest
  `AppName`); the server looks every 10 s while FRM is unreachable (`status.game`) and `POST /api/game/launch` starts it
  (the banner's Play Satisfactory button, only when the game is not running at all).
- `src/server.js`: static pages plus `/api/static`, `/api/live`, `/api/status`, `/api/tips`, `/api/alerts`,
  `/api/settings`, `/api/history`, `/api/history/info`, `/api/backups` (list of copies, options, folder),
  `POST /api/backups/now`, `POST /api/backups/restore` (same guard as settings),
  `/api/refresh` (reload layers now; the map's Refresh button), `/api/events` (SSE;
  `?only=alerts,status` limits the events).
  `/api/static` is stale-while-revalidate (60 s TTL, the map asks every minute): loaded at startup (`warm`), an expired
  copy is served at once while a
  fresh one loads, then SSE `static` tells open maps to refetch. Layers from a save reload as soon as FRM is back.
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
- `src/icons.js` `IconStore`: item icons cached in `USER_DIR/assets/icons` and served at `/api/icon/<name|class>`. On a cache miss, queues one background job at a time (non-blocking, atomic temp+rename, 10 min miss backoff): reads FRM's local `Icons` folder on disk when there is one (read-only, never an FRM request), else fetches from the Satisfactory wiki (`satisfactory.wiki.gg`, generic `User-Agent`, URL built strictly from the item's `RecipeBook` display name after `CLASS` validation); web `itemicon.jsx` `ItemIcon` shows one before an item name and nothing when there is none. Item search: Resources page, `whereItem` in `src/resources.js` (`/api/resources?where=`), Show on map through `#/map?show=ids:<id,...>`.
- `src/demo.js`: `--demo` fetchFn for Poller and CompanionServer. Answers the fast endpoints from `test/fixtures`
  (session name "Demo world") and draws the static layers (belts, rails, power lines, poles) from the recorded
  positions. No save fallback. Imported only under `--demo`, since packaged builds leave out `test/`.
- `e2e/` + `playwright.config.js`: browser tests on the demo data (map loads, layers toggle and persist, clicking a
  machine selects it). `PLAYWRIGHT_CHROMIUM` points them at a Chromium outside Playwright.
