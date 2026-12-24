# Website

`satiscope.app` serves `site/`, one static page on GitHub Pages, and the demo at `/demo/`. `docs.satiscope.app` serves the
user guide and the sharing guide. Nothing goes online before public launch.

- `npm run docs:site` builds the docs into `dist/docs-site` from `docs/user-guide.md` and `docs/sharing.md`. The layout is
  in `docs-site/`. Add a page in `PAGES` in `scripts/build-docs-site.js`.
- The Download buttons open `releases/latest/download/Satiscope-Setup.exe`. The release workflow adds that file to every
  release, and GitHub only counts full releases, not alphas and betas. **Without a full release the buttons give a 404.**
- `site/img/link-preview.png` (1200 x 630) is the picture Discord and others show for a link. It repeats the headline and
  logo, so make it again when those change.

Done (2026-12-24): domain registered at Name.com through the GitHub Student Developer Pack, added and verified in the
GitHub account's Pages settings.

The free year ends in December 2027. Renewal is about $27 a year.

## At launch

In order:

1. Make the repo public (see the launch items in `docs/roadmap.md`). Until then, Pages needs GitHub Pro.
2. Check the game art points in [`licences.md`](licences.md), for the demo site above all.
3. In `site/index.html`: retake the screenshots if the app changed, check the links, and remove the SmartScreen line if the
   installer is signed. Publish a full release first, for the Download buttons.
4. Get `site/` and `.github/workflows/site.yml` onto `dev`, the default branch. The workflow builds the demo itself.
5. Repo Settings > Pages: set Source to GitHub Actions.
6. Actions > Website > Run workflow.
7. Repo Settings > Pages: set Custom domain to `satiscope.app` and save. Do this before step 8.
8. At Name.com, DNS records for `satiscope.app` (remove the default parking records):
   - four `A` records on the bare domain: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` on `www` to `douwekoot.github.io`
9. When the certificate is ready (up to 24 hours), tick Enforce HTTPS. GitHub issues and renews it; no bought
   certificate is needed.

## Docs site at launch

GitHub Pages allows one custom domain per repository, so the docs have a second, small public repository.

The repository [`douwekoot/satiscope-docs`](https://github.com/douwekoot/satiscope-docs) exists and is public since 2026-12-24.
It holds a readme, the licence and `.github/workflows/docs.yml`, which checks out this repository and runs `npm run docs:site`.
The workflow runs only by hand and fails until this repository is public.

1. In satiscope-docs, Settings > Pages: set Source to GitHub Actions. Run the Docs workflow.
2. Set Custom domain to `docs.satiscope.app`. Then add a `CNAME` on `docs` to `douwekoot.github.io` at Name.com.
3. Tick Enforce HTTPS once the certificate is ready.
4. Add a nightly run to the workflow (`schedule`, cron `17 3 * * *`), so changed docs go online by themselves.
