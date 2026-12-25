# Public launch

In order. Each step marked **Douwe** needs the owner. Version 1.0.0 and its release notes
([`release-notes/1.0.0.md`](release-notes/1.0.0.md)) are ready.

## Branches

Waits for Douwe's go. `main` holds releases and is the default branch. Daily work moves to `dev`.

1. **Douwe:** make the last edits, then say go.
2. Claude: fresh backup of all branches and tags, checked by restoring it.
3. Claude: make `main` from `a1-test`, with the personal email addresses and the `.provenmap` folder taken out of history.
4. Claude: restart `dev` as one commit that `main` contains, and delete every other branch.
5. Claude: point the plugin list (`src/plugins/host.js`) and the docs site links at `main`, and update the agent docs.
6. **Douwe:** decide what to do about old commits that pull requests keep reachable. Only a new repository or GitHub
   Support removes them.
7. **Douwe:** revoke the ProvenMap key.

## Going public

8. Claude: retake the screenshots in `images/`, film the video ([`video.md`](video.md)) and build the installer.
9. **Douwe:** test on Windows.
10. **Douwe:** turn on multi-factor authentication on GitHub and make the repository public.
11. Claude: push the `v1.0.0` tag. **Douwe:** check the installer and publish the draft release. It is not signed.
12. **Douwe:** upload the video to YouTube and Ko-fi. Claude adds the link to the README.
13. The website comes last. **Douwe** works on `site/`, Claude retakes its screenshots, then **Douwe** publishes the
    site, demo and docs site ([`website.md`](website.md)). DNS is set.
14. **Douwe:** announce it.

## Signing

15. Claude: add the code signing policy to the README ([`code-signing.md`](code-signing.md)).
16. **Douwe:** send the SignPath application, then create the project, token and variable. The next release is signed.

## What was checked (2026-12-24)

- A secret scan of all 315 commits on all branches found one secret: the ProvenMap key.
- Issues, pull request texts and comments hold no secrets. Actions logs were not checked.
- Commits hold no paths from a real user profile, apart from the workboard folder in `docs/agent-context.md`.
- Images in history show no game art beyond what [`licences.md`](licences.md) lists.
- `CLAUDE.md`, `AGENTS.md` and `docs/agent-context.md` describe the working setup and become public too.
- The website and demo build and load from a local server. The demo's one missing file is the optional HD map.
