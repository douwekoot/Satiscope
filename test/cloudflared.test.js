import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {ASSET, CloudflaredInstaller} from '../src/cloudflared.js';
import {findOnPath} from '../src/tunnel.js';

const BYTES = Buffer.from('not really a program');
const SIGNED = {status: 'Valid', subject: 'CN="Cloudflare, Inc.", O="Cloudflare, Inc.", L=San Francisco, C=US'};
const URL_ = `https://github.com/cloudflare/cloudflared/releases/download/2026.1.0/${ASSET}`;

function make(t, {release = {}, asset = {}, body = BYTES, finalUrl = 'https://objects.githubusercontent.com/x', signature = SIGNED} = {}) {
    const dir = mkdtempSync(path.join(tmpdir(), 'sc-cf-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const calls = [];
    const fetchFn = async (url) => {
        calls.push(url);
        if (url.startsWith('https://api.github.com/')) {
            return {
                ok: true, status: 200, json: async () => ({
                    tag_name: '2026.1.0', assets: [{name: ASSET, size: BYTES.length, digest: `sha256:${createHash('sha256').update(BYTES).digest('hex')}`, browser_download_url: URL_, ...asset}], ...release,
                }),
            };
        }
        return {ok: true, status: 200, url: finalUrl, body: (async function* () { yield body; })()};
    };
    const inst = new CloudflaredInstaller({dir: path.join(dir, 'cf'), fetchFn, signature: async () => signature, platform: 'win32'});
    return {inst, calls};
}

async function install(inst) {
    await inst.check();
    inst.install('2026.1.0');
    await inst.done;
    return inst.info();
}

test('cloudflared: installs the confirmed version, verifies it before use and removes it', async (t) => {
    const {inst, calls} = make(t);
    assert.throws(() => inst.install('2026.1.0'), RangeError); // nothing confirmed yet
    await inst.check();
    assert.equal(calls.length, 1); // checking downloads nothing
    assert.throws(() => inst.install('2025.1.0'), RangeError);
    const info = await install(inst);
    assert.equal(info.error, null);
    assert.deepEqual(info.installed, {version: '2026.1.0', size: BYTES.length});
    assert.equal(await inst.verifiedPath(), inst.file);
    assert.deepEqual(readFileSync(inst.file), BYTES);
    writeFileSync(inst.file, 'swapped');
    await assert.rejects(inst.verifiedPath(), /has changed/);
    assert.equal((await inst.remove()).installed, null);
    assert.equal(existsSync(inst.file), false);
    assert.equal(await inst.verifiedPath(), null);
});

for (const [name, opts, message] of [
    ['a wrong checksum', {body: Buffer.from('not really a program'.toUpperCase())}, /checksum/],
    ['more bytes than announced', {body: Buffer.concat([BYTES, BYTES])}, /larger/],
    ['fewer bytes than announced', {body: BYTES.subarray(1)}, /incomplete/],
    ['a redirect off GitHub', {finalUrl: 'https://example.com/x'}, /redirected/],
    ['no signature', {signature: {status: 'NotSigned', subject: ''}}, /not signed/],
    ['another signer', {signature: {status: 'Valid', subject: 'CN=Other, O="Cloudflare, Inc. Fans"'}}, /not signed/],
]) {
    test(`cloudflared: keeps nothing after ${name}`, async (t) => {
        const {inst} = make(t, opts);
        const info = await install(inst);
        assert.match(info.error, message);
        assert.equal(info.installed, null);
        assert.equal(existsSync(inst.file), false);
        assert.equal(existsSync(path.join(inst.dir, 'download.part.exe')), false);
    });
}

test('cloudflared: a release without a checksum or from another place is not offered', async (t) => {
    for (const asset of [{digest: null}, {browser_download_url: 'https://example.com/x.exe'}, {size: 0}]) {
        const {inst} = make(t, {asset});
        const info = await inst.check();
        assert.equal(info.latest, null);
        assert.match(info.error, /checksum/);
    }
});

test('cloudflared: the PATH lookup ignores the current folder', () => {
    assert.equal(findOnPath({PATH: ['.', ''].join(path.delimiter)}), null);
});
