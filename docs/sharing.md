# Sharing with friends
<!-- search: multiplayer co-op coop invite friend remote -->

Friends open Satiscope in a browser and see one of your worlds. Co-op is peer to peer, so the data comes from your PC and
only updates while your game runs that world.

## One link per world
<!-- search: several worlds save switch menu which world -->

The **Multiplayer** page is about the world picked in the world menu. Each world has its own switch, links, friends and
settings. A link always shows the world it was made for, whatever you pick or play afterwards.

- You can share several worlds at once. Each one runs its own tunnel.
- While your game runs the shared world, friends see it live. Otherwise they see its last state or newest save.
- Friends of a world you aren't playing get no alerts, tips or forecast.
- A factory a friend shares with you can't be shared on.
- Deleting a world in **All worlds** stops its links.

Links made before this change stay with the world they showed.

## Sharing through satiscope.app

**Not on yet.** It comes with a later version. Until then, sharing uses a tunnel as described below.

Friends open the factory at `view.satiscope.app`, without a tunnel. It is the default for new shares. A tunnel can still be
picked at **Sharing through > Change** while sharing is off.

It differs from tunnel sharing:

- With your PC off, friends see the last copy and its time. The Work list is then read only.
- The switch stays on after a restart, and there is no auto-off.
- Switching sharing off deletes the copy on the server. Cloudflare can keep a recoverable encrypted copy for up to 30 days.
- The copy is also deleted 30 days after your PC last connected.
- **Edit Work** for the link for everyone goes back to **View** after 4 hours or a restart.

### What the server stores

Your PC encrypts the factory data and the Work list before sending them, with keys that are in your links. The server,
a Cloudflare Worker, stores them without being able to read them. Stored data is kept in the EU.

It can see IP addresses, message sizes, times and how many are watching. It does not store IP addresses, and request logs
are off. For each link it stores a fingerprint of its password, view or edit, the end date, when it was first opened and
which devices use it. Friend names, settings, backups, saves, tokens and the map from your game files are not uploaded.

Whoever controls `view.satiscope.app` could change the page to read keys. The encryption protects stored data and a
broken-into server, not a dishonest operator.

## Turning it on
<!-- search: enable start tunnel stop share -->

1. Pick the world in the world menu. Open the **Multiplayer** page and turn on **Sharing**. This also starts the tunnel, which carries friends' requests to
   your PC. The first time, press **Install Cloudflare Tunnel**, or [set up another tunnel](#picking-a-tunnel).
2. [Add a friend](#adding-a-friend) and send them the link, or use [one link for everyone](#anyone-with-the-link).

Sharing is off at every start, so turn it on again after a restart. While it is on, a strip at the top of the app names the
shared worlds and has a button to stop.

## Picking a tunnel
<!-- search: cloudflared tailscale funnel zerotier vpn internet address -->

| Tunnel                  | Friends need                 | Address                              |
|-------------------------|------------------------------|--------------------------------------|
| Cloudflare quick tunnel | Only a browser               | A new one every time you start it    |
| Tailscale Funnel        | Only a browser               | Stays the same                       |
| Tailscale sharing       | A Tailscale account and app  | Stays the same                       |

### Cloudflare quick tunnel
<!-- search: cloudflared download remove uninstall -->

Satiscope starts and stops `cloudflared` with the **Sharing** switch. If it is not on your PC, press **Install
Cloudflare Tunnel** on the **Multiplayer** page. If the tunnel stops by itself, the page shows where the connection breaks
and has a **Start tunnel** button.

Cloudflare can take up to 20 minutes to publish a new address. The page says **Waiting for Cloudflare** until the address
works. Leave sharing on while it waits: turning it off and on gets another address and starts the wait over.

- Satiscope asks GitHub for the newest release and shows its version and size. Nothing is downloaded until you confirm.
- The program comes from `github.com/cloudflare/cloudflared`. Its size, SHA-256 checksum and Cloudflare's signature are
  checked before it is kept.
- It is stored in `%APPDATA%\Satiscope\system\cloudflared` and only runs while you share.
- **Remove**, under **Change** at **Tunnel**, stops the tunnel and deletes it. A `cloudflared` you installed yourself is never touched.

Friends see changes every 3 seconds, because this tunnel has no live stream.

### Tailscale Funnel

Funnel gives a free public address on port 443, 8443 or 10000. Point it at `http://127.0.0.1:8092`, then enter the
address on the **Multiplayer** page. A second world uses the next free port, 8094 (8093 belongs to the Satiscope game mod), and needs its own host name. The **Tunnel**
window shows the port: press **Change** at **Tunnel** and pick **Your own tunnel**. Satiscope then uses that
address and doesn't start the Cloudflare tunnel.

A Funnel address is listed in public certificate logs, so strangers can find it.

### Tailscale sharing

Your PC serves the share port, `http://127.0.0.1:8092`, with Tailscale Serve. Enter its address at **Your own
tunnel** too. Tailscale's own invite links last up to 30 days.

## Adding a friend
<!-- search: invite link expire copy permission -->

1. Press **Add friend** and enter a name of up to 40 characters. "Guest" and "Host" are taken.
2. Choose **View** or **Edit Work**.
3. Choose how long the link works: 1, 3, 7, 14 or 30 days, or **No end date**. The default is 7 days.
4. Send the link. It must be opened within 24 hours.

**Copy link** gives the same link again and opens it for another 24 hours. **Make new link** replaces it, and the old link
stops working. Friends who already have the factory open stay signed in, except on a link without an end date.

A link without an end date works until you revoke it. It still opens your factory only while you share. Anyone who gets
hold of it can use it too, so give each friend their own link and revoke the ones you no longer need.

You can have 19 friend links per world. Revoke one to make room.

A link can open on 3 devices.
<!-- join page off -->
A fourth device replaces the oldest one.
<!-- join page end -->
<!-- join page on -->
A fourth device waits while three are in use. A device that was not used for a minute gives up its place.
<!-- join page end -->

<!-- join page on -->
## Links through satiscope.app
<!-- search: join page address changes link service directory open in app -->

A friend link for a Cloudflare or Tailscale tunnel goes to `satiscope.app/join/` first. The page shows the tunnel address,
and the friend presses **View factory**. The tunnel still carries the data.

The [link for everyone](#anyone-with-the-link) works the same way.

A link keeps working when your tunnel gets a new address, until it expires or you revoke it. It looks up the current
address in a small link service, run by Satiscope's developer on Google Cloud. Sharing still has to be on, and your game
running, for the friend to see anything new.

### When the link service is off
<!-- search: down limit reached unavailable daily monthly cap address could not update -->

The service has a daily limit and a monthly spending limit. After the daily limit it works again the next day. After the
spending limit it stays off until the next month.

- **Your tunnel still has the address the link was made with:** the link works as usual.
- **Your tunnel has a new address since then:** the link doesn't find you. Use **Copy link** and send it again, because
  a copied link holds the current address.
- **A factory saved in the app:** the app tries the last address it knew.

Friends who already have your factory open notice nothing while your tunnel stays the same. The Sharing card shows
"Could not update the satiscope.app links" when Satiscope can't reach the service. It tries again by itself, at least once an
hour.

### What the link service stores
<!-- search: privacy data stored delete deleted google cloud encrypted personal -->

One record per host, and no factory data:

- Your tunnel's address, encrypted separately for each friend link, and for the link for everyone once you have copied it.
  The key is made from the link, so the service can't
  read the address.
- A public key, which shows that only you can change the record.
- A counter that goes up with every change.

The service sees the internet address of whoever contacts it. It holds that in memory to limit requests and doesn't store
it. Its request logs are off. Google runs the servers, under its own
[privacy policy](https://cloud.google.com/terms/cloud-privacy-notice).

### When it is deleted
<!-- search: privacy delete remove data retention 30 days -->

- Revoking or replacing a link removes that link's address from the record.
- The whole record is deleted 30 days after Satiscope last updated it. Satiscope updates it at least once a day while you
  share. After a longer break the record is made again when you share, and links without an end date work again.

The website never receives the address or the key in a link. They are after the `#`, which browsers don't send.

### Opening a link in the app
<!-- search: shared with you world switcher friend factory -->

This needs the installed Windows app.

- The link opens the factory in the browser. The first time, a window there asks "Open this factory in the Satiscope
  app?". On Windows, the join page keeps an **Open in app** button for later.
- Satiscope shows the address and asks before it adds the factory. It holds up to 30.
- Added factories are in the world switcher, like your own worlds. Each one says **Shared now**, **Not shared right now**
  or **Link no longer works**. **All worlds** can remove them.

Pick a shared factory in the world switcher and the whole app shows it. Pick your own world to go back.

- It updates every 3 seconds. When your friend stops sharing, the last figures stay on screen.
- **Work** shows your friend's list. You can change it when your link has **Edit Work**.
- **Settings**, **Multiplayer** and **Server** stay your own.
- After a restart Satiscope starts on your own world.

A shared factory leaves out:

- The 3D view, Rebuild and Predicted speed.
- Timeline, Recap and transport Analytics.
- The names your friend gave to factories and floors.
<!-- join page end -->

## What friends see
<!-- search: inventory permission read only viewer -->

- These pages for the shared world, read only: Dashboard, Overview, Doctor, Map, Work, Power, Transport, Resources and
  AWESOME Sink.
- The position of every player.
- Inventories, only with **Show inventories** on in **Sharing settings**.

They don't get:

- Timeline, Recap and transport Analytics.
- Doctor's Improvements, resource Plans, Rebuild, Predicted speed and the 3D view.
- Settings, backups, plugin pages, and the Multiplayer and Server pages.
- The dedicated server's alerts and the game's controls.

Pins, drawings and network colours are not shared. They stay in each visitor's browser, and view-only visitors can't add
them.

## What friends cannot do

- Change settings.
- Restore backups.
- Launch or quit the game, or stop Satiscope.
- Change the work list, unless their link has **Edit Work**.

## Anyone with the link
<!-- search: guest viewer editor public everyone address without friend link -->

**Copy link** at **Anyone with the link** gives one link for everybody. It works while your tunnel runs. **View** and
**Edit Work** use the same link. The tunnel's address itself opens the factory too.
These visitors are guests. The first visit shows a page that says some features need a friend link.

- Pick **View** (default) or **Edit Work**. Edit Work lets guests change the Work list, signed Guest.
- Edit Work goes back to View when sharing stops.
- Switching to Edit Work makes a copy of the Work list first.
- Guests never get inventories or plugin data. They see at most a day of history.
<!-- join page on -->
- For a Cloudflare or Tailscale tunnel the link goes through satiscope.app and follows your tunnel to a new address. It has
  no end date.
- **Make new link** stops the old one. Someone who knows your tunnel's current address still gets in until that address
  changes.
<!-- join page end -->

## Players and tasks
<!-- search: play time online joined left assign -->

The Multiplayer page lists each player with where they are, when they were last seen and how long they played today. A
wide window also shows the play time in total. Press an online player to open the Map there. Play time counts only while
Satiscope runs. A player joining or leaving raises an alert, which you can switch off in **Settings > Alerts**.

A Work task can be assigned to a player. Friends with **Edit Work** can assign tasks too. A shared Work list
holds up to 500 tasks and 100 projects. A longer list stays in your own browser.

## Revoking a friend
<!-- search: remove block kick access -->

**Revoke** removes the friend's link and ends their open sessions. Reloading then shows what anyone with the link sees.
To shut them out completely, stop sharing.

## What a friend sees when it ends
<!-- search: sharing stopped link no longer works error -->

- **Sharing stopped:** your PC gives no answer. Sharing or Satiscope is off, or the connection dropped. The page comes back
  by itself once your PC answers again.
<!-- join page on -->
- **The host is not sharing right now:** you have not shared for 30 days. The same link works again once you do.
<!-- join page end -->
- **This link no longer works:** the link was revoked, has expired or was opened on too many devices.

<!-- join page off -->
Stopping sharing also stops the tunnel. A new quick tunnel has a new address, so friends then need a new link.
<!-- join page end -->

## Auto-off
<!-- search: timer hours turns off by itself -->

Sharing turns itself off after 4 hours by default. **Turn off after** in **Sharing settings** has 1, 2, 4 and 8 hours,
and **Never**. Changing it starts the time again.

## Discord alerts
<!-- search: webhook channel message bot notification -->

Your alerts can also be posted to a Discord channel. Make a webhook in the channel's settings in Discord, then paste its
address at **Discord alerts** in **Sharing settings**. **Remove** stops it.

The address is stored encrypted for your Windows user. Satiscope posts the alerts that are on in **Settings > Alerts**.

## Security
<!-- search: safe port 8092 token privacy -->

- The share ports listen on `127.0.0.1` only, from 8092 up.
- A link reads only the world it was made for.
- The FRM token never leaves your PC.
- Invite links are stored as hashes, and encrypted for your Windows user so they can be copied again.
