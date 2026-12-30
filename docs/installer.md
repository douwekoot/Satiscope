# Installer

The Windows installer is Inno Setup with our own screens. Inno still copies the files, makes the shortcuts, remembers the
choices and uninstalls. Silent updates never show the screens.

| File | What it holds |
|---|---|
| `build/satiscope.iss` | Setup itself: files, shortcuts, choices, stopping a running Satiscope, uninstalling |
| `build/installer/wizard.iss` | The screens |
| `build/installer/img/` | The drawings, made by `npm run app:installer-art` (`scripts/installer-art.js`) |
| `build/installer/fonts/` | Roboto and Roboto Flex, made by `build/installer/fonts.py` |
| `scripts/setup.js` | The game setup after the files are copied |
| `scripts/try-installer.ps1` | Clicks through the installer on GitHub's Windows machine and takes pictures |

Build it with `npm run app:installer`. It needs Inno Setup 6.7 or later.

## Screens

1. **Choose how Satiscope opens:** window or browser, automatic start, shortcuts, install folder.
2. **Connect Satiscope to the game:** the FRM mod, its web server, the firewall rule.
3. **Choose your world:** any world or one from a list, the FRM port, the Satiscope port. The list holds the worlds of the
   saves on the PC, the one played last first. The installer only reads the start of each save. A world chosen earlier
   stays in the list when its saves are gone.
4. **Installing Satiscope:** one line per step.
5. **Satiscope is installed:** the parts that failed or that the player still has to do. When FRM still waits in Satisfactory
   Mod Manager, the title says so and the screen shows how to install it there. The screen changes by itself once the mod
   is in the game folder.

If Setup can't start, a sixth screen says why.

Our screens lie over Inno's own pages, and every choice is copied to Inno's controls. So the command line flags, the
remembered choices and the updater work without the screens.

## Movement

- The screens slide. The map layers become one before the installation starts.
- The conveyor belt and the two monitors move. Their frames are the `move-*.png` pictures. The place and size of each
  piece is in both `scripts/installer-art.js` and `wizard.iss`.
- Nothing moves when animation effects are off in Windows.

## Satisfactory Mod Manager

It opens on top of the installer. The installer sees its window by the title and goes back to the front. After a
click, Tab or eight seconds it stops doing that.

## Game setup

`scripts/setup.js --progress` prints one line per step, which the screens read:

- `@begin|<step>`
- `@ok|<step>||`
- `@warn|<step>|<title>|<detail>` when a part is missing
- `@todo|<step>|<title>|<detail>` when the player has to do something. For FRM in the Mod Manager it goes on with
  `|<link>|<folder>...`: the link that opens the mod there, and the folders it can land in.

Setup also puts Satiscope's own game mod in place, or takes it out, without a line on screen. Uninstalling removes it.
[`satiscope-mod.md`](satiscope-mod.md), Automatic install.

A step that fails never stops the installation. The world map and icons are always downloaded to the player's PC. The
installer holds no game art.

## Installing again

A shortcut or automatic start you switch off is removed. An FRM address on another PC in the settings file stays, only its
port changes.

## Another folder

When the player picks another folder, Setup first uninstalls the old copy. Settings and history are in
`%APPDATA%\Satiscope` and stay.

## Test

The release workflow installs silently, uninstalls, then clicks through every screen. A stand-in for the Mod Manager opens
during that test, because the machine has no game. The pictures are in the run's
`installer-pictures` artifact.
