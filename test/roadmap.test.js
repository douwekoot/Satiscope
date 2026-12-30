import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parsePlan, syncOps, FILE} from '../scripts/roadmap.js';

const read = () => parsePlan(fs.readFileSync(FILE, 'utf8'));

test('the roadmap can be read: every task is complete and its needs exist', () => {
    const {plan, stages, tasks} = read();
    assert.ok(plan.goal && plan.target);
    assert.ok(stages.length && stages.every(s => s.title && s.target));
    const ids = tasks.map(t => t.id);
    assert.equal(new Set(ids).size, ids.length, 'ids are unique');
    for (const t of tasks) {
        assert.match(t.id, /^[a-z0-9-]+$/);
        assert.ok(t.title && t.done, `${t.id} has a title and a done line`);
        for (const n of t.needs) assert.ok(ids.includes(n), `${t.id} needs ${n}, which does not exist`);
    }
});

test('CRLF line endings give the same plan', () => {
    const lf = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');
    assert.ok(parsePlan(lf).tasks.length);
    assert.deepEqual(parsePlan(lf.replace(/\n/g, '\r\n')), parsePlan(lf));
});

test('no task waits for itself', () => {
    const {tasks} = read();
    const byId = new Map(tasks.map(t => [t.id, t]));
    const visit = (id, trail) => {
        assert.ok(!trail.includes(id), `circle: ${[...trail, id].join(' > ')}`);
        byId.get(id).needs.forEach(n => visit(n, [...trail, id]));
    };
    tasks.forEach(t => visit(t.id, []));
});

test('a sync changes the plan fields only, and leaves the status alone', () => {
    const parsed = read();
    const saved = new Map();
    for (const op of syncOps(parsed)) {
        assert.equal(op.op, 'set');
        saved.set(op.path, {id: op.path.split('/')[1], data: op.data, version: 1});
    }
    assert.deepEqual(syncOps(parsed, saved), []);
    const doc = saved.get(`tasks/${parsed.tasks[0].id}`);
    doc.data = {...doc.data, title: 'Old title', status: 'done', note: 'Mine'};
    saved.set('tasks/gone', {id: 'gone', data: {stage: 's1'}, version: 4});
    assert.deepEqual(syncOps(parsed, saved), [
        {op: 'update', path: `tasks/${parsed.tasks[0].id}`, data: {title: parsed.tasks[0].title}, ifVersion: 1},
        {op: 'delete', path: 'tasks/gone', ifVersion: 4},
    ]);
});
