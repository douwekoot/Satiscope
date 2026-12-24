# Public launch

In order. Each step marked **Douwe** needs the owner. Nothing here has been done.

## Before going public

1. **Douwe:** revoke the ProvenMap key. It is still in git history. With the key revoked, history stays as it is.
2. **Douwe:** choose what to do about the personal email addresses on some commits.
3. **Douwe:** decide whether the old branches are deleted. Every branch becomes public with the repository.
4. **Douwe:** finish testing on Windows.
5. Claude: merge `a1-test` into `dev`, the default branch.
6. Claude: check the screenshots in `site/index.html`, then film the video again ([`video.md`](video.md)).

## Going public

7. **Douwe:** turn on multi-factor authentication on GitHub, if it is off.
8. **Douwe:** make the repository public (Settings > General > Change visibility).
9. **Douwe:** publish the website, demo and docs site ([`website.md`](website.md)). Claude can run the workflow. The website's
   Download buttons give a 404 until the first full release (step 15) is published.
10. **Douwe:** add the video to the README ([`video.md`](video.md)). Only a person can upload it.

## Signing

11. Claude: add the code signing policy to the README ([`code-signing.md`](code-signing.md)).
12. **Douwe:** send the SignPath application and wait for the answer.
13. **Douwe:** create the SignPath project, token and variable. Claude can guide this.

## First stable release

14. Claude: set the version and push the `v*` tag.
15. **Douwe:** approve both signing requests, check the installer and publish the draft release.
16. **Douwe:** announce it.

## What was checked (2026-12-24)

- A secret scan of all 315 commits on all branches found one secret: the ProvenMap key.
- Issues, pull request texts and comments hold no secrets. Actions logs were not checked.
- Commits hold no paths from a real user profile, apart from the workboard folder in `docs/agent-context.md`.
- Images in history show no game art beyond what [`licences.md`](licences.md) lists.
- `CLAUDE.md`, `AGENTS.md` and `docs/agent-context.md` describe the working setup and become public too.
- The website and demo build and load from a local server. The demo's one missing file is the optional HD map.
