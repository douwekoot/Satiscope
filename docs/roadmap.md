# Roadmap

Source of truth for what is done, open and next. The Claude roadmap artifact is a rendered copy; update this file first. Last checked 2026-12-23 against a1-test.

Order: Step 0, Solo, Multiplayer, Server, public launch.

## Done

- Step 0: branch cleanup, CI on pull requests, no AI tip pass, demo mode, browser tests.
- New app (React, Ant Design): Dashboard, Overview, Doctor, Map, Work, Power, Transport, Storage, Settings, Multiplayer, Server, Resources.
- Headless core, saved history and charts, power forecast, Windows alerts, save backups and in-app restore.
- Save fallback (map without the game), world switching, minimap overlay, Server tab (tried on a real server).
- Map pins, drawings, area categories, network colours and editing, power network filter, area preview box.
- Resources page, item search, Work needs list, follow player, chart gaps, update restart countdown.
- Vehicles and sink code (`src/vehicles.js`, `src/sink.js`); field names not yet checked against real FRM data.
- Multiplayer wave A (`docs/sharing.md`): share port, invite links, Work board on the host, friend view, Discord webhook, Sharing card.
- Multiplayer tab with one-click Cloudflare Tunnel plugin install and remove (also in Settings > Sharing).
- View-only friends see no Work edit controls.
- Sharing card layout fixed at 960 and 1440 px.
- A friend whose host stopped sharing or rejects the link sees a card instead of a stale page.
- Share port rate limit fixed: the app's own files no longer count against the call limit.
- Drones and trucks on Transport: page ported (340dbdd, by Antigravity).
- Session recap: window on Overview ported (ce4b355, by Antigravity).
- Item history on Resources, and While away and Week in the recap.
- `docs/client-api.md` corrected against the routes (b0900d8).
- Share port: friends send no icon requests and fewer world map requests; history 500 on an unknown metric fixed (24712ac, a917b1c).
- Plugin system (`docs/plugins.md`), with the plugin process locked down to its own folder and no network of its own.
- Agent docs: `docs/agent-context.md` (who does what for Antigravity and Claude), `docs/decisions.md`.
- v3 UI clean-up on Dashboard, Power, Transport, Resources and Settings (69a89cd, by Antigravity).
- Released: 0.1-a2.

## Open

- Multiplayer gaps: real cloudflared tunnel test.
- Live planner: link to Satisfactory Tools (decided 2026-12-14). Link and `.sft` plan import with plan versus reality built on Resources > Plans (2026-12-23, not yet tried on Windows).
- Drones and trucks: check the fields against real game data.
- Factory simulator: the core is built (`src/flow*.js`) and shown as the Map's Predicted speed layer (not yet tried in the real app). On the first real save its machine speeds were 9.0 points off on average, against 36.3 for the best simple guess (4.5 after fixes made on that same save). On four older saves of the same world it was 2.7 to 9.3 points off on the first run.
- Rebuild suggestions: Doctor > Improvements (`src/flowsuggest.js`, 2026-12-23). Not tried on Windows or compared with a real rebuild.
- Factory timeline (Overview > Timeline) and train analytics (Transport > Analytics), built 2026-12-23: not yet tried with the game running.
- Flow page (Overview > Flow, 2026-12-23): what the factory moves per minute, measured. Not yet tried with the game running.
- Task assignment on the Work board, per-player stats and join/leave alerts (2026-12-23): not yet tried in a co-op session.
- Not built: small save repairs.
- After launch: Linux, Steam Deck and the Prometheus endpoint. Power switch reset is scrapped (2026-12-23).
- Second-model review of the share port rate limit fix (15b42d2) is still pending.
- Plugin follow-ups: try one in the real app, decide on WebRTC in plugin pages, reload the plugin folder without a restart.
- Post the FRM power switch priority report (`docs/frm-issue-power-switch-priority.md`).
- Revoke the old API key still in git history (waits for public release).

## Next

1. Close the Multiplayer gaps.
2. Try Doctor > Improvements, the factory timeline, the Flow page and train analytics on Windows.
3. Check drones and trucks against real game data.
4. Server division: add screens for mods, player figures, uptime and advanced settings, then try on a real server.
5. Public launch: make the repo public, signing, release pipeline, README screenshot, website.
6. Custom installer after public launch: setup-card design from Manual (step cards, not started). Today's installer stays Inno Setup.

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
| Charts over time | Partly: per-item charts missing |
| Battery and power forecast | Done, untried |
| WebSocket push | Partly: built, off after FRM crash |
| FRM adapter | Done, save fallback untried |
| Map zoom declutter | Done |
| Overview overhaul | Done, new look untried on Windows |
| Item search | Done |
| Drones, trucks, tractors | Partly: built, data fields untried |
| Exploration layer | Done |
| Icons | Done for items |
| AWESOME Sink | Done |
| Train analytics | Done, untried |
| Local save backups | Done, restore untried |
| Map pins, notes and object search | Done |
| Player marker with follow mode | Done |
| Factory doctor | Done |
| Live planner | Done as link and plan import, untried |
| Rebuild architect | Partly: suggestions in Doctor > Improvements, untried |
| Recaps | Partly: session recap only, untried |
| Switch reset from the map | Scrapped (2026-12-23) |
| Small save repairs | Not started |
| Measured-flow Sankey | Done as Overview > Flow, untried |
| Phone view | Not started, parked |
| Linux and Steam Deck | After launch |
| Shared live map | Partly: real tunnel untried |
| Shared task board | Done, untried in co-op |
| Per-player stats | Done, untried in co-op |
| Discord alerts | Done, webhook untried |
| Server monitoring | Partly: no map or tips over FRM |
| Server admin | Partly: no start when stopped |
| Server backups | Done, restore untried |
| Server players | Partly: counts and join alerts only |
| Server mods | Partly: list read, no screen |
| Server settings | Partly: name and advanced settings have no screen |
| Uptime alerts | Done |
| Release pipeline and auto-update | Partly: installer and updater only |
| Project website | Ready in `site/`, domain registered; goes live at launch (`docs/website.md`) |
| Public demo site | Not started |
| Launch README and screenshots | Partly: screenshots in the README |
| Languages | Not started |
| Prometheus endpoint | After launch |

## Parked

- Alpha 3: released only once Multiplayer is done.
- In-game pins.
- Faster polling, push and a live minimap: blocked on FRM issue 337.
- Website: until public launch.
- Trend tips: scrapped (2026-12-23).

More in `docs/agent-context.md`.
