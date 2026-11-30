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

**Installer.** Download `Satiscope-Setup-<version>.exe` from the [latest release](https://github.com/douwekoot/Satiscope/releases/latest) and run it. It installs per user, without admin rights, and can set up FRM, its autostart, a firewall rule and the world map.

> [!NOTE]
> The installer is not code-signed. If SmartScreen warns, choose More info, then Run anyway.

**Updates.** The app checks GitHub Releases every 6 hours and offers new versions in Settings > Updates. While the repo is private, add a read-only GitHub token there. It is stored encrypted.

**From source:**

1. Clone the repo and install packages:
   ```sh
   git clone https://github.com/douwekoot/Satiscope.git
   npm install
   ```
2. Enable FRM's web server autostart in the game, or run `/frm http start` after loading a world.
3. > [!IMPORTANT]
   > FRM listens on all network interfaces. Block port 8080 inbound in an administrator PowerShell:
   > ```powershell
   > New-NetFirewallRule -DisplayName "Block FRM 8080 inbound" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Block
   > ```
4. *(optional)* Copy `companion.config.example.json` to `companion.config.json` or `%APPDATA%\Satiscope\config.json`. It lists every setting.
5. *(optional)* `npm run map:fetch` downloads the world map. `npm run map:extract` builds a sharper one from your game install (needs the .NET 10 SDK).

<p align="right">(<a href="#readme-top">back to top</a>)</p>



<!-- USAGE EXAMPLES -->
## Usage

```sh
npm start        # app at http://127.0.0.1:8091/
npm run app      # desktop window
npm run demo     # recorded data, no game needed
```

Useful flags: `--port`, `--interval`, `--headless` (no window). When the game isn't running, the map uses the newest save.

* **Work** suggests tasks per area and takes your own. **Export** and **Import** use a `.stsc` file ([format](docs/work-list-format.md)).
* **Backups** copy your newest saves to `%APPDATA%\Satiscope\backups`. To restore, copy one back into your save folder.
* The local HTTP API is in [docs/client-api.md](docs/client-api.md).
* The server binds to `127.0.0.1` only. Satiscope never reads or sends the FRM auth token.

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
