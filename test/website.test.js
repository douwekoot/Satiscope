import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readdir, readFile} from 'node:fs/promises';
import {releasesPage} from '../scripts/build-website.js';
import {stamp} from '../site/releases.js';
import {downloads, missing, run} from '../scripts/count-downloads.js';
import {numbers, text} from '../scripts/website-numbers.js';

const template = await readFile(new URL('../site/releases.html', import.meta.url), 'utf8');
const build = (answer) => releasesPage(template, answer);

test('website: the Releases page lists published versions, newest first', () => {
    const release = (tag, day, more = {}) => ({
        tag_name: tag, name: `Satiscope ${tag.slice(1)}`, draft: false, prerelease: false, published_at: `2026-12-${day}T10:00:00Z`,
        html_url: `https://github.com/x/${tag}`, body_html: `<h1 dir="auto">New</h1><p>Notes &amp; <a href="https://a.b">more</a>.</p>`,
        assets: [
            {name: 'S.exe', size: 154990075, browser_download_url: `https://github.com/x/${tag}.exe`},
            {name: 'S.exe.sha256', size: 64, browser_download_url: `https://github.com/x/${tag}.sha256`},
        ], ...more,
    });
    const page = build([
        release('v0.1.0-alpha.2', '10', {prerelease: true}),
        release('v2.0.0', '30', {draft: true, published_at: null}),
        release('v0.9.0', '20'),
        release('v1.0.0', '25', {name: '<1.0.0>'}),
    ]);
    assert.deepEqual([...page.matchAll(/<h2 id="([^"]*)"/g)].map((m) => m[1]), ['v1-0-0', 'v0-9-0', 'v0-1-0-alpha-2']);
    assert.match(page, /<section class="release full latest" aria-labelledby="v1-0-0">/);
    assert.match(page, /<section class="release full prev" aria-labelledby="v0-9-0">/);
    assert.match(page, /<section class="release newest" aria-labelledby="v0-1-0-alpha-2">/);
    assert.equal(page.match(/class="scene"/g).length, 3);
    assert.match(page, /<h2 id="v1-0-0">&lt;1\.0\.0&gt;<\/h2>/);
    assert.match(page, /25 December 2026<\/time><\/p>/);
    assert.match(page, /<div class="notes"><h3>New<\/h3>/);
    assert.match(page, /10 December 2026<\/time>, pre-release<\/p>/);
    assert.match(page, /<a class="get" href="https:\/\/github\.com\/x\/v1\.0\.0\.exe"><span>Download for Windows<\/span> <span>155 MB<\/span><\/a>/);
    assert.match(page, /<a class="get" href="https:\/\/github\.com\/x\/v0\.9\.0\.exe"><span>Download for Windows<\/span> <span>155 MB<\/span><\/a>/);
    assert.match(page, /<a class="get" href="https:\/\/github\.com\/x\/v0\.1\.0-alpha\.2\.exe"><span>Download for Windows<\/span> <span>155 MB<\/span><\/a>/);
    assert.match(page, /<a href="https:\/\/github\.com\/x\/v1\.0\.0\.sha256">SHA-256 checksum<\/a>/);
    assert.match(page, /<a href="https:\/\/github\.com\/x\/v1\.0\.0">View on GitHub<\/a>/);
    assert.match(build([]), /They are on <a href="https:\/\/github\.com/);
});

test('website: pre-releases stand under the full release after them, and only the latest is marked', () => {
    const page = build([
        ['v1.2.0-beta.1', true, '09'], ['v1.1.1', false, '08'], ['v1.1.0', false, '07'], ['v1.1.0-beta.2', true, '06'], ['v1.1.0-beta.1', true, '05'],
    ].map(([tag_name, prerelease, day]) => ({tag_name, prerelease, published_at: `2027-01-${day}T10:00:00Z`, html_url: 'https://github.com/x', assets: []})));
    const shape = [...page.matchAll(/class="(pre[^"]*|release(?!s)[^"]*|scene)"/g)].map((m) => m[1]);
    assert.deepEqual(shape, ['pre n1', 'release newest', 'scene', 'release full latest', 'scene', 'release full prev', 'scene', 'pre n2', 'release', 'release']);
});

test('website: the Releases page notices a changed text of the same length', () => {
    const list = (notes) => [{id: 'v1', name: '1', test: false, notes}];
    assert.notEqual(stamp(list('<p>One fix</p>')), stamp(list('<p>Two fix</p>')));
});

test('website: Releases links stay on satiscope.app', async () => {
    for (const file of ['site/index.html', 'site/releases.html', 'docs-site/template.html']) {
        const text = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
        const links = [...text.matchAll(/<a href="([^"]*)"[^>]*>Releases<\/a>/g)].map((m) => m[1]);
        assert.deepEqual(links, Array(2).fill(file.startsWith('site/') ? 'releases' : 'https://satiscope.app/releases'), file);
    }
});

test('website: visits are counted on the site and docs, never on the join page or in the app', async () => {
    const text = (f) => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
    for (const [file, path] of [['site/index.html', '/'], ['site/releases.html', '/releases'], ['docs-site/template.html', '/docs/{{path}}']]) {
        const tag = /<script defer src="count\.js" data-goatcounter="https:\/\/satiscope\.goatcounter\.com\/count" data-goatcounter-settings='([^']*)'>/.exec(await text(file));
        assert.equal(JSON.parse(tag[1]).path, path, file);
    }
    const app = ['src', 'web', 'electron', 'public'];
    const files = [];
    for (const dir of app) for (const f of await readdir(new URL(`../${dir}`, import.meta.url), {recursive: true})) if (/\.(c?js|jsx|html)$/.test(f) && !/^app[\\/]/.test(f)) files.push(`${dir}/${f}`);
    assert.ok(files.length > 100);
    for (const f of ['site/join/index.html', 'site/join/join.js', ...files]) assert.doesNotMatch(await text(f), /goatcounter/i, f);
});

test('download numbers: only what GoatCounter misses is added, by where it came from', () => {
    const asset = (name, download_count) => ({name, download_count});
    const list = downloads([
        {tag_name: 'v1.1.0', draft: false, assets: [asset('Satiscope-Setup-1.1.0.exe', 7), asset('Satiscope-Setup-1.1.0.exe.sha256', 4), asset('Satiscope-Setup.exe', 9)]},
        {tag_name: 'v0.1.0-alpha.1', draft: false, assets: [asset('Satiscope-Setup-0.1.0-alpha.1.exe', 2), asset('Satiscope-Setup-0.1.0-alpha.1.exe.sha256', 5)]},
        {tag_name: 'v2.0.0', draft: true, assets: []},
    ]);
    assert.deepEqual(list.map((d) => [d.path, d.total]), [
        ['download-button-1.1.0', 9], ['download-update-1.1.0', 4], ['download-other-1.1.0', 3],
        ['download-button-0.1.0-alpha.1', 0], ['download-update-0.1.0-alpha.1', 2], ['download-other-0.1.0-alpha.1', 0],
    ]);
    const events = missing(list, new Map([['download-button-1.1.0', 7], ['download-update-1.1.0', 4], ['download-other-1.1.0', 5]]));
    assert.deepEqual(events.map((e) => e.path), ['download-button-1.1.0', 'download-button-1.1.0', 'download-update-0.1.0-alpha.1', 'download-update-0.1.0-alpha.1']);
    assert.equal(new Set(events.map((e) => e.session)).size, 4);
});

test('download numbers: a first request that fails is asked again, and nothing is added twice', async () => {
    const seen = {};
    let first = true;
    const server = createServer(async (req, res) => {
        const url = new URL(req.url, 'http://x');
        const answer = (status, body) => res.writeHead(status).end(JSON.stringify(body));
        if (url.pathname === '/github') return answer(200, [{tag_name: 'v1.0.0', draft: false, assets: [{name: 'Satiscope-Setup.exe', download_count: 3}]}]);
        if (first) {
            first = false;
            return answer(404, {error: 'not found'});
        }
        if (req.method === 'GET') return answer(200, {hits: url.searchParams.get('include_paths').split(',').filter((p) => seen[p]).map((path) => ({path, count: seen[path]}))});
        let body = '';
        for await (const chunk of req) body += chunk;
        for (const h of JSON.parse(body).hits) seen[h.path] = (seen[h.path] ?? 0) + 1;
        answer(202, {});
    }).listen(0, '127.0.0.1');
    await new Promise((done) => server.once('listening', done));
    try {
        const site = `http://127.0.0.1:${server.address().port}`;
        const go = () => run({site, token: 'x', github: `${site}/github`});
        assert.equal(await go(), 3);
        assert.deepEqual(seen, {'download-button-1.0.0': 3});
        assert.equal(await go(), 0);
    } finally {
        server.close();
    }
});

test('website numbers: a week next to the one before, without the first import', async () => {
    const asked = [];
    const server = createServer((req, res) => {
        const url = new URL(req.url, 'http://x');
        const q = Object.fromEntries(url.searchParams);
        asked.push([url.pathname.split('/').at(-1), q.start, q.end, q.include_paths]);
        const hits = [{path: '/', path_id: 1, count: 4}, {path: '/docs', path_id: 2, count: 6}, {path: 'download-button-1.1.0', path_id: 3, count: 5, event: true}];
        res.end(JSON.stringify(url.pathname.endsWith('/hits') ? {hits} : {stats: [{name: 'Reddit', count: 3}, {name: '', count: 1}]}));
    }).listen(0, '127.0.0.1');
    await new Promise((done) => server.once('listening', done));
    try {
        const site = `http://127.0.0.1:${server.address().port}`;
        const first = await numbers({site, token: 'x', now: Date.parse('2027-01-03T18:47:00Z')});
        assert.equal(first.before, null);
        assert.deepEqual(asked, [
            ['hits', '2026-12-28T21:00:00.000Z', '2027-01-03T17:59:59.000Z', undefined],
            ['toprefs', '2026-12-28T21:00:00.000Z', '2027-01-03T17:59:59.000Z', '1,2'],
            ['locations', '2026-12-29T00:00:00.000Z', '2027-01-03T17:59:59.000Z', '1,2'],
        ]);
        assert.match(text(first), /not a whole week[^]*Visits: 10 \(no week before[^]*Pages: \/docs 6, \/ 4\nCame from: Reddit 3, Unknown or direct 1[^]*Downloads: 5 [^]*1\.1\.0: Download button 5,/);
        assert.match(text(await numbers({site, token: 'x', now: Date.parse('2027-01-10T18:47:00Z')})), /^Visits: 10 \(week before: 10, counted for part of it\)/);
    } finally {
        server.close();
    }
});
