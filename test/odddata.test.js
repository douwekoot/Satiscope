// Odd game data: one field at a time of the recorded FRM answers replaced by something of the wrong type. FRM and mods
// can answer anything, and nothing in the processing may throw on it (core.js would have to quarantine the endpoint).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tryProcess} from '../src/blame.js';
import {liveLayers, staticLayers} from '../src/geometry.js';
import {areasOf} from '../src/areas.js';
import {resourcesOf} from '../src/resources.js';
import {sanitize} from '../src/source.js';
import {loadFixtures} from './fixtures/load.js';

const JUNK = [null, undefined, 'x', -1, {}, [], [null], [{}]];
const base = loadFixtures();

/** Every field path in the first few items of one endpoint, list positions counted once. */
function fieldsOf(list) {
    const fields = new Map();
    const walk = (value, path) => {
        if (Array.isArray(value)) value.slice(0, 2).forEach((v, i) => walk(v, [...path, i]));
        else if (value && typeof value === 'object') {
            for (const [key, v] of Object.entries(value)) {
                const next = [...path, key];
                fields.set(next.map((x) => (typeof x === 'number' ? '*' : x)).join('.'), next);
                walk(v, next);
            }
        }
    };
    list.slice(0, 2).forEach((v) => walk(v, []));
    return fields;
}

function withJunk(list, path, junk) {
    const copy = structuredClone(list.slice(0, 6));
    for (const item of copy) {
        let o = item;
        for (let i = 0; i < path.length - 1 && o; i++) o = o[path[i]];
        if (o && typeof o === 'object') o[path.at(-1)] = junk;
    }
    return copy;
}

for (const [endpoint, answer] of Object.entries(base)) {
    test(`odd values in ${endpoint} never throw`, () => {
        const list = Array.isArray(answer) ? answer : [answer];
        for (const [name, path] of fieldsOf(list)) {
            for (const junk of JUNK) {
                const data = {...base, [endpoint]: sanitize(endpoint, withJunk(list, path, junk))};
                const what = `${endpoint} ${name} = ${JSON.stringify(junk) ?? String(junk)}`;
                assert.equal(tryProcess(data)?.stack, undefined, what);
                assert.doesNotThrow(() => {
                    const live = liveLayers(data);
                    staticLayers(data);
                    resourcesOf(live, areasOf(live, {}, {}));
                }, what);
            }
        }
    });
}
