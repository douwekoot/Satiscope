# Satiscope mod (Foreman)

Our own mod, without the mod loader (SML), to give live data for everything with nothing to set up. It replaces Ficsit Remote Monitoring (FRM) once proven. Chosen for 2.0 (Douwe, 2026-12-28). FRM stays supported until then. Publishing it anywhere needs Douwe's OK.

It is named Foreman since 2027-01-01 (before: SatiscopeLink, with `getSatiscopeInfo`), and its source is in [douwekoot/Foreman](https://github.com/douwekoot/Foreman). The check tools stay in `mod/` here. Test results dated before that use the old name.

Status: compiled and packaged for Windows (Steam and Epic Shipping) on 2026-12-29. `mod-gate` ran in full on 2026-12-29: everything passed, after a fix that keeps our name out of the mod list SML writes into saves (see the evening tests). C++ walkthrough in [`docs/mod-cpp-notes.md`](mod-cpp-notes.md).

## Conditions (Douwe, 2026-12-28)

1. No effect on saves: a PC without Satiscope shows no warning and nothing breaks.
2. Fully automatic install.

If the game marks saves because of our mod, condition 1 fails. Bring that back to Douwe before building further. Reading the game's memory is the fallback.

## First test (2026-12-28, game 1.2.5.3, CL 588266)

Run with `mod/probe.mjs`, using plugin folders without code, other mods moved aside and a new test world.

- A plugin in `FactoryGame/Mods` is loaded without SML.
- The save is not marked as modded. A save from the modded profile reads as marked, so the check works.
- Loading that save without the plugin shows no warning.
- A plugin whose code is missing stops the game: an error box at start, then the game exits.

Still to check with the compiled mod: an old build behaves like the missing code did (belongs to `mod-guard`).

## Compiled mod gate test (2026-12-29, game `++FactoryGame+rel-main-1.2.6-CL-588266`, Engine `5.6.1`)

Run with the packaged `SatiscopeLink-Windows.zip` in `FactoryGame/Mods/SatiscopeLink` on `ModTest_probe`, all 19 other mods (including SML and FRM) moved aside.

- **Test 1 (loads without SML):** passed. `FactoryGame.log` logged `LogPluginManager: Mounting Mod plugin SatiscopeLink` and `LogHttpListener: Created new HttpListener on 127.0.0.1:8093`. (`LogSatiscope` itself only logs on port conflict in 0.1.0.)
- **Test 2 (`127.0.0.1:8093/getSatiscopeInfo`):** passed. Answered `HTTP/1.1 200` with `{"mod":"0.1.0","schema":1}`.
- **Test 3 (loopback binding only):** passed. `Get-NetTCPConnection -LocalPort 8093 -State Listen` showed `127.0.0.1:8093` only; requests to all four non-loopback IPv4 addresses timed out.
- **Test 4 (no extra listener opened by `StartAllListeners()`):** partially verified from `FactoryGame.log`: `LogHttpServerModule: Starting all listeners...` opened only `127.0.0.1:8093`; the game's other TCP listen port `::8888` was `LogReliableMessaging: Server streaming socket bound to port 8888`. Live no-mod port snapshot pending.
- **Test 5 (`Host` check):** passed. `Host: evil.example:8093` returned `HTTP/1.1 401` (`EHttpServerResponseCodes::Denied`, empty body); `Host: localhost:8093` returned `HTTP/1.1 200` with `{"mod":"0.1.0","schema":1}` (confirms case-insensitive `Host` lookup works).
- **Test 8 (save unmarked):** part 1 passed. Autosave `ModTest_autosave_1.sav` written while `SatiscopeLink` was loaded checked `Marked as modded: no`, `Mods in the save: none` (`node mod/probe.mjs check`). Part 2 (loading `ModTest_autosave_1.sav` without the mod) and Tests 6 (paused), 7 (5x in-game reload), 9 (alongside SML and other mods) and 10 (port 8093 already held) are still to run: after clean game exit (`LogExit: Exiting`), Windows's `GameInputRawInputProxy.exe` stayed alive under Steam's tracked process tree for AppID 526870, causing Steam to fail subsequent `-applaunch` attempts with `AppError_16` (`WaitingPrevProcess`).

### Evening tests (2026-12-29)

Test world only, with the same packaged mod. Pause and load-menu checks were done in the game window.

- **Test 4 (ports):** passed. Hosting without our mod, the game listens on `::8888` only. With it, `127.0.0.1:8093` is added.
- **Test 6 (paused):** passed, 20 of 20 requests, slowest 7 ms. A world started by `scripts/game.ps1 launch` is hosted, so Esc does not pause it. `-Solo` starts it without hosting.
- **Test 7 (reload):** passed, five reloads in one session. A request during loading gets no answer within 3 seconds. Only the same world was reloaded, not a different one.
- **Test 8 part 2 (save without the mod):** passed. A save made with only our mod loads in a game without mods, and the load menu shows no warning sign.
- **Test 9 (beside SML and the other installed mods, FRM included):** it loads and answers, but **SML writes `SatiscopeLink` into the save's mod list**. With SML and the same mods but without ours, loading that save shows "Satiscope Link is missing" with Confirm and Cancel. That broke condition 1 for players who use SML; fixed below. Without SML there is no list and no warning.
- **Test 10 (port taken):** passed. The game runs on and logs `unable to bind to 127.0.0.1:8093`. The mod does not retry when the port comes free. The next world load opens it.

SML lists every loaded mod except those in `IgnoredModReferences` on its world module (`SMLWorldModule.cpp`). That is a default inside SML, not a setting for other mods. Since then our mod adds only its own name to that list when SML is present (`LeaveOutOfSaveModList` in `SatiscopeServer.cpp`). Tested in the game with SML 3.12.1 the same evening: a new save lists the 26 other mods and not `SatiscopeLink`. Without our mod, the load menu shows no warning sign for it and pressing Load Game shows no warning. A save made with the older build keeps the entry until it is saved again with the new one.

After a normal exit, `GameInputRawInputProxy.exe` can keep running (seen twice, both times after a launch with our mod; not checked without it). Steam then still counts the game as running and the next launch fails. Ending it needs Douwe's OK.

Loading a save through the in-game menu hangs after a `game.ps1` launch, also without mods. "Exit to Main Menu" reloads the test world instead.

## Plan

### Mod (the Foreman repo)

- C++ only: no Blueprints, assets or added items. No SML dependency.
- The game loads plugins from `FactoryGame/Mods` itself ([docs](https://docs.ficsit.app/satisfactory-modding/latest/Development/Satisfactory/ModsWithoutSML.html)).
- Engine `HTTPServer` module (the game ships its DLL). GET only, read only, no token, no CORS headers. Port 8093.
- **Loopback only.** The game's `DefaultEngine.ini` binds listeners to every interface. Before opening the port, add an in-memory `ListenerOverrides` entry for 8093 that binds localhost. Never change `DefaultBindAddress` or call `StopAllListeners`.
- Accept only `Host: 127.0.0.1:8093` or `localhost:8093` (DNS rebinding).
- `getSessionInfo` is updated every 0.5 s from the core ticker (outside the factory tick), so a paused game still answers. The core ticker runs every 0.1 s so `/getChanges` timeouts and 250 ms batching stay responsive while paused.
- **Long polling (`/getChanges?since=<seq>&wait=<seconds>`):** every published snapshot whose UTF-8 bytes differ from the previous copy gets the next per-world `int64` sequence number (`Seq`). Requests with older `since` (or missing/invalid/`since > Seq`) answer immediately with `{"World":"<guid>","Seq":<latest>,"Changed":[...]}`. Up-to-date requests wait (default 20 s, clamped 1–25 s), collect changes for 250 ms before answering, and cap at 8 concurrent waiters (the 9th gets HTTP 503). All waiters are removed and answered with 503 in `Deinitialize`, and each callback is invoked exactly once. The companion's side is `src/modfeed.js` and the live path of `src/poller.js` (docs/architecture/core.md).
- HTTP handlers only queue work. Factory data is copied in `PostFactoryTick`, because other threads change buildables during the factory tick. `getSessionInfo` is served outside it, so a paused game still answers.
- Large factories: copy in slices with a time budget per tick. Hold `TWeakObjectPtr` between slices. On world unload, answer 503 and unbind.
- Collectibles and drop pods come from `AFGScannableSubsystem`, not loaded actors.
- Same endpoint names and JSON fields Satiscope reads from FRM. IDs must match save IDs. `getForemanInfo` gives mod version, schema version and the list of endpoints this build implements (`{"mod":"0.2.0","schema":1,"endpoints":[...]}`). The companion (`src/livesource.js`) only selects the mod when `schema` is known and `endpoints` covers every endpoint Satiscope reads; until then (including 0.1.0), FRM stays active.
- FRM is GPL-3.0: copy no code from it.
- Serves only with game authority (solo, host, dedicated server). Friends should need nothing; test it in co-op.

### What replaces SML

| SML did | Now |
|---|---|
| Refuse a wrong game version | Satiscope compares the game's build with the one the mod was made for, and takes the mod out when they differ |
| Install through the Mod Manager | Satiscope's installer copies one folder |
| Function hooks | None planned |

### Order

1. Set up the build and compile. The mod goes in the starter project's `Mods/` folder and is packaged with Alpakit.
2. Gate: loads without SML, save unmarked, port on 127.0.0.1 only, `Host` check, pause and world reload safe.
3. Field list per endpoint with units, and a contract test: [`docs/data-contract.md`](data-contract.md) and `src/contract.js` (done). Record missing fixtures through the companion.
4. `getSessionInfo`, `getPower`, sliced `getFactory`, then the rest, then long polling.
5. Companion: one source per session (mod, else FRM, else save): `src/livesource.js` (done).
6. Item icons: `src/icons.js` now fetches item icons on demand from the Satisfactory wiki (cached locally, one job at a time, atomic writes), after looking in FRM's folder while FRM is supported (done). Pak extraction through `tools/building-export` can replace the wiki fetch later once a `.NET 10` SDK build adds texture export.
7. Installer and updater: add, update and remove the folder. Then dedicated server builds.

### Build setup

Done on the home PC (2026-12-29):

- Visual Studio 2022 Build Tools with the MSVC 14.38 compiler, Windows 10.0.26100 SDK, .NET 4.8.1 SDK and .NET 8 runtime.
- Unreal Engine CSS 5.6.1 at `D:\SatisfactoryModding\UnrealEngine-CSS`.
- Wwise 2025.1.6.9117 at `D:\Wwise2025.1.6.9117`, integrated into the starter project with SoundBanks generated.
- Starter project (SML v3.12.1 with Alpakit) at `D:\SatisfactoryModding\SatisfactoryModLoader`, project files generated and `FactoryEditor` (Win64 Development) built.
- Packaged Windows archive (Steam and Epic Shipping, no SML DLL dependency verified via `dumpbin /dependents`): `D:\SatisfactoryModding\SatisfactoryModLoader\Saved\ArchivedPlugins\SatiscopeLink\SatiscopeLink-Windows.zip`.

The Linux toolchain waits for the dedicated server build. Build commands are in [`docs/mod-cpp-notes.md`](mod-cpp-notes.md). Cannot be built in the cloud: leaving SML out of the mod does not shrink the setup, because the game's headers come from the starter project.

## Waiting for a game test

Collected tests to run once Douwe confirms the PC is free. No task is marked done until its items here pass in the game.

Order for one session, so that the game starts as few times as possible. Every start needs Douwe's yes, and Douwe names the worlds that may be copied. The originals are never opened.

1. With the game closed, unpack the newest `Foreman-Windows.zip` into `FactoryGame/Mods/Foreman`. Leave the other mods in: the copied world needs them, and the runs with and without our mod then differ in one thing only.
   Copy the chosen world as `ModTest_<name>.sav` and also change the session name inside the copy, in the header and in the compressed body. The game names autosaves after that name, so a plain copy can autosave over the original's. Right after loading, `getSessionInfo` must show the new name. If it shows the old one, close the game normally before the first autosave.
2. Small ModTest world: `mod-power`, including the switch and the `-Solo` pause check.
3. World switch: go from there to the copied advanced world without leaving the game.
4. Copied advanced world: `node mod/check-answers.mjs`, then compare part A with the game's own screens.
5. Save in the game, then `node mod/game-test.mjs ids <that save>`: building IDs must all be in the save.
6. `node mod/game-test.mjs soak 10` on the largest copied world. Memory must level off.
7. Frame time on that same world from one spot: the game's own frame counter with the mod, then a second start without it. The game log also names every endpoint that held the game up for more than 2 ms in one tick (`<endpoint> took N ms in one tick`).
8. `npm start -- --compare` on the copied world, paused. Each difference is fixed or explained here (`compare`).
9. Take `Foreman` out of `Mods/` again and compare the original saves with their backup.

### Results of 30 December 2026 (ModTest and a copy of an advanced world)

Passed:
- All 30 endpoints pass `check-answers.mjs` in both worlds, with 351 machines, 2,505 belts and 10 trains in the advanced one.
- Every building ID `game-test.mjs ids` compares is in the save, none double. That was the save the copy was loaded from, not one saved during the test, so buildings placed after loading are not covered.
- The world switch from the menu: new `SessionName` and data, no hang. Start the game from Steam for this test: with `game.ps1 launch -Save`, the main menu loads that save again each time.
- `IsPaused` turns `true` under `-Solo`.
- By eye against the game: power figures of a group of 12 circuits (`Circuits[0]` does hold the group totals), a power switch off and on, blown fuses and their reset, Space Elevator parts, HUB milestone, inventory, worn equipment, two Dimensional Depot items, a constructor, a pump, and a train's stops and next station. After docking, `TrainStation` is the next stop, as in the game.
- `getResourceNode` gives 696 nodes in both worlds, with the player in different places.
- 10 minutes of asking everything: 17,820 answers, 0 failed. The game went from 8.9 to 9.7 GB and stayed at 9.6 to 9.8 GB in the last six minutes.

Found:
- `getPlayer` said `Online: false` while the player sat in a train. The code now also looks at the vehicle; check it again in a train.
- Over 2 ms in one tick: `getProgression` (7 to 11 ms), `getPowerSlug` (3 to 4 ms), `getBelts` once 3.2, `getArtifacts` 2.4 to 2.6 and `getFluids` once 2.2. Mostly right after loading.
- In the main menu the mod answers `getSessionInfo` with `SessionName: null`.
- The session name is in the save three times: in the header, in `mSaveSessionName` and in `mReplicatedSessionName`. Change all of them in a copy, or the game keeps the original name.

Still to do: frame time with and without the mod, IDs against a save made during the test, MAM and hard drives by eye, a fluid buffer, wheeled vehicles, truck stations and drones (the copied world has no truck stations or drones) and map layers.

### Evening of 30 December 2026 (installed by the test installer, ModTest only)

Passed:
- The installer put the mod in; every endpoint passes `check-answers.mjs`, `getDropPod` included, so drop pods stay on. The companion reports `source: "mod"`.
- `/getChanges`: the first call answers at once; of nine waiting calls eight are held and the ninth gets HTTP 503.
- 10 minutes of asking everything: 19,008 answers, 0 failed, the game stayed between 7.2 and 7.3 GB.
- `SatiscopeLink.uplugin` deleted while the game ran: the game kept running and the mod kept answering.

Found:
- `Hub.ShipReturnSeconds` kept counting below zero with the ship at the HUB, which pushed `getProgression` every 4.5 s. The code now stops at 0; check it in the game.

Not covered: the pause, main menu and world switch parts of `/getChanges`, and IDs against a save (this world has nothing built).

- **`mod-install`:** pack the newest zip with `npm run mod:pack` and build the installer. (a) Install with the game closed: `FactoryGame/Mods/Foreman` appears, without `.pdb` files, and `getForemanInfo` answers after a game start. Remove any hand copy first. (b) Delete `Foreman.uplugin` while the game runs: the game keeps running. (c) Start the game with the `Binaries` folder still there and no `.uplugin`: it must start normally. (d) Uninstall Satiscope: the folder is gone and the game starts. (e) Untick "Start when you load a world" in the installer: the mod is removed. (f) Check that Steam's `StateFlags` is 4 when idle, or nothing installs. (g) Epic is untried.
- **World switch in one session (open from `mod-gate`, 2026-12-29):** Load a ModTest world, check `getForemanInfo` and `getSessionInfo`, then switch to a different world in the same game session. Must see the new world's `SessionName` and data, with nothing left over from the first world. If the known in-game menu hang after a `game.ps1` launch prevents switching, record that.
- **`mod-power` (`getSessionInfo` and `getPower`):** In a ModTest world with power generation, a battery, an unwired machine, and two circuits (each with its own generator and consumer) joined by a power switch, run `node mod/check-answers.mjs`. Must see `getForemanInfo`, `getSessionInfo`, and `getPower` pass `checkAnswer` with 0 problems, and the MW/MWh/battery percentage/fuse numbers match the in-game power screen. With the switch **on**, verify the joined group's figures match the game's power screen (testing whether `Circuits[0]` holds group totals or needs summing); with the switch **off**, verify two separate groups with their own figures. Launch with `-Solo` and press Esc to pause: `getSessionInfo.IsPaused` must turn `true` while answers still return cleanly.
- **`mod-push` (`/getChanges`):** run `node mod/game-test.mjs changes 5` against a loaded world. Verify the first call returns immediately with `World`, `Seq > 0`, and the populated endpoint names; later calls wait until a snapshot changes (batched for ~250 ms) or return empty `Changed` after ~20 s. Press Esc in `-Solo` play: `getSessionInfo` should arrive promptly while paused and timeouts should still fire after `wait` seconds. Open 9 simultaneous requests: the 9th must get HTTP 503. Reload or exit to the main menu while requests are waiting: waiting requests must receive HTTP 503 and the game must not crash. On the new world, `World` must be a new ID and `Seq` must start from 0 again.
- **`mod-rest` part A (`getProgression`, `getCentralStorage`, `getPlayer`, `getFluids`):** Run `node mod/check-answers.mjs` and compare the returned Space Elevator phase/parts, HUB active milestone/tiers/costs, MAM trees/node coordinates/ongoing research/hard drive choices, alternate recipes, collectibles counts, Dimensional Depot items/limits/active upload rate, player ordered `Slots`/`Equipment`, and fluid buffers/pumps/pipes/connections against the game. A fresh ModTest world lacks most of these, so ask Douwe which advanced world may be **copied** for this test (never open the original).
- **`mod-machines` (`getFactory`, `getGenerators`, `getExtractor`, `getProdStats`):** Run `node mod/check-answers.mjs` and verify 0 contract problems. Compare live `ID` values against a saved `.sav` read through `src/save.js` to confirm exact ID equality. For the speed test (same large world and vantage point, with and without the mod, frame time from the game itself), ask Douwe which large world may be **copied** (never open the original).
- **`mod-rest` part B (remaining 21 FRM endpoints, `getDropPod` held back):**
  - Run `node mod/check-answers.mjs` against all 27 registered FRM endpoints plus `getProgression`, `getCentralStorage`, and `getFluids`, confirming 0 contract problems.
  - Check live `ID` values against a saved `.sav` read through `src/save.js` across storage, trains, train stations, elevators, switches, vehicles, drones, stations, belts, pipes, rails, hypertubes, cables, poles, entrances, nodes, slugs, and artifacts.
  - Count the resource nodes from two places far apart: `getResourceNode` reads loaded actors, so both counts must be the same. If not, it needs another source.
  - Verify moving trains, wheeled vehicles (including settled `FuelConsumption` and truck station `TransferRate` / `MaxTransferRate` / `FuelRate` units), and drones update live without stalling.
  - Check the game log for any `AFGLightweightBuildableSubsystem` warning on spline layers and verify all map layers match the world.
  - Run a 10-minute memory soak test asking every endpoint continuously while watching the game's memory for leaks.
  - Only after all 27 registered FRM endpoints pass above: flip `bEnableDropPodEndpoint = true` in `Source/Foreman/Private/ForemanServer.cpp`, rebuild/repackage, verify `getDropPod` passes `checkAnswer`, confirm the running companion reports `source: "mod"` on `/api/status`, and confirm it falls back cleanly to FRM or the save once `Foreman` is removed from `Mods/`.

### Results of 31 December 2026 (copy of an advanced world)

Comparison with FRM, game paused (`--compare`): 15 of 28 endpoints are the same and 13 differ. Since then fixed in code, not yet compared again: the player name of a player who is away, player rotation, fluid fuel amounts and FRM's sink percentage. On purpose: `getSwitches` `Name` (the app reads `SwitchTag`), water listed as a supplement, and uploaders left out of storage. The rest is open.

- Names: `getSwitches` gives "Power Switch" instead of the switch's own name, and `getPlayer` gives the character ID instead of the player's name. Player rotation is 90 degrees apart.
- Units: `getResourceSink.Percent` is 0-100 from the mod (as the contract says) and 0-1 from FRM. `getGenerators.AvailableFuel[].Amount` is 0.75 against 750.
- Missing from the mod: water in `getGenerators.FuelInventory`, four Dimensional Depot uploaders in `getStorageInv`, and `getDropPod` required items.
- Different sets: `getPowerSlug`, `getArtifacts` and `getDropPod` list many pickups FRM does not. `getResourceNode` differs both ways.
- Smaller: `getFactory`, `getExtractor` and `getGenerators` also differ in inventories, power drawn and supplements. `getPower` and `getTrains` differ by small values.

Frame rate, same save and spot, VSync on, 60 seconds each, counted from Windows' DXGI present events:

| Run | Average fps | 99th percentile frame |
|---|---|---|
| No mod | 106 | 11.8 ms |
| Mod, nothing asking it | 108 | 10.8 ms |
| Mod, Satiscope reading it | 89 and 87 | 16.8 and 19.4 ms |

The mod alone costs nothing. Reading it costs about 18 fps, so `mod-machines` does not pass yet. The cause: the engine waits 1 ms per idle connection every frame (`HTTPServer.Connections` `BeginReadWaitTimeMS`), and Satiscope keeps its connections open. The mod now sets 0.001 ms. With that, same save and spot, Satiscope reading the mod gave 103 and 102 fps (99th percentile 12.7 and 13.1 ms), against 92 fps (14.4 ms) with the build before it, measured the same hour.

Also passed: a walking player moves on the map, the game starts normally with the `.uplugin` removed, and every building ID is in an autosave made during the test.

### Results of 1 January 2027 (drones and trucks, ModTest copy)

The drone ports and truck stations got fuel, cargo and power (the game's No Power setting) through the test-only mod.

- The drone flies its route. `getDrone` and `getDroneStation` follow it: state, next stop, speed, flying mode, home and paired port, battery count and use, round trip time and transfer rates.
- The Transport and Map pages show the drone, its fuel, cargo and round trip. A truck shows its fuel and cargo.
- A drone loads from a port's `InputInventory` and unloads into the other port's `OutputInventory`.
- A truck on autopilot on a looping truck path (made by the test mod) shows as moving with its speed, fuel, round trip and place on the Transport and Map pages. `getVehicles` gives no names for waypoints that are not stations, so Next stop stays empty.
- Not covered: truck station transfer rates (the path had no station), and the No Power row of a truck station on the Transport page.

## Comparing with FRM

`npm start -- --compare` (`src/compare.js`, task `compare`) reads every endpoint Satiscope uses from the mod and from FRM and lists what differs. It prints a summary and writes every difference to `compare-report.json` beside the settings file, or to `--compare-out <file>`. The report holds player and world names, so don't commit it.

- Both mods must be in the game, and Satiscope must be closed: the command starts its own companion, so FRM still gets one request at a time.
- Only the fields in `src/contract.js` are compared. Each endpoint is asked FRM, mod, FRM. A mod value differs when it matches neither FRM answer, or lies outside the two numbers by more than the tolerance for its unit (1 m for positions, 1 point for percentages, 1% for power and rates, exact for IDs and counts).
- Belts, pipes, rails, hypertubes and cables are compared by their two ends.
- Pause the game (`scripts/game.ps1 launch -Solo`, then Esc) for the fewest differences that come from timing.
- Tried against a fake mod and FRM only.

### Comparison after the second run

Second `--compare` run in `ModTest_Satisc` (paused): 13 of 28 endpoints matched and 15 differed. The third run below checks the fixes.

- `getPower` (`PowerConsumed`), `getProdStats` (`CurrentProd`), `getFactory` (rates, `IsProducing`, `PowerConsumed`, inventories), `getGenerators` (5 geothermal capacities, 3 coal fuel and 5 water amounts), `getStorageInv` (1 passing container) and `getTrains` (6 moving trains): **fixed in C++** (`SatiscopeServer.cpp`, `SatiscopeSlicer.h`) — `PostFactoryTick` stopped on pause while FRM read live actors, leaving snapshots pre-pause; `HandleCoreTick` now runs a one-shot 1 ms-budgeted refresh when the world pauses.
- `getExtractor` (`OutputInventory[].MaxAmount`): **fixed in C++** (`SatiscopeHelpers.h`, `SatiscopeMachines.cpp`) — `CollectInventorySummary` used `GetStackSizeConverted` (50 m³) instead of `UFGInventoryComponent::GetSlotSize`, reporting 50 m³ on 200 m³ Water Extractors and tripping `src/doctor.js`'s backed-up check; generator fuel and supplement slots now use `GetSlotSize` too.
- `getExtractor` (`OutputInventory`, `Productivity` null in FRM): **stays** — FRM omits both; `src/contract.js`, `src/geometry.js` and `src/doctor.js` use them.
- `getFactory` and `getExtractor` (`PowerInfo.MaxPowerConsumed` on 2 unwired machines: mod 16 / 5, FRM 0): **stays** — unwired fallback (`GetProducingPowerConsumption()`) matches save mode (`src/savesource.js`); `MapPage.jsx` hides `maxMw` on unpowered machines and `src/areas.js` uses it for area peak draw.
- `getGenerators` (water in `FuelInventory` on 64 coal generators): **stays (on purpose)** — water lives in `Supplement`, and `src/fuel.js` / `src/doctor.js` ignore water in `FuelInventory`.
- `getGenerators` (`FuelResource` on 2 empty Biomass Burners: mod `"Solid"`, FRM `"Geothermal"`): **stays** — mod falls back to `GetDefaultFuelClasses()`, whereas FRM defaults empty burners to `"Geothermal"`.
- `getGenerators` (`Supplement` on 28 Biomass/Fuel generators: mod `null`, FRM `"N/A"` / `0`): **stays** — nullable in `src/contract.js`; `src/fuel.js` and `src/doctor.js` treat both the same.
- `getStorageInv` (4 `Build_CentralStorage_C` only in FRM): **stays (on purpose)** — Dimensional Depot uploaders belong in `getCentralStorage`.
- `getSwitches` (`Name` on 11 switches): **stays (on purpose)** — `src/geometry.js` and `src/powercause.js` read `SwitchTag`, which matched on all 11.
- `getDrone` (`CurrentDestination`: mod `null`, FRM `"No Destination"`): **stays** — nullable in `src/contract.js`; `src/vehicles.js` turns both into empty text.
- `getDroneStation` (`ActiveFuel.FuelName` / `EstimatedFuelCostRate`, `PairedStation`: mod `null`, FRM `"N/A"` / `0` / `"None"`): **mod stays, companion fixed** (`src/vehicles.js`) — `null` matches `src/contract.js`; `named()` now also ignores `"N/A"` so FRM does not show `"out of N/A"`.
- `getTruckStation` (`LoadMode` `"Loading"` vs `"Idle"`, `StationStatus` `"No Power"` vs `"Error"`): **stays** — `src/vehicles.js` expects `"Loading"`/`"Unloading"` for station mode, and `"No Power"` comes from `EDockingStationStatus::DSS_NoPowerWarning`.
- `getResourceNode` (282 Refined Power `BP_RP_WaterDamNode` / `BP_WaterTurbineNode` only in FRM): **fixed in C++** (`SatiscopeWorld.cpp`) — `FResourceNodeSlicedJob` filtered out `EResourceNodeType::Deposit` and `Invalid`, dropping modded hydro nodes supported by `web/src/modnodes.js`; it now excludes hand-minable boulders by class (`IsA<AFGResourceDeposit>()`).
- `getResourceNode` (20 `BP_FrackingCore` / `BP_RP_DeaniumCore` only in mod): **stays** — `AFGResourceNodeFrackingCore` inherits from `AFGResourceNodeBase` rather than `AFGResourceNode`, so FRM omits cores from `getResourceNode`; `src/contract.js` includes `"Fracking Core"`.
- `getPowerSlug` (1,174 only in mod) and `getArtifacts` (367 only in mod): **stays** — mod reads `AFGScannableSubsystem::GetAvailableItemPickups()` across the whole map and excludes collected ones via `DoesPickupExist` (372 of 404 1.0 artifacts left; 0 diffs on loaded items), while FRM lists loaded actors only.
- `getDropPod` (91 only in mod; `RequiredItem` 25, `RequiredPower` 5): **stays** (plus `LoadedPod->HasBeenLooted()` check in `SatiscopeWorld.cpp`) — mod lists all 118 map pods from `AFGScannableSubsystem` with `Looted` flags (`web/src/map/collect.jsx` hides looted pods by default), and follows `EFGDropPodUnlockCostType` instead of leaking stale hidden `ItemCost` data on 14 `Power` pods or `"N/A"`/`0` placeholders as FRM does.

### Third run, with those fixes (31 December)

12 of 28 endpoints differ, and every difference is one of the ones explained above. `getPower`, `getProdStats` and `getTrains` are now the same, and `getFactory` differs only in the unwired `MaxPowerConsumed`. One is new: on the 282 Refined Power nodes now listed, `NodeType` is `null` where FRM says `"Unknown"`. It stays, because the app only reads `NodeType` to tell the fracking kinds apart.

The field test (`node mod/check-answers.mjs`) passed on all 31 endpoints in the same world, which has trains, vehicles, a drone, truck and drone stations and players. The saves were unchanged afterwards.

## Dedicated servers

For the roadmap task `server-mod`: the Server page shows live data from a server with our mod. Nothing of this is built. The mod listens on `127.0.0.1` only, so the companion on another PC can't reach it.

| Route | How | For | Against |
|---|---|---|---|
| **A (recommended)** | The mod adds one read-only function to the game's own HTTPS API on port 7777. | No new port. Same TLS, pinned certificate and token the Server page already uses (`src/dedicated.js`). Works on rented servers. | Not checked that a mod without SML can do this. |
| B | On a dedicated server only, the mod's own listener takes outside connections and asks for a token. | Sure to work in the engine. | Breaks the rule that nothing listens on `0.0.0.0`. Needs TLS and a second open port, which rented hosts may not give. Needs Douwe's OK. |
| C | An SSH tunnel to the server's `127.0.0.1:8093`. | No mod change. | Rented hosts give no SSH. |

FRM answers through the game API too ([its docs](https://docs.ficsit.app/ficsitremotemonitoring/latest/dedicatedserver.html)), with SML. That suggests route A can work, and does not prove it without SML.

To check against the game's headers on Douwe's PC before any code:

- Can a mod without SML register a function, and is that part of the API exported to mods?
- Is the token checked before our code runs? If not, the mod checks it.
- Do large answers such as belts go through? Can a held `/getChanges` block the game's own API? Until that is proven, ask at intervals instead.
- Do the Windows and Linux server builds compile? The Linux one needs the Linux toolchain.

Rules for route A: a fixed list of read-only endpoints, the 8093 listener stays on loopback, the certificate stays pinned, and a 401, 403 or changed certificate stops all calls. On the companion side `ServerFeed` already takes a `fetchFn`, so it only needs one that goes through `DedicatedApi.call`.

A rented server's owner uploads the mod by hand, and uploads it again after a game update.

Header check (2026-12-31, starter project headers only):
- **Feasible: yes**, without SML, C++ only and no assets. Entry point: `UFGServerSubsystem::GetServerAPIManager()->RegisterRequestHandler`, with handler metadata in `FactoryGame` (`FGServerRequestHandler` / `FFGRequestManagerRegistry`).
- Module `FactoryDedicatedServer` is only allowed on `Server` and `Editor` targets, so `SatiscopeLink.Build.cs` must link it conditionally and `#ifdef`-guard server code out of client builds.
- Header comments put token and privilege checks (`"Client"` or `"Administrator"`) in `UFGServerAPIManager` before the handler runs.
- **Not verified against a server binary:** the starter project only has empty stubs, so runtime auth order, `APIToken` privilege checks, response size limits, binary exports/ABI, `FactoryServer` builds and non-SML plugin loading on a dedicated server remain unproven.

## Automatic install

`src/modinstall.js`, added 2026-12-30. It does nothing until a package ships with Satiscope, and no build holds one yet.

- **Package:** `npm run mod:pack -- <unpacked Foreman-Windows folder> --build <game changelist>` copies the `.uplugin`, `.dll` and `.modules` files into `build/mod/Foreman` (gitignored) with a manifest of checksums. Debug files are left out. The installer and portable build ship that folder.
- **Release builds** get it from a GitHub release, not from git (Douwe, 2026-12-30). `mod:pack` also writes `dist/mod/Foreman-<version>-<build>.json` and `mod/release.json`, which holds its address and checksum. Upload the file to a release tagged `v<version>-<build>` on douwekoot/Foreman, marked **pre-release** until the update removal has been seen on a real PC. For people who install by hand, add a zip without our marker: `tar -a -c -f dist/mod/Foreman-<version>-<build>.zip -C build/mod --exclude satiscope-mod.json Foreman`. Then commit `mod/release.json`. `scripts/fetch-mod.js` runs before each app build. Without `mod/release.json` the app ships without the mod. With it, a build that can't get the exact file fails. Published files can't be replaced, so a rebuilt mod needs a new version number. Uploading needs Douwe's OK.
- **When:** the autostart watcher and the companion look every 15 seconds. The installer's setup step looks once. No step for the player.
- **Install:** only if the installed game's changelist (`Engine/Binaries/Win64/FactoryGame{Steam,EGS}-Win64-Shipping.version`) is the package's, the game is closed, and Steam or Epic has nothing pending. A dedicated server never gets it.
- **Only while Satiscope starts with Windows** (Linux has its own rule, below). The watcher is what takes a stale mod out. Without the Startup entry, or with it switched off in Task Manager, the mod is removed. So the portable build alone never installs it.
- **Removal:** another game build, `"gameMod": false` in the settings file, `autostart:uninstall`, or uninstalling Satiscope.
- **Safety:** the game only loads a folder that holds a `.uplugin`. That file is written last and removed first, so a half-finished copy or a locked DLL leaves nothing the game loads.
- **Hands off:** a `Foreman` folder or link without our `satiscope-mod.json` is never changed. A `SatiscopeLink` folder that has it is taken out.

### Game updates

- **Out early:** the mod is taken out as soon as Steam marks an update as waiting or under way, or Epic calls the install incomplete. The installed build may still match. It goes back once nothing is pending and the build fits.
- **At once:** the watcher also watches the launchers' own folders, so it doesn't wait for the next 15-second look.
- **Not proven:** pressing Play the moment an update arrives still needs a try on a real PC. So does whether Epic marks anything before it updates.
- **Meanwhile** Satiscope uses FRM or the save, as for any missing mod.

### Linux and Steam Deck

The game runs under Proton, so it takes the same Windows package and the same folder. Untried on a real PC. Steam only: Epic through Heroic is not found, so it gets no mod.

- **The guard:** XDG autostart does not run in the Deck's Game Mode, so a systemd user service (`satiscope-guard.service`, `src/guardservice.js`) does. It runs `src/modguard.js`, the only process on Linux that puts the mod in. It follows the autostart switch.
- **Only in while the guard lives:** before every start and after every stop, a shell script removes `Foreman.uplugin` from the folders in `mod-folders.txt`, only where our marker is. A deleted, moved or broken AppImage, a crash or a shutdown takes the mod out.
- **No systemd user session:** no guard and no mod.
- **Left open:** a game library on a card or drive that is used on another PC keeps the mod there. So does one that is not mounted when autostart is switched off. Pressing Play as an update lands is as unproven as on Windows.
- **Cost:** the guard holds about 110 MB of memory.
- **Tried in the cloud (2026-12-31):** the built AppImage under a real systemd user manager with a fake game. The mod went in, came out when the manifest showed a waiting update, and came out on stop, on kill and with the AppImage gone.

To test on the Linux PC, with a package in the AppImage: `./Satiscope-*.AppImage --autostart on`, then check that the folder appears, the game starts under Proton and `http://127.0.0.1:8093/getForemanInfo` answers. Then repeat in Game Mode after a restart. `--autostart off` must remove the folder.

### A newer mod after an update

`src/modfetch.js`. Switched on with Douwe's OK (2026-12-31).

- When no package fits the installed game build, the newest `v<version>-<build>` release of douwekoot/Foreman for that build is downloaded, at most once an hour. Not while Look for updates is off.
- The bundle must be signed with the owner's Ed25519 key. The signed bytes hold the version, the build and every file.
- It only runs while `gameMod` and `updates.enabled` are on and Satiscope starts with Windows.
- **The key:** the private half is `%APPDATA%\Satiscope\mod-signing.key` on Douwe's PC and is never committed (made with `npm run mod:key`). `mod:pack` writes a `.sig` file to upload beside the bundle.

Left for later: telling the player when the folder can't be written.

## Open risks

- A game update can leave an old mod that stops the game from starting. Satiscope's autostart watcher should take the mod out as soon as Steam or Epic changes the game's build. Without the watcher running, the game does not start until Satiscope runs or the folder is removed.
- The mod must be rebuilt after major game updates.
- Manual installs get no community support.
- Not checked in the engine source: the listener override syntax and answering a request later.
