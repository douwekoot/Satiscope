# Client API

The companion core (`src/core.js`, started by `src/index.js`) has no UI of its own. The Electron window, the browser
page, the tray and any other client (a phone on the same machine's tunnel, a script) read the same local HTTP API.
Run the core alone with `npm start -- --headless` (no per-poll console summary, no `--open`, no window).

## Basics

- Base URL: `http://127.0.0.1:<port>` (default port 8091, config key `port`, flag `--port`). The server binds to
  `127.0.0.1` only, never `0.0.0.0`.
- Requests whose `Host` header is not `127.0.0.1:<port>` or `localhost:<port>` get `403` (DNS rebinding guard).
- Everything is JSON unless noted. Some refusals are plain text: the `Host` check, a `405` for another method, and the `403` of settings, backups, board and update. `GET` is the only method except these writes: `POST /api/settings`,
  `/api/backups/{now,restore}`, `/api/repair`, `/api/update/{check,install,token}`, `/api/alerts/test`, `/api/areas/edit`, `/api/plans/import`,
  `/api/floors/name`, `/api/board`, `/api/plugins`, `/api/plugins/<id>[/restart]`, `/api/worlds/{view,edit,delete,folder}`, `/api/server/*`, `/api/game/{launch,quit}`, `/api/share/*`, `/api/system/cloudflared/*` and `/api/stop` (when the companion has a stop handler).
- No authentication: reaching the port means being on this machine. The FRM token is never part of any response.
- The data is a snapshot of the last poll (default every 30 s). Offline: `status.online` is false and the data
  falls back to the newest save (`status.save`): `live` then holds the save's machines (recipe, clock, productivity
  over the last measured window), storage contents, switches, elevator floors and stations, with areas and floors, and
  `health.items` holds estimated rates; train speeds, fuse state, tips, alerts and `live.doctor` stay live-only.
  Power figures (`health.power`, machine `circuit`, `mw`, `maxMw`) are what the game had when it saved.

## Share port

Sharing with friends (`docs/sharing.md`) adds one listener per shared world on `127.0.0.1`, from port 8092 up (config key `share`, option `port`). They are off at every start. Its `Host` header must equal the address the host set. Every route except `/join`, `/share/join.js` and `POST /share/redeem` needs the cookie `__Host-sc_share`, which is `HttpOnly; Secure; SameSite=Strict` and lasts until the link expires.

Routes on the share port:

- Open to anyone with the link: `GET /join` (the redeem page), `GET /share/join.js`, and `POST /share/redeem` (JSON `{t}` from the link's fragment; same origin; sets the cookie).
- `POST /share/redeem` answers `{ok, name, scope}`, only `{ok}` and no cookie for the link for everyone, or `403` for a link that is unknown, expired or not opened in time. With the link directory on, `409` when the link is open on three devices.
- `GET /share/me`: `{name, scope, world, shared}`, plus `general: true` without a friend session.
- Without a session cookie every friend route answers as a guest (name Guest, scope from the host's choice). A cookie that no longer matches gets `401`, and loading `/` drops it.
- Read from the world of that port, same paths as the main port: `/api/status`, `/api/live`, `/api/static`, `/api/doctor`, `/api/alerts`, `/api/tips`, `/api/forecast`, `/api/resources`, `/api/history`, `/api/history/info`, `/api/events` (SSE; `only=` takes `live,status,static,alerts,tips,board`; not through a Cloudflare quick tunnel). They differ from the main port in places: `/api/status` adds `shared: true`, has no `world`, empties `sources` and `summary`, sets `game` to null and gives `save` as `{time, world}` only; `/api/resources` has no `where` and takes at most 10 `need` and 10 `rate` with names up to 80 characters; `/api/history` covers the last hour when `from` is left out, needs `from` before `to`, and answers an unknown metric with `400`.
- Board: `GET /api/board` for every friend; `POST /api/board` with board access only (`403` otherwise).
- App files: `/`, `/app`, `/app/assets/*`, `/ink.js`, `/assets/*.jpg`, `/assets/res/*.png`.

Anything else is `404`. A wrong `Host` gets `421`. A cookie that no longer matches gets `401`; no cookie means a guest.

Limits: 20 requests per second per session with a burst of 40 (`429`), and separately for the app's files (page, scripts, fonts, small images) 10 per second with a burst of 80, and for the world map images 1 per 5 seconds with a burst of 6; `/api/static` also allows 1 new copy per 10 s with a burst of 3 per session; 150 requests in flight (`503 Busy`); redeem at 10 tries per minute per IP and 120 in all (`429`); 3 devices per link, the oldest is dropped; 3 event streams per session and 100 in all; 19 invites at most, since the link for everyone takes the 20th place in the link service; history at 4 new queries per 10 s for all friends (2 for all guests), ranges up to 31 days (1 day for guests), at most 1000 points; board bodies up to 256 KiB. Guests also share 75 requests in flight, 30 event streams, 1 board write per 5 s with a burst of 10, and a shared bucket per class.

Host routes on the main port. Sharing is per world: `GET /api/share?world=<name>` and the `world` field of every POST name one. Without it, the world on show is meant. A friend's factory or an unknown world gets `409` on a POST. `GET` also returns `world` (null when the shown one can't be shared), `label` and `sharing: [{world, label, offAt, friends, online}]` for every shared world. It returns `{guestAccess, on, via, relayAvailable, relay, port, address, addressFromTunnel, offAt, options, tunnel, discord, invites, directoryError, lastingGuestLink}`. `directoryError` is null, or why the satiscope.app links could not be updated in the link service. `lastingGuestLink` is true when the link for everyone follows this address to the next one. The POST routes take same-Origin JSON only. `via` is `relay` (satiscope.app) or `tunnel`. `relayAvailable` is false in a demo, whose data stays off the relay. `relay` is null for a tunnel, else `{state: off|connecting|on, watchers, sentAt, error}`. Through satiscope.app there is no port, tunnel, `address` or `offAt` to use.

- `POST /api/share/start` and `POST /api/share/stop`. Start with `{tunnel: true}` also starts the tunnel, unless an address was set by hand. Stop always stops it.
- `POST /api/share/address`: `{url}` sets the address (https, or http on a loopback name); `{url: null}` clears it.
- `POST /api/share/invite`: `{name, scope: read|board, days}` returns `{id, link, info}`. `days` is 1 to 30, or 0 for no end date: the invite's `expiresAt` is then null.
- `POST /api/share/link`: `{id}` returns the current link again and opens it for 24 h; `renewed: true` when an old invite needed a new one. The id `everyone` is the link for guests: made at the first call, opened without a session or a cookie, and the plain address when `lastingGuestLink` is false. With `show: true` a link in use is never replaced; `link` is null when it can't be read back. `400` while 20 friend links from an earlier version are in use.
- `POST /api/share/guests`: `{access: read|board}` sets what anyone with the address may do, until sharing stops.
- `POST /api/share/rotate`: `{id}` returns a new link; the old one stops working, and without an end date its open sessions end too. Refused for an expired invite. It takes `everyone` too, while `lastingGuestLink` is true.
- `POST /api/share/revoke`: `{id}`.
- `POST /api/share/options`: any of `via` (`relay`, `tunnel` or null; `400` while sharing is on), `showInventory`, `autoOffHours` (0 to 72), `expiryDays` (1 to 30), `port`. `cloudflared` names a program to run, so it is set in the settings file only and `400` here.
- `POST /api/share/discord`: `{url}` sets the Discord webhook, `{url: null}` removes it. `409` without Discord support, `400` for a bad address.
- `POST /api/share/tunnel`: `{action: start|stop|check}`. `409` when sharing is off or no tunnel program is set up. `tunnel` in `GET /api/share` is `{state: stopped|starting|waiting|running|notfound|error, found, url, message}`. `waiting` means that cloudflared runs but its address doesn't work yet. `url` and `address` stay null until it does.

Factories friends share with you (`src/friendfactories.js`). An item is `{id, name, host, addedAt, state}`; `state` is `open`, `closed` (not shared now), `gone` (the link was removed) or `null` (not checked yet). The POST routes take same-origin JSON.

- `GET /api/friend-factories`: `{items}` with the last known states. `GET /api/friend-factories/status` asks every host first, at most every 10 seconds.
- `POST /api/friend-factories/preview` `{link}`: `{id, host, known, name}`, saves nothing. `400` when it is not a friend link.
- `POST /api/friend-factories/add` `{link}`: the saved item.
- `POST /api/friend-factories/remove` `{id}`: `{items}`. When it is the world on show, the followed world comes back.
- Open one with `POST /api/worlds/view` `{world: "shared:<id>"}`; see Worlds. No answer holds the link or its key.

The system plugin that installs cloudflared (host only, the POST routes take same-Origin JSON):

- `GET /api/system/cloudflared` returns `{id, name, description, supported, installed: {version, size}|null, latest: {version, size}|null, busy: checking|downloading|removing|null, progress: 0..1|null, error, source}`. Poll it about once a second while `busy` is set.
- `POST /api/system/cloudflared/check` `{}` asks GitHub for the newest release and fills `latest`. A failure is in `error`.
- `POST /api/system/cloudflared/install` `{version}` downloads the version `check` returned, after the user confirmed it. It answers at once; `409` for another version or while busy. When `installed` is set, send `{action: check}` to `/api/share/tunnel`.
- `POST /api/system/cloudflared/remove` `{}` stops the tunnel and deletes the installed program.

Board (host routes on the main port and friend routes on the share port; the host app shows the same list through `GET/POST /api/board`):

- `GET /api/board` returns `{world, rev, keys: {name: {rev, value}}}`.
- `POST /api/board` takes `{world, set: {name: {rev, value}}}`. `world` is the one `GET` named, so an edit reaches the board it was made on; without it the write goes to the current world. On the share port another world than the followed one gets `409` with only an `error`. It answers `{rev, keys: {name: {rev}}}` for the written keys. A stale `rev` gets `409` with `keys` holding the current `rev` and `value` of the stale ones only.
- The SSE event `board` holds `{world, rev, keys: {name: rev}}` for the keys just written.
- `503` when the board file could not be read or written (`500` on the share port): nothing was changed, ask again.
- Limits: 200 KB per key, 256 KB per request, 500 tasks, 100 projects (`src/boardlimits.js`). Over a limit gives `400` or `413`.
- Keys: `sc-work-done`, `sc-work-extra`, `sc-work-projects`, `sc-work-user`, `sc-work-phases`.

## Endpoints

| Endpoint                                       | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `GET /api/status`                              | `{ mode, version, feed, source, online, frmOnline, sources, summary, health, save, last, game }`. `feed` is `push` while FRM's WebSocket delivers the data, else `poll`. `source` is the active data source: `mod` (our mod on `127.0.0.1:8093`), `frm`, or `save` (offline, save fallback, or another saved world on show). `mode` is `live` or `demo` (the desktop app offers to close a companion of the wrong kind on its port, through `POST /api/stop`) and `version` the companion's package version. `online` is false while another world than the played one is shown; `frmOnline` says whether FRM answers either way. `game` is `{ running, launcher, starting }` (the game process is running; `launcher` is `steam`, `epic` or null; `starting` is true for up to 15 min after `POST /api/game/launch` until the game process appears, since the launcher may update the game first) while the companion watches for it, else null. `last` is `{ time, world }` while the live layers are the last known state kept from the previous run (`%APPDATA%/Satiscope/last-state.json`, written every 20 s while the game runs and when it closes), else null. `summary` is the terminal text, `health` the compact structured summary (`world`, `paused`, `power {usedMW, capacityMW, peakMW, fuse, circuits}` where `circuits` lists only circuits with a tripped fuse or batteries as `{ id, fuse, batteryPct |null, draining, minutesLeft|null, short, circuits }` (the app's fuse and battery problems), `items`, `short`, `trains`, `storageFull`, ...), `save` is `{ file, time, world, rates }` when the data comes from a save, else null; `rates` is `game` when recipe rates come from the installed game's docs file, `learned` when only from earlier live data. |
| `GET /api/live`                                | Live layers from the last poll: machines (state, power, circuit), generators (`burn` and `waste`: `[[item, perMin now, perMin at full power]]`), storage, trains, stations, players (with `todayMs`, `totalMs`, `since`, `lastSeen` as seen by the companion), `areas`, `stock`, `phases`, `world`, `storageWatchMin`, `doctor` (see Factory doctor). `{}` before the first poll. Large; prefer SSE `live` while connected.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET /api/icon/<item name or class>` | PNG of the game's item icon, or `404`. Cached in `%APPDATA%/Satiscope/assets/icons`; cache misses queue one background job (FRM's local `Icons` folder on disk when there is one, else the Satisfactory wiki) and answer `404` until ready. None under `--demo`. |
| `GET /api/progression` | Space Elevator, HUB milestones, MAM research, alternate recipes, and collectibles (`src/progression.js`). Mod-first (`getProgression`, cached 5 s), else save fallback, else demo data under `--demo`. Host-only (not on the share port). Unknown save fields stay `null`. From the mod, `hub.highestTier` is capped by the Space Elevator phase being delivered and alternates take their product from the game's Docs file. |
| `GET /api/inventory` | Ordered player slots, equipment, and Dimensional Depot (`src/inventory.js`). Mod-first (`getPlayer` + `getCentralStorage`, cached 2 s; Depot rows that hold and take in nothing are left out), else save fallback, else demo data under `--demo`. Host-only (never on the share port; guests get `404`). |
| `GET /api/fluids` | Pipe networks, head-lift/flow problems, buffers, pumps, and fluid balance (`src/fluids.js`). Walks the connection graph once per new raw answer. Mod-first (`getFluids`, cached 5 s), else save fallback, else demo data under `--demo`. Host-only (not on the share port). |
| (the three above) | While another world than the followed one is picked, they answer from that world's newest save (`503` when it has nothing), never from the mod or the followed world. A friend's factory: `404`. |
| `GET /api/live` (additions) | `vehicles`: `[{id, name, type, x, y, route, stops, next, nextName, speed, docking, auto, hasFuel, fuelPct, fuelName, cargo, state, stuckSec, roundTripMs}]` from FRM `getVehicles` and `getDrone`; trucks also `autopilotStatus, driver, airborne, fuelUse` (FRM `FuelConsumption` as is), drones also `home, portId, mode` (FRM flying mode) and `flying`, with fuel taken from the home port (`nofuel` when that port is empty or says Not Enough Fuel while the drone is not flying) (`state`: moving, docked, stuck, nofuel, idle; stuck after 150 s standing still on Autopilot, never for drones; `roundTripMs` is the mean of the last 3 trips). `sink`: `{total, coupons, toNext, percent, perMin, etaMin, dropPct, series}` from `getResourceSink` (`perMin` from the points of the last 10 min). Empty or null when FRM has none. `dronePorts`: `[{id, name, x, y, paired, status, fuelName, fuelAmount, fuelPct, fuelPerMin, inPerMin, outPerMin, roundTripSec, input, output}]` from `getDroneStation` (`status` as FRM words it; rates per minute; `fuelPct` against the item's stack size; inventories are `[{name, amount, max}]`, `max` the stack size). `truckStations`: `[{id, name, x, y, mode, transferring, status, transferRate, maxTransferRate, fuelRate, fuelName, fuelAmount, fuelPct, cargo}]` from `getTruckStation` (`mode` `load` / `unload`, or null while FRM only says Idle or Transferring). |
| `GET /api/static`                              | Slow layers (belts, pipes, rails, hypertubes, power lines, poles, resource nodes, `collectibles`: `{ id, kind, x, y, z }` with kind `slugBlue`/`slugYellow`/`slugPurple`/`mercer`/`somersloop`/`dropPod`, pods also `opened`, `looted`, `need`, `powerMw`). About 1 MB, cached 60 s (stale-while-revalidate). `503` `{error}` when neither FRM nor a save can supply it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /api/refresh`                             | Reload the static layers now. `{ at, fromSave }`; open clients then get SSE `static`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `GET /api/tips?since=<id>`                     | Rule-based tip feed (newest last): `[{ id, time, text, severity, topic }]`, only entries with `id > since`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /api/alerts`                              | Recent alerts (newest last) as raised by the alert engine: `kind`, `title`, `body`, `target`, `reminder`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `GET /api/settings`                            | `{ alerts, history, forecast, overlay, backups, updates, defaults: { alerts, history, forecast, overlay, backups, updates }, saved }`. `overlay` is `{ enabled, hotkey, corner (tl/tr/bl/br), monitor (cursor/primary), size 160-600 px, opacity 30-100, viewM 100-8000 m, shape (round/square), clickThrough, turn }`. `saved` is true when changes are written to a settings file (false under `--demo`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `POST /api/settings`                           | Change settings; see below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /api/history`                             | Saved metrics over time; see below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `GET /api/history/sessions` | Play sessions; see below. |
| `GET /api/history/items?item&from&to&step` | One item's made and used per minute: `{ item, from, to, stepSeconds, t, made, used }`. Stored every 5 minutes, so `step` is at least 300. `from` defaults to a day ago. Not on the share port. |
| `GET /api/history/recap?from&to&compare` | What changed from `from` to `to`; see below. Not on the share port. |
| `GET /api/history/info`                        | What the history holds; see below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET /api/forecast`                            | Rule-based power and battery outlook; see Forecast below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `GET /api/resources`                           | Item flows and stock per world, area and floor, and the shortfall check; see Resources below. |
| `GET /api/flow`                                | The factory simulator's prediction for the newest save: machine speeds, belt flows and causes; see Predicted speed below. |
| `GET /api/doctor`                              | Factory doctor diagnoses (the same as `live.doctor`); see Factory doctor below. `503` before the first live poll.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /api/backups`                             | Save backups: the options plus `dir`, `problem` (why backups can't run, else null), `lastRun` and `items` (`[{ save, file, time, size }]`); see below. Without backups in the companion: `{ enabled: false, items: [], problem }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `GET /api/update`                              | Update state: `{ current, stage, channel, available, latest: { version, notes, url, size, published } or null, checkedAt, error, busy ('checking' / 'downloading' / 'installing' / null), tokenSet, canInstall }`. `503` under `--demo`. SSE event `update` carries the same body.                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST /api/update/check`, `/install`, `/token` | Same guard as settings. Each answers the update state; `503` when updates are not available. `check` looks now; `install` downloads, verifies the SHA-256 (and the signer, when the app is signed) and runs the installer silently (installed app only, `409` otherwise); `token` takes `{ token: string or null }` (a read-only GitHub token, stored encrypted, never returned). Options are the `updates` block of `POST /api/settings` (`enabled`, `auto`, `checkHours`, `channel` as `stable`, `beta` or `alpha`; `repo` is set in the config file only and `400` here).                                                                                                                                                                                                                                                                                                        |
| `POST /api/game/quit`                          | Force-quits the running Satisfactory processes (`FactoryGame*-Win64-Shipping.exe`, with children). Same guard as `POST /api/settings`; `409` when the game is not running. Answers `{stopped: true}`. The rail's "Quit Satisfactory" button, no confirmation. |
| `POST /api/alerts/test`                        | Body `{ delaySec }` (0 to 30). Answers `{ sending: true, delaySec }`. After the delay, sends a made-up alert (`kind: 'test'`, `test: true`) through the normal `alerts` SSE event, so the desktop toast and the app's notification can be tried. Same guard as `POST /api/settings`. Settings, Alerts, Send a test alert. |
| `POST /api/areas/edit`                         | Body `{ x, y, name?, box?, reset? }` in cm. Your own name and/or box for the factory area at `x, y` (its centre, or the anchor of an earlier edit, which it replaces); machines inside the box count as that area. `reset: true` removes the edit. Saved per world in the settings file as `areaEdits`; areas are worked out again at once (SSE `live`). Answers `{ edits }`. Edited areas carry `edited: { x, y, name, box }`. Same guard as `POST /api/settings`. |
| `POST /api/plans/import`                       | Body `{ text }`: the text of a Satisfactory Tools `.sft` export, or `{ plans }`: the `source` of an earlier answer. Answers `{ plans, source, live }` (`source`: the plans as read, small enough to keep); each plan has `name`, `targets` (`item`, `name`, `perMin`, `made`, `net`, `gap`, `state` met/short/missing), `inputs`, `alternates`, `otherTargets` (targets without a fixed rate), `met`. Nothing is stored. Same guard as `POST /api/settings`. |
| `POST /api/stop`                               | Stops this companion (answers `{stopping: true}` first). Same guard as `POST /api/settings`. The desktop app uses it to close a companion of the wrong kind (demo vs live) on its port after asking. Without an `onStop` handler it answers `405`. |
| `POST /api/game/launch`                        | Starts Satisfactory through its launcher (Steam or Epic URL). Same guard as `POST /api/settings`; `409` when the game is already running, `404` when it is not installed. Answers `{ started }`. The app's "Play Satisfactory" button.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /api/cache/clear` | Forget the saved game data: last states and map caches. Same guard as `POST /api/settings`, empty JSON object as body. History, tasks, settings and backups are kept. Answers `{cleared: true}`. Under `--demo` it does nothing. |
| `POST /api/backups/now`                        | Back up the changed saves now; see below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `POST /api/backups/restore`                    | Restore one backup copy into the game's save folder; see below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /api/repair`                              | Save repair: `{ saves: [{ id, name, time }], problem }`; with `?save=<id>`, `{ hub, players: [{ id, x, y, z, items: { total, top } }] }`, positions in metres. |
| `POST /api/repair`                             | `{ save, player, action }`: writes a copy with that player on the HUB (`action` `move`, the default; answers `{ name, to }`) or without them (`remove`; `{ name }`). Same guard as settings; `409` while the game runs, when the save cannot be rewritten exactly, or when a removal would leave a reference behind. |
| `POST /api/floors/name`                        | Name a floor of a factory: `{ x, y, z, name }` in cm, where the floor sits now (`live.areas[].levels[]` has `x`, `y` and `z0` m; send `z0 * 100`). An empty name resets it. Answers `{ names }`. Saved per world in the settings file (key `floorNames`; memory only under `--demo`); same guard as settings. |
| `GET /api/events`                              | Server-sent events; see below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Pages (`/`, `/app`) and their assets are served by the same server and are not part of the
data API.

## Worlds

A world is a save's session name. `status.world` (absent when the companion runs without world switching) is
`{ shown, followed, playing, source, pick, away, owner, from, time, switchedFrom, switchedAt, playingProblems, list, friend }`:

- `shown` is the world every other endpoint answers about; `followed` is the one the companion polls and records;
  `playing` is the loaded one (null while the game is closed or not known yet), with `source` `live`, `save` or `wait`.
- `pick` is the world you chose, null while following the game. `away` is true while `shown` differs from `followed`:
  then `status.online` is false, `/api/live`, `/api/static` and `/api/doctor` answer about `shown`, `/api/tips` is empty
  (the `tips` event on connect is an empty list, and no new tips are sent until the followed world is shown again, when the whole feed is sent; friends on the share port keep getting them) and `/api/forecast` is `404`.
- `from` is `live`, `last` (last live state) or `save`, with `time` (null when live).
- `list` is `[{ name, label, time, playSeconds, modded, kind, placeholder, hidden }]`. `kind` is `local`, `server`,
  `joined` or `shared`. A `shared` one also has `state` as in Friend factories, and `GET /api/worlds` leaves it out.
- `friend` is null, or `{ id, scope, state }` while a friend's factory is shown. `scope` is `read` or `board`.
- `owner` is the world that data from before worlds belongs to. Clients that keep their own per-world data should keep
  the owner's under their old keys.
- Alerts carry `world`; while away their title starts with its name.

### A friend's factory

Its world name is `shared:<id>`. The companion asks the friend's share port and answers with that data, so the pages work
as for any world. `from` is `live`, `last` or `save`, by what the friend's companion shows; it is `last` when the friend
no longer answers, with the time of the last data.

- `POST /api/worlds/view` fails with `409 { error }` when the factory cannot be shown. The sentence is meant for the
  person, and the world on show stays. The pick is not saved: a restart starts on your own world.
- `/api/status`, `/api/live`, `/api/static`, `/api/doctor` and `/api/resources` answer from the friend's data. Plugin
  problems of the friend are left out.
- `/api/history`, `/api/history/info`, `/api/forecast` and `/api/board` are passed on. The host decides whether a board
  change is allowed.
- `/api/refresh` asks the friend at once.
- `POST /api/areas/edit`, `/api/floors/name`, `/api/worlds/edit` and `/api/worlds/delete` give `409`.
- `/api/history/sessions`, `/api/history/recap`, `/api/flow` and `/api/suggest` give `404`.
- While a page listens to `/api/events`, `live` and `status` come every 3 s, the board every 9 s and the layers every
  60 s. Friends of this companion never get any of it.

`GET /api/worlds` answers the list again, each with `from` (`{ kind, time }` or null), `historyDays`, `backups` and `tasks` (your own tasks on its Work board, or null).

Writes (same guard as `POST /api/settings`), each answering the new `status.world`, `409 { error }` when refused:

| Endpoint                  | Body                                | What it does                                                                                           |
|---------------------------|-------------------------------------|--------------------------------------------------------------------------------------------------------|
| `POST /api/worlds/view`   | `{ world }`                         | Show a world; `null` follows the game.                                                                 |
| `POST /api/worlds/edit`   | `{ world, label?, hidden? }`        | Your name for it (empty = the save's), or hide it from switchers.                                      |
| `POST /api/worlds/delete` | `{ world }`                         | Delete its history, last state, Work board, play times and area and floor names. Refused for the played world. Saves are kept. |
| `POST /api/worlds/folder` | `{ dir }`                           | Use another save folder; refused when it holds no world saves.                                         |

## Plugins

Folders in the plugin folder that add problems, alert rules, alert delivery, tip rules or pages (docs/plugins.md). `GET /api/live` carries their problems as `plugins`: `{ heard: [<plugin id>], problems: [{ key, plugin, name, title, where, loss, body, machines }] }`, where `heard` lists the plugins that have answered. Writes use the same guard as `POST /api/settings`.

| Request | Answers |
|---|---|
| `GET /api/plugins` | `{ dir, checkList, listCheckedAt, listError, plugins: [{ id, name, version, description, author, license, homepage, state, error, errors, permissions, granted, page, core, settings, badge }] }`. `state` is `off`, `needs-approval`, `starting`, `running`, `failed` or `broken`; `badge` is `verified` or `uncurated`. |
| `POST /api/plugins` | Body `{ checkList }`: fetch the curated list from GitHub (once a day), or not. Answers the same as `GET`. |
| `POST /api/plugins/<id>` | Body `{ enabled?, granted?, settings? }`. Turning on needs `granted` to cover every permission (`409` otherwise). Answers the same as `GET`; `400` for a bad value, `404` for an unknown plugin. |
| `POST /api/plugins/<id>/restart` | Starts a failed plugin again and answers the same as `GET`; `409` when it is not on. |
| `GET /plugins/<id>/<file>` | A file of the plugin's page folder while the plugin is on, served sandboxed. `/plugins/sdk.js` and `/plugins/sdk.css` are the page SDK. |
## Server-sent events: `GET /api/events`

`text/event-stream`. Optional `?only=alerts,status` limits the events (the desktop app listens with
`?only=alerts`). On connect the server sends `status` and `tips` (the whole feed) at once.

| Event    | Data                                          | When                                               |
|----------|-----------------------------------------------|----------------------------------------------------|
| `status` | same as `GET /api/status`                     | status changes, including online or game state, and after each poll |
| `live`   | same as `GET /api/live`                       | after each poll or when live data is recomputed (large) |
| `tips`   | array of new tips (the whole feed on connect and after viewing another world; skip ids you have) | tips raised by a poll                              |
| `alerts` | array of alerts                                | the alert engine raised or reminded an alert, or a test alert was sent |
| `static` | `{ at }`                                      | new static layers are ready; refetch `/api/static` |
| `move`   | `{ trains, vehicles, players }`: ids (players: names) with `x`, `y` in cm and speed | between two `live` events while our mod is the source; the next `live` replaces it. Host pages only |
| `changed` | `{ endpoints }`: FRM names out of `getFluids`, `getCentralStorage`, `getPlayer`, `getProgression` | our mod changed them; refetch the page's own endpoint now. At most once a second. Host pages only |
| `board`  | `{ world, rev }`                              | the Work board was changed                          |
| `update` | same as `GET /api/update`                     | update state changed                               |
| `settings` | `{ overlay }`                               | the overlay options changed (the desktop app moves and shows its overlay window) |
| `server` | same as `GET /api/server` (also on connect)   | after each poll of the dedicated server, and while an action runs |
| `plugins` | same as `GET /api/plugins` | a plugin changed state, was turned on or off, or the curated list loaded |

A comment line (`: connected`) is sent first so the headers go out at once.

## Announcements: `/api/announcements`

`GET` answers `{enabled, news}`. `news` is the first announcement you have not closed, or `null`:
`{id, title, text, image, link: {label, url}}` (`image` and `link` may be `null`). `POST` with `{"close": "<id>"}` or
`{"enabled": false}` (same guard as settings). Not available under `--demo`.

## Dedicated server: `/api/server`

Your Satisfactory dedicated server, through its HTTPS API (`src/serverwatch.js`, `src/dedicated.js`). The server token is
stored encrypted for your Windows user and is never part of any answer. Like every endpoint here these have no
authentication of their own: the Origin check stops other web pages, but any program running on this PC can call them,
including load and restart.

| Request                      | Answers                                                                                       |
|------------------------------|-----------------------------------------------------------------------------------------------|
| `GET /api/server`            | `configured`, `address`, `reach` (`none`, `checking`, `ok`, `slow`, `off`, `loading`, `restarting`, `blocked`), `problem`, `state`, `options`, `saves`, `backup`, `alerts`, `autoRestart`, `waiting`, `op`, `away`, `notice`, `lastAutosave`, `nextAutosave`, `build`, `modded`, `segments` (24 h), `spark`, `activity`, `factory`, `frm`, `canInstallFrm`, `updatedAt`, `lastAnswer` |
| `GET /api/server/history?range=3h\|24h\|7d` | `range`, `from`, `to`, `points` `[{ t, tick, players }]`, `slowAt`, `segments`, `minutes`, `weeks` `[{ start, bytes, machines, tick, slowMin }]` |
| `GET /api/server/factory`    | Counts and items from the server's newest save; asking starts a download when that save is new |
| `GET /api/server/local`      | Worlds on this PC that can be uploaded                                                        |

`POST /api/server/<action>` uses the same guard as the settings and answers `{ result, server }` (`probe` answers its own object):

| Action            | Body                                              | Does                                                                 |
|-------------------|---------------------------------------------------|----------------------------------------------------------------------|
| `probe`           | `{ host, port }`                                  | TLS handshake only; answers `{ host, port, fingerprint }`           |
| `connect`         | `{ host, port, fingerprint, token }`              | Checks the token (it needs admin rights) and stores the connection   |
| `remove`          | `{}`                                              | Deletes the token and the server history                             |
| `settings`        | `{ autoRestart?, backup?, alerts? }`              | Satiscope's own server settings                                      |
| `options`         | `{ autosaveSec?, autosaveOnLeave?, autoPause? }`  | Changes options on the server                                        |
| `save`            | `{}`                                              | Saves the world on the server                                        |
| `load`            | `{ key, saveFirst, players, confirm: true }`      | Loads a save from `saves`                                           |
| `upload`          | `{ world \| copy, load?, saveFirst?, players?, confirm? }`    | Uploads a save from this PC under an unused name; `load` needs the confirmation |
| `restart`         | `{ when: "now" \| "empty", players?, confirm: true }` | Saves, then shuts the server down; needs `autoRestart`          |
| `cancel-restart`  | `{}`                                              | Drops a planned restart                                              |
| `autoload`        | `{ key }`                                         | That save's world loads when the server starts                       |
| `keep`            | `{ key }`                                         | Copies a server save to this PC; that copy is never rotated out      |
| `backup`          | `{}`                                              | Copies the newest save of the running world now                      |
| `folder`          | `{}`                                              | Opens the folder with the copies (Windows)                           |
| `frm-install`     | `{}`                                              | Opens Satisfactory Mod Manager on the FRM mod (Windows)              |
| `refresh`         | `{}`                                              | Polls now                                                            |

`players` is the count the person saw: when it differs from the server's, nothing happens (`409`). Only one action runs
at a time. Errors are `{ error, code }`: `400` bad input, `404` unknown action or save, `409` refused, `502` the server did not
answer or refused.

## Settings: `POST /api/settings`

Same-Origin JSON only: `Content-Type: application/json` and an `Origin` of `http://127.0.0.1:<port>` or
`http://localhost:<port>`; anything else is `403`. Body up to 16 KB. Send at least one of `alerts`, `history`, `forecast`, `overlay`, `backups` and `updates` (`400` otherwise); known keys
only, unknown keys are ignored, a bad value rejects the whole post with `400 { error }` and applies nothing.
Answers with the same body as `GET /api/settings`. The changes apply at once and are saved (all keys of the block)
to the settings file in use. If saving fails the answer is `500` with `error` and the changes stay applied until
restart.

```json
{ "alerts": { "fuse": false, "quietHours": "23:00-07:00" }, "history": { "retentionDays": 14 } }
```

`alerts` keys: `enabled`, `fuse`, `batteryLow`, `batteryEmpty`, `derailed`, `storageFull` (booleans),
`batteryMinutes` (1-120), `remindMin` (0-1440), `quietHours` (`"HH:MM-HH:MM"` or null). See `src/alerts.js`.

`history` keys:

| Key             | Default | Range                | Meaning                                                                                                       |
|-----------------|---------|----------------------|---------------------------------------------------------------------------------------------------------------|
| `enabled`       | true    | boolean              | Record samples.                                                                                               |
| `retentionDays` | 30      | whole number 0-3650  | Keep this many days; older rows are deleted on every write. `0` turns history off and deletes what is stored. |
| `deleteStored`  |         | `true`               | Not an option: with `enabled: false`, also deletes the stored history of every world.                         |
| `sampleSeconds` | 60      | whole number 10-3600 | At most one sample per this many seconds.                                                                     |

`forecast` keys (see Forecast below):

| Key            | Default | Range                                        | Meaning                                           |
|----------------|---------|----------------------------------------------|---------------------------------------------------|
| `windowMin`    | 60      | whole number 10-1440                         | Minutes of history the trend is fitted over.      |
| `watchMinutes` | 240     | whole number 1-10080                         | Level `watch` when the limit is closer than this. |
| `warnMinutes`  | 60      | whole number 1-10080, at most `watchMinutes` | Level `warn` when the limit is closer than this.  |

`backups` keys:

| Key           | Default | Range               | Meaning                                                                             |
|---------------|---------|---------------------|-------------------------------------------------------------------------------------|
| `enabled`     | true    | boolean             | Back up at startup and every `intervalMin`.                                         |
| `intervalMin` | 30      | whole number 5-1440 | Minutes between checks. Only saves that changed since their newest copy are copied. |
| `keep`        | 20      | whole number 1-500  | Copies kept per save; older copies are deleted.                                     |

The backups folder (`dir`, default `%APPDATA%\Satiscope\backups`) is set only in the settings file.

`409` when the companion has no alert engine, history store, backups or updater (for example `node:sqlite` is missing, or
`--once`).

`live.doctor.asOf` and `live.sink.asOf` (ms) mark figures carried over from an earlier moment, shown with a save or after a restart.

## Backups: `POST /api/backups/now` and `POST /api/backups/restore`

`POST /api/backups/now` uses the same guard as `POST /api/settings`, with an empty JSON object as body. Copies the newest save of each of the 3 most
recently played worlds when it changed since its newest copy. Answers with `{ made, unchanged }` plus the body of
`GET /api/backups`. `409 { error }` when backups can't run (no save folder, a folder inside the save folder) or found
no saves; `500` when a copy failed.

`POST /api/backups/restore` uses the same guard as `POST /api/settings`, with `{ save, file }` from `GET /api/backups` `items`. Refused (`409 { error }`) while the game is running or when backups can't run; `400` on invalid `save`/`file`; `404` when the backup is missing. Before overwriting an existing save in the game's save folder, it copies the current save into the backups folder (such copies are kept apart from `keep`, the newest 10 per world), then writes only a copy with the original filename (never deleting in the save folder). Answers with `{ restored, backedUp }` plus the body of `GET /api/backups`. Under `--demo` it updates only the in-memory list.

## History

The core samples a compact row of metrics at most once per `sampleSeconds` (not while the game is paused) into a
SQLite file, `history.sqlite` in `%APPDATA%\Satiscope` (the project folder when there is no APPDATA). It uses the
built-in `node:sqlite` module (Node 22.13 or later). Under `--demo` the store is in memory and seeded with three
days of plausible data. Config:

```json
"history": { "enabled": true, "retentionDays": 30, "sampleSeconds": 60 }
```

### `GET /api/history?from&to&step&metrics`

| Parameter | Default         | Meaning                                                                             |
|-----------|-----------------|-------------------------------------------------------------------------------------|
| `from`    | `to` minus 24 h | Start, ms since epoch or an ISO date.                                               |
| `to`      | now             | End, same format.                                                                   |
| `step`    | `sampleSeconds` | Bucket size in seconds. Raised automatically so the answer has at most 2000 points. |
| `metrics` | all             | Comma-separated metric names.                                                       |

Answer, columnar (`t[i]` goes with `series.<name>[i]`; `t` is the bucket start in ms; `null` = no value in that bucket):

```json
{ "from": 1790000000000, "to": 1790086400000, "stepSeconds": 60,
  "t": [1790000040000, 1790000100000],
  "series": { "powerUsedMW": [412.5, 418.0], "topItem": ["Iron Plate", "Iron Plate"] } }
```

Buckets are averaged, except the incident counters (`fuseTripped`, `trainsDerailed`, `trainsStuck`) which take the
maximum so a short blip stays visible. `topItem` and `topItemNetPerMin` come from the sample in the bucket with the
largest absolute net rate. Empty buckets are left out (gaps mean the game was off or paused).
`400 { error }` for an unknown metric, a bad time, `from > to` or a bad step; `503` when there is no history store.

Metrics:

| Metric                                                                                                         | Meaning                                                                                                                           |
|----------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------|
| `powerUsedMW`, `powerCapacityMW`                                                                               | Total consumed and capacity over all circuits.                                                                                    |
| `powerMaxMW`                                                                                                   | Max consumption over all circuits: what every machine would draw at full speed. Null in samples saved before this metric existed. |
| `batteryPct`                                                                                                   | Battery charge, weighted by capacity; null without batteries.                                                                     |
| `fuseTripped`                                                                                                  | 1 when any circuit's fuse is tripped.                                                                                             |
| `machinesTotal`, `machinesProducing`, `machinesPaused`, `machinesBlocked`, `machinesIdle`, `machinesUnpowered` | Machine counts by state (`blocked` = output backed up).                                                                           |
| `generatorsTotal`                                                                                              | Generators (power plants). Null in samples saved before it existed.                                                               |
| `storageFull`, `storageTotal`                                                                                  | Storages at or above 95 % full, and all storages. `storageTotal` is null in samples saved before it existed.                      |
| `trainsMoving`, `trainsTotal`, `trainsDerailed`, `trainsStuck`                                                 | Train counts. `trainsTotal` is null in samples saved before it existed.                                                           |
| `topItem`, `topItemNetPerMin`                                                                                  | The item with the largest net production (positive) or shortfall (negative) per minute.                                           |

### `GET /api/history/recap?from&to&compare`

`from` (required) and `to` (default now) are ms since epoch. `compare` is `window` (default: the same length of time
before `from`) or `session` (the last play session that ended by `from`). Answers `{ from, to, compare, sessions,
current, previous, days, items }`: `current` and `previous` have the shape of a session below or are null, `days` is
`[{ t, activeMs }]` per local day, `items` is `[{ name, made, used, prevMade, prevUsed }]` per minute (null without
item samples). `503` without a history store, `400` for a bad value.

### `GET /api/history/events?from&to` and `GET /api/history/trains?from&to`

What `src/eventlog.js` recorded for the shown world (default the last 7 days). Kept and pruned like the samples. Not
available on the share port. `400` for a bad range, `503` without a history store.

- `events`: `{t, end, kind, name, delta, ids}`, newest first, at most 1000. `kind` is `built` (`name` the factory,
  `delta` machines added), `removed`, `fuse`, `derailed` or `full`; `end` is null while it goes on.
- `trains`: `visits[]` of `{t, train, name, route, stop, travel, wait, load}` (vehicles and drones too: `train` starts
  with `vehicle:` or `drone:`; drones have `wait` 0 because their data does not show it), oldest first, the newest 20,000
  (`truncated` is true when the range holds more). One per
  station a train left; `route` is the timetable's stations joined by newlines; times are seconds, as fine as the polls.

### `GET /api/history/sessions?limit&gap&from`

Play sessions of the shown world, newest first: runs of samples with no gap longer than `gap` seconds (default 600,
at least 2.5 sample intervals, and under 60 is a `400`; time paused or with the game off is not recorded). `limit` is 1 to 1000 (default 10).
`from` (ms) leaves out sessions that ended before it.
Not available on the share port. `503` without a history store, `400` for a bad value.

```json
{ "gapSeconds": 600,
  "sessions": [ { "id": 1790000000000, "startT": 1790000000000, "endT": 1790007200000, "activeMs": 7260000,
    "sampleCount": 121, "ongoing": false,
    "metrics": { "powerUsedMW": { "start": 400, "end": 455, "min": 390, "max": 470, "avg": 431.2 }, "batteryPct": null },
    "topItem": { "name": "Iron Plate", "netPerMin": 120 },
    "events": [ { "kind": "fuseTripped", "from": 1790003600000, "to": 1790003720000, "max": 1 } ] } ] }
```

`metrics` has every numeric metric below (null when the session holds no value for it). `events` lists the stretches in
which `fuseTripped`, `trainsDerailed` or `trainsStuck` was above 0; `from` and `to` are the first and last such sample.

## Forecast

### `GET /api/resources`

Every item's flow and stock, from the live layers (no extra FRM request). `503` without live data. `?where=<item>` answers `{name, stock, containers, makers, users, extractors}`: the containers that hold it, the machines that make or use it (grouped by area, recipe and building, with `ids`; generators that burn it are users without a recipe) and the extractors that mine it.

- No query: `{items, lines, worldFrom, areas}`. `items` is the world, `areas[]` is `{id, name, role, hub, items, lines, floors: [{id, number, name, items}]}`.
  `lines` is what turns into what right now, one per recipe: `{name, in: [[item, perMin]], out: [[item, perMin]]}`. Recipes that stand still are left out. All generators together are one line named `Generators` with `sink: true`: `in` is what they burn, `out` the nuclear waste.
  `fullLines` (world and each area) is the same with every machine and generator at full speed, stopped recipes included.
  A world row's flows (`items`) come from the game's item table when FRM or the save gives one (`worldFrom: 'game'`: generators' fuel and water count); areas and floors sum machines, extractors and generators. `net` is `made - used` and `netMax` is `makeMax - useMax`, each on its own basis. A row is `{name, raw, made, used, net, makeMax, useMax, netMax, stock}`: `made`/`used`/`net` per minute at the current
  productivity (idle and blocked machines count 0), `makeMax`/`useMax`/`netMax` per minute at full speed (what a line asks
  for when nothing starves it), `stock` the items in containers. Extractors count as makers of their resource.
- `?area=A1`: only that area's entry (`404` if unknown).
- `?need=Iron Plate:2000&rate=Concrete:60` (repeatable) with optional `area` and `floor`: the shortfall check
  `{ok, scope, needs, buildFirst}`. `need=Name:amount` is items to hold now, compared with the stock in the scope;
  `rate=Name:perMin` is a rate to run, compared with the world's surplus at full speed (`netMax`). Each need carries
  `{name, raw, kind, need, have, short, ok, sources}` (`sources`: up to three areas with the largest surplus of a short
  item); `buildFirst` lists the short items, raw ones first. The same functions (`resourcesOf`, `checkNeeds` in
  `src/resources.js`) are meant for the factory planner and the Work list.

### `GET /api/recipes`

`{ recipes: [{recipe, building, mw, in: [[item, perMin]], out: [[item, perMin]]}] }`, rates at 100%, for every recipe a
building makes. From the installed game's docs file; empty without it. The Rebuild page's Add line. Not on the share port.

### `GET /api/suggest`

Rebuild suggestions for the newest save of the shown world (`src/flowsuggest.js`), worked out on request on a worker
thread. `{ "running": true }` until done: ask again. Then `{ world, saved, base: {full, machines}, complete,
plan: [{at, share}], suggestions: [{title, steps, notes, or, share, later, mw, draw, shards, faster, slower, needs,
area, ids}] }`. `have=<saved>` answers `{ "unchanged": true }`. `503 { error }` without a save. Not on the share port.

### `GET /api/flow`

The factory simulator's prediction for the newest save of the world on show, for the Map's Predicted speed layer. It reads
the save file only and never asks FRM. The simulation runs on a worker thread and only on request: the first answer for a
save takes seconds on a large factory, after that it is kept until a newer save exists. A save that can't be read falls back
to one of the two before it. `503 { error }` without a readable save. Not on the share port.

- `?have=<saved>`: `{unchanged: true}` while that save is still the newest.
- `{world, saved, machines, belts, pipes, spots, causes, counts}`. `saved` is the save's time (ms); positions are metres,
  y down.
- `machines[<id>]`: `{name, building, xy, kind, state, rate, measured, clock, in, limit, cause, next, way}`. `state` is
  `full`, `slow` (held back), `waiting` (its product is not needed), `unpowered` or `off`; `rate` is the predicted share of
  full speed and `measured` the share the save holds (null when none). `in` is `[[item, needs, gets]]` per minute, `limit`
  is `['in' | 'out', item]`, `cause` an index in `causes`, `next` the machine one step closer to the cause and `way` the
  belts to it.
- `belts[]`: `{name, ids, cap, flow, items, state, p}`. A belt is a run of belts and lifts joined end to end; `ids` are FRM's
  ids, `state` is `moving`, `full`, `backed` or `stopped`, `p` its line as `[x, y, ...]`.
- `causes[]`: `{kind, title, text, fine, xy, node, belt, ends, way, slows}`, the one that slows most machines first; `slows`
  are the ids of the machines it holds back and `fine` marks a cause that needs no action.
- `counts`: machines per `state`.

### `GET /api/forecast`

Plain rules, no models: a least-squares line through `powerUsedMW` and `powerCapacityMW` over the last `windowMin`
minutes of history, plus the newest Summary for the live battery flow. Needs the history store (`503 { error }`without).

```json
{
  "at": 1790000000000,
  "power": {
    "usedMW": 412.5,
    "capacityMW": 600,
    "headroomMW": 187.5,
    "trendMWPerHour": 30,
    "capacityTrendMWPerHour": 0,
    "minutesToLimit": 375,
    "level": "ok",
    "windowMin": 60,
    "samples": 60
  },
  "battery": {
    "state": "none",
    "pct": null,
    "netMW": 0,
    "minutesLeft": null,
    "minutesToFull": null
  },
  "notes": [
    "Use is rising 30 MW/h over the last 60 min",
    "At this pace the limit is reached in 6.3 h"
  ]
}
```

- `minutesToLimit`: headroom divided by how fast it shrinks (use trend minus capacity trend); null when use is not
  rising or is already over capacity.
- `level`: `warn` when over capacity or `minutesToLimit` < `warnMinutes`; `watch` when < `watchMinutes`; else `ok`. With
  fewer than 5 samples the level is `ok` and `notes` says "Not enough history yet".
- `battery.state`: `none` (no batteries), `charging`, `draining` or `idle` (net flow within 0.1 MW). `netMW` is input
  minus output (negative = draining); `minutesLeft` / `minutesToFull` come from the capacity-weighted charge and that
  flow. Without a live Summary the slope of `batteryPct` is used.

### `GET /api/history/info`

```json
{ "enabled": true, "retentionDays": 30, "sampleSeconds": 60, "active": true,
  "samples": 4321, "oldest": 1790000000000, "newest": 1790259000000,
  "sizeBytes": 524288, "storage": "file", "metrics": ["powerUsedMW", "..."] }
```

`active` is `enabled` and `retentionDays > 0`. `sizeBytes` is null for the in-memory demo store.

## Factory doctor

### `GET /api/doctor`

Rule-based diagnoses of slow lines and generators (`src/doctor.js`), from the newest poll. A line is every machine in
one area with the same building and recipe. A diagnosis shows once it has lasted 2 min (at once under `--demo`) and is
held while the game is paused. `pending` counts diagnoses found but not shown yet (backed-up lines left out); the
Doctor page says it is still watching while the list is empty and `pending` is above 0. `pendingKeys` names all of them
(backed-up lines too), so a client can tell a diagnosis that waits after a restart from one that is over.

```json
{ "checkedAt": 1790000000000, "paused": false, "pending": 0, "pendingKeys": [],
  "diagnoses": [{
    "key": "limit-a2-constructor-copper-sheet", "kind": "limit", "type": "Transport", "sev": "orange", "likely": true,
    "title": "Belt limit", "item": "Copper Ingot", "area": "A2", "areaName": "Copper fields", "where": "Copper Sheet line",
    "need": 320, "got": 270, "unit": "/min", "loss": "−25 /min Copper Sheet",
    "rule": "Copper Ingot arrives at 270 /min, the Mk.3 belt limit. Upgrade the input belt to Mk.4.",
    "fixes": [["Upgrade the input belt to Mk.4 (480 /min).", "All 16 Constructors can run: +25 /min Copper Sheet.", "Mk.3", "Mk.4"]],
    "facts": [["Input belt", "Mk.3, 270 /min"]],
    "chain": [{ "key": "limit-...", "title": "Belt limit: Copper Ingot", "where": "Copper fields · 270 of 320 /min", "sev": "orange", "root": true }],
    "root": true, "causedBy": null, "since": 1789999000000,
    "machines": [{ "id": "Build_...", "name": "Constructor 1", "clock": 100, "productivity": 100, "slot": 150, "slotMax": 200, "state": "producing" }],
    "slotItem": "Copper Ingot", "slotSide": "in" }],
  "filling": [{ "key": "fill-...", "title": "Rotor line filling up", "area": "A1", "areaName": "Main factory", "where": "Rotor line", "text": "...", "ids": [] }] }
```

- `kind`: `limit` (input at a belt or pipe tier rate; `likely`, since FRM has no belt load), `supply` (the world makes
  too little of the input, or all of it is used while machines ask for more and nothing that makes it is backed up), `delivery` (enough made, too little arrives), `blocked` (output full, part of it not taken),
  `fuel`, `water`, `waste` (generators).
- `type`: `Power`, `Transport` or `Supply`. `sev`: `red` (with `mark` †, the cause has no power), `orange`, `blocked`
  (grey, often a buffer).
- `need` / `got`: what the line needs and what arrives (for `blocked`: made at full clock and taken; `coverLabel` names
  them). Null when unknown.
- `chain`: from the first cause to what it slows further down. Steps with a `key` are diagnoses of their own. `causedBy`
  names the diagnosis that causes this one across factories; `root` is true when nothing does. A long chain has steps without a `key` that count the lines left out.
- `fixes`: `[action, effect, now?, target?]` with exact numbers (clock for the same output, machines that run, rate to
  add). `now` and `target` are short values (a clock, a rate, a belt tier) where the fix changes one; else absent.
- `filling`: lines that get what they need in total while the last machines still fill up. Not problems.

## Writing a client

Fetch `/api/status`, `/api/live` and `/api/tips` once, open `/api/events`, then replace the data from the events and
refetch `/api/static` on `static`. Reconnect after the stream drops (the companion may restart). For alerts only,
`/api/events?only=alerts` is cheap. There is no AI in the product; tips and alerts are rules (`src/tips.js`,
`src/alerts.js`).

### Server additions

- `GET /api/server` also carries `mods` (name, reference, version, read from the newest downloaded save's header; null until read), `players` (`now`, `limit`, `day` and `week` with `peak` and `busyMin`; the server API gives no player names) and `uptime` (`day`, `week`: `percent`, `outages`, `longestMin`; `lastOffAt`).
- `GET /api/server/advanced`: `{ enabled, settings }` (Advanced Game Settings).
- `POST /api/server/rename` `{ name }`; `advanced-apply` `{ settings: {"FG.…": value}, confirm: true, enable? }` (`enable` is needed when they are off, since that disables achievements); `delete-save` `{ key, time, confirm: true }` (`time` is the save's time as you saw it, refused when the server has overwritten that save since; copies the save to this PC first, refuses the newest save of the loaded world).
- Server alert options `back` (server answers again) and `full` (player limit reached).
- `GET /api/server` also carries `live`, `liveNow`, `start` (`{ kind, user, name, port }` or null) and `canStart`. `reach` can be `starting`.
- `settings` takes `live` (read the factory from FRM on the server, `http://<server>:8080`, only while you look at that world) and `start` (`{ kind: "docker" | "systemd", user, name, port }`, null turns it off). Both are cleared when you connect another server.
- `POST /api/server/start` `{ confirm: true }`: only while the server does not answer. Runs `ssh … docker start <name>` or `sudo -n systemctl start <name>.service` with your own keys (`src/serverstart.js`).
