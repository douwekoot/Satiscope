// `npm run docs:site`: docs.satiscope.app as static files in dist/docs-site, made from the Markdown in docs/ with
// docs-site/template.html. Fonts and icon come from site/, so the docs and the website stay alike.
// Comments in the Markdown steer it (docs/website.md): extra search words, and parts that wait for JOIN_PAGE.
import {createHash} from 'node:crypto';
import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Marked} from 'marked';
import * as rel from '../docs-site/releases.js';
import {skyline} from '../docs-site/skyline.js';
import {JOIN_PAGE} from '../src/share.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'docs-site');
const RELEASES = 'https://github.com/douwekoot/Satiscope/releases';
const REPO = 'https://github.com/douwekoot/Satiscope/blob/main/docs/';

/** The side menu: groups of pages, in order. The first page is the start page. `scene` is the picture behind the title. */
const GROUPS = [
    {title: 'Start here', pages: [
        {source: 'user-guide.md', path: '', scene: 'plant', description: 'How to install and use Satiscope.'},
        {source: 'troubleshooting.md', path: 'troubleshooting', scene: 'fault', description: 'Common problems and what to check.'},
    ]},
    {title: 'In the app', pages: [
        {source: 'problems.md', path: 'problems', scene: 'fault', description: 'The Dashboard, the Doctor, Work and Rebuild.'},
        {source: 'map.md', path: 'map', scene: 'grid', description: 'Layers, pins, areas, networks and 3D.'},
        {source: 'factory-pages.md', path: 'factory-pages', scene: 'train', description: 'Overview, Power, Transport, Resources and the AWESOME Sink.'},
    ]},
    {title: 'With others', pages: [
        {source: 'sharing.md', path: 'sharing', scene: 'friends', description: 'Show your factory to friends while you play.'},
        {source: 'server.md', path: 'server', scene: 'server', description: 'Watch and manage a dedicated server.'},
    ]},
    {title: 'Reference', pages: [
        {source: 'settings-file.md', path: 'settings-file', scene: 'stock', description: 'Settings that are only in the file, and where your data is.'},
        {source: 'code-signing-policy.md', path: 'code-signing', scene: 'stock', description: 'Who signs Satiscope and what it connects to.'},
    ]},
];
const PAGES = GROUPS.flatMap((g) => g.pages);

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Keep the parts that belong to links through satiscope.app only once those are on, and the parts they replace until then. */
export function joinParts(md, on) {
    return md.replace(/<!-- join page (on|off) -->\n([\s\S]*?)<!-- join page end -->\n/g, (_, when, part) => ((when === 'on') === on ? part : ''))
        .replace(/^.*<!-- join page row -->.*\n/gm, (row) => (on ? row.replace(' <!-- join page row -->', '') : ''));
}

/** The words in a token, without the markup. */
function textOf(t) {
    if (t.type === 'table') return t.rows.map((r) => r.map(textOf).join(': ')).join('. ');
    if (t.type === 'list') return t.items.map(textOf).join(' ');
    if (t.type === 'html') return '';
    return t.tokens ? t.tokens.map(textOf).join('') : (t.text ?? '').replace(/\s+/g, ' ');
}

/**
 * One Markdown file as { title, heads, sections, html }: the first heading becomes the page title, the others get an id.
 * `sections` is the text per heading, for the search.
 */
export function render(md, {joinPage = !!JOIN_PAGE} = {}) {
    const marked = new Marked();
    const tokens = marked.lexer(joinParts(md, joinPage));
    const first = tokens.findIndex((t) => t.type === 'heading' && t.depth === 1);
    if (first < 0) throw new Error('A docs page needs a # heading');
    const title = tokens[first].text;
    tokens.splice(first, 1);
    const heads = tokens.filter((t) => t.type === 'heading' && t.depth === 2).map((t) => ({id: slug(t.text), text: t.text}));
    const sections = [{id: '', title, words: '', text: ''}];
    for (const t of tokens) {
        const at = sections.at(-1);
        if (t.type === 'heading') sections.push({id: slug(t.text), title: t.text, words: '', text: ''});
        else if (t.type === 'html') at.words += /<!-- search: (.*?) -->/.exec(t.text)?.[1] ?? '';
        else at.text = `${at.text} ${textOf(t)}`.trim();
    }
    const ids = sections.map((s) => s.id);
    if (new Set(ids).size < ids.length) throw new Error(`${title} has the same heading twice`);
    let under = title;
    marked.use({
        renderer: {
            heading({tokens: inline, depth, text}) {
                const id = slug(text);
                under = text;
                return `<div class="head"><h${depth} id="${id}">${this.parser.parseInline(inline)}</h${depth}>`
                    + `<a href="#${id}" aria-label="Link to ${escape(text)}"><span aria-hidden="true">#</span></a></div>\n`;
            },
            table(token) {
                const cells = (row, tag, more = '') => row.map((c) => `<${tag}${more}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('');
                return `<div class="table" role="region" aria-label="Table: ${escape(under)}" tabindex="0"><table><thead><tr>${cells(token.header, 'th', ' scope="col"')}</tr></thead>`
                    + `<tbody>${token.rows.map((r) => `<tr>${cells(r, 'td')}</tr>`).join('')}</tbody></table></div>\n`;
            },
            html: () => '',
        },
        // Links between the files in docs/ go to the page here, or to the file on GitHub when it has no page.
        walkTokens(t) {
            if (t.type !== 'link' || /^([a-z]+:|#)/i.test(t.href)) return;
            const [file, hash] = t.href.split('#');
            const page = PAGES.find((p) => p.source === file);
            t.href = (page ? page.path || './' : new URL(file, REPO).href) + (hash ? `#${hash}` : '');
        },
    });
    marked.walkTokens(tokens, marked.defaults.walkTokens);
    return {title, heads, sections, html: marked.parser(tokens)};
}

/** What the search looks through: one entry per section that has text. */
export const searchIndex = (pages) => pages.flatMap((p) => p.sections.filter((s) => s.text).map((s) => ({
    url: (p.path || './') + (s.id ? `#${s.id}` : ''), page: p.title, title: s.title, words: s.words, text: s.text,
})));

/** Every page, rendered: {source, path, scene, description, title, heads, sections, html}. */
export const loadPages = (options) => Promise.all(PAGES.map(async (p) => ({...p, ...render(await readFile(path.join(ROOT, 'docs', p.source), 'utf8'), options)})));

/** The Releases page from GitHub's answer. An empty list gives a page that says where the versions are. */
export function releasesPage(answer) {
    const list = rel.releases(answer);
    const plain = (s) => s.replace(/<(?:\/(?:p|li|h3)|br)>/g, ' ').replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, c) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'"}[c])).replace(/\s+/g, ' ').trim();
    return {
        path: 'releases', scene: 'stock', title: 'Releases', description: 'Every version of Satiscope, what changed and the download.',
        heads: list.map((r) => ({id: r.id, text: r.name})),
        sections: list.map((r) => ({id: r.id, title: r.name, words: `release version changelog changes ${r.id}`, text: plain(r.notes)})),
        html: rel.html(list) || `<p>The versions could not be loaded. They are on <a href="${RELEASES}">GitHub</a>.</p>`,
        stamp: rel.stamp(list),
    };
}

/** The published releases, or none when GitHub doesn't answer: the page then asks again in the browser. */
async function fetchReleases() {
    const get = (more) => fetch(rel.API, {headers: {...rel.HEADERS, ...more}, signal: AbortSignal.timeout(15000)});
    try {
        const token = process.env.GITHUB_TOKEN; // optional, for more requests an hour
        let r = await get(token ? {Authorization: `Bearer ${token}`} : {});
        if (r.status === 401) r = await get({}); // a token of something else
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
    } catch (e) {
        console.warn(`No releases from GitHub (${e.message}). They are missing from the search, and the page loads them in the browser.`);
        return [];
    }
}

async function build() {
    const read = (...p) => readFile(path.join(ROOT, ...p), 'utf8');
    const template = await read('docs-site', 'template.html');
    const logo = (await read('site', 'favicon.svg')).trim().replace('<svg ', '<svg aria-hidden="true" ');
    const pages = await loadPages();
    const versions = releasesPage(await fetchReleases());
    const files = {
        'docs.css': await read('docs-site', 'docs.css'),
        'docs.js': await read('docs-site', 'docs.js'),
        'search.js': await read('docs-site', 'search.js'),
        'releases.js': await read('docs-site', 'releases.js'),
        'search.json': JSON.stringify(searchIndex([...pages, versions])),
    };
    // The addresses change with the contents, so a saved copy never meets a newer page.
    const v = createHash('sha256').update(Object.values(files).join('\0')).digest('hex').slice(0, 8);
    files['docs.js'] = files['docs.js'].replace("'./search.js'", `'./search.js?v=${v}'`).replace("'./releases.js'", `'./releases.js?v=${v}'`)
        .replace("'search.json'", `'search.json?v=${v}'`);
    await rm(OUT, {recursive: true, force: true});
    await mkdir(OUT, {recursive: true});
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(OUT, name), text);

    const titled = GROUPS.map((g) => ({...g, pages: g.pages.map((p) => pages.find((x) => x.source === p.source))}));
    const link = (p, more = '') => `<a href="${p.path || './'}"${more}>${escape(p.title)}</a>`;
    const fill = (page, values) => {
        const all = {
            v, logo, title: escape(page.title), description: escape(page.description), path: page.path, body: page.html, skyline: skyline(page.scene),
            nav: titled.map((g, i) => `<p id="group${i}">${g.title}</p><ul aria-labelledby="group${i}">${
                g.pages.map((p) => `<li>${link(p, p === page ? ' aria-current="page"' : '')}</li>`).join('')}</ul>`).join('\n'),
            data: '', inDocs: ' aria-current="true"', inReleases: '',
            ...values,
        };
        return template.replace(/\{\{(\w+)\}\}/g, (_, k) => all[k]);
    };
    const contents = (items, more = '') => `<nav class="toc" aria-labelledby="toc"${more}><details open><summary id="toc">On this page</summary><ul>${items}</ul></details></nav>`;
    for (const [i, page] of pages.entries()) {
        const step = (p, name, word) => (p ? `<a class="${name}" rel="${name}" href="${p.path || './'}"><span>${word}</span> ${escape(p.title)}</a>` : '');
        await writeFile(path.join(OUT, page.path ? `${page.path}.html` : 'index.html'), fill(page, {
            toc: contents(page.heads.map((x) => `<li><a href="#${x.id}">${escape(x.text)}</a></li>`).join('')),
            end: `<nav class="steps" aria-label="Previous and next page">${step(pages[i - 1], 'prev', 'Previous')}${step(pages[i + 1], 'next', 'Next')}</nav>`
                + `<p class="edit"><a href="${REPO}${page.source}">This page on GitHub</a></p>`,
        }));
    }
    await writeFile(path.join(OUT, 'releases.html'), fill(versions, {
        toc: contents(versions.heads.map((x) => `<li><a href="#${x.id}">${escape(x.text)}</a></li>`).join(''), versions.heads.length ? '' : ' hidden'),
        end: `<p class="edit"><a href="${RELEASES}">Releases on GitHub</a></p>`,
        data: ` data-releases="${escape(versions.stamp)}"`, inDocs: '', inReleases: ' aria-current="page"',
    }));
    // GitHub Pages answers any unknown address with 404.html, so its own addresses start at the root.
    const lost = {
        title: 'Page not found', description: 'This page does not exist.', path: '', scene: 'fault',
        html: `<p>There is no page at this address. Search the docs, or pick a page:</p><ul>${pages.map((p) => `<li>${link(p)}</li>`).join('')}</ul>`,
    };
    await writeFile(path.join(OUT, '404.html'), fill(lost, {toc: '', end: ''})
        .replace('<link rel="canonical" href="https://docs.satiscope.app/">', '<meta name="robots" content="noindex">')
        .replace(/(href|src)="(?!https?:|#|\/)(?:\.\/)?/g, '$1="/'));
    await cp(path.join(ROOT, 'site', 'favicon.svg'), path.join(OUT, 'favicon.svg'));
    await cp(path.join(ROOT, 'site', 'fonts'), path.join(OUT, 'fonts'), {recursive: true});
    console.log(`${pages.length + 1} pages in ${path.relative(ROOT, OUT)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build();
