---
name: Satisfactory Companion
description: Factory health set like a railway working timetable over a full-bleed map.
colors:
  ink: "#10151c"
  sheet: "#10151cf0"
  rule: "#2c3644"
  rule-soft: "#1e2631"
  paper: "#e8e4da"
  muted: "#9aa1ae"
  signal-amber: "#f0a73a"
  fault-red: "#ee6a5f"
  ok-green: "#6fbf95"
  map-water: "#0c131b"
  map-node: "#5d6878"
  map-land-lo: "#19222d"
  map-land-hi: "#2b3542"
  map-belt: "#6b7484"
  map-pipe: "#3f86b0"
  map-rail: "#a08bd0"
  map-tube: "#3aa69b"
  map-power: "#c9b45a55"
  map-pole: "#c9b45a"
  map-storage: "#9a8466"
  map-producing: "#6fbf95"
  map-blocked: "#8fa8c8"
  map-idle: "#cfc9bc"
  map-paused: "#7d8ccf"
  map-off: "#4d5766"
typography:
  display:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontSize: "48px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 62"
  headline:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.03em"
    fontVariation: "'wdth' 62"
  title:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.15
    fontVariation: "'wdth' 75"
  body:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
    fontVariation: "'wdth' 100"
  label:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.12em"
    fontVariation: "'wdth' 80"
  numeral:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    fontFeature: "'tnum', 'lnum'"
    fontVariation: "'wdth' 75"
  mark:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontWeight: 800
    fontVariation: "'wdth' 75"
  button:
    fontFamily: "Archivo, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.02em"
    fontVariation: "'wdth' 85"
rounded:
  none: "0px"
spacing:
  hair: "2px"
  xs: "6px"
  sm: "12px"
  md: "16px"
  lg: "24px"
components:
  button:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.paper}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: "8px 12px"
    height: "32px"
  button-pressed:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
  button-text:
    textColor: "{colors.paper}"
    padding: "4px 6px"
    height: "24px"
  sheet:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.paper}"
    rounded: "{rounded.none}"
    padding: "22px 24px 28px"
  entry:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.none}"
    padding: "12px 18px 14px"
    width: "330px"
  section-head:
    textColor: "{colors.muted}"
    typography: "{typography.label}"
  reference-mark:
    textColor: "{colors.signal-amber}"
    typography: "{typography.mark}"
---

# Design System: Satisfactory Companion

<!-- impeccable:design-map -->
Name: Satisfactory Companion
Colors: primary: paper #e8e4da; secondary: signal-amber #f0a73a; tertiary: fault-red #ee6a5f; neutral: ink #10151c; tertiary: ok-green #6fbf95; neutral: sheet #10151cf0; neutral: rule #2c3644 (+18 more in the sidecar)
Fonts: Archivo (display, headline, title, body, label, numeral, mark, button)
Spacing: hair 2px, xs 6px, sm 12px, md 16px, lg 24px
Radius: none 0px
North Star: "The Working Timetable"
Rules:
- The One Signal Rule. Amber means "needs attention" and nothing else.
- The Red Is Power Rule. Fault red is reserved for no power and derailed.
- The Paper Accent Rule. Selection and the player are marked in paper white, not a hue.
- The Tabular Figures Rule. Every number is set in tabular lining figures at condensed width, right-aligned in a fixed column, so changing values never shift the layout.
- The Width Axis Rule. Hierarchy comes from Archivo's width axis and weight; never introduce a second family.
- The Flat Sheet Rule. Sheets are paper on a table: border and translucency only, never box-shadow or blur.
Don't:
- Don't use amber for anything except "needs attention".
- Don't use red for anything except no power and derailed.
- Don't colour map features by category (no per-resource hues); amber and red on the map are marks and faults only.
- Don't add cards, KPI tiles, rounded corners, shadows or gradients.
- Don't add a second typeface or a hue accent for selection.
- Don't let a changing value move a column.
Do:
- Do give every exception a reference mark († power, ○ idle, § trains, ¶ storage just filled, * supply) and put the same mark on the sheet and the map.
- Do read canvas inks from the CSS tokens so both themes stay in sync.
- Do set numbers in tabular lining figures, condensed, right-aligned in a fixed column.
- Do give every map state a distinct shape so it reads without hue.
- Do separate with rules, not boxes: 1px row rules, 2px paper under mastheads.
Map: public/sheet.css
Full: .impeccable/design-full.md (read a section when you need its detail)
