# Design references

References for UI work in `web/`. Colours, type and component rules are in `DESIGN.md` and `docs/design-system.md`.

## UI components: Ant Design

Source: https://ant.design/. The app uses the real `antd` components.

### Rule: Ant components only

From Douwe (2026-11-28): every control and layout part comes from https://ant.design/components, with icons from
`@ant-design/icons`. No hand-made components. When unsure how a component is meant to be used, read its demos in the
ant-design repo (`components/<name>/demo/*.tsx`). The map drawing is the one custom part, since Ant has no map.

### Ant Design for agents

Ant Design publishes its docs in forms that coding agents can read. Use them when building or reviewing components.

- MCP server: `.mcp.json` in the repo root registers `antd` (`npx -y @ant-design/cli@6.7.2 mcp`, offline component
  metadata). Claude Code asks once before it starts a project MCP server.
- CLI for quick lookups: `npx -y @ant-design/cli info Table`, `antd doc Table`, `antd token Menu` (component tokens),
  `antd semantic Table` (DOM parts), `antd lint ./web/src`.
- One component as Markdown: `https://ant.design/components/<name>.md`, for example `table.md`.
- Everything in one file: https://ant.design/llms.txt (index) and https://ant.design/llms-full.txt (full, large).
- Visual language: https://ant.design/design.md (`antd design.md`). It describes the light default theme. Satiscope
  overrides it with the dark algorithm and the tokens in `web/src/theme.js`.
- Agent skill (optional, local): `npx skills add ant-design/ant-design-cli`.

The CLI reports usage unless `ANTD_NO_AUTO_REPORT=1` is set. The MCP entry sets it.

## Banned clichés

From Douwe, for all design work:

- No generic or decorative gradients and no glows.
- No "hero plus three cards plus footer" layouts.
- No identical icon, title and sentence card grids, no emoji as icons, no invented stats.

## Audit and critique: Impeccable

Use the Impeccable skill (`/impeccable <command>`) for design audits and critiques, for example `/impeccable audit`,
`/impeccable critique` and `/impeccable document`. It already maintains `DESIGN.md`, `.impeccable/design-full.md` and
`.impeccable/design.json` in this repo.

Upstream: https://github.com/pbakaus/impeccable. Run its audit on each screen before a redesign PR is opened, and
refresh the design docs with `/impeccable document` after tokens change.

## Working canvas

Mock-ups live on a private Claude Design canvas. Iterate there before changing code.
