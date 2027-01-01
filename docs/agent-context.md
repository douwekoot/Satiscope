# Agent context

Rules that every agent (Claude, Antigravity, others) follows. CLAUDE.md holds the architecture; this file holds the project rules that used to live only in chat memory.

## Roadmap order

Solo, Multiplayer, Server and public launch are done. 1.0.0 is released and the repo is public since 2026-12-25. 2.0 is next: the plan is in `docs/roadmap.md`, and the statuses are on the roadmap page.

## Working rules

- All development happens in the cloud. Douwe fetches and pulls `dev` when he wants to test locally. Antigravity is the exception: it keeps working on Douwe's PC.
- All work goes on the `dev` branch. `main` is the default branch and only gets releases. No feature branches or worktrees.
- Every commit has Douwe Koot `<62713696+douwekoot@users.noreply.github.com>` as author and committer. Messages carry no model name, no `Co-Authored-By` line and no session link.
- Antigravity uses Gemini models only, never its Claude models. When a Gemini limit is hit, it waits for the reset. Paid overages stay off unless Douwe says so.
- Commit and push to `dev` without asking once `npm test` and `npm run web:build` pass. `.claude/settings.json` allows `git push origin dev` and denies force pushes and pushes to other branches. Auto mode can still ask for Douwe's OK on a push, because its own classifier is separate from these rules. When it asks, Douwe approves once on the card in that thread. A cloud session that cannot push there pushes the `claude/` branch its environment requires and says which commit needs merging.
- Library APIs: before writing code, config or review comments that depend on an exact API of Electron (IPC, preload, BrowserWindow security flags, packaging), Ant Design (ConfigProvider tokens, props, deprecations), React, Vite or another npm package in `package.json`, check it with Context7 (`resolve-library-id`, then `query-docs`). Read `package.json` first and target the pinned version. Ask one concept at a time, at most 3 calls per question. If Context7 lacks the library or version, say so and use web search. Never invent an API. Skip it for Satiscope's own code, for FRM endpoints and Satisfactory data (use the repo and the FRM reference files), and for plain language features and general design questions.
- Set your roadmap task's status when you start, get stuck or finish, with the `satiscope-roadmap` skill. Antigravity can't reach the page, so it puts the task id and new status in its workboard post, and Claude updates the page.
- Bugs found while playing or testing go in `docs/bugs.md`.
- The weekly untested-features routine is in `docs/test-slot.md`. No new feature thread starts while 5 or more finished features are untested.
- Merges (including into dev), releases, deletes, new public artifacts and anything else public need Douwe's OK. Ask with a card that has a yes button. Never ask Douwe to type a phrase.
- Co-develop. When a choice is unsure, ask Douwe instead of guessing.
- New pages and sections get a mock-up first. Once a mock-up is approved and ported, later mock-up changes are ported too.
- Keep tasks small and in one code area. Run `npm test` and `npm run web:build` before reporting done.
- Update the matching doc in the same change (see CLAUDE.md, Keeping docs current).

## Terminal sessions

Claude Code sessions that Douwe starts in a terminal run two hooks from `.claude/settings.json`. They need the folder to be trusted.

- Start (`.claude/hooks/session-start.mjs`): fetches `dev`, and pulls when it can fast-forward and the game is not running. It never stashes, resets or switches branch. Claude gets the newest commits, the uncommitted files and the task list of the 2.0 plan.
- End (`.claude/hooks/session-end.mjs`): sends Claude back while its own changes are not committed and pushed, the roadmap page has no update, or a decision may be missing from the docs. It knows its own changes from the session's transcript. It sends Claude back twice at most.
- A file that a script wrote without its name in the command is not seen. Both hooks do nothing at the end for a git email other than the owner's.
- Antigravity runs the same two hooks through `.agents/hooks.json`, and force pushes, remote deletes and pushes to `main` are blocked for it. Its end check has no roadmap step. Set `AGY_UNATTENDED=1` for an unattended run, which skips the end check.

## Who does what

Antigravity (AGY) and Claude both work on Satiscope. Douwe names the agent or model per task; otherwise this split applies.

- Send every task that fits to AGY, to save Claude usage: any edit except risky ones, which are security, data, git and releases. Claude checks the diff and commits (Douwe, 2026-12-31). This wins over the split below where they differ.
- AGY on Gemini 4 Neon and Hydrogen: UI, design, mock-ups, UI ports, new-feature design, small isolated features and bounded core tasks with a written spec.
- Claude: core, API, security, Multiplayer, data side, coupled work, tests, git and merges. Anything that needs deep knowledge of the codebase and roadmap goes to Claude, since Neon and Hydrogen fell short there.
- Claude models by task: Sonnet 5.6 is the default and handles coupled work. Haiku 5.5 handles small, obvious fixes, repeated packets and routine threads: status, checklists, alerts, thread cleanup, skill edits and hand-offs (Douwe, 2027-01-01). The coordinator stays on Sonnet. Second opinions, advice and code reviews go to Gemini, see Automated cycle.
- Review: Sonnet reviews AGY's changes to core code (`src/`, `electron/`, `scripts/`, `build/`, tests, API and security). Douwe checks AGY's UI diffs himself.
- Tests: AGY runs `npm test` and `npm run web:build` (and `npm run test:e2e` for browser changes) after its changes and says in its report that they passed. Claude does the same for its own changes. In unattended `agy -p` runs AGY runs nothing, see Automated cycle.
- Tasks reach AGY through the workboard (`C:\Users\Douwe\Projects\workboard`), tagged by model.
- The workboard exists only on the home PC. On another machine, take tasks from `docs/roadmap.md` or from Douwe, and report in the chat.
- Foreman, the mod, and its website live in [douwekoot/Foreman](https://github.com/douwekoot/Foreman). Read its `AGENTS.md`.
- AGY reply style: when a task is finished, AGY ends with 2 to 4 plain lines. Line 1 is what changed for the user. Line 2 says whether tests and the build passed, and e2e for browser changes. Line 3 is anything Douwe must decide or check. No file-by-file lists unless asked. One clause per sentence, plain words, no jargon stacking, no process narration, no taglines. Failures, skipped steps and assumptions are always stated. The same lines go into the workboard completion post and the task notes.
- Every diagnosis of a bug or crash gets a second opinion from Gemini (`node scripts/second-opinion.js`) that tries to disprove it before anyone fixes it.
- Agents share the repo folder and stage only their own files. Never revert another agent's edits.
- This repo's docs are the source of truth. Chat memory is not.

## Automated cycle

Douwe chose this on 2026-12-30, to be asked less. Spare Claude usage first, then Antigravity, then the Gemini API.

- The project conversation runs the loop. When a task finishes, it starts the next one from `docs/roadmap.md`, at most two threads at a time.
- Before asking Douwe about a reversible choice, or for approval of a core or security plan, ask Gemini with `node scripts/second-opinion.js`, not an Opus agent (Douwe, 2027-01-01). The same goes for code reviews. Send the files or the diff it needs, because it sees nothing else. Use an Opus 5.6 agent only when the call fails or the credit is used up. Bundle the questions and consult at most 3 times per task, then take your own recommendation.
- Log every advisor answer as one line in `docs/advisor-log.md`, so Douwe can overrule it.
- Merges, releases, deletes, spending, anything public, design approval, game checks and changes to what Douwe asked for stay Douwe's.
- Douwe is asked once a day. Post your card when the question comes up and carry on with other work. The project conversation lists the open cards and the new advisor answers at 18:00 Amsterdam, and sends nothing else in between.
- Chores that need no yes run by themselves: copying Antigravity's statuses to the roadmap page, changelog drafts, test installers, the test checklist page, dependency update reports and thread cleanup. Merging a dependency update still needs a yes.
- A thread starts Antigravity with `agy -p` on Douwe's PC through Remote Control. Give each run its own allow list in a temporary settings file, never `--dangerously-skip-permissions`. `agy -p` exits 0 even when it blocks an action, so check the commits and the test output.
- Unattended Antigravity only edits (Douwe, 2026-12-30). Its allow list holds file read and edit rights, with no commands and no git. Claude checks the diff, runs `npm test` and `npm run web:build`, and commits and pushes. 12 session hook tests always fail inside agy, because Git's `sh.exe` can't start there.
- The paid Gemini API key is for those second opinions and diff reviews, with `node scripts/second-opinion.js "<question>" [file...] [--diff <range>]`. Cloud sessions add the key by themselves. It runs on the $10 monthly credit of Douwe's AI Pro plan, with a monthly spend cap. Don't raise the cap or add money. Never send it secrets or personal data.

## Cost

- Usage is limited, so be cost-effective. Reuse context, keep briefs tight, read only the files the task needs and use few steps. No whole-repo reads, repeat lookups or extra mock-up variants.
- Keep threads short. Start a new one when the task or code area changes, or after repeated failed attempts. Resolve finished threads at once.
- Use the cheapest fitting model: Haiku for small fixes, AGY's Gemini for UI work, so usage moves off the Claude quota.
- Keep the coordinator light. Keep memory and the repo docs current so a fresh coordinator can take over without loss, and don't repeat long context in posts.

## The game

- Never close, pause, kill or crash Satisfactory while Douwe is playing.
- Never query FRM directly beside the companion. Read the companion's API or the newest save.
- Only `scripts/game.ps1` may control the game (status, launch, pause, resume, close). Agents may run it themselves on Douwe's PC. Never `close` while Douwe plays, and never kill the game.

## Product rules

- No AI in the product. Tips and advice are rule-based.
- Any world, any install. No personal names or paths in code or defaults.
- Never print or copy the FRM token. Local servers bind to `127.0.0.1`.

## Copy

- No taglines, no filler, no AI-sounding text anywhere (UI, docs, posts).
- One sentence per UI string, two when clearer. Never cut important information.
- No comma-glued fragments or staccato lists. Don't state the obvious.
- Texts Douwe wrote himself stay unchanged.
- Write "(Esc to cancel)", not "(Esc cancels)".

## Design

Full rules are in `DESIGN.md`, `docs/design-language.md` and `docs/design-system.md`. In short:

- Real Ant Design components, dark only, Roboto with Roboto Flex titles, square corners.
- Orange marks attention, teal marks selection and running. Side menus, brand and title bar stay grey and orange. Red is for no power and derailed.
- Game terms for labels (Consumption, Capacity, Production).
- Tabler icons for new icons. Existing icons stay.
- Detail views are centred windows, not drawers.
- No gradients, glows or hero-plus-cards layouts.

## Multiplayer in brief

Co-op in Satisfactory is peer to peer, so data exists only while the host plays. The host shares a read-only view through a separate share port (off by default), with one revocable invite link per friend, over a Cloudflare quick tunnel (polling, no SSE) or Tailscale. Anyone with the address can view; editing the shared Work board needs an invite that allows it, or the host's Editor switch. Friend links go through `satiscope.app/join/` and a small link service on Google Cloud, which holds only encrypted tunnel addresses, so they survive a new tunnel address. `JOIN_PAGE` in `src/share.js` switches this on. Details: `docs/sharing.md`.

## Parked, do not plan

- In-game map pins.
- Faster polling and WebSocket push through FRM, until its crash fix (issue 337) is released. Live data in 2.0 comes from our own mod instead.
- Accounts and cloud sync between devices.
- A relay or offline sync for Multiplayer.
- Second-monitor layouts and pop-out windows.
- Phone UI.
