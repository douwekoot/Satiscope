// The Releases page, made from the published GitHub releases. The build writes them into the page, and the page asks
// GitHub again, so a version published after the last build shows up too.
// The notes come from GitHub as HTML that it has already cleaned.

export const API = 'https://api.github.com/repos/douwekoot/Satiscope/releases?per_page=100';
export const HEADERS = {Accept: 'application/vnd.github.html+json'};

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const date = (iso) => new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});

/** GitHub's answer as the list the page needs, newest first: published versions only. */
// "mod-" releases only carry the game mod for the installer build (docs/satiscope-mod.md): no Satiscope version.
export const releases = (answer) => answer.filter((r) => !r.draft && r.published_at && !r.tag_name.startsWith('mod-'))
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
    .map((r) => {
        const file = (end) => r.assets.find((a) => a.name.endsWith(end));
        const setup = file('.exe');
        return {
            id: r.tag_name.replace(/[^a-z0-9]+/gi, '-'),
            name: (r.name || r.tag_name).replace(/^Satiscope /, ''),
            tag: r.tag_name,
            test: r.prerelease,
            date: r.published_at,
            url: r.html_url,
            setup: setup && {url: setup.browser_download_url, mb: Math.round(setup.size / 1e6)},
            sum: file('.sha256')?.browser_download_url,
            notes: (r.body_html ?? '').replace(/<(\/?)h[1-6]\b[^>]*>/g, '<$1h3>'),
        };
    });

const sum = (s) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0, 0);

/** Changes when a version is added or edited. */
export const stamp = (list) => list.map((r) => [r.id, r.name, +r.test, r.setup?.url, sum(r.notes)].join(' ')).join('|');

// Pixel art in the shapes of skyline.js. A block is [x, bottom, width, height, colour], the colours are set per row in docs.css.
const block = (p, floor, fill) => ([x, y, w, h, own]) =>
    `<path fill="var(--${own ?? fill})" d="M${+(x * p).toFixed(1)} ${+(floor - (y + h) * p).toFixed(1)}h${w * p}v${+(h * p).toFixed(1)}h${-w * p}z"/>`;
const at = (x, blocks) => blocks.map(([a, ...rest]) => [a + x, ...rest]);
const TANKS = [[0, 0, 14, 12], [1, 12, 12, 1], [3, 13, 8, 1], [17, 0, 14, 12], [18, 12, 12, 1], [20, 13, 8, 1]];
const FAR = [
    ...at(0, [[0, 0, 30, 9], [2, 9, 6, 3], [12, 9, 6, 3], [22, 9, 6, 3]]), // hall with a sawtooth roof
    ...at(36, [[0, 0, 3, 24], [-1, 22, 5, 2], [7, 0, 3, 19], [6, 17, 5, 2], [-3, 0, 16, 6]]), // two chimneys
    ...at(68, [[0, 0, 26, 4], [3, 4, 20, 4], [7, 8, 12, 4], [10, 12, 6, 9], [12, 21, 2, 60], [8, 19, 10, 2]]), // the space elevator
    ...at(110, TANKS),
    ...at(150, [[0, 0, 18, 15], [3, 15, 3, 7], [2, 21, 5, 1], [11, 15, 3, 5]]),
];
const NEAR = [
    ...at(22, [[0, 0, 12, 5], [12, 0, 20, 3], [30, 0, 2, 10], [26, 9, 10, 1]]),
    ...at(88, [[0, 0, 22, 5], [4, 5, 4, 3], [14, 5, 4, 3]]),
    ...at(138, [[0, 0, 30, 4], [6, 4, 18, 3]]),
];
const REPEAT = 172; // blocks before the distant factory starts again

/** The distant factory, as wide as the page. */
const distance = (id, height, p, from = 0) => `<svg class="far" aria-hidden="true" width="100%" height="${height}" shape-rendering="crispEdges">`
    + `<pattern id="far-${id}" width="${REPEAT * p}" height="${height}" x="${-from * p}" patternUnits="userSpaceOnUse">`
    + `${FAR.map(block(p, height, 'far')).join('')}${NEAR.map(block(p, height, 'near')).join('')}</pattern><rect width="100%" height="100%" fill="url(#far-${id})"/></svg>`;

const smelter = [[0, 2, 9, 9], [1, 11, 2, 3], [4, 0, 1, 2], [2, 4, 5, 3, 'lit']];
const rack = [[0, 0, 7, 15], [1, 12, 5, 1, 'lit'], [1, 9, 5, 1, 'cut'], [1, 6, 5, 1, 'lit'], [1, 3, 5, 1, 'cut']];
const pioneer = [[0, 0, 1, 3], [2, 0, 1, 3], [0, 3, 3, 4], [0, 7, 3, 3], [1, 8, 2, 1, 'lit']];
const pylon = [[0, 0, 2, 6], [6, 0, 2, 6], [1, 6, 2, 5], [5, 6, 2, 5], [3, 11, 2, 7], [-3, 15, 14, 1], [-1, 12, 10, 1]];
/** The machines in front: [width in blocks, blocks]. */
const SMELTERS = [48, [0, 13, 26, 39].flatMap((x) => at(x, smelter))];
const MACHINES = [
    SMELTERS,
    [40, [...TANKS, [31, 2, 5, 2], [35, 0, 2, 4], [4, 4, 6, 2, 'cut'], [21, 4, 6, 2, 'cut']]],
    [40, [...rack, ...at(9, rack), ...at(18, rack), ...at(30, pioneer), ...at(35, pioneer)]],
    [42, [[0, 0, 13, 6], [4, 6, 5, 7], [1, 13, 11, 1], ...at(18, smelter), ...at(31, smelter)]],
    [40, [...at(3, pylon), ...at(27, pylon), [13, 14.4, 5, .5], [18, 13.8, 6, .5]]],
];
const machines = ([w, blocks], p) => `<svg class="front" aria-hidden="true" width="${w * p}" height="${21 * p}" viewBox="0 0 ${w * p} ${21 * p}" shape-rendering="crispEdges">`
    + `${blocks.map(block(p, 21 * p, 'ink')).join('')}</svg>`;

/** A tag as numbers: major, minor, patch, stage (alpha, beta, full) and the stage's own number. */
const version = (r) => {
    const [, major = 0, minor = 0, patch = 0, stage, n = 0] = /^v?(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.?(\d*))?/i.exec(r.tag) ?? [];
    // A pre-release with a plain number counts as a beta (docs/versioning.md).
    return [+major, +minor, +patch, !r.test ? 2 : stage === 'alpha' ? 0 : 1, +n];
};
const compare = (a, b) => {
    const [x, y] = [version(a), version(b)];
    const i = x.findIndex((n, j) => n !== y[j]);
    return i < 0 ? 0 : x[i] - y[i];
};

/**
 * The page: a band per full release, with its pre-releases in columns below. Only what is current has a colour: the
 * latest full release (orange, on top), and the latest alpha (purple) and beta (teal) newer than it. A newer beta makes
 * the alpha outdated. Everything outdated is grey.
 */
export const html = (list) => {
    const sorted = [...list].sort((a, b) => compare(b, a)); // highest version first
    const latest = sorted.find((r) => !r.test);
    const ahead = sorted.filter((r) => r.test && (!latest || compare(r, latest) > 0));
    const beta = ahead.find((r) => version(r)[3] === 1);
    let alpha = ahead.find((r) => version(r)[3] === 0);
    if (alpha && beta && compare(beta, alpha) > 0) alpha = undefined;
    const current = (r) => r === alpha || r === beta;
    const release = (r, kind, scene = '') => {
        const get = r.setup && `<a class="get" href="${escape(r.setup.url)}"><span>Download for Windows</span> <span>${r.setup.mb} MB</span></a>`;
        const links = [
            r.sum && `<a href="${escape(r.sum)}">SHA-256 checksum</a>`,
            `<a href="${escape(r.url)}">View on GitHub</a>`,
        ].filter(Boolean);
        return `<section class="release${kind}" aria-labelledby="${r.id}"><div class="meta">
<div class="head"><h2 id="${r.id}">${escape(r.name)}</h2><a href="#${r.id}" aria-label="Link to ${escape(r.name)}"><span aria-hidden="true">#</span></a></div>
<p class="when"><time datetime="${escape(r.date)}">${date(r.date)}</time>${r.test ? ', pre-release' : ''}</p>
<div class="files">${get ? `${get}\n` : ''}<ul class="links">${links.map((l) => `<li>${l}</li>`).join('')}</ul></div></div>
<div class="notes">${r.notes}</div>${scene}</section>`;
    };
    // Counted from the oldest, so a version keeps its picture when a newer one comes out.
    const order = (r) => list.length - 1 - list.indexOf(r);
    const scene = (r) => {
        if (r === latest) return `<div class="scene">${distance(r.id, 230, 7)}${machines(SMELTERS, 7)}</div>`;
        if (!current(r) && (r.test || !r.id.endsWith('-0'))) return ''; // nor for a small one like 1.2.1
        return `<div class="scene">${distance(r.id, 92, 4, (40 * order(r)) % REPEAT)}${machines(MACHINES[order(r) % MACHINES.length], 4)}</div>`;
    };
    const columns = (pre) => pre.length ? `<div class="pre${pre.length < 3 ? ` n${pre.length}` : ''}">${pre.map((r) => release(r,
        current(r) ? ` current ${r === alpha ? 'alpha' : 'beta'}` : '', scene(r))).join('\n')}</div>` : '';
    const band = (r) => release(r, r === latest ? ' full latest' : ' full prev', scene(r));
    const groups = [];
    for (const r of sorted.filter((r) => !ahead.includes(r))) {
        if (!r.test) groups.push({full: r, pre: []});
        else groups.at(-1).pre.push(r);
    }
    // What is newer than the latest full release stands right below it, the coloured ones first.
    const newer = columns([...ahead.filter(current), ...ahead.filter((r) => !current(r))]);
    if (!latest) return newer;
    return groups.map(({full, pre}) => band(full) + (full === latest ? newer : '') + columns(pre)).join('\n');
};
