# Version numbering

Short protocol for Satiscope's version numbers, release tags and the demo's fake update.

## The scheme

| Stage | Shown as | Stored in package.json and tags | Who gets it |
|---|---|---|---|
| Alpha | `0.1.0a2` | `0.1.0-alpha.2` | Private testers |
| Beta | `0.1.0b1` | `0.1.0-beta.1` | Public beta |
| Stable | `0.1.0` | `0.1.0` | Everyone |

- The display form (`0.1.0a2`) is for people: docs, release titles, the app's title.
- The stored form is valid SemVer: npm and electron-builder reject `0.1.0a2`. The updater compares the stored form. The conversion lives in one place.
- Tags use the stored form with a `v` prefix: `v0.1.0-alpha.2`. The existing `v0.1.0-alpha.1` already follows this.

## The version line

- The number before the stage (`0.1.0`) is the release line. Stable `0.1.2` is followed by the next line's alpha, `0.1.3a1`.
- Alpha is private. Beta is public. Stable is the full release.
- A new line starts when the stable release before it ships. Patch fixes to a shipped stable go out as `0.1.x` on the same line.

## When each number goes up

- **Alpha (`a`)**: +1 for each alpha release that is published (a GitHub Release, tagged). Dev commits do not bump it.
- **Beta (`b`)**: when an alpha is ready for public beta, the version moves to `<line>b1`. The beta counter resets to 1 for each line. Each later public beta build is `b2`, `b3`, and so on.
- **Stable**: when the last beta is ready for everyone, release `<line>` with no suffix.
- A stable release does not reset the line; the next line starts at `a1`.

Example: stable `0.1.2` is current. `0.1.3a4` is ready for public beta, so it becomes `0.1.3b1`. When it is ready for everyone, it is released as `0.1.3`.

## Who bumps, and when

- Only on a release. Merges to `dev` keep the number in package.json as it is.
- The person cutting the release sets the number in package.json in the release commit, then tags it.

## Dev and testing builds

- Between releases, a build shows the last released number plus a build tag: `0.1.0a2` (stored `0.1.0-alpha.2+dev.<short sha>`).
- The build tag is SemVer build metadata. The updater ignores it, so a dev build never counts as a newer release.
- `npm run testing` shows the same tag.

## Demo fake update

- `--demo-update` offers the next alpha after package.json (`0.1.0a3` while package.json is `0.1.0a2`, shown in the stored form too).
- The number is fixed, not clock-based, so it does not change on reload.

## Roadmap

- Solo is the first release line, `0.1.0`: alpha testing, then public beta `0.1.0b1`, then `0.1.0`.
- Multiplayer and Server are the next lines (`0.2.0`, `0.3.0`), unless Douwe decides otherwise.
- Public launch is `1.0.0` (a stable release after the lines are done).
- Solo, Multiplayer and Server are product stages, tracked in the docs, not in the version.

## Open points

- Solo line number and the Multiplayer/Server lines: to confirm with Douwe.
- The Windows installer's version resource maps the stage to the fourth number (`scripts/build-installer.js`); check it still fits the stored form.
