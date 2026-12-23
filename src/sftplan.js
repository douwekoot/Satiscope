// Satisfactory Tools plans (.sft files): read-only import, and the comparison with what the factory makes.
// A file holds comment lines (#) and one data line: "0" followed by base64 of a zlib-deflated JSON object
// { type: 'tabs', tabs: [production plan] }. A plan holds the request only (targets, inputs, recipe choices), not the
// solved factory, so Satiscope compares the targets per item with the world's production.
import {inflateSync} from 'node:zlib';

const MAX_TEXT = 2_000_000;
const MAX_JSON = 8_000_000;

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
    if (data[0] !== '0') throw new Error(`Unknown export version "${data[0]}".`);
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

/** The plans in a decoded export. */
export function sftPlans(parsed) {
    if (parsed?.type !== 'tabs' || !Array.isArray(parsed.tabs)) throw new Error('This export holds no production lines.');
    return parsed.tabs.map(planOf).filter(Boolean);
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function planOf(tab, i) {
    const req = tab?.request;
    if (!req || typeof req !== 'object') return null;
    const list = (a) => (Array.isArray(a) ? a : []);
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
