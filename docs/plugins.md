# Plugins (proposal)

Status: proposal, nothing is built. This describes a documented way for others to extend Satiscope with alert rules, alert delivery and tip rules.

Version 1 ships core-side plugins only. Pages are planned for a later version and are described under "Pages (later)".

## Goals

- A plugin adds an alert rule, an alert delivery channel, a tip rule, or any mix of them.
- A plugin reads data through the companion's API and never talks to FRM.
- Installing a plugin means copying a folder, and the user approves what it may do.
- Plugins stay out of the way: a broken plugin never stops the core or the app.

## Not in scope

- AI features. Plugins follow the same rule as the product: tips and alerts are rule-based only.
- A plugin store, remote install or auto-update. Plugins are folders the user puts there.
- Pages in version 1.
- Changing the app's own pages, layout or design tokens.
- Writing to the game, the saves, the server or the settings.

## What a plugin can add

| Kind | What it does | Runs in |
|---|---|---|
| Alert rule | Looks at the summary and raises alerts. | The plugin process. |
| Alert delivery | Receives each alert batch and sends it somewhere (file, webhook, another app). | The plugin process. |
| Tip rule | Looks at the summary and returns tips. | The plugin process. |
| Page (later) | A new rail item with its own page. | The app, in a sandboxed frame. |

Tip rules stay deterministic. Their tips go through the same dedupe and grouping as the built-in ones in `src/tips.js`, and they are held while the game is paused.

## Where it lives

Each plugin is a folder in `%APPDATA%/Satiscope/plugins/<id>/`. The folder name must equal the manifest `id`.

```
plugins/
  webhook-alerts/
    plugin.json
    main.js
    data/            created by the core when the plugin has the storage permission
```

## Manifest

`plugin.json` is plain JSON and is read before any plugin code runs.

| Key | Required | Meaning |
|---|---|---|
| `id` | yes | Lowercase letters, digits and dashes. |
| `name` | yes | Shown in Settings. |
| `version` | yes | SemVer, as in `docs/versioning.md`. |
| `api` | yes | Plugin API version it was written for, a whole number. |
| `description` | yes | One sentence. |
| `author`, `license`, `homepage` | no | Shown in the plugin's details. |
| `permissions` | yes | List of permissions, see below. May be empty. |
| `core` | yes | `{ entry }`. A JS module that exports `rules`, `deliver` and/or `tips`. |
| `settings` | no | List of options `{ key, label, type, default }`; the app draws them in the plugin's details. |
| `page` | no | Later version. Ignored in version 1. |

Unknown keys are ignored. A manifest that fails validation is listed as broken and nothing from it loads.

## Permissions

The user sees the list and approves it when enabling the plugin. A plugin that asks for more in a later version must be approved again.

| Permission | Allows |
|---|---|
| `read:status` | `GET /api/status`, `/api/alerts`, `/api/tips`, SSE `status`, `alerts`, `tips`. |
| `read:live` | `GET /api/live`, `/api/doctor`, `/api/forecast`, `/api/resources`, SSE `live`. |
| `read:static` | `GET /api/static` (belts, nodes, collectibles). |
| `read:history` | `GET /api/history`. |
| `alerts:raise` | Raise alerts through the alert engine, so they follow quiet hours, pauses and reminders. |
| `alerts:deliver` | Receive every alert batch. |
| `tips:raise` | Return tips from a tip rule. |
| `storage` | Read and write the plugin's own `data/` folder, nothing else. |
| `net:<host>` | Outbound HTTPS to that exact host. One entry per host. |

Always refused, with no permission to grant it:

- Every write endpoint: settings, backups, game, server, areas, worlds, update.
- The FRM address and token, the server token, the update token.
- Reading or writing the game's save folder or `GameUserSettings.ini`.
- Plain HTTP, and any host that was not listed in the manifest and approved.

## Safety

- Plugins are off until the user turns them on. Satiscope ships with none.
- There is no network access without a `net:<host>` entry the user approved.
- Each plugin runs in its own child process, started with Node's permission flags where the supported Node version has them.
- The process talks to the core only over a message channel, and the core answers only what the plugin's permissions cover.
- The core adds the host check on every outbound request that goes through `ctx.fetch`.
- A plugin that crashes, hangs or sends a bad reply is stopped on its own, and the core and other plugins keep running.
- Plugin code must not call an AI service. The manifest rule is a policy check at review time, since the core cannot recognise it.
- A separate process limits mistakes, but it is not a guaranteed boundary against code that is meant to be hostile. The docs must tell users to install only plugins they trust.
- Because plugins only get core data, they add no FRM requests. This keeps the rule that nothing queries FRM beside the companion's own polling.
- The Electron renderer stays sandboxed: no preload, no IPC, only `http://127.0.0.1:<port>` loads.

## How the app loads plugins

1. `startCore` scans the plugin folder once at startup, after the server is up.
2. Each manifest is validated and checked against the settings key `plugins` (`{ <id>: { enabled, granted: [permissions] } }`).
3. An enabled plugin whose `granted` list covers its `permissions` is loaded. Otherwise it is listed as "needs approval".
4. The core starts one child process per plugin and calls `rules`, `deliver` and `tips` over the message channel.
5. A call that crashes, times out (5 s) or returns the wrong shape marks that plugin as failed.
6. A failed plugin is retried after 10 minutes or when the user presses Restart, like the endpoint quarantine in `src/source.js`.
7. Changes to the plugin folder take effect after a restart of the companion.

## API additions

| Endpoint | Returns |
|---|---|
| `GET /api/plugins` | `[{ id, name, version, state, permissions, granted, error }]`. `state` is `off`, `needs-approval`, `running` or `failed`. |
| `POST /api/plugins/<id>` | `{ enabled, granted }`. Same guard as `POST /api/settings`: same-Origin JSON only, saved to the settings file in use. |

SSE gets one new event, `plugins`, with the same body as `GET /api/plugins`. This section moves into `docs/client-api.md` when the feature is built.

Settings gets a Plugins section that lists each plugin with its state, permissions and options.

## Core-side module

The entry module exports any of three optional functions. Each gets a read-only context and must return quickly.

```js
// rules(summary, ctx)   -> array of alerts the engine should treat as problems
// deliver(batch, ctx)   -> called with each alert batch the engine fires
// tips(summary, ctx)    -> array of tips
```

An alert from `rules` has the same fields as the built-in ones: `kind`, `title`, `body`, `target`. Its `kind` must start with `plugin:<id>`. The engine fires it once, reminds it and counts it fixed with the same timers as built-in alerts.

A tip has the same fields as the built-in ones: `text`, `severity`, `topic`. Its `topic` must start with `plugin:<id>`.

`ctx` has `settings` (the plugin's own options), `fetch` (limited to approved hosts), `store` (the `data/` folder) and `log`.

## Example

A plugin that posts alerts to a webhook.

`plugin.json`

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

`main.js`

```js
export async function deliver(batch, ctx) {
  for (const alert of batch) {
    await ctx.fetch('https://hooks.example.com' + ctx.settings.path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: alert.title, body: alert.body }),
    });
  }
}
```

## Pages (later)

- A page plugin adds a rail item with its own page, under a Plugins group, at `#/plugin/<id>`.
- The page runs in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`, so it cannot call the API or read the app's storage directly.
- It reaches data through a `postMessage` bridge, and the app answers only what the plugin's permissions cover.
- Page plugins may use the app's Ant Design components. How they get them (a shared bundle or their own copy) is decided with the page version.
- The design rules in `docs/design-system.md` are recommended for pages, not required.

## Distribution

- In version 1 users copy a plugin folder by hand.
- Once the repo is public, plugins are reviewed and listed on a curated list. Plugins outside the list still work.

## Open questions

- Which Node version and permission flags the plugin process can rely on for network and file limits.
- Call timeout and memory limits per plugin.
- How a plugin author tests a plugin, for example a `--demo` run with the plugin enabled.
