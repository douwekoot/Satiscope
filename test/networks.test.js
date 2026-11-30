import { test } from 'node:test';
import assert from 'node:assert/strict';
import { components, networkOf, resolveNetworks } from '../web/src/map/netcore.js';

const line = (id, pts) => { const p = Float32Array.from(pts.flat()); let len = 0; for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return { id, p, len }; };
const world = () => {
  const belts = [line('a', [[0, 0], [50, 0]]), line('b', [[52, 0], [100, 0]]), line('c', [[100, 2], [150, 0]]), line('far', [[500, 500], [600, 500]]), line('d', [[1000, 0], [1040, 0]])];
  return { belts, lineById: new Map(belts.map((l) => [l.id, l])) };
};

test('networks: lines whose ends meet (within a splitter gap) are one network, others are not', () => {
  const S = world();
  assert.deepEqual(networkOf(S, 'belts', 'a', null).map((l) => l.id).sort(), ['a', 'b', 'c']);
  assert.deepEqual(networkOf(S, 'belts', 'far', null).map((l) => l.id), ['far']);
});

test('networks: Through machines joins lines that end at the same machine', () => {
  const S = world();
  assert.equal(networkOf(S, 'belts', 'far', null).length, 1);
  const withMachine = networkOf(S, 'belts', 'c', [[150, 0], [155, 5]]);
  assert.ok(withMachine.some((l) => l.id === 'a'));
  const S2 = world();
  // a machine between 'c' (ends at 150,0) and 'd' (starts at 1000,0) is too far from both: no join
  assert.deepEqual(networkOf(S2, 'belts', 'd', [[600, 0]]).map((l) => l.id), ['d']);
});

test('networks: a saved network follows its lines by position and survives a changed seed', () => {
  const S = world();
  const saved = [{ id: 'n1', name: 'Main', color: '#fff', layer: 'belts', seeds: ['gone', 'b'], through: false }, { id: 'n2', name: 'Lost', color: '#fff', layer: 'belts', seeds: ['gone'], through: false }];
  const got = resolveNetworks(S, saved, []);
  assert.equal(got.length, 1);
  assert.equal(got[0].lines.length, 3);
  assert.ok(components(S, 'belts', null).comps.length >= 3);
});
