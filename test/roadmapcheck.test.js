import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {needsUpdate, ROADMAP} from '../.claude/skills/satiscope-roadmap/check.mjs';

const CHECK = fileURLToPath(new URL('../.claude/skills/satiscope-roadmap/check.mjs', import.meta.url));
const SKILL = fileURLToPath(new URL('../.claude/skills/satiscope-roadmap/SKILL.md', import.meta.url));

let n = 0;
const call = (name, input, is_error = false) => {
    const id = `t${n++}`;
    return [
        JSON.stringify({type: 'assistant', message: {content: [{type: 'tool_use', id, name, input}]}}),
        JSON.stringify({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, is_error}]}}),
    ];
};
const bash = (command, bad) => call('Bash', {command}, bad);
const update = () => call('mcp__claude-artifacts__db_write', {slug: ROADMAP, ops: [{op: 'update', path: 'tasks/live-map'}]});

test('a commit after the last update needs a new one', () => {
    assert.equal(needsUpdate(bash('npm test && git commit -m "x"')), true);
    assert.equal(needsUpdate([...update(), ...bash('git push origin dev')]), true);
    assert.equal(needsUpdate([...bash('git -C /repo commit -m x'), ...update()]), false);
});

test('no commit, a failed commit or a stated reason needs nothing', () => {
    assert.equal(needsUpdate(bash('git status && git log -3')), false);
    assert.equal(needsUpdate(bash('git push origin dev', true)), false);
    assert.equal(needsUpdate([...bash('git push origin dev'), ...bash('node .claude/skills/satiscope-roadmap/check.mjs --none "website"')]), false);
});

test('a write to another page, or a refused one, is no update', () => {
    const work = bash('git push origin dev');
    assert.equal(needsUpdate([...work, ...call('mcp__claude-artifacts__db_write', {slug: 'other', ops: []})]), true);
    assert.equal(needsUpdate([...work, ...call('mcp__claude-artifacts__db_write', {slug: ROADMAP, ops: []}, true)]), true);
    assert.equal(needsUpdate([...work, ...call('Artifact', {action: 'write_db', url: ROADMAP})]), false);
});

test('unreadable input never holds up the agent', () => {
    for (const input of ['', 'no json', '{"transcript_path":"/does/not/exist"}']) {
        const run = spawnSync(process.execPath, [CHECK], {input, encoding: 'utf8'});
        assert.equal(run.status, 0);
        assert.equal(run.stdout, '');
    }
});

test('the skill names the page, and the settings run the check', () => {
    assert.ok(fs.readFileSync(SKILL, 'utf8').includes(ROADMAP));
    const settings = JSON.parse(fs.readFileSync(new URL('../.claude/settings.json', import.meta.url), 'utf8'));
    assert.ok(settings.hooks.Stop[0].hooks[0].command.includes('satiscope-roadmap/check.mjs'));
});

test('the hook command runs from the repository and from the folder above it', () => {
    const settings = JSON.parse(fs.readFileSync(new URL('../.claude/settings.json', import.meta.url), 'utf8'));
    const {command} = settings.hooks.Stop[0].hooks[0];
    const repo = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
    for (const dir of [repo, path.dirname(repo)]) {
        const run = spawnSync('sh', ['-c', command], {input: '{}', encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: dir}});
        if (run.error) return; // no sh here
        assert.equal(run.status, 0, run.stderr);
        assert.equal(run.stderr, '');
    }
});
