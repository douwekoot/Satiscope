import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {ShareGate} from '../src/share.js';

const code = readFileSync(new URL('../site/join/join.js', import.meta.url), 'utf8');

/** Run the page's script on a link's fragment; the address its button gets, or null. */
async function open(hash, {source = code, fetch} = {}) {
    const els = {to: {}, go: {}, bad: {hidden: false}, ok: {hidden: true}};
    await vm.runInNewContext(source, {
        URLSearchParams, TextEncoder, TextDecoder, Uint8Array, crypto: globalThis.crypto, atob, btoa, AbortSignal, fetch,
        location: {hash, pathname: '/join/'},
        history: {replaceState() {}},
        document: {getElementById: (id) => els[id]},
    });
    return els.ok.hidden ? null : els.go.href;
}

const link = async (url) => {
    const gate = new ShareGate({host: {}, protect: null, joinPage: 'https://satiscope.app/join/', directory: null});
    gate.setAddress(url);
    return (await gate.createInvite({name: 'Kim'})).link;
};

test('join page: a tunnel link goes through satiscope.app and on to the same tunnel', async () => {
    for (const url of ['https://two-words.trycloudflare.com', 'https://pc.tail1234.ts.net', 'https://pc.tail1234.ts.net:8443']) {
        const made = new URL(await link(url));
        assert.equal(made.origin + made.pathname, 'https://satiscope.app/join/');
        const tok = new URLSearchParams(made.hash.slice(1)).get('t');
        assert.equal(await open(made.hash), `${url}/join#t=${tok}`);
    }
});

test('join page: another address keeps the direct link', async () => {
    assert.match(await link('https://friends.example'), /^https:\/\/friends\.example\/join#t=/);
});

test('join page: nothing but a tunnel host is opened', async () => {
    const t = 'a'.repeat(43);
    for (const to of ['evil.example', 'trycloudflare.com', 'x.trycloudflare.com.evil.example', 'evil.example%2F.trycloudflare.com',
        'evil.example%23.trycloudflare.com', 'user%40x.trycloudflare.com', 'x.trycloudflare.com%3A81', 'a.b.trycloudflare.com', 'x.ts.net', '']) {
        assert.equal(await open(`#to=${to}&t=${t}`), null, to);
    }
    assert.equal(await open('#to=x.trycloudflare.com'), null);
    assert.equal(await open('#to=x.trycloudflare.com&t=short'), null);
});
