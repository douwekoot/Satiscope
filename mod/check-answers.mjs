// Checks every endpoint that SatiscopeLink advertises against src/contract.js.
// Talks only to http://127.0.0.1:8093 (never configurable, so it can never reach FRM).
// Usage: node mod/check-answers.mjs
import {performance} from 'node:perf_hooks';
import {checkAnswer} from '../src/contract.js';

const MOD_ORIGIN = 'http://127.0.0.1:8093';
const TIMEOUT_MS = 5000;
const SAFE_ENDPOINT = /^[A-Za-z0-9_-]+$/;

function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
}

async function fetchOne(path) {
    const start = performance.now();
    const res = await fetch(`${MOD_ORIGIN}/${path}`, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    const ms = Math.round(performance.now() - start);
    const bytes = Buffer.byteLength(text, 'utf8');
    return {status: res.status, text, bytes, ms};
}

async function main() {
    let infoRes;
    try {
        infoRes = await fetchOne('getSatiscopeInfo');
    } catch (err) {
        console.error(`getSatiscopeInfo: failed to reach ${MOD_ORIGIN} (${err.message})`);
        process.exit(1);
    }
    if (infoRes.status !== 200) {
        console.error(`getSatiscopeInfo: HTTP ${infoRes.status} (${formatSize(infoRes.bytes)}, ${infoRes.ms} ms)`);
        process.exit(1);
    }
    let info;
    try {
        info = JSON.parse(infoRes.text);
    } catch (err) {
        console.error(`getSatiscopeInfo: invalid JSON (${err.message})`);
        process.exit(1);
    }
    if (!info || typeof info !== 'object' || Array.isArray(info)) {
        console.error('getSatiscopeInfo: expected JSON object');
        process.exit(1);
    }
    if (!Array.isArray(info.endpoints)) {
        console.error('getSatiscopeInfo: missing endpoints array');
        process.exit(1);
    }

    console.log(
        `getSatiscopeInfo: ok  mod=${info.mod ?? '?'}  schema=${info.schema ?? '?'}  endpoints=${info.endpoints.length}  (${formatSize(infoRes.bytes)}, ${infoRes.ms} ms)`,
    );

    let failed = 0;
    // getChanges is the long poll, not data: it has no fields to check (mod/game-test.mjs changes tests it).
    const endpoints = info.endpoints.filter((e) => e !== 'getChanges');
    for (const endpoint of endpoints) {
        if (typeof endpoint !== 'string' || !SAFE_ENDPOINT.test(endpoint)) {
            console.error(`${String(endpoint)}: invalid endpoint name`);
            failed++;
            continue;
        }
        let res;
        try {
            res = await fetchOne(endpoint);
        } catch (err) {
            console.error(`${endpoint}: request failed (${err.message})`);
            failed++;
            continue;
        }
        const meta = `(${formatSize(res.bytes)}, ${res.ms} ms)`;
        if (res.status !== 200) {
            console.error(`${endpoint}: HTTP ${res.status} ${meta}`);
            failed++;
            continue;
        }
        let json;
        try {
            json = JSON.parse(res.text);
        } catch (err) {
            console.error(`${endpoint}: invalid JSON (${err.message}) ${meta}`);
            failed++;
            continue;
        }
        const problems = checkAnswer(endpoint, json);
        if (problems.length === 0) {
            console.log(`${endpoint}: ok ${meta}`);
        } else {
            failed++;
            console.error(`${endpoint}: ${problems.length} problem(s) ${meta}`);
            for (const p of problems.slice(0, 20)) console.error(`  - ${p}`);
            if (problems.length > 20) console.error(`  ... and ${problems.length - 20} more`);
        }
    }

    if (failed > 0) {
        console.error(`\n${failed} of ${endpoints.length} endpoint(s) failed.`);
        process.exit(1);
    }
    console.log(`\nAll ${endpoints.length} endpoint(s) passed.`);
}

main();
