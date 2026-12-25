// Plugin manifests: what plugin.json may say, which permissions exist, and which API paths each permission opens.
// Pure, so the host, the routes and the tests share it. See docs/plugins.md.
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';

export const API_VERSION = 1;

export const PERMISSIONS = [
    'read:status', 'read:live', 'read:static', 'read:history',
    'problems:raise', 'alerts:raise', 'alerts:deliver', 'tips:raise', 'storage',
];

// API paths a plugin may read (GET, query string ignored) and the permission each needs. Nothing else is reachable.
const READ_PATHS = {
    '/api/status': 'read:status', '/api/alerts': 'read:status', '/api/tips': 'read:status',
    '/api/live': 'read:live', '/api/doctor': 'read:live', '/api/forecast': 'read:live', '/api/resources': 'read:live',
    '/api/static': 'read:static',
    '/api/history': 'read:history', '/api/history/info': 'read:history', '/api/history/items': 'read:history',
};

/** The permission that opens an API path, or null when no plugin may read it. */
export function pathPermission(p) {
    try {
        return READ_PATHS[new URL(p, 'http://127.0.0.1').pathname] ?? null;
    } catch {
        return null;
    }
}

// A host is a domain name with a letter-only last part: no IP addresses, no localhost, no ports.
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
export const validHost = (h) => typeof h === 'string' && HOST.test(h);

export function validPermission(p) {
    if (typeof p !== 'string') return false;
    return PERMISSIONS.includes(p) || (p.startsWith('net:') && validHost(p.slice(4)));
}

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const OPTION_TYPES = ['string', 'number', 'boolean'];

// A relative path inside the plugin folder, with forward slashes and no ".." parts.
function relPath(v, ext) {
    if (typeof v !== 'string' || !v || v.length > 120 || v.includes('\\') || v.startsWith('/') || /^[a-z]:/i.test(v)) return null;
    const parts = v.split('/');
    if (parts.some((s) => !s || s === '.' || s === '..')) return null;
    if (parts[0].toLowerCase() === 'data') return null; // written by the plugin and outside the checksum: never code or pages
    return ext.test(v) ? parts.join('/') : null;
}

const text = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);

/**
 * Check a parsed plugin.json found in folder `folder`. Returns { ok, manifest, errors }. Unknown keys are dropped.
 * The manifest is normalised: permissions de-duplicated, option defaults checked against their type.
 */
export function validateManifest(raw, folder) {
    const errors = [];
    const m = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
    if (!m) return {ok: false, manifest: null, errors: ['plugin.json is not an object']};
    const out = {};
    if (typeof m.id !== 'string' || !ID.test(m.id)) errors.push('id must be lowercase letters, digits and dashes');
    else if (m.id !== folder) errors.push(`id "${m.id}" must equal the folder name "${folder}"`);
    else out.id = m.id;
    out.name = text(m.name, 60);
    if (!out.name) errors.push('name is required (up to 60 characters)');
    if (typeof m.version !== 'string' || !SEMVER.test(m.version)) errors.push('version must be SemVer, like 1.0.0');
    else out.version = m.version;
    if (!Number.isInteger(m.api) || m.api < 1) errors.push('api must be a whole number');
    else if (m.api > API_VERSION) errors.push(`needs plugin API ${m.api}, this Satiscope has ${API_VERSION}`);
    else out.api = m.api;
    out.description = text(m.description, 200);
    if (!out.description) errors.push('description is required (one sentence, up to 200 characters)');
    for (const k of ['author', 'license', 'homepage']) if (typeof m[k] === 'string' && m[k].length <= 200) out[k] = m[k];

    if (!Array.isArray(m.permissions)) errors.push('permissions must be a list (it may be empty)');
    else {
        const bad = m.permissions.filter((p) => !validPermission(p));
        if (bad.length) errors.push(`unknown permission: ${bad.map(String).join(', ')}`);
        out.permissions = [...new Set(m.permissions.filter(validPermission))];
    }

    if (m.core !== undefined) {
        const entry = relPath(m.core?.entry, /\.(?:m?js)$/);
        if (!entry) errors.push('core.entry must be a .js file inside the plugin folder');
        else out.core = {entry};
    }
    if (m.page !== undefined) {
        const entry = relPath(m.page?.entry, /\.html?$/);
        const title = text(m.page?.title, 40);
        if (!entry || !entry.includes('/')) errors.push('page.entry must be an .html file inside its own folder, like page/index.html');
        else if (!title) errors.push('page.title is required (up to 40 characters)');
        else out.page = {entry, title, icon: typeof m.page.icon === 'string' && /^[a-z0-9-]{1,40}$/.test(m.page.icon) ? m.page.icon : null};
    }
    if (!out.core && !out.page && !errors.length) errors.push('the plugin needs a core.entry, a page or both');

    out.settings = [];
    if (m.settings !== undefined) {
        if (!Array.isArray(m.settings)) errors.push('settings must be a list');
        else {
            const seen = new Set();
            for (const s of m.settings) {
                const ok = s && /^[a-z][A-Za-z0-9]{0,30}$/.test(s.key) && !seen.has(s.key) && text(s.label, 80)
                    && OPTION_TYPES.includes(s.type) && typeof s.default === s.type;
                if (!ok) {
                    errors.push(`setting ${JSON.stringify(s?.key ?? null)} needs a unique key, a label, a type (string, number or boolean) and a default of that type`);
                    continue;
                }
                seen.add(s.key);
                out.settings.push({key: s.key, label: s.label.trim(), type: s.type, default: s.default});
            }
        }
    }
    return {ok: errors.length === 0, manifest: errors.length ? null : out, errors};
}

/** Option values for a plugin: stored values that still fit the manifest's options, else the defaults. */
export function settingValues(manifest, stored = {}) {
    const v = {};
    for (const s of manifest.settings) v[s.key] = typeof stored?.[s.key] === s.type ? stored[s.key] : s.default;
    return v;
}

/** SHA-256 over the plugin's files (names and contents, data/ left out), the way the curated list pins a reviewed plugin. */
export function folderChecksum(dir) {
    const h = createHash('sha256');
    const walk = (rel) => {
        const abs = path.join(dir, rel);
        for (const name of readdirSync(abs).sort()) {
            if (!rel && name === 'data') continue;
            const r = rel ? `${rel}/${name}` : name;
            if (statSync(path.join(dir, r)).isDirectory()) walk(r);
            else {
                h.update(`${r}\0`);
                h.update(readFileSync(path.join(dir, r)).toString('latin1').replace(/\r\n/g, '\n')); // same sum on any checkout
                h.update('\0');
            }
        }
    };
    walk('');
    return h.digest('hex');
}
