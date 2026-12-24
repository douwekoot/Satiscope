# Launch video

About 55 seconds, 1920 x 1080, with music and sound effects, for the README. It shows the real app on the demo data. The opening, the closing and the
headings come from the website (`site/index.html`), so film it again after the website changes.

## Filming

```sh
npm run demo:site                    # the app it films
npm run video                        # all scenes, about 2.5 minutes, into dist/video/satiscope.mp4
npm run video -- --only Map,Doctor   # some scenes again, joined with the others
npm run video -- --stills --fps 12   # pictures only, about 20 seconds
npm run video -- --sound             # only the music and sound effects, under the same pictures
```

It needs ffmpeg on the PATH and Playwright's Chromium. The result is not committed, because the Map scene shows the game's world map.

## Scenes

The scenes are in `scripts/video/scenes.js`, in order. To add one, add an entry with a name, a heading, a page and what the
camera and mouse do. The names in the strip follow by themselves, so film all scenes after adding, renaming or moving one.

Headings that are on the website stay word for word the same. "Plan a rebuild" and "satiscope.app" are the only texts that are not on it.

## Game models

The Rebuild scene shows the machine models from your own game when they are in `%APPDATA%/Satiscope/assets/models` while `npm run demo:site`
runs. Without them it shows the drawn shapes. On another machine, put the models in `<folder>/Satiscope/assets/models` and set `APPDATA` to
that folder. The models are game art: never commit them. The last film (2026-12-24) has them.

## Sound

The music is Scaling Up by Ruskerdax, in `scripts/video/music/`. It is
[CC0](https://opengameart.org/content/scaling-up), so it may be used and committed. The musician asks for a credit and to be told where the
track appears: put "Music: Scaling Up by Ruskerdax" under the video in the README.

`scripts/video/sound.js` puts the track under the picture, so its new part starts on the first cut. Every scene is a whole number of half
bars long, so each cut falls on a beat. For another track, change `TRACK` and `BEAT` there and film all scenes again. The effects are computed
in the same file and follow what happens in the scene: clicks, zooming, the tripped fuse, the tiles and the train. `EFFECTS` sets how loud
they are.

## In the README

GitHub plays a video in a README only when the file was uploaded through its editor. Edit `README.md` on github.com and drag the file into the
text. The limit is 10 MB on a free account. If the file is larger, raise `-crf` for `silent.mp4` in `scripts/video/record.js`.
