# Weekly test slot

Once a week Douwe tries the features that have never been tested on a real game. This keeps untested code from piling up.

## Routine

1. Build the list. Take every roadmap item marked done in `docs/roadmap.md` that no one has tried yet, plus every open entry in `docs/bugs.md` marked fixed but not confirmed.
2. Write one checklist per feature: what to open, what should happen, what counts as a failure. Use demo data (`npm run demo`) where the game is not needed.
3. Douwe ticks the list. Anything that fails goes into `docs/bugs.md`.
4. Ticked items are marked tested in the roadmap.

## Rules

- No new feature thread starts until the last list is fully ticked or its leftovers are in `docs/bugs.md`.
- Bug fixes and docs are allowed at any time.
- Results live in `docs/bugs.md` and the roadmap, not in chat.
- Agents never test against the running game while Douwe plays (see `docs/agent-context.md`, The game).
