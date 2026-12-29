// Stop hook: keeps an agent from ending its turn while it has pushed or committed work without updating the roadmap page.
// It reads the session's own transcript, so it needs no network and no state. Rules in SKILL.md beside this file.
//   node check.mjs                    run by Claude Code, with the hook input on stdin
//   node check.mjs --none "<why>"     the agent says that its commits belong to no roadmap task
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const ROADMAP = '1299eae7-1a08-4dd5-bda5-cc68342b6c5b';
const OWNER = '62713696+douwekoot@users.noreply.github.com';
const COMMIT = /(^|[\n;&|(]\s*)git\s+(-\S+\s+\S+\s+)*(commit|push)\b/;

// true when the last successful commit or push came after the last roadmap update (or --none)
export function needsUpdate(lines) {
    const calls = new Map();
    let work = -1, update = -1, at = 0;
    for (const line of lines) {
        let row;
        try {
            row = JSON.parse(line);
        } catch {
            continue;
        }
        const blocks = Array.isArray(row?.message?.content) ? row.message.content : [];
        for (const b of blocks) {
            at++;
            if (b.type === 'tool_use') calls.set(b.id, b);
            if (b.type !== 'tool_result' || b.is_error) continue;
            const call = calls.get(b.tool_use_id);
            if (!call) continue;
            const input = call.input || {}, command = String(input.command || '');
            if (command.includes('check.mjs --none')) update = at;
            else if (COMMIT.test(command)) work = at;
            else if (isRoadmapWrite(call.name, input)) update = at;
        }
    }
    return work > update;
}

function isRoadmapWrite(name, input) {
    const write = /db_write(_files)?$/.test(name) || (name === 'Artifact' && input.action === 'write_db');
    return write && JSON.stringify(input).includes(ROADMAP);
}

// Other people who work on a clone have no access to the page, so only Douwe's own commits count.
function ownCommit() {
    try {
        const cwd = path.dirname(fileURLToPath(import.meta.url));
        return execFileSync('git', ['log', '-1', '--format=%ae'], {cwd, encoding: 'utf8'}).trim() === OWNER;
    } catch {
        return false;
    }
}

const REASON = 'You committed or pushed work, but the roadmap page has no update from you since. '
    + 'Run the satiscope-roadmap skill and set the status of your task. '
    + 'If this work belongs to no roadmap task, or you cannot reach the page, run: '
    + 'node .claude/skills/satiscope-roadmap/check.mjs --none "<why>"';

// Windows can write the drive letter in either case
const started = process.argv[1] ? path.resolve(process.argv[1]).toLowerCase() : '';

if (started === fileURLToPath(import.meta.url).toLowerCase()) {
    if (process.argv[2] === '--none') {
        console.log(`Noted: no roadmap task. ${process.argv.slice(3).join(' ')}`);
    } else {
        try {
            const input = JSON.parse(fs.readFileSync(0, 'utf8'));
            const lines = fs.readFileSync(input.transcript_path, 'utf8').split('\n');
            if (needsUpdate(lines) && ownCommit()) console.log(JSON.stringify({decision: 'block', reason: REASON}));
        } catch {
            // a hook that cannot read its input never holds up the agent
        }
    }
}
