# Roadmap

Source of truth for what is done, open and next. The Claude roadmap artifact is a rendered copy; update this file first. Last checked 2026-12-24 against a1-test.

Order: Step 0, Solo, Multiplayer, Server, public launch.

## Done

- Step 0: branch cleanup, CI on pull requests, no AI tip pass, demo mode, browser tests.
- New app (React, Ant Design): Dashboard, Overview, Doctor, Map, Work, Power, Transport, Storage, Settings, Multiplayer, Server, Resources.
- Headless core, saved history and charts, power forecast, Windows alerts, save backups and in-app restore.
- Save fallback (map without the game), world switching, minimap overlay, Server tab (tried on a real server).
- Map pins, drawings, area categories, network colours and editing, power network filter, area preview box.
- Resources page, item search, Work needs list, follow player, chart gaps, update restart countdown.
- AWESOME Sink page (`src/sink.js`) and exploration map layer.
- Multiplayer wave A (`docs/sharing.md`): share port, invite links, Work board on the host, friend view, Discord webhook, Sharing card.
- Multiplayer tab with one-click Cloudflare Tunnel plugin install and remove (also in Settings > Sharing).
- View-only friends see no Work edit controls.
- Sharing card layout fixed at 960 and 1440 px.
- A friend whose host stopped sharing or rejects the link sees a card instead of a stale page.
- Share port rate limit fixed: the app's own files no longer count against the call limit.
- Drones and trucks on Transport (`src/vehicles.js`), checked in the game on 2026-12-24.
- Session recap: window on Overview ported (ce4b355, by Antigravity).
- Item history on Resources, and While away and Week in the recap.
- `docs/client-api.md` corrected against the routes (b0900d8).
- Share port: friends send no icon requests and fewer world map requests; history 500 on an unknown metric fixed (24712ac, a917b1c).
- Plugin system (`docs/plugins.md`), with the plugin process locked down to its own folder and no network of its own.
- Agent docs: `docs/agent-context.md` (who does what for Antigravity and Claude), `docs/decisions.md`.
- v3 UI clean-up on Dashboard, Power, Transport, Resources and Settings (69a89cd, by Antigravity).
- Satisfactory Tools link and `.sft` plan import with plan versus reality (Resources > Plans).
- Doctor > Improvements, Overview > Timeline and Flow, Transport > Analytics (vehicle and drone figures: demo data only, not tried in the game).
- Work task assignment, per-player stats and join/leave alerts.
- Server screens for mods, uptime, players and admin, the live factory from the server, and starting it over SSH.
- Save repair: move a stuck player to the HUB, in a copy of the save.
- Machine models on the 3D map, extracted from your own game in the background.
- Public demo site build and website (`site/`), both waiting for launch.
- Windows installer built on GitHub Actions (nothing published).
- Licence and game art check, third-party notices, user guide and README screenshots.
- Review of everything new with 18 fixes, faster large factories, keyboard, contrast and narrow window fixes.
- Sunrise logo.
- Testing on 2026-12-24: 10 of 14 main tests and the dedicated server passed. The failures are fixed.
- Released: 0.1-a2.

## Open

In progress:

- Overlapping A and 1 labels on the map grid.
- Licence check of the OodleSharp library in the model extractor.
- Removing ghost players from a save. It needs a real co-op save to test.
- Launch preparation.

To test (27/28 December):

- Save repair on a real save, `.sft` plan import, sharing links, Flow's Now / Full speed switch, map margins.
- Automatic machine models with the game closed, a big save, Timeline's new parts, the taskbar icon.
- Co-op features are left to users at launch.

Other:

- Factory simulator: 9.0 points off on the first real save, against 36.3 for the best simple guess.
- Second-model review of the share port rate limit fix (15b42d2).
- Plugin follow-ups: decide on WebRTC in plugin pages, reload the plugin folder without a restart.
- Post the FRM power switch priority report (`docs/frm-issue-power-switch-priority.md`).

## Next

1. Finish the work in progress.
2. Test on 27/28 December and fix what fails.
3. Revoke the old API key in git history, then make the repo public.
4. Arrange free code signing and publish the first stable release.
5. Put the website and demo site online (`docs/website.md`).
6. After launch: Linux, Steam Deck, and the Prometheus endpoint.

## Roadmap rows

Same statuses as the roadmap page. "Untried" means never tried in the game or on real data.

| Feature | Status |
|---|---|
| Clean up branches | Done |
| Remove the Claude tip pass | Done |
| CI on pull requests to dev | Done |
| Demo mode | Done |
| Browser tests on demo data | Done |
| Windows notifications | Done, real alerts untried |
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
| Live planner | Done as link and plan import, import fix untested |
| Rebuild architect | Done: Rebuild page and Doctor suggestions, untried |
| Recaps | Done |
| Switch reset from the map | Scrapped (2026-12-23) |
| Small save repairs | Partly: move to HUB built, ghost player removal in progress |
| Measured-flow Sankey | Done as Overview > Flow, new switch untested |
| Phone view | Not started, parked |
| Linux and Steam Deck | After launch |
| Shared live map | Done, new sharing links untested |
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
| Release pipeline and auto-update | Partly: build on GitHub; signing and publishing left |
| Project website | Ready, goes live at launch |
| Public demo site | Ready, goes live at launch |
| Launch README and screenshots | Partly: screenshots done |
| Languages | Parked: English only |
| Prometheus endpoint | After launch |

## Parked

- Alpha 3: released only once Multiplayer is done.
- Phone view and in-game pins.
- Languages other than English.
- Live push, faster polling and a live minimap: blocked on FRM issue 337.
- Scrapped: trend tips and switch reset from the map.

More in `docs/agent-context.md`.
