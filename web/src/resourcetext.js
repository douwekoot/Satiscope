// Resources page wording: a shortfall is one terse line, "−42/min Iron Plate, build more lines": the size, then what to
// do. No sentences. The Add to Work task is the same line plus where (see taskText). Pure, tested in test/resourcetext.test.js.
const MINUS = '−';
const num = (n) => Number(n).toLocaleString('en-US', {maximumFractionDigits: 1});

/* A world-wide shortfall of an item at full speed. `row` is a resourcesOf row, `from` the area with most spare (or null). */
export function shortLine(row, from = null) {
    const n = Math.abs(row.netMax);
    const act = row.raw ? 'add miners' : 'build more lines';
    return `${MINUS}${num(n)}/min ${row.name}, ${from ? `${act} or take from ${from.name}` : act}`;
}

/* A shortfall of one need in the build check (an entry of checkNeeds().needs). */
export function needLine(n) {
    const rate = n.kind === 'rate';
    const act = n.raw ? 'add miners' : rate ? 'build more lines' : 'build or bring more';
    const from = n.sources?.[0];
    return `${MINUS}${num(n.short)}${rate ? '/min' : ''} ${n.name}, ${from ? `take from ${from.name}` : act}`;
}

/* The Work task for a short item: the line, then where it applies in brackets. */
export function taskText(line, where) {
    return where ? `${line} (${where})` : line;
}

/* The Work task of one plan target. Plans with the same name (unnamed ones become "Plan 1") are told apart by their file,
   and by their place in it. `plans`: every plan on the page. */
export function planTaskKey(p, item, plans) {
    const same = plans.filter((x) => x.name === p.name);
    if (same.length < 2) return `plan:${p.name}:${item}`;
    const n = same.filter((x) => x.file === p.file).indexOf(p);
    return `plan:${p.file}:${p.name}${n > 0 ? ` (${n + 1})` : ''}:${item}`;
}
