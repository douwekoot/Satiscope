import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {loadConfig, DEFAULTS} from '../src/config.js';

test('config: a settings file merges over the defaults, areas too', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'companion-'));
    const file = path.join(dir, 'c.json');
    writeFileSync(file, '\uFEFF' + JSON.stringify({world: 'My World', port: 8095, areas: {stockFloor: 'Stock'}}));
    const c = loadConfig(file);
    assert.equal(c.file, file);
    assert.equal(c.world, 'My World');
    assert.equal(c.port, 8095);
    assert.equal(c.host, DEFAULTS.host);
    assert.deepEqual(c.areas, {stockFloor: 'Stock'});
});

test('config: a missing explicit file or bad JSON is an error', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'companion-'));
    assert.throws(() => loadConfig(path.join(dir, 'nope.json')), /not found/);
    const bad = path.join(dir, 'bad.json');
    writeFileSync(bad, '{ nope');
    assert.throws(() => loadConfig(bad), /Could not read/);
});

test('config: setting one key of a section keeps the other defaults of that section', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'cfg-')), 'config.json');
    const sections = Object.keys(DEFAULTS).filter((k) => DEFAULTS[k] && typeof DEFAULTS[k] === 'object' && !Array.isArray(DEFAULTS[k]));
    writeFileSync(file, JSON.stringify(Object.fromEntries(sections.map((k) => [k, {madeUp: 1}]))));
    const cfg = loadConfig(file);
    for (const k of sections) assert.deepEqual(cfg[k], {...DEFAULTS[k], madeUp: 1}, k);
});
