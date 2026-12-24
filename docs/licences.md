# Licences and game art

Checked on 2026-12-24. This is a reading of the licence texts, not legal advice.

## Libraries

No library that ships conflicts with releasing Satiscope under MIT.

| What ships                                | Licences                               | Notice                                        |
|-------------------------------------------|----------------------------------------|-----------------------------------------------|
| npm libraries, in the app and the web build | MIT, one MIT and Zlib                  | `THIRD-PARTY-NOTICES.txt`                     |
| Roboto and Roboto Flex                    | SIL OFL 1.1                            | `THIRD-PARTY-NOTICES.txt`, `site/fonts/OFL.txt` |
| Archivo (old map page)                    | SIL OFL 1.1                            | `public/fonts/OFL.txt`                        |
| Electron, Chromium, Node.js, FFmpeg       | MIT, BSD, LGPL 2.1 and others          | Added by electron-builder next to the exe     |
| Model extractor (.NET)                    | MIT, Apache 2.0, BSD 2-Clause          | Written by `scripts/build-extractor.js`       |

- The save parser `@etothepii/satisfactory-file-parser` is MIT (`LICENCE.md` in the package).
- ImageSharp (Six Labors Split License) does not ship. The model extractor leaves it out, because it is not needed and
  the versions without known vulnerabilities ask for a licence key to build.
- `tools/map-extract` is not shipped.
- No npm or NuGet dependency is GPL. Whether any source was copied from a GPL tool can't be checked by machine.
- Run `node scripts/third-party-notices.js` after adding or updating a library.

Open:

- The extractor contains [OodleSharp](https://github.com/NotOfficer/OodleSharp), published as MIT and described as a
  C# port of the Oodle compression library. Oodle itself is a commercial product. The package does not say how the port
  was made, so its MIT label may not hold.
- `web/error.gif` is a frame from GTA V. It ships in the app and is in the repository, and MIT does not cover it.

## Game art

No fan content policy from Coffee Stain was found. These pages have none:
[coffeestain.com](https://coffeestain.com/), [satisfactorygame.com](https://www.satisfactorygame.com/) and its
[press page](https://www.satisfactorygame.com/press). So there is no published permission and no published ban for a
free fan tool. Not read: the terms inside the press kit download, and the game's own EULA.

| Where                  | Game art                                                                       | Position                                          |
|------------------------|--------------------------------------------------------------------------------|---------------------------------------------------|
| Repository and installer | None                                                                         | Fine                                              |
| App on a user's PC     | Map and icons downloaded from the wiki, map, icons and models read from the game | Stays on the user's PC                            |
| `site/` and `images/`  | No game art in the screenshots. The game is named.                             | Fine with the "not affiliated" line               |
| Demo site              | Wiki map and icons, and 3D models if built on a PC that has them               | Publishes Coffee Stain's art. No permission found |

- The wiki says Coffee Stain holds the copyright on
  [its game images](https://satisfactory.wiki.gg/wiki/Template:Copyright_first-party) and relies on fair use for its
  own articles. Its [CC BY-NC-SA licence](https://satisfactory.wiki.gg/wiki/Satisfactory_Wiki:Copyrights) covers only
  what the wiki may license, so it does not pass on any right to the game art.
- The community's modding documentation says extracted game assets
  [should not be redistributed without permission](https://docs.ficsit.app/satisfactory-modding/latest/Development/ExtractGameFiles.html).
  It is not Coffee Stain's statement.
- Before the demo goes online, ask Coffee Stain at `support@coffeestain.se`, the address on the press page. Without a
  yes, publish it without the map, icons and models.
- The "not affiliated with Coffee Stain Studios" line is in the README, on the website and on the Settings page of the
  app and the demo.
