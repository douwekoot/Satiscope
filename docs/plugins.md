# Plugins

A plugin adds an alert rule, an alert delivery channel, a tip rule or a page to Satiscope. Plugins are folders the user puts in the plugin folder and turns on in Settings.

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
| Alert rule | Looks at the summary and raises alerts. | The plugin process. |
| Alert delivery | Receives each alert batch and sends it somewhere (file, webhook, another app). | The plugin process. |
| Tip rule | Looks at the summary and returns tips. | The plugin process. |
| Page | A rail item with its own page. | The app, in a sandboxed frame. |

Tip rules stay deterministic. Their tips go through the same dedupe and grouping as the built-in ones in `src/tips.js`, and they are held while the game is paused.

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
| `core` | one of `core` and `page` | `{ entry }`. A `.js` module that exports `rules`, `deliver` and/or `tips`. |
| `page` | one of `core` and `page` | `{ title, entry, icon }`. `entry` is an `.html` file inside its own folder, like `page/index.html`. `icon` is the name of an icon the app already has (for example `bolt`), else a puzzle piece shows. |
| `settings` | no | List of options `{ key, label, type, default }` with type `string`, `number` or `boolean`. The app draws them in the plugin's details. |

Unknown keys are ignored. A manifest that fails validation is listed as having a problem, with the reasons, and nothing from it loads.

## Permissions

The user sees the list and approves it when turning the plugin on. A plugin that asks for more in a later version needs approval again.

| Permission | Allows |
|---|---|
| `read:status` | `GET /api/status`, `/api/alerts`, `/api/tips`. Also hands the poll summary to `rules` and `tips`. |
| `read:live` | `GET /api/live`, `/api/doctor`, `/api/forecast`, `/api/resources`. |
| `read:static` | `GET /api/static` (belts, nodes, collectibles). |
| `read:history` | `GET /api/history`, `/api/history/info`. |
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
- There is no network access without a `net:<host>` entry the user approved.
- Each plugin with a `core` runs in its own child process, started with an environment that holds nothing from the companion's own.
- The process talks to the core only over a message channel, and the core answers only what the plugin's permissions cover.
- `ctx.fetch` goes through the core, which allows https only, the approved hosts only, no credentials in the URL, a 10 s limit, and does not follow redirects.
- The plugin process has no global `fetch`, so a plugin that skips `ctx.fetch` fails at once.
- A plugin that crashes, hangs for more than 5 s (15 s for `deliver`) or returns the wrong shape is stopped on its own. The core and the other plugins keep running.
- A page runs in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`. It cannot call the API, read the app's storage or reach the network.
- A page is served with a Content-Security-Policy of its own (`connect-src 'none'`, no forms, no nested frames), and only files inside its page folder.
- Plugin code must not call an AI service. This is a policy check at review time, since the core cannot recognise it.
- A separate process limits mistakes, but it is not a guaranteed boundary against code that is meant to be hostile. Users should install only plugins they trust.
- Plugins only get core data, so they add no FRM requests. This keeps the rule that nothing queries FRM beside the companion's own polling.
- The Electron renderer stays sandboxed: no preload, no IPC, only `http://127.0.0.1:<port>` loads.

## How the app loads plugins

1. `startCore` creates the plugin host after the server is up and scans the plugin folder once.
2. Each manifest is validated and checked against the settings key `plugins`: `{ checkList, items: { <id>: { enabled, granted, settings } } }`.
3. An enabled plugin whose `granted` list covers its `permissions` is active. Otherwise it is listed as "needs approval".
4. For an active plugin with a `core`, the host starts one child process and calls `rules`, `deliver` and `tips` over the message channel. `rules` and `tips` run after each poll, at most once every 5 s per plugin.
5. A call that crashes, times out or returns the wrong shape marks that plugin as failed.
6. A failed plugin is started again after 10 minutes, or at once when the user presses Restart.
7. Settings turns a plugin on after showing what it may do. The confirm window shows a warning first for a plugin that is not on the curated list.
8. The app adds a rail item for each running plugin with a page.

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

The entry module exports any of three optional functions. Each gets a read-only context.

```js
// rules(summary, ctx)   -> array of alerts the engine should treat as problems
// deliver(batch, ctx)   -> called with each alert batch the engine fires
// tips(summary, ctx)    -> array of tips
```

`summary` is the poll summary when the plugin has `read:status`, else `null`.

An alert from `rules` has `title` (required), `body` and `key`. The core sets its `kind` to `plugin:<id>` and prefixes the key. The engine fires it once, reminds it and counts it fixed with the same timers as built-in alerts. A plugin alert has no map target in this version.

A tip has `text` (required), `severity` (1 to 3) and `topic`. The core prefixes the topic with `plugin:<id>`.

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

`examples/plugins/power-page` has a page and a rule. `examples/plugins/webhook-alerts` delivers alerts to a webhook.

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
- Any other plugin still works and shows a small warning badge: uncurated, install at your own risk.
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

The curated list is empty until the repo is public.

## Known limits

- The plugin process does not use Node's permission flags yet, so code that imports `node:fs` or `node:net` itself is not stopped. The checks above cover everything that goes through the context.
- An approved host that later resolves to a local address is not checked.
- Call timeouts are fixed. There are no memory limits per plugin.
