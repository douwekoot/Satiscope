# 3D view of the Map

The Map toolbar has a 2D/3D switch (`sc-map-3d`). 3D shows the Predicted speed prediction with machines and belts at their real heights. It is hidden for friends on the share port.

## Code

- `web/src/map/View3D.jsx`: three.js scene, one instanced mesh per building kind, picking, labels.
- `web/src/map/buildings3d.js`: pure. Hand-built fallback shapes for 9 kinds, state colours, belt segments.
- `/api/flow` carries `cls`, `z` (m) and `yaw` (rad) on machines, and `z` per point on belts.

## Game models

The game's own models are never in the repo. `npm run buildings:extract` (needs the .NET 10 SDK) reads the installed game's Paks with `tools/building-export` and writes `.glb` files and `index.json` to `%APPDATA%/Satiscope/assets/models`. The companion serves them at `/assets/models/`. Without them the view uses the fallback shapes.

Use `-- --list` to list buildings and `-- --dump Build_ConstructorMk1` to diagnose one.

## Not verified

The exporter has not run against real game files. The front axis (`FRONT` in `View3D.jsx`) and the model units (a model larger than 100 units is treated as centimetres) are assumptions. Check them with a screenshot after the first extraction.
