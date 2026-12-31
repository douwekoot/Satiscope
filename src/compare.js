// Compare our mod's answers with FRM's, field by field, for the fields Satiscope reads (src/contract.js). A check for
// developing the mod (`npm start -- --compare`): nothing it reads reaches the app.
// The two are never read at the same instant, so every endpoint is asked FRM, mod, FRM. A mod value differs only when it
// matches neither FRM answer, or for numbers when it lies outside the two by more than the tolerance for its unit.
// Both are read through their own FrmSource queue, so FRM still gets one request at a time.

import {CONTRACT} from './contract.js';

const ONE = 'answer'; // the key of an endpoint that is one object

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const absent = (v) => v === undefined || v === null || v === '';

function asArray(v) {
    if (Array.isArray(v)) return v;
    if (typeof v !== 'string') return null;
    try {
        const parsed = JSON.parse(v);
        return Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

const seconds = (s) => {
    const m = /^(\d+):(\d\d):(\d\d)$/.exec(s);
    return m ? m[1] * 3600 + m[2] * 60 + Number(m[3]) : null;
};

/** The contract fields that hold a value themselves (not the object or list around other fields). */
function leaves(fields) {
    return fields.filter((f) => !fields.some((o) => o.path.startsWith(`${f.path}.`) || o.path.startsWith(`${f.path}[]`)));
}

// List items are matched by name where they have one, since two sources may list them in another order.
function itemKeys(items) {
    const seen = new Map();
    return items.map((item, i) => {
        const name = item?.Name ?? item?.FuelName;
        const key = typeof name === 'string' && name ? name : String(i);
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        return n > 1 ? `${key} #${n}` : key;
    });
}

// The ends of a belt, pipe, rail or cable. The points between them are each source's own choice.
function ends(record) {
    const spline = asArray(record.SplineData);
    const pair = spline && spline.length >= 2 ? [spline[0], spline.at(-1)] : [record.location0, record.location1];
    return pair.every(isObject) ? pair : null;
}

/** One record as a Map of `path as written for this record` -> {path: contract path, unit, value}. */
function flatten(record, spec) {
    const out = new Map();
    let fields = leaves(spec.fields);
    if (spec.requireLine) {
        fields = fields.filter((f) => !/^(SplineData|location[01])\b/.test(f.path));
        const pair = ends(record);
        if (pair) out.set('ends', {path: 'ends', unit: 'ends', value: pair});
    }
    for (const f of fields) {
        const segments = f.path.split('.');
        const walk = (cur, i, at) => {
            if (!isObject(cur)) return;
            const isList = segments[i].endsWith('[]');
            const key = isList ? segments[i].slice(0, -2) : segments[i];
            const here = at ? `${at}.${key}` : key;
            const last = i === segments.length - 1;
            const value = cur[key];
            if (isList) {
                const items = asArray(value);
                if (!items) return;
                // A list of plain values is a set: compared as a whole, in any order.
                if (last) {
                    out.set(here, {path: f.path, unit: f.unit, value: JSON.stringify([...items].sort())});
                    return;
                }
                const keys = itemKeys(items);
                items.forEach((item, n) => walk(item, i + 1, `${here}[${keys[n]}]`));
                return;
            }
            if (!last) return walk(value, i + 1, here);
            if (absent(value)) return;
            const list = f.type === 'array' || f.type === 'array-or-json-string' ? asArray(value) : null;
            out.set(here, {path: f.path, unit: f.unit, value: list ? JSON.stringify(list) : value});
        };
        walk(record, 0, '');
    }
    return out;
}

function tolerance(unit, magnitude) {
    if (unit === 'cm') return 100;
    if (unit.startsWith('percent') || unit === 'HP (0-100)') return 1;
    if (unit === 'none' || unit === 'count' || unit === 'coupons') return 0; // ids, priorities, counts
    return Math.max(0.1, magnitude * 0.01);
}

const near = (a, b) => ['x', 'y', 'z'].every((k) => typeof a[k] !== 'number' || typeof b[k] !== 'number' || Math.abs(a[k] - b[k]) <= 100);
const sameEnds = (a, b) => (near(a[0], b[0]) && near(a[1], b[1])) || (near(a[0], b[1]) && near(a[1], b[0]));

/** Does the mod's value match what FRM said just before and just after it? */
function matches(unit, mod, before, after) {
    const frm = [before, after];
    if (absent(mod)) return frm.some(absent);
    if (unit === 'ends') return frm.some((v) => !absent(v) && sameEnds(mod, v));
    if (frm.some((v) => v === mod)) return true;
    let values = [mod, ...frm.filter((v) => !absent(v))];
    if (unit === 'HH:MM:SS') values = values.map((v) => seconds(v));
    if (values.length < 2 || !values.every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
    const [m, ...others] = values;
    if (unit === 'degrees') return others.some((v) => Math.abs(((m - v) % 360 + 540) % 360 - 180) <= 5);
    const lo = Math.min(...others);
    const hi = Math.max(...others);
    const slack = unit === 'HH:MM:SS' ? 10 : tolerance(unit, Math.max(Math.abs(lo), Math.abs(hi)));
    return m >= lo - slack && m <= hi + slack;
}

function rowsOf(endpoint, spec, answer) {
    const list = Array.isArray(answer) ? answer.filter(isObject) : isObject(answer) ? [answer] : [];
    const has = (name) => spec.fields.some((f) => f.path === name);
    const by = has('ID') ? 'ID' : endpoint === 'getPower' ? 'CircuitGroupID' : endpoint === 'getProdStats' ? 'Name' : null;
    const rows = new Map();
    for (const [i, record] of list.entries()) {
        const base = by ? String(record[by] ?? i) : i ? `${ONE} ${i + 1}` : ONE;
        let key = base;
        for (let n = 2; rows.has(key); n++) key = `${base} #${n}`;
        rows.set(key, record);
    }
    return rows;
}

/**
 * One endpoint: the mod's answer against FRM's answers from just before and just after it.
 * Rows that FRM only had in one of its two answers came or went meanwhile and are not counted as missing.
 */
export function compareAnswers(endpoint, mod, frmBefore, frmAfter) {
    const spec = CONTRACT[endpoint];
    const m = rowsOf(endpoint, spec, mod);
    const a = rowsOf(endpoint, spec, frmBefore);
    const b = rowsOf(endpoint, spec, frmAfter);
    const onlyMod = [...m.keys()].filter((k) => !a.has(k) && !b.has(k));
    const onlyFrm = [...a.keys()].filter((k) => b.has(k) && !m.has(k));
    const fields = new Map();
    let rows = 0;
    for (const [key, record] of m) {
        if (!a.has(key) && !b.has(key)) continue;
        rows++;
        const mine = flatten(record, spec);
        const before = flatten(a.get(key) ?? b.get(key), spec);
        const after = flatten(b.get(key) ?? a.get(key), spec);
        for (const at of new Set([...mine.keys(), ...before.keys(), ...after.keys()])) {
            const {path, unit} = mine.get(at) ?? before.get(at) ?? after.get(at);
            const values = [mine, before, after].map((side) => side.get(at)?.value);
            if (matches(unit, ...values)) continue;
            if (!fields.has(path)) fields.set(path, []);
            fields.get(path).push({row: key, at, mod: values[0] ?? null, frm: values[2] ?? values[1] ?? null});
        }
    }
    return {
        rows,
        onlyMod,
        onlyFrm,
        fields: [...fields].map(([path, values]) => ({path, values})).sort((x, y) => x.path.localeCompare(y.path)),
    };
}

/**
 * Read every endpoint from both and compare. `mod` and `frm` are fetch functions that each queue their own requests
 * (FrmSource.fetch). Throws when either one can't be reached at all. An endpoint the mod does not offer, or that one of
 * them does not answer, is listed instead of compared.
 */
export async function runCompare({mod, frm, endpoints, timeoutMs = 20000, now = Date.now}) {
    const info = [].concat(await mod('getSatiscopeInfo', {timeoutMs}))[0] ?? {};
    const offered = new Set(Array.isArray(info.endpoints) ? info.endpoints : []);
    const session = async (read) => [].concat(await read('getSessionInfo', {timeoutMs}))[0] ?? {};
    const theirs = await session(frm);
    const mine = await session(mod);
    if (mine.SessionName !== theirs.SessionName) {
        throw new Error(`The mod and FRM name different worlds ("${mine.SessionName}" and "${theirs.SessionName}").`);
    }
    const report = {
        at: new Date(now()).toISOString(),
        mod: info.mod ?? null,
        world: mine.SessionName ?? null,
        paused: !!theirs.IsPaused,
        notInMod: [],
        errors: {},
        endpoints: {},
    };
    for (const endpoint of endpoints) {
        if (!offered.has(endpoint)) {
            report.notInMod.push(endpoint);
            continue;
        }
        let from = 'FRM';
        try {
            const before = await frm(endpoint, {timeoutMs});
            from = 'mod';
            const answer = await mod(endpoint, {timeoutMs});
            from = 'FRM';
            const after = await frm(endpoint, {timeoutMs});
            report.endpoints[endpoint] = compareAnswers(endpoint, answer, before, after);
        } catch (e) {
            report.errors[endpoint] = `${from}: ${e.message}`;
        }
    }
    return report;
}

const short = (v) => {
    const s = JSON.stringify(v);
    return s.length > 60 ? `${s.slice(0, 57)}...` : s;
};

/** The report as console lines: one per endpoint, then one per field that differs, with an example. */
export function formatReport(report) {
    const lines = [`Compared mod ${report.mod ?? '?'} with FRM in "${report.world}"${report.paused ? ' (game paused)' : ''}.`];
    let differing = 0;
    for (const [endpoint, r] of Object.entries(report.endpoints)) {
        const count = r.fields.reduce((n, f) => n + f.values.length, 0) + r.onlyMod.length + r.onlyFrm.length;
        if (count) differing++;
        lines.push(`${endpoint}: ${r.rows} in both, ${count ? `${count} differences` : 'same'}`);
        if (r.onlyMod.length) lines.push(`  only in the mod: ${r.onlyMod.length}, such as ${r.onlyMod.slice(0, 3).join(', ')}`);
        if (r.onlyFrm.length) lines.push(`  only in FRM: ${r.onlyFrm.length}, such as ${r.onlyFrm.slice(0, 3).join(', ')}`);
        for (const f of r.fields) {
            const e = f.values[0];
            lines.push(`  ${f.path}: ${f.values.length}, such as ${e.row}: mod ${short(e.mod)}, FRM ${short(e.frm)}`);
        }
    }
    for (const [endpoint, message] of Object.entries(report.errors)) lines.push(`${endpoint}: not compared (${message})`);
    if (report.notInMod.length) lines.push(`Not in the mod: ${report.notInMod.join(', ')}`);
    lines.push(`${differing} of ${Object.keys(report.endpoints).length} compared endpoints differ.`);
    if (!report.paused) lines.push('A paused game gives fewer differences that come from timing.');
    return lines;
}
