# Dedicated server

The **Server** page watches and manages a Satisfactory dedicated server.

## Connect
<!-- search: token api certificate -->

1. Open **Server** and enter the server's address and port (7777 unless you changed it).
2. In Satisfactory, open Server Manager, pick your server and run `server.GenerateAPIToken` in its console. Paste the
   token.
3. Check the certificate fingerprint and choose **Trust and connect**. Do this only on your own network.

The token is stored encrypted for your Windows user.

## Tabs

| Tab         | What is there                                                            |
|-------------|--------------------------------------------------------------------------|
| Status      | State, players, mods, uptime, the next autosave and recent activity.     |
| Performance | Tick rate and players over time.                                         |
| Saves       | Save, load, upload and delete saves, and the backups on this PC.         |
| Factory     | Machines and items from the server's newest save.                        |
| Admin       | Server name and Advanced Game Settings.                                  |

Loading a save, restarting and deleting ask you to confirm. A restart can wait until everyone has left, and
the world is saved first. Turning on Advanced Game Settings disables achievements, and you can't turn them off again in
that world.

## Live factory
<!-- search: frm mod firewall -->

Without FRM on the server, the factory comes from its newest save. For live figures, install Ficsit Remote Monitoring on
the server, start its web server and turn on **Read it live from FRM on the server** in the server settings. Allow port 8080 on the server only
from your PC.

## Starting a stopped server
<!-- search: ssh docker systemd linux -->

Satiscope can start a Docker container or a systemd service over SSH, with your own key.

- Log in once by hand first, so SSH knows the server.
- Docker rights amount to root. Use a key that can only run the start command, with
  `restrict,command="docker start <name>"` in `authorized_keys`.
- For systemd, the user needs passwordless `sudo` for that one command.
