# Website

`satiscope.app` serves `site/` from GitHub Pages: the home page, the Releases page at `/releases`, and the demo at `/demo/`. `docs.satiscope.app` serves the
user guide and the pages linked from it. All are live since 2026-12-25.
Publishing a change needs Douwe's OK: run the Website workflow, which builds from `main`.

`/join/` passes friends on to a host's tunnel (`docs/sharing.md`). It loads nothing from other sites and must stay that way.

The demo keeps nothing between visits: a refresh clears what it saved in the browser (`web/demo/shim.js`).

- `npm run docs:site` builds the docs into `dist/docs-site` from the user pages in `docs/`. The layout is
  in `docs-site/`. Add a page in `GROUPS` in `scripts/build-docs-site.js`.
- `npm run website` builds the website without the demo into `dist/website`. `npm run website -- --serve` also shows it at
  `http://127.0.0.1:8141/`.
- The Releases page (`site/releases.html`, `.css`, `.js`) is made from the published GitHub releases, whose texts are the
  files in `docs/release-notes/`. `scripts/build-website.js` writes them into the page. The page asks GitHub again in the
  browser, so a new version shows before the next build. The workflow passes `GITHUB_TOKEN`, for GitHub's higher limit.
  Each full release is a band, orange for the latest and teal for older ones, with the pre-releases before it in columns
  below. The latest pre-release is purple. Versions like 1.2.1 get no picture.
- The docs link to `satiscope.app/releases`, so publish the website before the docs.
- `<!-- search: words -->` under a heading in those pages adds words the docs search also finds it by.
- `<!-- join page on -->` … `<!-- join page end -->` holds text back while `JOIN_PAGE` in `src/share.js` is null. `off` is
  for text it replaces, and `<!-- join page row -->` at the end of a table row does the same for that row. Publish the docs
  after the release that sets `JOIN_PAGE`, and the text appears by itself.
- The Download buttons open `releases/latest/download/Satiscope-Setup.exe`. The release workflow adds that file to every
  release, and GitHub only counts full releases, not alphas and betas. **Without a full release the buttons give a 404.**
- `site/img/link-preview.png` (1200 x 630) is the picture Discord and others show for a link. It repeats the headline and
  logo, so make it again when those change.

Done (2026-12-24): domain registered at Name.com through the GitHub Student Developer Pack, added and verified in the
GitHub account's Pages settings.

Done (2026-12-25): DNS records at Name.com. Four `A` records on `satiscope.app`, and a `CNAME` to `douwekoot.github.io`
on `www` and on `docs`.

The free year ends in December 2027. Renewal is about $27 a year.

## Launch steps

Done on 2026-12-25. Kept as a record:

1. Make the repo public (see the launch items in `docs/roadmap.md`). Until then, Pages needs GitHub Pro.
2. Check the game art points in [`licences.md`](licences.md), for the demo site above all.
3. In `site/index.html`: retake the screenshots if the app changed, check the links, and remove the SmartScreen line if the
   installer is signed. Publish a full release first, for the Download buttons.
4. Check that `site/` and `.github/workflows/site.yml` are on `main`, the default branch. The workflow builds the demo itself.
5. Repo Settings > Pages: set Source to GitHub Actions.
6. Actions > Website > Run workflow.
7. Repo Settings > Pages: set Custom domain to `satiscope.app` and save.
8. When the certificate is ready (up to 24 hours), tick Enforce HTTPS. GitHub issues and renews it; no bought
   certificate is needed.

## Docs site

GitHub Pages allows one custom domain per repository, so the docs have a second, small public repository.

The repository [`douwekoot/satiscope-docs`](https://github.com/douwekoot/satiscope-docs) exists and is public since 2026-12-24.
It holds a readme, the licence and `.github/workflows/docs.yml`, which checks out this repository and runs `npm run docs:site`.
The workflow runs only by hand. Steps 1 to 3 were done on 2026-12-25; step 4 is still open.

1. In satiscope-docs, Settings > Pages: set Source to GitHub Actions. Run the Docs workflow.
2. Set Custom domain to `docs.satiscope.app`.
3. Tick Enforce HTTPS once the certificate is ready.
4. Add a nightly run to the workflow (`schedule`, cron `17 3 * * *`), so changed docs go online by themselves.
