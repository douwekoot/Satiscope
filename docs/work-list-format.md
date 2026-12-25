# Work list file format (`.stsc`)

A `.stsc` file is plain UTF-8 JSON that holds the Work page's own projects, phases, tasks and subtasks. Satiscope
exports it from the Work page (Export, or right-click the Work toolbar) and imports it with Import. Code:
`web/src/workfile.js`, tests: `test/workfile.test.js`.

Rule-based suggestions are not part of the file (they come from the live factory), and neither are map areas.

## Shape

```json
{
  "format": "satiscope-work",
  "version": 1,
  "projects": [
    {
      "name": "Copper expansion",
      "phases": [
        { "name": "Foundations", "tasks": ["Pour the pad", { "text": "Place smelters", "done": true }] }
      ],
      "tasks": ["Survey the node"]
    }
  ],
  "tasks": ["Tidy the belts"]
}
```

| Field      | Where          | Rules                                                                                                                                      |
|------------|----------------|--------------------------------------------------------------------------------------------------------------------------------------------|
| `format`   | top            | Required. Exactly `"satiscope-work"`.                                                                                                      |
| `version`  | top            | Required whole number. Currently `1`; a higher number is refused.                                                                          |
| `projects` | top            | Optional list. At most 100.                                                                                                                |
| `tasks`    | top            | Optional list: tasks in no project (Uncategorised).                                                                                        |
| `name`     | project, phase | Required, 1 to 120 characters.                                                                                                             |
| `phases`   | project        | Optional list, at most 100. Each has `name` and `tasks`.                                                                                   |
| `tasks`    | project, phase | Optional list. Project-level tasks have no phase of your own.                                                                                          |
| task       | in any `tasks` | Either a string, or an object: `text` (required, 1 to 500 characters), `done` (optional boolean), `assignee` (optional player name, 1 to 120 characters), `phase` (optional, for a task outside `phases`: one of the built-in phases `fix`, `power`, `floors`, `stock`, `local`, `ore`; anything else counts as no phase), `subtasks` (optional list, at most 200). |
| subtask    | in `subtasks`  | Either a string, or `{ "text": "...", "done": true }`.                                                                                     |

At most 5000 tasks in total, file size at most 2 MB. Unknown fields are ignored. There are no ids: everything is
nested, so nothing can point at something missing.

## Import: always a merge

Importing never deletes or changes what you have.

- A project or phase with the same name (ignoring case) is reused; otherwise it is created.
- A task whose text matches an existing task in the same project and phase is skipped.
- New tasks are added; `done: true` checks them off.
- Import is one step: Satiscope shows what was added and offers Undo for a few seconds.

If the file is invalid, nothing is imported and a list of problems is shown, each with its path (for example
`projects[0].phases[1].tasks[3].text: "text" must be non-empty text.`).

## Brief for another agent

> Write a Satiscope work list file named `<topic>.stsc`. It is plain JSON, nothing else (no comments, no code fence).
> Top level: `"format": "satiscope-work"`, `"version": 1`, optional `"projects"` and `"tasks"`.
> A project is `{"name": "...", "phases": [{"name": "...", "tasks": [...]}], "tasks": [...]}` (`phases` and `tasks`
> optional; project-level `tasks` sit in no phase). Top-level `tasks` are tasks without a project.
> A task is a string, or `{"text": "...", "done": false, "subtasks": [...]}`; a subtask is a string or
> `{"text": "...", "done": false}`.
> Rules: names 1 to 120 characters, task text 1 to 500, no ids, no other fields needed. Keep tasks short and actionable
> (start with a verb). Group them into projects and phases when the plan has stages. Minimal example:
>
>
`{"format":"satiscope-work","version":1,"projects":[{"name":"Copper expansion","phases":[{"name":"Foundations","tasks":["Pour the pad",{"text":"Place smelters","subtasks":["Run power","Connect belts"]}]}]}]}`
