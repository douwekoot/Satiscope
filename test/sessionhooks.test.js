import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {OWNER, report, sync} from '../.claude/hooks/session-start.mjs';
import {needsDecision, openWork, readSession} from '../.claude/hooks/session-end.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));

let n = 0;
const call = (name, input, content = '', is_error = false) => {
    const id = `t${n++}`;
    return [
        JSON.stringify({type: 'assistant', message: {content: [{type: 'tool_use', id, name, input}]}}),
        JSON.stringify({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content, is_error}]}}),
    ];
};
const bash = (command, out, bad) => call('Bash', {command}, out, bad);

// A remote, the folder under test and a second clone that pushes to the same remote
function world(t) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-')));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    const git = (cwd, ...a) => execFileSync('git', ['-C', path.join(dir, cwd), '-c', 'commit.gpgsign=false', ...a], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
    const write = (cwd, file, s) => {
        fs.mkdirSync(path.dirname(path.join(dir, cwd, file)), {recursive: true});
        fs.writeFileSync(path.join(dir, cwd, file), s);
    };
    const setup = cwd => {
        git(cwd, 'config', 'user.name', 'T');
        git(cwd, 'config', 'user.email', OWNER);
        git(cwd, 'config', 'core.autocrlf', 'false');
    };
    fs.mkdirSync(path.join(dir, 'pc'));
    git('.', 'init', '-q', '--bare', '-b', 'dev', 'remote.git');
    git('pc', 'init', '-q', '-b', 'dev');
    setup('pc');
    for (const f of ['.claude/hooks/session-start.mjs', '.claude/hooks/session-end.mjs', '.claude/skills/satiscope-roadmap/check.mjs']) {
        write('pc', f, fs.readFileSync(path.join(ROOT, f)));
    }
    write('pc', 'a.txt', '1\n');
    write('pc', 'b.txt', '1\n');
    git('pc', 'add', '.');
    git('pc', 'commit', '-qm', 'first');
    git('pc', 'remote', 'add', 'origin', path.join(dir, 'remote.git'));
    git('pc', 'push', '-q', '-u', 'origin', 'dev');
    git('.', 'clone', '-q', '-c', 'core.autocrlf=false', path.join(dir, 'remote.git'), 'cloud');
    setup('cloud');
    const pc = path.join(dir, 'pc');
    const cloudPush = file => {
        write('cloud', file, 'cloud\n');
        git('cloud', 'add', '.');
        git('cloud', 'commit', '-qm', `cloud ${file}`);
        git('cloud', 'push', '-q', 'origin', 'dev');
    };
    const commit = (...files) => {
        git('pc', 'add', ...files);
        return git('pc', 'commit', '-m', 'mine');
    };
    let session = 0;
    const stop = (lines, extra = {}) => {
        const transcript_path = path.join(dir, 'log.jsonl');
        fs.writeFileSync(transcript_path, lines.join('\n'));
        const input = JSON.stringify({session_id: `test-${path.basename(dir)}-${session}`, transcript_path, cwd: pc, ...extra});
        const run = spawnSync(process.execPath, [path.join(pc, '.claude/hooks/session-end.mjs')], {input, encoding: 'utf8', env: {...process.env, TMPDIR: dir, TEMP: dir, TMP: dir}});
        assert.equal(run.status, 0, run.stderr);
        return run.stdout ? JSON.parse(run.stdout) : null;
    };
    return {dir, pc, git, write, cloudPush, commit, stop, read: f => fs.readFileSync(path.join(pc, f), 'utf8'), next: () => session++};
}

const game = (t, on) => {
    process.env.SATISCOPE_GAME = on ? 'on' : 'off';
    t.after(() => delete process.env.SATISCOPE_GAME);
};

test('start pulls dev and keeps uncommitted work in other files', t => {
    game(t, false);
    const w = world(t);
    w.cloudPush('a.txt');
    w.write('pc', 'b.txt', 'someone else\n');
    assert.match(sync(w.pc), /Pulled 1 new commits/);
    assert.equal(w.read('a.txt'), 'cloud\n');
    assert.equal(w.read('b.txt'), 'someone else\n');
});

test('start leaves a changed or new file alone when the pull would overwrite it', t => {
    game(t, false);
    const w = world(t);
    w.git('pc', 'config', 'merge.autoStash', 'true');
    w.cloudPush('a.txt');
    w.cloudPush('new.txt');
    w.write('pc', 'a.txt', 'someone else\n');
    w.write('pc', 'new.txt', 'someone else\n');
    assert.match(sync(w.pc), /Git refused to pull/);
    assert.equal(w.read('a.txt'), 'someone else\n');
    assert.equal(w.read('new.txt'), 'someone else\n');
    assert.equal(w.git('pc', 'stash', 'list'), '');
});

test('start pulls nothing during a game, on another branch or beside unpushed commits', t => {
    const w = world(t);
    w.cloudPush('a.txt');
    game(t, true);
    assert.match(sync(w.pc), /game is running/);
    assert.equal(w.read('a.txt'), '1\n');
    game(t, false);
    w.write('pc', 'b.txt', '2\n');
    w.commit('b.txt');
    assert.match(sync(w.pc), /1 unpushed commits and is 1 behind/);
    w.git('pc', 'switch', '-qc', 'other');
    assert.match(sync(w.pc), /branch other/);
    assert.equal(w.read('a.txt'), '1\n');
});

test('start shows the newest commits and what was uncommitted, also without a network', async t => {
    game(t, false);
    const w = world(t);
    w.write('pc', 'b.txt', '2\n');
    w.git('pc', 'remote', 'set-url', 'origin', path.join(w.dir, 'gone.git'));
    const out = await report(w.pc);
    assert.match(out.systemMessage, /Fetching from GitHub failed/);
    assert.match(out.hookSpecificOutput.additionalContext, /first/);
    assert.match(out.hookSpecificOutput.additionalContext, /b\.txt/);
});

test('end counts only the files of this session', t => {
    const w = world(t);
    w.write('pc', 'a.txt', 'other\n');
    w.write('pc', 'b.txt', 'mine\n');
    assert.equal(w.stop(bash('cat a.txt; git status 2>&1')), null);
    const out = w.stop(call('Edit', {file_path: path.join(w.pc, 'b.txt')}));
    assert.equal(out.decision, 'block');
    assert.match(out.reason, /pass: b\.txt\./);
    assert.doesNotMatch(out.reason, /a\.txt/);
    assert.equal(w.stop(call('Edit', {file_path: path.join(w.pc, 'b.txt')}, '', true)), null);
});

test('end sees files that a shell command or a subagent wrote', t => {
    const w = world(t);
    w.write('pc', 'a.txt', 'mine\n');
    assert.match(w.stop(bash("sed -i 's/1/2/' a.txt")).reason, /a\.txt/);
    w.next();
    fs.mkdirSync(path.join(w.dir, 'log/subagents'), {recursive: true});
    fs.writeFileSync(path.join(w.dir, 'log/subagents/agent-1.jsonl'), call('Write', {file_path: path.join(w.pc, 'a.txt')}).join('\n'));
    assert.match(w.stop(bash('ls')).reason, /a\.txt/);
});

test('end waits for the push, and accepts a finished session', t => {
    const w = world(t);
    w.write('pc', 'a.txt', 'mine\n');
    const edit = call('Edit', {file_path: path.join(w.pc, 'a.txt')});
    const lines = [...edit, ...bash('git add a.txt && git commit -m mine && git push origin dev', w.commit('a.txt'), true)];
    const out = w.stop(lines);
    assert.match(out.reason, /Not pushed: [0-9a-f]{7} mine/);
    assert.doesNotMatch(out.reason, /Commit your own/);
    w.git('pc', 'push', '-q', 'origin', 'dev');
    lines.push(...bash('git push origin dev'), ...bash('node .claude/skills/satiscope-roadmap/check.mjs --none "fix"'));
    w.next();
    assert.match(w.stop(lines).reason, /docs\/decisions\.md/);
    lines.push(...bash('node .claude/hooks/session-end.mjs --no-decision "fix"'));
    assert.equal(w.stop(lines), null);
    // someone else goes on in the same file, and commits
    w.write('pc', 'a.txt', 'other\n');
    assert.equal(w.stop(lines), null);
    w.commit('a.txt');
    assert.equal(w.stop(lines), null);
});

test('end asks for the roadmap update', t => {
    const w = world(t);
    assert.match(w.stop(bash('git commit -m x && git push origin dev')).reason, /satiscope-roadmap skill/);
});

test('work can stay open until the next edit', t => {
    const w = world(t);
    w.write('pc', 'a.txt', 'mine\n');
    const edit = () => call('Edit', {file_path: path.join(w.pc, 'a.txt')});
    const lines = [...edit(), ...bash('node .claude/hooks/session-end.mjs --later "waits for an answer"')];
    assert.equal(w.stop(lines), null);
    assert.equal(w.stop([...lines, ...edit()]).decision, 'block');
});

test('end sends the session back twice at most, then tells the user', t => {
    const w = world(t);
    w.write('pc', 'a.txt', 'mine\n');
    const lines = call('Edit', {file_path: path.join(w.pc, 'a.txt')});
    assert.equal(w.stop(lines).decision, 'block');
    assert.equal(w.stop(lines, {stop_hook_active: true}).decision, 'block');
    for (let i = 0; i < 3; i++) {
        const out = w.stop(lines, {stop_hook_active: true});
        assert.equal(out.decision, undefined);
        assert.match(out.systemMessage, /1 changed files not committed/);
    }
    assert.equal(w.stop(lines).decision, 'block');
});

test('end leaves other people and running subagents alone', t => {
    const w = world(t);
    w.write('pc', 'a.txt', 'mine\n');
    const lines = call('Edit', {file_path: path.join(w.pc, 'a.txt')});
    assert.equal(w.stop(lines, {background_tasks: [{type: 'subagent', status: 'running'}]}), null);
    w.git('pc', 'config', 'user.email', 'someone@example.com');
    assert.equal(w.stop(lines), null);
});

test('a decision is asked for once, and again after an answered question', () => {
    const commit = bash('git commit -m x'), ask = call('AskUserQuestion', {}), none = bash('node .claude/hooks/session-end.mjs --no-decision "x"');
    const doc = call('Edit', {file_path: 'C:\\repo\\docs\\decisions.md'.replaceAll('\\', '/')});
    const needs = (...l) => needsDecision(readSession(l.flat()));
    assert.equal(needs(bash('ls')), false);
    assert.equal(needs(commit), true);
    assert.equal(needs(commit, none, commit), false);
    assert.equal(needs(commit, none, ask), true);
    assert.equal(needs(ask, doc, commit), false);
});

test('a quiet commit counts until it is pushed', t => {
    const w = world(t);
    w.write('pc', 'a.txt', 'mine\n');
    w.commit('a.txt');
    assert.equal(openWork(readSession(bash('git commit -qam mine')), w.pc).commits.length, 1);
    assert.equal(openWork(readSession(bash('git log')), w.pc).commits.length, 0);
});

test('unreadable input never holds up the agent', () => {
    for (const input of ['', 'no json', '{"transcript_path":"/does/not/exist"}']) {
        const run = spawnSync(process.execPath, [path.join(ROOT, '.claude/hooks/session-end.mjs')], {input, encoding: 'utf8'});
        assert.equal(run.status, 0);
        assert.equal(run.stdout, '');
    }
});

test('the end hook command runs from the repository and from the folder above it', () => {
    assert.ok(settings.hooks.SessionStart[0].hooks[0].command.includes('hooks/session-start.mjs'));
    const {command} = settings.hooks.Stop[0].hooks[0];
    assert.ok(command.includes('hooks/session-end.mjs'));
    for (const dir of [ROOT, path.dirname(ROOT)]) {
        const run = spawnSync('sh', ['-c', command], {input: '{}', encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: dir}});
        if (run.error) return; // no sh here
        assert.equal(run.status, 0, run.stderr);
        assert.equal(run.stderr, '');
    }
});
