import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Announcements, cleanAnnouncement} from '../src/announcements.js';
import {CompanionServer} from '../src/server.js';

const one = {id: 'one', title: 'One', text: 'Text', image: 'https://satiscope.app/a.png', link: {label: 'Go', url: 'https://example.com/'}};
const answer = (list) => async () => ({ok: true, json: async () => ({announcements: list})});

test('a broken entry is dropped, and so are pictures and links that are not allowed', () => {
    assert.equal(cleanAnnouncement({id: 'x', title: 'No text'}), null);
    const a = cleanAnnouncement({...one, image: 'https://satiscope.app.example.com/a.png', link: {label: 'Go', url: 'javascript:alert(1)'}});
    assert.equal(a.image, null);
    assert.equal(a.link, null);
});

test('a closed announcement stays closed after a restart', async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'news-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const file = path.join(dir, 'announcements.json');
    const first = new Announcements({file, fetchFn: answer([one, {...one, id: 'two'}])});
    await first.check();
    assert.equal(first.info().news.id, 'one');
    first.close('one');
    assert.equal(first.info().news.id, 'two');
    const again = new Announcements({file, fetchFn: answer([one])});
    await again.check();
    assert.equal(again.info().news, null);
});

test('switched off, nothing is fetched or shown', async () => {
    let calls = 0;
    const n = new Announcements({fetchFn: async () => (calls++, {ok: true, json: async () => ({announcements: [one]})})});
    await n.setEnabled(false);
    assert.equal(calls, 0);
    assert.deepEqual(n.info(), {enabled: false, news: null});
});

test('the published list is valid', () => {
    const {announcements} = JSON.parse(readFileSync(new URL('../site/announcements.json', import.meta.url)));
    for (const a of announcements) {
        const c = cleanAnnouncement(a);
        assert.ok(c, a.id);
        assert.equal(!!c.image, !!a.image, `${a.id}: picture`);
        assert.equal(!!c.link, !!a.link, `${a.id}: button`);
    }
});

test('the companion serves it and remembers a close', async (t) => {
    const announcements = new Announcements({fetchFn: answer([one])});
    await announcements.check();
    const srv = new CompanionServer({port: 0, fetchFn: async () => [], announcements});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    const url = `http://127.0.0.1:${port}/api/announcements`;
    const send = (body) => fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`}, body: JSON.stringify(body)});
    assert.equal((await (await fetch(url)).json()).news.id, 'one');
    assert.equal((await (await send({close: 'one'})).json()).news, null);
    assert.equal((await send({})).status, 400);
});
