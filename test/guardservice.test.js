// The Linux guard service of our game mod: its unit, its clean-up script and when it is there. Fake folders and a
// fake systemctl, any OS but Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {GUARD_UNIT, cleanupScript, guardCommand, guardUnit, guardUnitFile, syncGuard} from '../src/guardservice.js';
import {installLoginEntry} from '../src/loginentry.js';
import {FOLDER_LIST, MARKER, UPLUGIN, syncMod} from '../src/modinstall.js';

const skip = process.platform === 'win32';
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'guard-'));
const put = (dir, ...files) => {
    mkdirSync(dir, {recursive: true});
    for (const f of files) writeFileSync(path.join(dir, f), 'x');
    return dir;
};

test('the unit quotes every word and takes the mod out before a start and after a stop', () => {
    const unit = guardUnit({argv: ['/a b/S%1$HOME.AppImage', '-e', 'x("y")'], env: {ELECTRON_RUN_AS_NODE: '1'}}, '/c/mod-out.sh', '/c/list');
    assert.match(unit, /^ExecStart=:"\/a b\/S%%1\$HOME\.AppImage" "-e" "x\(\\"y\\"\)"$/m);
    assert.equal(unit.match(/^Exec(StartPre|StopPost)=-:\/bin\/sh "\/c\/mod-out\.sh" "\/c\/list"$/gm).length, 2);
    assert.match(unit, /^Environment="SATISCOPE_GUARD=1"$/m);
    assert.match(unit, /^WantedBy=default\.target$/m);
    assert.throws(() => guardUnit({argv: ['a\nb']}, 's', 'l'));
});

test('an AppImage runs modguard.js inside its own mount', () => {
    const {argv, env} = guardCommand('/x/S.AppImage');
    assert.equal(argv[0], '/x/S.AppImage');
    assert.match(argv[2], /resources','app','src','modguard\.js/);
    assert.equal(env.ELECTRON_RUN_AS_NODE, '1');
});

test('the clean-up script only takes out our own mod', {skip}, () => {
    const root = tmp();
    const ours = put(path.join(root, 'a b', 'SatiscopeLink'), MARKER, UPLUGIN);
    const foreign = put(path.join(root, 'foreign'), UPLUGIN);
    const developer = put(path.join(root, 'developer'), MARKER, UPLUGIN);
    const link = path.join(root, 'link');
    symlinkSync(developer, link);
    const script = path.join(root, 'out.sh');
    const list = path.join(root, 'list');
    writeFileSync(script, cleanupScript());
    writeFileSync(list, `${ours}\n${foreign}\n${link}\n${root}/gone\n`);
    execFileSync('/bin/sh', [script, list]);
    assert.ok(!existsSync(path.join(ours, UPLUGIN)));
    assert.ok(existsSync(path.join(ours, MARKER)));
    assert.ok(existsSync(path.join(foreign, UPLUGIN)));
    assert.ok(existsSync(path.join(developer, UPLUGIN)));
    execFileSync('/bin/sh', [script, path.join(root, 'no list')]);
});

test('the service follows the autostart switch', {skip}, () => {
    const env = {HOME: tmp()};
    const calls = [];
    const sync = (more) => syncGuard({env, run: (...a) => calls.push(a.join(' ')), packages: [{}], appImage: '/x/S.AppImage', ...more});
    const unit = guardUnitFile(env);
    assert.equal(sync(), 'off');
    installLoginEntry(['/x/S.AppImage', '--watch'], env);
    assert.equal(sync({packages: []}), 'no-mod');
    assert.deepEqual(calls, []);
    assert.equal(sync(), 'on');
    assert.deepEqual(calls.splice(0), ['daemon-reload', `enable ${GUARD_UNIT}`, `restart ${GUARD_UNIT}`]);
    assert.equal(sync(), 'on'); // unchanged: a service the user switched off stays off
    assert.deepEqual(calls, []);
    assert.equal(sync({appImage: '/new/S.AppImage'}), 'on'); // moved: brought up to date, not switched on again
    assert.deepEqual(calls.splice(0), ['daemon-reload', `try-restart ${GUARD_UNIT}`]);
    assert.equal(sync({enable: true}), 'on');
    assert.deepEqual(calls.splice(0), ['daemon-reload', `enable ${GUARD_UNIT}`, `restart ${GUARD_UNIT}`]);
    assert.equal(sync({appImage: '/new/S.AppImage'}), 'on');
    calls.length = 0;
    assert.match(readFileSync(unit, 'utf8'), /\/new\/S\.AppImage/);
    assert.ok(existsSync(path.join(env.HOME, '.config', 'Satiscope', 'mod-out.sh')));
});

test('the clean-up script is brought up to date while the service stays as it is', {skip}, () => {
    const env = {HOME: tmp()};
    const calls = [];
    const sync = () => syncGuard({env, run: (...a) => calls.push(a.join(' ')), packages: [{}], appImage: '/x/S.AppImage'});
    installLoginEntry(['/x/S.AppImage', '--watch'], env);
    sync();
    calls.length = 0;
    const script = path.join(env.HOME, '.config', 'Satiscope', 'mod-out.sh');
    writeFileSync(script, '# an older version\n');
    sync();
    assert.equal(readFileSync(script, 'utf8'), cleanupScript());
    rmSync(script);
    sync();
    assert.ok(existsSync(script));
    assert.deepEqual(calls, []);
});

test('without a systemd user session no service stays behind', {skip}, () => {
    const env = {HOME: tmp()};
    installLoginEntry(['/x/S.AppImage', '--watch'], env);
    const run = () => {
        throw new Error('no bus');
    };
    assert.equal(syncGuard({env, run, packages: [{}], appImage: '/x/S.AppImage'}), 'no-systemd');
    assert.ok(!existsSync(guardUnitFile(env)));
});

test('a folder is on the clean-up list before the mod goes in', async () => {
    const root = tmp();
    const gameDir = path.join(root, 'Satisfactory');
    await syncMod({gameDirs: [gameDir], dataDir: root, pkgs: [], isGameRunning: async () => false, isBusy: () => false});
    await syncMod({gameDirs: [gameDir], dataDir: root, pkgs: [], isGameRunning: async () => false, isBusy: () => false});
    assert.equal(readFileSync(path.join(root, FOLDER_LIST), 'utf8'), `${path.join(gameDir, 'FactoryGame', 'Mods', 'SatiscopeLink')}\n`);
});
