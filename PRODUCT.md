# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Satisfactory players (game 1.0+) with the Ficsit Remote Monitoring mod, running the companion on the same
Windows PC as the game. Each has their own world, mods, and setup, so world names, paths, ports, and the
Work layer's plan stay configurable (`companion.config.json`) instead of hardcoded.

Their job while playing: notice in seconds when the factory needs attention (power near its limit, a
tripped fuse, idle or unpowered machines, a stuck or derailed train, storage that just filled up, an item
being used faster than it's made) without leaving the game to dig through menus.

## Product Purpose

A live companion that reads factory data while the game runs and turns it into a compact summary,
a few short tips, and an interactive map of the whole factory. Success means the player catches problems
early and only gets interrupted when something actually changed or matters.

## Positioning

It reads the running game directly (Ficsit Remote Monitoring mod) and falls back to the newest `.sav`
when the game is off. The tips come from deterministic rules with deduplication. There is no AI in the
product. It's a quiet advisor next to the game, not a dashboard you
have to read.

## Operating Context

- Main setup: the map (`http://127.0.0.1:8091/`) stays open on a **second monitor** next to the game and
  gets quick glances during play. The tip page (`/tips`) can read tips aloud.
- A hidden watcher starts it automatically when a world (or the configured one) is loaded and stops it when you
  quit, load another world, or FRM goes silent.
- Live data refreshes every poll (30 s by default). Geometry refreshes every minute, or at once with the map's Refresh
  button. In save mode
  there are no machine states and no resource nodes.
- While the game is paused, it keeps the summary but holds tips.

## Capabilities and Constraints

- Surfaces: the browser map (canvas, layers, machine-type filter, state legend, details on click, tips list),
  the browser tip page (`/tips`, with a read-aloud option), the desktop app, and terminal output.
- Machine states: producing, backed up (output full, which is normal when you overproduce and never
  triggers a tip), idle (no input), paused, no power.
- Tips: at most 3 per poll, each issue at most once per 30 minutes. They stay short, concrete, and rare.
  Being quiet is a feature.
- Glanceability: states and alerts must be readable in a split second on a second monitor, mid-game.
- Security (fixed): the local server binds to `127.0.0.1` only and checks the `Host` header. Only FRM read
  endpoints are used. The FRM auth token is never read, logged, or copied. No Anthropic API key or SDK.
- Stack: Node.js ≥ 20 (ES modules), plain HTML/CSS/JS in `public/`, and the `.sav` parser
  `@etothepii/satisfactory-file-parser`.
- Configuration: an optional `companion.config.json` (see `companion.config.example.json`); flags override it.

## Direction (agreed 2026-11-28, see docs/design-language.md)

- The desktop app moves to real Ant Design components (React plus a bundler) in Electron. The existing plain-JS map and
  sheets stay until a migration plan exists.
- Dark theme only. Orange only for attention and selection; red only for no power and derailed.
- A dashboard answers "is anything wrong?" at the top, with user-chosen favourite figures, a problem pager (Power,
  Trains, Supply) and one plain "What to do" sentence per problem. Still rule-based, no AI.
- Approved but not yet designed: phone layout, saved history and charts, control actions (needs the FRM token and a
  confirm pattern), in-app alert history, a stripped always-on second-monitor view.
- Placeholders until drawn: Work, Trains, Power, Storage, Multiplayer and Server pages.

## Brand Commitments

- Terminology from the game: FICSIT, Satisfactory, and the game's own building and item names. This is a fan tool, not
  affiliated with Coffee Stain.
- Voice: short, concrete, practical sentences that name the machine, train, or item.

## Evidence on Hand

- Recorded FRM responses in `test/fixtures/` (factory, generators, power, production stats,
  storage, trains, stations, player).
- The save parser was verified against a real ~40,000-object save.
- No testimonials or usage numbers. Don't invent any.

## Product Principles

1. **Silence is the default.** Speak up only when something changed or matters. Repeats and noise are bugs.
2. **Readable at a glance.** Anything shown during play has to make sense in a second, on a second screen.
3. **Name the thing.** A tip names the exact machine, train, or item and what to look at.
4. **Read-only and local.** Never write to the game, never expose anything beyond localhost.
5. **Any world, any install.** Don't bake in assumptions that would stop another player's world, mods, or paths from
   working.
