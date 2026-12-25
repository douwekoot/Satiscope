// `npm run docs:site`: docs.satiscope.app as static files in dist/docs-site, made from the Markdown in docs/ with
// docs-site/template.html. Fonts and icon come from site/, so the docs and the website stay alike.
import {createHash} from 'node:crypto';
import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Marked} from 'marked';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'docs-site');
const REPO = 'https://github.com/douwekoot/Satiscope/blob/main/docs/';

/** The pages, in the order of the side menu. The first one is the start page. */
const PAGES = [
    {source: 'user-guide.md', path: '', file: 'index.html', description: 'How to install and use Satiscope.'},
    {source: 'problems.md', path: 'problems', file: 'problems.html', description: 'The Dashboard, the Doctor, Work and Rebuild.'},
    {source: 'map.md', path: 'map', file: 'map.html', description: 'Layers, pins, areas, networks and 3D.'},
    {source: 'factory-pages.md', path: 'factory-pages', file: 'factory-pages.html', description: 'Overview, Power, Transport, Resources and the AWESOME Sink.'},
    {source: 'server.md', path: 'server', file: 'server.html', description: 'Watch and manage a dedicated server.'},
    {source: 'sharing.md', path: 'sharing', file: 'sharing.html', description: 'Show your factory to friends while you play.'},
    {source: 'settings-file.md', path: 'settings-file', file: 'settings-file.html', description: 'Settings that are only in the file, and where your data is.'},
    {source: 'code-signing-policy.md', path: 'code-signing', file: 'code-signing.html', description: 'Who signs Satiscope and what it connects to.'},
];

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** One Markdown file as { title, heads, html }: the first heading becomes the page title, the others get an id. */
export function render(md) {
    const marked = new Marked();
    const tokens = marked.lexer(md);
    const first = tokens.findIndex((t) => t.type === 'heading' && t.depth === 1);
    if (first < 0) throw new Error('A docs page needs a # heading');
    const title = tokens[first].text;
    tokens.splice(first, 1);
    const heads = tokens.filter((t) => t.type === 'heading' && t.depth === 2).map((t) => ({id: slug(t.text), text: t.text}));
    marked.use({
        renderer: {
            heading({tokens: inline, depth, text}) {
                return `<h${depth} id="${slug(text)}">${this.parser.parseInline(inline)}</h${depth}>\n`;
            },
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
    const html = marked.parser(tokens).replaceAll('<table>', '<div class="table" tabindex="0"><table>').replaceAll('</table>', '</table></div>');
    return {title, heads, html};
}

/** The orange squares behind the title, as on the website. */
function tiles() {
    const colours = ['#ff6f00', '#ff6f00', '#ff6f00', '#ff7c14', '#f76a00', '#ff8a2b'];
    const h = (i, j) => {
        const n = Math.sin(i * 12.9 + j * 78.2) * 43758.5;
        return n - Math.floor(n);
    };
    let out = '';
    for (let j = 0; j < 4; j++) for (let i = 0; i < 24; i++) out += `<i style="background:${colours[Math.floor((i > 14 ? h(i, j) : h(i, j) * 0.72) * 6)]}"></i>`;
    return out;
}

async function build() {
    const read = (...p) => readFile(path.join(ROOT, ...p), 'utf8');
    const template = await read('docs-site', 'template.html');
    const logo = (await read('site', 'favicon.svg')).trim().replace('<svg ', '<svg aria-hidden="true" ');
    // The stylesheet's address changes with its contents, so a saved copy never meets a newer page.
    const css = createHash('sha256').update(await read('docs-site', 'docs.css')).digest('hex').slice(0, 8);
    await rm(OUT, {recursive: true, force: true});
    await mkdir(OUT, {recursive: true});
    const pages = await Promise.all(PAGES.map(async (p) => ({...p, ...render(await read('docs', p.source))})));
    for (const page of pages) {
        const nav = pages.map((p) => {
            const here = p === page;
            const heads = here ? `<ul>${p.heads.map((x) => `<li><a href="#${x.id}">${escape(x.text)}</a></li>`).join('')}</ul>` : '';
            return `<a href="${p.path || './'}"${here ? ' aria-current="page"' : ''}>${escape(p.title)}</a>${heads}`;
        }).join('\n');
        const values = {...page, title: escape(page.title), description: escape(page.description), body: page.html, logo, nav, css, tiles: tiles()};
        await writeFile(path.join(OUT, page.file), template.replace(/\{\{(\w+)\}\}/g, (_, k) => values[k]));
    }
    await cp(path.join(ROOT, 'docs-site', 'docs.css'), path.join(OUT, 'docs.css'));
    await cp(path.join(ROOT, 'site', 'favicon.svg'), path.join(OUT, 'favicon.svg'));
    await cp(path.join(ROOT, 'site', 'fonts'), path.join(OUT, 'fonts'), {recursive: true});
    console.log(`${pages.length} pages in ${path.relative(ROOT, OUT)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await build();
