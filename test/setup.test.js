// The installer's setup step and the autostart launcher, run as scripts with their own user folder.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const script = (name) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));

function userFolder(t) {
    const dir = mkdtempSync(path.join(tmpdir(), 'sc-setup-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    return dir;
}

test('setup: running the installer again keeps a host on another PC and changes only its port', (t) => {
    const dir = userFolder(t);
    const file = path.join(dir, 'config.json');
    const hostAfter = (before) => {
        writeFileSync(file, JSON.stringify(before));
        const r = spawnSync(process.execPath, [script('setup.js'), '--frm-port', '8090', '--config', file], {env: {...process.env, APPDATA: dir}, encoding: 'utf8'});
        assert.equal(r.status, 0, r.stderr);
        return JSON.parse(readFileSync(file, 'utf8')).host;
    };
    assert.equal(hostAfter({host: 'http://192.168.1.50:8080'}), 'http://192.168.1.50:8090');
    assert.equal(hostAfter({}), 'http://127.0.0.1:8090');
    assert.equal(hostAfter({host: 'nonsense'}), 'http://127.0.0.1:8090');
});

// Never on Windows: it would stop the watchers that run there.
test('autostart: the launcher is written so that Windows reads accents in a path', {skip: process.platform === 'win32'}, (t) => {
    const dir = userFolder(t);
    const startup = path.join(dir, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    mkdirSync(startup, {recursive: true});
    for (const exe of ['powershell.exe', 'wscript.exe']) writeFileSync(path.join(dir, exe), '#!/bin/sh\n', {mode: 0o755});
    const r = spawnSync(process.execPath, [script('autostart.js'), 'install', '--session', 'José'], {env: {...process.env, APPDATA: dir, PATH: `${dir}:${process.env.PATH}`}, encoding: 'utf8'});
    assert.equal(r.status, 0, r.stderr);
    const raw = readFileSync(path.join(startup, 'Satiscope.vbs'));
    assert.deepEqual([...raw.subarray(0, 2)], [0xff, 0xfe]);
    assert.match(raw.toString('utf16le'), /""José""/);
});
