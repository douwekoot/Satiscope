import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {releasesPage} from '../scripts/build-website.js';
import {stamp} from '../site/releases.js';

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
