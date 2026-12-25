import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PlayerWatch, playerAlert} from '../src/players.js';

const on = (...names) => names.map((Name) => ({Name, Online: true}));

test('counts online time, and only while polls are close together and the game runs', () => {
    const w = new PlayerWatch();
    w.update('a', on('Ann'), 1000);
    assert.equal(w.update('a', on('Ann'), 11000).stats.Ann.totalMs, 10000);
    assert.equal(w.update('a', on('Ann'), 21000, {paused: true}).stats.Ann.totalMs, 10000);
    assert.equal(w.update('a', on('Ann'), 500000).stats.Ann.totalMs, 10000);
});

test('join and leave events: none on the first look, none for a short flap', () => {
    const w = new PlayerWatch();
    assert.deepEqual(w.update('a', on('Ann'), 1000).events, []);
    assert.deepEqual(w.update('a', on('Ann', 'Ben'), 11000).events, [{type: 'join', name: 'Ben', time: 11000}]);
    assert.deepEqual(w.update('a', on('Ann'), 21000).events, []);
    assert.deepEqual(w.update('a', on('Ann', 'Ben'), 31000).events, []);
    w.update('a', on('Ann'), 41000);
    w.update('a', on('Ann'), 51000);
    w.update('a', on('Ann'), 61000);
    const left = w.update('a', on('Ann'), 71000);
    assert.deepEqual(left.events, [{type: 'leave', name: 'Ben', time: 71000}]);
    assert.equal(left.stats.Ben.since, null);
    assert.equal(left.stats.Ben.lastSeen, 31000);
});

test('records are kept per world across restarts', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sc-players-'));
    const w = new PlayerWatch({dir});
    w.update('a', on('Ann'), 1000);
    w.update('a', on('Ann'), 11000);
    w.save(11000);
    const again = new PlayerWatch({dir});
    assert.equal(again.update('a', [], 20000).stats.Ann.totalMs, 10000);
    assert.deepEqual(again.update('b', [], 21000).stats, {});
    rmSync(dir, {recursive: true, force: true});
});

test('a join reads as an alert', () => {
    assert.equal(playerAlert({type: 'join', name: 'Ann', time: 1}).title, 'Ann joined the game');
});

test('a failed player request changes nobody, and a deleted world is forgotten', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'sc-players-'));
    const w = new PlayerWatch({dir});
    w.update('a', on('Ann'), 1000);
    for (let t = 11000; t <= 51000; t += 10000) {
        const r = w.update('a', undefined, t);
        assert.deepEqual(r.events, []);
        assert.equal(r.stats.Ann.since, 1000);
    }
    assert.deepEqual(w.update('a', on('Ann'), 60000).events, []);
    w.save(60000);
    w.forget('a');
    w.save(61000);
    assert.deepEqual(readdirSync(dir), []);
    assert.deepEqual(w.update('b', [], 62000).stats, {});
    rmSync(dir, {recursive: true, force: true});
});

test('with a long poll interval time still counts', () => {
    const w = new PlayerWatch({gapMs: 150000});
    w.update('a', on('Ann'), 0);
    const r = w.update('a', on('Ann', 'Ben'), 61000);
    assert.equal(r.stats.Ann.totalMs, 61000);
    assert.equal(r.events.length, 1);
});

test('today starts again at midnight, total does not; offline and unnamed players are not counted', () => {
    const w = new PlayerWatch();
    const before = new Date(2026, 0, 5, 23, 59, 40).getTime();
    w.update('a', on('Ann'), before);
    assert.equal(w.update('a', on('Ann'), before + 10000).stats.Ann.todayMs, 10000);
    const r = w.update('a', [...on('Ann'), {Name: 'Gone', Online: false}, {Name: '', Online: true}, null], before + 30000);
    assert.deepEqual(Object.keys(r.stats), ['Ann']);
    assert.equal(r.stats.Ann.totalMs, 30000);
    assert.equal(r.stats.Ann.todayMs, 20000);
});
