# Code signing policy

Releases up to 1.1.1 are not signed. Satiscope is applying to SignPath Foundation. Releases signed under that programme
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
| You share your factory through satiscope.app | Satiscope's server on Cloudflare | Friends see your factory, also with your PC off. It is encrypted on your PC first. See [what the server stores](sharing.md#what-the-server-stores). |
| You share your factory through a tunnel | Cloudflare or Tailscale | Friends see your factory through the tunnel. See [sharing](sharing.md). |
| You turn on the plugin list | GitHub | The list of plugins, once a day. |
| You turn on a plugin | The addresses you approve for it | What the plugin does. |
| You share your factory with friend links | Satiscope's link service on Google Cloud | Keeping the links working when the tunnel's address changes. See [what it stores](sharing.md#what-the-link-service-stores). <!-- join page row --> |
| You open a friend's link | satiscope.app, then Satiscope's server or the link service | Reading the friend's factory, or finding its current address. <!-- join page row --> |
| You saved a friend's factory in the app | Satiscope's server, or the link service and the friend's tunnel | Showing whether it is shared now. <!-- join page row --> |
| You add a Discord webhook | Discord | Sending alerts. |
| You add a dedicated server | Your server | Watching and managing it. |

Privacy policies of these services:
[GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement),
[wiki.gg](https://www.indie.io/privacy-policy/), [Cloudflare](https://www.cloudflare.com/privacypolicy/),
[Tailscale](https://tailscale.com/privacy-policy), [Discord](https://discord.com/privacy).

## Uninstalling
<!-- search: remove delete -->

Windows Settings > Apps > Satiscope > Uninstall.
