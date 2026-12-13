# Roadmap

Source of truth for what is done, open and next. The Claude roadmap artifact is a rendered copy; update this file first. Last checked 2026-12-13 against a1-test.

Order: Step 0, Solo, Multiplayer, Server, public launch.

## Done

- Step 0: branch cleanup, CI on pull requests, no AI tip pass, demo mode, browser tests.
- New app (React, Ant Design): Dashboard, Overview, Doctor, Map, Work, Power, Transport, Storage, Settings, Server, Resources.
- Headless core, saved history and charts, power forecast, Windows alerts, save backups and in-app restore.
- Save fallback (map without the game), world switching, minimap overlay, Server tab (tried on a real server).
- Map pins, drawings, area categories, network colours and editing, power network filter, area preview box.
- Resources page, item search, Work needs list, follow player, chart gaps, update restart countdown.
- Vehicles and sink code (`src/vehicles.js`, `src/sink.js`); field names not yet checked against real FRM data.
- Multiplayer wave A (`docs/sharing.md`): share port, invite links, Work board on the host, friend view, Discord webhook, Sharing card.
- View-only friends see no Work edit controls.
- A friend whose host stopped sharing or rejects the link sees a card instead of a stale page.
- Plugin system (`docs/plugins.md`).
- Released: 0.1-a2.

## Open

- Multiplayer gaps: Sharing card layout bugs (listed on the workboard), real cloudflared tunnel test.
- Live planner: build one or link to Satisfactory Tools. Needs Douwe's decision.
- Drones and trucks on Transport: mock-up approved, data side done (`live.dronePorts`, `live.truckStations`); next the page, and check the fields against real game data.
- Session recap: mock-up approved, data side done (`GET /api/history/sessions`); next the page.
- Factory timeline, plan versus reality.
- Plugin follow-ups.
- Post the FRM power switch priority report (`docs/frm-issue-power-switch-priority.md`).
- Revoke the old API key still in git history (waits for public release).

## Next

1. Close the Multiplayer gaps.
2. Decide the live planner.
3. Drones, trucks, recap.
4. Server division: remote admin, players, mods, uptime alerts.
5. Public launch: make the repo public, signing, release pipeline, README screenshot, website.

## Parked

See `docs/agent-context.md`.
