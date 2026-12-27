// The docs search, on the page and in the tests. No library: the whole index is a few dozen sections.
// An index entry is one section: {url, page, title, words, text}. `words` are extra search words from the Markdown.

const SKIP = new Set('a an and are can cannot do does for from how i in is it my of on or the to what when where which why with you your'.split(' '));

const plain = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
// A version such as 1.0.0 or 0.1-a2 is one word.
const split = (s) => plain(s).match(/\d+(?:\.\d+)+(?:-[a-z]+\d*)?|(?!v\d+\.)[a-z0-9]+/g) ?? [];

/** The words of a query that say something, or all of them when none does. */
export function terms(query) {
    const all = split(query);
    const kept = all.filter((w) => !SKIP.has(w));
    return [...new Set(kept.length ? kept : all)];
}

/** Is `b` one typing mistake away from `a`: a letter wrong, missing, extra or swapped with its neighbour? */
export function near(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const rest = (x, n) => x.slice(i + n);
    return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1)
        || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, 2) === rest(b, 2));
}

function hit(term, words) {
    const stem = term.length > 3 ? term.replace(/s$/, '') : term; // "backups" also finds "backup"
    let best = 0;
    for (const w of words) {
        if (w === term || w === stem) return 4;
        if (w.startsWith(stem)) best = Math.max(best, 3);
        else if (stem.length > 3 && w.includes(stem)) best = Math.max(best, 2);
        else if (term.length > 4 && near(term, w)) best = Math.max(best, 1);
    }
    return best;
}

/** The sections that match, best first. Sections with every word come alone; only without any do partial ones count. */
export function search(index, query, max = 12) {
    const asked = terms(query);
    if (!asked.length) return [];
    const found = index.map((entry) => {
        entry.split ??= {title: split(entry.title), words: split(entry.words), page: split(entry.page), text: split(entry.text)};
        const {title, words, page, text} = entry.split;
        const scores = asked.map((t) => 6 * hit(t, title) + 4 * hit(t, words) + 2 * hit(t, page) + hit(t, text));
        return {entry, score: scores.reduce((a, b) => a + b, 0), all: scores.every(Boolean)};
    }).filter((r) => r.score);
    const whole = found.filter((r) => r.all);
    return (whole.length ? whole : found).sort((a, b) => b.score - a.score).slice(0, max).map((r) => r.entry);
}

/** `text` cut around the first match, as [part, isMatch] pairs. */
export function snippet(text, query, size = 150) {
    const asked = terms(query).map((t) => (t.length > 3 ? t.replace(/s$/, '') : t).replaceAll('.', '\\.'));
    if (!asked.length) return [[text.slice(0, size), false]];
    const find = () => new RegExp(`\\b(?:${asked.join('|')})[a-z0-9]*`, 'gi');
    const at = Math.max(0, text.search(find()));
    let from = at < size * 0.6 ? 0 : text.indexOf(' ', at - size * 0.4) + 1;
    let to = from + size >= text.length ? text.length : text.lastIndexOf(' ', from + size);
    if (to <= at) [from, to] = [at, Math.min(text.length, at + size)];
    const cut = `${from ? '… ' : ''}${text.slice(from, to)}${to < text.length ? ' …' : ''}`;
    const out = [];
    let last = 0;
    for (const m of cut.matchAll(find())) {
        if (m.index > last) out.push([cut.slice(last, m.index), false]);
        out.push([m[0], true]);
        last = m.index + m[0].length;
    }
    if (last < cut.length) out.push([cut.slice(last), false]);
    return out;
}
