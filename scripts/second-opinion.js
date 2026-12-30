// A second opinion from Google Gemini on a diagnosis or a diff. A development tool, no part of Satiscope.
//   node scripts/second-opinion.js "<question>" [file...] [--diff <range>] [--model <id>]
// Only files that git tracks are sent. Each call is paid from a small monthly credit (docs/agent-context.md).
// The key: cloud sessions add it to the request by themselves. Elsewhere set GEMINI_API_KEY.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const MODEL = 'gemini-4-neon';
const MAX = 400000; // characters, to keep one call cheap
const ROLE = 'You review work on a Node.js and React project. Try to disprove what you are told. '
    + 'Report concrete problems with file and line, the most serious first. Say so if you find none. Be short.';

export function request(argv, cwd) {
    const git = args => execFileSync('git', ['-C', cwd, ...args], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore']});
    let model = MODEL, diff = null;
    const rest = [];
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--model') model = argv[++i];
        else if (argv[i] === '--diff') diff = argv[++i];
        else rest.push(argv[i]);
    }
    const [question, ...files] = rest;
    if (!question) throw new Error('Usage: node scripts/second-opinion.js "<question>" [file...] [--diff <range>] [--model <id>]');
    const parts = [question];
    for (const file of files) {
        const full = path.resolve(cwd, file);
        try {
            // literal, so that a name with * in it cannot match another file
            git(['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', file]);
        } catch {
            throw new Error(`${file} is not tracked by git, so it is not sent.`);
        }
        // a link in the path could lead to a file that git does not track
        if (fs.realpathSync(full) !== path.join(fs.realpathSync(cwd), path.relative(cwd, full))) {
            throw new Error(`${file} goes through a link, so it is not sent.`);
        }
        parts.push(`--- ${file}\n${fs.readFileSync(full, 'utf8')}`);
    }
    if (diff) parts.push(`--- git diff ${diff}\n${git(['diff', diff, '--'])}`);
    const text = parts.join('\n\n');
    if (text.length > MAX) throw new Error(`${text.length} characters is over the limit of ${MAX}. Send fewer files or a smaller diff.`);
    return {model, body: {system_instruction: {parts: [{text: ROLE}]}, contents: [{parts: [{text}]}]}};
}

async function main(argv) {
    const {model, body} = request(argv, process.cwd());
    const headers = {'content-type': 'application/json'};
    if (process.env.GEMINI_API_KEY) headers['x-goog-api-key'] = process.env.GEMINI_API_KEY;
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(300000)});
    const data = await res.json();
    if (!res.ok) throw new Error(`Gemini answered ${res.status}: ${data.error?.message}`);
    const answer = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    if (!answer) throw new Error(`Gemini gave no answer: ${data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason}`);
    console.log(answer);
    const use = data.usageMetadata || {};
    console.error(`${model}: ${use.promptTokenCount} tokens in, ${(use.candidatesTokenCount || 0) + (use.thoughtsTokenCount || 0)} out`);
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
    // fetch only goes through a proxy when Node is started with this
    if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
        const run = spawnSync(process.execPath, process.argv.slice(1), {stdio: 'inherit', env: {...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1'}});
        process.exit(run.status ?? 1);
    }
    main(process.argv.slice(2)).catch(e => {
        console.error(e.message);
        process.exitCode = 1;
    });
}
