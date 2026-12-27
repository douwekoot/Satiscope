---
name: Satiscope
description: Dark, flat factory-monitoring UI built from Ant Design components, with orange for attention and teal for selection and running.
colors:
  ground: "#1a1a1c"
  surface: "#202023"
  raised: "#28282c"
  border: "#303034"
  line: "#6b6b70"
  text: "#f5f5f5"
  text2: "#d4d4d4"
  text3: "#a3a3a3"
  text4: "#8f8f94"
  orange: "#ff6f00"
  red: "#ff4d4f"
  teal: "#1f5b69"
  tealLit: "#3a8ea3"
  picked: "#1b3a42"
  ink: "#1d1d1d"
typography:
  body:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
  caption:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
  title:
    fontFamily: "Roboto Flex Variable, Roboto, sans-serif"
    fontStretch: "125%"
    fontSize: "20px"
    fontWeight: 640
  figure:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "18px"
    fontFeature: "'tnum'"
rounded:
  sm: "0"
  md: "0"
  lg: "0"
  menu: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
---

# Design System: Satiscope

Status: this is the target design, agreed in draft with Douwe on 2026-11-28 and updated with the redesign of 2026-12-22. The `/tips` and `/model` pages in `public/`
still use the older amber and Archivo look. Full proposal with patterns and open points:
`docs/design-language.md`. Mock-up: https://claude.ai/artifact/7S4i6hoqYvjyn3qphsn5ZM (direction D).
`.impeccable/design-full.md` holds the component and layout detail from 2026-11-28. Where its colours, type or corners differ,
this file wins. Its appendix keeps the old look. `.impeccable/design.json` has the teal and the square corners.

Name: Satiscope
Colors: ground #1a1a1c, surface #202023, raised #28282c, border #303034, line #6b6b70, text #f5f5f5 / #d4d4d4 / #a3a3a3,
orange #ff6f00, red #ff4d4f, ink #1d1d1d, teal #1f5b69 / #3a8ea3 (picked row #1b3a42)
Fonts: Roboto; Roboto Flex (wide) for the page title, the status band and card titles
Spacing: 4, 8, 12, 16, 24
Radius: 0; the side menus and the title bar buttons keep 6
Components: Ant Design only (https://ant.design/components; existing icons from @ant-design/icons, new icons from Tabler Icons via tabler.jsx). The map drawing and the
History charts (hand-drawn SVG, series told apart by dash and marker, not colour alone) are the only custom surfaces.
Theme: dark only.

Rules:

- The Attention Colour Rule. Orange means "look here". It is never a button fill, except the rail's Play Satisfactory button (a deliberate exception, like the launcher's Play).
- The Teal Rule. Teal means "selected" (picked rows, tabs, Segmented, focus) and "running" (tiles, the calm status band).
- The Side Menu Rule. Side menus (rail, Settings sections, Work projects), the brand and the title bar keep raised grey with orange text for the open page. No teal there.
- The Status Band Rule. The Dashboard opens with one flat tile field: orange when something has stopped, teal when it runs, grey while the game is off. It is the only filled colour field in the app.
- The Red Is Power Rule. Red is only for no power and derailed trains.
- The Primary Button Rule. Primary buttons are `#f5f5f5` with `#1d1d1d` text, no shadow.
- The State Shape Rule. Every state has its own icon shape and a text label, never colour alone. Reference marks stay: †
  no power, ‡ derailed, § stopped train, on the sheet and on the map.
- The Tabular Figures Rule. Every figure uses tabular numbers and is right-aligned in tables.
- The Flat Rule. Flat surfaces and thin borders. No gradients, glows, shadows or hero-plus-cards layouts. Hatching is
  allowed only where it carries meaning (stopped train).
- The Favourites Rule. The figure strip on the Dashboard holds user-chosen figures, edited on the strip. Each figure leads to its
  problem, each problem leads to the map.
- The Plain Words Rule. Sentence case, plain nouns ("No power", not "Unpowered"), one "What to do" sentence per problem,
  rule-based only.

Don't:

- Don't build a custom control when an Ant component exists.
- Don't use orange for ok states, decoration or button fills.
- Don't add a light theme, a third typeface or the Bitlotus fonts.
- Don't use gradients, glows or box shadows.

Do:

- Do put the same reference mark on the sheet and the map.
- Do keep problem types to Power, Trains and Supply.
- Do bring a resolved problem back as a new problem if its rule fires again.
- Do give icon-only buttons an aria-label and keep controls at 30 px, 24 px when small.
