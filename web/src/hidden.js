// Undo for the hidden problems (`sc-hidden`). Pure but for localStorage, tested in test/hidden.test.js.
import {storeKey} from './worldscope.js';

/** Returns the Undo of one action: puts back only the problems it changed, in the list as it is stored by then. */
export function undoHidden(before, after, set) {
    const key = storeKey('sc-hidden');
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    return () => {
        let out = {...after};
        try {
            out = JSON.parse(localStorage.getItem(key)) ?? out;
        } catch { /* storage blocked: the list right after the action */
        }
        for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (same(before[k], after[k]) || !same(out[k], after[k])) continue; // not touched, or changed again since
            if (before[k] === undefined) delete out[k]; else out[k] = before[k];
        }
        set(out);
    };
}
