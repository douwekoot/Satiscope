---
name: satiscope-design
description: Use whenever building, changing, restyling or reviewing Satiscope UI in web/ (pages, components, charts, map overlays, copy, alerts, menus, mock-ups). Loads the Satiscope design system rules and checklist.
---

# Satiscope design system

Follow `docs/design-system.md` for every UI change in `web/`. Read it first; it holds tokens, component rules, patterns,
writing rules, do and don't and the finishing checklist.

Sources, in order of authority:

1. `web/src/theme.js` for token values.
2. `docs/design-language.md` for layout and page patterns.
3. `DESIGN.md` for the compact named rules; `docs/design-references.md` for Ant Design tooling.

Hard rules (details in the doc):

- Real Ant Design components and `@ant-design/icons`. Dark only. Roboto for text, Roboto Flex for titles. Square corners.
- Orange is attention only, never a button fill. Teal is selection and running. Side menus, brand and title bar stay grey with orange text, no teal, and keep their rounded items. Primary button is `#f5f5f5` with ink text. Red only for
  no power and derailed.
- Every state has its own shape and a text label, never colour alone.
- Problem types: Power, Trains (Transport), Supply.
- Ant `message` in-app (maxCount 3, Undo); Ant `notification` only for alerts while the window is unfocused.
- Details open in a centred Modal. Right-click menus show only the element's own actions; built-ins get Open details
  only.
- Charts follow the hand-drawn SVG pattern in `chart.jsx`; power over time uses the in-game power graph look.
- Game terms (Consumption, Max consumption, Capacity). Sentence case. No taglines or explainer lines.
- No gradients, glows, shadows, hero-plus-cards layouts.

Workflow: use the `no-ui-slop` and `frontend-design` skills when designing, `design-skills:accessibility-audit` and
`design-skills:design-critique` before finishing. Render the result with `npm run dev:demo` and check it, then run the
checklist at the end of `docs/design-system.md`. If a rule has to change, change `docs/design-system.md` and the
matching source in the same edit, and ask Douwe first.
