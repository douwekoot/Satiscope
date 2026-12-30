// SessionStart hook: brings dev up to date when that is safe, and tells Claude what happened since.
// It never stashes, resets, switches branch or overwrites a file. Rules in docs/agent-context.md, Terminal sessions.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const OWNER = '62713696+douwekoot@users.noreply.github.com';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function git(cwd, args, timeout = 10000) {
    try {
        return execFileSync('git', ['--no-optional-locks', '-C', cwd, ...args], {
            encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
            env: {...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never'},
        }).trimEnd();
    } catch {
        return null;
    }
}

// Files with uncommitted changes, as paths from the top of the working tree
export function dirtyFiles(cwd) {
    const out = git(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']);
    return out ? out.split('\0').filter(Boolean).map(s => s.slice(3)) : [];
}

// Pulling changes src/, which restarts the companion. That must not happen during a game.
function gameRuns() {
    if (process.env.SATISCOPE_GAME) return process.env.SATISCOPE_GAME === 'on'; // for the tests
    const win = process.platform === 'win32';
    try {
        const list = win
            ? execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {encoding: 'utf8', timeout: 8000, windowsHide: true})
            : execFileSync('ps', ['-eo', 'args'], {encoding: 'utf8', timeout: 8000});
        return /FactoryGame\w*-Win64-Shipping/i.test(list);
    } catch {
        return win; // unknown: leave the files alone
    }
}

export function sync(cwd) {
    const fetched = git(cwd, ['fetch', '--quiet', 'origin', '+refs/heads/dev:refs/remotes/origin/dev'], 20000) !== null;
    const branch = git(cwd, ['branch', '--show-current']);
    const count = range => Number(git(cwd, ['rev-list', '--count', range]) || 0);
    let behind = count('HEAD..origin/dev');
    const ahead = count('origin/dev..HEAD');
    const old = fetched ? '' : ' Fetching from GitHub failed, so this can be out of date.';
    if (branch !== 'dev') {
        return `This folder is on ${branch ? `the branch ${branch}` : 'no branch'}, not dev, so nothing was pulled. `
            + `It is ${behind} commits behind origin/dev and ${ahead} ahead.${old}`;
    }
    if (!behind) return `dev is up to date${ahead ? `, with ${ahead} commits not pushed yet` : ''}.${old}`;
    if (ahead) return `dev has ${ahead} unpushed commits and is ${behind} behind origin/dev, so nothing was pulled. Merge origin/dev before you push.${old}`;
    if (gameRuns()) return `The game is running, so nothing was pulled. dev is ${behind} commits behind origin/dev. Don't pull until the game is closed.${old}`;
    // --ff-only refuses by itself when a changed file here would be overwritten
    git(cwd, ['merge', '--ff-only', '--no-autostash', '--quiet', 'origin/dev'], 20000);
    const pulled = behind - (behind = count('HEAD..origin/dev'));
    if (behind) return `dev is ${behind} commits behind origin/dev. Git refused to pull, most likely because uncommitted changes here touch the same files. Leave those changes alone.${old}`;
    return `Pulled ${pulled} new commits. dev is up to date.${old}`;
}

async function roadmap(cwd) {
    try {
        const {parsePlan} = await import(pathToFileURL(path.join(cwd, 'scripts/roadmap.js')).href);
        const {tasks} = parsePlan(fs.readFileSync(path.join(cwd, 'docs/roadmap.md'), 'utf8'));
        return tasks.map(t => `${t.id}: ${t.title}`).join('\n');
    } catch {
        return '';
    }
}

export async function report(cwd) {
    const state = sync(cwd);
    const files = dirtyFiles(cwd);
    const ends = git(cwd, ['config', 'user.email']) === OWNER;
    const tasks = await roadmap(cwd);
    const parts = [
        state,
        `Newest commits on origin/dev:\n${git(cwd, ['log', '-12', '--format=%h %cs %s', 'origin/dev']) || 'unknown'}`,
    ];
    if (files.length) {
        const more = files.length > 20 ? `\nand ${files.length - 20} more` : '';
        parts.push('Uncommitted when this session started. Another session or Antigravity can be working on these, so never '
            + `revert, stash or commit them unless Douwe asks:\n${files.slice(0, 20).join('\n')}${more}`);
    }
    if (tasks) {
        parts.push(`Tasks in the 2.0 plan, finished ones included:\n${tasks}\n`
            + 'If the work belongs to one of these, run the satiscope-roadmap skill before you start. The roadmap page has the '
            + 'statuses, so check there that nobody else is doing the task.');
    }
    return {
        systemMessage: `Satiscope: ${state}${ends ? '' : ' The check at the end is off, because the git email here is not the repository owner\'s.'}`,
        hookSpecificOutput: {hookEventName: 'SessionStart', additionalContext: parts.join('\n\n')},
    };
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    try {
        console.log(JSON.stringify(await report(REPO)));
    } catch {
        // a hook that fails never holds up the session
    }
}
