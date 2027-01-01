// Stop hook: sends Claude back while this session's own work is not committed, pushed, written down or on the roadmap page.
// It reads the session's transcript to know which files and commits are its own. Other changes in the folder don't count.
//   node session-end.mjs                       run by Claude Code, with the hook input on stdin
//   node session-end.mjs --later "<why>"       the open changes stay as they are for now
//   node session-end.mjs --no-decision "<why>" nothing was decided that belongs in the docs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {needsUpdate} from '../skills/satiscope-roadmap/check.mjs';
import {dirtyFiles, git, OWNER} from './session-start.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SELF = 'node .claude/hooks/session-end.mjs';
const MAX = 2; // times in a row that Claude is sent back
const GIT = verb => new RegExp(`(^|[\\n;&|(]\\s*)git\\s+(-\\S+\\s+\\S+\\s+)*${verb}\\b`);
const COMMIT = GIT('commit'), PUSH = GIT('push');
const COMMITTED = /^\[[^\]\n]*?\b([0-9a-f]{7,40})\] /gm;
const WRITES = /(^|[\s;&|(])(sed\s+(-\S+\s+)*-i|perl\s+-\S*i|tee|mv|cp|rm|touch|git\s+(mv|rm|apply))\b|>|write_?(file|text)|open\(|(Set|Add)-Content|Out-File|(Copy|Move|Remove|New)-Item/i;
const DECISIONS = /(^|\/)docs\/(decisions|roadmap|bugs)\.md$/;

const fold = p => (process.platform === 'win32' ? p.toLowerCase() : p).replace(/\\/g, '/');
const text = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => b.text || '').join('\n') : '');

// What the session did, in order. Every entry keeps the position of the call.
export function readSession(lines) {
    const calls = new Map();
    const s = {edits: new Map(), shell: [], commits: [], committed: -1, pushed: -1, later: -1, noDecision: -1, asked: -1};
    let at = 0;
    for (const line of lines) {
        let row;
        try {
            row = JSON.parse(line);
        } catch {
            continue;
        }
        for (const b of Array.isArray(row?.message?.content) ? row.message.content : []) {
            at++;
            if (b.type === 'tool_use') calls.set(b.id, b);
            const call = b.type === 'tool_result' && calls.get(b.tool_use_id);
            if (!call) continue;
            const input = call.input || {}, command = String(input.command || '');
            if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(call.name)) {
                const file = input.file_path || input.notebook_path;
                if (file && !b.is_error) s.edits.set(fold(file), at);
            } else if (call.name === 'AskUserQuestion') {
                if (!b.is_error) s.asked = at;
            } else if (command) {
                if (!b.is_error && command.includes('session-end.mjs --later')) s.later = at;
                if (!b.is_error && command.includes('session-end.mjs --no-decision')) s.noDecision = at;
                if (COMMIT.test(command)) {
                    // a commit can succeed in a command that fails later, so git decides whether it is there
                    s.committed = at;
                    for (const [, hash] of text(b.content).matchAll(COMMITTED)) s.commits.push({hash, at});
                }
                if (PUSH.test(command) && !b.is_error) s.pushed = at;
                const bare = command.replace(/\d?>&\d|&?\d?>\s*(\/dev\/null|\$null)/g, '');
                if (WRITES.test(bare) && !COMMIT.test(command)) s.shell.push({command: fold(bare), at});
            }
        }
    }
    return s;
}

// A subagent has a transcript of its own, beside the session's. Its calls are merged in by time.
export function transcript(file) {
    const rows = [];
    const add = f => {
        let time = '';
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
            if (!line) continue;
            time = line.match(/"timestamp":"([^"]+)"/)?.[1] || time;
            rows.push({time, line});
        }
    };
    add(file);
    const main = rows.map(r => r.line);
    const dir = path.join(file.replace(/\.jsonl$/, ''), 'subagents');
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) add(path.join(dir, f));
    rows.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    return {main, all: rows.map(r => r.line)};
}

const mentions = (command, file) => {
    if (command.includes(file)) return true;
    const name = path.posix.basename(file), i = command.indexOf(name);
    return /(^|[\s;&|])(cd|pushd)\s/.test(command) && i >= 0 && !/[\w.-]/.test(command[i - 1] || ' ') && !/[\w.-]/.test(command[i + name.length] || ' ');
};

// The session's own files that are not committed, and its own commits that are on no remote branch
export function openWork(s, root) {
    const files = dirtyFiles(root).filter(f => {
        const full = fold(path.join(root, f)), rel = fold(f);
        const at = Math.max(s.edits.get(full) ?? -1, ...s.shell.filter(c => mentions(c.command, rel)).map(c => c.at));
        if (at < 0 || at < s.later) return false;
        // committed after the last edit: what changed since then is someone else's
        return !s.commits.some(c => c.at > at && (git(root, ['show', '--format=', '--name-only', c.hash]) || '').split('\n').includes(f));
    });
    let commits = [];
    if (s.committed > s.later) {
        const open = (git(root, ['log', '--format=%H %s', 'HEAD', '--not', '--remotes']) || '').split('\n').filter(Boolean);
        const own = open.filter(l => s.commits.some(c => l.startsWith(c.hash)));
        commits = own.length || s.pushed >= s.committed ? own : open;
    }
    return {files, commits: commits.map(l => l.slice(0, 7) + l.slice(40))};
}

// true once per session after a commit, and again after each question that Douwe answered
export function needsDecision(s) {
    const docs = Math.max(-1, ...[...s.edits].filter(([f]) => DECISIONS.test(f)).map(([, at]) => at),
        ...s.shell.filter(c => /docs\/(decisions|roadmap|bugs)\.md/.test(c.command)).map(c => c.at));
    const settled = Math.max(docs, s.noDecision);
    return s.asked > settled || (s.committed >= 0 && settled < 0);
}

function roots(s, cwd) {
    const all = (git(REPO, ['worktree', 'list', '--porcelain']) || '').split('\n').filter(l => l.startsWith('worktree ')).map(l => path.resolve(l.slice(9)));
    const of = p => all.filter(r => fold(p) === fold(r) || fold(p).startsWith(fold(r) + '/')).sort((a, b) => b.length - a.length)[0];
    return [...new Set([of(cwd || REPO) || REPO, ...[...s.edits.keys()].map(of)].filter(Boolean))];
}

export function check(input) {
    const {main, all} = transcript(input.transcript_path);
    const s = readSession(all);
    const work = roots(s, input.cwd).map(r => openWork(s, r));
    const files = work.flatMap(w => w.files), commits = work.flatMap(w => w.commits);
    const todo = [], open = [];
    if (files.length) {
        open.push(`${files.length} changed files not committed`);
        todo.push(`Commit your own changes in these files, after npm test and npm run web:build pass: ${files.slice(0, 15).join(', ')}${files.length > 15 ? ` and ${files.length - 15} more` : ''}. `
            + 'Stage them by name. Leave every other change in the folder alone, and leave out a file or part that is not yours.');
    }
    if (files.length || commits.length) {
        if (commits.length) open.push(`${commits.length} commits not pushed`);
        todo.push(`Push to dev${commits.length ? `. Not pushed: ${commits.slice(0, 10).join('; ')}` : ''}. If the push is refused, fetch and merge origin/dev first. Never force it.`);
    }
    if (needsDecision(s)) {
        todo.push('If Douwe decided something in this session that a later session has to know, add it to docs/decisions.md with the date, then commit and push that. '
            + `The repository is public, so leave out private details. If nothing was decided, run: ${SELF} --no-decision "<why>"`);
    }
    if (needsUpdate(main)) {
        open.push('no roadmap update');
        todo.push('Set the status of your task with the satiscope-roadmap skill. If this work has no roadmap task, or you cannot reach the page, run: '
            + 'node .claude/skills/satiscope-roadmap/check.mjs --none "<why>"');
    }
    if (!todo.length) return null;
    const wait = files.length || commits.length
        ? `\nIf Douwe asked you not to commit or push yet, if you wait for their answer, or if these changes are not yours, run this instead of the commit and push: ${SELF} --later "<why>"` : '';
    return {open, reason: `Before you finish:\n${todo.map((t, i) => `${i + 1}. ${t}`).join('\n')}${wait}`};
}

// Counts how often the session was sent back in a row. Without the count, once is the limit.
export function mayBlock(input) {
    const file = path.join(os.tmpdir(), `satiscope-end-${String(input.session_id).replace(/[^\w-]/g, '')}`);
    try {
        const n = input.stop_hook_active ? Number(fs.readFileSync(file, 'utf8')) : 0;
        if (!(n < MAX)) return false;
        fs.writeFileSync(file, String(n + 1));
        return true;
    } catch {
        return !input.stop_hook_active;
    }
}

function run() {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    // Other people who work on a clone can't push here and can't reach the roadmap page
    if (git(REPO, ['config', 'user.email']) !== OWNER) return;
    // A running subagent wakes the session again, and then this runs again
    if ((input.background_tasks || []).some(t => /subagent|workflow|teammate/.test(t.type) && t.status === 'running')) return;
    const found = check(input);
    if (!found) return;
    if (mayBlock(input)) console.log(JSON.stringify({decision: 'block', reason: found.reason}));
    else if (found.open.length) console.log(JSON.stringify({systemMessage: `Satiscope: this session still has ${found.open.join(', ')}.`}));
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    const [flag, ...why] = process.argv.slice(2);
    if (flag === '--later') console.log(`Noted: these changes stay open. ${why.join(' ')}`);
    else if (flag === '--no-decision') console.log(`Noted: nothing for the docs. ${why.join(' ')}`);
    else {
        try {
            run();
        } catch {
            // a hook that cannot read its input never holds up the agent
        }
    }
}
