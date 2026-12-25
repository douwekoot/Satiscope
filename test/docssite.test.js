import test from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../scripts/build-docs-site.js';

test('docs site: title, heading ids and links between the docs files', () => {
    const {title, heads, html} = render('# Guide\n\nSee [sharing](sharing.md#security), [plugins](plugins.md) and [web](https://example.com).\n\n## Alerts and overlay\n\n| A | B |\n|---|---|\n| 1 | 2 |\n');
    assert.equal(title, 'Guide');
    assert.deepEqual(heads, [{id: 'alerts-and-overlay', text: 'Alerts and overlay'}]);
    assert.ok(!html.includes('<h1'));
    assert.match(html, /<h2 id="alerts-and-overlay">/);
    assert.match(html, /href="sharing#security"/);
    assert.match(html, /href="https:\/\/github\.com\/douwekoot\/Satiscope\/blob\/main\/docs\/plugins\.md"/);
    assert.match(html, /href="https:\/\/example\.com"/);
    assert.match(html, /<div class="table" tabindex="0"><table>/);
});
