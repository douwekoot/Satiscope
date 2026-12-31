// Putting the parts of a share through satiscope.app together (pure, runs in the viewer and in the app). What arrives is
// another computer's data: the caller cleans it (src/friendshape.js).
import {cleanHistory} from './friendshape.js';
import {METRICS} from './metrics.js';

/** /api/live with the players' inventories, which only some links can open. */
export function liveWithInventories(live, inv) {
    if (!Array.isArray(live?.players)) return live;
    const byName = new Map((Array.isArray(inv?.players) ? inv.players : []).map((p) => [p?.name, p?.inv]));
    return {...live, players: live.players.map((p) => (byName.get(p?.name) ? {...p, inv: byName.get(p.name)} : p))};
}

/** The saved history: the finer last day takes over from the month that friend links get. */
export function mergeHistory(parts, friend) {
    const sets = [friend ? parts.history31 : null, parts.history].filter(Boolean).map(cleanHistory);
    const out = {t: [], series: Object.fromEntries(Object.keys(METRICS).map((k) => [k, []]))};
    for (const [i, part] of sets.entries()) {
        const until = sets[i + 1]?.t[0] ?? Infinity;
        part.t.forEach((t, at) => {
            if (t >= until) return;
            out.t.push(t);
            for (const k of Object.keys(METRICS)) out.series[k].push(part.series[k]?.[at] ?? null);
        });
    }
    return out;
}
