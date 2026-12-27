# Sharing with friends
<!-- search: multiplayer co-op coop invite friend remote -->

Friends open Satiscope in a browser and see the world you follow while you play. Co-op is peer to peer, so the data comes
from your PC and only updates while your game runs.

## Turning it on
<!-- search: enable start tunnel stop share -->

1. Open **Multiplayer**, or **Settings > Sharing**, and turn sharing on.
2. Pick a tunnel. It carries friends' requests to your PC.
3. [Add a friend](#adding-a-friend) and send them the link.

Sharing is off at every start, so turn it on again after a restart. While it is on, a strip at the top of the app says so
and has a **Stop sharing** button.

## Picking a tunnel
<!-- search: cloudflared tailscale funnel zerotier vpn internet address -->

| Tunnel                  | Friends need                 | Address                              |
|-------------------------|------------------------------|--------------------------------------|
| Cloudflare quick tunnel | Only a browser               | A new one every time you start it    |
| Tailscale Funnel        | Only a browser               | Stays the same                       |
| Tailscale sharing       | A Tailscale account and app  | Stays the same                       |

### Cloudflare quick tunnel
<!-- search: cloudflared download remove uninstall -->

Satiscope starts `cloudflared` with one button. If it is not on your PC, install it from the Multiplayer tab or
**Settings > Sharing**.

- **Check** asks GitHub for the newest release and shows its version and size. Nothing is downloaded until you confirm.
- The program comes from `github.com/cloudflare/cloudflared`. Its size, SHA-256 checksum and Cloudflare's signature are
  checked before it is kept.
- It is stored in `%APPDATA%\Satiscope\system\cloudflared` and only runs when you start a tunnel.
- **Remove** stops the tunnel and deletes it. A `cloudflared` you installed yourself is never touched.

Friends see changes every 3 seconds, because this tunnel has no live stream.

### Tailscale Funnel

Funnel gives a free public address on port 443, 8443 or 10000. Set the address by hand in Satiscope. A quick tunnel takes
its place only while that tunnel runs.

A Funnel address is listed in public certificate logs, so strangers can find it.

### Tailscale sharing

Your PC serves the share port with Tailscale Serve. Tailscale's own invite links last up to 30 days.

## Adding a friend
<!-- search: invite link expire copy permission -->

1. Give the friend a name of up to 40 characters.
2. Choose **View**, or **View and edit Work**.
3. Choose how many days the link is valid, from 1 to 30. The default is 7.
4. Send the link. It must be opened within 24 hours.

**Copy link** gives the same link again and opens it for another 24 hours. **Make new link** replaces it, and the old link
stops working.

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

The link keeps working when your tunnel gets a new address, until it expires or you revoke it. It looks up the current
address in a small link service, run by Satiscope's developer on Google Cloud. When the service is down, the link uses
the address it was made with.

### What the link service stores
<!-- search: privacy data stored delete deleted google cloud encrypted personal -->

One record per host, and no factory data:

- Your tunnel's address, encrypted separately for each friend link. The key is made from the link, so the service can't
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
  share.

The website never receives the address or the key in a link. They are after the `#`, which browsers don't send.

### Opening a link in the app
<!-- search: shared with you world switcher friend factory -->

This needs the installed Windows app.

- The link opens the factory in the browser. The first time, a window there offers to open it in Satiscope. The join page
  keeps an **Open in app** button for later.
- Satiscope shows the address and asks before it adds the factory.
- Added factories are in the world switcher under **Shared with you**, with whether the host shares right now. **All
  worlds** can remove them.
- A factory opens in a window of its own, which loads only the friend's address and can't download files. Export a Work
  list from the browser instead.
<!-- join page end -->

## What friends see
<!-- search: inventory permission read only viewer -->

- The app pages for the followed world, read only: map, overview, doctor, power, transport, storage and work.
- The position of every player.
- Inventories, only when you show them in Settings.

They don't see settings, backups, the server page, the dedicated server's alerts or the game's controls.

Pins, drawings and network colours are not shared. They stay in each visitor's browser, and view-only visitors can't add
them.

## What friends cannot do

- Change settings.
- Restore backups.
- Launch or quit the game, or stop Satiscope.
- Change the work list, unless their link has **View and edit Work**.

## Anyone with the address
<!-- search: guest viewer editor public without link -->

The tunnel's address opens the factory too, without a friend link. These visitors are guests. The first visit shows a page
that says some features need a friend link.

- In the Sharing card, pick **Viewer** (default) or **Editor**. Editor lets guests change the Work list, signed Guest.
- Editor goes back to Viewer when sharing stops.
- Switching to Editor makes a copy of the Work list first.
- Guests never get inventories or plugin data. They see at most a day of history.

## Players and tasks
<!-- search: play time online joined left assign -->

The Multiplayer tab lists each player with whether they are online, where they are, and how long Satiscope has seen them
play, today and in all. Play time counts only while Satiscope runs. A player joining or leaving raises an alert, which you
can switch off in **Settings > Alerts**.

A Work task can be assigned to a player. Friends with **View and edit Work** can assign tasks too. A shared Work list holds
up to 500 tasks and 100 projects. A longer list stays in your own browser.

## Revoking a friend
<!-- search: remove block kick access -->

**Revoke** removes the friend's link and ends their open sessions. Reloading then shows what anyone with the address sees.
To shut them out completely, stop sharing.

## What a friend sees when it ends
<!-- search: sharing stopped link no longer works error -->

- **Sharing stopped:** your PC gives no answer. Sharing or Satiscope is off, or the connection dropped. The page comes back
  by itself once your PC answers again.
- **This link no longer works:** the link was revoked, has expired or was opened on too many devices.

<!-- join page off -->
Stopping sharing also stops the tunnel. A new quick tunnel has a new address, so friends then need a new link.
<!-- join page end -->

## Auto-off
<!-- search: timer hours turns off by itself -->

Sharing turns itself off after 4 hours by default. Set the hours to 0 to keep it on. Only a change of the hours starts the
time again.

## Security
<!-- search: safe port 8092 token privacy -->

- The share port listens on `127.0.0.1:8092` only.
- Friends read only the world you follow.
- The FRM token never leaves your PC.
- Invite links are stored as hashes, and encrypted for your Windows user so they can be copied again.
