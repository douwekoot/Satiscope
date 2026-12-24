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

GitHub Pages allows one custom domain per repository, so the docs need a second, small public repository.

1. Create the public repository `douwekoot/satiscope-docs` with the workflow below as `.github/workflows/docs.yml`.
2. Its Settings > Pages: set Source to GitHub Actions. Run the workflow.
3. Set Custom domain to `docs.satiscope.app`. Then add a `CNAME` on `docs` to `douwekoot.github.io` at Name.com.
4. Tick Enforce HTTPS once the certificate is ready.

The workflow reads the docs from the public Satiscope repository every night, so nobody has to copy them.

```yaml
name: Docs
on:
  workflow_dispatch:
  schedule:
    - cron: '17 3 * * *'
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
jobs:
  deploy:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url }}
    steps:
      - uses: actions/checkout@v5
        with:
          repository: douwekoot/Satiscope
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - run: npm ci --ignore-scripts
      - run: npm run docs:site
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist/docs-site
      - id: deploy
        uses: actions/deploy-pages@v4
```
