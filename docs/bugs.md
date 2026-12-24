# Bugs

One list for every bug found while playing or testing. Douwe and agents add to it. Newest first.

Format: `- date | area | what | status`. Status is `open`, `fixing`, `fixed <commit>` or `wontfix`.

- 2026-12-24 | Installer | Uninstalling left a running Satiscope and its watcher behind | fixed in the 2026-12-24 review
- 2026-12-24 | 3D map | A model extractor that hung was never stopped | fixed in the 2026-12-24 review
- 2026-12-24 | Dedicated server | Deleting an old save on the server could also lose the copy on this PC, because rotation removed it first | fixed in the 2026-12-24 review
- 2026-12-24 | Map | Renaming an area you drew crashed the Map page | fixed in the 2026-12-24 review
- 2026-12-24 | Map | Trains read from a save were marked as stopped instead of parked | fixed in the 2026-12-24 review
- 2026-12-24 | Map | Show on map with no trains moved the map to nowhere | fixed in the 2026-12-24 review
- 2026-12-24 | 3D map | Every poll left materials and shapes in graphics memory | fixed in the 2026-12-24 review
- 2026-12-24 | Sharing | A visitor that opened the event stream and stopped reading filled the companion's memory | fixed in the 2026-12-24 review
- 2026-12-24 | Sharing | Visitors without a friend link got plugin alerts and tips, and friends got the dedicated server's alerts | fixed in the 2026-12-24 review
- 2026-12-24 | Sharing | Editing the Work board of another world told friends that world's name | fixed in the 2026-12-24 review
- 2026-12-24 | Multiplayer | A failed player request raised false left and joined alerts | fixed in the 2026-12-24 review
- 2026-12-24 | Dedicated server | Live data from a server that hangs held up its status for minutes | fixed in the 2026-12-24 review
- 2026-12-24 | Dedicated server | Snooze on the Server page also hid later outages | fixed in the 2026-12-24 review
- 2026-12-24 | Worlds | Deleting a world's data kept its Work tasks and play times | fixed in the 2026-12-24 review
- 2026-12-24 | History | Deleting a world could delete the item history of every world, if the history copy had failed | fixed in the 2026-12-24 review
- 2026-12-24 | Save repair | A repair cut short could leave a half-written save in the game's folder | fixed in the 2026-12-24 review
- 2026-12-22 | Resources | A container counted as full at about one full stack (demo: 17 instead of 13) | fixed with the 2026-12-22 redesign
- 2026-12-22 | Overview | The window of a factory without power said "No problems in this factory" | fixed with the 2026-12-22 redesign
- 2026-12-22 | Doctor | By factory showed a factory without power as idle | fixed with the 2026-12-22 redesign
- 2026-12-22 | AWESOME Sink | The chart's end label ran off the card | fixed with the 2026-12-22 redesign
- 2026-12-22 | Map | The missing world map warning told users to run an npm command | fixed with the 2026-12-22 redesign
- 2026-12-22 | Saves | On/off settings always read as off (parser bug), so closed power switches showed as open and paused machines were missed | fixed 5955385
- 2026-12-22 | Autostart | The watcher asked FRM for data every 15 s beside the companion | fixed, not yet tried on Windows
- 2026-12-22 | Desktop app | Quit Satiscope completely also closed other Node and Electron programs | fixed, not yet tried on Windows
- 2026-12-22 | Areas | Work data moved to another factory when one outgrew the other | fixed, not yet tried on Windows
- 2026-12-22 | Work board | Edits lost on a world switch, a stale page or a friend's save at the same moment | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | Switching sharing off left the tunnel running and links dead | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | A tunnel that failed to start showed no error | fixed, not yet tried on Windows
- 2026-12-22 | Live data | First data after a world switch carried the old world's name | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | One dropped request showed friends Sharing stopped until Try again | fixed, not yet tried on Windows
