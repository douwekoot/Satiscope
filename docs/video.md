# Launch video

About 50 seconds, 1920 x 1080, no sound, for the README. It shows the real app on the demo data. The opening, the closing and the
headings come from the website (`site/index.html`), so film it again after the website changes.

## Filming

```sh
npm run demo:site                    # the app it films
npm run video                        # all scenes, about 2.5 minutes, into dist/video/satiscope.mp4
npm run video -- --only Map,Doctor   # some scenes again, joined with the others
npm run video -- --stills --fps 12   # pictures only, about 20 seconds
```

It needs ffmpeg on the PATH and Playwright's Chromium. The result is not committed, because the Map scene shows the game's world map.

## Scenes

The scenes are in `scripts/video/scenes.js`, in order. To add one, add an entry with a name, a heading, a page and what the
camera and mouse do. The names in the strip follow by themselves, so film all scenes after adding, renaming or moving one.

Headings that are on the website stay word for word the same. "Plan a rebuild" and "satiscope.app" are the only texts that are not on it.

## In the README

GitHub plays a video in a README only when the file was uploaded through its editor. Edit `README.md` on github.com and drag the file into the
text. The limit is 10 MB on a free account. If the file is larger, raise `-crf` in the last step of `scripts/video/record.js`.
