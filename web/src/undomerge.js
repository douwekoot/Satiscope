// Undo that keeps what happened since. A shared board changes under you (friends add tasks), so Undo cannot put back
// the whole list from before. It puts back only what the undone action changed.
const idOf = (x) => (x && typeof x === 'object' ? x.key ?? x.id : undefined);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * before: the value before the action. after: the value right after it. current: the value now.
 * Returns current with the action's changes reverted; entries changed by others since are left as they are.
 */
export function revertChanges(before, after, current) {
    if (Array.isArray(before) && Array.isArray(after) && Array.isArray(current)) {
        if (![...before, ...after].every((x) => idOf(x) !== undefined)) return same(current, after) ? before : current;
        const b = new Map(before.map((x) => [idOf(x), x]));
        const a = new Map(after.map((x) => [idOf(x), x]));
        let out = [...current];
        for (const id of new Set([...b.keys(), ...a.keys()])) {
            if (same(b.get(id), a.get(id))) continue; // the action did not touch it
            const at = out.findIndex((x) => idOf(x) === id);
            if (b.has(id)) {
                if (at >= 0) out[at] = b.get(id);
                else out = [...out, b.get(id)];
            } else if (at >= 0) out.splice(at, 1);
        }
        return out;
    }
    if (before && after && current && [before, after, current].every((x) => typeof x === 'object' && !Array.isArray(x))) {
        const out = {...current};
        for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (same(before[k], after[k])) continue;
            if (k in before) out[k] = before[k];
            else delete out[k];
        }
        return out;
    }
    return same(current, after) ? before : current; // a single value: put back only if nobody changed it since
}
