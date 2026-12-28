# Licences and game art

Checked on 2026-12-24. This is a reading of the licence texts, not legal advice.

## Libraries

No library that ships conflicts with releasing Satiscope under MIT.

| What ships                                | Licences                               | Notice                                        |
|-------------------------------------------|----------------------------------------|-----------------------------------------------|
| npm libraries, in the app and the web build | MIT, one MIT and Zlib                  | `THIRD-PARTY-NOTICES.txt`                     |
| Roboto and Roboto Flex                    | SIL OFL 1.1                            | `THIRD-PARTY-NOTICES.txt`, `site/fonts/OFL.txt` |
| Roboto and Roboto Flex in the installer (cut to Latin and renamed, `build/installer/fonts/`) | SIL OFL 1.1 | `THIRD-PARTY-NOTICES.txt` |
| Archivo (tips and 3D model pages)         | SIL OFL 1.1                            | `public/fonts/OFL.txt`                        |
| Electron, Chromium, Node.js, FFmpeg       | MIT, BSD, LGPL 2.1 and others          | Added by electron-builder next to the exe     |
| Model extractor (.NET)                    | MIT, Apache 2.0, BSD 2-Clause          | Written by `scripts/build-extractor.js`       |

- The save parser `@etothepii/satisfactory-file-parser` is MIT (`LICENCE.md` in the package).
- ImageSharp (Six Labors Split License) does not ship. The model extractor leaves it out, because it is not needed and
  the versions without known vulnerabilities ask for a licence key to build.
- `tools/map-extract` is not shipped.
- OodleSharp does not ship. CUE4Parse depends on it and it is published as MIT, but it carries the internal names of
  Epic's Oodle source, such as `newLZ_decode_chunk_phase1` in `newlz.cpp`. `tools/oodle-shim` takes its place.
- No Oodle code ships. On first use the extractor downloads a build of Epic's library from
  [OodleUE](https://github.com/WorkingRobot/OodleUE) onto the user's PC and loads only that exact file
  (`tools/shared/OodleNative.cs`). OodleUE is unofficial and says that using its files accepts the Unreal Engine EULA.
  Douwe chose this on 2026-12-24.
- `site/count.js` is GoatCounter's visit counter, ISC. It is on the website only and does not ship in the app.
- No npm or NuGet dependency is GPL. Whether any source was copied from a GPL tool can't be checked by machine.
- The launch video's music, `scripts/video/music/scaling-up.ogg`, is Scaling Up by Ruskerdax, CC0. It is in the repository but does not
  ship in the app.
- Run `node scripts/third-party-notices.js` after adding or updating a library.

Open:

- `web/error.gif` is a frame from GTA V. It ships in the app and is in the repository, and MIT does not cover it.

## Game art

No fan content policy from Coffee Stain was found. These pages have none:
[coffeestain.com](https://coffeestain.com/), [satisfactorygame.com](https://www.satisfactorygame.com/) and its
[press page](https://www.satisfactorygame.com/press). So there is no published permission and no published ban for a
free fan tool. Not read: the terms inside the press kit download, and the game's own EULA.

| Where                  | Game art                                                                       | Position                                          |
|------------------------|--------------------------------------------------------------------------------|---------------------------------------------------|
| Repository and installer | None, except the world map inside one website screenshot                     | Same as `site/` below                             |
| App on a user's PC     | Map and icons downloaded from the wiki, map, icons and models read from the game | Stays on the user's PC                            |
| `site/`                  | The Map screenshot shows the wiki's world map. The game is named.              | Published with the art. No permission found       |
| `images/`                | No game art in the screenshots.                                                | Fine                                              |
| Demo site              | Wiki map and icons, and 3D models if built on a PC that has them               | Published with the art. No permission found |

- The wiki says Coffee Stain holds the copyright on
  [its game images](https://satisfactory.wiki.gg/wiki/Template:Copyright_first-party) and relies on fair use for its
  own articles. Its [CC BY-NC-SA licence](https://satisfactory.wiki.gg/wiki/Satisfactory_Wiki:Copyrights) covers only
  what the wiki may license, so it does not pass on any right to the game art.
- The community's modding documentation says extracted game assets
  [should not be redistributed without permission](https://docs.ficsit.app/satisfactory-modding/latest/Development/ExtractGameFiles.html).
  It is not Coffee Stain's statement.
- Douwe asked on 2026-12-24 for the world map in the website's Map screenshot.
- Douwe decided on 2026-12-24 that the demo site is published as it is, with the map and icons. Coffee Stain may ask
  for it to be taken down.
- The "not affiliated with Coffee Stain Studios" line is in the README and on the website (footer). It is not on the
  Settings page: removed on 2026-12-25 (3c2d4bd).
