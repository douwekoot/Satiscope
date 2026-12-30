# Roadmap to 2.0

Live data for everything, with nothing for players to set up. It comes from our own mod without the mod loader.

The mod itself is planned in [`satiscope-mod.md`](satiscope-mod.md).

Target: 2027-01-31

This file holds the plan: stages, tasks, and when a task counts as done. It holds no statuses. Those live on the roadmap page, a private Claude artifact that agents update while they work. The rules for that are in the `satiscope-roadmap` skill. After a change to a table here, run the sync step in that skill.

What was built up to 1.1.0 is in [`roadmap-archive.md`](roadmap-archive.md).

## Stages

A task can start when everything under Needs is done. Tasks without needs can start at any time, also when an earlier stage is still open.

### 1. Foundations

Prove the mod, and agree on the data before anything is built on it. If the compiled mod marks saves, stop and ask Douwe. Reading the game's memory is the fallback.

Target: 2027-01-05

| Id | Task | Done when | Needs |
|---|---|---|---|
| mod-probe | Test a plugin without code | The game loads it without the mod loader, the save is not marked as modded, and the save opens without a warning when the plugin is gone. | |
| build-tools | Install the build tools on Douwe's PC | The compiler, the engine, Wwise and the starter project are installed. | |
| mod-compile | Compile the mod | The mod builds and is packaged without errors. | build-tools |
| mod-gate | Prove the compiled mod | It runs without the mod loader and next to other mods. Saves stay unmarked and open on a PC without it. It answers on 127.0.0.1 only. Pausing and reloading a world are safe. | mod-probe, mod-compile |
| data-contract | List every field Satiscope reads | Each FRM endpoint Satiscope reads has its fields and units written down, and a test checks an answer against that list. | |
| one-source | Use one live source at a time | The companion picks the mod, then FRM, then the save, and never mixes them. Tests cover each case. | data-contract |
| design-rules | One design language for all pages | Douwe approved one set of rules, with the new Fluids design as the starting point. The design docs hold those rules, and new pages follow them too. | |

### 2. Same data as FRM

The mod runs next to FRM until both give the same values.

Target: 2027-01-12

| Id | Task | Done when | Needs |
|---|---|---|---|
| mod-power | Session and power from the mod | Both answers pass the field test in a running game. | mod-gate, data-contract |
| mod-machines | Machines from the mod | The answer passes the field test, and a large factory runs as smoothly with the mod as without it. | mod-power |
| mod-rest | Everything else Satiscope reads | Trains, vehicles, drones, players, storage and the other endpoints pass the field test. | mod-machines |
| compare | Compare the mod with FRM | The companion reads both and lists every value that differs. Each difference is fixed or explained. | mod-rest, one-source |
| mod-more | The rest of what FRM gives | Each remaining FRM endpoint is covered, or listed as not needed with the reason. | mod-rest |
| item-icons | Item icons without FRM | Icons show on a PC that never had FRM. | |

### 3. Live everywhere

Changes reach the screen when they happen, not at the next poll.

Target: 2027-01-18

| Id | Task | Done when | Needs |
|---|---|---|---|
| mod-push | Send changes from the mod | The mod answers a waiting request as soon as a value changes. | mod-rest |
| live-companion | Pass changes on to the app | A change from the mod reaches an open page without waiting for the next poll. | one-source, mod-push |
| live-map | Live map | Trains, vehicles, players and machine states move on the map, and the map benchmark is not slower than in 1.1. | live-companion |
| live-pages | Live pages | Every page with live figures follows without a refresh. | live-companion |

### 4. Installs itself

Players do nothing. The first early version waits for this stage, because an old mod can stop the game from starting after a game update.

Target: 2027-01-22

| Id | Task | Done when | Needs |
|---|---|---|---|
| mod-install | Install the mod automatically | Satiscope puts the mod in place for Steam and Epic, with no step for the player. | mod-gate |
| mod-guard | Take the mod out when the game updates | The game starts after an update, also with an old mod installed. | mod-install |
| mod-update | Update the mod automatically | After a game update Satiscope uses saves, and puts the new mod in place when it is ready. | mod-guard |
| first-alpha | First early version of 2.0 | It is published for players who opted in, after Douwe's OK. | live-map, live-pages, mod-update |

### 5. New pages and page design

The new pages come in this order, each with a mock-up first. The design review can run next to all other work once the design rules are agreed.

Target: 2027-01-26

| Id | Task | Done when | Needs |
|---|---|---|---|
| progression-mockup | Progression mock-up | Douwe approved it. It shows Space Elevator parts and time to finish, milestones, MAM research, alternate recipes and collectibles found. | |
| progression-page | Progression page | The page is in the app and works live and from a save. | progression-mockup, mod-rest |
| fluids-mockup | Fluids mock-up | Douwe approved it. It shows fluid buffers, pumps and head lift problems. | |
| fluids-page | Fluids page | The page is in the app and works live and from a save. | fluids-mockup, mod-rest |
| inventory-mockup | Inventory mock-up | Douwe approved it. It shows what players carry and what the Dimensional Depot holds. | |
| inventory-page | Inventory page | The page is in the app and works live and from a save. | inventory-mockup, mod-rest |
| page-review | Review the design of every existing page | Each page was looked at with Douwe, and is kept or redesigned from an approved mock-up. All follow the design rules: Dashboard, Overview, Doctor, Map, Work, Power, Transport, Resources, AWESOME Sink, Multiplayer, Server, Settings, Flow, Rebuild, Timeline and the simple view. | design-rules |

### 6. Without FRM, on every platform

Target: 2027-01-29

| Id | Task | Done when | Needs |
|---|---|---|---|
| drop-frm | Drop FRM | The installer, website and docs no longer mention it as a requirement, and a new install works without it. | compare, first-alpha |
| server-mod | Dedicated servers | The Server page shows live data from a server with our mod. On a rented server the owner uploads the mod by hand. | mod-rest |
| linux | Linux and Steam Deck | Satiscope starts, finds the saves and shows live data on both. | mod-install |

### 7. Sharing through satiscope.app

A share can go through satiscope.app's own server and stay at its satiscope.app address. A friend can still view it while the host's PC is off, from the last data stored on the server. That becomes the default. The Cloudflare tunnel and your own tunnel stay as options. Nothing is built before Douwe has seen what the hosting costs.

Target: 2027-01-29

| Id | Task | Done when | Needs |
|---|---|---|---|
| relay-plan | Plan sharing through satiscope.app and estimate the hosting cost | A written plan says what passes through the server and what it stores, how it is secured, and how the last data is stored so a share stays viewable while the host's PC is off, including privacy. It estimates the monthly cost for a few expected amounts of use, against today's 1 euro cap. Douwe approved the plan and the cost. | |
| relay-build | Make satiscope.app the default way to share | A friend opens a share through satiscope.app with no tunnel on the host's PC, and its address stays the same. With the host's PC off, the friend sees the last data. New shares use this by default. Cloudflare and your own tunnel can be picked instead. | relay-plan |

### 8. Release

Target: 2027-01-31

| Id | Task | Done when | Needs |
|---|---|---|---|
| beta | Beta | It is published for players who opted in, after Douwe's OK. No new features after this. | drop-frm, progression-page, fluids-page, inventory-page, page-review, relay-build |
| test-day | Test day | Douwe ticked every item on the test list. | beta |
| changelog | Changelog for 2.0 | It follows the changelog template and Douwe approved it. | beta |
| release | Release 2.0 | Douwe published it, and the update from 1.1 works inside the app. | test-day, changelog, server-mod, linux |

## If there is room

- Prometheus endpoint.
- Better predictions.
- Trying a change before you build it.

## After 2.0

- Online API endpoints.
- Changing things in the game from Satiscope.

## Beside 2.0

- Only fixes ship before 2.0, as 1.1.x. There is no 1.2 or 1.3.
- Announce 1.1 (Douwe).

Waiting on others:

- SignPath's answer on code signing. If refused: a Certum open source certificate.
- The ficsit.app Tools page listing ([smr-frontend pull request 262](https://github.com/satisfactorymodding/smr-frontend/pull/262)).
- An FRM release with the crash fix. 2.0 does not wait for it.

Unproven:

- Live figures from a friend's factory in the app: tested with the game closed only.
- Moving a stuck player to the HUB.
- Co-op features are left to users.

Other:

- Factory simulator: 9.0 points off on the first real save, against 36.3 for the best simple guess.
- Student and free hosting offers for sharing through satiscope.app: [`relay-hosting.md`](relay-hosting.md).
- Plugin follow-ups: decide on WebRTC in plugin pages, reload the plugin folder without a restart.
- Post the FRM power switch priority report (`docs/frm-issue-power-switch-priority.md`).

## Parked

- Phone view and in-game pins.
- Languages other than English.
- Accounts and cloud sync between devices.
- Faster polling and WebSocket push through FRM.
- Scrapped: trend tips and switch reset from the map.

More in `docs/agent-context.md`.
