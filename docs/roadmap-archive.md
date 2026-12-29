# Roadmap up to 1.1 (archived)

Archived on 2026-12-29 and no longer updated. The current plan is in [`roadmap.md`](roadmap.md). This file keeps what was built up to 1.1.0 and the first version of the 2.0 plan.

Order: Step 0, Solo, Multiplayer, Server, public launch. All five are done. 2.0 is next.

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
- Testing on 2026-12-28, on Windows and through a real tunnel: friend links, a friend's factory as a world in the app, and the update from inside the app.
- Released: 1.1.0 on 2026-12-28, not code-signed. Lasting friend links, one link for everyone, a friend's factory in the app, early versions as an opt-in, the reason a machine has no power, Power from a save.
- Docs redesign with search, a Troubleshooting page and grouped pages, online since 2026-12-28.

## Open

Waiting on others:

- SignPath's answer on code signing. If refused: a Certum open source certificate.
- The ficsit.app Tools page listing ([smr-frontend pull request 262](https://github.com/satisfactorymodding/smr-frontend/pull/262)).
- An FRM release with the crash fix. It is merged upstream but not released.

Unproven:

- Live figures from a friend's factory in the app: tested with the game closed only.
- Moving a stuck player to the HUB. The repaired save tested on 2026-12-27 had a ghost player removed.
- Co-op features are left to users.

Other:

- Factory simulator: 9.0 points off on the first real save, against 36.3 for the best simple guess.
- Plugin follow-ups: decide on WebRTC in plugin pages, reload the plugin folder without a restart.
- Post the FRM power switch priority report (`docs/frm-issue-power-switch-priority.md`).

## Next

1. Announce the release (Douwe).
2. Fix what players report. Until 2.0 only fixes ship, as 1.1.x. There is no 1.2 or 1.3.
3. Build 2.0.

## 2.0

Live data for everything, with nothing for players to set up. It comes from our own mod without the mod loader, planned in `docs/satiscope-mod.md`. In build order:

1. Prove the mod. It must not mark saves as modded, and a save must open normally on a PC without it. It must start without the loader and work next to other mods. If it fails, reading the game's memory is the fallback. A test without code passed the save and loader checks on 2026-12-28; the compiled mod has to confirm them.
2. Build it next to FRM and compare both, value by value.
3. Cover everything FRM gives, then add more.
4. Push everything in real time. Trains, vehicles, players and machines move live on the map, and every page follows.
5. Install and update the mod automatically. After a game update Satiscope uses saves until a new build is ready.
6. Three new pages, each with a mock-up first, in this order:
   - Progression: Space Elevator parts and time to finish, milestones, MAM research, alternate recipes, collectibles found.
   - Fluids: fluid buffers, pumps and head lift problems.
   - Inventory: what players carry and what the Dimensional Depot holds.
7. Drop FRM from the installer, website and docs.
8. Dedicated servers, Linux and Steam Deck. On a rented server the owner uploads the mod by hand. Linux and Steam Deck are untried.
9. Alphas and betas from step 4 through the opt-in switch, then 2.0.

Only if there is room: the Prometheus endpoint, better predictions, and trying a change before you build it.

After 2.0: online API endpoints, and changing things in the game from Satiscope.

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
| WebSocket push | Partly: built for FRM, off after its crash. 2.0 replaces it |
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
| Linux and Steam Deck | Planned for 2.0 |
| Progression page | Planned for 2.0 |
| Fluids page | Planned for 2.0 |
| Inventory page | Planned for 2.0 |
| Shared live map | Done, co-op untried. Lasting links since 1.1 |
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
| Project website | Done, live |
| Public demo site | Done, live |
| Launch README and screenshots | Done, with video |
| Languages | Parked: English only |
| Prometheus endpoint | 2.0, if there is room |
| Own mod without the mod loader | Planned for 2.0: first test not run |
| Live data for everything | Planned for 2.0 |
| Automatic mod install and update | Planned for 2.0 |
| Drop FRM | Planned for 2.0 |

## Parked

- Phone view and in-game pins.
- Languages other than English.
- Accounts and cloud sync between devices.
- Live push and faster polling through FRM: off until FRM releases its fix for issue 337. 2.0 no longer waits for it.
- Scrapped: trend tips and switch reset from the map.

More in `docs/agent-context.md`.
