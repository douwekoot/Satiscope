// Linux start at login: the XDG autostart entry and stopping its watcher. Fake folders, any OS but Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {desktopEntry, installLoginEntry, refreshLoginEntry, removeLoginEntry, stopWatchers} from '../src/loginentry.js';

const skip = process.platform === 'win32';
const home = () => ({HOME: mkdtempSync(path.join(os.tmpdir(), 'login-'))});
const exec = (text) => text.match(/^Exec=(.*)$/m)[1];

test('quotes every argument of the Exec line', () => {
    assert.equal(exec(desktopEntry(['/a b/S.AppImage', '--watch'])), '"/a b/S.AppImage" "--watch"');
    assert.equal(exec(desktopEntry(['a"$`\\%'])), '"a\\\\"\\\\$\\\\`\\\\\\\\%%"');
});

test('installs, follows a moved AppImage and removes', {skip}, () => {
    const env = home();
    const file = installLoginEntry(['/old/S.AppImage', '--watch'], env);
    assert.equal(file, path.join(env.HOME, '.config', 'autostart', 'satiscope.desktop'));
    writeFileSync(file, `${readFileSync(file, 'utf8')}Hidden=true\n`); // switched off stays off
    assert.equal(refreshLoginEntry('/new/$&.AppImage', env), true);
    assert.match(readFileSync(file, 'utf8'), /new[\s\S]*Hidden=true/);
    assert.equal(refreshLoginEntry('/new/$&.AppImage', env), false);
    removeLoginEntry(env);
    assert.equal(refreshLoginEntry('/new/S.AppImage', env), false);
});

test('leaves an entry made from source alone', {skip}, () => {
    const env = home();
    installLoginEntry(['/usr/bin/node', '/src/autostart.js'], env);
    assert.equal(refreshLoginEntry('/new/S.AppImage', env), false);
});

test('stops the watchers and nothing else', {skip}, () => {
    const procDir = mkdtempSync(path.join(os.tmpdir(), 'proc-'));
    const own = fileURLToPath(new URL('../src/autostart.js', import.meta.url));
    const put = (pid, ...args) => {
        mkdirSync(path.join(procDir, String(pid)));
        writeFileSync(path.join(procDir, String(pid), 'cmdline'), `${args.join('\0')}\0`);
    };
    put(10, '/usr/bin/node', own);
    put(11, 'satiscope', '/tmp/.mount_SatisAb12/resources/app/src/autostart.js');
    put(12, '/usr/bin/node', '/elsewhere/src/autostart.js');
    put(13, 'satiscope', '/tmp/.mount_SatisAb12/resources/app/src/index.js');
    const killed = [];
    assert.deepEqual(stopWatchers({procDir, kill: (pid) => killed.push(pid)}).sort(), [10, 11]);
    assert.deepEqual(killed.sort(), [10, 11]);
});
