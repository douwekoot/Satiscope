import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const {quitCommand} = createRequire(import.meta.url)('../electron/quitscript.cjs');

test('quit: names this install by its full folder and entry files, without wildcards', () => {
    const cmd = quitCommand({exe: 'C:\\Apps\\Satiscope\\Satiscope.exe', root: 'C:\\Apps\\Satiscope\\resources\\app'});
    assert.ok(cmd.includes("$dir = 'C:\\Apps\\Satiscope\\'"), 'the folder ends in a separator');
    assert.ok(cmd.includes("'C:\\Apps\\Satiscope\\resources\\app\\src\\index.js'"));
    assert.ok(cmd.includes("'C:\\Apps\\Satiscope\\resources\\app\\src\\autostart.js'"));
    assert.doesNotMatch(cmd, /-like|\*/);
});

test('quit: quotes in a folder name cannot end the string', () => {
    const cmd = quitCommand({exe: "C:\\O'Neil\\S.exe", root: 'C:\\a\u2019b'});
    assert.ok(cmd.includes("'C:\\O''Neil\\'"));
    assert.ok(cmd.includes('C:\\a\u2019\u2019b\\src\\index.js'));
});
