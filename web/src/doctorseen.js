// When a doctor diagnosis is over and when it is back, without React (test/doctorseen.test.js).

/* Shown, or found and not old enough to show yet: after a start of the companion that is every diagnosis. */
const reported = (doc) => new Set([...(doc?.diagnoses || []).map((d) => d.key), ...(doc?.pendingKeys || [])]);

/* True when the doctor looked and did not find it. A save has no doctor data and a paused game no new data. */
export const doctorGone = (doc, key) => !!doc && !doc.paused && !reported(doc).has(key);

/* `seen`: { [diagnosis key]: when this occurrence began }, kept while the doctor reports it; null before the first use.
   A diagnosis that is new here began at its `since`; ticks from before that belong to an earlier time and don't count.
   Returns the same object when nothing changed. */
export function followSeen(doc, seen, now = Date.now()) {
    if (!doc || doc.paused) return seen;
    const next = {};
    for (const k of reported(doc)) if (seen && k in seen) next[k] = seen[k];
    for (const d of doc.diagnoses || []) next[d.key] ??= seen ? Math.min(d.since ?? now, now) : 0; // first use: ticks made so far count
    const same = seen && Object.keys(seen).length === Object.keys(next).length && Object.keys(next).every((k) => k in seen);
    return same ? seen : next;
}

/* The ticks (`fix:<diagnosis>:<n>` in `done`) that were made before the occurrence they stand beside. */
export function staleTicks(seen, done) {
    return Object.keys(done).filter((f) => f.startsWith('fix:') && typeof done[f] === 'number' && done[f] < (seen?.[f.slice(4, f.lastIndexOf(':'))] ?? 0));
}
