// Two checks for the game test, next to check-answers.mjs. Talks only to SatiscopeLink on 127.0.0.1:8093.
// Usage: node mod/game-test.mjs ids <file.sav>   every building ID the mod gives must be in the save made just before
//        node mod/game-test.mjs soak [minutes]   asks every endpoint each second and prints the game's memory per minute
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';

const MOD_ORIGIN = 'http://127.0.0.1:8093';
// Pickups and resource nodes belong to the map: a save only holds the ones that changed, so they are left out here.
const IN_SAVE = ['getFactory', 'getGenerators', 'getExtractor', 'getStorageInv', 'getTrainStation', 'getElevators', 'getSwitches',
    'getVehicles', 'getDrone', 'getDroneStation', 'getTruckStation', 'getBelts', 'getPipes', 'getTrainRails', 'getHypertube',
    'getCables', 'getPowerPoles', 'getHyperEntrance'];

async function ask(endpoint) {
    const res = await fetch(`${MOD_ORIGIN}/${endpoint}`, {redirect: 'error', signal: AbortSignal.timeout(5000)});
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function ids(file) {
    const {Parser} = await import('@etothepii/satisfactory-file-parser');
    const buf = await readFile(file);
    const save = Parser.ParseSave(path.basename(file, '.sav'), new Uint8Array(buf).buffer);
    const known = new Set(Object.values(save.levels ?? {}).flatMap((l) => l?.objects ?? [])
        .map((o) => String(o.instanceName ?? '').split('.').pop()));
    let bad = 0;
    for (const endpoint of IN_SAVE) {
        const rows = await ask(endpoint).catch((e) => (console.error(`${endpoint}: ${e.message}`), null));
        if (!rows) {
            bad++;
            continue;
        }
        const missing = rows.filter((r) => !known.has(r.ID));
        const twice = rows.length - new Set(rows.map((r) => r.ID)).size;
        if (missing.length || twice) bad++;
        console.log(`${endpoint}: ${rows.length} IDs, ${missing.length} not in the save, ${twice} double${missing.length ? `, such as ${missing.slice(0, 3).map((r) => r.ID).join(', ')}` : ''}`);
    }
    return bad;
}

const run = promisify(execFile);
async function gameMemoryMB() {
    const {stdout} = await run('powershell', ['-NoProfile', '-Command',
        "(Get-Process 'FactoryGame*-Win64-Shipping' -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Maximum).Maximum"]);
    return Math.round(Number(stdout.trim()) / 1048576);
}

async function soak(minutes) {
    const {endpoints} = await ask('getSatiscopeInfo');
    const end = Date.now() + minutes * 60_000;
    let asked = 0, failed = 0, nextPrint = 0;
    while (Date.now() < end) {
        const start = Date.now();
        for (const endpoint of endpoints) {
            asked++;
            await ask(endpoint).catch((e) => (failed++, console.error(`${endpoint}: ${e.message}`)));
        }
        if (Date.now() >= nextPrint) {
            nextPrint = Date.now() + 60_000;
            console.log(`${new Date().toLocaleTimeString()}  game ${await gameMemoryMB()} MB  ${asked} answers, ${failed} failed`);
        }
        await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - start))));
    }
    console.log(`Done: ${asked} answers, ${failed} failed, game ${await gameMemoryMB()} MB`);
    return failed;
}

const [what, arg] = process.argv.slice(2);
const minutes = Number(arg ?? 10);
if (what === 'ids' && arg) process.exitCode = (await ids(arg)) ? 1 : 0;
else if (what === 'soak' && minutes > 0) process.exitCode = (await soak(minutes)) ? 1 : 0;
else console.error('Usage: node mod/game-test.mjs ids <file.sav> | soak [minutes]');
