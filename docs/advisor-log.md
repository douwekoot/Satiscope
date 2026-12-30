# Advisor log

One line per answer, newest last: date, task, question, answer. Douwe can overrule any of them. Rules in `docs/agent-context.md`, Automated cycle.

| Date | Task | Question | Answer |
|---|---|---|---|
| 2026-12-30 | mod-install | Is the install plan safe, and how should the built mod reach releases? | Install only while the autostart watcher can guard it; write `.uplugin` last and remove it first; never touch unmarked folders; wait while the launcher is busy. For releases: a release asset with a pinned checksum, which needs Douwe's OK. |
