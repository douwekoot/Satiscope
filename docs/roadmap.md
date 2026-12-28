# Roadmap

Source of truth for what is done, open and next. The Claude roadmap artifact is a rendered copy; update this file first. Last checked 2026-12-27 against dev.

Order: Step 0, Solo, Multiplayer, Server, public launch. All five are done.

## Done

- Step 0: branch cleanup, CI on pull requests, no AI tip pass, demo mode, browser tests.
- New app (React, Ant Design): Dashboard, Overview, Doctor, Map, Work, Power, Transport, Resources (with Storage as a view in it), Settings, Multiplayer, Server.
- Headless core, saved history and charts, power forecast, Windows alerts, save backups and in-app restore.
- Save fallback (map without the game), world switching, minimap overlay, Server tab (tried on a real server).
- Power figures, circuits, batteries and switch sides from a save, without the mod.
- Map pins, drawings, area categories, network colours and editing, power network filter, area preview box.
- Resources page, item search, Work needs list, follow player, chart gaps, update restart countdown.
- AWESOME Sink page (`src/sink.js`) and exploration map layer.
- Multiplayer wave A (`docs/sharing.md`): share port, invite links, Work board on the host, friend view, Discord webhook, Sharing card.
- Multiplayer tab with all sharing controls and one-click Cloudflare Tunnel install and remove. Settings has no Sharing section since 1.1.
- View-only friends see no Work edit controls.
- Sharing card layout fixed at 960 and 1440 px.
- A friend whose host stopped sharing or rejects the link sees a card instead of a stale page.
- Share port rate limit fixed: the app's own files no longer count against the call limit. Reviewed by a second model, and world map images got their own lower limit.
- Drones and trucks on Transport (`src/vehicles.js`), checked in the game on 2026-12-24.
- Session recap: window on Overview ported.
- Item history on Resources, and While away and Week in the recap.
- `docs/client-api.md` corrected against the routes.
- Share port: friends send no icon requests and fewer world map requests; history 500 on an unknown metric fixed.
- Plugin system (`docs/plugins.md`), with the plugin process locked down to its own folder and no network of its own.
- Agent docs: `docs/agent-context.md` (who does what for Antigravity and Claude), `docs/decisions.md`.
- v3 UI clean-up on Dashboard, Power, Transport, Resources and Settings.
- Satisfactory Tools link and `.sft` plan import with plan versus reality (Resources > Plans).
- Doctor > Improvements, Overview > Timeline and Flow, Transport > Analytics (vehicle and drone figures: demo data only, not tried in the game).
- Work task assignment, per-player stats and join/leave alerts.
- Server screens for mods, uptime, players and admin, the live factory from the server, and starting it over SSH.
- Save repair: move a stuck player to the HUB, in a copy of the save.
- Machine models on the 3D map, extracted from your own game in the background.
- Windows installer with its own screens, built on GitHub Actions.
- Licence and game art check, third-party notices, user guide and README screenshots.
- Review of everything new with 18 fixes, faster large factories, keyboard, contrast and narrow window fixes.
- Sunrise logo.
- Testing on 2026-12-24: 10 of 14 main tests and the dedicated server passed. The failures are fixed.
- Released: 0.1-a2.
- Map grid labels kept apart, ghost player removal (experimental), and OodleSharp removed from the model extractor.
- Whole-app audit on 2026-12-25 with its fixes.
- Testing on 2026-12-25: everything passed except save repair, whose write bug is now fixed.
- Repository public, ProvenMap key revoked, personal email addresses out of branch and tag history.
- Released: 1.0.0 on 2026-12-25, not code-signed.
- Online: satiscope.app with the demo, docs.satiscope.app and the launch video.
- Code signing policy page, and the SignPath application sent.
- Reason shown when a machine has no power or is backed up.
- Release chain hardened: build attestation, pinned actions, updater signer check, `SECURITY.md`.
- Online since 2026-12-27: the website redesign, the Releases page (satiscope.app/releases) and the join page for friend links.
- Testing on 2026-12-27: all four tests passed (repaired save loads in the game, power from a save, machine without power, full line).

## Open

Waiting on others:

- SignPath's answer on code signing. If refused: a Certum open source certificate.
- The ficsit.app Tools page listing ([smr-frontend pull request 262](https://github.com/satisfactorymodding/smr-frontend/pull/262)).
- An FRM release with the crash fix. It is merged upstream but not released.

On dev, not released:

- Everything after 1.0.0, including the release chain hardening. On main since 2026-12-27.
- Early versions (betas, or betas and alphas) as an opt-in in Settings > Updates.
- Lasting friend links through satiscope.app (`docs/sharing.md`), also without an end date, and one link for everyone. In the app a friend's factory opens as a normal world. Built and tested with the live link service and join page. Switched on for 1.1.
- Docs redesign with search, a Troubleshooting page and grouped pages. Goes live after the 1.1 release.

Unproven:

- Friend links in the app on a real Windows install and through a real tunnel.
- Moving a stuck player to the HUB. The repaired save tested on 2026-12-27 had a ghost player removed.
- Co-op features are left to users.

Other:

- Factory simulator: 9.0 points off on the first real save, against 36.3 for the best simple guess.
- Plugin follow-ups: decide on WebRTC in plugin pages, reload the plugin folder without a restart.
- Post the FRM power switch priority report (`docs/frm-issue-power-switch-priority.md`).

## Next

1. Announce the release (Douwe).
2. Fix what players report.
3. Release 1.1, with friend links switched on.
4. Publish the new docs, after the release.
5. Linux and Steam Deck.
6. Prometheus endpoint.

## Roadmap rows

Same statuses as the roadmap page. "Untried" means never tried in the game or on real data.

| Feature | Status |
|---|---|
| Clean up branches | Done |
| Remove the Claude tip pass | Done |
| CI on pull requests to dev | Done |
| Demo mode | Done |
| Browser tests on demo data | Done |
| Windows notifications | Done |
| Persistent history | Done |
| Charts over time | Done |
| Battery and power forecast | Done, untried |
| WebSocket push | Partly: built, off after FRM crash |
| FRM adapter | Done |
| Map zoom declutter | Done |
| Overview overhaul | Done |
| Item search | Done |
| Drones, trucks, tractors | Done |
| Exploration layer | Done |
| Icons | Done for items |
| AWESOME Sink | Done |
| Train analytics | Done |
| Local save backups | Done |
| Map pins, notes and object search | Done |
| Player marker with follow mode | Done |
| Factory doctor | Done |
| Live planner | Done as link and plan import |
| Rebuild architect | Done: Rebuild page and Doctor suggestions, untried |
| Recaps | Done |
| Switch reset from the map | Scrapped (2026-12-23) |
| Small save repairs | Done, experimental: ghost removal tested in the game, moving a player untried |
| Measured-flow Sankey | Done as Overview > Flow |
| Phone view | Not started, parked |
| Linux and Steam Deck | After launch |
| Shared live map | Done, co-op untried. Lasting links switched on for 1.1 |
| Shared task board | Done, co-op untried |
| Per-player stats | Done, co-op untried |
| Discord alerts | Done, webhook untried |
| Server monitoring | Done, live remote map untried |
| Server admin | Done |
| Server backups | Done, restore untried |
| Server players | Done: counts, figures and join alerts |
| Server mods | Done |
| Server settings | Done |
| Uptime alerts | Done |
| Release pipeline and auto-update | Done, signing waits on SignPath |
| Project website | Done, live. Redesign on dev |
| Public demo site | Done, live |
| Launch README and screenshots | Done, with video |
| Languages | Parked: English only |
| Prometheus endpoint | After launch |

## Parked

- Phone view and in-game pins.
- Our own mod to replace FRM, until much later (`docs/satiscope-mod.md`).
- Languages other than English.
- Accounts and cloud sync between devices.
- Live push, faster polling and a live minimap: blocked until FRM releases its fix for issue 337.
- Scrapped: trend tips and switch reset from the map.

More in `docs/agent-context.md`.
