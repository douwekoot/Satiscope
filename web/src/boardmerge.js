// Merges two edits of one Work store that started from the same value (`base`): what each side added, changed or removed
// is kept. Where both changed the same field, `local` wins. Lists are matched by key or id, objects by name. Pure.
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const idOf = (x) => (isObj(x) ? x.key ?? x.id ?? JSON.stringify(x) : JSON.stringify(x));

// Maps of entries: undefined = not there.
function mergeEntries(base, server, local) {
    const out = new Map();
    for (const k of new Set([...server.keys(), ...local.keys()])) {
        const b = base.get(k), s = server.get(k), l = local.get(k);
        if (s !== undefined && l !== undefined) out.set(k, merge3(b, s, l));
        else if (s === undefined) {
            if (b === undefined || !same(b, l)) out.set(k, l); // new here, or edited here after the other side removed it
        } else if (b === undefined || !same(b, s)) out.set(k, s);
    }
    return out;
}

const byId = (list) => new Map((list || []).map((x) => [idOf(x), x]));

function mergeLists(base, server, local) {
    const b = byId(base), s = byId(server), l = byId(local);
    const merged = mergeEntries(b, s, l);
    const common = (m) => [...m.keys()].filter((k) => b.has(k) && l.has(k));
    const first = same(common(b), common(l)) ? s : l; // moved here: this side's order
    const order = new Set([...first.keys(), ...s.keys(), ...l.keys()]);
    return [...order].filter((k) => merged.has(k)).map((k) => merged.get(k));
}

export function merge3(base, server, local) {
    if (same(server, local) || same(local, base)) return server;
    if (same(server, base)) return local;
    if (Array.isArray(local) && (server == null || Array.isArray(server))) return mergeLists(Array.isArray(base) ? base : [], server || [], local);
    if (isObj(local) && (server == null || isObj(server))) {
        const m = (v) => new Map(Object.entries(isObj(v) ? v : {}));
        return Object.fromEntries(mergeEntries(m(base), m(server), m(local)));
    }
    return local;
}
