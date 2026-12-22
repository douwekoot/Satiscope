# 3D view of the Map

The Map toolbar has a 2D/3D switch (`sc-map-3d`). 3D shows the Predicted speed prediction with machines and belts at their real heights. It is hidden for friends on the share port.

## Code

- `web/src/map/View3D.jsx`: three.js scene, one instanced mesh per building kind, picking, labels.
- `web/src/map/buildings3d.js`: pure. Hand-built fallback shapes for 9 kinds, state colours, belt segments.
- `/api/flow` carries `cls`, `z` (m) and `yaw` (rad) on machines, and `z` per point on belts.

## Game models

The game's own models are never in the repo. `npm run buildings:extract` (needs the .NET 10 SDK) reads the installed game's Paks with `tools/building-export` and writes `.glb` files and `index.json` to `%APPDATA%/Satiscope/assets/models`. The companion serves them at `/assets/models/`. Without them the view uses the fallback shapes.

Use `-- --list` to list buildings and `-- --dump Build_ConstructorMk1` to diagnose one.

## Looks and speed

Models are drawn mid grey with a light tint of the state colour. Below 1.2 px per metre a model is drawn as its bounding box, and clicks always hit the box, never the triangles.

## Facing check

Exported models keep Unreal's axes, so their front is +X and they turn by minus the yaw. The hand-built shapes face +Z. To check the turn against the save, open the Map in 3D and run `__view3d.ports()` in the console. It lists, per building class, the mean angle of the belt ends that leave (`out`) and arrive (`in`) in the machine's own frame. `in` and `out` sit on opposite sides, so `opposite` is true. The angle depends on the machine: about 0 and 180 for a front output and a back input, and about -90 and +90 for the long machines (smelter, constructor, assembler), which take and give at their ends along Unreal's Y.

The turn is proven by `test/buildings3d.test.js`: an off-centre point of a model, taken through the exporter's swap of y and z and placed with minus the yaw, lands where Unreal puts it, not mirrored and not half a turn off. What the test cannot show is whether the game's mesh itself is drawn on the side the belts use; that needs a look beside the game.

## Not verified

The exporter has not run against real game files. Whether the models face the way `ports()` says belts leave. The sign of the yaw turn has only been reasoned out, not seen on a real model.
