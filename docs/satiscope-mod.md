# Satiscope mod

Our own mod, without the mod loader (SML), to give live data for everything with nothing to set up. It replaces Ficsit Remote Monitoring (FRM) once proven. Chosen for 2.0 (Douwe, 2026-12-28). FRM stays supported until then. Publishing it anywhere needs Douwe's OK.

Status: first test passed on 2026-12-28. Compiled and packaged for Windows (Steam and Epic Shipping) on 2026-12-29; in-game gate test (`mod-gate`) is next. C++ walkthrough in [`docs/mod-cpp-notes.md`](mod-cpp-notes.md).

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

Still to check with the compiled mod: the save stays unmarked, and an old build behaves like the missing code did.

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
- Same endpoint names and JSON fields Satiscope reads from FRM. IDs must match save IDs. `getSatiscopeInfo` gives mod version, schema version and the list of endpoints this build implements (`{"mod":"0.2.0","schema":1,"endpoints":[...]}`). The companion (`src/livesource.js`) only selects the mod when `schema` is known and `endpoints` covers every endpoint Satiscope reads; until then (including 0.1.0), FRM stays active.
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
6. Item icons: `src/icons.js` copies them from FRM's folder, so find another source.
7. Installer and updater: add, update and remove the folder. Then dedicated server builds.

### Build setup

Done on the home PC (2026-12-29):

- Visual Studio 2022 Build Tools with the MSVC 14.38 compiler, Windows 10.0.26100 SDK, .NET 4.8.1 SDK and .NET 8 runtime.
- Unreal Engine CSS 5.6.1 at `D:\SatisfactoryModding\UnrealEngine-CSS`.
- Wwise 2025.1.6.9117 at `D:\Wwise2025.1.6.9117`, integrated into the starter project with SoundBanks generated.
- Starter project (SML v3.12.1 with Alpakit) at `D:\SatisfactoryModding\SatisfactoryModLoader`, project files generated and `FactoryEditor` (Win64 Development) built.
- Packaged Windows archive (Steam and Epic Shipping, no SML DLL dependency verified via `dumpbin /dependents`): `D:\SatisfactoryModding\SatisfactoryModLoader\Saved\ArchivedPlugins\SatiscopeLink\SatiscopeLink-Windows.zip`.

The Linux toolchain waits for the dedicated server build. Build commands are in [`docs/mod-cpp-notes.md`](mod-cpp-notes.md). Cannot be built in the cloud: leaving SML out of the mod does not shrink the setup, because the game's headers come from the starter project.

## Open risks

- A game update can leave an old mod that stops the game from starting. Satiscope's autostart watcher should take the mod out as soon as Steam or Epic changes the game's build. Without the watcher running, the game does not start until Satiscope runs or the folder is removed.
- The mod must be rebuilt after major game updates.
- Manual installs get no community support.
- Not checked in the engine source: the listener override syntax and answering a request later.
