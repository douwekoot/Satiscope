import test from 'node:test';
import assert from 'node:assert/strict';
import {exportWork, mergeWork, parseWork} from '../web/src/workfile.js';

const empty = {projects: [], phaseMap: {}, userTasks: [], extra: {}, done: {}};
const file = {
    format: 'satiscope-work',
    version: 1,
    projects: [{
        name: 'Copper',
        phases: [{
            name: 'Foundations',
            tasks: ['Pour pad', {text: 'Place smelters', done: true, subtasks: ['Ingots', {text: 'Wire', done: true}]}]
        }],
        tasks: ['Survey']
    }],
    tasks: ['Loose']
};

test('parse accepts shorthand and normalises', () => {
    const r = parseWork(JSON.stringify(file));
    assert.ok(r.ok);
    assert.equal(r.data.projects[0].phases[0].tasks[1].subtasks[1].done, true);
    assert.equal(r.data.tasks[0].text, 'Loose');
});

test('parse reports every problem with its path', () => {
    const bad = parseWork(JSON.stringify({
        format: 'satiscope-work',
        version: 1,
        projects: [{phases: [{name: 'A', tasks: [{done: 'x'}, 5]}]}]
    }));
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.some((e) => e.startsWith('projects[0].name')));
    assert.ok(bad.errors.some((e) => e.includes('phases[0].tasks[0].text')));
    assert.ok(bad.errors.some((e) => e.includes('tasks[1]')));
    assert.equal(parseWork('{').ok, false);
    assert.equal(parseWork('{"format":"x","version":1}').ok, false);
    assert.match(parseWork('{"format":"satiscope-work","version":9}').errors[0], /version 9/);
});

test('merge adds, then a second import adds nothing', () => {
    const data = parseWork(JSON.stringify(file)).data;
    const a = mergeWork(empty, data, 1000);
    assert.deepEqual([a.added.projects, a.added.phases, a.added.tasks], [1, 1, 4]);
    assert.equal(Object.keys(a.state.done).length, 1);
    const b = mergeWork(a.state, data, 2000);
    assert.equal(b.added.tasks, 0);
    assert.equal(b.added.skipped, 4);
    assert.equal(b.state.projects.length, 1);
});

test('export then parse then merge round-trips', () => {
    const a = mergeWork(empty, parseWork(JSON.stringify(file)).data, 1000).state;
    const out = exportWork(a);
    const r = parseWork(JSON.stringify(out));
    assert.ok(r.ok, r.errors?.join());
    const b = mergeWork(empty, r.data, 5000);
    assert.equal(b.state.userTasks.length, 4);
    assert.equal(b.state.userTasks.filter((u) => u.project === 'none').length, 1);
});
