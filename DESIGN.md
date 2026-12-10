---
name: Satiscope
description: Dark, flat factory-monitoring UI built from Ant Design components, with one attention colour.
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
  ink: "#1d1d1d"
typography:
  body:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
  caption:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
  title:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
  figure:
    fontFamily: "Roboto, Segoe UI, system-ui, sans-serif"
    fontSize: "24px"
    fontFeature: "'tnum'"
rounded:
  sm: "2px"
  md: "4px"
  lg: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
---

# Design System: Satiscope

Status: this is the target design, agreed in draft with Douwe on 2026-11-28. The shipped map and sheets in `public/`
still use the older amber and Archivo look and are migrated later. Full proposal with patterns and open points:
`docs/design-language.md`. Mock-up: https://claude.ai/artifact/7S4i6hoqYvjyn3qphsn5ZM (direction D).
`.impeccable/design-full.md` and `.impeccable/design.json` describe this target design (regenerated 2026-11-28); the old
look is kept as an appendix in design-full.md.

Name: Satiscope
Colors: ground #1a1a1c, surface #202023, raised #28282c, border #303034, line #6b6b70, text #f5f5f5 / #d4d4d4 / #a3a3a3,
orange #ff6f00, red #ff4d4f, ink #1d1d1d
Fonts: Roboto
Spacing: 4, 8, 12, 16, 24
Radius: 2, 4, 6
Components: Ant Design only (https://ant.design/components; existing icons from @ant-design/icons, new icons from Tabler Icons via tabler.jsx). The map drawing and the
History charts (hand-drawn SVG, series told apart by dash and marker, not colour alone) are the only custom surfaces.
Theme: dark only.

Rules:

- The One Attention Colour Rule. Orange means "look here" or "this is selected". It is never a button fill, except the rail's Play Satisfactory button (a deliberate exception, like the launcher's Play).
- The Red Is Power Rule. Red is only for no power and derailed trains.
- The Primary Button Rule. Primary buttons are `#f5f5f5` with `#1d1d1d` text, no shadow.
- The State Shape Rule. Every state has its own icon shape and a text label, never colour alone. Reference marks stay: †
  no power, ‡ derailed, § stopped train, on the sheet and on the map.
- The Tabular Figures Rule. Every figure uses tabular numbers and is right-aligned in tables.
- The Flat Rule. Flat surfaces and thin borders. No gradients, glows, shadows or hero-plus-cards layouts. Hatching is
  allowed only where it carries meaning (stopped train).
- The Favourites Rule. The top bar holds user-chosen dashboard figures, edited on the bar. Each figure leads to its
  problem, each problem leads to the map.
- The Plain Words Rule. Sentence case, plain nouns ("No power", not "Unpowered"), one "What to do" sentence per problem,
  rule-based only.

Don't:

- Don't build a custom control when an Ant component exists.
- Don't use orange for ok states, decoration or button fills.
- Don't add a light theme, a second typeface or the Bitlotus fonts.
- Don't use gradients, glows or box shadows.

Do:

- Do put the same reference mark on the sheet and the map.
- Do keep problem types to Power, Trains and Supply.
- Do bring a resolved problem back as a new problem if its rule fires again.
- Do give icon-only buttons an aria-label and keep controls at 32 px.
