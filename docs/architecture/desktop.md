# Desktop app, updater and installer

Detail for agents, moved from CLAUDE.md. Update it with the code.

- Minimap overlay: `src/overlay.js` (defaults, `cleanOverlaySettings`, `validHotkey`; settings key `overlay`, `POST /api/settings`, SSE `settings`). `electron/main.cjs` `watchOverlay` follows it and keeps a second small `BrowserWindow` (frameless, transparent, always on top at `screen-saver` level, not focusable, `setOpacity`, `setIgnoreMouseEvents` for click through, `setShape` with `electron/overlaywin.cjs` `circleRects` for the round frame) placed by `cornerPosition` on the chosen display; the hotkey is a `globalShortcut` that flips `enabled` through the companion. The window loads `#/overlay` (`web/src/pages/Overlay.jsx`, App.jsx renders it without the shell): the Map page's `MapCanvas` centred on the player at `size / viewM` px per metre, a facing arrow from `players[].rot` (FRM `location.rotation`, degrees clockwise from north: 0 when facing north, checked by hand in the game; the direction of turning is assumed clockwise), CSS rotation for Turn with player. A separate window; never hooks or injects into the game; exclusive fullscreen hides it (Windows). Settings page section Overlay. Not yet tried in a real Electron window.
- `src/updater.js`: update check and install. `Updater` asks GitHub Releases (`updates` config: `enabled`, `auto` off,
  `repo`, `checkHours`, `channel`) for a newer `Satiscope-Setup-<version>.exe` that `channel` allows (`stable`, `beta`, `alpha`; null = the
  stage you run, see `docs/versioning.md`), downloads it with its `.sha256` asset (refuses
  without or on mismatch; a code-signed app also refuses an installer without the same valid signer; `repo` can't be
  changed over HTTP), runs it silently (`/VERYSILENT ... /relaunch=1`). Token (fine-grained, Contents read, only
  while the repo is private) is stored with Windows DPAPI in `USER_DIR/update-token.dat` via `POST /api/update/token`,
  never returned or logged (`SATISCOPE_UPDATE_TOKEN` overrides). The repo is public
  since 2026-12-25, so no token is needed. Not created under `--demo`/`--once`. Settings page Updates card, the update button in the rail (`RailFoot` in
  App.jsx). A change of channel drops a found version it no longer allows, stops its download before the installer runs, and looks again without installing.
- `electron/sharedwin.cjs`: a friend's factory inside the app's window, the only page the app loads that is not from this PC.
  It is a `WebContentsView` with its own session, below the 32 px title bar. The rules are at the top of the file. When the
  window is not maximised, 5 px stay free at the left, right and bottom, so its edges can still be dragged. Handlers are
  chosen in `web-contents-created`: friend pages get these rules and none of the app's own.
  - `main.cjs` gets the link from `satiscope://` (registered by the installer, one argument after `--`) and asks before it
    is added. It also opens factories picked in the world switcher (`/__window/shared/<id>`).
  - What the app's own page shows about it is one state, `{view, ask, notice}`. `pushShared()` sends it to the page with
    `executeJavaScript`, one way. `web/src/sharedview.jsx` draws the question and the message as windows, and
    `web/src/main.jsx` puts Back to your factory, the name and the address in the title bar. The page answers with
    `/__window/addshared/<id>`, `/__window/dismiss` and `/__window/leave`. The link, which holds the friend's key, stays in
    `main.cjs`.
  - The view is hidden while a question or message is up. One question at a time: any website can open such a link.
  - A Windows toast also shows while the window is focused, if a friend's factory covers the app. Opening it leaves the factory.
  - Without a window (`"app": false`) the question is a Windows dialog and the factory opens in the browser.
- `electron/quitscript.cjs`: the PowerShell behind Quit Satiscope completely. Compares full paths as plain text; never widen it to process names alone.
- `src/watchsession.js`: the watcher asks a running companion which world is loaded, and FRM only when no companion runs. `WindowRule`: no window in a world where you ran and closed Satiscope yourself.
- `src/autostart.js` + `scripts/autostart.js`: start the companion while a world (or the configured `world`) is loaded,
  and open the
  map app with `--attach` (no own companion, shown inactive, quits ~15 s after the companion stops). `--no-app` skips
  it.
  Under the installed app it runs as `Satiscope.exe --watch` (Electron as Node), logs to `USER_DIR/logs` (`companion.log` starts anew above 5 MB) and opens
  `Satiscope.exe --attach` itself.
- `electron/main.cjs`: desktop app (Electron, devDependency). Reuses a companion that answers `/api/status` on
  `--port`, else spawns `src/index.js` with the given flags via Electron's binary with
  `ELECTRON_RUN_AS_NODE`, and stops only the one it started. Window state in `%APPDATA%/Satiscope/window-state.json`.
  Icon from `scripts/app-icon.js` (pure Node PNG/ICO: Sunrise, a white sun behind a dark factory on orange, 16 x 16 pixels, with its own drawing for 24 px). Packaged with
  asar off; builds leave out `public/assets/` (game art). `--watch` runs the watcher detached and exits.
  App id `local.satiscope` packaged, `local.satiscope.dev` from source. Electron names its own Start menu shortcut after
  `electron.exe`, and Windows heads notifications with that name, so `npm run app` and `app:once` first run
  `scripts/dev-name.js`, which renames the downloaded exe to `Satiscope (dev)` (not `Satiscope`: that shortcut is the
  installed app's). The app gives the shortcut the Satiscope icon, since the taskbar button takes its icon from it, and
  the arguments `"<project folder>" --live`: opening "Satiscope (dev)" from Windows search then does what `npm run app`
  does, with no console window (output in `%APPDATA%/Satiscope/dev-live.log`).
  `"app": false`: no window; opens the browser and keeps a tray icon while it owns the companion (attached: tray +
  notification only, nothing over the game).
- Update restart (fixed in 0.1-a5): Setup is 32-bit, so its stop step must use the `sysnative` (64-bit) PowerShell and
  CIM `ExecutablePath`; the 32-bit one cannot read 64-bit process paths and stopped nothing, Restart Manager's close
  then failed, Setup cancelled and rolled back and no app came back. `CloseApplications=no` (Setup stops Satiscope
  itself, in a loop), the updater no longer passes `/CLOSEAPPLICATIONS`, and `DeinitializeSetup` restarts the installed
  app if a `/relaunch=1` update aborts. The uninstaller uses the same stop step (fixed names, folder compared as plain text); the release workflow uninstalls a running copy and checks that look-alikes keep running. Test it for real with two installers built with a different `/DAppGuid` and
  `/DSourceDir`, installed to a temp folder with `SATISCOPE_USER_DATA` (electron/main.cjs) set so the second instance
  has its own lock; start the app, companion and watcher, then run the newer setup with the updater's flags and no
  `ELECTRON_RUN_AS_NODE`.
- Signing: `release.yml` signs `v*` tags through SignPath once the repo variable `SIGNPATH_ORGANIZATION_ID` exists (`build-installer.js --prepare-signing`, then `--signed`). Policy and artifact configurations: `docs/code-signing.md`.
- Installer (`npm run app:installer` = `scripts/build-installer.js`: electron-builder `--win dir`, then ISCC on
  `build/satiscope.iss`, version from package.json, e.g. 0.1.0-alpha.1): Inno Setup, per user, no admin; ticked tasks
  and the world/port page are remembered by Inno for the next install or update (silent: `/VERYSILENT`, `/World=`,
  `/FrmPort=`, `/Port=`, `/relaunch=1` starts the app again). The screens are our own (`build/installer/wizard.iss`, `docs/installer.md`): panels
  over Inno's pages that copy each choice to Inno's controls, never built in a silent run; the world map is always
  downloaded; another folder first uninstalls the old copy (`PrepareToInstall`). Startup shortcut `Satiscope.exe --watch`; it runs
  `scripts/setup.js` through
  Satiscope.exe as Node: merges settings into `USER_DIR/config.json`, FRM via Satisfactory Mod Manager
  (`smmanager://install?modID=FicsitRemoteMonitoring`; downloads SMM's setup only if missing, runs it only when
  checksum and SignPath signature match), FRM autostart (`FicsitRemoteMonitoring.uWS.Autostart` in the game's
  GameUserSettings.ini, backed up, never while the game runs), firewall rule (UAC), world map.
  `.github/workflows/release.yml` builds it on GitHub (test artifact, or a draft release on a `v*` tag;
  `docs/versioning.md`). `src/deps.js` holds
  the detection (Steam/Epic installs, Steam's folder from the registry, mods, SMM) and the ini edit (`test/deps.test.js`). Never read or print other
  entries of GameUserSettings.ini: it holds the FRM token.
