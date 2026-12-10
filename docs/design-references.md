# Design references

The references for the UI redesign. Use them to make decisions, not as templates. Satiscope stays plain HTML, CSS and
JS, so these are patterns and tokens to follow, not libraries to install.

## UI components: Ant Design

Source: https://ant.design/ (v5 design tokens and component specs).

Use Ant Design as the reference for how components look and behave. Satiscope builds its own components in plain CSS
that follow these rules.

### Base tokens (dark algorithm)

| Token          | Value                                                  | Use in Satiscope                                       |
|----------------|--------------------------------------------------------|--------------------------------------------------------|
| Size unit      | 4 px, step 4                                           | Every gap and padding is a multiple of 4.              |
| Font size      | 14 px base, 12 px small, 16/20/24/30 px headings       | Body 14 px. Tile titles 14 px semibold.                |
| Line height    | 1.5715                                                 | Body text.                                             |
| Border radius  | 6 px (4 px small, 8 px large)                          | Tiles 6 px, buttons and tags 4 px, badges fully round. |
| Control height | 32 px (24 small, 40 large)                             | Buttons, selects, segmented controls.                  |
| Text           | white at 85%, 65% secondary, 45% tertiary              | Mapped onto the ficsit greys below.                    |
| Status         | success #49aa19, warning #d89614, error #dc4446 (dark) | Error maps to no power and derailed.                   |

### Components to model

| Ant component                                               | Satiscope use                                                           |
|-------------------------------------------------------------|-------------------------------------------------------------------------|
| Layout with Sider (collapsible, 80 px collapsed) and Header | App shell: left rail or top tabs, chosen in Settings.                   |
| Menu (inline and horizontal)                                | Main navigation. Disabled items for Multiplayer and Server until built. |
| Card (small size)                                           | Dashboard tiles. One border, no shadow.                                 |
| Statistic                                                   | Single figures such as power used.                                      |
| Progress (line, with steps)                                 | Power meter, storage fill.                                              |
| Table (small or middle size)                                | Alerts list, short supply, machine counts.                              |
| Badge and Tag                                               | Alert count on the menu, state labels.                                  |
| Alert (banner)                                              | The "needs attention" strip, the paused and game closed notices.        |
| Segmented, Select, Switch                                   | Settings: navigation position, start tab, theme, alert toggles.         |
| Descriptions                                                | The details card for a selected machine or train.                       |
| Empty                                                       | Empty states, for example no models or no alerts.                       |

### Rule: Ant components only

From Douwe (2026-11-28): every control and layout part comes from https://ant.design/components, with icons from
`@ant-design/icons`. No hand-made components. When unsure how a component is meant to be used, read its demos in the
ant-design repo (`components/<name>/demo/*.tsx`). The map drawing is the one custom part, since Ant has no map.

### Ant Design for agents

Ant Design publishes its docs in forms that coding agents can read. Use them when building or reviewing components.

- MCP server: `.mcp.json` in the repo root registers `antd` (`npx -y @ant-design/cli@6.7.2 mcp`, offline component
  metadata). Claude Code asks once before it starts a project MCP server.
- CLI for quick lookups: `npx -y @ant-design/cli info Table`, `antd doc Table`, `antd token Menu` (component tokens),
  `antd semantic Table` (DOM parts), `antd lint ./public` once Ant is in the code.
- One component as Markdown: `https://ant.design/components/<name>.md`, for example `table.md`.
- Everything in one file: https://ant.design/llms.txt (index) and https://ant.design/llms-full.txt (full, large).
- Visual language: https://ant.design/design.md (`antd design.md`). It describes the light default theme. Satiscope
  overrides it with the dark algorithm and the ficsit tokens below.
- Agent skill (optional, local): `npx skills add ant-design/ant-design-cli`.

The CLI reports usage unless `ANTD_NO_AUTO_REPORT=1` is set. The MCP entry sets it.

### Theme for real Ant components

The mock-ups at https://claude.ai/artifact/7S4i6hoqYvjyn3qphsn5ZM use antd 6 with this `ConfigProvider` theme:

- `algorithm`: `darkAlgorithm` (plus `compactAlgorithm` for the compact density setting).
- Tokens: `colorPrimary` and `colorWarning` #ff6f00, `colorError` #ff4d4f, `colorInfo` #8f8f94, `colorSuccess` #a3a3a3
  (no green), `colorBgLayout` #1a1a1c, `colorBgContainer` #202023, `colorBgElevated` #28282c, `colorBorder` #6b6b70 (3:1
  on controls), `colorBorderSecondary` #303034, `colorText` #f5f5f5, `colorTextSecondary` #d4d4d4, `colorTextTertiary`
  #a3a3a3, `colorTextLightSolid` #1d1d1d (dark text on orange fills), `borderRadius` 4, `borderRadiusLG` 6,
  `borderRadiusSM` 2, `controlHeight` 32, `motion` false.
- Components: Menu selected item orange text on a 16% orange tint; Table header #28282c with #a3a3a3 text; Alert warning
  and error use 12% tints with 45% borders.

## Colour scheme: Satisfactory and ficsit.app

Source: computed styles read from https://ficsit.app/ (the Satisfactory Mod Repository) on 2026-11-28. Only colours and
type were taken. No logos, icons or game art.

| Token         | Value                  | Where ficsit.app uses it    | Satiscope use                                                                      |
|---------------|------------------------|-----------------------------|------------------------------------------------------------------------------------|
| ground        | #1a1a1c                | Page background             | Page background                                                                    |
| surface       | #202023                | Panels and cards            | Tiles, navigation                                                                  |
| raised        | #28282c                | Raised panels, inputs       | Hover, fields, meter tracks                                                        |
| border        | #303034                | Panel borders               | Tile borders and row rules                                                         |
| text          | #ffffff                | Main text                   | Main text (#f5f5f5 on large areas)                                                 |
| text-2        | #d4d4d4                | Secondary text              | Secondary text                                                                     |
| text-3        | #a3a3a3                | Muted text                  | Labels, units, timestamps                                                          |
| ficsit orange | #ff6f00                | Primary buttons, highlights | Attention and the active item only                                                 |
| orange tint   | rgba(255, 111, 0, 0.2) | Highlighted chips           | Attention row background                                                           |
| font          | Roboto                 | All text                    | All text, self-hosted (OFL) like Archivo today, with tabular figures. No font CDN. |
| radius        | 4 px                   | Buttons, cards              | Matches Ant's small radius                                                         |

Rules carried over from the current design system:

- Orange means "needs attention" or "this is where you are". Never decoration.
- Severity ladder: red (#ff4d4f, triangle) only for no power and derailed; orange (#ff6f00, square) for everything else
  that needs attention. No amber.
- Text on an orange fill is dark (#1d1d1d). White on orange is about 2.9:1 and fails.
- Every state also differs by shape, not only colour.
- Numbers use tabular figures so values don't shift.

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
