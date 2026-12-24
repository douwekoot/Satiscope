# Agent Protocol

Before changing anything, read the root [`CLAUDE.md`](CLAUDE.md) and follow its repository-specific instructions. Read any linked or directory-specific guidance relevant to the task. `CLAUDE.md` is the source of truth for Satiscope's architecture, security, UI, and product rules; this file adds general working practices rather than restating them.

## Work carefully

- Inspect the working tree and relevant files before editing. Preserve existing user changes; do not revert, overwrite, or clean up unrelated work.
- Keep changes limited to the requested scope. Avoid opportunistic refactors and unrelated documentation or code edits.
- For formatting-only tasks, preserve behavior and intent. Format only the requested scope; do not reformat the wider repository unless explicitly asked.
- Use the repository's configured tooling when available. Check project scripts and configuration first; do not introduce or install a formatter or other tool casually.
- Treat generated outputs, test fixtures, and lockfiles as protected. Do not regenerate, hand-edit, or update them unless the task requires it or explicitly requests it.

- Library APIs: before code that depends on the exact API of Electron, Ant Design, React, Vite or another npm package in `package.json`, check Context7 (`resolve-library-id`, then `query-docs`) for the pinned version. One concept at a time, at most 3 calls per question. If Context7 lacks it, say so and use web search. Skip it for Satiscope's own code and for FRM and Satisfactory data.
- Development happens in the cloud. Douwe fetches and pulls when he wants to test locally. Antigravity is the exception and works on Douwe's PC.
- Antigravity quota: when a Gemini limit is hit, switch to a Claude model (separate quota) instead of waiting. Paid overages stay off unless Douwe says so.

## Validate and report

- Run the most relevant existing tests, builds, or checks for the changes. Prefer focused validation; use broader checks when needed to establish confidence.
- Summarize what changed and which checks ran, including any failures or checks that could not be run.
- Reply style (Antigravity): end every finished task with 2 to 4 plain lines. Lead with what changed for the user. Then say whether `npm test` and the web build passed, plus e2e for browser changes. Then name anything Douwe must decide or check. No file-by-file lists unless asked. One clause per sentence, plain words, no process narration, no taglines. Always state failures, skipped steps and assumptions.
- Do not commit changes unless explicitly asked.

## Project docs

- Project rules (copy, design, game safety, parked items): [`docs/agent-context.md`](docs/agent-context.md).
- What is done, open and next: [`docs/roadmap.md`](docs/roadmap.md).
- Settled decisions: [`docs/decisions.md`](docs/decisions.md). Don't re-ask them.
- Update the roadmap and decisions in the same change that finishes or settles something.
- Every commit message names the model that did the work.
- Bug list: [`docs/bugs.md`](docs/bugs.md). Weekly test routine: [`docs/test-slot.md`](docs/test-slot.md).
