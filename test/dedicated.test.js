// The HTTPS client against a fake server on this computer. The certificate is made for each run with openssl (no key in
// the repository); without openssl these tests are skipped.
import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {readdir} from 'node:fs/promises';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import {cleanAddress, cleanToken, DedicatedApi, dpapiServerStore, probeCertificate} from '../src/dedicated.js';

const dir = mkdtempSync(path.join(os.tmpdir(), 'sc-api-'));
let tlsFiles = null;
try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=fake', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], {stdio: 'ignore'});
    tlsFiles = {key: readFileSync(path.join(dir, 'k.pem')), cert: readFileSync(path.join(dir, 'c.pem'))};
} catch { /* no openssl here */
}
const skip = tlsFiles ? false : 'openssl is not available';

let server;
let address;
let fingerprint;
const seen = [];
before(async () => {
    if (skip) return;
    server = https.createServer(tlsFiles, async (req, res) => {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = Buffer.concat(chunks).toString('latin1');
        seen.push({auth: req.headers.authorization, type: req.headers['content-type'], body});
        if (req.headers.authorization !== 'Bearer good') {
            res.writeHead(401);
            return res.end('{"errorCode":"insufficient_scope","errorMessage":"no"}');
        }
        if (body.includes('DownloadSaveGame')) {
            res.writeHead(200, {'Content-Type': 'application/octet-stream'});
            return res.end('SAVEDATA');
        }
        if (body.includes('QueryServerState')) {
            res.writeHead(200, {'Content-Type': 'application/json'});
            return res.end('{"data":{"serverGameState":{"activeSessionName":"S"}}}');
        }
        res.writeHead(204);
        return res.end();
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    address = {host: '127.0.0.1', port: server.address().port};
    fingerprint = await probeCertificate(address);
});
after(() => {
    server?.close();
    rmSync(dir, {recursive: true, force: true});
});

const api = (extra = {}) => new DedicatedApi({...address, fingerprint, token: 'good', ...extra});

test('calls carry the token and return the data', {skip}, async () => {
    assert.equal((await api().call('QueryServerState')).serverGameState.activeSessionName, 'S');
    assert.equal(await api().call('SaveGame', {saveName: 'a'}), null);
    assert.equal(seen.at(-1).auth, 'Bearer good');
    assert.doesNotMatch(JSON.stringify(api()), /good/);
});

test('another certificate gets nothing, not even the token', {skip}, async () => {
    const n = seen.length;
    await assert.rejects(api({fingerprint: 'AA'.repeat(32)}).call('QueryServerState'), {code: 'cert_changed'});
    assert.equal(seen.length, n);
});

test('a refused token and a silent server are told apart', {skip}, async () => {
    await assert.rejects(api({token: 'bad'}).call('QueryServerState'), {code: 'unauthorized'});
    await assert.rejects(new DedicatedApi({host: '127.0.0.1', port: 1, fingerprint, token: 'good'}).call('QueryServerState'), {code: 'unreachable'});
});

test('downloads to a file with a size cap, uploads as multipart without load-on-upload', {skip}, async () => {
    const file = path.join(dir, 'out', 'a.sav');
    assert.equal(await api().download('a', file), 8);
    assert.equal(readFileSync(file, 'utf8'), 'SAVEDATA');
    const big = path.join(dir, 'big', 'b.sav');
    await assert.rejects(api().download('a', big, {cap: 3}), /larger/);
    assert.ok(!existsSync(big));
    assert.deepEqual(await readdir(path.dirname(big)), []);
    writeFileSync(path.join(dir, 'up.sav'), 'UPLOADME');
    await api().upload('my save', path.join(dir, 'up.sav'));
    const last = seen.at(-1);
    assert.match(last.type, /^multipart\/form-data; boundary=/);
    assert.match(last.body, /"loadSaveGame":false/);
    assert.match(last.body, /name="saveGameFile"[\s\S]*UPLOADME/);
});

test('addresses and tokens are checked', () => {
    assert.deepEqual(cleanAddress({host: ' NAS.local ', port: '7777'}), {host: 'nas.local', port: 7777});
    for (const host of ['https://x', 'a/b', 'user@x', '']) assert.throws(() => cleanAddress({host}));
    assert.throws(() => cleanToken('a b'));
    assert.throws(() => cleanToken('a\nb'));
});

test('a token that cannot be decrypted does not start PowerShell on every poll', {skip: process.platform === 'win32' && 'uses a stand-in powershell.exe'}, (t) => {
    const runs = path.join(dir, 'runs');
    const file = path.join(dir, 'token.dat');
    writeFileSync(path.join(dir, 'powershell.exe'), `#!/bin/sh\necho x >> '${runs}'\nexit 1\n`, {mode: 0o755});
    writeFileSync(file, 'AAAA');
    const {PATH} = process.env;
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    process.env.PATH = `${dir}:${PATH}`;
    Object.defineProperty(process, 'platform', {...platform, value: 'win32'});
    t.after(() => {
        process.env.PATH = PATH;
        Object.defineProperty(process, 'platform', platform);
    });
    t.mock.timers.enable({apis: ['Date'], now: 1e12});
    const tokens = dpapiServerStore(file);
    const count = () => readFileSync(runs, 'utf8').trim().split('\n').length;
    for (let i = 0; i < 5; i++) assert.throws(() => tokens.get(), /connect again/);
    assert.equal(count(), 1);
    t.mock.timers.tick(11 * 60000);
    assert.throws(() => tokens.get(), /connect again/);
    assert.equal(count(), 2, 'a passing failure heals by itself');
});
