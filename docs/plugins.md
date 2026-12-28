# Plugins

A plugin adds problems to the Dashboard, an alert rule, an alert delivery channel, a tip rule or a page to Satiscope. Plugins are folders the user puts in the plugin folder and turns on in Settings.

Code: `src/plugins/` (`manifest.js`, `host.js`, `child.js`, `routes.js`), `public/plugin-sdk.js` and `.css`, `web/src/pages/PluginPage.jsx`, the Plugins section of `web/src/pages/Settings.jsx`. Tests: `test/plugins.test.js`. Examples: `examples/plugins/`.

## Goals

- A plugin reads data through the companion's API and never talks to FRM.
- Installing a plugin means copying a folder, and the user approves what it may do.
- A broken plugin never stops the core or the app.

## Not in scope

- AI features. Plugins follow the same rule as the product: tips and alerts are rule-based only.
- A plugin store, remote install or auto-update. Plugins are folders the user puts there.
- Changing the app's own pages, layout or design tokens.
- Writing to the game, the saves, the server or the settings.

## What a plugin can add

| Kind | What it does | Runs in |
|---|---|---|
| Problem rule | Looks at the summary and adds rows to the Dashboard's Problems list. | The plugin process. |
| Alert rule | Looks at the summary and raises alerts. | The plugin process. |
| Alert delivery | Receives each alert batch and sends it somewhere (file, webhook, another app). | The plugin process. |
| Tip rule | Looks at the summary and returns tips. | The plugin process. |
| Page | A rail item with its own page. | The app, in a sandboxed frame. |

Tip rules stay deterministic. Their tips go through the same dedupe and grouping as the built-in ones in `src/tips.js`, and they are held while the game is paused. The new app has no tips list: tips only show in the terminal and in `/api/tips`. Use a problem rule for anything the user should see.

## Where it lives

Each plugin is a folder in `%APPDATA%/Satiscope/plugins/<id>/`. The folder name must equal the manifest `id`. The environment variable `SATISCOPE_PLUGINS_DIR` points the companion at another folder.

```
plugins/
  power-page/
    plugin.json
    main.js
    page/
      index.html
    data/            created by the core when the plugin has the storage permission
```

Plugins are read once at startup. A change in the folder needs a restart of the companion.

## Manifest

`plugin.json` is plain JSON and is read before any plugin code runs.

| Key | Required | Meaning |
|---|---|---|
| `id` | yes | Lowercase letters, digits and dashes, up to 40 characters. |
| `name` | yes | Shown in Settings. |
| `version` | yes | SemVer, as in `docs/versioning.md`. |
| `api` | yes | Plugin API version it was written for, a whole number. This Satiscope has 1. |
| `description` | yes | One sentence. |
| `author`, `license`, `homepage` | no | Shown in the plugin's details. |
| `permissions` | yes | List of permissions, see below. May be empty. |
| `core` | one of `core` and `page` | `{ entry }`. A `.js` ES module, not in `data/`, that exports `problems`, `rules`, `deliver` and/or `tips`. |
| `page` | one of `core` and `page` | `{ title, entry, icon }`. `entry` is an `.html` file inside its own folder, like `page/index.html`. `icon` is the name of an icon the app already has (for example `bolt`), else a puzzle piece shows. |
| `settings` | no | List of options `{ key, label, type, default }` with type `string`, `number` or `boolean`. The app draws them in the plugin's details. |

Unknown keys are ignored. A manifest that fails validation is listed as having a problem, with the reasons, and nothing from it loads.

## Permissions

The user sees the list and approves it when turning the plugin on. A plugin that asks for more in a later version needs approval again.

| Permission | Allows |
|---|---|
| `read:status` | `GET /api/status`, `/api/alerts`, `/api/tips`. Also hands the poll summary to `problems`, `rules` and `tips`. |
| `read:live` | `GET /api/live`, `/api/doctor`, `/api/forecast`, `/api/resources`. |
| `read:static` | `GET /api/static` (belts, nodes, collectibles). |
| `read:history` | `GET /api/history`, `/api/history/info`. |
| `problems:raise` | Return problems from `problems`. |
| `alerts:raise` | Return alerts from `rules`. They go through the alert engine, so they follow the alert switch, reminders and quiet hours. |
| `alerts:deliver` | Receive every alert batch in `deliver`. |
| `tips:raise` | Return tips from `tips`. |
| `storage` | Read and write files in the plugin's own `data/` folder, nothing else. |
| `net:<host>` | Outbound HTTPS to that exact host name. One entry per host. No IP addresses, no ports. |

Always refused, with no permission to grant it:

- Every write endpoint: settings, backups, game, server, areas, worlds, update.
- Every read endpoint not in the table above, such as `/api/settings` and `/api/server`.
- The FRM address and token, the server token, the update token.
- Reading or writing the game's save folder or `GameUserSettings.ini`.
- Plain HTTP, and any host that was not listed in the manifest and approved.

## Safety

- Plugins are off until the user turns them on. Satiscope ships with none.
- Satiscope gives a plugin no network access without a `net:<host>` entry the user approved. This holds for ordinary plugins. Code written to break out can still reach the network.
- Each plugin with a `core` runs in its own child process, started with an environment that holds nothing from the companion's own.
- The process talks to the core only over a message channel, and the core answers only what the plugin's permissions cover.
- `ctx.fetch` goes through the core, which allows https only, the approved hosts only, no credentials in the URL, a 10 s limit, and does not follow redirects.
- The process runs under Node's permission model (`--permission`): it reads only the plugin's folder, writes nowhere, and starts no other processes, threads or native code.
- A plugin may import its own ES modules and these Node modules: `assert`, `buffer`, `crypto`, `events`, `path`, `punycode`, `querystring`, `string_decoder`, `timers`, `url`, `util`, `zlib`. Any other import fails, including `node:fs`, `node:net`, `node:http` and CommonJS files.
- The plugin process has no global `fetch`, `WebSocket`, `EventSource` or `process`, so a plugin that skips `ctx` by mistake fails at once. Hostile code can get `process` back.
- Nothing in `data/` can be imported or used as an entry, since the checksum leaves that folder out.
- One plugin gets 128 MB of JavaScript memory, 16 open requests, 60 log lines a minute and the first 1 MB of a web answer.
- A plugin that crashes, runs out of memory, hangs for more than 5 s (15 s for `deliver`) or returns the wrong shape is stopped on its own. The core and the other plugins keep running.
- A page runs in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`. It cannot call the API, read the app's storage or reach the network.
- A page is served with a Content-Security-Policy of its own (`connect-src 'none'`, no forms, no nested frames), and only files inside its page folder.
- The app allows frames from its own address only (`frame-src 'self'`), so a page cannot carry data out by opening a web address in its frame.
- Plugin code must not call an AI service. This is a policy check at review time, since the core cannot recognise it.
- A separate process limits mistakes, but it is not a guaranteed boundary against code that is meant to be hostile. Users should install only plugins they trust.
- Plugins only get core data, so they add no FRM requests. This keeps the rule that nothing queries FRM beside the companion's own polling.
- The Electron renderer stays sandboxed: no preload, no IPC, only `http://127.0.0.1:<port>` loads.

## How the app loads plugins

1. `startCore` creates the plugin host after the server is up and scans the plugin folder once. The curated list loads in the background.
2. Each manifest is validated and checked against the settings key `plugins`: `{ checkList, items: { <id>: { enabled, granted, settings } } }`.
3. An enabled plugin whose `granted` list covers its `permissions` is active. Otherwise it is listed as "needs approval".
4. For an active plugin with a `core`, the host starts one child process and calls `problems`, `rules`, `deliver` and `tips` over the message channel. `problems`, `rules` and `tips` run after each poll, at most once every 5 s per plugin.
5. A call that crashes, times out or returns the wrong shape marks that plugin as failed.
6. When another world is loaded, what plugins raised about the previous one is dropped.
7. A failed plugin is started again after 10 minutes, or at once when the user presses Restart.
8. Settings turns a plugin on after showing what it may do. The confirm window shows a warning first for a plugin that is not on the curated list.
9. The app adds a rail item for each running plugin with a page.

## API

| Endpoint | Returns |
|---|---|
| `GET /api/plugins` | `{ dir, checkList, listCheckedAt, listError, plugins: [{ id, name, version, description, author, license, homepage, state, error, errors, permissions, granted, page: { title, icon, file } or null, core, settings: [{ key, label, type, default, value }], badge }] }`. `state` is `off`, `needs-approval`, `starting`, `running`, `failed` or `broken`. `badge` is `verified` or `uncurated`. |
| `POST /api/plugins` | `{ checkList }`. Turns the curated list check on or off. |
| `POST /api/plugins/<id>` | `{ enabled?, granted?, settings? }`. Turning on needs `granted` to cover every permission, else `409`. A permission not in the manifest is `400`. |
| `POST /api/plugins/<id>/restart` | Starts a failed plugin again. |
| `GET /plugins/<id>/<file>` | A file of the plugin's page folder, only while the plugin is on. Sandboxed. |
| `GET /plugins/sdk.js`, `/plugins/sdk.css` | The page SDK and an optional base style. |

Writes use the same guard as `POST /api/settings`: same-Origin JSON only, saved to the settings file in use, in memory only under `--demo`. SSE sends the event `plugins` with the body of `GET /api/plugins` whenever a plugin changes state. The same text is in `docs/client-api.md`.

## Core-side module

The entry module exports any of four optional functions. Each gets a read-only context.

```js
// problems(summary, ctx) -> array of rows for the Problems list, everything that is wrong now
// rules(summary, ctx)   -> array of alerts the engine should treat as problems
// deliver(batch, ctx)   -> called with each alert batch the engine fires
// tips(summary, ctx)    -> array of tips
```

`summary` is the poll summary when the plugin has `read:status`, else `null`. Its parts (`analyze` in `src/analysis.js`):

| Part | Holds |
|---|---|
| `power` | `consumedMW`, `capacityMW`, `maxConsumedMW`, `headroomMW`, `usagePct`, `anyFuseTripped`, and `circuits` with the same figures per circuit plus `id`, `productionMW`, `fuseTripped` and the `battery…` values. |
| `items` | `[{ name, className, prodPerMin, consPerMin, netPerMin, status }]`. `status` is `deficit`, `balanced` or `surplus`. |
| `machines` | Counts `total`, `producing`, `paused`, `blocked`, and the lists `idle` and `unpowered` with `{ id, name, recipe, polls }`. |
| `storage` | `total` and `full`: `[{ id, name, pctFull, newlyFull }]`. |
| `trains` | Counts `total` and `moving`, and the lists `derailed` and `stuck` with `{ id, name, polls }`. |

A problem from `problems`:

| Field | Meaning |
|---|---|
| `title` | Required, up to 80 characters. |
| `body` | What to do, in one sentence. Shown first in the detail. |
| `where` | Place, for the Where column. |
| `loss` | What it costs, for the Loss column, like `6 of 40 machines`. |
| `key` | Names the problem. Without it the title with its numbers left out is the key. Mark fixed, Snooze and Hide for good are remembered by key, so keep it the same while the problem lasts. |
| `machines` | Ids of machines or extractors, as in `/api/live`. They are listed in the detail, and Show on map rings them. |

- The list shows what the last answer held. A problem leaves the list when `problems` no longer returns it, when the plugin is turned off or fails, or when another world is loaded.
- One plugin adds at most 5 problems, and the rest is dropped. The list shows 3 of them and folds the others into one row.
- Plugin problems come after the factory's own problems and carry the plugin's name. They always have the orange "needs attention" mark.
- They count in every problem count and show on the Overview and in Simple mode. The Doctor page shows only the factory doctor's own findings.
- A problem raises no alert. Return the same thing from `rules` for that.
- Friends you share with see them too, as they see alerts. A save or a last known state from an earlier run has none.

An alert from `rules` has `title` (required), `body` and `key`. The core sets its `kind` to `plugin:<id>` and prefixes the key. Without a `key` the title with its numbers left out is the key, so give one when two alerts differ only in a number. The engine fires it once, reminds it and counts it fixed with the same timers as built-in alerts. A plugin alert has no map target in this version.

A tip has `text` (required), `severity` (1 to 3) and `topic`. The core prefixes the topic with `plugin:<id>`. Without a `topic` the text with its numbers left out is the topic. A topic is not repeated for 30 minutes.

A `deliver` batch is a list of `{ key, kind, title, body, reminder, time, test, world }`. It also holds the alerts of other plugins and test alerts.

`ctx` has:

- `settings`: the plugin's own options.
- `log(...)`: a line in the companion's log.
- `fetch(url, init)`: like `fetch`, limited as described under Safety. Resolves a `Response`.
- `get(path)`: a read path of the API as parsed JSON, limited by the read permissions.
- `store.read(name)` and `store.write(name, text)`: text files in `data/`, up to 1 MB each. `null` without the `storage` permission.

## Pages

- A page is an HTML file that loads `/plugins/sdk.js` and optionally `/plugins/sdk.css` (dark, Roboto, one orange, as in the app).
- `satiscope.get(path)` asks the app for a read path and resolves the parsed JSON. The app checks the path and the plugin's permissions before it answers.
- The page's own scripts and styles must be files in its folder or inline, since the frame has no network access.
- The app opens it at `#/plugin?show=<id>` and titles it with `page.title`.
- Pages are plain HTML. They do not get the app's components, and the rules in `docs/design-system.md` are recommended, not required.

## Examples

`examples/plugins/power-page` has a page and an alert rule. `examples/plugins/webhook-alerts` delivers alerts to a webhook. `examples/plugins/paused-machines` has a problem rule. `test/plugins.test.js` runs all three.

```json
{
  "id": "webhook-alerts",
  "name": "Webhook alerts",
  "version": "0.1.0",
  "api": 1,
  "description": "Posts each alert to a webhook URL.",
  "license": "MIT",
  "permissions": ["read:status", "alerts:deliver", "net:hooks.example.com"],
  "core": { "entry": "main.js" },
  "settings": [
    { "key": "path", "label": "Webhook path", "type": "string", "default": "/satiscope" }
  ]
}
```

```js
export async function deliver(batch, ctx) {
    for (const alert of batch) {
        await ctx.fetch('https://hooks.example.com' + ctx.settings.path, {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({title: alert.title, body: alert.body}),
        });
    }
}
```

To try one, copy its folder into the plugin folder, restart Satiscope and turn it on in Settings, Plugins. `npm run demo` works for this too.

## Curated list

- Plugins on the curated list show a small Verified badge in Settings.
- Any other plugin still works and shows a small warning badge, Unverified.
- Turning on a plugin that is not on the list shows the same warning in the confirm window.
- The list is `plugins/curated.json` in the Satiscope GitHub repo: `{ "plugins": [{ "id", "version", "checksum" }] }`.
- The core fetches it only when the user turns on "Check the curated list" in Settings, which is off by default.
- The fetch is one HTTPS request to GitHub, at most once a day, and it sends nothing about the user or their plugins.
- A copy is kept in `%APPDATA%/Satiscope/plugins-curated.json`. If the fetch fails, Settings says so.
- Without the list, no plugin shows Verified and every plugin shows the warning badge.
- A plugin is Verified only when its id, version and checksum all match. The checksum is a SHA-256 over the plugin's files, without `data/`.
- A plugin whose files changed since review loses the badge until it is reviewed again.

To get the checksum of a plugin folder:

```sh
node -e "import('./src/plugins/manifest.js').then(m => console.log(m.folderChecksum(process.argv[1])))" path/to/plugin
```

The curated list is still empty.

## Known limits

- Node says its permission model is not a boundary against hostile code. The block on network modules is Satiscope's own (`lockDown` in `src/plugins/child.js`), since Node 22 and 24 have no switch for it.
- Plugins with a `core` need Node 22.15 or newer. The desktop app has it.
- A plugin page is not stopped from using WebRTC, which a Content-Security-Policy does not cover.
- An approved host that later resolves to a local address is not checked.
- Call timeouts and limits are fixed. Memory outside the JavaScript heap (large buffers) is not limited.
