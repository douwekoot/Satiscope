import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {updateModels, waitForModels} from '../src/gamemodels.js';

// A shell script stands in for the extractor, so these run everywhere but Windows.
const skip = process.platform === 'win32';

function setup(script) {
    const root = mkdtempSync(path.join(os.tmpdir(), 'models-'));
    const paks = path.join(root, 'game', 'FactoryGame', 'Content', 'Paks');
    mkdirSync(paks, {recursive: true});
    writeFileSync(path.join(paks, 'a.pak'), 'one');
    const exe = path.join(root, 'fake.sh');
    writeFileSync(exe, `#!/bin/sh\necho run >> "${root}/runs"\n${script}\n`);
    chmodSync(exe, 0o755);
    const run = (more) => updateModels({
        exe, gameDir: path.join(root, 'game'), assets: path.join(root, 'assets'), version: '1', checkMs: 20,
        isGameRunning: async () => false, ...more,
    });
    const runs = () => (existsSync(`${root}/runs`) ? readFileSync(`${root}/runs`, 'utf8').trim().split('\n').length : 0);
    return {root, paks, run, runs, index: path.join(root, 'assets', 'models', 'index.json')};
}

const OK = 'mkdir -p "$2" && echo "{}" > "$2/index.json"';

test('extracts once, and again when the game or Satiscope changes', {skip}, async () => {
    const s = setup(OK);
    assert.equal(await s.run(), 'ok');
    assert.ok(existsSync(s.index));
    assert.equal(await s.run(), 'current');
    writeFileSync(path.join(s.paks, 'a.pak'), 'updated game');
    assert.equal(await s.run(), 'ok');
    assert.equal(await s.run({version: '2'}), 'ok');
    assert.equal(s.runs(), 3);
});

test('waits while the game runs and stops when it starts', {skip}, async () => {
    const s = setup(`sleep 5; ${OK}`);
    assert.equal(await s.run({isGameRunning: async () => true}), 'game-running');
    assert.equal(s.runs(), 0);
    let calls = 0;
    assert.equal(await s.run({isGameRunning: async () => ++calls > 2}), 'stopped');
    assert.ok(!existsSync(s.index));
    assert.ok(!existsSync(path.join(s.root, 'assets', 'models.lock')));
});

test('a failure keeps the old models and is not retried until something changes', {skip}, async () => {
    const s = setup(`[ -f "$1/broken" ] && exit 1; ${OK}`);
    assert.equal(await s.run(), 'ok');
    writeFileSync(path.join(s.paks, 'broken'), '');
    assert.equal(await s.run({version: '2'}), 'failed');
    assert.ok(existsSync(s.index));
    assert.equal(await s.run({version: '2'}), 'current');
    assert.equal(s.runs(), 2);
});

test('a failed library download is tried again', {skip}, async () => {
    const s = setup('exit 3');
    assert.equal(await s.run(), 'offline');
    assert.equal(await s.run(), 'offline');
    assert.equal(s.runs(), 2);
});

test('an extractor that hangs is stopped and counts as failed', {skip}, async () => {
    const s = setup(`exec sleep 30; ${OK}`);
    const began = Date.now();
    assert.equal(await s.run({maxMs: 100}), 'failed');
    assert.ok(Date.now() - began < 5000);
    assert.ok(!existsSync(path.join(s.root, 'assets', 'models.lock')));
    assert.equal(await s.run({maxMs: 100}), 'current');
    assert.equal(s.runs(), 1);
});

test('one extractor at a time, and none without a game or an extractor', {skip}, async () => {
    const s = setup(OK);
    mkdirSync(path.join(s.root, 'assets'));
    writeFileSync(path.join(s.root, 'assets', 'models.lock'), String(process.pid));
    assert.equal(await s.run(), 'busy');
    assert.equal(await s.run({gameDir: path.join(s.root, 'nowhere')}), 'unavailable');
    assert.equal(await s.run({exe: null}), 'unavailable');
});

test('the waiter stays until the game closes, and only one waits', async () => {
    const assets = path.join(mkdtempSync(path.join(os.tmpdir(), 'models-')), 'assets');
    const results = ['game-running', 'stopped', 'ok'];
    let second;
    const first = await waitForModels({
        assets, everyMs: 5, update: async () => {
            second ??= await waitForModels({assets, update: async () => 'ok'});
            return results.shift();
        },
    });
    assert.equal(first, 'ok');
    assert.equal(second, 'busy');
    assert.ok(!existsSync(path.join(assets, 'models-wait.lock')));
});
