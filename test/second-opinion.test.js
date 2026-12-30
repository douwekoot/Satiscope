import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {request, MODEL} from '../scripts/second-opinion.js';

test('second opinion sends tracked files only', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opinion-'));
    execFileSync('git', ['-C', dir, 'init', '-q']);
    fs.writeFileSync(path.join(dir, 'a.js'), 'const a = 1;');
    fs.writeFileSync(path.join(dir, '.env'), 'TOKEN=secret');
    execFileSync('git', ['-C', dir, 'add', 'a.js']);

    const {model, body} = request(['Is this right?', 'a.js'], dir);
    assert.equal(model, MODEL);
    assert.match(body.contents[0].parts[0].text, /Is this right\?[\s\S]*const a = 1;/);
    assert.throws(() => request(['Is this right?', '.env'], dir), /not tracked/);
    assert.throws(() => request([], dir), /Usage/);
    assert.equal(request(['q', '--model', 'gemini-4-hydrogen'], dir).model, 'gemini-4-hydrogen');
    if (process.platform !== 'win32') { // Windows allows no * in a name, and links need extra rights
        fs.writeFileSync(path.join(dir, '*'), 'untracked');
        assert.throws(() => request(['q', '*'], dir), /not tracked/);
        fs.symlinkSync('.env', path.join(dir, 'link'));
        execFileSync('git', ['-C', dir, 'add', 'link']);
        assert.throws(() => request(['q', 'link'], dir), /through a link/);
    }
    fs.rmSync(dir, {recursive: true, force: true});
});
