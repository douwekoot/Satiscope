# User guide

Satiscope shows your Satisfactory factory in a window beside the game. It runs on Windows 10 or 11.

## Install

1. Download [Satiscope-Setup.exe](https://github.com/douwekoot/Satiscope/releases/latest/download/Satiscope-Setup.exe) and run it.
2. The installer isn't code-signed. If Windows SmartScreen appears, choose **More info**, then **Run anyway**. To check the download first, see [SECURITY.md](https://github.com/douwekoot/Satiscope/blob/main/SECURITY.md).
3. Choose how Satiscope opens and where it is installed.
4. Keep the game boxes ticked. They install the Ficsit Remote Monitoring (FRM) mod, turn on its web server and block its
   port from your network.
5. Close the game while the installer changes its settings. The last screen lists anything that still has to be done.

## Start

Load your world, then open Satiscope. With "Start when you load a world in Satisfactory" ticked during install, it opens by itself when a
world loads.

The top left shows which world you are looking at. Click it to switch worlds.

When the game is closed, Satiscope shows the last known state or reads your newest save. Power figures from a save
are those of the moment it was made. A save has no fuse state, power history or alerts.

A machine without power says why: no wire, a power switch that is off, or a circuit that nothing feeds. Without the mod
this comes from your newest save.

## Pages

| Page         | Use it to                                                            |
|--------------|----------------------------------------------------------------------|
| Dashboard    | See what is wrong now and what to do about it.                        |
| Overview     | See every factory, power, transport and storage on one screen.        |
| Doctor       | Find why a production line is slow and how to fix it.                 |
| Map          | Find machines, trains, players and collectibles. Add pins and drawings. |
| Work         | Keep a task list.                                                     |
| Power        | Follow consumption, capacity and batteries over time.                 |
| Transport    | Check trains, trucks and drones.                                      |
| Resources    | See what you make and use per item, and what is stored.               |
| AWESOME Sink | See points and the time to the next coupon.                           |
| Multiplayer  | Share your world with friends and see who is online.                  |
| Server       | Watch and manage a dedicated server.                                  |

More: [Finding and fixing problems](problems.md), [Map](map.md), [Power, transport and resources](factory-pages.md) and
[Dedicated server](server.md).

## Alerts and overlay

Windows notifications warn about tripped fuses, low batteries and derailed trains. Change them in
**Settings > Alerts**.

The minimap overlay is turned on and off with `Ctrl+Alt+M`. Set the game to windowed or borderless, because the
overlay can't show over exclusive fullscreen. Change it in **Settings > Overlay**.

## Sharing

Turn sharing on in **Multiplayer**, pick a tunnel and add a friend. Anyone with the address can view the factory,
with or without their own link. [Sharing with friends](sharing.md) has the details.

## Backups

Satiscope copies your newest saves every 30 minutes and keeps 20 copies per world. Restore one in
**Settings > Backups** with the game closed. The current save is backed up first, and
that copy stays when older ones are deleted (the last 10).

## Cache

Satiscope keeps the last data from the game to show while it is off. That includes Doctor findings, AWESOME Sink
figures, resource nodes and collectibles. **Settings > Cache** clears it.

## Settings file

Options without a place in the app are in the [settings file](settings-file.md).

## Updates and removal

Updates are in **Settings > Updates**.

To remove Satiscope, use **Installed apps** in Windows Settings. Your settings, history and backups stay in
`%APPDATA%\Satiscope`.

## When something is wrong

| Problem                         | Check                                                                            |
|---------------------------------|----------------------------------------------------------------------------------|
| No live data while you play     | A world is loaded, FRM is installed and its web server is on (port 8080).         |
| No world map behind the markers | Run the installer again while you are online.                                     |
| Fuses or power history missing  | The data comes from a save. They need the mod and the running game.               |
| No notifications                | Satiscope is running and its window is not in front.                              |
