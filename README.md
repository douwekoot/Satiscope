<a id="readme-top"></a>

<!-- PROJECT SHIELDS -->
<!-- [![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url] -->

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
    <a href="https://satiscope.app">Website</a>
    &middot;
    <a href="https://docs.satiscope.app">User guide</a>
    &middot;
    <a href="https://github.com/douwekoot/Satiscope/releases">Releases</a>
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
    <li><a href="#about-the-project">About The Project</a></li>
    <li><a href="#getting-started">Getting Started</a></li>
    <li><a href="#features">Features</a></li>
    <li><a href="#commands">Commands</a></li>
    <li><a href="#roadmap">Roadmap</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>

<!-- ABOUT THE PROJECT -->

## <a href="https://ko-fi.com/douwekoot"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support me on Ko-fi" align="right" width="140"></a>About The Project

Satiscope is a local [Satisfactory](https://www.satisfactorygame.com/) companion for Windows. It reads live factory data through [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring) (FRM) and falls back to your newest `.sav` file when the game is not running.

Compatible with any world and any mod list with FRM installed. Not affiliated with Coffee Stain Studios.

![Dashboard with the problem list and a map of the selected problem](images/screenshot.png)

| Overview | Doctor | Map |
|---|---|---|
| [![Overview](images/overview.png)](images/overview.png) | [![Doctor](images/doctor.png)](images/doctor.png) | [![Map](images/map.png)](images/map.png) |

### Built With

* [![Node][Node.js]][Node-url]
* [![Electron][Electron.js]][Electron-url]
* [![React][React-badge]][React-url]
* [![Ant Design][Antd-badge]][Antd-url]
* [![Three][Three.js]][Three-url]
* [![FRM][FRM-badge]][FRM-url]
* [![Parser][Parser-badge]][Parser-url]

<!-- GETTING STARTED -->

## Getting Started

### Prerequisites

* Windows 10 or 11 with Satisfactory 1.0 or later
* [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring) (the installer can set it up for you)
* From source only: [Node.js](https://nodejs.org/) 22.13 or later (24 recommended)

### Installer (recommended)

Download `Satiscope-Setup-<version>.exe` from [Releases](https://github.com/douwekoot/Satiscope/releases) and run it. Windows SmartScreen may warn because the installer isn't code-signed (*More info → Run anyway*).

Satiscope takes the machine models for the 3D map and the Rebuild page from your own game, in the background while the game is closed. The first time, it downloads the Oodle library that reads the game's files from [OodleUE](https://github.com/WorkingRobot/OodleUE).

Settings are stored in `%APPDATA%\Satiscope\config.json`. The app checks GitHub for updates automatically. Animations stop while the window is not focused; change that in **Settings → Display**.

### From source

1. Clone the repo and install dependencies:
   ```sh
   git clone https://github.com/douwekoot/Satiscope.git
   cd Satiscope
   npm install
   ```
2. Enable FRM's web server autostart in the game (port `8080`). Because FRM listens on all interfaces, block it from your network in an administrator PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "Block FRM 8080 inbound" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Block
   ```
3. Run the desktop app or browser server:
   ```sh
   npm run app    # Electron desktop window
   npm start      # Terminal + web app at http://127.0.0.1:8091/
   ```
4. *(optional)* Download the world map image (`npm run map:fetch`) or extract the 8192 px map from your game install (`npm run map:extract`, requires .NET 10 SDK).
5. *(optional)* Copy `companion.config.example.json` to `companion.config.json` (or `%APPDATA%\Satiscope\config.json`) to customise settings.

<!-- FEATURES -->

## Features

* **Dashboard & Simple mode** — Up to 12 pinned figures, active problems with *Mark fixed* and *Snooze*, and a stripped **Simple** view.
* **Overview** — Factories, problems, power, transport, resources and work on one screen, with every factory one click away.
* **Flow** — What the factory moves per minute, now or with every machine at full speed, from raw items to finished ones, for the whole world or one factory. Pick an item to see what goes into it (Overview > Flow).
* **Doctor** — Rule-based root-cause diagnosis for stalled or slow lines, with exact clock and rate fixes and *Add to Work*.
* **Rebuild** — On an area's card on the Map, set machines, clocks and floors, see an automatic layout and what runs short, and compare it with the factory as built.
* **Improvements, Timeline and transport analytics** — Suggested changes ranked by gain (Doctor), what changed while you played (Overview), and waits and round trips per train, vehicle and drone route (Transport).
* **Map** — Interactive world map with zoom-based detail, search, layers, filters, collectibles (slugs, spheres, sloops, drop pods), custom pins, coloured networks, floor views, and a **Predicted speed** layer that simulates your newest save and shows what holds each machine back.
* **Work** — Area-based factory tasks and elevator floor stacks. Optional local 3D models (`npm run model:extract`) open at `/model?f=<name>`.
* **Power, Transport & Resources** — Live history charts, made and used per item, a recap of sessions and weeks, power forecast, trains, trucks and drones, resource usage, and container inventory.
* **AWESOME Sink** — Points and the time to the next coupon.
* **Server** — Monitor and control a Satisfactory dedicated server: status, uptime, players, mods, performance, saves, factory overview and admin.
  * **Live factory:** with FRM's web server running on the server, switch on the live reading in the server settings and pick the server's world. Allow port 8080 on the server only from your PC.
  * **Starting a stopped server:** Satiscope can run `docker start` or `systemctl start` on the host over SSH with your own key. Log in once by hand first. Docker rights amount to root, so use a dedicated key limited to that command (`restrict,command="docker start <name>"` in `authorized_keys`). For systemd the user needs passwordless `sudo` for that one command.
* **Overlay & Alerts** — Always-on-top minimap overlay (`Ctrl+Alt+M`) and Windows notifications for tripped fuses, low batteries, derailed trains, full storage, or a player joining or leaving.
* **Worlds & Backups** — Automatic world following and switching, local save backups with in-app **Restore**, moving a stuck player to the HUB or removing a ghost player in a copy of a save (Settings > Save repair), and local history.
* **Plugins** — Add problems, alerts, tips or pages with folders you turn on in Settings ([`docs/plugins.md`](docs/plugins.md)).
* **Security** — Binds to `127.0.0.1` only, uses read-only FRM endpoints without touching the FRM auth token, and runs Electron in a sandboxed window.

## Sharing with friends

Satiscope can share the world you follow with friends in co-op. Turn it on in Settings, then pick a tunnel. The share port listens on `127.0.0.1:8092` only, and sharing is off at every start. Friends read the followed world and cannot change settings. Invite links are stored as hashes. See [`docs/sharing.md`](docs/sharing.md) for the tunnels and how to add a friend.

<!-- COMMANDS -->

## Commands

| Command | What it does |
|---|---|
| `npm run app` | Desktop app (rebuilds `web/` on change) |
| `npm start` | Companion + web UI at `http://127.0.0.1:8091/` |
| `npm run demo` | Run on recorded fixture data, no game needed (`-- --demo-menu`, `-- --demo-alerts`) |
| `npm run dev` / `npm run dev:demo` | Watch mode for web UI development |
| `npm test` | Run unit tests (`node --test`, no game needed) |
| `npm run test:e2e` | Run Playwright browser tests (`npx playwright install chromium` once) |
| `npm run app:build` | Build portable `.exe` in `dist/` |
| `npm run app:installer` | Build Windows installer in `dist/` (requires Inno Setup and the .NET 10 SDK) |
| `npm run autostart:install` | Install/start Windows logon watcher (`autostart:uninstall` to remove) |

Common CLI flags: `--port <n>`, `--host <url>`, `--interval <s>`, `--push` (live WebSocket, off by default), `--no-push`, `--headless`, `--config <file>`, `--save-dir <dir>`. See [`companion.config.example.json`](companion.config.example.json) for all config keys and [`docs/client-api.md`](docs/client-api.md) for the local HTTP API.

<!-- ROADMAP -->

## Roadmap

- [x] Live terminal summary, tips, and Windows alerts
- [x] Interactive factory map with save-file fallback
- [x] Dashboard, Overview, Doctor, Power, Transport, and Resources
- [x] Work areas, Floor stack, and local 3D models
- [x] Dedicated server monitoring and controls
- [x] Desktop app, autostart, and minimap overlay
- [x] Sharing with friends in co-op
- [x] Version 1.0

Open [issues](https://github.com/douwekoot/Satiscope/issues) list proposed features and known problems.

<!-- CONTRIBUTING -->

## Contributing

Contributions are welcome. Open an issue or submit a pull request:

1. Fork the repo and create a branch.
2. Make your changes and run `npm test` (and `npm run test:e2e` for UI changes).
3. Open a pull request.

<!-- SUPPORT -->

Enjoying the app? [![Support me on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/douwekoot)

<!-- LICENSE -->

## License

MIT License — see [`LICENSE`](LICENSE). Satisfactory and its art belong to Coffee Stain Studios; downloaded or extracted map assets stay on your machine and are never committed.

<!-- CONTACT -->

## Contact

Douwe Koot — [@douwekoot](https://github.com/douwekoot)

Project Link: [https://github.com/douwekoot/Satiscope](https://github.com/douwekoot/Satiscope)

<!-- ACKNOWLEDGMENTS -->

## Acknowledgments

* [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring)
* [Satisfactory Mod Manager](https://smm.ficsit.app/)
* [@etothepii/satisfactory-file-parser](https://www.npmjs.com/package/@etothepii/satisfactory-file-parser)
* [Ant Design](https://ant.design/) & [three.js](https://threejs.org/)
* [Satisfactory Wiki](https://satisfactory.wiki.gg/) (world map image)
* [Roboto](https://fonts.google.com/specimen/Roboto) (SIL OFL 1.1)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- MARKDOWN LINKS & IMAGES -->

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

[Node.js]: https://img.shields.io/badge/Node.js-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white
[Node-url]: https://nodejs.org/
[Electron.js]: https://img.shields.io/badge/Electron-47848F?style=for-the-badge&logo=electron&logoColor=white
[Electron-url]: https://www.electronjs.org/
[React-badge]: https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB
[React-url]: https://react.dev/
[Antd-badge]: https://img.shields.io/badge/Ant_Design-0170FE?style=for-the-badge&logo=antdesign&logoColor=white
[Antd-url]: https://ant.design/
[Three.js]: https://img.shields.io/badge/three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white
[Three-url]: https://threejs.org/
[FRM-badge]: https://img.shields.io/badge/Ficsit_Remote_Monitoring-FA9549?style=for-the-badge
[FRM-url]: https://ficsit.app/mod/FicsitRemoteMonitoring
[Parser-badge]: https://img.shields.io/badge/satisfactory--file--parser-CB3837?style=for-the-badge&logo=npm&logoColor=white
[Parser-url]: https://www.npmjs.com/package/@etothepii/satisfactory-file-parser
