<a id="readme-top"></a>

<!-- PROJECT SHIELDS -->
<!--
*** I'm using markdown "reference style" links for readability.
*** Reference links are enclosed in brackets [ ] instead of parentheses ( ).
*** See the bottom of this document for the declaration of the reference variables
*** for contributors-url, forks-url, etc. This is an optional, concise syntax you may use.
*** https://www.markdownguide.org/basic-syntax/#reference-style-links
-->
[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url]
[![LinkedIn][linkedin-shield]][linkedin-url]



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

Satiscope is a local [Satisfactory](https://www.satisfactorygame.com/) companion. It uses [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring) (FRM) for a live dashboard, tips, alerts, a work list and an interactive map. The map uses the latest save when the game isn't running.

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

**Installer.** Download `Satiscope-Setup-<version>.exe` from the [latest release](https://github.com/douwekoot/Satiscope/releases/latest) and run it. It installs for your Windows user and needs no admin rights. It can also set up FRM, FRM autostart, a firewall rule and the world map.

> [!NOTE]
> The installer is not code-signed, so Windows SmartScreen may warn. Choose More info, then Run anyway.

Your choices are saved in `%APPDATA%\Satiscope\config.json`. Run the installer again to change them.

**Updates.** The app checks GitHub Releases every 6 hours and offers a newer version in a notice and in Settings > Updates. Installing downloads the new installer, checks its SHA-256 and runs it silently. Each release needs a `.sha256` file next to the installer. While the repo is private, paste a read-only GitHub token in Settings > Updates. It is stored encrypted for your Windows user.

To build the installer yourself, run `npm run app:installer` (needs [Inno Setup](https://jrsoftware.org/isinfo.php): `winget install JRSoftware.InnoSetup`).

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
5. *(optional)* Copy `companion.config.example.json` to `companion.config.json` or `%APPDATA%\Satiscope\config.json` and edit settings.

   | Key | Default | Function |
   |---|---|---|
   | `world` | `null` | Limit autostart to a world |
   | `host` | `http://127.0.0.1:8080` | FRM address |
   | `port` | 8091 | Local app port |
   | `interval` | 30 | Poll interval in seconds (minimum 5) |
   | `saveDir` | `null` | Save folder (defaults to the game save directory) |
   | `app` | `true` | Open in desktop app; false opens browser and tray |
   | `areas` | | Work options |
6. *(optional)* Download the world map image:
   ```sh
   npm run map:fetch
   ```
   For a sharper map when zoomed in, run `npm run map:extract` (needs the .NET 10 SDK). It reads the 8192 px map from your own game install and saves it locally. The map uses it automatically.

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- USAGE EXAMPLES -->
## Usage

```sh
npm start
```

Open `http://127.0.0.1:8091/`. The desktop app opens it too.

| Flag | Default | What it does |
|---|---|---|
| `--config <file>` | see Installation | Settings file |
| `--interval <s>` | 30 | Poll interval (minimum 5 seconds) |
| `--host <url>` | `http://127.0.0.1:8080` | FRM address |
| `--port <n>` | 8091 | Local app port |
| `--no-serve` | off | Disable the server |
| `--headless` | off | Core only: no console summary, no window |
| `--save-dir <dir>` | game save directory | Offline map save location |
| `--demo` | off | Replay recorded FRM data instead of the game (`npm run demo`) |
| `--demo-alerts` | off | With `--demo`: raise each alert in turn |

**Pages.**

* **Dashboard:** favourites, problems (Mark fixed, Snooze) and items. **Simple** shrinks it to one screen for a window beside the game: the map, the top problem, the next few, key figures and your open tasks. Click anything to open it in the full view.
* **Overview:** items per minute, your factories and what each makes and uses, and charts over time.
* **Map:** see below.
* **Work:** tasks, see below.
* **Power:** consumption, max consumption and capacity as in the game, a forecast, and power over time.
* **Transport:** trains for now.
* **Storage:** every container (full, unchanged or empty) and stock per item.
* **Settings:** history, backups and updates.

Charts show 1 h, 24 h or 7 d. A tripped fuse or low batteries show as Power problems. While the window is not in front, alerts appear as notifications. The first map page is still at `/map`.

**Map.** Search for an area, machine, train or station and the map flies to it. **Layers** shows or hides machines, generators, storage, belts, pipes, rails, hypertubes, trains, stations, power lines, resource nodes, area names, the grid, players and pins. **Filters** narrow resource nodes (resource, purity, miner) and machines and generators (state, type). **Problems only** fades everything that is fine. Click any icon, line or node for its details. Layers, filters and the view are remembered. The switch at the bottom right changes between the Colour map and the Dark map.

When the game isn't running, the map uses the newest save. Save mode shows structures and connections, but not live states or power.

**Pins.** Click **Pin**, then the map, or right-click the map and choose **Add pin here**. Each pin has a title, a note and a kind. Pins are kept per world in this browser or app window. The arrow next to **Pin** exports them to JSON and imports them.

**Work.** Groups machines within 150 m into areas and suggests tasks for them. You can add your own projects, phases and tasks, drag tasks between them and check them off. Suggestions are hidden on All tasks until you tick **Show suggested**. **Export** and **Import** save your own work as a `.stsc` file ([format](docs/work-list-format.md)).

The largest production area is the **hub**. Configure it under `areas`:

| Key | Default | What it does |
|---|---|---|
| `hubName` | `"Main factory"` | Hub name |
| `stockFloor` | `null` | Hub floor for outpost deliveries; enables stock tasks and table |
| `suppliers` | `[]` | Outposts supplying the hub or power plants |
| `halls` | `[]` | Elevator stops that group storage across a floor |
| `localParts` | `false` | Add tasks to produce supplied parts on hub floors |

Floors follow Personnel Elevator stops. Storage counts as unused when it is empty or unchanged for 30 active game minutes.

**Tips.** Satiscope reports power and production issues, idle machines, stopped or derailed trains, full storage and shortages. Tips are rule-based. Repeats are limited, and tips pause with the game.

**Alerts.** The desktop app shows a Windows notification for:

- Fuse tripped on a circuit.
- Batteries empty within 10 minutes, or already empty.
- Train derailed.
- Storage full (off by default).

Each problem shows once, with a reminder every 30 minutes. There are no alerts while the app has focus or the game is paused. Clicking a notification opens the problem on the map. Change this in Settings. To try alerts without the game, run `npm run app -- --demo --demo-alerts`. Windows shows notifications only for the installed app.

**History.** About once a minute the companion saves power, machine counts, full storage, trains and the biggest item rate to `history.sqlite` in `%APPDATA%\Satiscope`. Nothing leaves your computer. It keeps 30 days by default. Change this in Settings or in the `history` block of your settings file (0 days turns it off and deletes it).

**Backups.** The companion copies the newest save of your three most recent worlds to `%APPDATA%\Satiscope\backups\<save name>\` at startup and every 30 minutes. It copies only changed saves and keeps the newest 20 per world. It never changes your game's save folder. Settings > Backups lists copies and has **Back up now**. To restore, close the game and copy a backup into your save folder.

**API.** The app reads a local HTTP API on `127.0.0.1`, described in [docs/client-api.md](docs/client-api.md). Use it for scripts or another front end. `npm start -- --headless` runs the core alone.

**Desktop app**

```sh
npm run app                        # own window; starts or reuses the companion
npm run app:build                  # portable exe, no install needed
npm run app:installer              # installer for releases
npm run app:shortcuts              # Desktop and Start menu shortcuts (-- remove to undo)
```

Set `"app": false` to use the browser and a tray icon instead.

**Start automatically.** The installer can add this. From source:

```sh
npm run autostart:install     # watcher at Windows logon
npm run autostart:uninstall   # remove it
```

The watcher starts the companion when a world loads and stops it when you quit. Use `--session "<world>"` to pick a world or `--no-app` to skip the window.

**Development.** `npm run dev` rebuilds the app on every edit (`npm run dev:demo` uses recorded data). Press F5 to see changes.

**3D models.** Open `http://127.0.0.1:8091/model?f=<slug>`; the slug is the area name in lowercase with dashes. With the game and companion running, save the game, then:

```sh
npm run model:extract -- --list            # slugs of the production areas
npm run model:extract -- rotor-factory     # writes public/models/rotor-factory/as-built.json
```

Rebuild designs go in `public/models/<slug>/rebuild.json`; `npm test` checks their balance. Models stay on your machine.

**Security.**

* The local server binds to `127.0.0.1` and accepts only `127.0.0.1` or `localhost` hosts.
* FRM listens on all interfaces. Block it in Windows Firewall (see Installation).
* Satiscope uses read-only FRM endpoints. It never reads or sends the FRM auth token.
* Electron uses a sandboxed page with no Node.js or preload. It loads only `http://127.0.0.1:<port>`.

_For all settings keys, please refer to [companion.config.example.json](companion.config.example.json)_

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- ROADMAP -->
## Roadmap

- [x] Live summary and tips in the terminal
- [x] Interactive factory map, with save-file fallback when the game isn't running
- [x] Work areas, Floor stack and Section view
- [x] 3D models (as built and rebuild designs)
- [x] Desktop app and autostart
- [x] Installer and updates through GitHub Releases
- [x] Saved history, power forecast and save backups
- [x] Work list import and export

See the [open issues](https://github.com/douwekoot/Satiscope/issues) for a full list of proposed features (and known issues).

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- CONTRIBUTING -->
## Contributing

Contributions are welcome. Open an issue for a feature idea or enhancement, or fork the repo and submit a pull request.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Run the tests (`npm test`, no game needed). Browser tests for the map: `npm run test:e2e` (once per machine: `npx playwright install chromium`)
5. Push to the Branch (`git push origin feature/AmazingFeature`)
6. Open a Pull Request

<p align="right">(<a href="#readme-top">back to top</a>)</p>

### Top contributors:

<a href="https://github.com/douwekoot/Satiscope/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=douwekoot/Satiscope" alt="contrib.rocks image" />
</a>



<!-- LICENSE -->
## License

Distributed under the MIT License. See `LICENSE` for more information. Satisfactory and its art belong to Coffee Stain Studios; the world map image that `npm run map:fetch` downloads stays on your machine and is never committed.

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
* [Roboto](https://fonts.google.com/specimen/Roboto) (Apache License 2.0)
* [Archivo](https://fonts.google.com/specimen/Archivo) (SIL Open Font License, old map page)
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
[linkedin-shield]: https://img.shields.io/badge/-LinkedIn-black.svg?style=for-the-badge&logo=linkedin&colorB=555
[linkedin-url]: https://linkedin.com/in/douwekoot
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
