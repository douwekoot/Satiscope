# Satiscope mod

Our own SML mod, to replace Ficsit Remote Monitoring (FRM) as the live data source (Douwe, 2026-12-27). Status: **parked until much later (Douwe, 2026-12-27). Do not plan or build it.** The local server is written in `mod/SatiscopeLink/`, never compiled. Build tools are not installed. FRM stays supported until the mod is proven. Publishing it anywhere needs Douwe's OK.

## Plan

### Mod (`mod/SatiscopeLink/`)

- C++ only: no Blueprints, assets or added items, so a save opens fine without it.
- Engine `HTTPServer` module (the game ships its DLL). GET only, read only, no token, no CORS headers. Port 8093 (FRM keeps 8080).
- **Loopback only.** The game's `DefaultEngine.ini` binds listeners to every interface. Before opening the port, add an in-memory `ListenerOverrides` entry for 8093 that binds localhost. Never change `DefaultBindAddress` or call `StopAllListeners`: other listeners are the game's.
- Accept only `Host: 127.0.0.1:8093` or `localhost:8093` (DNS rebinding).
- HTTP handlers only queue work. Factory data is copied in `PostFactoryTick`, because other threads change buildables during the factory tick. `getSessionInfo` is served outside it, so a paused game still answers.
- Large factories: copy in slices with a time budget per tick. Hold `TWeakObjectPtr` between slices, never raw pointers. Answer a request when its new copy is done, within the client's timeout. On world unload, answer 503 and unbind.
- Collectibles and drop pods come from `AFGScannableSubsystem`, not loaded actors, which miss distant ones.
- Answers the endpoint names and JSON fields Satiscope reads from FRM, and only those. IDs must match save IDs. A mod-only `getSatiscopeInfo` gives mod and schema version.
- FRM is GPL-3.0: copy no code from it. Write from the game's headers and SML.
- Serves only with game authority (solo, host, dedicated server); clients open no port. `RequiredOnRemote: false`: friends need SML but not this mod. Test both in co-op.

### Order

1. Set up the build on the home PC and build the mod. It goes in the starter project's `Mods/` folder.
2. Gate: `netstat` shows the port on 127.0.0.1 only, a LAN request fails, the `Host` check works, and pause and world reload are safe. If loopback cannot be forced, use an own TCP listener.
3. Field list per endpoint with units. Record missing fixtures through the companion, never beside it. Add a contract test.
4. `getSessionInfo`, `getPower`, sliced `getFactory` on a large save; compare with FRM and the save.
5. The other polled endpoints, then the map ones (`STATIC_ENDPOINTS` in `src/server.js`).
6. Companion: pick one source per session (mod, else FRM, else save). Never mix endpoints. Keep WebSocket push off for the mod.
7. Item icons: `src/icons.js` copies them from FRM's folder, so find another source before dropping FRM.
8. Installer: add the mod and SML through the Mod Manager if present, else copy the files. Never overwrite a Mod Manager profile.
9. Later: dedicated server builds (Windows and Linux).

### Build setup

Cannot be built in the cloud: the engine is behind Epic's private GitHub access.

- Douwe: link GitHub to Epic, link it at linker.ficsit.app, make an Audiokinetic account.
- On the PC: Visual Studio 2022 C++ workloads, Unreal Engine CSS 5.6.1, Wwise 2025.1.6, the SML starter project. About 40 GB.
- Steps: [required software](https://docs.ficsit.app/satisfactory-modding/latest/Development/BeginnersGuide/dependencies.html), [project setup](https://docs.ficsit.app/satisfactory-modding/latest/Development/BeginnersGuide/project_setup.html).

## Open risks

- Not checked in the engine source yet: the override syntax and answering a request later.
- The mod must be rebuilt after game updates that break it.
- Installing without the Mod Manager is documented but not supported by the modding project.
