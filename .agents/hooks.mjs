// Runs the Claude Code hooks of .claude/ for Antigravity: same start report, same end check, same blocked pushes.
//   node hooks.mjs start|guard|stop     run by Antigravity, with the hook input on stdin
// Set AGY_UNATTENDED=1 for a run that may not use commands: the end check is skipped then.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {git, OWNER, report} from '../.claude/hooks/session-start.mjs';
import {check, mayBlock} from '../.claude/hooks/session-end.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Arguments are JSON inside the transcript's JSON
const value = v => {
    if (typeof v !== 'string' || !v.startsWith('"')) return v;
    try {
        return JSON.parse(v);
    } catch {
        return v;
    }
};

// Antigravity's transcript as the lines of a Claude Code one. Results follow their calls in the same order.
export function convert(lines) {
    const out = [], open = [];
    let n = 0;
    const row = block => out.push(JSON.stringify({message: {content: [block]}}));
    for (const line of lines) {
        let step;
        try {
            step = JSON.parse(line);
        } catch {
            continue;
        }
        if (step.type === 'PLANNER_RESPONSE') {
            open.length = 0;
            for (const call of step.tool_calls || []) {
                const args = Object.fromEntries(Object.entries(call.args || {}).map(([k, v]) => [k, value(v)]));
                const id = String(++n);
                let name = call.name, input = {};
                if (name === 'run_command') [name, input] = ['Bash', {command: args.CommandLine}];
                else if (/^(write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content)$/.test(name)) [name, input] = ['Edit', {file_path: args.Path || args.TargetFile}];
                else if (name === 'ask_question') name = 'AskUserQuestion';
                open.push(id);
                row({type: 'tool_use', id, name, input});
            }
        } else if (step.type === 'GENERIC' && open.length) {
            row({type: 'tool_result', tool_use_id: open.shift(), content: step.content || '', is_error: step.status === 'ERROR' || Boolean(step.exit_code)});
        }
    }
    return out;
}

// A force push or a remote delete is never allowed, a push to main only where .claude/settings.json allows it
export function denied(command) {
    const settings = fs.readFileSync(path.join(REPO, '.claude/settings.json'), 'utf8');
    const main = settings.includes('git push origin main:');
    return String(command).split(/[\n;&|]+/).some(part => {
        const push = part.match(/\bgit\s+(?:-\S+\s+\S+\s+)*push\b(.*)/);
        if (!push) return false;
        return /\s(--force(-with-lease)?(=\S+)?|-f|--delete)(\s|$)/.test(push[1]) || (main && /\sorigin\s+main(\s|$)/.test(push[1]));
    });
}

export function stop(input, env = process.env) {
    if (env.AGY_UNATTENDED || input.fullyIdle === false || /CANCEL|ERROR/.test(input.terminationReason || '')) return null;
    let file = input.transcriptPath;
    const full = file.replace(/transcript\.jsonl$/, 'transcript_full.jsonl');
    if (fs.existsSync(full)) file = full; // the short one cuts long commands
    const copy = path.join(os.tmpdir(), `agy-end-${String(input.conversationId).replace(/[^\w-]/g, '')}.jsonl`);
    fs.writeFileSync(copy, convert(fs.readFileSync(file, 'utf8').split('\n')).join('\n'));
    const found = check({transcript_path: copy, cwd: REPO});
    // Antigravity can't reach the roadmap page, it reports on the workboard
    const todo = (found?.reason.match(/^\d+\. .*$/gm) || []).filter(l => !l.includes('satiscope-roadmap'));
    if (!todo.length || !mayBlock({session_id: input.conversationId, stop_hook_active: input.continuationActive})) return null;
    const later = found.reason.split('\n').filter(l => l.startsWith('If Douwe asked you not to'));
    return {decision: 'continue', reason: ['Before you finish:', ...todo, ...later].join('\n')};
}

async function run(event) {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (event === 'guard') {
        return denied(input.toolCall?.args?.CommandLine)
            ? {decision: 'deny', reason: 'This push is blocked in this repository. Never force push or delete on the remote.'}
            : {decision: 'allow'};
    }
    if (event === 'start') {
        const found = await report(REPO);
        return {injectSteps: [{systemMessage: {systemMessage: found.hookSpecificOutput.additionalContext}}]};
    }
    if (git(REPO, ['config', 'user.email']) !== OWNER) return {};
    return stop(input) || {};
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    try {
        console.log(JSON.stringify(await run(process.argv[2])));
    } catch (e) {
        console.error(e.message); // a hook that fails never holds up the agent
        console.log('{}');
    }
}
