# Decisions

One line each, newest last within a topic. Douwe decided unless noted. Memory and the roadmap link here instead of repeating them.

## Product

- No AI in the product. Tips and advice are rule-based. (2026-11-28)
- Satiscope is a free, open-source hobby project. Never sell it. (2026-11-30)
- Licence is MIT. GPL-3.0 tools are reference only. (2026-11-28)
- No bloat. Approved additions: save backups, map pins and notes, player marker with follow mode. Dropped: logistics ledger, co-op save handover, second-monitor layout and pop-out windows.
- Plugins put what they find in the Dashboard's Problems list. There is no separate tips list. (2026-12-22)
- Plugins come before public launch. v1 is core-side only, in a separate process, with a curated list and a warning badge for the rest. (2026-12-04)
- Phone view may accept LAN connections. It is parked, so until it is built every server binds to `127.0.0.1` only. (2026-11-28)
- Control actions may store and use FRM's token. (2026-11-28)
- It is a hobby project for sharing and iterating, not for winning users. Don't frame it as competing with other tools. (2026-12-04)
- Audience: Douwe first, public later. Divisions: Solo, Multiplayer, Server, built in that order. (2026-11-28)
- Stack: Electron and Node. Don't propose Tauri or a Rust rewrite unless installer size becomes a launch problem. (2026-11-28)
- One headless Node core with an HTTP API. Electron, browser and phone are thin clients. (2026-11-28)
- FRM resilience: one FRM adapter, the save as fallback, bugs reported upstream. (2026-12-01)
- Satiscope gets its own SML mod, which replaces FRM once proven: `docs/satiscope-mod.md`. Replaces "no own companion mod". (2026-12-27)
- The mod is named Foreman and has its own public repo, douwekoot/Foreman, with its releases, so other developers can use it. Satiscope downloads it from there. (2027-01-01)
- 2.0 is live data for everything with nothing to set up, through our own mod without SML. It must not mark saves or need manual setup. Replaces the parking of 2026-12-27. (2026-12-28)
- Everything planned for 1.2 and 1.3 goes into 2.0. Until then only fixes ship, as 1.1.x. (2026-12-28)
- 2.0 gets three new pages: Progression, Fluids and Inventory. (2026-12-29)
- 2.0 should take about a month. It has its own roadmap with stages and foundations, and agents update their own tasks on it. The old roadmap is archived. (2026-12-29)
- No accounts and no cloud sync between devices for now, including Steam sign-in and sync through a player's Google Drive. (2026-12-27)
- Save writing: small repairs are allowed, dangerous operations need Douwe's explicit OK, and the save is always backed up first.
- New user-facing options get the recommended value as default and a control in the app, not only in the config file. (2026-11-28)
- The README stays short and user-facing and keeps its template headings. Developer detail goes to a wiki later. (2026-11-30)
- Alerts: each problem fires once and reminds every 30 min. Batteries low fires under 10 min to empty. Storage full is off by default. (2026-11-28)
- Factory Doctor: its own page, plus a part in each Overview factory window and the Dashboard list. Fixes give exact numbers. Belt and pipe limits are tagged Likely. Root causes are traced across factories. (2026-11-30)
- Factory simulator: shown as a layer on the existing Map, not as a page of its own. (2026-12-22)
- No telemetry in the desktop app and no visit counter on the website. Downloads come from GitHub's own counts, in the weekly summary. (2026-12-28)
- The project's address is info@satiscope.app, on free plans: the domain's DNS and incoming mail at Cloudflare (Email Routing), sending through Brevo. The website stays on GitHub Pages. (2026-12-31)

## Design

- Dark only, Ant Design, Tabler icons for new icons. (2026-12-03)
- The app follows the website: square corners, wide Roboto Flex titles, teal for selection and running, an orange band on the Dashboard when something has stopped. Sidebars and nav bars keep their grey and orange selection. (2026-12-22)
- Storage is a view inside Resources, Transport is one list, Overview opens on six cards with the factory list behind All. (2026-12-22)
- The Dashboard band's pixel factory is animated and follows the state: it moves while machines produce, and stands still when paused or the game is off. (2026-12-25)
- The logo is Sunrise: a white sun behind a dark factory on flat orange, in 16 x 16 pixels. It replaces the roundel. Show it at 16, 32 or 48 px so its pixels stay sharp. (2026-12-24)
- New pages get a mock-up first. Changes to a ported mock-up are ported too unless Douwe says mock-up only. (2026-12-03)
- Copy: no taglines, no AI-sounding text, one sentence per string. (2026-12-02)
- Mock-ups approved for porting: host stopped sharing, drones and trucks on Transport, session recap. (2026-12-13)
- In-app feedback is an Ant Message (max 3, Undo as a link). Ant Notification only for alerts while the app is not focused. (2026-11-28)
- Exception to the orange rule: the rail Play button keeps its orange fill. (2026-12-01)
- The power chart uses game colours: orange Consumption, cyan Max consumption, light grey Capacity. (2026-12-02)
- Details open as centred windows, not drawers. Lists show one row per item, no group header rows. Long lists show about 6 with Show all. (2026-11-29)
- Right-click menus: element actions only on elements, app-wide items only on the background. (2026-11-29)
- Text in the app, buttons and components included, is not selectable. Fields, commands, paths and error messages stay selectable. (2026-12-30)

## Multiplayer

- Co-op is peer to peer, so no relay and no offline sync. (2026-12-12)
- Sharing is per world. Each world has its own link, friends and settings, and a link never follows the host to another world. Several can be shared at once. (2026-12-30)
- The host shares a read-only view on a separate share port, off by default, one revocable link per friend. (2026-12-12)
- Transport is a Cloudflare quick tunnel first (polling, no SSE), Tailscale as the stable option. (2026-12-12)
- The Work page is the shared board, stored on the host. A friend link edits only with the board scope. (2026-12-12)
- The bare share address is open to guests. They view, and edit the board only while the host has picked Editor, which is never saved. (2026-12-24)
- Discord webhook is in v1, host side only. (2026-12-12)
- Friend links may go through `satiscope.app/join/`, which passes them on to the tunnel. No relay and no tunnel replacement. (2026-12-27)
- Links follow the host to a new address through a small directory on Google Cloud Run, in its own project with a spend cap of 1 euro a month. It holds only encrypted addresses. (2026-12-27)
- A friend link can have no end date. 7 days stays the default. (2026-12-27)
- A link opens in the browser and offers the app. In the app a friend's factory opens like a normal world picked in the world switcher. No separate window or view: the companion reads its data and the app never loads the friend's page. (2026-12-27)
- One Sharing switch starts and stops the tunnel too. Start tunnel shows only when the tunnel stopped by itself. (2026-12-29)
- The Multiplayer page is three cards beside each other: Sharing (the switch, the way to friends as a small drawing, the options), Players and Friends as tables. No map, no shown link address, no tips. A Play time chart was turned down. (2026-12-29)
- 2.0 adds sharing through satiscope.app's own server, where the share stays. It becomes the default, with Cloudflare or your own tunnel as options. A share stays viewable while the host's PC is off, from data stored on the server. The hosting cost is estimated before any build. Replaces "no relay" of 2026-12-12 and 2026-12-27. (2026-12-30)
- That sharing runs on Cloudflare's free plan, encrypted on the host's PC, with the viewer at `view.satiscope.app`. The switch stays on across restarts with no auto-off, and switching it off removes the copy. Guest Edit still resets. Plan in [`relay-plan.md`](relay-plan.md). (2026-12-31)
- The relay may be deployed to `view.satiscope.app`, which moves the domain's name servers to Cloudflare. (2026-12-31)

## Process

- All work goes on `dev`. No feature branches or worktrees. (2026-12-12)
- Terminal sessions on Douwe's PC stay in step through the repository: a start hook pulls `dev`, an end hook asks for commit, push, decisions and roadmap status. (2026-12-30)
- `main` is the default branch and only gets releases. (2026-12-25)
- Merges, releases, deletes and new public artifacts need Douwe's OK, asked with a yes button, never a typed phrase.
- 1.0.0 was released on 2026-12-25, straight after 0.1-a2. There was no alpha 3. (2026-12-25)
- Pre-releases are opt-in in Settings > Updates, for betas or for betas and alphas. Turning it off never downgrades. (2026-12-27)
- cloudflared installs with one click from a built-in system plugin. Without it, the Multiplayer tab says the plugin is not installed and offers the button. (2026-12-13)
- Signing: use SignPath Foundation. Fallback is a Certum open source certificate, since Azure is not usable. (2026-12-12) The repo is public and the application is sent; 1.0.0 is not signed. (2026-12-25)
- The installer has its own screens on top of Inno Setup. The world map and icons are always downloaded, without an option. (2026-12-24)
- The live planner is a link to Satisfactory Tools, not built in Satiscope. (2026-12-14)
- Plans made in Satisfactory Tools can be imported from its `.sft` export and compared with what the factory makes (plan versus reality). Satiscope has no planner or solver of its own. (2026-12-23)
- In-game pins are parked. (2026-12-10) Their script was removed after 1.1; it is in the git history. (2026-12-28)
- The old tips and 3D model pages were removed after 1.1. (2026-12-28)
- Faster FRM polling and WebSocket push wait for the upstream crash fix (issue 337). (2026-12-12) Push is off by default in code, config and installer since the crash of 2026-12-22 (FRM 1.5.6, a client connecting at FRM start); the fix is merged upstream (PR 339) but not released. Turn it back on once a release has it.
- Antigravity (Neon, Hydrogen) does UI, design and mock-ups. Claude does core, API, security, Multiplayer, data side, tests and merges. See `docs/agent-context.md`. (2026-12-13)
- Sonnet reviews Antigravity's core changes. Douwe checks its UI diffs. Antigravity runs tests and build after its changes. (2026-12-13)
- These docs are the source of truth for both Claude and Antigravity. Decisions made in chat go here in the same session. (2026-12-13)
- Ask Douwe with one question per card, always with an Other option. Act on mock-up comments only after a clear go-ahead. When he lists bugs with "don't fix yet", collect them and wait. (2026-11-28 to 2026-12-02)
- When a job finishes, name the next roadmap job with numbered steps.
- The project conversation runs an automated cycle and asks Douwe once a day. See `docs/agent-context.md`, Automated cycle. (2026-12-30)
- An Opus 5.6 advisor answers reversible choices and approves core and security plans. (2026-12-30)
- A thread starts Antigravity on Douwe's PC. It may take bounded core tasks and uses Gemini models only. Unattended runs only edit files, and Claude tests, commits and pushes. (2026-12-30)
- Send every task that fits to Antigravity, to save Claude usage: any edit except security, data, git and releases, which stay with Claude. Claude checks and commits. (2026-12-31)
- A paid Gemini API key on AI Pro's $10 monthly credit, with a spend cap, is used for second opinions and diff reviews. (2026-12-30)
- Up to 4 finished features may be untested before new features stop. (2026-12-30)
