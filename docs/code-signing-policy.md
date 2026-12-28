# Code signing policy

Releases up to 1.1.0 are not signed. Satiscope is applying to SignPath Foundation. Releases signed under that programme
carry this line:

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

## Team

- Committers and reviewers: [@douwekoot](https://github.com/douwekoot)
- Approvers: [@douwekoot](https://github.com/douwekoot)

Signed files are built from [the public source](https://github.com/douwekoot/Satiscope) by GitHub Actions. Each signing
request is approved by hand.

## Privacy
<!-- search: telemetry tracking data connections internet -->

Satiscope has no telemetry and no account. It reads the Ficsit Remote Monitoring mod on your own PC, or at the address
you set. It also makes these connections:

| When | Connects to | For |
|---|---|---|
| Every 6 hours, on by default | GitHub | Looking for a new version. **Settings > Updates** turns it off. |
| During installation | The Satisfactory Wiki | The world map and resource icons. |
| During installation, if you tick the FRM mod and Satisfactory Mod Manager is missing | GitHub | Downloading Satisfactory Mod Manager. It then gets the mod from ficsit.app. |
| By itself, while the game is closed, when the 3D map's machine models are missing | GitHub | Downloading Oodle from OodleUE, to read your game files. |
| You install the Cloudflare tunnel program | GitHub | Downloading cloudflared. |
| You share your factory | Cloudflare or Tailscale | Friends see your factory through the tunnel. See [sharing](sharing.md). |
| You turn on the plugin list | GitHub | The list of plugins, once a day. |
| You turn on a plugin | The addresses you approve for it | What the plugin does. |
| You share your factory with friend links | Satiscope's link service on Google Cloud | Keeping the links working when the tunnel's address changes. See [what it stores](sharing.md#what-the-link-service-stores). <!-- join page row --> |
| You open a friend's link | satiscope.app and the link service | Finding the friend's current address. <!-- join page row --> |
| You saved a friend's factory in the app | The link service and the friend's tunnel | Showing whether it is shared now. <!-- join page row --> |
| You add a Discord webhook | Discord | Sending alerts. |
| You add a dedicated server | Your server | Watching and managing it. |

Privacy policies of these services:
[GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement),
[wiki.gg](https://www.indie.io/privacy-policy/), [Cloudflare](https://www.cloudflare.com/privacypolicy/),
[Tailscale](https://tailscale.com/privacy-policy), [Discord](https://discord.com/privacy).

## Website visits
<!-- search: privacy cookies statistics analytics goatcounter satiscope.app -->

satiscope.app, its online demo and these docs count visits with [GoatCounter](https://www.goatcounter.com). The app does
not. The page that opens a friend's link does not either.

GoatCounter stores how often each page was opened, and totals of the sites visitors came from, browsers, systems,
screen widths and countries (for the US, Russia and China also the region). It sets no cookies and stores no IP addresses. To count a visitor once, it keeps
the IP address and browser name in memory for up to 8 hours. Its servers are in Finland and Germany. See its
[privacy policy](https://www.goatcounter.com/help/privacy).

GitHub counts how often each file of a release is downloaded.

## Uninstalling
<!-- search: remove delete -->

Windows Settings > Apps > Satiscope > Uninstall.
