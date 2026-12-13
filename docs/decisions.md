# Decisions

One line each, newest last within a topic. Douwe decided unless noted. Memory and the roadmap link here instead of repeating them.

## Product

- No AI in the product. Tips and advice are rule-based. (2026-11-28)
- Satiscope is a free, open-source hobby project. Never sell it. (2026-11-30)
- Licence is MIT. GPL-3.0 tools are reference only. (2026-11-28)
- No bloat. Approved additions: save backups, map pins and notes, player marker with follow mode. Dropped: logistics ledger, co-op save handover, second-monitor layout and pop-out windows.
- Plugins come before public launch. v1 is core-side only, in a separate process, with a curated list and a warning badge for the rest. (2026-12-04)
- Phone view may accept LAN connections. Control actions may store and use FRM's token. (2026-11-28)

## Design

- Dark only, Ant Design, Roboto, one orange attention colour, Tabler icons for new icons. (2026-12-03)
- The logo is the original roundel, colouring D. No new shapes. (2026-11-30)
- New pages get a mock-up first. Changes to a ported mock-up are ported too unless Douwe says mock-up only. (2026-12-03)
- Copy: no taglines, no AI-sounding text, one sentence per string. (2026-12-02)
- Mock-ups approved for porting: host stopped sharing, drones and trucks on Transport, session recap. (2026-12-13)

## Multiplayer

- Co-op is peer to peer, so no relay and no offline sync. (2026-12-12)
- The host shares a read-only view on a separate share port, off by default, one revocable link per friend. (2026-12-12)
- Transport is a Cloudflare quick tunnel first (polling, no SSE), Tailscale as the stable option. (2026-12-12)
- The Work page is the shared board, stored on the host. Friends edit only with the board scope. (2026-12-12)
- Discord webhook is in v1, host side only. (2026-12-12)

## Process

- All work goes on `a1-test`. No feature branches or worktrees. (2026-12-12)
- Merges, releases, deletes and new public artifacts need Douwe's typed OK.
- Alpha 3 is released only once Multiplayer is done. (2026-12-12)
- Signing: make the repo public shortly before the first stable release and use SignPath Foundation. Fallback is Azure Artifact Signing. Alphas stay unsigned on GitHub. (2026-12-12)
- In-game pins and an own SML mod are parked. (2026-12-10)
- Faster FRM polling and WebSocket push wait for the upstream crash fix (issue 337). (2026-12-12)
