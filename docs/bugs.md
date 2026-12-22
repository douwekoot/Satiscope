# Bugs

One list for every bug found while playing or testing. Douwe and agents add to it. Newest first.

Format: `- date | area | what | status`. Status is `open`, `fixing`, `fixed <commit>` or `wontfix`.

- 2026-12-22 | Saves | On/off settings always read as off (parser bug), so closed power switches showed as open and paused machines were missed | fixed 5955385
- 2026-12-22 | Autostart | The watcher asked FRM for data every 15 s beside the companion | fixed, not yet tried on Windows
- 2026-12-22 | Desktop app | Quit Satiscope completely also closed other Node and Electron programs | fixed, not yet tried on Windows
- 2026-12-22 | Areas | Work data moved to another factory when one outgrew the other | fixed, not yet tried on Windows
- 2026-12-22 | Work board | Edits lost on a world switch, a stale page or a friend's save at the same moment | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | Switching sharing off left the tunnel running and links dead | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | A tunnel that failed to start showed no error | fixed, not yet tried on Windows
- 2026-12-22 | Live data | First data after a world switch carried the old world's name | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | One dropped request showed friends Sharing stopped until Try again | fixed, not yet tried on Windows
- 2026-12-14 | Example | Replace this line with the first real bug | open
