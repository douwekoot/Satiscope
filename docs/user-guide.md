# User guide

Satiscope shows your Satisfactory factory in a window beside the game. It runs on Windows 10 or 11.

## Install
<!-- search: download setup installer windows firewall -->

1. Download [Satiscope-Setup.exe](https://github.com/douwekoot/Satiscope/releases/latest/download/Satiscope-Setup.exe) and run it.
2. The installer isn't code-signed. If Windows SmartScreen appears, choose **More info**, then **Run anyway**. To check the download first, see [SECURITY.md](https://github.com/douwekoot/Satiscope/blob/main/SECURITY.md).
3. Choose how Satiscope opens and where it is installed.
4. Keep the game boxes ticked. They install the Ficsit Remote Monitoring (FRM) mod, turn on its web server and block its
   port from your network.
5. Close the game while the installer changes its settings. The last screen lists anything that still has to be done.

## Start
<!-- search: open launch autostart world switch -->

Load your world, then open Satiscope. With "Start when you load a world in Satisfactory" ticked during install, it opens by itself when a
world loads.

The top left shows which world you are looking at. Click it to switch worlds.

When the game is closed, Satiscope shows the last known state or reads your newest save. Power figures from a save
are those of the moment it was made. A save has no fuse state, power history or alerts.

A machine without power says why: no wire, a power switch that is off, or a circuit that nothing feeds. Without the mod
this comes from your newest save.

## Pages
<!-- search: tabs screens -->

| Page         | Use it to                                                            |
|--------------|----------------------------------------------------------------------|
| [Dashboard](problems.md#dashboard) | See what is wrong now and what to do about it.                        |
| [Overview](factory-pages.md#overview) | See every factory, power, transport and storage on one screen.        |
| [Doctor](problems.md#doctor) | Find why a production line is slow and how to fix it.                 |
| [Map](map.md) | Find machines, trains, players and collectibles. Add pins and drawings. |
| [Work](problems.md#work) | Keep a task list.                                                     |
| [Power](factory-pages.md#power) | Follow consumption, capacity and batteries over time.                 |
| [Transport](factory-pages.md#transport) | Check trains, trucks and drones.                                      |
| [Resources](factory-pages.md#resources) | See what you make and use per item, and what is stored.               |
| [AWESOME Sink](factory-pages.md#awesome-sink) | See points and the time to the next coupon.                           |
| [Multiplayer](sharing.md) | Share your world with friends and see who is online.                  |
| [Server](server.md) | Watch and manage a dedicated server.                                  |

## Alerts and overlay
<!-- search: notifications minimap hotkey -->

Windows notifications warn about tripped fuses, low batteries and derailed trains. Change them in
**Settings > Alerts**.

The minimap overlay is turned on and off with `Ctrl+Alt+M`. Set the game to windowed or borderless, because the
overlay can't show over exclusive fullscreen. Change it in **Settings > Overlay**.

## Sharing

Turn sharing on in **Multiplayer**, pick a tunnel and add a friend. Anyone with the address can view the factory,
with or without their own link. [Sharing with friends](sharing.md) has the details.

## Backups
<!-- search: restore save copy -->

Satiscope copies your newest saves every 30 minutes and keeps 20 copies per world. Restore one in
**Settings > Backups** with the game closed. The current save is backed up first, and
that copy stays when older ones are deleted (the last 10).

## Cache
<!-- search: clear old data -->

Satiscope keeps the last data from the game to show while it is off. That includes Doctor findings, AWESOME Sink
figures, resource nodes and collectibles. **Settings > Cache** clears it.

## Settings file

Options without a place in the app are in the [settings file](settings-file.md).

## Updates and removal
<!-- search: uninstall delete remove upgrade version -->

Updates are in **Settings > Updates**.

To remove Satiscope, use **Installed apps** in Windows Settings. Your settings, history and backups stay in
`%APPDATA%\Satiscope`.

## When something is wrong

[Troubleshooting](troubleshooting.md) lists the common problems and what to check.
