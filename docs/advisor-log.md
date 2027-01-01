# Advisor log

One line per answer, newest last: date, task, question, answer. Douwe can overrule any of them. Rules in `docs/agent-context.md`, Automated cycle.

| Date | Task | Question | Answer |
|---|---|---|---|
| 2026-12-30 | mod-install | Is the install plan safe, and how should the built mod reach releases? | Install only while the autostart watcher can guard it; write `.uplugin` last and remove it first; never touch unmarked folders; wait while the launcher is busy. For releases: a release asset with a pinned checksum, which needs Douwe's OK. |
| 2026-12-31 | relay-plan | Is the relay plan secure and the cost right? | Keep the design. One hardened viewer, separate guest and friend keys, signed uploads, relay-enforced link rules, guest Edit resets, caps and a kill switch; say that an attack means an outage until 00:00 UTC. All taken into the plan. |
| 2026-12-31 | mod-guard | How to close the update-at-Play gap? | Take the mod out on Steam's update flags or a differing TargetBuildID, and watch the launchers' folders. Still needs a PC test. |
| 2026-12-31 | mod-update | New app release per game update, or download the mod? | Download it, only when signed with Douwe's Ed25519 key. Off until the public key is in the app. |
| 2026-12-31 | linux | What to do without a Linux machine? | Config folder, Steam and Flatpak libraries, Proton saves, game detection and launch. Leave mod install, autostart and packaging for a real machine. |
| 2026-12-31 | server-mod | How should the companion reach the mod on a dedicated server? | A read-only function in the game's own HTTPS API. No code until it is checked against the game's headers. An open listener needs Douwe's OK and TLS. |
| 2026-12-31 | mod-more | Is the task done once every FRM endpoint is listed? | No. It waits for the `mod-rest` game test. Check the list against the planned 2.0 pages too. |
| 2026-12-31 | relay-build | Is the relay protocol secure, and which signature? | Sound after: revoke in one step, lists only move forward, openedAt and devices kept across lists, no device limit for the link for everyone, secrets encrypted, edits bound to link and direction, hardened viewer, stricter abuse caps. P-256, not Ed25519. All taken. |
| 2026-12-31 | linux | Autostart, mod and package on Linux? | XDG autostart entry, not a systemd service. No mod on Linux: nothing guards it in Game Mode. A local AppImage that refuses to run without the sandbox. |
| 2026-12-31 | linux | Is a systemd user service with a removal script a safe way to put the mod on Linux? | Yes, with removal before every start and after every stop, restarts, a keep-alive and the AppImage as Node. Replaces the earlier "no mod on Linux". A library moved to another PC stays a gap. |
| 2027-01-01 | bug: tab icons | Dashboard figure icons never show on a 1920 px window when the names fit. Change that? | Yes: the icon always sits beside the name, and icons alone stay for a crowded bar. |

| 2027-01-01 | fluids-page, inventory-page, progression-page | Do four diagnoses from the save check hold (first player, Tier 0, coupon and drive names, overfull buffers)? | All four hold. Keep the chosen player by id, fix both Tier places, add the names only when the Docs file loaded, cap the level in analyzeFluids. |
