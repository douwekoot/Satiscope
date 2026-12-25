// Undo that keeps what happened since. A shared board changes under you (friends add tasks), so Undo cannot put back
// the whole list from before. It puts back only what the undone action changed.
import {merge3} from './boardmerge.js';

const idOf = (x) => (x && typeof x === 'object' ? x.key ?? x.id : undefined);
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
// The order of the fields does not count: a merge on the board may change it.
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : isMap(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** One entry after Undo (undefined = not there). `fields`: an entry that is not there counts as one without fields. */
function revertEntry(b, a, c, fields) {
    if (same(b, a)) return c; // the action did not touch it
    if (same(c, a)) return b;
    if (b !== undefined && a !== undefined) return c === undefined ? c : merge3(a, b, c); // deleted by others since: stays deleted
    if (!fields || ![b ?? {}, a ?? {}, c].every(isMap)) return c;
    const out = merge3(a ?? {}, b ?? {}, c);
    return Object.keys(out).length ? out : undefined;
}

/**
 * before: the value before the action. after: the value right after it. current: the value now.
 * Returns current with the action's changes reverted. What others changed since is left as it is, field by field.
 */
export function revertChanges(before, after, current) {
    if (Array.isArray(before) && Array.isArray(after) && Array.isArray(current)) {
        if (![...before, ...after].every((x) => idOf(x) !== undefined)) return same(current, after) ? before : current;
        const b = new Map(before.map((x) => [idOf(x), x]));
        const a = new Map(after.map((x) => [idOf(x), x]));
        const out = [...current];
        const ids = [...b.keys()];
        for (const id of new Set([...ids, ...a.keys()])) {
            const at = out.findIndex((x) => idOf(x) === id);
            const entry = revertEntry(b.get(id), a.get(id), out[at], false);
            if (at >= 0) out.splice(at, 1, ...(entry === undefined ? [] : [entry]));
            else if (entry !== undefined) { // back in its place: after the nearest one that stood before it
                const prev = ids.slice(0, ids.indexOf(id)).reverse().map((k) => out.findIndex((x) => idOf(x) === k)).find((i) => i >= 0);
                out.splice((prev ?? -1) + 1, 0, entry);
            }
        }
        return out;
    }
    if (isMap(before) && isMap(after) && isMap(current)) {
        const out = {...current};
        for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
            const entry = revertEntry(before[k], after[k], current[k], true);
            if (entry === undefined) delete out[k];
            else out[k] = entry;
        }
        return out;
    }
    return same(current, after) ? before : current; // a single value: put back only if nobody changed it since
}
