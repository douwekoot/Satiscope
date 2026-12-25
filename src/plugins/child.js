// Entry of a plugin's own process (started by host.js with child_process.fork). It loads the plugin's core module and
// answers the core's calls. Everything it needs from outside (network, API data, its data folder) goes through the
// core over the message channel, where the permissions are checked. host.js starts it with Node's permission model on, and
// lockDown() takes away what that model leaves open (network modules, signals to other processes). It stops mistakes, not
// hostile code, which can still get `process` back through Node's own objects. See docs/plugins.md.
import * as nodeModule from 'node:module';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const proc = process; // plugin code is not handed `process` (lockDown)
const send = (m) => proc.send?.(m);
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

// Node modules a plugin may import: plain helpers only. Files, network, processes and threads go through ctx or not at all.
const SAFE_MODULES = new Set(['assert', 'assert/strict', 'buffer', 'crypto', 'events', 'path', 'path/posix', 'path/win32',
    'punycode', 'querystring', 'string_decoder', 'timers', 'timers/promises', 'url', 'util', 'util/types', 'zlib']);

/** Leave the plugin only its own modules and the safe ones above, and none of the globals that reach outside. */
function lockDown(root) {
    if (typeof nodeModule.registerHooks !== 'function') throw new Error('plugins need Node 22.15 or newer');
    nodeModule.registerHooks({
        resolve(specifier, context, next) {
            const r = next(specifier, context);
            if (r.url.startsWith('node:')) {
                if (!SAFE_MODULES.has(r.url.slice(5))) throw new Error(`${specifier} is not available to plugins`);
                return r;
            }
            const rel = r.url.startsWith('file:') ? path.relative(root, fileURLToPath(r.url)) : null;
            if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`${specifier} is outside the plugin's folder`);
            // data/ is not part of the reviewed checksum, so nothing in it may run
            if (/^data[\\/]/i.test(rel)) throw new Error(`${specifier} is in data/, which holds no code`);
            return r;
        },
        // Always an ES module: a CommonJS one would get `require` and Node's module loader.
        load: (url, context, next) => next(url, /\.m?js$/i.test(url) ? {...context, format: 'module'} : context),
    });
    // A plugin that skips ctx.fetch fails loudly instead of skipping the host check.
    for (const k of ['fetch', 'WebSocket', 'EventSource', 'process']) delete globalThis[k];
}

let mod = null;
let ctx = null;

proc.on('message', async (m) => {
    if (m.t === 'init') {
        ctx = ctxOf(m.settings, m.permissions);
        try {
            lockDown(m.root);
            mod = await import(pathToFileURL(m.entry).href);
            send({t: 'ready', exports: ['problems', 'rules', 'deliver', 'tips'].filter((k) => typeof mod[k] === 'function')});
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

proc.on('disconnect', () => proc.exit(0));
