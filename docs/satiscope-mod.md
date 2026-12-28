# Satiscope mod

Our own mod, without the mod loader (SML), to give live data for everything with nothing to set up. It replaces Ficsit Remote Monitoring (FRM) once proven. Chosen for 2.0 (Douwe, 2026-12-28). FRM stays supported until then. Publishing it anywhere needs Douwe's OK.

Status: never compiled. The first test below has not been run.

## Conditions (Douwe, 2026-12-28)

1. No effect on saves: a PC without Satiscope shows no warning and nothing breaks.
2. Fully automatic install.

If the game marks saves because of our mod, condition 1 fails. Bring that back to Douwe before building further. Reading the game's memory is the fallback.

## First test

No build tools needed. `mod/probe.mjs` adds plugin folders without code to `FactoryGame/Mods`. Use a new test world, never a real save, with all other mods switched off in the Mod Manager. Never run it while Douwe plays.

1. `empty`, start the game from Steam, make a new world, save. `check` that save: is it marked, and does the log mention the plugin?
2. `remove`, load that save: is there a warning?
3. `broken`, start the game: does it still start, and what does it say?
4. `remove`.

A marked save in step 1 settles it. An unmarked one must be checked again with the compiled mod, which is also the first proof that our code loads without SML. Step 3 stands in for an outdated copy, which needs confirming with a real old build.

## Plan

### Mod (`mod/SatiscopeLink/`)

- C++ only: no Blueprints, assets or added items. No SML dependency.
- The game loads plugins from `FactoryGame/Mods` itself ([docs](https://docs.ficsit.app/satisfactory-modding/latest/Development/Satisfactory/ModsWithoutSML.html)).
- Engine `HTTPServer` module (the game ships its DLL). GET only, read only, no token, no CORS headers. Port 8093.
- **Loopback only.** The game's `DefaultEngine.ini` binds listeners to every interface. Before opening the port, add an in-memory `ListenerOverrides` entry for 8093 that binds localhost. Never change `DefaultBindAddress` or call `StopAllListeners`.
- Accept only `Host: 127.0.0.1:8093` or `localhost:8093` (DNS rebinding).
- **Real time:** long polling. The companion asks for changes after a sequence number, and the mod answers when it has a newer copy, or with nothing new before the client times out. The game ships no WebSocket module.
- HTTP handlers only queue work. Factory data is copied in `PostFactoryTick`, because other threads change buildables during the factory tick. `getSessionInfo` is served outside it, so a paused game still answers.
- Large factories: copy in slices with a time budget per tick. Hold `TWeakObjectPtr` between slices. On world unload, answer 503 and unbind.
- Collectibles and drop pods come from `AFGScannableSubsystem`, not loaded actors.
- Same endpoint names and JSON fields Satiscope reads from FRM. IDs must match save IDs. `getSatiscopeInfo` gives mod and schema version.
- FRM is GPL-3.0: copy no code from it.
- Serves only with game authority (solo, host, dedicated server). Friends should need nothing; test it in co-op.

### What replaces SML

| SML did | Now |
|---|---|
| Refuse a wrong game version | Satiscope compares the game's build with the one the mod was made for, and takes the mod out when they differ |
| Install through the Mod Manager | Satiscope's installer copies one folder |
| Function hooks | None planned |

### Order

1. The first test.
2. Set up the build and compile. The mod goes in the starter project's `Mods/` folder and is packaged with Alpakit.
3. Gate: loads without SML, save unmarked, port on 127.0.0.1 only, `Host` check, pause and world reload safe.
4. Field list per endpoint with units, and a contract test. Record missing fixtures through the companion.
5. `getSessionInfo`, `getPower`, sliced `getFactory`, then the rest, then long polling.
6. Companion: one source per session (mod, else FRM, else save).
7. Item icons: `src/icons.js` copies them from FRM's folder, so find another source.
8. Installer and updater: add, update and remove the folder. Then dedicated server builds.

### Build setup

Cannot be built in the cloud. Leaving SML out of the mod does not shrink this: the game's headers come from the SML starter project.

- Douwe, any browser: link GitHub to Epic ([steps](https://www.unrealengine.com/en-US/ue-on-github)), link it at [linker.ficsit.app](https://linker.ficsit.app/link), make an [Audiokinetic account](https://www.audiokinetic.com/en/download/).
- On the PC, about 40 GB on D: plus a few GB on C:: Visual Studio 2022 C++ workloads, Unreal Engine CSS 5.6.1, Wwise 2025.1.6, the starter project ([required software](https://docs.ficsit.app/satisfactory-modding/latest/Development/BeginnersGuide/dependencies.html)). The Linux toolchain waits for the server build.

## Open risks

- A game update can leave an old mod that stops the game from starting, if Satiscope was not running to take it out.
- The mod must be rebuilt after major game updates.
- Manual installs get no community support.
- Not checked in the engine source: the listener override syntax and answering a request later.
