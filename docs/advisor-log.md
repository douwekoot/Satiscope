# Advisor log

One line per answer, newest last: date, task, question, answer. Douwe can overrule any of them. Rules in `docs/agent-context.md`, Automated cycle.

| Date | Task | Question | Answer |
|---|---|---|---|
| 2026-12-30 | mod-install | Is the install plan safe, and how should the built mod reach releases? | Install only while the autostart watcher can guard it; write `.uplugin` last and remove it first; never touch unmarked folders; wait while the launcher is busy. For releases: a release asset with a pinned checksum, which needs Douwe's OK. |
| 2026-12-31 | relay-plan | Is the relay plan secure and the cost right? | Keep the design. One hardened viewer, separate guest and friend keys, signed uploads, relay-enforced link rules, guest Edit resets, caps and a kill switch; say that an attack means an outage until 00:00 UTC. All taken into the plan. |
