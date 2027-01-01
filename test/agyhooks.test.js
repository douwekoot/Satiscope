// The Antigravity adapter of the session hooks (.agents/hooks.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';

test('transcript edits and commands are read as Claude Code ones', async () => {
    const {convert} = await import('../.agents/hooks.mjs');
    const {readSession} = await import('../.claude/hooks/session-end.mjs');
    const lines = [
        {type: 'PLANNER_RESPONSE', tool_calls: [
            {name: 'write_file', args: {Path: JSON.stringify('/r/a.js')}},
            {name: 'run_command', args: {CommandLine: JSON.stringify('git commit -m x')}},
        ]},
        {type: 'GENERIC', status: 'DONE', content: 'Created file.'},
        {type: 'GENERIC', status: 'DONE', exit_code: 0, content: '[dev abc1234] x'},
    ].map(JSON.stringify);
    const s = readSession(convert(lines));
    assert.deepEqual([...s.edits.keys()], ['/r/a.js']);
    assert.deepEqual(s.commits.map(c => c.hash), ['abc1234']);
});

test('force pushes, remote deletes and pushes to main are blocked', async () => {
    const {denied} = await import('../.agents/hooks.mjs');
    for (const c of ['git push --force', 'git push origin dev -f', 'git push origin main', 'git push origin --delete x']) assert.equal(denied(c), true, c);
    for (const c of ['git push origin dev', 'git commit -m "push -f"']) assert.equal(denied(c), false, c);
});
