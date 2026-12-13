# Roadmap

Source of truth for what is done, open and next. The Claude roadmap artifact is a rendered copy; update this file first. Last checked 2026-12-13 against a1-test.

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
- Plugin system (`docs/plugins.md`).
- Agent docs: `docs/agent-context.md` (who does what for Antigravity and Claude), `docs/decisions.md`.
- Released: 0.1-a2.

## Open

- Multiplayer gaps: real cloudflared tunnel test.
- Live planner: build one or link to Satisfactory Tools. Needs Douwe's decision.
- Drones and trucks: check the fields against real game data.
- Session recap (Antigravity is building the page): mock-up approved, data side done (`GET /api/history/sessions`); next the page.
- Factory timeline, plan versus reality.
- Fix `docs/client-api.md`: Antigravity's audit found about 25 differences from the code (for example `POST /api/share/discord` is missing). Claude checks the list, then fixes the doc.
- Second-model review of the share port rate limit fix (15b42d2) is still pending.
- Plugin follow-ups.
- Post the FRM power switch priority report (`docs/frm-issue-power-switch-priority.md`).
- Revoke the old API key still in git history (waits for public release).

## Next

1. Close the Multiplayer gaps.
2. Decide the live planner.
3. Session recap page, then check drones and trucks against real data.
4. Server division: remote admin, players, mods, uptime alerts.
5. Public launch: make the repo public, signing, release pipeline, README screenshot, website.

## Parked

- Alpha 3: released only once Multiplayer is done.
- In-game pins.
- Faster polling, push and a live minimap: blocked on FRM issue 337.
- Website: until public launch.

More in `docs/agent-context.md`.
