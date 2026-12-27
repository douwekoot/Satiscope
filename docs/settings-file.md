# Settings file and files

Most settings are on the **Settings** page. A few are only in the settings file.

## Settings file
<!-- search: config json options port -->

`%APPDATA%\Satiscope\config.json`. Every key is optional. Restart Satiscope after editing it.
[The example file](../companion.config.example.json) lists them all.

| Key                  | Use                                                              |
|----------------------|------------------------------------------------------------------|
| `world`              | Start automatically only for this world.                         |
| `host`               | FRM's address, `http://127.0.0.1:8080` by default.               |
| `port`               | Satiscope's port, 8091 by default.                               |
| `interval`           | Seconds between readings, at least 5.                            |
| `saveDir`            | Another folder with save files.                                  |
| `app`                | `false` opens Satiscope in your browser, with a tray icon.       |
| `areas.hubName`      | Name of your main factory.                                       |
| `areas.stockFloor`   | Floor of the main factory that outposts deliver to.              |
| `areas.halls`        | Elevator stops whose floors hold only storage.                   |
| `areas.suppliers`    | Areas that are not expected to deliver stock.                    |
| `backups.dir`        | Where save backups go.                                           |
| `share.cloudflared`  | Your own `cloudflared` program.                                  |

## Your files
<!-- search: appdata folder move new pc transfer data -->

Everything is in `%APPDATA%\Satiscope`: settings, history, backups, the last known state and plugins. Copy that folder to
keep it.

Work tasks are stored on the PC that runs Satiscope. Export the list in **Work** to take it elsewhere.
