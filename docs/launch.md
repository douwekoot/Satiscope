# Public launch

Launched on 2026-12-25 with version 1.0.0 ([`release-notes/1.0.0.md`](release-notes/1.0.0.md)). The steps are kept as a
record. Still open: announcing it (step 8) and SignPath's answer (step 10). [`roadmap.md`](roadmap.md) has the current state.

## Branches

Done (2026-12-25): `main` holds releases and is the default branch. Daily work is on `dev`. The personal email addresses
and the `.provenmap` folder are out of the history of branches and tags. Old pull requests still show them, which the
owner accepts.

1. **Douwe:** revoke both ProvenMap values, the token and the API secret.

## Going public

2. Claude: check that the screenshots and video still match, and build the installer.
3. **Douwe:** test on Windows.
4. **Douwe:** turn on multi-factor authentication on GitHub and make the repository public.
5. Claude: push the `v1.0.0` tag. **Douwe:** check the installer and publish the draft release. It is not signed.
6. **Douwe:** upload the video to Ko-fi.
7. The website comes last. **Douwe** works on `site/`, Claude retakes its screenshots, then **Douwe** publishes the
    site, demo and docs site ([`website.md`](website.md)). DNS is set.
8. **Douwe:** announce it.

## Signing

9. Claude: add the code signing policy to the README ([`code-signing.md`](code-signing.md)).
10. **Douwe:** send the SignPath application, then create the project, token and variable. The next release is signed.

## What was checked (2026-12-24)

- A secret scan of all 315 commits on all branches found one secret: the ProvenMap key.
- Issues, pull request texts and comments hold no secrets. Actions logs were not checked.
- Commits hold no paths from a real user profile, apart from the workboard folder in `docs/agent-context.md`.
- Images in history show no game art beyond what [`licences.md`](licences.md) lists.
- `CLAUDE.md`, `AGENTS.md` and `docs/agent-context.md` describe the working setup and become public too.
- The website and demo build and load from a local server. The demo's one missing file is the optional HD map.
