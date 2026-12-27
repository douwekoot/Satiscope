import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {compareVersions, cleanUpdateSettings, Updater, DemoUpdater, nextAlpha} from '../src/updater.js';

test('compareVersions follows semver, prereleases before releases', () => {
    assert.equal(compareVersions('0.1.0-alpha.1', '0.1.0-alpha.2'), -1);
    assert.equal(compareVersions('0.1.0-alpha.10', '0.1.0-alpha.2'), 1);
    assert.equal(compareVersions('0.1.0', '0.1.0-rc.1'), 1);
    assert.equal(compareVersions('v0.2.0', '0.1.9'), 1);
    assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
    assert.equal(compareVersions('nope', '1.0.0'), null);
});

test('cleanUpdateSettings checks every key', () => {
    assert.deepEqual(cleanUpdateSettings({enabled: false, auto: true, repo: 'a/b', checkHours: 12}), {
        enabled: false,
        auto: true,
        repo: 'a/b',
        checkHours: 12
    });
    assert.throws(() => cleanUpdateSettings({enabled: 'yes'}));
    assert.throws(() => cleanUpdateSettings({repo: 'not a repo'}));
    assert.throws(() => cleanUpdateSettings({checkHours: 0}));
});

const exeBytes = Buffer.from('fake installer');
const sha = createHash('sha256').update(exeBytes).digest('hex');

function release(version, {sums = true} = {}) {
    const name = `Satiscope-Setup-${version}.exe`;
    return {
        tag_name: `v${version}`,
        draft: false,
        body: 'Notes',
        html_url: 'https://example/r',
        published_at: '2026-01-01T00:00:00Z',
        assets: [{name, url: `https://api/exe/${version}`, size: exeBytes.length}, ...(sums ? [{
            name: `${name}.sha256`,
            url: `https://api/sum/${version}`
        }] : [])],
    };
}

function fakeFetch(releases, {badSum = false, seen = []} = {}) {
    return async (url, init = {}) => {
        seen.push({url: String(url), auth: init.headers?.Authorization});
        const u = String(url);
        if (u.includes('/releases')) return new Response(JSON.stringify(releases), {status: 200});
        if (u.startsWith('https://api/sum/')) return new Response(`${badSum ? '0'.repeat(64) : sha}  file.exe\n`, {status: 200});
        if (u.startsWith('https://api/exe/')) return new Response(exeBytes, {status: 200});
        return new Response('', {status: 404});
    };
}

const store = (t = null) => ({
    has: () => !!t, get: () => t, set(v) {
        t = v;
    }
});

test('check finds a newer release, sends the token, ignores older and drafts', async () => {
    const seen = [];
    const u = new Updater({}, {
        version: '0.1.0-alpha.1',
        logFile: null,
        tokenStore: store('ghp_' + 'x'.repeat(30)),
        fetchFn: fakeFetch([release('0.1.0-alpha.1'), release('0.1.0-alpha.3'), {
            ...release('9.9.9'),
            draft: true
        }, release('0.1.0-alpha.2')], {seen}),
        canInstall: true
    });
    const info = await u.check();
    assert.equal(info.available, true);
    assert.equal(info.latest.version, '0.1.0-alpha.3');
    assert.equal(seen[0].auth?.startsWith('Bearer '), true);
    assert.equal(JSON.stringify(info).includes('ghp_'), false, 'the token never leaves the updater');
});

test('check reports up to date and errors without throwing', async () => {
    const same = new Updater({}, {
        version: '0.1.0',
        logFile: null,
        tokenStore: store(),
        fetchFn: fakeFetch([release('0.1.0')])
    });
    assert.equal((await same.check()).available, false);
    const denied = new Updater({}, {
        version: '0.1.0',
        logFile: null,
        tokenStore: store(),
        fetchFn: async () => new Response('', {status: 404})
    });
    const info = await denied.check();
    assert.match(info.error, /private/);
});

test('install verifies the SHA-256 and launches the installer silently', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'upd-'));
    let launched = null;
    const mk = (opts) => new Updater({}, {
        version: '0.1.0-alpha.1',
        logFile: null,
        tokenStore: store(),
        dir,
        canInstall: true,
        launch: (f, a) => {
            launched = {f, a};
        }, ...opts
    });
    const ok = mk({fetchFn: fakeFetch([release('0.1.0-alpha.2')])});
    await ok.check();
    await ok.install();
    assert.match(launched.f, /Satiscope-Setup-0\.1\.0-alpha\.2\.exe$/);
    assert.ok(launched.a.includes('/VERYSILENT') && launched.a.includes('/relaunch=1'));

    launched = null;
    const bad = mk({fetchFn: fakeFetch([release('0.1.0-alpha.2')], {badSum: true})});
    await bad.check();
    await assert.rejects(bad.install(), /does not match/);
    assert.equal(launched, null);
    assert.equal(existsSync(path.join(dir, 'Satiscope-Setup-0.1.0-alpha.2.exe')), false);

    const nosum = mk({fetchFn: fakeFetch([release('0.1.0-alpha.2', {sums: false})])});
    await nosum.check();
    await assert.rejects(nosum.install(), /sha256/);
});

test('a signed app only installs an update signed by the same signer', async () => {
    const run = async (mine, theirs) => {
        const dir = mkdtempSync(path.join(tmpdir(), 'upd-'));
        let launched = false;
        const u = new Updater({}, {
            version: '0.1.0-alpha.1', logFile: null, tokenStore: store(), dir, canInstall: true, exe: 'mine.exe',
            signature: async (f) => (f === 'mine.exe' ? mine : theirs),
            launch: () => {
                launched = true;
            },
            fetchFn: fakeFetch([release('0.1.0-alpha.2')])
        });
        await u.check();
        await u.install().catch((e) => assert.match(e.message, /not signed like this app/));
        return launched;
    };
    const signed = {status: 'Valid', subject: 'CN=SignPath Foundation'};
    const unsigned = {status: 'NotSigned', subject: ''};
    assert.equal(await run(signed, signed), true);
    assert.equal(await run(signed, unsigned), false);
    assert.equal(await run(signed, {status: 'Valid', subject: 'CN=Someone Else'}), false);
    assert.equal(await run(signed, {...signed, status: 'HashMismatch'}), false);
    assert.equal(await run(unsigned, unsigned), true);
});

test('install refuses outside the installed app; setToken validates', async () => {
    const u = new Updater({}, {
        version: '0.1.0',
        logFile: null,
        tokenStore: store(),
        fetchFn: fakeFetch([release('0.2.0')]),
        canInstall: false
    });
    await u.check();
    await assert.rejects(u.install(), /installed app/);
    assert.throws(() => u.setToken('short'));
    assert.throws(() => u.setToken('has space ' + 'x'.repeat(30)));
});

test('a failing or vanished installer is reported, not left on "installing"', async () => {
    const {EventEmitter} = await import('node:events');
    const dir = mkdtempSync(path.join(tmpdir(), 'upd-'));
    const run = async (settle) => {
        const child = new EventEmitter();
        const u = new Updater({}, {
            version: '0.1.0-alpha.1',
            logFile: null,
            tokenStore: store(),
            dir,
            canInstall: true,
            installTimeoutMs: 50,
            launch: () => {
                setTimeout(() => settle(child), 5);
                return child;
            },
            fetchFn: fakeFetch([release('0.1.0-alpha.2')])
        });
        await u.check();
        await u.install();
        assert.equal(u.info().busy, 'installing');
        await new Promise((r) => setTimeout(r, 120));
        return u.info();
    };
    assert.match((await run((c) => c.emit('exit', 3, null))).error, /code 3/);
    assert.match((await run((c) => c.emit('error', new Error('EPERM')))).error, /could not start/);
    const hung = await run(() => {
    });
    assert.equal(hung.busy, null);
    assert.match(hung.error, /did not finish/);
});

test('--demo-update offers the next alpha of the running version, fixed', () => {
    assert.equal(nextAlpha('0.1.0-alpha.1'), '0.1.0-alpha.2');
    assert.equal(nextAlpha('0.1.0-alpha.9'), '0.1.0-alpha.10');
    assert.equal(nextAlpha('0.1.2'), '0.1.3');
    const a = new DemoUpdater({}, {version: '0.1.0-alpha.1', logFile: null});
    const b = new DemoUpdater({}, {version: '0.1.0-alpha.1', logFile: null});
    assert.equal(a.state.latest.version, '0.1.0-alpha.2');
    assert.equal(b.state.latest.version, a.state.latest.version);
});

test('the demo update plays a successful install: restarting, then the new version with no update left', async () => {
    const u = new DemoUpdater({}, {version: '0.1.0-alpha.1', logFile: null, stepMs: 5});
    const seen = [];
    u.setOnChange(() => seen.push(u.state.busy));
    const next = u.info().latest.version;
    await u.install();
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(seen.includes('restarting'));
    const i = u.info();
    assert.equal(i.current, next);
    assert.equal(i.available, false);
    assert.equal(i.busy, null);
});

test('compareVersions: each part decides in turn, and numbers sort before words in a prerelease', () => {
    for (const [lower, higher] of [['1.9.9', '2.0.0'], ['1.1.9', '1.2.0'], ['1.2.3', '1.2.4'], ['1.0.0-1', '1.0.0-alpha'],
        ['1.0.0-alpha', '1.0.0-alpha.1'], ['1.0.0-alpha.9', '1.0.0-beta.1'], ['1.0.0-rc.1', '1.0.0']]) {
        assert.equal(compareVersions(lower, higher), -1, `${lower} < ${higher}`);
        assert.equal(compareVersions(higher, lower), 1, `${higher} > ${lower}`);
    }
    assert.equal(compareVersions('1.0.0-alpha.2+a', '1.0.0-alpha.2+b'), 0, 'build tags do not count');
    assert.equal(cleanUpdateSettings({checkHours: 1}).checkHours, 1);
    assert.equal(cleanUpdateSettings({checkHours: 168}).checkHours, 168);
    for (const bad of [0, 169]) assert.throws(() => cleanUpdateSettings({checkHours: bad}), /checkHours/);
});

test('check offers your own stage or a steadier one, never an earlier one', async () => {
    const offered = async (version, ...list) => (await new Updater({}, {
        version, logFile: null, tokenStore: store(), fetchFn: fakeFetch(list.map((v) => release(v))),
    }).check()).latest?.version ?? null;
    assert.equal(await offered('0.1.0', '0.1.1-alpha.1', '0.1.1-beta.1'), null);
    assert.equal(await offered('0.1.0', '0.2.0-alpha.1', '0.1.1'), '0.1.1');
    assert.equal(await offered('0.1.0-beta.1', '0.2.0-alpha.1', '0.1.0-beta.2'), '0.1.0-beta.2');
    assert.equal(await offered('0.1.0-beta.1', '0.1.0'), '0.1.0');
    assert.equal(await offered('0.1.0-alpha.5', '0.1.0-beta.1'), '0.1.0-beta.1');
});

const mkUpdater = (opts, version, list, deps = {}) => new Updater(opts, {
    version, logFile: null, tokenStore: store(), canInstall: true, fetchFn: fakeFetch(list), ...deps,
});
const settled = () => new Promise((r) => setTimeout(r, 20));

test('the chosen channel decides what is offered, whatever you run', async () => {
    const all = ['1.0.0', '1.1.0-alpha.1', '1.1.0-beta.1', '1.2.0-alpha.1'];
    const offered = async (channel, version, list = all) =>
        (await mkUpdater({channel}, version, list.map((v) => release(v))).check()).latest?.version ?? null;
    assert.equal(await offered('stable', '1.0.0'), null);
    assert.equal(await offered('beta', '1.0.0'), '1.1.0-beta.1');
    assert.equal(await offered('alpha', '1.0.0'), '1.2.0-alpha.1');
    // Opted out while running a beta: never back to 1.0.0, only on to the next full release.
    assert.equal(await offered('stable', '1.1.0-beta.1'), null);
    assert.equal(await offered('stable', '1.1.0-beta.1', [...all, '1.0.1', '1.1.0-beta.2']), null);
    assert.equal(await offered('stable', '1.1.0-beta.1', [...all, '1.1.0-beta.2', '1.1.0']), '1.1.0');
    // A choice outlives the full release: a beta user on 1.1.0 is offered the next beta.
    assert.equal(await offered('beta', '1.1.0', [...all, '1.2.0-beta.1']), '1.2.0-beta.1');
});

test('without a choice, or with a wrong one in the config file, the channel is the stage you run', () => {
    for (const channel of [null, undefined, 'nightly']) {
        assert.equal(mkUpdater({channel}, '1.0.0', []).info().channel, 'stable');
        assert.equal(mkUpdater({channel}, '1.1.0-beta.1', []).info().channel, 'beta');
        assert.equal(mkUpdater({channel}, '1.1.0-alpha.1+dev.abc', []).info().channel, 'alpha');
    }
    assert.deepEqual(cleanUpdateSettings({channel: 'beta'}), {channel: 'beta'});
    for (const bad of ['nightly', null, 1]) assert.throws(() => cleanUpdateSettings({channel: bad}), /channel/);
});

test('a plain version still marked pre-release on GitHub is not offered as a full release', async () => {
    const list = [{...release('1.1.0'), prerelease: true}];
    assert.equal((await mkUpdater({}, '1.0.0', list).check()).available, false);
    assert.equal((await mkUpdater({channel: 'beta'}, '1.0.0', list).check()).latest.version, '1.1.0');
});

test('opting in looks at once but never installs from the click; opting out drops the found version', async () => {
    let launched = 0;
    const u = mkUpdater({auto: true, channel: 'stable'}, '1.0.0', [release('1.1.0-beta.1')], {
        dir: mkdtempSync(path.join(tmpdir(), 'upd-')), launch: () => {
            launched++;
        }
    });
    u.setOptions({channel: 'beta'});
    await settled();
    assert.equal(u.info().latest.version, '1.1.0-beta.1');
    assert.equal(launched, 0);
    u.setOptions({channel: 'stable'});
    assert.equal(u.info().available, false);
    await settled();
    assert.equal(u.info().available, false);
    await assert.rejects(u.install(), /No update/);
    u.stop();
});

test('opting out during a download stops before the installer runs', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'upd-'));
    let launched = false;
    const u = mkUpdater({channel: 'beta'}, '1.0.0', [release('1.1.0-beta.1')], {
        dir, launch: () => {
            launched = true;
        }
    });
    await u.check();
    const p = u.install();
    u.setOptions({channel: 'stable'});
    await assert.rejects(p, /no longer allows/);
    assert.equal(launched, false);
    assert.equal(existsSync(path.join(dir, 'Satiscope-Setup-1.1.0-beta.1.exe')), false);
    u.stop();
});

test('the checksum and signer checks hold for every stage', async () => {
    const signed = {status: 'Valid', subject: 'CN=SignPath Foundation'};
    for (const [channel, version] of [['stable', '1.1.0'], ['beta', '1.1.0-beta.1'], ['alpha', '1.1.0-alpha.1']]) {
        let launched = false;
        const mk = async (rel, fetchOpts, theirs) => {
            const u = mkUpdater({channel}, '1.0.0', [], {
                dir: mkdtempSync(path.join(tmpdir(), 'upd-')), exe: 'mine.exe', fetchFn: fakeFetch([rel], fetchOpts),
                signature: async (f) => (f === 'mine.exe' ? signed : theirs), launch: () => {
                    launched = true;
                }
            });
            await u.check();
            assert.equal(u.info().latest.version, version);
            return u.install();
        };
        await assert.rejects(mk(release(version), {badSum: true}, signed), /does not match/);
        await assert.rejects(mk(release(version, {sums: false}), {}, signed), /sha256/);
        await assert.rejects(mk(release(version), {}, {status: 'NotSigned', subject: ''}), /not signed like this app/);
        assert.equal(launched, false, version);
    }
});

test('the request limit of GitHub is not called a private repo', async () => {
    const error = async (status, headers) => (await new Updater({}, {
        version: '0.1.0', logFile: null, tokenStore: store(), fetchFn: async () => new Response('', {status, headers}),
    }).check()).error;
    assert.match(await error(403, {'x-ratelimit-remaining': '0'}), /busy/);
    assert.match(await error(429), /busy/);
    assert.match(await error(403), /private/);
});
