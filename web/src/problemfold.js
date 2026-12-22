// Ranking and folding of the problem lists (Dashboard and Doctor). Pure, so test/problemfold.test.js covers it.
//
// One orange means "needs attention", so the lists carry severity through order and grouping instead of colour:
//  - rank: no power and derailed first, stopped trains next, then the rest by how much is lost;
//  - fold: problems of one family (all the belt limits, all the lines an item does not arrive at) keep their biggest
//    FOLD_SHOW rows and the rest fold into one row, "+ 14 more belt limits", that opens in place.

export const FOLD_SHOW = 3;

const SEV_RANK = {red: 0, derailed: 1, hatch: 2, orange: 3, blocked: 4};
export const sevRank = (sev) => SEV_RANK[sev] ?? 3;

/* The size of a loss as a number: "−225 /min Rifle Ammo" is 225, "−12.5 MW Capacity" is 12.5. 0 when there is none. */
export function lossSize(text) {
    const m = /[−-]\s*([\d.,]+)/.exec(String(text ?? ''));
    return m ? Number(m[1].replace(/,/g, '')) || 0 : 0;
}

/* Biggest consequence first: severity, then size. The sort is stable, so equal rows keep the order they came in. */
export function rankProblems(rows) {
    return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => sevRank(a.sev) - sevRank(b.sev) || (b.size || 0) - (a.size || 0) || i - j).map(([r]) => r);
}

/* The family of a factory doctor diagnosis, or null when it should always show on its own row.
   `label` is the plural the fold row uses: "+ 14 more <label>". */
export function famOfDiagnosis(d) {
    if (!d) return null;
    if (d.kind === 'limit') return d.title === 'Pipe limit' ? {id: 'limit-pipe', label: 'pipe limits'} : {id: 'limit-belt', label: 'belt limits'};
    if (d.kind === 'delivery') return {id: 'delivery', label: 'items not arriving'};
    if (d.kind === 'supply') return {id: 'starved', label: 'starved lines'};
    return null;
}

/* Dashboard issue: a doctor diagnosis, an item that is short world-wide, or what one plugin reports. */
export function famOfIssue(i) {
    if (i?.doc) return famOfDiagnosis(i.doc);
    if (i?.item) return {id: 'short', label: 'items short'};
    if (i?.plugin) return {id: `plugin-${i.plugin.id}`, label: `from ${i.plugin.name}`};
    return null;
}

/* Folds the rows of one family beyond FOLD_SHOW into one fold row, placed after the family's last shown row.
   `open` is a Set of family ids the user opened; the family holding `curKey` in its hidden part opens too, so the picked
   row never disappears. A closed family gets {key: 'fold:<id>', fold: true, n, label}; an opened one with more than
   FOLD_SHOW rows ends in {key: 'fold:<id>', fold: true, isOpen: true} ("Show fewer"). */
export function foldRows(rows, famOf, open = new Set(), curKey = null) {
    const fams = new Map();
    for (const r of rows) {
        const fam = famOf(r);
        if (!fam) continue;
        const e = fams.get(fam.id) || {fam, rows: []};
        e.rows.push(r);
        fams.set(fam.id, e);
    }
    const closed = new Set();
    const hideKeys = new Set();
    for (const [id, e] of fams) {
        if (e.rows.length <= FOLD_SHOW) continue;
        const hide = e.rows.slice(FOLD_SHOW);
        if (open.has(id) || hide.some((r) => r.key === curKey)) continue;
        closed.add(id);
        for (const r of hide) hideKeys.add(r.key);
    }
    const out = [];
    for (const r of rows) {
        if (hideKeys.has(r.key)) continue;
        out.push(r);
        const fam = famOf(r);
        if (!fam) continue;
        const e = fams.get(fam.id);
        if (e.rows.length <= FOLD_SHOW) continue;
        const lastShown = closed.has(fam.id) ? e.rows[FOLD_SHOW - 1] : e.rows[e.rows.length - 1];
        if (r !== lastShown) continue;
        out.push(closed.has(fam.id)
            ? {key: `fold:${fam.id}`, fold: true, fam: fam.id, n: e.rows.length - FOLD_SHOW, label: fam.label}
            : {key: `fold:${fam.id}`, fold: true, fam: fam.id, isOpen: true, n: e.rows.length - FOLD_SHOW, label: fam.label});
    }
    return out;
}
