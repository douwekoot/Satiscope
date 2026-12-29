# Agent Protocol

Before changing anything, read the root [`CLAUDE.md`](CLAUDE.md) and follow its repository-specific instructions. Read any linked or directory-specific guidance relevant to the task. `CLAUDE.md` is the source of truth for Satiscope's architecture, security, UI, and product rules; this file adds general working practices rather than restating them.

## Work carefully

- Inspect the working tree and relevant files before editing. Preserve existing user changes; do not revert, overwrite, or clean up unrelated work.
- Keep changes limited to the requested scope. Avoid opportunistic refactors and unrelated documentation or code edits.
- For formatting-only tasks, preserve behavior and intent. Format only the requested scope; do not reformat the wider repository unless explicitly asked.
- Use the repository's configured tooling when available. Check project scripts and configuration first; do not introduce or install a formatter or other tool casually.
- Treat generated outputs, test fixtures, and lockfiles as protected. Do not regenerate, hand-edit, or update them unless the task requires it or explicitly requests it.

## Validate and report

- Run the most relevant existing tests, builds, or checks for the changes. Prefer focused validation; use broader checks when needed to establish confidence.
- Summarize what changed and which checks ran, including any failures or checks that could not be run.
- Antigravity reply style: see Who does what in [`docs/agent-context.md`](docs/agent-context.md).
- Daily work goes on `dev`; `main` holds releases. Commit and push to `dev` without asking once `npm test` and `npm run web:build` pass. Releases, merges into `main` and anything public need Douwe's OK.
- Changelogs follow `docs/release-notes/TEMPLATE.md`, one file per version in that folder.

## Project docs

- Project rules (cloud development, who does what, library docs, copy, design, game safety, parked items): [`docs/agent-context.md`](docs/agent-context.md).
- The 2.0 plan: [`docs/roadmap.md`](docs/roadmap.md). Statuses live on the roadmap page. Update your task there with the [`satiscope-roadmap`](.claude/skills/satiscope-roadmap/SKILL.md) skill. Without access to the page, name the task id and its new status in your report.
- Settled decisions: [`docs/decisions.md`](docs/decisions.md). Don't re-ask them.
- Update your task's status when you start, get stuck or finish. Update the decisions in the same change that settles something.
- Commit messages carry no model name, no `Co-Authored-By` line and no session link.
- Set both author and committer of every commit to `Douwe Koot <62713696+douwekoot@users.noreply.github.com>`.
- Bug list: [`docs/bugs.md`](docs/bugs.md). Weekly test routine: [`docs/test-slot.md`](docs/test-slot.md).
