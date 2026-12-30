# Weekly test slot

Once a week Douwe tries the features that have never been tested on a real game. This keeps untested code from piling up.

## Routine

1. Build the list. Take every task marked done on the roadmap page, or in `docs/roadmap-archive.md`, that no one has tried yet, plus every open entry in `docs/bugs.md` marked fixed but not confirmed.
2. Write one checklist per feature: what to open, what should happen, what counts as a failure. Use demo data (`npm run demo`) where the game is not needed.
3. Douwe ticks the list. Anything that fails goes into `docs/bugs.md`.
4. The note on a ticked task's roadmap entry says that it is tested.

## Rules

- New features continue while fewer than 5 finished features are untested. From 5 on, only bug fixes and docs until the list is ticked or its leftovers are in `docs/bugs.md`.
- Bug fixes and docs are allowed at any time.
- Results live in `docs/bugs.md` and the roadmap, not in chat.
- Agents never test against the running game while Douwe plays (see `docs/agent-context.md`, The game).
