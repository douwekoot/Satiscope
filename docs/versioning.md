# Version numbering

How Satiscope's version numbers work: the stored form (SemVer), the short display form the app shows, when each number
goes up, and the demo's fake update.

## Stored form and display form

The stored form is SemVer. It lives in `package.json`, in release tags and in the updater, which compares SemVer.

The display form is the short name people see: the sidebar update button (`Update to …`), release titles and docs.

| Stored (SemVer) | Display  | Stage                    |
|-----------------|----------|--------------------------|
| `0.1.0-alpha.2` | `0.1-a2` | Alpha, private testers   |
| `0.1.0-beta.1`  | `0.1-b1` | Beta, public             |
| `0.1.0`         | `0.1`    | Stable                   |
| `0.1.1`         | `0.1.1`  | Patch on the stable line |
| `0.1.2`         | `0.1.2`  | Patch on the stable line |
| `0.2.0-alpha.1` | `0.2-a1` | Next line, alpha         |
| `1.0.0`         | `1.0`    | Stable                   |

Mapping rules (display ← SemVer):

- `x.y.0-alpha.N` → `x.y-aN`
- `x.y.0-beta.N` → `x.y-bN`
- `x.y.0` → `x.y`
- `x.y.Z` (Z ≥ 1) → `x.y.Z`

The mapping lives in one place in the app: `displayVersion` in `web/src/App.jsx`. Keep it in step with this table.

Tags use the stored form with a `v` prefix: `v0.1.0-alpha.2`. The existing `v0.1.0-alpha.1` already follows this.

## Stages

- **Alpha** (`a`): early and least tested. Offered only to people who choose **Betas and alphas**.
- **Beta** (`b`): nearly done. Offered only to people who opt in to early versions.
- **Stable**: the full release, no suffix.

**Settings > Updates > Opt in to early versions** decides what the updater offers (`updates.channel`):

| Choice               | `channel` | Offers                  |
|----------------------|-----------|-------------------------|
| Off                  | `stable`  | Full releases           |
| **Betas**            | `beta`    | Betas and full releases |
| **Betas and alphas** | `alpha`   | Everything              |

- Without a choice, the channel is the stage you run. So a full release gets full releases only, and a beta you
  installed yourself keeps getting betas.
- The updater never goes back to an older version. Turn the switch off on a beta and it stays until a newer full release.
- 1.0.0 and older don't have the setting. They offer the stage you run or a steadier one.
- A release with a plain number that is marked pre-release on GitHub counts as a beta.
- Every stage gets the same checksum and signer checks. Once the app is signed, alphas and betas must be signed too.

## Version lines

- A line is `x.y`. Stable `0.1` ships, then the next line starts at `0.2-a1` (or `0.1.1` for a patch on `0.1`).
- Patches on a shipped stable line are `x.y.Z` and show in full.
- A line starts at alpha 1 and resets its counter for beta: `0.1-a4` moves to public beta as `0.1-b1`.

Example: stable `0.1.2` is current. `0.1.3-alpha.4` is ready for public beta, so it becomes `0.1.3-beta.1`, shown as
`0.1.3-b1`. Its stable release is `0.1.3`, shown as `0.1.3`.

## When each number goes up

- **Alpha (`-alpha.N`)**: +1 for each alpha release that is published (a GitHub Release, tagged). Dev commits do not
  bump it.
- **Beta (`-beta.N`)**: starts at 1 when an alpha is ready for public beta. Each later public beta is +1.
- **Stable**: released when the last beta is ready for everyone.
- **Patch (`Z`)**: +1 for each fix released on a shipped stable line.

## Who bumps, and when

- Only on a release. Merges to `dev` keep the number in `package.json` as it is.
- The person cutting the release sets the number in `package.json` in the release commit, then tags it.

## Dev and testing builds

- Between releases, a build carries the last released number plus a build tag: `0.1.0-alpha.2+dev.<short sha>`.
- The build tag is SemVer build metadata. The updater ignores it, so a dev build never counts as a newer release.
- The sidebar button never shows the build tag.

## Release builds on GitHub

`.github/workflows/release.yml` builds the installer on GitHub. It never publishes a release.

- Push a `v<version>` tag that matches `package.json`. The workflow makes a draft release with the installer and its
  `.sha256`, with a build attestation (SECURITY.md). Its text is `docs/release-notes/<version>.md`, written to
  `docs/release-notes/TEMPLATE.md` before tagging. You press Publish. The updater does not see drafts.
- A push to `dev` or `main` that changes the packaging builds a `+dev.<sha>` test installer. It is kept 7 days as a build
  artifact.

## Demo fake update

- `--demo-update` offers the next alpha after the running version: `0.1.0-alpha.1` offers `0.1.0-alpha.2`, shown as
  `0.1-a2`.
- The number is fixed, not clock-based, so it does not change on reload. `nextAlpha` in `src/updater.js` does this.

## Roadmap

- The public launch was `1.0`, on 2026-12-25, straight after `0.1-a2`. It holds Solo, Multiplayer and Server.
- Solo, Multiplayer and Server are product stages, tracked in the docs, not in the version.

## Open points

- The Windows installer's version resource maps the stage to the fourth number (`scripts/build-installer.js`). Check it
  still fits the stored form.
