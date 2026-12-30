// Reads the plan in docs/roadmap.md, and compares it with a saved copy of the roadmap page's data.
//   node scripts/roadmap.js                 the plan as JSON
//   node scripts/roadmap.js --ops <file>..  the writes that bring the page in step with the plan. The files hold the
//                                           page's documents, one JSON object per line ({id, data, version}), from the
//                                           collections plan, stages and tasks. Without a file every document is new.
//                                           The fields go to dist/roadmap, and the list on screen fits db_write_files.
//                                           A delete goes through db_write.
// Task status, note, by and at belong to the page. This script never writes them on a task that is already there.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const FILE = fileURLToPath(new URL('../docs/roadmap.md', import.meta.url));
const plain = s => s.replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
const section = (md, name) => (md.split(/^## /m).find(s => s.startsWith(name + '\n')) || '').slice(name.length + 1);
const bullets = s => [...s.matchAll(/^- (.+)$/gm)].map(m => plain(m[1]));
const target = s => (s.match(/^Target: (\d{4}-\d{2}-\d{2})$/m) || [])[1] || null;

export function parsePlan(text) {
    const md = text.replace(/\r\n/g, '\n'); // a Windows checkout can have CRLF
    const intro = md.split(/^## /m)[0];
    const plan = {
        goal: plain((intro.split(/\n\n/)[1] || '')),
        target: target(intro),
        room: bullets(section(md, 'If there is room')),
        after: bullets(section(md, 'After 2.0')),
    };
    const stages = [], tasks = [];
    for (const part of section(md, 'Stages').split(/^### /m).slice(1)) {
        const [, n, title] = part.match(/^(\d+)\. (.+)$/m);
        const stage = `s${n}`;
        const text = part.split('\n').slice(1).filter(l => l && !l.startsWith('|') && !l.startsWith('Target:')).join(' ');
        stages.push({id: stage, n: Number(n), title: plain(title), about: plain(text), target: target(part)});
        const rows = part.split('\n').filter(l => l.startsWith('|')).slice(2);
        rows.forEach((row, i) => {
            const [id, name, done, needs] = row.split('|').slice(1, -1).map(c => c.trim());
            tasks.push({
                id, stage, order: i + 1, title: plain(name), done: plain(done),
                needs: needs ? needs.split(',').map(s => s.trim()) : [],
            });
        });
    }
    return {plan, stages, tasks};
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// saved: Map of 'collection/id' to {data, version}
export function syncOps({plan, stages, tasks}, saved = new Map()) {
    const ops = [];
    const put = (docPath, fields, fresh = {}) => {
        const old = saved.get(docPath);
        if (!old) return ops.push({op: 'set', path: docPath, data: {...fields, ...fresh}});
        const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !same(old.data[k], v)));
        if (Object.keys(changed).length) ops.push({op: 'update', path: docPath, data: changed, ifVersion: old.version});
    };
    put('plan/main', plan);
    for (const {id, ...s} of stages) put(`stages/${id}`, s);
    for (const {id, ...t} of tasks) put(`tasks/${id}`, t, {status: 'todo', note: '', by: '', at: ''});
    const wanted = new Set(['plan/main', ...stages.map(s => `stages/${s.id}`), ...tasks.map(t => `tasks/${t.id}`)]);
    for (const [docPath, old] of saved) if (!wanted.has(docPath)) ops.push({op: 'delete', path: docPath, ifVersion: old.version});
    return ops;
}

export function readSaved(files) {
    const saved = new Map();
    for (const file of files) {
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
            if (!line.startsWith('{')) continue;
            const doc = JSON.parse(line);
            if (!doc.id || !doc.data) continue; // the summary line
            const collection = doc.data.stage ? 'tasks' : doc.data.n ? 'stages' : 'plan';
            saved.set(`${collection}/${doc.id}`, doc);
        }
    }
    return saved;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const parsed = parsePlan(fs.readFileSync(FILE, 'utf8'));
    const at = process.argv.indexOf('--ops');
    if (at < 0) {
        console.log(JSON.stringify(parsed, null, 1));
    } else {
        const dir = fileURLToPath(new URL('../dist/roadmap/', import.meta.url));
        fs.rmSync(dir, {recursive: true, force: true});
        fs.mkdirSync(dir, {recursive: true});
        const ops = syncOps(parsed, readSaved(process.argv.slice(at + 1))).map(({data, ...op}) => {
            if (!data) return op;
            const file = path.join(dir, op.path.replace('/', '-') + '.json');
            fs.writeFileSync(file, JSON.stringify(data));
            return {...op, file_path: file};
        });
        console.log(JSON.stringify(ops));
    }
}
