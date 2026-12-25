# 3D view of the Map

The Map toolbar has a 2D/3D switch (`sc-map-3d`). 3D shows the Predicted speed prediction with machines and belts at their real heights. It is hidden for friends on the share port.

## Code

- `web/src/map/View3D.jsx`: three.js scene, one instanced mesh per building kind, picking, labels. A right-drag turns round what is in the middle of the view, slower the further you are zoomed in (`turnSpeed`).
- `web/src/map/models.js`: loads the game models and builds the fallback shapes. The Rebuild page's layout (`web/src/rebuild3d.jsx`) uses it too.
- `web/src/map/buildings3d.js`: pure. Hand-built fallback shapes for 9 kinds, state colours, belt segments.
- `/api/flow` carries `cls`, `z` (m) and `yaw` (rad) on machines, and `z` per point on belts.

## Game models

The game's own models are never in the repo or the installer. They are taken from the user's own game.

- The game's files are Oodle compressed. The extractor downloads the library on first use (about 5 MB, pinned version and hash) and keeps `%APPDATA%/Satiscope/oodle/oodle-data-shared.dll`. If the download fails it exits with code 3 and the app tries again an hour later. See `docs/licences.md`.

- The installer ships `tools/building-export` as one self-contained exe in `resources/extractor`, with `THIRD-PARTY-LICENSES.txt`. `scripts/build-extractor.js` (`npm run extractor:build`, needs the .NET 10 SDK) publishes it into `build/extractor`; `app:installer` and `app:build` run it first. It is about 100 MB installed and adds about 31 MB to the installer.
- `src/gamemodels.js` runs it, from the companion and from the autostart watcher: 30 s after start, then every minute it checks. It runs only while the game is closed, at below-normal priority, and is stopped if the game starts or after 20 minutes (then it counts as failed). The result is swapped into `%APPDATA%/Satiscope/assets/models` when complete.
- `models/source.json` records the Paks files (names, sizes, times) and Satiscope's version. A change extracts again. A failure is recorded in `assets/models-failed.json` and not retried until one of those changes.
- With no game found, no extractor or a failed run, the view uses the fallback shapes.
- When the models are due while the game runs, a detached waiter process is started. It outlives the app, extracts once the game closes, and ends. So a Satiscope that is only open while playing gets the models too.

From source, `npm run buildings:extract` still exports by hand; `-- --list` lists buildings and `-- --dump Build_ConstructorMk1` diagnoses one.

## Looks and speed

The exported models have their triangles inside out (against their normals), so `faceOut` in `buildings3d.js` turns them around on loading.

Models are drawn mid grey with a light tint of the state colour. Below 1.2 px per metre a model is drawn as its bounding box, and clicks always hit the box, never the triangles.

## Facing check

Exported models keep Unreal's axes, so their front is +X and they turn by minus the yaw. The hand-built shapes face +Z. To check the turn against the save, open the Map in 3D and run `__view3d.ports()` in the console. It lists, per building class, the mean angle of the belt ends that leave (`out`) and arrive (`in`) in the machine's own frame. `in` and `out` sit on opposite sides, so `opposite` is true. The angle depends on the machine: about 0 and 180 for a front output and a back input, and about -90 and +90 for the long machines (smelter, constructor, assembler), which take and give at their ends along Unreal's Y.

The turn is proven by `test/buildings3d.test.js`: an off-centre point of a model, taken through the exporter's swap of y and z and placed with minus the yaw, lands where Unreal puts it, not mirrored and not half a turn off. What the test cannot show is whether the game's mesh itself is drawn on the side the belts use; that needs a look beside the game.

## On the Rebuild page

A planned machine has no turn of its own, so `planTurn` faces its output to the dashed line: the model's -Y end, or its front (+X) when the model only fits the plan on its side. This follows the angles above. Seen on the real models on 2026-12-24 (smelter, constructor, assembler). Whether the end at the dashed line is really the output needs a look beside the game.

## Not verified

The shipped exe and the background run have not run on Windows against the real game. Whether the models face the way `ports()` says belts leave. The sign of the yaw turn has only been reasoned out, not seen on a real model.
