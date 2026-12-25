// What the app keeps in the browser (web/src/store.js): a write that fails is reported.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {onStoreFail, saveLocal} from '../web/src/store.js';

test('a full browser storage is reported once per store, and again after it worked in between', () => {
    const kept = {};
    let full = true;
    globalThis.localStorage = {
        setItem: (k, v) => {
            if (full) throw new Error('QuotaExceededError');
            kept[k] = v;
        },
    };
    try {
        const said = [];
        onStoreFail((t) => said.push(t));
        saveLocal('a', 1);
        saveLocal('a', 2);
        assert.equal(said.length, 1);
        full = false;
        saveLocal('a', 3);
        assert.equal(kept.a, '3');
        full = true;
        saveLocal('a', 4);
        assert.equal(said.length, 2);
    } finally {
        delete globalThis.localStorage;
    }
});
