// Damaged saves: half written, cut short or with bytes changed on disk. Reading one must end in an answer or an error,
// and a readable older save is used instead. Made with the parser itself, so no game file is needed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {readNewestSave, wireNetsFromObjects} from '../src/save.js';
import {parseSaveHeader} from '../src/saveheader.js';
import {madeUpSave} from './helpers/madeupsave.js';

test('a damaged newest save falls back to the one before it', async () => {
    const {dir, file} = await madeUpSave();
    try {
        const good = await readFile(file);
        const flipped = Buffer.from(good);
        flipped[good.length - 20] ^= 0x55;
        const damaged = {
            empty: good.subarray(0, 0),
            'header only': good.subarray(0, 100),
            'cut short': good.subarray(0, good.length - 10),
            'changed byte': flipped,
        };
        let time = 2;
        for (const [what, bytes] of Object.entries(damaged)) {
            const bad = path.join(dir, `${what}.sav`);
            await writeFile(bad, bytes);
            const read = await readNewestSave({files: [{file: bad, time: time++}, {file, time: 1}]});
            assert.equal(read.file, file, what);
            assert.equal(read.live.players.length, 2, what);
        }
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});

test('a save header cut at any length gives the world or nothing', async () => {
    const {dir, file} = await madeUpSave();
    try {
        const good = await readFile(file);
        for (let length = 0; length <= good.length; length++) {
            const header = parseSaveHeader(good.subarray(0, length));
            if (header) assert.equal(header.sessionName, 'World', `cut at ${length}`);
        }
        assert.equal(parseSaveHeader(good).sessionName, 'World');
    } finally {
        await rm(dir, {recursive: true, force: true});
    }
});

test('power wiring skips an empty wire reference', () => {
    const connector = (name, wires) => ({
        typePath: '/Script/FactoryGame.FGPowerConnectionComponent', instanceName: name,
        properties: {mWires: {values: wires}},
    });
    const wire = {pathName: 'Persistent_Level:PersistentLevel.Build_PowerLine_C_1'};
    assert.deepEqual(wireNetsFromObjects([connector('A.in', [null, wire]), connector('B.in', [undefined, {}, wire])]),
        {Build_PowerLine_C_1: {n: 0}});
});

test('a save header with non-Latin names is read, wide strings and all', () => {
    const int = (v) => {
        const b = Buffer.alloc(4);
        b.writeInt32LE(v);
        return b;
    };
    const narrow = (s) => Buffer.concat([int(s.length + 1), Buffer.from(`${s}\0`, 'latin1')]);
    const wide = (s) => Buffer.concat([int(-(s.length + 1)), Buffer.from(`${s}\0`, 'utf16le')]);
    const header = Buffer.concat([
        int(14), int(52), int(400000), wide('Fabriek Ω'), narrow('Persistent_Level'), narrow(''), wide('Wereld 工場'),
        int(3600), Buffer.alloc(9), int(40), narrow('{"Mods":[{"Reference":"Frm","Version":"1.0"}]}'), int(1), narrow('id-1'),
    ]);
    assert.deepEqual(parseSaveHeader(header), {
        sessionName: 'Wereld 工場', saveName: 'Fabriek Ω', saveId: 'id-1', playSeconds: 3600, modded: true,
        mods: [{name: 'Frm', reference: 'Frm', version: '1.0'}],
    });
});
