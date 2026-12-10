---
version: 1
slug: "public-map-html"
primary_target: "public/map.html"
related_targets: ["public/tips.html"]
---

> Legacy: this brief describes the shipped amber, Archivo, Working Timetable map. The target design is in DESIGN.md and
> docs/design-language.md. Rewrite this brief when the map is migrated.

# Surface: factory map (/) and tips page (/tips)

Mode: Operate. Audience: the player, glancing from the game to a second monitor mid-play. First glance must give factory
health (power headroom, machines by state, shortages), then the map. Avoid: busy/noisy, generic dashboard; keep info
density (counts, per-type filters).

## Direction contract

THESIS: Factory health set like a railway working timetable: ruled columns, tabular figures, and reference marks for
exceptions. Refuses the KPI-card-row-plus-sidebar game map.

OWN-WORLD: Blue-black ink ground (#10151c), warm paper-white type, hairline rules in slate. Condensed Archivo with
tabular figures carries every number. One colour, signal amber, means "needs attention" and nothing else; red is
reserved for no power/derailed. The accent (paper white ring) marks only selection and the player. Exceptions carry
reference marks († ‡ § ¶) on the sheet AND on the map; shape, not hue, makes problems findable.

STORY: The player glances over, reads power headroom and the counts of machines down in one second, sees marked
exceptions, matches a mark to its spot on the map, clicks for details, and goes back to the game.

FIRST VIEWPORT: Map full-bleed. A 404px left timetable sheet floats over it: masthead (world name, live/save/offline
status, time), Power (large condensed figure + headroom bar with peak tick), Machines table by state with counts and
marks, Short supply table (per min), Notes (tips as marked footnotes). Top right: Fit, Player, Layers buttons; the
Layers sheet (layers + machine types) opens as a second ruled sheet on the right. Details for a clicked object appear as
a ruled entry at bottom right.

FORM: Working Timetable, candidate 6 of 7 on the ordered grounded list; seed:5fd6c4c37a83f2b2. Raises: columns never
move, only values change (split-flap); one colour for one job (terminal wayfinding); map owns the viewport (vertical
feed); one shared column grid (Crouwel); accent only on selection and player (monochrome).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and
every shipping raster carrying its provenance
