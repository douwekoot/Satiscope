# Changelog template

Every release, also a patch, beta or alpha, gets `docs/release-notes/<version>.md` in this form, such as `1.1.0.md` or
`1.2.0-beta.1.md`. The release build puts that file in the draft release. The Releases page shows it once published.

```md
## New

- What players can do now

## Changed

- What works differently now

## Fixed

- What went wrong, in the past tense

## After updating

- What players have to do themselves

## Known issues

- What still goes wrong, and how to avoid it

---

The installer is not code-signed, so Windows SmartScreen may warn. Choose **More info**, then **Run anyway**.

[User guide](https://docs.satiscope.app) · [Website](https://satiscope.app) · [Code signing policy](https://docs.satiscope.app/code-signing)
```

## Headings

- Keep these names and this order. Leave out a heading with nothing under it. A patch often has only **Fixed**.
- No title, version, date or introduction: the release already shows them.
- Always keep the closing text. Leave out the SmartScreen line once the installer is signed.

## Lines

- One line per change, two short sentences at most, no full stop at the end. The most important change comes first.
- Write what a player sees, in plain words. Name pages and settings as the app does, in bold: **Settings > Updates**.
- Say what it does now. Leave out how it was before, unless players have to act on it.
- Only what players notice. Leave out code, tests, docs and the website.
- No taglines, thanks or adjectives such as "improved" without saying what changed.
- Check each line against the code, not only the commit messages.

## What to compare with

- Full release: the last full release. Repeat what its betas and alphas already listed.
- Beta or alpha: the version published before it, of any kind.
