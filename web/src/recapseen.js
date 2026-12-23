// When this window last had the app open, per world, so the recap can say what changed while you were away. The value
// from before this visit is kept for as long as the page lives; the stored one moves on while the app is visible.
import {storeKey} from './worldscope.js';

const before = new Map();

function read(key) {
    try {
        return Number(JSON.parse(localStorage.getItem(key))) || null;
    } catch {
        return null;
    }
}

export function markSeen(now = Date.now()) {
    const key = storeKey('sc-recap-seen');
    if (!before.has(key)) before.set(key, read(key));
    try {
        localStorage.setItem(key, JSON.stringify(now));
    } catch { /* storage full or blocked */
    }
}

export const seenBefore = () => before.get(storeKey('sc-recap-seen')) ?? null;
