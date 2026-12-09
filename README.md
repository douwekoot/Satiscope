<a id="readme-top"></a>

<!-- PROJECT SHIELDS -->
[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url]



<!-- PROJECT LOGO -->
<br />
<div align="center">
  <a href="https://github.com/douwekoot/Satiscope">
    <img src="electron/icon.png" alt="Logo" width="80" height="80">
  </a>

<h3 align="center">Satiscope</h3>

  <p align="center">
    A local companion for Satisfactory
    <br />
    <a href="https://github.com/douwekoot/Satiscope#usage"><strong>Explore the docs »</strong></a>
    <br />
    <br />
    <a href="https://github.com/douwekoot/Satiscope#about-the-project">View Demo</a>
    &middot;
    <a href="https://github.com/douwekoot/Satiscope/issues/new?labels=bug&template=bug-report---.md">Report Bug</a>
    &middot;
    <a href="https://github.com/douwekoot/Satiscope/issues/new?labels=enhancement&template=feature-request---.md">Request Feature</a>
  </p>
</div>



<!-- TABLE OF CONTENTS -->
<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
      <ul>
        <li><a href="#built-with">Built With</a></li>
      </ul>
    </li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
      </ul>
    </li>
    <li><a href="#usage">Usage</a></li>
    <li><a href="#roadmap">Roadmap</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>



<!-- ABOUT THE PROJECT -->

## About The Project

[![Product Name Screen Shot][product-screenshot]](https://github.com/douwekoot/Satiscope)

Satiscope is a local [Satisfactory](https://www.satisfactorygame.com/) companion. It
uses [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring) (FRM) for live summaries, tips and an
interactive map. The map uses the latest save when the game isn't running.

Compatible with any world and any mod list with FRM installed.

Not affiliated with Coffee Stain Studios.


<p align="right">(<a href="#readme-top">back to top</a>)</p>

### Built With

* [![Node][Node.js]][Node-url]
* [![Electron][Electron.js]][Electron-url]
* [![Three][Three.js]][Three-url]
* [![FRM][FRM-badge]][FRM-url]
* [![Parser][Parser-badge]][Parser-url]

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- GETTING STARTED -->

## Getting Started

Satiscope runs locally on Windows. Use the installer or run from source.

### Prerequisites

* Windows 10 or 11 with Satisfactory 1.0 or later
* [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring) (the installer can install it)
* From source only: [Node.js](https://nodejs.org/) 22.13 or later (24 recommended)
  ```sh
  node --version
  ```

### Installation

**Installer.** Download `Satiscope-Setup-<version>.exe` from
the [latest release](https://github.com/douwekoot/Satiscope/releases/latest) and run it.

Settings are saved in `%APPDATA%\Satiscope\config.json`. Run the installer again to change them. Windows SmartScreen may
warn because the installer isn't code-signed (More info, then Run anyway).

**Updates.** The app looks for a newer release on GitHub every few hours and offers it (a notice and Settings, Updates).
Installing downloads the new `Satiscope-Setup-<version>.exe`, checks its SHA-256 and runs it silently with your earlier
choices; it needs a `.sha256` file next to the installer in the release. While the repo is private, add a read-only
GitHub token in Settings; it is stored encrypted for your Windows user.

**Live updates.** The companion subscribes to FRM's WebSocket, so the app updates whenever FRM sends new data instead of
asking every 10 seconds. FRM sends on its own timer, **Websocket Push Cycle** in the game's Options → Mods → Ficsit
Remote Monitoring (default 5 seconds; it changes at once). The installer task "Live updates" sets it to 1 second, or run
`node scripts/setup.js --frm-push` while the game is closed. FRM does not push the world name; that one is still asked
for every 10 seconds. When the socket sends nothing the companion falls back to polling. `--no-push` or `"push": false`
turns it off.

Build the installer yourself with `npm run app:installer` (needs [Inno Setup](https://jrsoftware.org/isinfo.php):
`winget install JRSoftware.InnoSetup`).

**From source:**

1. Clone the repo:
   ```sh
   git clone https://github.com/douwekoot/Satiscope.git
   ```
2. Install NPM packages:
   ```sh
   npm install
   ```
3. Enable FRM's web server autostart in the game, or run `/frm http start` after loading a world. FRM uses port 8080.
4. FRM listens on all network interfaces. Block it from your network in an administrator PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "Block FRM 8080 inbound" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Block
   ```
5. *(optional)* Copy `companion.config.example.json` to `companion.config.json` or `%APPDATA%\Satiscope\config.json` and
   edit settings.

   | Key | Default | Function |
      |---|---|---|
   | `world` | `null` | Limit autostart to a world |
   | `host` | `http://127.0.0.1:8080` | FRM address |
   | `port` | 8091 | Local map port |
   | `interval` | 10 | Poll interval in seconds (minimum 5) |
   | `push` | `true` | Live updates from FRM's WebSocket; polling only as a fallback |
   | `saveDir` | `null` | Save folder (defaults to the game save directory) |
   | `app` | `true` | Open in desktop app; false opens browser and tray |
   | `areas` | | Work layer options |
6. *(optional)* Download the Satisfactory map image:
   ```sh
   npm run map:fetch
   ```

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- USAGE EXAMPLES -->

## Usage

**Run:**

```sh
npm start
```

| Flag               | Default                 | What it does                                                                                                                          |
|--------------------|-------------------------|---------------------------------------------------------------------------------------------------------------------------------------|
| `--config <file>`  | see Installation        | Settings file                                                                                                                         |
| `--interval <s>`   | 10                      | Poll interval (minimum 5 seconds)                                                                                                     |
| `--no-push`        | off                     | Poll FRM instead of taking its WebSocket pushes                                                                                       |
| `--host <url>`     | `http://127.0.0.1:8080` | FRM address                                                                                                                           |
| `--port <n>`       | 8091                    | Local map port                                                                                                                        |
| `--no-serve`       | off                     | Disable the map server                                                                                                                |
| `--headless`       | off                     | Core only: no per-poll console summary, no `--open`, no window. Clients (the app, a browser, a script) use the HTTP API               |
| `--save-dir <dir>` | game save directory     | Offline map save location                                                                                                             |
| `--demo`           | off                     | Replay recorded FRM data instead of the game (`npm run demo`)                                                                         |
| `--demo-menu`      | off                     | With `--demo`: simulate the game at its main menu, with FRM unavailable                                                               |
| `--demo-update`    | off                     | With `--demo`: also show a made-up newer release (rail update button). `npm run testing` = rebuild on change, demo data and this flag |
| `--demo-alerts`    | off                     | With `--demo`: raise each alert in turn, to try the Windows notifications                                                             |

**Demo mode.** `npm run demo` runs the map, tips and Work layer on recorded FRM data from `test/fixtures`. It needs no
game and runs on any OS. Belts, rails and power lines are drawn between the recorded machines, so they are not a real
world's layout. It only works from a source checkout.
To test the no-world-loaded state, run `npm run demo -- --demo-menu`; FRM is simulated as unreachable while the game
process is marked running. This mode cannot be combined with `--demo-alerts`.

**Worlds.** Satiscope follows the world you are playing: through FRM's session name, or without the mod through the
newest save written since the game started. The switcher under the logo shows any other world from your save folder, with
its last live state or its save, until you press **Back** or turn **Follow the game** on. A world shown from a save has
no power figures, tips or Doctor, and its item rates are estimates. Alerts of the world you play still arrive while you
look at another one. Work tasks, hidden problems and history are kept per world; everything from before belongs to the
world you played last, and the history file and last state are copied (`*.pre-worlds.*`) before their first change.
**All worlds…** renames or hides a world in Satiscope, or deletes the data Satiscope holds on it; game saves and save
backups are never changed by it. Dedicated servers and games hosted by someone else are not read yet.

**History.** The companion saves a compact sample of power, machine counts, full storages, trains and the biggest item
rate about once a minute, so graphs can look back. It is stored in `history.sqlite` next to your settings
(`%APPDATA%Satiscope`). By default it keeps 30 days; change it in the `history` block
of your settings file (`enabled`, `retentionDays`, `sampleSeconds`; 0 days turns it off and deletes it). It needs Node
22.13 or later when run from source.

**API.** Everything the app shows comes from a local HTTP API on `127.0.0.1`. It is documented
in [docs/client-api.md](docs/client-api.md), for your own scripts or a different front end. Run
`npm start -- --headless` for the core without any window.

**Tips.** Satiscope reports power and production issues, idle machines, stopped or derailed trains, full storage and
shortages. It limits repeats and holds tips while the game is paused.

**Alerts.** The desktop app shows a Windows notification when something breaks while you play. This works in the app
window and in tray mode. The alerts are:

- Fuse tripped on a circuit.
- Batteries running low: they will be empty within 10 minutes.
- Batteries empty while the circuit uses more power than it makes.
- Train derailed.
- Storage just filled up. This one is off by default.

Each problem shows once, with one reminder every 30 minutes while it lasts. There are no alerts while the map window has
focus or while the game is paused. Clicking a notification opens the map on the train, the storage or the circuit's
machines. Change all of this under Settings in the map. Changes are saved in the `alerts` block of your settings file.
To try the notifications without the game, run `npm run app -- --demo --demo-alerts`. Windows only shows notifications
for the installed app, because it needs the Start menu shortcut.

**Overlay.** The desktop app can show a small minimap window above the game: the map centred on you, round or square, with your facing arrow. Turn it on in **Settings** > **Overlay**; the hotkey (default Ctrl+Alt+M) shows and hides it while the game has focus. You choose the corner, display, size, opacity, how many metres it shows, whether the map turns with you, and click through (mouse clicks reach the game). It shows over borderless and windowed mode, not over exclusive fullscreen (Windows hides other windows there). It is a window of its own and does not touch the game.

**Backups.** While the companion runs, it copies your newest world saves (the three most recently played worlds) to
`%APPDATA%\Satiscope\backups\<save name>\`, at startup and then every 30 minutes. A save is copied only when it changed
since its last copy, and the newest 20 copies per save are kept; older copies are deleted from the backups folder only.
Nothing in your game's save folder is ever changed or deleted. In the app, Settings > Backups lists the copies, has
**Back up now**, and lets you turn backups off or change the interval and the number kept. These options are saved in
the `backups` block of your settings file, where `dir` sets another folder (it must be outside the save folder). To
restore, close the game and copy a backup back into your save folder.

**Desktop app**

```sh
npm run app                        # map in its own window
npm run app -- --port 8092         # any companion flags
npm run app:build                  # portable dist/Satiscope-<version>-portable.exe (no install needed)
npm run app:installer              # installer dist/Satiscope-Setup-<version>.exe (for releases)
npm run app:shortcuts              # Desktop + Start menu shortcuts to the built app (-- remove to undo)
```

`npm run app` opens the map in Electron and starts or reuses the companion. Closing the app stops only the companion it
started. Set `"app": false` to use the browser and tray instead.

The portable build needs no Node.js. The installer and shortcut commands are intended for releases and Windows installs.

**Start automatically**

```sh
npm run autostart:install     # hidden watcher at Windows logon (also starts it now)
npm run autostart:uninstall   # remove it and stop the running watcher
```

The watcher starts the companion when a world loads and stops it when you quit or FRM becomes unresponsive. Use
`--session "<world>"` to select a world or `--no-app` to skip the map app. Enable FRM autostart in the game.

**New app.** Open `http://127.0.0.1:8091/` (the desktop app opens it too). It has a Dashboard (favourites, problems with
Mark fixed and Snooze, items; **Simple** in its header switches to a stripped view for a window beside the game or a
second monitor that always fits one screen: the map, and under it the most urgent problem and what to do, the next few,
and the key figures, remembered until you choose **Full view**), Overview (the whole save at a glance: power, trains and full storage as small pictures, then every machine as one
square grouped by factory, so a stopped or broken spot stands out; click a factory for what it makes, its problems and
its lines), Doctor (see below), Map, Work, Power (consumption, max consumption and capacity as in the game, a power forecast
you can also pin as a Dashboard favourite, and power over time in the look of the in-game power graph), Transport
(trains for now; drones and trucks later) and Storage (every container, what is full, unchanged or empty, and stock per
item) pages. Charts show 5, 10 or 30 min, or a custom range (with quick picks for 1 h, 24 h and 7 d); one choice is shared and remembered. `npm start`, `npm run demo` and
`npm run app` build it first with `npm run web:build`. While changing the code, use `npm run dev` (your game) or
`npm run dev:demo` (recorded data): it rebuilds on every edit, so a refresh (F5) shows the change without restarting. A
tripped fuse and batteries running low show as Power problems on the Dashboard and the Power page. While the window is
not in front, alerts appear as notifications in the app. The old map page is still at `http://127.0.0.1:8091/map`.

**Doctor.** Finds why a line runs slow, from the game's own numbers, with fixed rules. A line is every machine in one
area with the same recipe. It names the input that runs out, the output that backs up, a belt or pipe at its limit
(marked **Likely**, since the game does not report belt load), generators without fuel or water, and full nuclear waste.
Each diagnosis has one "What to do", the rate needed against what arrives, and fixes with exact numbers: the clock that
matches what arrives, the machines that run on it, or the rate to add. **Add to Work** turns a fix into a task. The
chain follows a shortage back to its first cause, also in another factory. A diagnosis shows after it has lasted 2
minutes; lines that are still filling up are not problems. The **Show** menu adds backed-up lines, lines filling up and
hidden diagnoses. Root causes also appear on the Dashboard, and each factory window on Overview lists its own.

**Overview.** Power, trains and storage as pictures, then one row per factory, problems first: what it makes, what to
do, and a box per machine type with its count, types with a problem first. **Problems only** hides the healthy ones.

**Map tab.** Search for an area, machine, train or station and the map flies to it. A panel beside the map holds the
**Key** and the **Layers**; **Hide panel** gives the map the full width. **Layers** shows or hides machines,
generators, storage, belts, pipes, rails, hypertubes, trains, stations, power lines, power poles (from a closer zoom,
off by default), resource nodes, collectibles, area names, the grid, players and pins. Under **Filters** you can narrow
resource nodes (by resource, purity and miner), collectibles (by kind; looted drop pods start hidden) and machines and
generators (by state and type); hydro sites start hidden. Layers,
filters, Problems only, the map view and the page you were on are remembered. **Problems only** fades everything that is
fine. **Key** explains the shapes. Zoomed out, only large areas show their name. Click any icon, line or node for its details in a window in the middle; **Show on
map** from the Dashboard, Trains or Work rings the target. The switch at the bottom right of the map changes between the
**Colour map** and the **Dark map** (remembered). The world image comes from `npm run map:fetch` or the installer;
without it the map shows the plain ground and says so. For a sharper map at deep zoom run `npm run map:extract` (needs
the .NET 10 SDK): it reads the 8192 px map from your own game install and saves it locally; the map uses it
automatically.

**Collectibles.** Power slugs (blue, yellow, purple), Mercer Spheres, Somersloops and drop pods, from the running game.
Search for "slug", "sphere", "sloop" or "drop pod" and pick **Nearest …** to fly to the closest one to your player; its
window shows the height, the distance from you and how many are left, and **Next nearest** walks on to the closest one
you have not visited yet. Picked-up slugs and artifacts drop off the map within a minute. Not available from a save.

**Detail by zoom.** Zoomed out, each factory area is an icon with a count of its problems (red when something has no
power or a train is derailed). Closer in you get area boxes and names, with nearby machines merged into counted badges;
closest, every machine, belt, pipe, pole and local power line. Zoomed out, your own labels hide (pin titles, names on drawings
and areas you drew, network names, and small and medium text boxes; large text boxes stay). Rails, tower lines,
hypertubes and your coloured networks show at every zoom, and so do problems: only root causes, with backed-up lines added once you zoom in. Click an icon or
badge to zoom to it or open a problem. **Change icon** on an area's card picks a game image, a symbol, letters or a
number and its colours, saved per world. **Settings** > **Map** chooses which problems show, where each zoom step starts
and how far apart markers merge.

**Pins.** Mark your own places: click **Pin** in the toolbar, then the map (Escape cancels), or right-click the map and
choose **Add pin here**. Give the pin a title, an optional note and a kind (Note, To build, Resource, Danger, Base; each
has its own shape, Danger is orange). Click a pin for its details, with **Edit**, **Move** (then click the new spot) and
**Delete** (with Undo). The search finds pins by title and note, and **Layers** > **Pins** shows or hides them. Pins are
kept per world in this browser or app window; the arrow next to **Pin** exports them to a JSON file and imports one
(pins with the same id are replaced, the rest added).

**Old map.** `http://127.0.0.1:8091/map` is the first map page, kept until the Map tab replaces it for good. The sheet
summarizes power, machines, trains, storage and shortages. Reference marks connect exceptions to map locations:

| Mark | Meaning                                         |
|------|-------------------------------------------------|
| †    | No power, fuse tripped, or power near the limit |
| ‡    | Idle machines (no input), drawn as hollow rings |
| §    | Train stopped or derailed                       |
| ¶    | Storage full                                    |
| *    | Item in short supply                            |

Machine states use distinct shapes and colours. Pan, zoom and select map items for details; **Layers** filters the
display.

Live data refreshes each poll. When the game isn't running, the app shows the newest save file ("From the save" in
the header). Map, Overview, Work and Storage then work from the save: recipes, clock speeds, storage contents and
floors are exact, and item rates in a factory window are estimates (each machine's full rate times how busy it was in the
minutes before the save). Rates come from the game's own recipe file in your install; an extractor's rate comes from
an earlier live session, since a save doesn't say how pure its node is. Power, train speeds, problems, tips and the
doctor need the game.

**Work.** **Work** shows factory tasks and groups nearby machines (within 150 m) into areas.

1. Power: a battery-backed circuit of its own and switched sections for every large factory; retire Biomass Burners,
   fuel idle generators.
2. Clear unused floors and storage.
3. Outposts: remove ones where nothing produces (and, with a stock floor set, deliver their products to it).
4. *(optional)* Each hub floor makes the parts it uses.
5. Connect idle miners and replace Mk.1 miners.
6. Fix factories that are short of input or backed up.

The largest production area is the **hub**. Configure it under `areas`:

| Key          | Default          | What it does                                                    |
|--------------|------------------|-----------------------------------------------------------------|
| `hubName`    | `"Main factory"` | Hub name                                                        |
| `stockFloor` | `null`           | Hub floor for outpost deliveries; enables stock tasks and table |
| `suppliers`  | `[]`             | Outposts supplying the hub or power plants                      |
| `halls`      | `[]`             | Elevator stops that group storage across a floor                |
| `localParts` | `false`          | Add tasks to produce supplied parts on hub floors               |

Floors are based on Personnel Elevator stops. Machines and storage belong to the nearest stop below them.

Storage is marked unused when empty or unchanged for 30 active game minutes. Floors with mostly unused storage get
cleanup tasks.

**Floor stack** shows buildings and their elevator floors from the side. Select a floor to highlight it on the map.

With `stockFloor` set, **Building stock** lists outpost products and delivery status.

Select a task or area to zoom to it. Tasks clear when completed.

You can check tasks off manually. Checks are saved in the browser; completed tasks are removed so they reappear if the
issue returns.

**Section.** Open a full-screen side view of the selected area or hub. Choose a side and select floors to focus the map.

**3D models** lists available factory models below the section view.

**3D models.** Open a model at `http://127.0.0.1:8091/model?f=<slug>`; the slug is the area name in lowercase with
dashes. As built models come from the save file.

With the game and companion running, save the game, then:

```sh
npm run model:extract -- --list            # slugs of the production areas
npm run model:extract -- rotor-factory     # writes public/models/rotor-factory/as-built.json
```

The extractor uses the newest save and live data. Use `--save` and `--live-file` to select specific files.

**Rebuild** designs go in `public/models/<slug>/rebuild.json`; `npm test` checks their balance. Models stay on your
machine: `public/models/` is gitignored.

**Server.** **Server** watches and controls a Satisfactory dedicated server on your network. Connect it with the
server's address, an API token (in the game: Server Manager, Console, `server.GenerateAPIToken`) and by trusting the
server's own certificate.

| Tab         | What it holds                                                                                      |
|-------------|----------------------------------------------------------------------------------------------------|
| Status      | Next autosave and backup, availability over 24 hours, facts about the world, recent activity       |
| Performance | Tick rate and players over time, load per week (only while Satiscope runs)                         |
| Saves       | Saves on the server and copies on this PC: load, restore, upload, keep a copy                      |
| Factory     | Counts and item rates estimated from the server's newest save; opens that world in the other pages |

* **Save now** and **Restart** are above the tabs. Restart saves first, then shuts the server down, so it only works
  when the server starts again by itself (for Docker: a restart policy). It can wait until everyone has left.
* Loading and restarting ask for confirmation and are refused when the number of players changed meanwhile.
* Server settings: autosave interval, autosave when a player leaves, pause when empty, backups to this PC and alerts
  (not reachable, running slow, no autosave while people play, a player joins).
* Backups are copied to `%APPDATA%\Satiscope\server-backups` while Satiscope runs.
* The token is encrypted for your Windows user and never shown again. Any program on this PC can use Satiscope's local
  address, including to load or restart your server.
* New games, deleting saves, passwords and console commands stay in the game.

**Security.**

* The local server binds to `127.0.0.1` and accepts only `127.0.0.1` or `localhost` hosts.
* FRM listens on all interfaces. Block it in Windows Firewall (see Installation).
* Satiscope uses read-only endpoints. It never reads or sends the FRM auth token.
* Electron uses a sandboxed page with no Node.js or preload. It loads only `http://127.0.0.1:<port>`; other http (s)
  links open externally.

All settings keys: [companion.config.example.json](companion.config.example.json).

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- ROADMAP -->

## Roadmap

- [x] Live summary and tips in the terminal
- [x] Interactive factory map, with save-file fallback when the game isn't running
- [x] Work areas, Floor stack and Section view
- [x] 3D models (as built and rebuild designs)
- [x] Desktop app and autostart
- [x] Minimap overlay above the game
- [ ] Satiscope game mod: a small mod that sends the player's position and facing many times a second, for a fully live minimap (FRM sends everything at one rate, too slow for this)

Open [issues](https://github.com/douwekoot/Satiscope/issues) list proposed features and known problems.

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- CONTRIBUTING -->

## Contributing

Contributions are welcome. Open an issue for a feature idea or enhancement, or fork the repo and submit a pull request.

1. Fork the repo and create a branch for your change.
2. Commit your change.
3. Run the tests (`npm test`, no game needed). Browser tests for the map: `npm run test:e2e` (once per machine:
   `npx playwright install chromium`)
4. Push the branch and open a pull request.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- LICENSE -->

## License

Distributed under the MIT License. See `LICENSE` for more information. Satisfactory and its art belong to Coffee Stain
Studios; the world map image that `npm run map:fetch` downloads stays on your machine and is never committed.

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- CONTACT -->

## Contact

Douwe Koot - [@douwekoot](https://github.com/douwekoot)

Project Link: [https://github.com/douwekoot/Satiscope](https://github.com/douwekoot/Satiscope)

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- ACKNOWLEDGMENTS -->

## Acknowledgments

* [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring)
* [Satisfactory Mod Manager](https://smm.ficsit.app/)
* [@etothepii/satisfactory-file-parser](https://www.npmjs.com/package/@etothepii/satisfactory-file-parser)
* [three.js](https://threejs.org/)
* [Satisfactory Wiki](https://satisfactory.wiki.gg/) (world map image)
* [Archivo](https://fonts.google.com/specimen/Archivo) (SIL Open Font License)
* [Best-README-Template](https://github.com/othneildrew/Best-README-Template)

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- MARKDOWN LINKS & IMAGES -->
<!-- https://www.markdownguide.org/basic-syntax/#reference-style-links -->

[contributors-shield]: https://img.shields.io/github/contributors/douwekoot/Satiscope.svg?style=for-the-badge
[contributors-url]: https://github.com/douwekoot/Satiscope/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/douwekoot/Satiscope.svg?style=for-the-badge
[forks-url]: https://github.com/douwekoot/Satiscope/network/members
[stars-shield]: https://img.shields.io/github/stars/douwekoot/Satiscope.svg?style=for-the-badge
[stars-url]: https://github.com/douwekoot/Satiscope/stargazers
[issues-shield]: https://img.shields.io/github/issues/douwekoot/Satiscope.svg?style=for-the-badge
[issues-url]: https://github.com/douwekoot/Satiscope/issues
[license-shield]: https://img.shields.io/github/license/douwekoot/Satiscope.svg?style=for-the-badge
[license-url]: https://github.com/douwekoot/Satiscope/blob/main/LICENSE
[product-screenshot]: images/screenshot.png
<!-- Shields.io badges. You can a comprehensive list with many more badges at: https://github.com/inttter/md-badges -->

[Node.js]: https://img.shields.io/badge/Node.js-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white
[Node-url]: https://nodejs.org/
[Electron.js]: https://img.shields.io/badge/Electron-47848F?style=for-the-badge&logo=electron&logoColor=white
[Electron-url]: https://www.electronjs.org/
[Three.js]: https://img.shields.io/badge/three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white
[Three-url]: https://threejs.org/
[FRM-badge]: https://img.shields.io/badge/Ficsit_Remote_Monitoring-FA9549?style=for-the-badge
[FRM-url]: https://ficsit.app/mod/FicsitRemoteMonitoring
[Parser-badge]: https://img.shields.io/badge/satisfactory--file--parser-CB3837?style=for-the-badge&logo=npm&logoColor=white
[Parser-url]: https://www.npmjs.com/package/@etothepii/satisfactory-file-parser
