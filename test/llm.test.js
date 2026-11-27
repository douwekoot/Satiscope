import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LlmAdvisor, runClaude } from '../src/llm.js';

function setup(opts = {}, impl) {
  const calls = [];
  let t = 1000;
  const runner = async (prompt, o) => {
    calls.push({ prompt, o });
    return impl ? impl(prompt, o) : 'tip one\ntip two';
  };
  const advisor = new LlmAdvisor({ now: () => t, runner, cooldownMs: 300000, ...opts });
  return { advisor, calls, advance: (ms) => { t += ms; } };
}

test('runClaude is exported as a function', () => {
  assert.equal(typeof runClaude, 'function');
});

test('disabled never calls runner', async () => {
  const { advisor, calls } = setup({ enabled: false });
  const r = await advisor.maybeAdvise('summary');
  assert.equal(r.skipped, 'disabled');
  assert.deepEqual(r.tips, []);
  assert.equal(calls.length, 0);
});

test('prompt contains summary text and runner gets timeout', async () => {
  const { advisor, calls } = setup({ timeoutMs: 4321 });
  const r = await advisor.maybeAdvise('IRON PLATES LOW');
  assert.deepEqual(r.tips, ['tip one', 'tip two']);
  assert.ok(calls[0].prompt.includes('IRON PLATES LOW'));
  assert.ok(/3/.test(calls[0].prompt));
  assert.equal(calls[0].o.timeoutMs, 4321);
});

test('cooldown skips changed summary within window, allows after', async () => {
  const { advisor, calls, advance } = setup();
  await advisor.maybeAdvise('a');
  advance(1000);
  const r = await advisor.maybeAdvise('b');
  assert.equal(r.skipped, 'cooldown');
  assert.equal(calls.length, 1);
  advance(300000);
  const r2 = await advisor.maybeAdvise('b');
  assert.equal(r2.skipped, undefined);
  assert.equal(calls.length, 2);
});

test('unchanged summary skipped after cooldown', async () => {
  const { advisor, calls, advance } = setup();
  await advisor.maybeAdvise('same');
  advance(400000);
  const r = await advisor.maybeAdvise('same');
  assert.equal(r.skipped, 'unchanged');
  assert.equal(calls.length, 1);
});

test('force bypasses cooldown', async () => {
  const { advisor, calls } = setup();
  await advisor.maybeAdvise('a');
  const r = await advisor.maybeAdvise('b', { force: true });
  assert.equal(r.skipped, undefined);
  assert.equal(calls.length, 2);
});

test('busy while in flight', async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const { advisor, calls } = setup({}, async () => { await gate; return 'x'; });
  const p1 = advisor.maybeAdvise('a');
  const r2 = await advisor.maybeAdvise('b', { force: true });
  assert.equal(r2.skipped, 'busy');
  release();
  const r1 = await p1;
  assert.deepEqual(r1.tips, ['x']);
  assert.equal(calls.length, 1);
});

test('parses bullets, numbering, blanks and caps at 3', async () => {
  const out = '\n- first\n* second\n\n1. third\n2) fourth\n  5. fifth  \n';
  const { advisor } = setup({}, async () => out);
  const r = await advisor.maybeAdvise('a');
  assert.deepEqual(r.tips, ['first', 'second', 'third']);
});

test('runner rejection returns error, never throws, starts cooldown', async () => {
  const { advisor, calls } = setup({}, async () => { throw new Error('timeout'); });
  const r = await advisor.maybeAdvise('a');
  assert.deepEqual(r.tips, []);
  assert.match(r.error, /timeout/);
  const r2 = await advisor.maybeAdvise('b');
  assert.equal(r2.skipped, 'cooldown');
  assert.equal(calls.length, 1);
});
