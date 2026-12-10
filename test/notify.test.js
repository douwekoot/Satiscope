import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const {toastFor, showHash, SseParser} = createRequire(import.meta.url)('../electron/notify.cjs');

const fuse = {
    kind: 'fuse',
    title: 'Fuse tripped on circuit 1',
    body: 'Reset it.',
    target: {type: 'circuit', id: 1, circuits: [1]}
};
const derail = {
    kind: 'derailed',
    title: 'Train to Coal derailed',
    body: 'Rerail it.',
    target: {type: 'trains', id: 't1'}
};
const full = {kind: 'storageFull', title: 'Storage Container is full', body: '', target: {type: 'storage', id: 's1'}};

test('notify: one alert is one toast that links to its target', () => {
    const t = toastFor([derail]);
    assert.equal(t.title, 'Train to Coal derailed');
    assert.equal(t.body, 'Rerail it.');
    assert.deepEqual(JSON.parse(decodeURIComponent(t.hash.replace('#show=', ''))),
        {kind: 'derailed', title: derail.title, body: derail.body, target: derail.target});
    assert.equal(toastFor([{...derail, reminder: true}]).title, 'Still: Train to Coal derailed');
    assert.equal(toastFor([]), null);
    assert.equal(showHash(null), '');
});

test('notify: a burst is grouped, worst first', () => {
    const t = toastFor([full, derail, fuse, full, full]);
    assert.equal(t.title, '5 problems in your factory');
    assert.equal(t.body.split('\n')[0], fuse.title);
    assert.match(t.body, /and 2 more$/);
    assert.equal(t.hash, showHash(fuse));
});

test('notify: SSE parser handles split chunks and skips other events', () => {
    const got = [];
    const p = new SseParser((e, d) => got.push([e, d]));
    p.push('event: alerts\ndata: [{"ki');
    p.push('nd":"fuse"}]\n\nevent: status\r\ndata: {"online":true}\r\n\r\n: comment\n\ndata: nope\n\n');
    assert.deepEqual(got, [['alerts', [{kind: 'fuse'}]], ['status', {online: true}]]);
});
