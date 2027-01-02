# User guide

Satiscope shows your Satisfactory factory in a window beside the game. It runs on Windows 10 or 11.

## Install
<!-- search: download setup installer windows firewall -->

1. Download [Satiscope-Setup.exe](https://github.com/douwekoot/Satiscope/releases/latest/download/Satiscope-Setup.exe) and run it.
2. The installer isn't code-signed. If Windows SmartScreen appears, choose **More info**, then **Run anyway**. To check the download first, see [SECURITY.md](https://github.com/douwekoot/Satiscope/blob/main/SECURITY.md).
3. Choose where Satiscope is installed, how it opens and when it starts.
4. Close the game, and keep the boxes for connecting to the game ticked. They get the Ficsit Remote Monitoring (FRM) mod,
   turn on its web server and block its port from your network.
5. If the mod is missing, Satisfactory Mod Manager opens on its page. Press **Install** there.
6. The last screen lists anything that still has to be done.

## Start
<!-- search: open launch autostart world switch -->

Load your world, then open Satiscope. With "Start when you load a world in Satisfactory" ticked during install, it opens by itself when a
world loads.

While the game runs, the pages and the map update on their own.

The top left shows which world you are looking at. Click it to switch worlds, or to let **Auto-switch** follow the one
you play. **All worlds** is where you rename or hide a world, choose another save folder, or delete what Satiscope saved
about a world.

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
| [Transport](factory-pages.md#transport) | Check trains, trucks and drones: what is stuck or out of fuel, and the fuel at drone ports and truck stations. |
| [Resources](factory-pages.md#resources) | See what you make and use per item, what is stored, and player inventory. |
| [Fluids](factory-pages.md#fluids) | Check pipe problems, buffers, pumps and fluid balance. |
| [Progression](factory-pages.md#progression) | Track the Space Elevator, HUB, MAM, collectibles and alternate recipes. |
| [AWESOME Sink](factory-pages.md#awesome-sink) | See points and the time to the next coupon.                           |
| [Multiplayer](sharing.md) | Share a world with friends and see who is online.                  |
| [Server](server.md) | Watch and manage a dedicated server.                                  |

## Alerts and overlay
<!-- search: notifications minimap hotkey -->

Windows notifications warn about tripped fuses, low or empty batteries, derailed trains and players who join or leave.
**Settings > Alerts** turns each kind on or off. It also has one for storage that just filled up, which is off at first,
quiet hours, and a test alert.

The minimap overlay is turned on and off with `Ctrl+Alt+M`. Set the game to windowed or borderless, because the
overlay can't show over exclusive fullscreen. Change its keys and look in **Settings > Overlay**.

## Sharing

Each world has its own sharing switch, link and friends. On the **Multiplayer** page, turn **Sharing** on and add a
friend. Or use **Copy link** at **Anyone with the link**: that one is for everybody. A factory a friend shares with you
is a world in the world switcher. [Sharing with friends](sharing.md) has the details.

## Backups
<!-- search: restore save copy -->

Satiscope copies the saves of the three worlds you played last, every 30 minutes, and keeps 20 copies of each save. Both
numbers can be changed in **Settings > Backups**.

Restore a copy there with the game closed. The current save is backed up first. The last 10 of those copies stay when
older ones are deleted.

## Save repair
<!-- search: player stuck cannot join broken character remove hub experimental -->

**Settings > Save repair** can move a player to the HUB or remove a player from a save. It is experimental. Close the
game first. Satiscope writes a new save with "(repaired)" in its name and leaves your own save as it is.

## Plugins
<!-- search: extension addon community verified permission -->

Plugins add pages and problems to Satiscope. Put a plugin's folder in `%APPDATA%\Satiscope\plugins`, restart Satiscope and
turn it on in **Settings > Plugins**. Satiscope first shows what the plugin may do.

**Verified** plugins are on Satiscope's own list. **Unverified** ones have not been checked.

## Cache
<!-- search: clear old data -->

Satiscope keeps the last data from the game to show while it is off. That includes Doctor findings, AWESOME Sink
figures, resource nodes and collectibles. **Settings > Cache** clears it.

## Settings file

Options without a place in the app are in the [settings file](settings-file.md).

## Updates and removal
<!-- search: uninstall delete remove upgrade version beta alpha pre-release test -->

Satiscope looks for a new version every 6 hours. **Settings > Updates** can turn that off, look now, or install updates
without asking.

Now and then Satiscope shows an announcement from satiscope.app. Close it and it does not come back. **Show
announcements** in the same place turns them off.

**Opt in to early versions** in the same place adds betas, or betas and alphas, to the updates you are offered. They
come out earlier and are less tested. If you turn it off while you run one, you keep it until the next full release.

To remove Satiscope, use **Installed apps** in Windows Settings. Your settings, history and backups stay in
`%APPDATA%\Satiscope`.

## When something is wrong

[Troubleshooting](troubleshooting.md) lists the common problems and what to check.
