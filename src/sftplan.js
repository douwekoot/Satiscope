// Satisfactory Tools plans (.sft files): read-only import, and the comparison with what the factory makes.
// A file holds comment lines (#) and one data line: a format character, then base64 of zlib-deflated JSON.
// "1", the current tools (github.com/SatisfactoryTools/SFTools): { type: 'sftools-plans', roots: [{ type: 'plan' |
// 'folder', node }] }; a plan node has { name, data (JSON string), subplans }, a folder { children, plans }.
// "0", the old tools (greeny/SatisfactoryTools): { type: 'tabs', tabs: [{ metadata, request }] }.
// Both hold the request (targets, inputs, recipe choices), so Satiscope compares the targets per item with the
// world's production.
import {inflateSync} from 'node:zlib';

const MAX_TEXT = 2_000_000;
const MAX_JSON = 32_000_000; // current exports also carry each plan's drawn graph

/** "Desc_IronPlate_C" -> "Iron Plate", for items the recipe book does not know (mods, no game install). */
export function itemFromClass(cls) {
    return String(cls ?? '').replace(/^Desc_/, '').replace(/_C$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
}

const NOT_SFT = 'This is not a Satisfactory Tools export.';

/** The base64 data line of an .sft file's text, checked. Also used by the public demo (web/demo/shim.js). */
export function sftData(text) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('The file is empty.');
    if (text.length > MAX_TEXT) throw new Error('The file is too large.');
    const data = text.split('\n').map((l) => l.trim()).filter((l) => l && l[0] !== '#').join('');
    if (!data) throw new Error(NOT_SFT);
    if (data[0] !== '0' && data[0] !== '1') throw new Error(/\d/.test(data[0]) ? `Unknown export version "${data[0]}".` : NOT_SFT);
    return data.slice(1);
}

/** All plans in an .sft file's text. Throws an Error with a short reason when it is not one. */
export function parseSft(text) {
    const data = sftData(text);
    let parsed;
    try {
        parsed = JSON.parse(inflateSync(Buffer.from(data, 'base64'), {maxOutputLength: MAX_JSON}).toString('utf8'));
    } catch {
        throw new Error(NOT_SFT);
    }
    return sftPlans(parsed);
}

/** Plans read earlier and sent back to compare again (the page keeps these, not the whole file), checked. */
export function cleanPlans(input) {
    if (!Array.isArray(input)) throw new Error(NOT_SFT);
    const text = (v) => String(v ?? '').slice(0, 200);
    const rates = (a) => list(a).filter((p) => p?.item && num(p.perMin) > 0).map((p) => ({item: text(p.item), perMin: num(p.perMin)}));
    return input.filter((p) => p && typeof p === 'object').map((p) => ({
        name: text(p.name), targets: rates(p.targets), otherTargets: Math.max(0, num(p.otherTargets)),
        inputs: rates(p.inputs), alternates: list(p.alternates).map(text),
    }));
}

/** The plans in a decoded export. */
export function sftPlans(parsed) {
    if (parsed?.type === 'tabs' && Array.isArray(parsed.tabs)) return parsed.tabs.map(tabPlan).filter(Boolean);
    if (parsed?.type === 'sftools-plans' && Array.isArray(parsed.roots)) {
        const plans = parsed.roots.flatMap((r) => (r?.type === 'folder' ? folderPlans(r.node) : [nodePlan(r?.node)])).filter(Boolean);
        plans.forEach((p, i) => { p.name ||= `Plan ${i + 1}`; });
        if (plans.length) return plans;
    }
    throw new Error('This export holds no production lines.');
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const list = (a) => (Array.isArray(a) ? a : []);

function tabPlan(tab, i) {
    const req = tab?.request;
    if (!req || typeof req !== 'object') return null;
    return {
        name: String(tab.metadata?.name ?? '') || `Plan ${i + 1}`,
        targets: list(req.production).filter((p) => p?.item && p.type === 'perMinute' && num(p.amount) > 0)
            .map((p) => ({item: String(p.item), perMin: num(p.amount)})),
        // Targets given as "max" or by ratio have no fixed rate here; they are counted so the screen can say so.
        otherTargets: list(req.production).filter((p) => p?.item && p.type !== 'perMinute').length,
        inputs: list(req.input).filter((p) => p?.item && num(p.amount) > 0).map((p) => ({item: String(p.item), perMin: num(p.amount)})),
        alternates: list(req.allowedAlternateRecipes).map(String),
    };
}

// A subplan only feeds its parent plan, so just the plans themselves are listed, out of every folder.
function folderPlans(folder) {
    return [...list(folder?.plans).map(nodePlan), ...list(folder?.children).flatMap(folderPlans)];
}

function nodePlan(node) {
    let data;
    try {
        data = JSON.parse(node.data);
    } catch {
        return null;
    }
    if (!data || typeof data !== 'object') return null;
    const targets = [];
    let otherTargets = 0;
    for (const r of list(data.requests)) {
        const item = String(r?.itemClassName ?? '');
        if (!item) continue;
        // "maximise" keeps an ignored rate; the rate the tools reached is stored beside the plan once calculated.
        const perMin = num(r.mode === 'maximise' ? data.metadata?.achievedMaximums?.[item] : r.ratePerMinute);
        // "__power_target" (MW) and "__sink_points_target" are not items.
        if (item.startsWith('__') || (r.mode === 'maximise' && perMin <= 0)) otherTargets++;
        else if (perMin > 0) targets.push({item, perMin});
    }
    return {
        name: String(node.name ?? ''),
        targets,
        otherTargets,
        inputs: list(data.inputs).filter((p) => p?.itemClassName && !p.infinite && num(p.amount) > 0)
            .map((p) => ({item: String(p.itemClassName), perMin: num(p.amount)})),
        alternates: list(data.settings?.enabledRecipes).map(String).filter((c) => c.includes('Alternate')),
    };
}

/**
 * Plans against the world: for each target the rate the world makes now, what is left after what the world uses,
 * and the gap. `items` is `resourcesOf(...).items`; `book` a RecipeBook for item names.
 */
export function comparePlans(plans, items, book) {
    const byName = new Map(items.map((r) => [r.name, r]));
    const name = (cls) => book?.itemName?.(cls) ?? itemFromClass(cls);
    return plans.map((p) => {
        const targets = p.targets.map((t) => {
            const n = name(t.item);
            const r = byName.get(n);
            const made = r?.made ?? 0;
            const net = r ? r.net : 0;
            const gap = Math.max(0, Math.round((t.perMin - net) * 10) / 10);
            return {item: t.item, name: n, perMin: t.perMin, made, net, gap, state: gap === 0 ? 'met' : made > 0 ? 'short' : 'missing'};
        });
        return {
            name: p.name, otherTargets: p.otherTargets, alternates: p.alternates.length,
            inputs: p.inputs.map((i) => ({item: i.item, name: name(i.item), perMin: i.perMin})),
            targets,
            met: targets.filter((t) => t.state === 'met').length,
        };
    });
}
