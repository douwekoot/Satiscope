# Satisfactory Companion

A local companion for [Satisfactory](https://www.satisfactorygame.com/) on Windows. It reads your factory
from the [Ficsit Remote Monitoring](https://ficsit.app/mod/FicsitRemoteMonitoring) (FRM) mod while you play,
prints a compact summary with short tips, and serves an interactive map of your whole factory at
`http://127.0.0.1:8091/` (in your browser or its own desktop window). When the game isn't running, the map
falls back to your newest save file.

Works with any world and any mod list: FRM is the only mod it needs. Modded buildings show up wherever FRM
reports them. It only reads; it never changes your game or save.

This is a fan project, not affiliated with Coffee Stain Studios.

## Requirements

- Windows 10 or 11 with Satisfactory 1.0 or later.
- The **Ficsit Remote Monitoring** mod, installed with the
  [Satisfactory Mod Manager](https://smm.ficsit.app/).
- [Node.js](https://nodejs.org/) 20 or later.

## Install

```sh
git clone https://github.com/douwekoot/SatisfactoryCompanion.git
cd SatisfactoryCompanion
npm install
```

In the game, turn on FRM's web server autostart (**Main Menu → Options → Mods → Ficsit Remote Monitoring →
autostart**), or type `/frm http start` in the chat after loading a world. FRM listens on port 8080.

FRM's web server listens on all network interfaces. To keep it off your network, block it in the firewall
(run PowerShell as administrator, once):

```powershell
New-NetFirewallRule -DisplayName "Block FRM 8080 inbound" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Block
```

## Settings

Everything works without a settings file. To change defaults, copy `companion.config.example.json` to
`companion.config.json` (in the project folder) or to `%APPDATA%\SatisfactoryCompanion\config.json` (also
read by the packaged app), and edit it. Command-line flags override it; `--config <file>` points at another file.

| Key | Default | What it does |
|---|---|---|
| `world` | `null` | Autostart only for this world (the session name); `null` means any world. |
| `host` | `http://127.0.0.1:8080` | FRM address (change it if you moved FRM's port). |
| `port` | 8091 | Local map server port, bound to 127.0.0.1 only. |
| `interval` | 30 | Seconds between polls (min 5). |
| `saveDir` | `null` | Save folder for the offline map; `null` is `%LOCALAPPDATA%\FactoryGame\Saved\SaveGames`. |
| `llm` | `false` | Extra tips through the Claude Code CLI (see below). |
| `areas` | | Options for the map's Work layer, see **Work** below. |

## Run

```sh
npm start                          # summary + tips in the terminal, map at http://127.0.0.1:8091/
npm start -- --open                # open the map in your browser
npm start -- --llm                 # extra tips from `claude -p` (uses your Claude login, max once per 5 min)
npm start -- --once                # one cycle, then exit (no server)
npm start -- --config my.json      # another settings file
```

| Flag | Default | What it does |
|---|---|---|
| `--config <file>` | see Settings | Settings file. |
| `--interval <s>` | 30 | Seconds between polls (min 5). |
| `--host <url>` | `http://127.0.0.1:8080` | FRM address. |
| `--port <n>` | 8091 | Local map/tip server, bound to 127.0.0.1 only. |
| `--no-serve` | off | Terminal only, no local server. |
| `--llm`, `--llm-cooldown <min>` | off, 5 | Optional AI tips through the Claude Code CLI. |
| `--save-dir <dir>` | `%LOCALAPPDATA%\FactoryGame\Saved\SaveGames` | Where to find saves for the offline map. |

`--llm` runs the installed [Claude Code](https://claude.com/claude-code) CLI (`claude -p`) with a compact
summary, at most once per 5 minutes; it uses your own Claude login and no API key.

Tips also show on the map and on a browser page at `http://127.0.0.1:8091/tips`, with a "Read aloud"
option and the same reference marks.

## Desktop app

```sh
npm run app                        # map in its own window, companion behind it
npm run app -- --port 8092 --llm   # any companion flags
npm run app:build                  # portable dist/FactoryMap-<version>-portable.exe (no install needed)
npm run app:shortcuts              # Desktop + Start menu shortcuts to the built app (-- remove to undo)
```

`npm run app` opens the map in an Electron window titled **Factory Map** (no browser tab). It starts the
companion with the given flags, waits until `/api/status` answers, then loads
`http://127.0.0.1:<port>/`. If a companion already runs on that port (for example from autostart), the app
uses it and leaves it running when you close the window. A companion the app started stops with it. Size and position are remembered in
`%APPDATA%\Factory Map\window-state.json`. A second `npm run app` focuses the open window.
The 3D model links open as app windows; links to other sites open in your default browser.
While running from source, F5 / Ctrl+R reloads and F12 / Ctrl+Shift+I opens the developer tools.
The icon is drawn by `npm run app:icon` (`electron/icon.png`, `icon.ico`).

`npm run app:build` (electron-builder) makes a single portable exe in `dist/` that takes the same flags, for
example `FactoryMap-0.1.0-portable.exe --llm`. It needs no Node.js. It unpacks itself on every start, which
takes about 20 s; `dist\win-unpacked\Factory Map.exe` starts at once. The build includes the world map image
if `npm run map:fetch` put one in `public/assets/`, so keep the exe to yourself (`dist/` is gitignored).
It isn't code-signed, so Windows SmartScreen may ask once.

`npm run app:shortcuts` (after a build) puts a **Factory Map** shortcut on your Desktop and in the Start menu,
so typing "Factory Map" in Start finds it. Both open `dist\win-unpacked\Factory Map.exe` (no unpack wait);
a rebuild keeps them working. `npm run app:shortcuts -- remove` deletes both. Close the app before rebuilding,
since a running app locks its files in `dist\win-unpacked`.

## Start automatically

```sh
npm run autostart:install     # hidden watcher at Windows logon (also starts it now)
npm run autostart:uninstall   # remove it and stop the running watcher
```

The watcher (`src/autostart.js`) checks every 15 s. When the game runs with a world loaded (only the
`world` from your settings, if you set one), it starts the companion and opens the map app
(**Factory Map**) without taking focus from the game. When you quit, load another world, or FRM is silent
for 2 minutes, it stops the companion, and the map app closes by itself about 15 s later. If you close the
map window, it stays closed until the companion starts again. Logs are in `logs/autostart.log` and
`logs/companion.log`. Other options: `npm run autostart:install -- --session "<world>" -- --llm`;
add `--no-app` before the `--` for the companion without the map app. After updating, run
`npm run autostart:install` again so the running watcher picks up the change.

FRM only answers once its web server runs. Turn on its autostart in the game (**Main Menu → Options →
Mods → Ficsit Remote Monitoring → autostart**), or type `/frm http start` after loading.

While the game is paused, the companion keeps the summary but holds tips (the data is frozen).

## Map

Open `http://127.0.0.1:8091/`. The left sheet reads like a timetable: power used against capacity (the
tick marks peak demand), machines by state, trains and storage, items in short supply, and the latest
notes. Exceptions carry a reference mark, and the same mark sits on the map at the spot:

| Mark | Meaning |
|---|---|
| † | No power, fuse tripped, or power near the limit |
| ‡ | Idle machines (no input), drawn as hollow rings |
| § | Train stopped or derailed |
| ¶ | Storage full |
| * | Item in short supply |

Machine states differ in shape as well as colour: producing and backed up (output full) are filled dots,
idle is a ring, paused a square, no power a red dot with †.

Drag (or use the arrow keys) to pan, scroll or `+`/`-` to zoom, and click (or press Enter on the map) for
details; Esc closes them. **Layers** opens the layer and machine-type filters, **Sheet** hides the sheet.

Click a row under Machines or Logistics (or Tab to it and press Enter) to find those things on the map:
the rest of the map dims and each match gets a ring, even if its layer is switched off. If none is in
view, the map zooms to them. Click the row again or press Esc to clear it. Players who are offline are
not drawn.

**Work.** The **Work** button opens a to-do list for tidying up your factory and turns on the
*Work areas* layer. Machines within 150 m of each other form an area, drawn as a box with a code, a name
and the number of open tasks. The sheet lists the tasks in phases:

1. Power: a battery-backed circuit of its own and switched sections for every large factory; retire Biomass
   Burners, fuel idle generators.
2. Clear unused floors and storage.
3. Outposts: remove ones where nothing produces (and, with a stock floor set, deliver their products to it).
4. *(optional)* Each hub floor makes the parts it uses.
5. Connect idle miners and replace Mk.1 miners.
6. Fix factories that are short of input or backed up.

The largest production area is the **hub** (a production area with 80+ machines on 3+ floors is named
after `areas.hubName`, default "Main factory"). Set these in the `areas` section of your settings to follow a
plan of your own:

| Key | Default | What it does |
|---|---|---|
| `hubName` | `"Main factory"` | Name for the hub. |
| `stockFloor` | `null` | Elevator stop in the hub where outposts deliver their products as building stock (for example `"Personal Storage"`). Adds a delivery task per outpost and the **Building stock** table. A task clears once a storage on that floor holds every product of the outpost; the map can't follow belts, so a box you filled by hand counts too. |
| `suppliers` | `[]` | Outpost area names (as shown on the map, for example `"Fuel factory"`) that supply the hub or power plants instead: no stock task, and their products may come into hub floors. |
| `halls` | `[]` | Elevator stops whose storage hall spans the whole building (for example `"Factory Storage"`): every storage from that stop up to the next one counts as that floor. |
| `localParts` | `false` | Phase 4: a hub floor that takes in parts gets a task to build those lines on it (raw resources and supplier products excepted). |

Floors are named after your Personnel Elevator stops (for example "Floor 5 Factory Storage (114 m)").
Each machine and storage gets the stop of the nearest elevator at or below its height (storage in a
hall from `halls` goes to the hall). Storage counts as
**unused** when it's empty or its contents haven't changed for 30 minutes. Time while the game is paused
doesn't count, and the 30 minutes start when the companion starts. Unused storage is drawn as a hollow
square, and its details show how long it has been unchanged. A floor, or an area without an elevator,
where at least half of 3 or more storages are unused gets a task. A full container that items only pass
through can look unchanged, so check it before you remove it.

Under the tasks, **Floor stack** draws a side view of each building with elevator floors (the
hub first), seen across its long side (from the south or the west). Each floor is a line at its elevator stop, as wide
as what stands on it; elevators are ticked verticals, and every machine and storage sits at its real
height with the same shapes as on the map. The table under it lists the floors top first with machines
producing and storage unused; pick a floor to show its machines and storage on the map (and in the side
view), pick it again or press Esc to clear.

**Section.** The **Section** button (or a click on the small floor-stack drawing) swaps the map for a
full-screen side view of the building: the selected area if it has elevator floors, otherwise the
hub. Pick **South**, **West**, **North** or **East** to look from that side. Zoom and pan as on
the map (wheel or pinch, drag, arrow keys, + and -, **Fit**). Every floor is named on the drawing with
its height and counts; click a floor name to focus that floor (also on the map). Machines are labelled
in groups ("6 × Constructor · Screws") wherever there's room, so zoom in to see more. Hover a machine or
storage for what it is and its state; click it for the usual details. Press **Section** again for the map.

Along the bottom of the section, **3D models** lists the factories that have a model with a rebuild design
in `public/models/` (see **3D models** below). Click one to open its 3D model under the drawing (Rebuild view first; switch to As built
in its sheet, **Full page** opens it on its own); click it again to close the pane. The choice is remembered.

With `stockFloor` set, **Building stock** lists what each outpost delivers per minute at full speed, and
whether the stock floor holds it yet. An outpost's box lists its own recipes.

Click a task (or an area box) to zoom to that area and see its machines, power, floors, what it makes and
what it takes in. Tasks clear themselves once the data shows the work is done. Tick the box in front of a
task to check it off sooner: it sinks to the bottom of its phase, struck through, and no longer counts as open
on the map. Checks are kept in the browser and survive restarts; while the game is live, a check whose task the
data no longer reports is dropped, so a problem that comes back shows up again. A save file only gives
positions, so in Save mode the plan only flags small outposts.

**World background.** Run `npm run map:fetch` once to download the in-game world map (5000 × 5000) from
the Satisfactory wiki. It's game art, so it stays on your machine (`public/assets/` is gitignored); without
it the map draws on a plain ground.

Live data refreshes every poll. Geometry (belts, power lines, rails and so on) refreshes every minute, at once
when the game comes back after the map showed a save, and whenever you press **Refresh** in the toolbar. The companion loads the geometry as it starts, so the map
opens with it already there. Light and dark follow your system setting.

**When the game isn't running**, the map falls back to the newest `.sav` file (status "Save"; parsing
takes about 2 s). Save mode shows buildings, belts, pipes, rails, hypertubes and power lines. It has no
machine states, power figures or resource nodes, because the save doesn't store them in usable form, so
the Machines table shows dashes and the machine total in its header. If the newest save can't be read, the
map shows terrain only and the Notes section says so (hover the status for the parser's message).

### 3D models

Any production area can get a 3D model at `http://127.0.0.1:8091/model?f=<slug>` (the slug is the area
name in lowercase with dashes). **As built** shows exactly what stands there: every machine, belt, lift,
splitter, foundation and wall from the save, coloured by live state, with the required inputs (ores and
fluids per minute), the outputs and the machines.

With the game and the companion running, save the game, then:

```sh
npm run model:extract -- --list            # slugs of the production areas
npm run model:extract -- rotor-factory     # writes public/models/rotor-factory/as-built.json
```

It reads the newest save and the running companion's `/api/live`. To keep a copy of a factory before you
tear it down, copy the save and `http://127.0.0.1:8091/api/live` to files and later pass
`--save <file.sav> --live-file <live.json>`.

**Rebuild** is optional: a hand-made design in `public/models/<slug>/rebuild.json` (production lines x
clock, declared inputs, targets, placed machines, belt tiers), with notes in `notes.md`.
`npm test` checks that each design balances: every input
declared, no part short, the targets met and no belt over its tier.

## Tips

Rules run each poll: fuse tripped, power above 90%, machines without power or idle for about 1
minute, train stopped (not docked) for about 2 minutes or derailed, storage that just filled up, and
items consumed faster than they're produced. At most 3 tips per poll. Each issue is mentioned at most
once per 30 minutes. Machines with a full output count as "backed up" (normal when you overproduce)
and don't trigger tips.

## Security

- The local server listens on `127.0.0.1` only and rejects requests whose `Host` header isn't
  `127.0.0.1` or `localhost` (protection against DNS rebinding).
- FRM itself listens on all interfaces. Block it in Windows Firewall (see **Install**); change the rule if
  you change FRM's port.
- Only read endpoints are used. The FRM auth token is never read.
- The desktop app's page runs sandboxed (context isolation, no Node.js in the page, no preload). It only
  loads pages from `http://127.0.0.1:<port>`; other links go to your default browser (http/https only),
  and the page gets no camera, microphone or other permissions.

## Development

```sh
npm test
```

## License

MIT, see `LICENSE`. Satisfactory and its art belong to Coffee Stain Studios; the world map image that
`npm run map:fetch` downloads stays on your machine and is never committed.
