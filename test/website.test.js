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
        release('mod-0.2.0-588266', '28', {prerelease: true}), // the game mod's file, no Satiscope version
    ]);
    assert.deepEqual([...page.matchAll(/<h2 id="([^"]*)"/g)].map((m) => m[1]), ['v1-0-0', 'v0-9-0', 'v0-1-0-alpha-2']);
    assert.match(page, /<section class="release full latest" aria-labelledby="v1-0-0">/);
    assert.match(page, /<section class="release full prev" aria-labelledby="v0-9-0">/);
    assert.match(page, /<section class="release" aria-labelledby="v0-1-0-alpha-2">/);
    assert.equal(page.match(/class="scene"/g).length, 2);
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

/** The page's blocks in order, as "version classes", for releases given as tags. */
const shape = (...tags) => [...build(tags.map((tag_name, i) => ({
    tag_name, prerelease: tag_name.includes('-'), published_at: `2027-01-${String(28 - i).padStart(2, '0')}T10:00:00Z`, html_url: 'https://github.com/x', assets: [],
}))).matchAll(/<section class="release([^"]*)" aria-labelledby="v([^"]*)"/g)].map((m) => `${m[2]}${m[1]}`.replaceAll('-', '.'));

test('website: only current releases are coloured, and the latest full one is on top', () => {
    assert.deepEqual(shape('v1.1.0', 'v1.1.0-beta.1', 'v1.0.0'), ['1.1.0 full latest', '1.1.0.beta.1', '1.0.0 full prev']);
    assert.deepEqual(shape('v1.2.0-alpha.2', 'v1.2.0-alpha.1', 'v1.1.0'), ['1.1.0 full latest', '1.2.0.alpha.2 current alpha', '1.2.0.alpha.1']);
    assert.deepEqual(shape('v1.2.0-beta.1', 'v1.1.0'), ['1.1.0 full latest', '1.2.0.beta.1 current beta']);
    assert.deepEqual(shape('v1.2.0-beta.1', 'v1.2.0-alpha.1', 'v1.1.0'), ['1.1.0 full latest', '1.2.0.beta.1 current beta', '1.2.0.alpha.1']);
    assert.deepEqual(shape('v1.3.0-alpha.1', 'v1.2.0-beta.1', 'v1.1.0'), ['1.1.0 full latest', '1.3.0.alpha.1 current alpha', '1.2.0.beta.1 current beta']);
});

test('website: versions decide what is newer, not the publishing day', () => {
    // A fix for 1.1 published after the 2.0 beta leaves the beta current. A fix for 1.0 doesn't become the latest.
    assert.deepEqual(shape('v1.0.1', 'v1.1.1', 'v2.0.0-beta.1', 'v1.1.0', 'v1.0.0'),
        ['1.1.1 full latest', '2.0.0.beta.1 current beta', '1.1.0 full prev', '1.0.1 full prev', '1.0.0 full prev']);
    assert.deepEqual(shape('v1.2.0-alpha.1'), ['1.2.0.alpha.1 current alpha']);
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
