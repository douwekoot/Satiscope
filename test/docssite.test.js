import test from 'node:test';
import assert from 'node:assert/strict';
import {joinParts, loadPages, releasesPage, render, searchIndex} from '../scripts/build-docs-site.js';
import {near, search, snippet, terms} from '../docs-site/search.js';
import {stamp} from '../docs-site/releases.js';
import {SCENES, skyline} from '../docs-site/skyline.js';

test('docs site: title, heading ids and links between the docs files', () => {
    const {title, heads, html} = render('# Guide\n\nSee [sharing](sharing.md#security), [plugins](plugins.md) and [web](https://example.com).\n\n## Alerts and overlay\n\n| A | B |\n|---|---|\n| 1 | 2 |\n');
    assert.equal(title, 'Guide');
    assert.deepEqual(heads, [{id: 'alerts-and-overlay', text: 'Alerts and overlay'}]);
    assert.ok(!html.includes('<h1'));
    assert.match(html, /<h2 id="alerts-and-overlay">/);
    assert.match(html, /href="sharing#security"/);
    assert.match(html, /href="https:\/\/github\.com\/douwekoot\/Satiscope\/blob\/main\/docs\/plugins\.md"/);
    assert.match(html, /href="https:\/\/example\.com"/);
    assert.match(html, /<div class="table" role="region" aria-label="Table: Alerts and overlay" tabindex="0"><table>/);
});

test('docs site: search words and comments stay off the page', () => {
    const {html, sections} = render('# Guide\n<!-- search: manual -->\n\nHello.\n\n## Removal\n<!-- search: uninstall -->\n\nUse **Installed apps**.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n');
    assert.ok(!html.includes('<!--') && !html.includes('uninstall'));
    assert.deepEqual(sections, [
        {id: '', title: 'Guide', words: 'manual', text: 'Hello.'},
        {id: 'removal', title: 'Removal', words: 'uninstall', text: 'Use Installed apps. 1: 2'},
    ]);
});

test('docs site: parts about links through satiscope.app wait for JOIN_PAGE', async () => {
    const md = 'a\n<!-- join page on -->\nnew\n<!-- join page end -->\n<!-- join page off -->\nold\n<!-- join page end -->\n| row <!-- join page row --> |\n';
    assert.equal(joinParts(md, false), 'a\nold\n');
    assert.equal(joinParts(md, true), 'a\nnew\n| row |\n');
    const all = async (joinPage) => JSON.stringify(await loadPages({joinPage}));
    const [off, on] = [await all(false), await all(true)];
    for (const text of ['link service', 'satiscope.app/join', 'Open in app']) {
        assert.ok(!off.includes(text), `${text} is on the docs site too early`);
        assert.ok(on.includes(text), text);
    }
    assert.ok(!(off + on).includes('-->'), 'a marker was not understood');
});

test('docs site: every link to a docs page or heading leads somewhere', async () => {
    for (const joinPage of [false, true]) {
        const pages = await loadPages({joinPage});
        const known = new Set(pages.flatMap((p) => p.sections.map((s) => `${p.path}#${s.id}`)));
        for (const p of pages) {
            for (const [, href] of p.html.matchAll(/href="([^"]*)"/g)) {
                if (/^[a-z]+:/.test(href)) continue;
                const [file, hash = ''] = href.replace('./', '').split('#');
                assert.ok(known.has(`${href.startsWith('#') ? p.path : file}#${hash}`), `${p.source}: ${href}`);
            }
        }
    }
});

test('docs search: finds the section people mean', async () => {
    const index = searchIndex(await loadPages({joinPage: true}));
    const first = (q) => search(index, q)[0]?.title;
    assert.deepEqual(search(index, 'how do I uninstall').slice(0, 2).map((e) => e.title).sort(), ['Uninstalling', 'Updates and removal']);
    assert.equal(first('smartscreen'), 'Windows blocks the installer');
    assert.equal(first('backups'), 'Backups');
    assert.equal(first('dashbord'), 'Dashboard');
    assert.equal(first('minimap'), 'The minimap overlay doesn\'t show');
    assert.equal(first('cloudflare'), 'Cloudflare quick tunnel');
    assert.match(first('privacy'), /Privacy/);
    assert.equal(first('what does the link service store'), 'What the link service stores');
    assert.deepEqual(search(index, 'xqzvw'), []);
    assert.deepEqual(search(index, '  ?'), []);
});

test('docs search: words, typing mistakes and snippets', () => {
    assert.deepEqual(terms('How do I share?'), ['share']);
    assert.deepEqual(terms('what is it'), ['what', 'is', 'it']);
    assert.ok(near('doctor', 'docotr') && near('doctor', 'docter') && near('doctor', 'doctors') && near('doctor', 'dotor'));
    assert.ok(!near('doctor', 'dokter'));
    const long = `${'word '.repeat(60)}then backups are kept ${'more '.repeat(60)}`;
    const parts = snippet(long, 'backup');
    assert.deepEqual(parts.filter(([, m]) => m), [['backups', true]]);
    assert.ok(parts.map(([t]) => t).join('').length < 170);
});

test('docs site: the Releases page lists published versions, newest first', () => {
    const release = (tag, day, more = {}) => ({
        tag_name: tag, name: `Satiscope ${tag.slice(1)}`, draft: false, prerelease: false, published_at: `2026-12-${day}T10:00:00Z`,
        html_url: `https://github.com/x/${tag}`, body_html: `<h1 dir="auto">New</h1><p>Notes &amp; <a href="https://a.b">more</a>.</p>`,
        assets: [
            {name: 'S.exe', size: 154990075, browser_download_url: `https://github.com/x/${tag}.exe`},
            {name: 'S.exe.sha256', size: 64, browser_download_url: `https://github.com/x/${tag}.sha256`},
        ], ...more,
    });
    const page = releasesPage([
        release('v0.1.0-alpha.2', '10', {prerelease: true}),
        release('v2.0.0', '30', {draft: true, published_at: null}),
        release('v0.9.0', '20'),
        release('v1.0.0', '25', {name: '<1.0.0>'}),
    ]);
    assert.deepEqual([...page.html.matchAll(/<h2 id="([^"]*)"/g)].map((m) => m[1]), ['v1-0-0', 'v0-9-0', 'v0-1-0-alpha-2']);
    assert.match(page.html, /<section class="release full latest" aria-labelledby="v1-0-0">/);
    assert.match(page.html, /<section class="release full prev" aria-labelledby="v0-9-0">/);
    assert.match(page.html, /<section class="release newest" aria-labelledby="v0-1-0-alpha-2">/);
    assert.equal(page.html.match(/class="scene"/g).length, 3);
    assert.match(page.html, /<h2 id="v1-0-0">&lt;1\.0\.0&gt;<\/h2>/);
    assert.match(page.html, /25 December 2026<\/time><\/p>/);
    assert.match(page.html, /<div class="notes"><h3>New<\/h3>/);
    assert.match(page.html, /10 December 2026<\/time>, pre-release<\/p>/);
    assert.match(page.html, /<a class="get" href="https:\/\/github\.com\/x\/v1\.0\.0\.exe"><span>Download for Windows<\/span> <span>155 MB<\/span><\/a>/);
    assert.match(page.html, /<a class="get" href="https:\/\/github\.com\/x\/v0\.9\.0\.exe"><span>Download for Windows<\/span> <span>155 MB<\/span><\/a>/);
    assert.match(page.html, /<a class="get" href="https:\/\/github\.com\/x\/v0\.1\.0-alpha\.2\.exe"><span>Download for Windows<\/span> <span>155 MB<\/span><\/a>/);
    assert.match(page.html, /<a href="https:\/\/github\.com\/x\/v1\.0\.0\.sha256">SHA-256 checksum<\/a>/);
    assert.match(page.html, /<a href="https:\/\/github\.com\/x\/v1\.0\.0">View on GitHub<\/a>/);
    assert.match(releasesPage([]).html, /They are on <a href="https:\/\/github\.com/);
});

test('docs site: pre-releases stand under the full release after them, and only the latest is marked', () => {
    const page = releasesPage([
        ['v1.2.0-beta.1', true, '09'], ['v1.1.1', false, '08'], ['v1.1.0', false, '07'], ['v1.1.0-beta.2', true, '06'], ['v1.1.0-beta.1', true, '05'],
    ].map(([tag_name, prerelease, day]) => ({tag_name, prerelease, published_at: `2027-01-${day}T10:00:00Z`, html_url: 'https://github.com/x', assets: []})));
    const shape = [...page.html.matchAll(/class="(pre[^"]*|release[^"]*|scene)"/g)].map((m) => m[1]);
    assert.deepEqual(shape, ['pre n1', 'release newest', 'scene', 'release full latest', 'scene', 'release full prev', 'scene', 'pre n2', 'release', 'release']);
});

test('docs site: the Releases page notices a changed text of the same length', () => {
    const list = (notes) => [{id: 'v1', name: '1', test: false, notes}];
    assert.notEqual(stamp(list('<p>One fix</p>')), stamp(list('<p>Two fix</p>')));
});

test('docs site: every picture draws', () => {
    for (const scene of SCENES) assert.ok(!/NaN|undefined/.test(skyline(scene)), scene);
    assert.throws(() => skyline('nope'));
});
