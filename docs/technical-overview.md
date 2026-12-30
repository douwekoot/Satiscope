# Technical overview

How Satiscope fits together. Module details are in `docs/architecture/` ([core](architecture/core.md), [data](architecture/rules-engines.md), [web](architecture/web.md), [desktop](architecture/desktop.md), [server, sharing and plugins](architecture/server-sharing-plugins.md)), endpoints in
[`client-api.md`](client-api.md).

## Processes

| Process         | Started by                  | Does                                                                        |
|-----------------|-----------------------------|-----------------------------------------------------------------------------|
| Companion       | `src/index.js`              | Reads the game, keeps history, raises alerts and serves the app and API.    |
| Desktop app     | `electron/main.cjs`         | Window, tray, notifications and the minimap overlay. A client of the API.   |
| Watcher         | `src/autostart.js`          | Starts the companion when a world loads.                                    |
| Workers         | the companion               | Parse saves, run the factory simulator and repair a copy of a save.         |
| Plugins         | the companion               | One sandboxed child process per plugin.                                     |

## Data flow

1. `FrmSource` reads Ficsit Remote Monitoring (FRM), one request at a time. Without the game, the newest save is read and
   turned into the same shapes.
2. The poller keeps a short history of snapshots.
3. Analysis turns it into a summary. Tips, alerts, the Doctor, areas and resources are rules over that data.
4. History is written to SQLite, and the last state to a file.
5. The server answers `/api/*` and sends changes as server-sent events.
6. The React app in `web/` draws it. Desktop, browser and friends use the same app.

A dedicated server is read separately through its HTTPS API.

## Network

| Listens or calls  | Address             | Notes                                                        |
|-------------------|---------------------|--------------------------------------------------------------|
| Companion         | `127.0.0.1:8091`    | No login. Writes need a same-origin JSON request.            |
| Share ports       | `127.0.0.1:8092` up | One per shared world. Off at every start. See [`sharing.md`](sharing.md). |
| FRM               | `127.0.0.1:8080`    | Read only. FRM itself listens on every interface.            |
| Dedicated server  | your address, 7777  | Certificate pinned.                                          |
| GitHub            | HTTPS               | Updates, the plugin list and the `cloudflared` download.     |

## Where data lives

| Data                               | Place                                                     |
|------------------------------------|-----------------------------------------------------------|
| Settings, history, backups, boards | `%APPDATA%\Satiscope`                                     |
| Pins, drawings, view choices       | The app window's browser storage, per world.              |
| Server token, update token         | `%APPDATA%\Satiscope`, encrypted for your Windows user.   |
| Game art, map image, 3D models     | Fetched or extracted on the user's PC, never committed.   |

## Rules that hold everywhere

- Every listener binds to `127.0.0.1`.
- The FRM token is never read into a reply or a log.
- Advice is rule-based. There is no AI in the product.
- FRM is never queried beside the companion, because it can crash the game.

## Build and test

`npm test` runs the unit tests without the game. `npm run test:e2e` runs the browser tests on demo data.
`npm run demo` shows the app with recorded data. The installer is described in [`installer.md`](installer.md).
