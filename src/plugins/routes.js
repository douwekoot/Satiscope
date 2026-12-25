// HTTP routes of the plugin system: /api/plugins (list, change, restart) and /plugins/... (page files, SDK).
// Writes use the same guard as POST /api/settings. See docs/plugins.md and docs/client-api.md.
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const PUBLIC = fileURLToPath(new URL('../../public/', import.meta.url));
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
// A plugin page is its own sandboxed document: scripts and styles of its own, no network, no forms, no nested frames.
const PAGE_CSP = "sandbox allow-scripts; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' data:; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'";

function sendFile(res, file, body, extra = {}) {
    res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*', // the frame has an opaque origin: module scripts and fonts need CORS
        ...extra,
    });
    res.end(body);
}

/** Handle `p` if it belongs to the plugin system; resolves false when it does not. */
export async function pluginRoutes(host, p, req, res, {allowed, body, json}) {
    if (p === '/api/plugins') {
        if (req.method === 'GET') return json(res, host.info()), true;
        if (req.method === 'POST') {
            if (!allowed()) return json(res, {error: 'Not allowed'}, 403), true;
            const b = await body();
            if (!b) return true;
            try {
                return json(res, await host.setCheckList(b.checkList)), true;
            } catch (e) {
                return json(res, {error: e.message}, e.status ?? 500), true;
            }
        }
        return false;
    }
    const m = /^\/api\/plugins\/([a-z0-9-]+)(\/restart)?$/.exec(p);
    if (m && req.method === 'POST') {
        if (!allowed()) return json(res, {error: 'Not allowed'}, 403), true;
        const b = await body();
        if (!b) return true;
        try {
            return json(res, m[2] ? host.restart(m[1]) : await host.update(m[1], b)), true;
        } catch (e) {
            return json(res, {error: e.message}, e.status ?? 500), true;
        }
    }
    if (!p.startsWith('/plugins/') || req.method !== 'GET') return false;
    if (p === '/plugins/sdk.js' || p === '/plugins/sdk.css') {
        sendFile(res, p, await readFile(path.join(PUBLIC, p === '/plugins/sdk.js' ? 'plugin-sdk.js' : 'plugin-sdk.css')));
        return true;
    }
    const parts = p.slice('/plugins/'.length).split('/');
    let rel;
    try {
        rel = parts.slice(1).map(decodeURIComponent).join('/');
    } catch {
        rel = null;
    }
    const file = rel ? host.pageFile(parts[0], rel) : null;
    if (!file) {
        res.writeHead(404, {'Content-Type': 'text/plain'});
        res.end('Not found');
        return true;
    }
    sendFile(res, file, await readFile(file), {'Content-Security-Policy': PAGE_CSP});
    return true;
}
