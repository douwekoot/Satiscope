# Troubleshooting
<!-- search: problem error help broken not working fix -->

## Windows blocks the installer
<!-- search: smartscreen unknown publisher virus unsigned protected your pc -->

The installer isn't code-signed. If Windows SmartScreen appears, choose **More info**, then **Run anyway**. To check the
download first, see [SECURITY.md](https://github.com/douwekoot/Satiscope/blob/main/SECURITY.md).

## No live data while you play
<!-- search: frm ficsit remote monitoring mod port 8080 offline connection empty web server -->

Check that:

1. A world is loaded.
2. The Ficsit Remote Monitoring (FRM) mod is installed.
3. FRM's web server is on, at port 8080.

Running the installer again with the game boxes ticked sets up the mod and its web server. If it can't change the game's
settings, open **Options > Mods > Ficsit Remote Monitoring** in Satisfactory and turn on the web server's autostart there.

## The figures don't change
<!-- search: paused frozen stuck old -->

If the top left says **Paused**, the game is paused and the figures are frozen until you continue. If the game is
closed or you are looking at another world, Satiscope shows saved data; pick the world you are playing in the world
switcher at the top left.

## No world map behind the markers
<!-- search: black background missing image -->

Run the installer again while you are online.

## Fuses or power history are missing
<!-- search: electricity graph save -->

The data comes from a save. Fuses and power history need the mod and the running game. Collectibles do too.

## No notifications
<!-- search: alerts windows sound popup -->

Notifications only show while Satiscope is running and its window is not in front. Turn each kind on or off in
**Settings > Alerts**. Quiet hours there hold them back. **Test alert** shows one right away.

## The minimap overlay doesn't show
<!-- search: fullscreen borderless ctrl alt m -->

Press `Ctrl+Alt+M`, or the keys you chose in **Settings > Overlay**. Set the game to windowed or borderless, because the overlay can't show over exclusive fullscreen.

## The Doctor doesn't list a slow line
<!-- search: missing diagnosis -->

A line has to be slow for two minutes before the Doctor lists it.

## A friend can't open the link
<!-- search: sharing invite expired sharing stopped no longer works -->

- The **Multiplayer** page says **Waiting for Cloudflare**: Cloudflare hasn't published your address yet. This can take 20 minutes. Leave
  sharing on.
- A new link must be opened within 24 hours. **Copy link** opens it for another 24 hours.
- Sharing turns itself off after 4 hours by default, and it is off after a restart.
<!-- join page off -->
- A new Cloudflare quick tunnel has a new address, so friends need a new link.
<!-- join page end -->
<!-- join page on -->
- If your tunnel has a new address and the [link service is off](sharing.md#when-the-link-service-is-off), use **Copy
  link** and send the link again.
<!-- join page end -->

See [Sharing with friends](sharing.md#what-a-friend-sees-when-it-ends).

## Something else

Report it on [GitHub](https://github.com/douwekoot/Satiscope/issues).
