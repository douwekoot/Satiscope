# Sharing with friends

Friends open Satiscope in a browser and see the world you follow while you play.

## Anyone with the address

The bare address opens the factory too, without a friend link. The first visit shows a page that says some features need a friend link.

- The host picks Viewer (default) or Editor in the Sharing card. Editor lets anyone with the address change the Work list, signed Guest.
- Editor is never saved. It is Viewer again when sharing stops.
- The Work board holds up to 500 tasks and 100 projects. A longer list stays in your own browser and is not shared.
- Switching to Editor copies the board file to `board-<hash>.json.before-editors` first.
- Guests never get inventories or plugin data, including plugin alerts and tips. They read at most a day of history, and have their own lower limits.
- A Tailscale Funnel address is listed in public certificate logs, so strangers can find it.
- Revoking a friend removes their name and access. They can still view with the address, and edit while it is Editor.

Pins, drawings and network colours are not shared. They stay in each visitor's browser, and view-only visitors cannot add them.

## What friends see

- The app pages for the followed world, read only: map, overview, doctor, power, transport, storage and work.
- The position of every player.
- Inventories are hidden by default. Show them in Settings.
- Nothing about settings, backups, the server page, the dedicated server's alerts or the game's controls.
- The factory only updates while your game runs. Co-op is peer to peer, so the data comes from your PC.

## Players and tasks

The Multiplayer tab lists each player with whether they are online, where they are, and how long Satiscope has seen them play, today and in all. Play time counts only while Satiscope runs. A player joining or leaving raises an alert, which you can switch off in Settings > Alerts.

A Work task can be assigned to a player. Friends with View and edit Work can assign tasks too.

## What friends cannot do

- Change settings.
- Restore backups.
- Launch or quit the game, or stop Satiscope.
- Change the work list, unless their link has View and edit Work.

## Turning it on

Turn sharing on from the Multiplayer tab or Settings > Sharing. Sharing is off at every start, so turn it on again after a restart. While it is on, a strip at the top of the app says so and has a Stop sharing button.

A tunnel carries friends' requests to the share port on your PC. Use one of these, in this order.

### Cloudflare quick tunnel

Satiscope starts `cloudflared` with one button. If it is not on your PC, install it from the Multiplayer tab or the Settings > Sharing tunnel row (Windows).

- Check asks GitHub for the newest release and shows its version and size. Nothing is downloaded until you confirm.
- The program comes from `github.com/cloudflare/cloudflared`. Its size, SHA-256 checksum and Cloudflare's signature are checked before it is kept.
- It is stored in `%APPDATA%/Satiscope/system/cloudflared/`, and it only runs when you start a tunnel.
- Remove stops the tunnel and deletes it. A `cloudflared` you installed yourself is never touched.

The program used is, in this order, the `share.cloudflared` path from the settings file, the one Satiscope installed, then `cloudflared` on the PATH.

The address is new every time you start it. There is no live stream, so the app polls every 3 seconds.

Use it for testing. It allows 200 requests in flight, and Satiscope answers `503` above 150.

### Tailscale Funnel

Funnel gives a public address. It is free.

It uses port 443, 8443 or 10000. Friends need no client. Set the address by hand. A quick tunnel takes its place only while that tunnel runs.

### Tailscale sharing

Friends need their own Tailscale account and client.

Your PC serves the share port with Tailscale Serve.

Invite links last up to 30 days.

ZeroTier's free plan allows 10 devices, so it is not recommended.

## Adding a friend

1. Give the friend a name of up to 40 characters.
2. Choose View, or View and edit Work.
3. Choose how many days the link is valid, from 1 to 30. The default is 7.
4. Send the link. It must be opened within 24 hours.

Copy link gives the same link again and opens it for another 24 hours. Make new link replaces it, and the old link stops working.

### Links through satiscope.app

Not on yet: it waits until the page is live.

A friend link for a Cloudflare or Tailscale tunnel can go to `satiscope.app/join/` first. The page shows the tunnel address, and the friend presses **View factory**.

- The tunnel address and the token are after the `#`, so the website never receives them.
- The page opens only `trycloudflare.com` and `ts.net` addresses. Another address gets a direct link.
- The tunnel still carries the data.
- To turn it on, publish the website with `site/join/`, then set `JOIN_PAGE` in `src/share.js`.

### Links that follow a new address

Not on yet: the service is online, but new links wait for the join page.

The host publishes its current tunnel address to a small directory (`src/directory.js`). A satiscope.app link looks it up, so it keeps working when the address changes.

- The directory holds one record per host: the address, encrypted once per friend link and signed by the host. It never gets factory data.
- Revoking or replacing a link removes its entry, so it stops following. Anyone who knows the current address can still view with it.
- When the directory is down, the link uses the address it was made with.
- A link must be opened within 24 hours the first time. After that it works until it expires or is revoked, because a new address has no cookie.
- A fourth device waits while three are in use. A device that was not used for a minute gives up its place.
- The service is `services/link-directory/`, on Google Cloud Run. Its limits are in its README.
- Its address is `DIRECTORY` in `src/directory.js`, its copy in the service folder and `site/join/join.js`, and `connect-src` on the join page. It comes on together with `JOIN_PAGE`.

### Opening a link in the app

This comes on with the links above. It needs the installed Windows app.

- The link opens the factory in the browser. The first time, a window there offers to open it in Satiscope. The join page keeps an **Open in app** button for later.
- Satiscope shows the address and asks before it adds the factory.
- Added factories are in the world switcher under **Shared with you**, with whether the host shares right now. **All worlds** can remove them.
- A factory opens in a window of its own. That window loads only the friend's address: no other site, nothing on your PC, no downloads and no pop-ups (`electron/sharedwin.cjs`). Exporting a Work list therefore needs the browser.
- The list is in `%APPDATA%/Satiscope/friend-factories.json`. The key in each link is encrypted for your Windows user.

## Revoking a friend

Revoke removes the friend's link and ends their open sessions. Reloading then shows what anyone with the address sees.

## Sessions

A link can open on 3 devices. A fourth device replaces the oldest one.

## What a friend sees when it ends

The friend's page is replaced by a card. The page cannot tell why the host went away, so the text covers every cause.

- The page checks three times before it says so, and comes back by itself once the host answers again.
- Switching sharing off, auto-off included, also stops the tunnel. A new quick tunnel has a new address, so friends then need a new link.
- No answer (sharing off, auto-off, Satiscope closed or the connection dropped): "Sharing stopped", with the world and the time of the last update, and Try again.
- The host rejects the link (revoked, expired, or replaced by a fourth device): "This link no longer works", without Try again, since the same link fails again.

Your own page does not change.

## Auto-off

Sharing turns itself off after 4 hours by default. Set the hours to 0 to keep it on. Only a change of the hours starts the time again.

## Security

- The share port listens on `127.0.0.1:8092` only.
- Sharing is off at every start.
- Friends read only the world you follow.
- The FRM token never leaves your PC.
- Invite links are stored as hashes, and encrypted for your Windows user so they can be copied again.
