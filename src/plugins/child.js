// Entry of a plugin's own process (started by host.js with child_process.fork). It loads the plugin's core module and
// answers the core's calls. Everything it needs from outside (network, API data, its data folder) goes through the
// core over the message channel, where the permissions are checked. See docs/plugins.md.
import {pathToFileURL} from 'node:url';

const send = (m) => process.send?.(m);
const waiting = new Map();
let seq = 0;

// Ask the core for something and wait for its answer.
const ask = (op, args) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, {resolve, reject});
    send({t: 'ask', id, op, args});
});

const NO_BODY = new Set([101, 204, 205, 304]);
const ctxOf = (settings, perms) => ({
    settings,
    log: (...a) => send({t: 'log', text: a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ').slice(0, 500)}),
    // fetch through the core: https only, only hosts the user approved, redirects are not followed.
    fetch: async (url, init = {}) => {
        const r = await ask('fetch', {url: String(url), init: {method: init.method, headers: init.headers, body: init.body}});
        return new Response(NO_BODY.has(r.status) ? null : r.body, {status: r.status, statusText: r.statusText, headers: r.headers});
    },
    // A read-only API path the plugin's permissions cover, answered as parsed JSON.
    get: (path) => ask('get', {path: String(path)}),
    store: perms.includes('storage') ? {
        read: (name) => ask('read', {name}),
        write: (name, text) => ask('write', {name, text}),
    } : null,
});

let mod = null;
let ctx = null;

process.on('message', async (m) => {
    if (m.t === 'init') {
        delete globalThis.fetch; // a plugin that calls fetch directly fails loudly instead of skipping the host check
        ctx = ctxOf(m.settings, m.permissions);
        try {
            mod = await import(pathToFileURL(m.entry).href);
            send({t: 'ready', exports: ['rules', 'deliver', 'tips'].filter((k) => typeof mod[k] === 'function')});
        } catch (e) {
            send({t: 'fatal', error: `Could not load: ${e.message}`});
        }
    } else if (m.t === 'call') {
        try {
            const fn = mod?.[m.fn];
            send({t: 'result', id: m.id, result: typeof fn === 'function' ? await fn(m.arg, ctx) : null});
        } catch (e) {
            send({t: 'result', id: m.id, error: String(e?.message ?? e).slice(0, 300)});
        }
    } else if (m.t === 'answer') {
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        if (!w) return;
        if (m.error) w.reject(new Error(m.error));
        else w.resolve(m.result);
    }
});

process.on('disconnect', () => process.exit(0));
