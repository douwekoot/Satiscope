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
| `docs/technical-overview.md`                       | How the parts fit together, for people new to the code. Module detail is in `docs/architecture/`.                                                                                                |
| `docs/roadmap.md` | The 2.0 plan: stages, tasks and what counts as done. Statuses live on the roadmap page only. `docs/roadmap-archive.md` is the old one, up to 1.1. |
| `docs/decisions.md` | Settled decisions. Update in the same change that settles something. |
| `docs/bugs.md`, `docs/test-slot.md`                | One bug list (date, area, what, status) and the weekly untested-features routine.                                                                                                                  |
| `docs/sharing.md`                                  | Sharing with friends: tunnels, invites, what friends can see and do. Update with `src/share.js` and `src/tunnel.js`. The bare address is public: guests read, and write the board only while the host picked Editor. Every world has its own link (`src/sharehub.js`).                                                                                |
| `docs/design-system.md`                            | **Read before any UI work in `web/`.** The design system rulebook: tokens, component rules, patterns, writing rules, do and don't, checklist. Also available as the `satiscope-design` skill.      |
| `PRODUCT.md`                                       | Users, purpose, constraints and product principles (Impeccable product context).                                                                                                                   |
| `services/link-directory/README.md` | The link directory service on Google Cloud Run: how it runs, its limits. |
| `docs/website.md` | The public website (`site/`, satiscope.app): how it is published and what was done at launch. |
| `docs/satiscope-mod.md` | Our own mod without SML (replaces FRM): conditions, first test, plan, build setup. |
| `docs/installer.md` | The Windows installer: our own screens on Inno Setup, the game setup steps, how it is tested. Update with `build/installer/` and `scripts/setup.js`. |
| `docs/video.md` | The launch video: how to film it again, add a scene, publish it. |
| `docs/versioning.md`                               | Version numbers: SemVer stored form and short display form (`0.1-a2`, `0.1-b1`, `0.1`), when they go up, release tags, dev build tags, the demo fake update.                                       |
| `docs/release-notes/TEMPLATE.md` | **Read before writing a changelog.** Headings, how to write a line, closing text. One file per version beside it. |
| `docs/work-list-format.md`                         | The `.stsc` work list file format (export/import of the Work page, `web/src/workfile.js`). Update with it.                                                                                         |
| `docs/plugins.md` | The plugin system: manifest, permissions, safety, API, pages, curated list. Update with `src/plugins/`. |
| `docs/client-api.md`                               | The client API: every `/api/*` endpoint, SSE events, settings, history. Update with `src/server.js`.                                                                                               |
| `docs/licences.md`                                 | Licences of everything that ships, game art position. Run `node scripts/third-party-notices.js` after a library change.                                                                            |
| `docs/user-guide.md`                               | Short guide for players. Keep it in step with the README. Common problems are in `docs/troubleshooting.md`.                                                                                                                                         |
| `DESIGN.md`                                        | Design system map: tokens, named rules, do's and don'ts (compact; read first). Dark, Ant Design, Roboto with Roboto Flex titles, orange for attention, teal for selection.                                               |
| `docs/design-language.md`                          | Full design language: tokens, status icons, layout, component patterns, open points.                                                                                                               |
| `.impeccable/design-full.md`                       | Component and layout detail; edit that here. Written 2026-11-28, so its colours, type and corners predate the 2026-12-22 redesign: `DESIGN.md` wins. |
| `.impeccable/design.json` | Machine-readable design tokens.                                                                                                                           |
| `docs/design-references.md`                        | Ant Design agent tools (MCP server in `.mcp.json`, CLI, llms.txt), Impeccable for audits, banned clichés.           |

## Commands

```sh
npm start                  # builds the new app, then poll + summary + tips, server on 127.0.0.1:8091 (app at /)
npm start -- --once        # one cycle, no server (quick live check)
npm start -- --compare     # read every endpoint from our mod and FRM, list what differs, stop (--compare-out; docs/satiscope-mod.md)
npm test                   # node --test, uses fixtures in test/fixtures (no game needed)
                           # CI: .github/workflows/test.yml runs it and test:e2e on PRs into dev (Linux, Node 24)
npm run demo               # companion on the recorded fixtures (--demo): map, tips, Work layer, any OS, no game
                           # add -- --demo-alerts for a looping script of problems that raises every alert
npm run test:e2e           # Playwright map tests in e2e/ against --demo on port 8191 (npx playwright install chromium once)
npm run web:build          # new app (web/, React + Ant Design + Vite) into public/app/ (gitignored); start, demo, app, the packaged builds and test:e2e run it first
npm run web:watch          # rebuild public/app on every change while working on web/
npm run dev                # web:watch plus the companion (scripts/dev.js): edit, press F5, no restart; dev:demo uses the recorded data; flags pass through
npm run testing            # dev:demo plus --demo-update (a made-up newer release shows the rail update button); for the testing branch
node scripts/roadmap.js     # the 2.0 plan as JSON; --ops lists the writes that bring the roadmap page in step (satiscope-roadmap skill)
node scripts/second-opinion.js "<question>" [file...] [--diff <range>]   # Gemini tries to disprove it; tracked files only, paid per call (docs/agent-context.md, Automated cycle)
npm run map:bench          # times dragging, zooming and polls of the Map page on a made-up big factory (--machines, --zoom, --profile, --shots; build first)
npm run demo:site          # public demo as static files in dist/demo-site (app + web/demo/shim.js: replays a recorded round of --demo-alerts and answers the buttons in the browser); the website workflow publishes it at satiscope.app/demo/. Fetches the game art into the built site only. A new app /api call or game image path needs a look there
npm run video              # films the launch video from dist/demo-site into dist/video (docs/video.md); scenes in scripts/video/scenes.js, the music (a CC0 track) and computed sound effects in sound.js; run demo:site first; -- --sound redoes only the sound
npm run docs:site          # docs.satiscope.app as static files in dist/docs-site, from the user pages in docs/ (GROUPS in scripts/build-docs-site.js)
npm run view:site          # the viewer for sharing through satiscope.app as static files in dist/view (the app + web/view/shim.js, fed by the relay; services/relay publishes it). A new app /api call a friend may make needs a look there and in src/friendrelay.js
npm run website            # satiscope.app as static files in dist/website: site/ with the GitHub releases written into the Releases page; -- --serve shows it at http://127.0.0.1:8141/
npm run map:fetch          # download world map image to public/assets/ (gitignored)
npm run map:extract        # HD world map (8192 px) from the installed game's own files into %APPDATA%/Satiscope/assets/world-map-hd.jpg (needs .NET 10 SDK; tools/map-extract; the map prefers it over world-map.jpg)
npm run buildings:extract  # real building models from the installed game's Paks into %APPDATA%/Satiscope/assets/models (.NET 10 SDK; docs/3d-view.md)
npm run extractor:build    # publish tools/building-export as a self-contained exe into build/extractor (.NET 10 SDK); app:installer runs it
npm run mod:pack           # mod package for the installer from Alpakit's output, without debug files (-- <folder> --build <changelist>; also writes the upload file and mod/release.json; docs/satiscope-mod.md)
npm run flow:check         # factory simulator against the newest save: predicted machine speeds next to the ones the save measured (reads files only; --save, --state, --docs, --why <id>, --json)
npm run flow:suggest       # rebuild suggestions for the newest save, ranked by predicted gain (reads files only; --save, --state, --docs, --top, --seconds, --json)
npm run watch              # autostart watcher (src/autostart.js)
npm run app                # desktop app: Electron window on the map, starts or reuses the companion; from source it
                           # rebuilds web/ on change (scripts/dev-app.js), reloads the window and restarts its own companion on src/ changes (not while sharing is on)
npm run app:once           # the same window without watching
npm run app:icon           # redraw electron/icon.png + icon.ico
npm run app:build          # portable exe in dist/ (electron-builder, config in package.json "build", asar off)
npm run app:linux          # Linux AppImage in dist/ (local only, not released)
npm run app:installer      # release installer dist/Satiscope-Setup-<version>.exe (Inno Setup 6.7+, build/satiscope.iss)
npm run app:installer-art  # redraw the installer's pictures (build/installer/img) with Playwright's Chromium
npm run app:shortcuts      # Desktop + Start menu .lnk to dist/win-unpacked/Satiscope.exe (-- remove)
npm run autostart:install  # / autostart:uninstall, Startup-folder launcher
```

## Architecture

One headless Node core (`src/`) serves a local HTTP API. Electron, browser and phone are thin clients. **Before
changing a module, read its entry in the matching file.**

| File | Modules it describes |
|---|---|
| `docs/architecture/core.md` | `src/`: frm, source, livesource, contract, frmsocket, frmgate, modfeed (FRM/mod access), poller, config, worlds, backups, savesource, save, geometry, laststate, game, server, core, index, history, eventlog, icons, demo; `e2e/` |
| `docs/architecture/rules-engines.md` | `src/`: analysis, tips, alerts, areas, areaids, levels, simulator, rebuild suggestions, saverepair, model (3D), forecast, resources, sftplan, vehicles, sink, doctor |
| `docs/architecture/server-sharing-plugins.md` | dedicated server, players, sharing and tunnel, Work board, Discord, plugins |
| `docs/architecture/web.md` | `web/` (React + Ant Design), the map and its layers (Predicted speed is one), Rebuild and Flow pages, `public/` (map worker, plugin SDK), `site/`, `docs-site/`, map performance |
| `docs/architecture/desktop.md` | `electron/`, minimap overlay, autostart watcher, updater, installer, signing |

## Rules (don't re-ask, don't break)

- **Roadmap:** run the `satiscope-roadmap` skill when you start work, get stuck or finish. It sets your task's status on the
  live 2.0 roadmap page. Hooks check this in sessions on Douwe's PC (`docs/agent-context.md`, Terminal sessions). Cloud
  threads run no hooks, so there it is up to you.
- **Security:** every local server binds to `127.0.0.1`, never `0.0.0.0`, including the share listener on 8092, which is reachable only through a tunnel the host starts. FRM listens on all
  interfaces; the README tells users to block its port inbound in Windows Firewall. Keep that advice. Never print or
  copy the FRM token.
- **Electron renderer stays sandboxed:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no
  preload, no permissions. The window is frameless (`frame: false`): `web/src/main.jsx` draws the title bar and
  caption buttons, which navigate to `/__window/minimize|maximize|close` (and `dismiss`, `addshared` for a friend's factory); `harden()` in `electron/main.cjs` cancels that
  navigation and acts (no preload, no IPC). Only `http://127.0.0.1:<port>` loads in app windows; other http (s) links go to
  `shell.openExternal`, everything else is dropped. Don't add a preload or IPC without a clear need.
- **A friend's factory** is data the companion reads (`src/friendfactories.js`), never a page the app loads.
- **No AI in the product.** Tips and advice are rule-based only. Don't add or pitch LLM features.
- **3D views:** three.js is bundled with the app (`web/`), never loaded from a CDN. Rebuild designs must pass `balance` in
  `npm test`.
- **Any world, any install:** no world names, personal plans, paths or factory models in code or defaults; put
  them behind config keys with generic defaults.
- **Game art stays local:** the wiki world map goes to `public/assets/` (gitignored). Don't commit it.
- Trust live FRM responses over FRM docs; inspect real values before setting thresholds.
- Paused game: keep the summary, hold tips (data is frozen).
- UI work: load the `satiscope-design` skill (or read `docs/design-system.md`) first and run its checklist at the end.
- UI design follows `DESIGN.md` and `docs/design-language.md`: Ant Design components only, dark only, Roboto with
  Roboto Flex titles, square corners, orange for attention (never button fills), teal for selection and running except in side menus, brand and title bar (grey and orange), red only for no power / derailed,
  states differ by shape too, exceptions carry reference marks († §) on sheet and map. No gradients, glows or
  hero-plus-cards layouts.
- Icons: Ant Design Icons stay for every icon already in use; new icons come from Tabler Icons (`@tabler/icons-react`, a
  devDependency like the other bundled libraries). Never swap an existing icon for a Tabler one.
- Git: work directly on `dev`; no feature branches or worktrees (Douwe, 2026-12-12). `main` is the default branch and only gets releases (2026-12-25). Commit and push to `dev` without asking once `npm test` and `npm run web:build` pass. Releases, merges into `main` and anything public need Douwe's OK. `.impeccable/` local state (mocks, review,
  audit, questions, caches, `config.local.json`) is ignored by Impeccable's own `.gitignore` files.

- **FRM access:** every FRM request goes through `source.fetch`, or it can crash the game. Never cancel a queued one.
  Never query FRM beside the companion while the game runs.
- **The game's save folder** is only read, except by restore (game closed, current save copied first). Never delete there.
- **Dedicated server:** never test against a real one. Don't weaken the safety rules in `server-sharing-plugins.md`.
- **Sharing, the cloudflared download and the plugin sandbox:** don't weaken their rules in `server-sharing-plugins.md`.
  Never give plugins a write endpoint.
- **Secrets** (FRM, server and updater tokens) are never logged or returned by an endpoint.
- **Map performance:** keep per-frame work in `draw()` cheap and React state out of pointer moves.
- **Animations** follow `web/src/motion.js` (Settings > Display). CSS stops by itself under `no-motion`; script-driven
  motion must check the setting. The minimap overlay is never focused, so only `off` stops it.
- **New per-world `useStore` keys** go in `WORLD_KEYS` (`web/src/worldscope.js`).

## Keeping docs current

When behaviour, flags, endpoints or design rules change, update the matching doc in the same change:
`README.md` for users, `docs/architecture/` for module detail (this file only for rules, commands and the module map),
`.impeccable/design-full.md` for visual detail (and the `DESIGN.md` map when tokens or named rules change),
then refresh `.impeccable/design.json` (`/impeccable document`).
