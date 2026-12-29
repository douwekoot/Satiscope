---
name: satiscope-roadmap
description: Use at the start of any Satiscope work, and again when that work gets stuck or is finished. Sets the status of your task on the live 2.0 roadmap page.
hooks:
  Stop:
    - hooks:
        - type: command
          command: 'for d in "$CLAUDE_PROJECT_DIR" "$CLAUDE_PROJECT_DIR"/*; do f="$d/.claude/skills/satiscope-roadmap/check.mjs"; if [ -f "$f" ]; then node "$f"; exit; fi; done'
          timeout: 20
---

# Satiscope roadmap

`docs/roadmap.md` holds the plan. The roadmap page holds the statuses. Each fact is in one place only.

Page: https://claude.ai/artifact/3JDyZBM5vM9vA7bdyXNkPk, slug `1299eae7-1a08-4dd5-bda5-cc68342b6c5b`.

## Update your task

1. Find your task's id in `docs/roadmap.md`.
2. Read `tasks/<id>` with `db_get` of the `claude-artifacts` server. The answer has the version.
3. Write it with `db_write`: `{"op": "update", "path": "tasks/<id>", "ifVersion": <version>, "data": {...}}`.

| Field | Value |
|---|---|
| `status` | `doing` when you start, `blocked` when you can't go on, `done` when everything under Done when is true, `todo` when you stop without finishing |
| `note` | One plain sentence. For `blocked`: what it waits for and who has to act. For `done`: empty, or what is still untried |
| `by` | The title of your thread |
| `at` | The current time from `date -u +%FT%TZ` |

Only update the task that you work on. Never set a task to `done` on a guess. When a line under Done when asks for Douwe's approval, wait for it.

If the write is refused because the version changed, read the task again and look at what changed first.

In a session without the `claude-artifacts` tools, use the Artifact tool's `read_db` and `write_db` actions. If you have neither, put the task id and the new status in your final report.

## When the work has no task

- Fixes for 1.1.x, website changes and questions have no task. Skip the update.
- Work that belongs to 2.0 but has no task: ask Douwe before you add one.

## Change the plan

1. Edit the tables in `docs/roadmap.md`. Never change the id of an existing task.
2. Run `node --test test/roadmap.test.js`.
3. Sync the page: call `db_list` for `plan`, `stages` and `tasks`, and save each answer to a file. Then run `node scripts/roadmap.js --ops <files>`. It prints the writes for `db_write_files`. Send them as they are.

The sync never touches a status, note, name or time.

## The check

A Stop hook looks at the session when you finish. When you committed or pushed after your last update, it sends you back once more. For work without a task, run:

```sh
node .claude/skills/satiscope-roadmap/check.mjs --none "<why>"
```

In project threads the hook starts when this skill is run, because those threads don't load hooks from `.claude/settings.json`.
