// `node scripts/website-numbers.js`: the visits and downloads of the past week next to the week before, from GoatCounter.
// The weekly status run uses it (docs/website.md). Never run it in a GitHub workflow: those logs are public.
// The key comes from the cloud environment's network secret, which replaces the header below, or from GOATCOUNTER_TOKEN.
import {fileURLToPath} from 'node:url';
import {json} from './count-downloads.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const SINCE = Date.parse('2026-12-28T21:00:00Z'); // before it: test visits, and all older downloads at once

const sum = (list) => list.reduce((n, x) => n + x.count, 0);

/** The numbers of [from, to), or null when nothing was counted yet. */
async function period(get, from, to) {
    const start = Math.max(from, SINCE);
    if (start >= to) return null;
    const range = {start: new Date(start).toISOString(), end: new Date(to - 1000).toISOString(), limit: 100}; // `end` is included
    const hits = (await get('stats/hits', range)).hits ?? [];
    const pages = hits.filter((h) => !h.event);
    const downloads = {};
    for (const h of hits) {
        const [, how, version] = /^download-(button|update|other)-(.+)$/.exec(h.path) ?? [];
        if (version) (downloads[version] ??= {button: 0, update: 0, other: 0})[how] = h.count;
    }
    // Only the pages: the downloads have no referrer or country.
    const top = async (what, more) => (pages.length ? (await get(`stats/${what}`, {...range, ...more, limit: 6, include_paths: pages.map((p) => p.path_id).join(',')})).stats ?? [] : [])
        .map((s) => ({name: s.name || 'Unknown or direct', count: s.count}));
    const firstDay = Math.ceil(start / DAY) * DAY; // countries are kept per day, so only whole days count
    return {
        whole: start === from,
        visits: sum(pages),
        pages: pages.map(({path, count}) => ({path, count})).sort((a, b) => b.count - a.count).slice(0, 6),
        sources: await top('toprefs'),
        countries: firstDay < to ? await top('locations', {start: new Date(firstDay).toISOString()}) : [],
        downloads,
        downloaded: Object.values(downloads).reduce((n, d) => n + d.button + d.update + d.other, 0),
    };
}

export async function numbers({site, token, now = Date.now()}) {
    const headers = {'Content-Type': 'application/json', Authorization: `Bearer ${token}`};
    const get = (what, query) => json(`${site}/api/v0/${what}?${new URLSearchParams(query)}`, {headers});
    const to = Math.floor(now / HOUR) * HOUR;
    return {week: await period(get, to - WEEK, to), before: await period(get, to - 2 * WEEK, to - WEEK)};
}

export function text({week, before}) {
    if (!week) return 'Nothing was counted yet.';
    const was = (key) => (before ? ` (week before: ${before[key]}${before.whole ? '' : ', counted for part of it'})` : ' (no week before to compare with)');
    const list = (items) => items.map((x) => `${x.path ?? x.name} ${x.count}`).join(', ') || 'none';
    return [
        week.whole ? null : 'Counting started on 28 December 2026 at 22:00, so this is not a whole week.',
        `Visits: ${week.visits}${was('visits')}`,
        `Pages: ${list(week.pages)}`,
        `Came from: ${list(week.sources)}`,
        `Countries: ${list(week.countries)}`,
        `Downloads: ${week.downloaded}${was('downloaded')}`,
        ...Object.entries(week.downloads).map(([v, d]) => `  ${v}: Download button ${d.button}, update in the app about ${d.update}, elsewhere about ${d.other}`),
    ].filter(Boolean).join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const {GOATCOUNTER_TOKEN: token = 'network-secret', GOATCOUNTER_URL: site = 'https://satiscope.goatcounter.com'} = process.env;
    console.log(text(await numbers({site, token})));
}
