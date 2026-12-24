# Website

`satiscope.app` serves `site/`, one static page on GitHub Pages, and the demo at `/demo/`. Nothing goes online before public launch.

Done (2026-12-24): domain registered at Name.com through the GitHub Student Developer Pack, added and verified in the
GitHub account's Pages settings.

The free year ends in December 2027. Renewal is about $27 a year.

## At launch

In order:

1. Make the repo public (see the launch items in `docs/roadmap.md`). Until then, Pages needs GitHub Pro.
2. Check the game art points in [`licences.md`](licences.md), for the demo site above all.
3. In `site/index.html`: retake the screenshots, update the version and date, and check the GitHub links.
4. Get `site/` and `.github/workflows/site.yml` onto `dev`, the default branch. The workflow builds the demo itself.
5. Repo Settings > Pages: set Source to GitHub Actions.
6. Actions > Website > Run workflow.
7. Repo Settings > Pages: set Custom domain to `satiscope.app` and save. Do this before step 8.
8. At Name.com, DNS records for `satiscope.app` (remove the default parking records):
   - four `A` records on the bare domain: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` on `www` to `douwekoot.github.io`
9. When the certificate is ready (up to 24 hours), tick Enforce HTTPS. GitHub issues and renews it; no bought
   certificate is needed.
