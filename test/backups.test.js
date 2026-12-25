import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fsp from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {mkdtempSync, mkdirSync, writeFileSync, readdirSync, existsSync, utimesSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {SaveBackups, DemoBackups, saveNameOf, cleanBackupSettings, BACKUP_DEFAULTS} from '../src/backups.js';
import {CompanionServer} from '../src/server.js';

// A fake game save folder (with an <id> subfolder, as the game has) and a separate backups folder.
function setup() {
    const base = mkdtempSync(path.join(tmpdir(), 'satiscope-bk-'));
    const saves = path.join(base, 'SaveGames');
    const id = path.join(saves, '7656119');
    mkdirSync(id, {recursive: true});
    const root = path.join(base, 'backups');
    const write = (name, body, mtimeSec) => {
        const f = path.join(id, name);
        writeFileSync(f, body);
        utimesSync(f, mtimeSec, mtimeSec);
        return f;
    };
    return {base, saves, id, root, write};
}

const T0 = 1_750_000_000; // seconds

test('backups: save names drop the autosave slot and stay safe as folder names', () => {
    assert.equal(saveNameOf('C:/x/My World_autosave_2.sav'), 'My World');
    assert.equal(saveNameOf('/x/Base.sav'), 'Base');
    assert.equal(saveNameOf('/x/a<b>:c_continue.sav'), 'a_b_c');
    assert.equal(saveNameOf('/x/...sav'), 'save');
    assert.equal(saveNameOf('/x/我的工厂_autosave_0.sav'), '我的工厂');
    assert.equal(saveNameOf('/x/Завод Zoë!.sav'), 'Завод Zoë_');
});

test('backups: copies the newest save per world once, again only when mtime or size change', async () => {
    const {saves, root, write} = setup();
    write('World_autosave_0.sav', 'old', T0);
    const newest = write('World_autosave_1.sav', 'newest', T0 + 60);
    write('Other.sav', 'other', T0 + 30);
    const b = new SaveBackups({saveDir: saves, dir: root});

    const r1 = await b.run();
    assert.equal(r1.made.length, 2);
    assert.deepEqual(readdirSync(root).sort(), ['Other', 'World']);
    const w = readdirSync(path.join(root, 'World'));
    assert.equal(w.length, 1);
    assert.match(w[0], /^\d{8}-\d{6}-World_autosave_1\.sav$/);
    assert.equal(readFileSync(path.join(root, 'World', w[0]), 'utf8'), 'newest');

    const r2 = await b.run();
    assert.equal(r2.made.length, 0, 'nothing changed, nothing copied');
    assert.equal(r2.unchanged, 2);

    // Same name, new size and time (the game rewrote it).
    write('World_autosave_1.sav', 'newest, longer', T0 + 120);
    const r3 = await b.run();
    assert.deepEqual(r3.made.map((m) => m.save), ['World']);
    assert.equal(readdirSync(path.join(root, 'World')).length, 2);

    // A new instance (restart) sees the copies on disk and copies nothing.
    const again = await new SaveBackups({saveDir: saves, dir: root}).run();
    assert.equal(again.made.length, 0);
    assert.equal(existsSync(newest), true);

    const list = await b.list();
    assert.equal(list.length, 3);
    assert.equal(list[0].save, 'World');
    assert.equal(list[0].size, 'newest, longer'.length);
    assert.ok(list[0].time >= list[1].time, 'newest first');
    assert.equal(readdirSync(root).some((f) => f.endsWith('.tmp')), false);
});

test('backups: keeps the newest `keep` copies and deletes only its own files in the backups folder', async () => {
    const {saves, id, root, write} = setup();
    const b = new SaveBackups({saveDir: saves, dir: root, keep: 3});
    for (let i = 0; i < 6; i++) {
        write('World_autosave_0.sav', `v${i}`.repeat(i + 1), T0 + i * 60);
        await b.run();
    }
    const folder = path.join(root, 'World');
    mkdirSync(folder, {recursive: true});
    writeFileSync(path.join(folder, 'notes.txt'), 'mine');
    writeFileSync(path.join(folder, 'old.sav'), 'not ours');
    write('World_autosave_0.sav', 'v6v6v6v6v6v6v6', T0 + 600);
    await b.run();
    const left = readdirSync(folder).filter((f) => /^\d{8}-/.test(f)).sort();
    assert.equal(left.length, 3);
    assert.match(left[2], /World_autosave_0\.sav$/);
    assert.equal(readFileSync(path.join(folder, left[2]), 'utf8'), 'v6v6v6v6v6v6v6');
    assert.ok(existsSync(path.join(folder, 'notes.txt')) && existsSync(path.join(folder, 'old.sav')), 'other files stay');
    assert.deepEqual(readdirSync(id), ['World_autosave_0.sav'], 'the save folder is untouched');
});

test('backups: skips ServerManager saves, a missing save folder, and a backups folder inside the save folder', async () => {
    const {base, saves, root, write} = setup();
    write('ServerManager.sav', 'servers', T0 + 999);
    const b = new SaveBackups({saveDir: saves, dir: root});
    assert.equal((await b.run()).skipped, 'No world saves found');
    write('World.sav', 'w', T0);
    const r = await b.run();
    assert.deepEqual(r.made.map((m) => m.save), ['World']);
    assert.equal(existsSync(path.join(root, 'ServerManager')), false);

    const none = new SaveBackups({saveDir: path.join(base, 'nope'), dir: root});
    assert.equal((await none.run()).made.length, 0);
    assert.equal(new SaveBackups({saveDir: null, dir: root}).problem(), 'No save folder');

    const nested = new SaveBackups({saveDir: saves, dir: path.join(saves, 'backups')});
    assert.match(nested.problem(), /outside the save folder/);
    assert.equal((await nested.run()).made.length, 0);
    assert.equal(existsSync(path.join(saves, 'backups')), false);
});

test('backups: settings checks', () => {
    assert.deepEqual(cleanBackupSettings({enabled: false, intervalMin: 60, keep: 5}), {
        enabled: false,
        intervalMin: 60,
        keep: 5
    });
    assert.throws(() => cleanBackupSettings({keep: 0}), /keep/);
    assert.throws(() => cleanBackupSettings({intervalMin: 1.5}), /intervalMin/);
    assert.throws(() => cleanBackupSettings({enabled: 'yes'}), /enabled/);
    assert.throws(() => cleanBackupSettings({dir: 'C:/'}), /settings file/);
    assert.deepEqual(new SaveBackups({saveDir: null, dir: '/x', keep: 4}).opts, {
        ...BACKUP_DEFAULTS,
        keep: 4,
        dir: '/x'
    });
});

function request(port, method, p, {body, headers = {}} = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            host: '127.0.0.1',
            port,
            path: p,
            method,
            headers: {Host: `127.0.0.1:${port}`, ...headers}
        }, (res) => {
            let b = '';
            res.on('data', (c) => (b += c));
            res.on('end', () => resolve({status: res.statusCode, body: b}));
        });
        req.on('error', reject);
        req.end(body);
    });
}

test('server: /api/backups lists copies; POST /api/backups/now is same-origin JSON only; backups settings save', async (t) => {
    const {saves, root, write, base} = setup();
    write('World_autosave_0.sav', 'w', T0);
    const file = path.join(base, 'config.json');
    writeFileSync(file, JSON.stringify({port: 9000, backups: {dir: root}}));
    const backups = new SaveBackups({saveDir: saves, dir: root});
    const srv = new CompanionServer({port: 0, backups, settingsFile: file});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    const good = {'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`};

    assert.equal(JSON.parse((await request(port, 'GET', '/api/backups')).body).items.length, 0);
    assert.equal((await request(port, 'POST', '/api/backups/now', {
        body: '{}',
        headers: {...good, Origin: 'https://evil.example'}
    })).status, 403);
    assert.equal((await request(port, 'POST', '/api/backups/now', {
        body: '{}',
        headers: {...good, 'Content-Type': 'text/plain'}
    })).status, 403);
    assert.equal(existsSync(root), false, 'refused posts write nothing');

    const now = await request(port, 'POST', '/api/backups/now', {body: '{}', headers: good});
    assert.equal(now.status, 200);
    const r = JSON.parse(now.body);
    assert.equal(r.made.length, 1);
    assert.equal(r.items[0].save, 'World');
    assert.deepEqual(Object.keys(r.items[0]).sort(), ['file', 'save', 'size', 'time']);
    assert.equal(JSON.parse((await request(port, 'GET', '/api/backups')).body).items.length, 1);

    assert.equal((await request(port, 'POST', '/api/settings', {
        body: JSON.stringify({backups: {dir: '/'}}),
        headers: good
    })).status, 400);
    const set = await request(port, 'POST', '/api/settings', {
        body: JSON.stringify({
            backups: {
                keep: 7,
                enabled: false
            }
        }), headers: good
    });
    assert.equal(set.status, 200);
    assert.equal(JSON.parse(set.body).backups.keep, 7);
    assert.equal(backups.opts.keep, 7);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(saved.port, 9000);
    assert.deepEqual(saved.backups, {enabled: false, intervalMin: 30, keep: 7, dir: root}, 'dir from the file is kept');
    assert.equal((await request(port, 'POST', '/api/settings', {
        body: JSON.stringify({alerts: {fuse: false}}),
        headers: good
    })).status, 409);
});

test('backups: demo keeps a made-up list in memory', async () => {
    const d = new DemoBackups();
    assert.equal((await d.list()).length, 3);
    const r = await d.run();
    assert.equal(r.made.length, 1);
    assert.equal((await d.info()).items.length, 4);
    const pick = (await d.list())[1];
    const res = await d.restore({save: pick.save, file: pick.file});
    assert.equal(res.restored.file, pick.file);
    assert.ok(res.backedUp);
    assert.equal((await d.list())[0].file, res.backedUp);
    await assert.rejects(() => d.restore({save: 'Demo world', file: '20250101-000000-Nope.sav'}), /Backup not found/);
});

test('backups: restore backs up the current save first, overwrites with original name, and never deletes in saveDir', async () => {
    const {saves, id, root, write} = setup();
    const target = write('World_autosave_0.sav', 'v1', T0);
    write('Other.sav', 'keep me', T0 + 30);
    const b = new SaveBackups({saveDir: saves, dir: root});
    const r1 = await b.run();
    const first = r1.made.find((m) => m.save === 'World');

    // Game overwrites the save with newer progress.
    write('World_autosave_0.sav', 'v2-newer', T0 + 120);

    const res = await b.restore({save: first.save, file: first.file});
    assert.equal(res.restored.target, 'World_autosave_0.sav');
    assert.ok(res.backedUp, 'current save was backed up before overwriting');
    assert.equal(readFileSync(target, 'utf8'), 'v1');
    assert.equal(readFileSync(path.join(root, 'World', res.backedUp), 'utf8'), 'v2-newer');
    assert.deepEqual(readdirSync(id).sort(), ['Other.sav', 'World_autosave_0.sav']);
    assert.equal(readFileSync(path.join(id, 'Other.sav'), 'utf8'), 'keep me');
});

test('backups: restore refuses while the game is running and rejects bad paths', async () => {
    const {saves, root, write} = setup();
    write('World.sav', 'v1', T0);
    const running = new SaveBackups({saveDir: saves, dir: root, gameRunning: () => true});
    const r = await running.run();
    await assert.rejects(() => running.restore({save: 'World', file: r.made[0].file}), /Close the game/);

    const b = new SaveBackups({saveDir: saves, dir: root});
    await assert.rejects(() => b.restore({save: '../World', file: r.made[0].file}), /Invalid save name/);
    await assert.rejects(() => b.restore({save: 'World', file: '../bad.sav'}), /Invalid backup file/);
    await assert.rejects(() => b.restore({save: 'World', file: 'not-a-backup.sav'}), /Invalid backup file/);
    await assert.rejects(() => b.restore({save: 'World', file: '20250101-000000-Nope.sav'}), /Backup not found/);
});

test('server: POST /api/backups/restore enforces same-origin JSON, refuses while game runs, and restores', async (t) => {
    const {saves, id, root, write} = setup();
    const target = write('World_autosave_0.sav', 'v1', T0);
    const backups = new SaveBackups({saveDir: saves, dir: root});
    const r1 = await backups.run();
    const first = r1.made[0];
    write('World_autosave_0.sav', 'v2', T0 + 120);

    const srv = new CompanionServer({port: 0, backups});
    const {port} = await srv.listen();
    srv.port = port;
    t.after(() => srv.close());
    const good = {'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`};
    const payload = JSON.stringify({save: first.save, file: first.file});

    assert.equal((await request(port, 'POST', '/api/backups/restore', {
        body: payload,
        headers: {...good, Origin: 'https://evil.example'}
    })).status, 403);
    assert.equal((await request(port, 'POST', '/api/backups/restore', {
        body: payload,
        headers: {...good, 'Content-Type': 'text/plain'}
    })).status, 403);

    srv.online = true;
    const whileOnline = await request(port, 'POST', '/api/backups/restore', {body: payload, headers: good});
    assert.equal(whileOnline.status, 409);
    assert.match(JSON.parse(whileOnline.body).error, /Close the game/);
    srv.online = false;

    srv.setGameRunning(true);
    assert.equal((await request(port, 'POST', '/api/backups/restore', {body: payload, headers: good})).status, 409);
    srv.setGameRunning(false);

    assert.equal((await request(port, 'POST', '/api/backups/restore', {
        body: JSON.stringify({save: 'World', file: '20250101-000000-Nope.sav'}),
        headers: good
    })).status, 404);

    const ok = await request(port, 'POST', '/api/backups/restore', {body: payload, headers: good});
    assert.equal(ok.status, 200);
    const body = JSON.parse(ok.body);
    assert.equal(body.restored.target, 'World_autosave_0.sav');
    assert.ok(body.backedUp);
    assert.equal(readFileSync(target, 'utf8'), 'v1');
    assert.deepEqual(readdirSync(id), ['World_autosave_0.sav']);
});

test('backups: the save a restore overwrote is not trimmed as an old copy', async () => {
    const {saves, root, write} = setup();
    const b = new SaveBackups({saveDir: saves, dir: root, keep: 2});
    write('World.sav', 'v1', T0);
    const [first] = (await b.run()).made;
    write('World.sav', 'v2, precious', T0 + 60);
    const {backedUp} = await b.restore({save: 'World', file: first.file});
    for (let i = 1; i < 6; i++) {
        write('World_autosave_0.sav', `auto${i}`, T0 + i * 3600);
        await b.run();
    }
    const left = (await b.list()).map((c) => c.file);
    assert.ok(left.includes(backedUp));
    assert.equal(left.length, 3, 'keep, plus the one from the restore');
    assert.equal(readFileSync(path.join(root, 'World', backedUp), 'utf8'), 'v2, precious');
});

test('backups: copies dated in the future never push out the copy just made', async () => {
    const {saves, root, write} = setup();
    const b = new SaveBackups({saveDir: saves, dir: root, keep: 2});
    const now = Math.floor(Date.now() / 1000);
    for (const [i, t] of [now + 90000, now + 93600, now - 600, now - 300].entries()) {
        write('World.sav', 'x'.repeat(i + 1), t);
        const r = await b.run();
        assert.equal(r.made.length, 1);
        assert.ok(readdirSync(path.join(root, 'World')).includes(r.made[0].file));
    }
    assert.deepEqual((await b.list()).map((c) => c.size), [4, 3]);
    assert.equal((await b.run()).unchanged, 1);
});

test('backups: a save the game is still writing is left for the next run', async (t) => {
    const {saves, root, write} = setup();
    const f = write('World.sav', 'half', T0);
    const real = fsp.copyFile;
    t.after(() => { fsp.copyFile = real; syncBuiltinESMExports(); });
    fsp.copyFile = async (...a) => { await real(...a); writeFileSync(f, 'half and the rest'); };
    syncBuiltinESMExports();
    const b = new SaveBackups({saveDir: saves, dir: root});
    assert.equal((await b.run()).made.length, 0);
    assert.deepEqual(readdirSync(path.join(root, 'World')), []);
    fsp.copyFile = real;
    syncBuiltinESMExports();
    assert.equal((await b.run()).made[0].size, 17);
});

test('backup settings are accepted at both ends of their range and no further', () => {
    for (const [k, lo, hi] of [['intervalMin', 5, 1440], ['keep', 1, 500]]) {
        assert.equal(cleanBackupSettings({[k]: lo})[k], lo);
        assert.equal(cleanBackupSettings({[k]: hi})[k], hi);
        assert.throws(() => cleanBackupSettings({[k]: lo - 1}), new RegExp(k));
        assert.throws(() => cleanBackupSettings({[k]: hi + 1}), new RegExp(k));
    }
    for (const bad of [null, [], 'keep']) assert.throws(() => cleanBackupSettings(bad), /object/);
});
