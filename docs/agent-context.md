# Agent context

Rules that every agent (Claude, Antigravity, others) follows. CLAUDE.md holds the architecture; this file holds the project rules that used to live only in chat memory.

## Roadmap order

Solo, then Multiplayer, then Server, then public launch. The repo goes public shortly before the first stable release.

## Working rules

- All work goes on the `a1-test` branch. No feature branches or worktrees. In a cloud session that cannot push there, push the `claude/` branch the environment requires and say which commit needs merging.
- Every commit message names the model that did the work, for example `Co-Authored-By: Gemini <model name>`.
- Antigravity has Claude models on quotas separate from Gemini. When a Gemini limit is hit, Antigravity continues on a Claude model (Sonnet 5.5 unless the task needs more). Paid overages stay off.
- Merges, releases, deletes and new public artifacts need Douwe's typed OK.
- Co-develop. When a choice is unsure, ask Douwe instead of guessing.
- New pages and sections get a mock-up first. Once a mock-up is approved and ported, later mock-up changes are ported too.
- Keep tasks small and in one code area. Run `npm test` and `npm run web:build` before reporting done.
- Update the matching doc in the same change (see CLAUDE.md, Keeping docs current).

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

Co-op in Satisfactory is peer to peer, so data exists only while the host plays. The host shares a read-only view through a separate share port (off by default), with one revocable invite link per friend, over a Cloudflare quick tunnel (polling, no SSE) or Tailscale. Friends can edit the shared Work board only when their invite allows it. Details: `docs/sharing.md`.

## Parked, do not plan

- Alpha 3 (released only once Multiplayer is done).
- In-game map pins and an own SML mod.
- Faster FRM polling, WebSocket push and a live minimap, until the FRM crash fix (issue 337) is released.
- A relay or offline sync for Multiplayer.
- The website, second-monitor layouts and pop-out windows.
- Phone UI.
