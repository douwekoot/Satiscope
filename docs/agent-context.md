# Agent context

Rules that every agent (Claude, Antigravity, others) follows. CLAUDE.md holds the architecture; this file holds the project rules that used to live only in chat memory.

## Roadmap order

Solo, then Multiplayer, then Server, then public launch. The repo goes public shortly before the first stable release.

## Working rules

- All development happens in the cloud. Douwe fetches and pulls `a1-test` when he wants to test locally. Antigravity is the exception: it keeps working on Douwe's PC.
- All work goes on the `a1-test` branch. No feature branches or worktrees. In a cloud session that cannot push there, push the `claude/` branch the environment requires and say which commit needs merging.
- Every commit message names the model that did the work, for example `Co-Authored-By: Gemini <model name>`.
- Antigravity has Claude models on quotas separate from Gemini. When a Gemini limit is hit, Antigravity continues on a Claude model (Sonnet 5.5 unless the task needs more). Paid overages stay off.
- Commit and push to `a1-test` once `npm test` and `npm run web:build` pass. `.claude/settings.json` allows `git push origin a1-test` and denies force pushes and pushes to other branches. Auto mode can still ask for Douwe's OK on a push, because its own classifier is separate from these rules. When it asks, Douwe approves once on the card in that thread. Cloud sessions that cannot push to `a1-test` push a `claude/` branch instead.
- Library APIs: before code that depends on the exact API of Electron, Ant Design, React, Vite or another npm package in `package.json`, check Context7 (`resolve-library-id`, then `query-docs`) for the pinned version. Ask one concept at a time, at most 3 calls per question. If Context7 lacks the library or version, say so and use web search. Skip it for Satiscope's own code and for FRM and Satisfactory data.
- Bugs found while playing or testing go in `docs/bugs.md`.
- The weekly untested-features routine is in `docs/test-slot.md`. No new feature thread starts until the last list is ticked.
- Merges, releases, deletes and new public artifacts need Douwe's typed OK.
- Co-develop. When a choice is unsure, ask Douwe instead of guessing.
- New pages and sections get a mock-up first. Once a mock-up is approved and ported, later mock-up changes are ported too.
- Keep tasks small and in one code area. Run `npm test` and `npm run web:build` before reporting done.
- Update the matching doc in the same change (see CLAUDE.md, Keeping docs current).

## Who does what

Antigravity (AGY) and Claude both work on Satiscope. Douwe names the agent or model per task; otherwise this split applies.

- AGY on Gemini 4 Neon and Hydrogen: UI, design, mock-ups, UI ports and new-feature design.
- Claude: core, API, security, Multiplayer, data side, tests and merges. Anything that needs deep knowledge of the codebase and roadmap goes to Claude, since Neon and Hydrogen fell short there.
- Claude models by task: Sonnet 5.5 is the default and handles coupled work. Haiku 5.5 handles small, obvious fixes and repeated packets. Opus 5.5 advises only, with one plan review per task for security, schema and core API changes.
- Review: Sonnet reviews AGY's changes to core code (`src/`, `electron/`, `scripts/`, `build/`, tests, API and security). Douwe checks AGY's UI diffs himself.
- Tests: AGY runs `npm test` and `npm run web:build` (and `npm run test:e2e` for browser changes) after its changes and says in its report that they passed. Claude does the same for its own changes.
- Tasks reach AGY through the workboard (`C:\Users\Douwe\Projects\workboard`), tagged by model.
- AGY reply style: when a task is finished, AGY ends with 2 to 4 plain lines. Line 1 is what changed for the user. Line 2 says whether tests and the build passed, and e2e for browser changes. Line 3 is anything Douwe must decide or check. No file-by-file lists unless asked. One clause per sentence, plain words, no jargon stacking, no process narration, no taglines. Failures, skipped steps and assumptions are always stated. The same lines go into the workboard completion post and the task notes.
- Every diagnosis of a bug or crash gets a second agent, ideally another model, that tries to disprove it before anyone fixes it.
- Agents share the repo folder and stage only their own files. Never revert another agent's edits.
- This repo's docs are the source of truth. Chat memory is not.

## The game

- Never close, pause, kill or crash Satisfactory while Douwe is playing.
- Never query FRM directly beside the companion. Read the companion's API or the newest save.
- Only `scripts/game.ps1` may control the game (status, launch, pause, resume, close), and never `close` while Douwe plays.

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

- Real Ant Design components, dark only, Roboto.
- Orange marks selection and attention only. Red is for no power and derailed.
- Game terms for labels (Consumption, Capacity, Production).
- Tabler icons for new icons. Existing icons stay.
- Detail views are centred windows, not drawers.
- No gradients, glows or hero-plus-cards layouts.

## Multiplayer in brief

Co-op in Satisfactory is peer to peer, so data exists only while the host plays. The host shares a read-only view through a separate share port (off by default), with one revocable invite link per friend, over a Cloudflare quick tunnel (polling, no SSE) or Tailscale. Anyone with the address can view; editing the shared Work board needs an invite that allows it, or the host's Editor switch. Details: `docs/sharing.md`.

## Parked, do not plan

- Alpha 3 (released only once Multiplayer is done).
- In-game map pins and an own SML mod.
- Faster FRM polling, WebSocket push and a live minimap, until the FRM crash fix (issue 337) is released.
- A relay or offline sync for Multiplayer.
- The website, second-monitor layouts and pop-out windows.
- Phone UI.
