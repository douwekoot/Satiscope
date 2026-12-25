import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseWebhook, DiscordHook} from '../src/discord.js';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz_-0123';
const GOOD = `https://discord.com/api/webhooks/123456/${TOKEN}`;
const BAD = 'That is not a Discord webhook address';

function fake(replies = []) {
    const calls = [];
    const fetchFn = async (url, init) => {
        calls.push({url: String(url), init, at: Date.now()});
        const r = replies.shift();
        if (r instanceof Error) throw r;
        return r ?? new Response(null, {status: 204});
    };
    return {calls, fetchFn};
}

test('parseWebhook accepts a Discord webhook and drops the query and hash', () => {
    assert.equal(parseWebhook(GOOD + '?wait=true#x'), GOOD);
    assert.equal(parseWebhook(`https://discordapp.com/api/webhooks/1/${TOKEN}`), `https://discordapp.com/api/webhooks/1/${TOKEN}`);
});

test('parseWebhook rejects everything else', () => {
    const bad = [
        `http://discord.com/api/webhooks/1/${TOKEN}`,
        `https://evil.example/api/webhooks/1/${TOKEN}`,
        `https://discord.com.evil.example/api/webhooks/1/${TOKEN}`,
        `https://evil.example/discord.com/api/webhooks/1/${TOKEN}`,
        `https://user:pass@discord.com/api/webhooks/1/${TOKEN}`,
        `https://discord.com:8443/api/webhooks/1/${TOKEN}`,
        `https://discord.com/api/channels/1/${TOKEN}`,
        `https://discord.com/api/webhooks/abc/${TOKEN}`,
        `https://discord.com/api/webhooks/1/${TOKEN}/extra`,
        'https://discord.com/api/webhooks/1/short',
        'not a url',
        '',
    ];
    for (const u of bad) {
        assert.throws(() => parseWebhook(u), (e) => e instanceof RangeError && e.message === BAD, u);
    }
});

test('send posts one message with embeds, no mentions, redirects refused', async () => {
    const f = fake();
    const hook = new DiscordHook({fetchFn: f.fetchFn, minGapMs: 0});
    hook.setUrl(GOOD + '?wait=true');
    await hook.send([{kind: 'fuse', title: 'Fuse blown', body: 'Circuit 2'}]);
    assert.equal(f.calls.length, 1);
    const c = f.calls[0];
    assert.equal(c.url, GOOD);
    assert.equal(c.init.method, 'POST');
    assert.equal(c.init.redirect, 'error');
    assert.ok(c.init.signal);
    assert.equal(c.init.headers['content-type'], 'application/json');
    const body = JSON.parse(c.init.body);
    assert.equal(body.username, 'Satiscope');
    assert.deepEqual(body.allowed_mentions, {parse: []});
    assert.deepEqual(body.embeds, [{title: 'Fuse blown', description: 'Circuit 2'}]);
    assert.equal('color' in body.embeds[0], false);
});

test('embeds are capped at 10 with an "and N more" last line; title and body are cut', async () => {
    const f = fake();
    const hook = new DiscordHook({fetchFn: f.fetchFn, minGapMs: 0});
    hook.setUrl(GOOD);
    const alerts = Array.from({length: 12}, (_, i) => ({kind: 'k', title: `T${i}`, body: 'x'.repeat(600)}));
    alerts[0].title = 'y'.repeat(300);
    await hook.send(alerts);
    const embeds = JSON.parse(f.calls[0].init.body).embeds;
    assert.equal(embeds.length, 10);
    assert.equal(embeds[0].title.length, 200);
    assert.equal(embeds[0].description.length, 500);
    assert.equal(embeds[8].title, 'T8');
    assert.deepEqual(embeds[9], {description: 'and 3 more'});
});

test('an empty list and an unset hook do nothing', async () => {
    const f = fake();
    const hook = new DiscordHook({fetchFn: f.fetchFn, minGapMs: 0});
    await hook.send([{title: 'A'}]);
    hook.setUrl(GOOD);
    await hook.send([]);
    assert.equal(f.calls.length, 0);
    assert.deepEqual(hook.info(), {set: true, lastError: null, lastSentAt: null});
});

test('alerts during the gap are queued and sent together afterwards', async () => {
    const f = fake();
    const hook = new DiscordHook({fetchFn: f.fetchFn, minGapMs: 60});
    hook.setUrl(GOOD);
    await hook.send([{title: 'A'}]);
    const p2 = hook.send([{title: 'B'}]);
    const p3 = hook.send([{title: 'C'}]);
    await Promise.all([p2, p3]);
    assert.equal(f.calls.length, 2);
    const titles = JSON.parse(f.calls[1].init.body).embeds.map((e) => e.title);
    assert.deepEqual(titles, ['B', 'C']);
    assert.ok(f.calls[1].at - f.calls[0].at >= 50);
});

test('a failure is remembered without the address', async () => {
    const f = fake([new Error(`socket to ${GOOD} failed`)]);
    const hook = new DiscordHook({fetchFn: f.fetchFn, minGapMs: 0});
    hook.setUrl(GOOD);
    await assert.doesNotReject(hook.send([{title: 'A'}]));
    const info = hook.info();
    assert.equal(info.lastError, 'Discord did not accept the message');
    assert.equal(info.set, true);
    assert.equal(info.lastSentAt, null);
    const s = JSON.stringify(info);
    assert.equal(s.includes(TOKEN), false);
    assert.equal(s.includes('discord.com'), false);
});

test('a 500 reply is a failure too; a success clears lastError', async () => {
    const f = fake([new Response('', {status: 500}), new Response(null, {status: 204})]);
    const hook = new DiscordHook({fetchFn: f.fetchFn, minGapMs: 0});
    hook.setUrl(GOOD);
    await hook.send([{title: 'A'}]);
    assert.equal(hook.info().lastError, 'Discord did not accept the message');
    await hook.send([{title: 'B'}]);
    assert.equal(hook.info().lastError, null);
    assert.equal(typeof hook.info().lastSentAt, 'number');
});

test('429 waits retry_after once, then retries; a second 429 is dropped', async () => {
    const once = fake([new Response('{"retry_after":0.01}', {status: 429}), new Response(null, {status: 204})]);
    const h1 = new DiscordHook({fetchFn: once.fetchFn, minGapMs: 0});
    h1.setUrl(GOOD);
    await h1.send([{title: 'A'}]);
    assert.equal(once.calls.length, 2);
    assert.equal(h1.info().lastError, null);

    const twice = fake([new Response('{"retry_after":0.01}', {status: 429}), new Response('{"retry_after":0.01}', {status: 429})]);
    const h2 = new DiscordHook({fetchFn: twice.fetchFn, minGapMs: 0});
    h2.setUrl(GOOD);
    await h2.send([{title: 'A'}]);
    assert.equal(twice.calls.length, 2);
    assert.equal(h2.info().lastError, 'Discord did not accept the message');
});

test('the stored address is protected, never plain on disk', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'discord-'));
    const file = path.join(dir, 'discord-hook.dat');
    const rev = (s) => s.split('').reverse().join('');
    const f = fake();
    const hook = new DiscordHook({file, fetchFn: f.fetchFn, protect: rev, unprotect: rev, minGapMs: 0});
    hook.setUrl(GOOD);
    const stored = readFileSync(file, 'utf8');
    assert.equal(stored.includes(GOOD), false);
    assert.equal(stored.includes(TOKEN), false);
    assert.equal(hook.isSet(), true);
    await hook.send([{title: 'A'}]);
    assert.equal(f.calls[0].url, GOOD);

    hook.clear();
    assert.equal(hook.isSet(), false);
    assert.equal(existsSync(file), false);
    assert.equal(hook.info().set, false);
});
