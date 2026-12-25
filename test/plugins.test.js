import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {folderChecksum, pathPermission, settingValues, validateManifest, validHost} from '../src/plugins/manifest.js';
import {PluginHost, cleanPluginsBlock} from '../src/plugins/host.js';
import {pluginRoutes} from '../src/plugins/routes.js';
import {AlertEngine} from '../src/alerts.js';
import {TipEngine} from '../src/tips.js';

const good = (over = {}) => ({
    id: 'demo', name: 'Demo', version: '1.0.0', api: 1, description: 'A demo plugin.',
    permissions: ['read:status'], core: {entry: 'main.js'}, ...over,
});

test('manifest: a good manifest passes and unknown keys are dropped', () => {
    const v = validateManifest(good({extra: 1, settings: [{key: 'word', label: 'Word', type: 'string', default: 'hi'}]}), 'demo');
    assert.equal(v.ok, true);
    assert.equal(v.manifest.extra, undefined);
    assert.deepEqual(settingValues(v.manifest, {word: 5}), {word: 'hi'});
    assert.deepEqual(settingValues(v.manifest, {word: 'yo'}), {word: 'yo'});
});

test('manifest: refuses wrong ids, permissions, entries and API versions', () => {
    const bad = (m, text) => {
        const v = validateManifest(m, 'demo');
        assert.equal(v.ok, false, text);
        assert.ok(v.errors.join(' ').includes(text), `${text} in ${v.errors}`);
    };
    bad(good({id: 'other'}), 'must equal the folder');
    bad(good({permissions: ['read:status', 'write:everything']}), 'unknown permission');
    bad(good({permissions: ['net:localhost']}), 'unknown permission');
    bad(good({permissions: ['net:127.0.0.1']}), 'unknown permission');
    bad(good({core: {entry: '../x.js'}}), 'core.entry');
    bad(good({core: {entry: '/etc/x.js'}}), 'core.entry');
    bad(good({core: {entry: 'Data/x.js'}}), 'core.entry'); // data/ is outside the checksum
    bad(good({core: undefined, page: {title: 'P', entry: 'data/index.html'}}), 'own folder');
    bad(good({api: 2}), 'needs plugin API 2');
    bad(good({version: 'one'}), 'SemVer');
    bad(good({core: undefined}), 'needs a core.entry');
    bad(good({core: undefined, page: {title: 'P', entry: 'index.html'}}), 'own folder');
    bad(good({settings: [{key: 'a', label: 'A', type: 'number', default: 'x'}]}), 'setting');
    assert.equal(validHost('hooks.example.com'), true);
    assert.equal(validHost('example'), false);
    assert.equal(validHost('1.2.3.4'), false);
});

test('manifest: an entry path cannot leave the plugin folder', () => {
    const entry = (e) => validateManifest(good({core: {entry: e}}), 'demo').ok;
    assert.equal(entry('lib/main.js'), true);
    for (const bad of ['lib/../../x.js', './x.js', 'lib//x.js', 'lib\\x.js', 'C:/x.js', 'c:x.js', '/x.js', `${'a'.repeat(118)}.js`, 'x.sh', '', 7]) {
        assert.equal(entry(bad), false, String(bad));
    }
});

test('manifest: a page needs only its own folder, a core only a js file', () => {
    assert.equal(validateManifest(good({core: undefined, page: {title: 'P', entry: 'page/index.html', icon: 'note'}}), 'demo').ok, true);
});

test('API paths: only read paths open, each with its permission', () => {
    assert.equal(pathPermission('/api/live?x=1'), 'read:live');
    assert.equal(pathPermission('/api/status'), 'read:status');
    assert.equal(pathPermission('/api/history/info'), 'read:history');
    assert.equal(pathPermission('/api/settings'), null);
    assert.equal(pathPermission('/api/server'), null);
    assert.equal(pathPermission('/api/game/launch'), null);
});

test('settings block: only known shapes survive', () => {
    const b = cleanPluginsBlock({checkList: 1, items: {ok: {enabled: 1, granted: ['read:live', 'bogus'], settings: {a: 1, b: {}}}, 'Bad Id': {enabled: true}}});
    assert.deepEqual(b, {checkList: true, items: {ok: {enabled: true, granted: ['read:live'], settings: {a: 1}}}});
});

// ---- host with real plugin processes --------------------------------------------------------------------------

async function plugin(root, id, manifest, files) {
    const dir = path.join(root, id);
    await mkdir(dir, {recursive: true});
    await writeFile(path.join(dir, 'plugin.json'), JSON.stringify({id, name: id, version: '1.0.0', api: 1, description: 'Test plugin.', ...manifest}));
    for (const [name, text] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(dir, name)), {recursive: true});
        await writeFile(path.join(dir, name), text);
    }
    return dir;
}

async function until(fn, ms = 8000) {
    const t = Date.now();
    for (; ;) {
        const v = await fn();
        if (v) return v;
        if (Date.now() - t > ms) throw new Error('Timed out waiting');
        await new Promise((r) => setTimeout(r, 25));
    }
}

const MAIN = `
export async function rules(summary, ctx) {
  const out = [{title: 'Hello ' + ctx.settings.word, body: summary ? 'summary' : 'no summary', key: 'hello'}];
  try { await ctx.fetch('https://evil.example.com/x'); out.push({title: 'fetch allowed'}); }
  catch (e) { out.push({title: 'refused: ' + e.message}); }
  try { await ctx.get('/api/settings'); out.push({title: 'settings allowed'}); }
  catch (e) { out.push({title: 'refused: ' + e.message}); }
  try { await ctx.get('/api/live'); out.push({title: 'live allowed'}); }
  catch (e) { out.push({title: 'refused: ' + e.message}); }
  try { fetch('https://evil.example.com'); out.push({title: 'global fetch exists'}); } catch (e) { out.push({title: 'no global fetch'}); }
  return out;
}
export function tips() { return [{text: 'Plugin tip', severity: 2}]; }
export async function deliver(batch, ctx) { await ctx.store.write('last.json', JSON.stringify(batch)); }
`;

test('host: a plugin runs in its own process, only after approval, with its permissions enforced', async () => {
    let host;
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    const calls = [];
    let saved = null;
    try {
        await plugin(root, 'echo', {
            permissions: ['read:status', 'alerts:raise', 'alerts:deliver', 'tips:raise', 'storage', 'net:hooks.example.com'],
            core: {entry: 'main.js'},
            settings: [{key: 'word', label: 'Word', type: 'string', default: 'world'}],
        }, {'main.js': MAIN});
        host = new PluginHost({
            dir: root, block: {}, persist: (b) => {
                saved = JSON.parse(JSON.stringify(b));
            }, gapMs: 0,
            readApi: async (p) => {
                calls.push(p);
                return {ok: true};
            },
        });
        await host.start();
        let e = host.info().plugins[0];
        assert.equal(e.state, 'off');
        assert.equal(e.badge, 'uncurated');
        host.tick({power: 1});
        assert.deepEqual(host.extraAlerts(), []);

        await assert.rejects(host.update('echo', {enabled: true}), /Approve every permission/);
        await assert.rejects(host.update('echo', {granted: ['alerts:raise', 'write:all']}), /own list/);
        await host.update('echo', {granted: e.permissions, enabled: true, settings: {word: 'there'}});
        assert.equal(saved.items.echo.enabled, true);
        await until(() => host.info().plugins[0].state === 'running');

        host.tick({power: 1});
        const alerts = await until(() => host.extraAlerts().length && host.extraAlerts());
        const titles = alerts.map((a) => a.title);
        assert.equal(alerts[0].key, 'plugin:echo:hello');
        assert.equal(alerts[0].kind, 'plugin:echo');
        assert.equal(alerts[0].body, 'summary'); // read:status hands the summary over
        assert.ok(titles.includes('Hello there'));
        assert.ok(titles.includes('refused: No permission for evil.example.com'));
        assert.ok(titles.some((t) => /refused: That path is not available/.test(t)), 'settings are not readable');
        assert.ok(titles.some((t) => /refused: Needs the read:live permission/.test(t)), 'live needs read:live');
        assert.ok(titles.includes('no global fetch'));
        assert.deepEqual(calls, []); // refused requests never reached the API
        assert.deepEqual(host.extraTips().map((t) => [t.text, t.severity, t.topic]), [['Plugin tip', 2, 'plugin:echo:Plugin tip']]);

        host.deliver([{key: 'k', kind: 'fuse', title: 'Fuse', body: 'b', time: 1, secret: 'dropped'}]);
        const file = path.join(root, 'echo', 'data', 'last.json');
        const got = await until(async () => readFile(file, 'utf8').catch(() => null));
        assert.deepEqual(JSON.parse(got)[0], {key: 'k', kind: 'fuse', title: 'Fuse', body: 'b', reminder: false, time: 1, test: false});

        await host.update('echo', {enabled: false});
        assert.deepEqual(host.extraAlerts(), []);
    } finally {
        await host?.stop();
        await rm(root, {recursive: true, force: true});
    }
});

test('host: a plugin that throws or sends the wrong shape fails alone and can be restarted', async () => {
    let host;
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    try {
        await plugin(root, 'bad', {permissions: ['alerts:raise'], core: {entry: 'main.js'}}, {'main.js': 'export function rules() { return {not: "a list"}; }'});
        await plugin(root, 'broken', {permissions: [], core: {entry: 'main.js'}}, {'main.js': 'this is not javascript'});
        await plugin(root, 'fine', {permissions: ['tips:raise'], core: {entry: 'main.js'}}, {'main.js': 'export function tips() { return [{text: "ok"}]; }'});
        host = new PluginHost({dir: root, block: {}, gapMs: 0, retryMs: 1e9});
        await host.start();
        for (const id of ['bad', 'broken', 'fine']) await host.update(id, {granted: host.info().plugins.find((p) => p.id === id).permissions, enabled: true});
        await until(() => host.info().plugins.find((p) => p.id === 'broken').state === 'failed');
        // A tick only reaches plugins that have loaded, and these two load on their own time.
        await until(() => ['bad', 'fine'].every((id) => host.info().plugins.find((p) => p.id === id).state === 'running'));
        host.tick({});
        await until(() => host.info().plugins.find((p) => p.id === 'bad').state === 'failed');
        const bad = host.info().plugins.find((p) => p.id === 'bad');
        assert.match(bad.error, /wrong shape/);
        await until(() => host.extraTips().length === 1);
        assert.equal(host.info().plugins.find((p) => p.id === 'fine').state, 'running');
        host.restart('bad');
        assert.equal(host.info().plugins.find((p) => p.id === 'bad').error, null);
    } finally {
        await host?.stop();
        await rm(root, {recursive: true, force: true});
    }
});

test('host: a call that takes too long marks the plugin failed', async () => {
    let host;
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    try {
        await plugin(root, 'slow', {permissions: ['alerts:raise'], core: {entry: 'main.js'}}, {'main.js': 'export function rules() { return new Promise(() => {}); }'});
        host = new PluginHost({dir: root, block: {}, gapMs: 0, callMs: 200});
        await host.start();
        await host.update('slow', {granted: ['alerts:raise'], enabled: true});
        await until(() => host.info().plugins[0].state === 'running');
        host.tick({});
        await until(() => host.info().plugins[0].state === 'failed');
        assert.match(host.info().plugins[0].error, /took longer/);
    } finally {
        await host?.stop();
        await rm(root, {recursive: true, force: true});
    }
});

test('host: net permission lets only the approved host through, over https, without redirects', async () => {
    let host;
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    const seen = [];
    try {
        await plugin(root, 'net', {permissions: ['alerts:raise', 'net:hooks.example.com'], core: {entry: 'main.js'}}, {
            'main.js': `export async function rules(s, ctx) {
              const out = [];
              for (const u of ['https://hooks.example.com/a', 'http://hooks.example.com/a', 'https://other.example.com/a']) {
                try { const r = await ctx.fetch(u, {method: 'POST', body: 'x'}); out.push({title: u + ' ' + r.status + ' ' + await r.text()}); }
                catch (e) { out.push({title: u + ' refused: ' + e.message}); }
              }
              return out;
            }`,
        });
        host = new PluginHost({
            dir: root, block: {}, gapMs: 0,
            fetchFn: async (url, init) => {
                seen.push([url, init.redirect]);
                return new Response('pong', {status: 200});
            },
        });
        await host.start();
        await host.update('net', {granted: host.info().plugins[0].permissions, enabled: true});
        await until(() => host.info().plugins[0].state === 'running');
        host.tick({});
        const titles = (await until(() => host.extraAlerts().length && host.extraAlerts())).map((a) => a.title);
        assert.deepEqual(titles, [
            'https://hooks.example.com/a 200 pong',
            'http://hooks.example.com/a refused: Only https is allowed',
            'https://other.example.com/a refused: No permission for other.example.com',
        ]);
        assert.deepEqual(seen, [['https://hooks.example.com/a', 'manual']]);
    } finally {
        await host?.stop();
        await rm(root, {recursive: true, force: true});
    }
});

test('host: the curated list gives the verified badge only for an unchanged, listed plugin, and only when switched on', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    try {
        const dir = await plugin(root, 'listed', {permissions: [], page: {title: 'P', entry: 'page/index.html'}}, {'page/index.html': '<p>hi</p>'});
        let asked = 0;
        const entry = () => ({id: 'listed', version: '1.0.0', checksum: folderChecksum(dir)});
        const fetchFn = async () => {
            asked++;
            return new Response(JSON.stringify({plugins: [entry()]}), {status: 200});
        };
        const host = new PluginHost({dir: root, block: {}, fetchFn, curatedFile: path.join(root, '.cache.json')});
        await host.start();
        assert.equal(asked, 0, 'nothing is fetched while the setting is off');
        assert.equal(host.info().plugins[0].badge, 'uncurated');
        await host.setCheckList(true);
        assert.equal(asked, 1);
        assert.equal(host.info().plugins[0].badge, 'verified');
        await host.loadCurated();
        assert.equal(asked, 1, 'a fresh copy is reused for a day');
        await writeFile(path.join(dir, 'page', 'index.html'), '<p>changed</p>');
        await host.stop();
        const again = new PluginHost({dir: root, block: {checkList: true}, fetchFn, curatedFile: path.join(root, '.cache.json')});
        await again.start();
        await again.listReady;
        assert.equal(again.info().plugins[0].badge, 'uncurated', 'changed files lose the badge');
        await again.stop();
        await host.setCheckList(false);
        assert.equal(host.info().plugins[0].badge, 'uncurated');
    } finally {
        await rm(root, {recursive: true, force: true});
    }
});

test('host: a failing list request leaves every plugin uncurated and says why', async () => {
    let host;
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    try {
        await plugin(root, 'p', {permissions: [], page: {title: 'P', entry: 'page/index.html'}}, {'page/index.html': 'x'});
        host = new PluginHost({dir: root, block: {checkList: true}, fetchFn: async () => new Response('no', {status: 404})});
        await host.start();
        await host.listReady;
        const info = host.info();
        assert.match(info.listError, /404/);
        assert.equal(info.plugins[0].badge, 'uncurated');
    } finally {
        await host?.stop();
        await rm(root, {recursive: true, force: true});
    }
});

// Runs one plugin named `id` and hands over the host once it is running.
async function withPlugin(id, manifest, files, opts, fn) {
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    const host = new PluginHost({dir: root, block: {}, gapMs: 0, ...opts});
    try {
        await plugin(root, id, {core: {entry: 'main.js'}, ...manifest}, files);
        await host.start();
        await host.update(id, {granted: manifest.permissions, enabled: true});
        await until(() => host.info().plugins[0].state !== 'starting');
        await fn(host, root);
    } finally {
        await host.stop();
        await rm(root, {recursive: true, force: true});
    }
}

test('sandbox: a plugin reaches no files, network, programs or loader of its own', async () => {
    const outside = fileURLToPath(new URL('../package.json', import.meta.url));
    const tries = {
        fs: `import('node:fs')`, fsShort: `import('fs')`, net: `import('node:net')`, http: `import('node:http')`, dns: `import('node:dns')`,
        child: `import('node:child_process')`, worker: `import('node:worker_threads')`, module: `import('node:module')`,
        proc: `import('node:process')`, vm: `import('node:vm')`, sqlite: `import('node:sqlite')`,
        file: `import(${JSON.stringify(new URL('../src/plugins/manifest.js', import.meta.url).href)})`,
        json: `import(${JSON.stringify(new URL('../package.json', import.meta.url).href)}, {with: {type: 'json'}})`,
        above: `import('../other/main.js')`, inline: `import('data:text/javascript,export default 1')`,
        data: `import('./data/late.js')`, dataEncoded: `import('./d%61ta/late.js')`,
        cjs: `import('./cjs.js')`, cjsExt: `import('./cjs.cjs')`,
        processGlobal: `Promise.resolve().then(() => process.pid)`, socket: `Promise.resolve().then(() => new WebSocket('wss://example.com'))`,
        fetch: `Promise.resolve().then(() => fetch('https://example.com'))`,
    };
    const main = `
import {createHash} from 'node:crypto';
import {word} from './lib/word.js';
const out = [{title: 'ok ' + word + ' ' + createHash('sha256').update('x').digest('hex').length}];
${Object.entries(tries).map(([k, v]) => `try { await ${v}; out.push({title: ${JSON.stringify(k)}}); } catch {}`).join('\n')}
export const rules = () => out;`;
    await withPlugin('box', {permissions: ['alerts:raise']}, {
        'main.js': main, 'lib/word.js': `export const word = 'fine';`, 'data/late.js': 'export default 1;',
        'cjs.js': `require('fs').readFileSync(${JSON.stringify(outside)});`, 'cjs.cjs': `module.constructor._load('net');`,
    }, {}, async (host) => {
        assert.equal(host.info().plugins[0].error, null);
        host.tick({});
        const alerts = await until(() => host.extraAlerts().length && host.extraAlerts());
        assert.deepEqual(alerts.map((a) => a.title), ['ok fine 64'], 'every other line is something the plugin should not reach');
    });
});

test('sandbox: a plugin that eats memory or never returns is stopped alone', async () => {
    await withPlugin('hog', {permissions: ['alerts:raise']}, {'main.js': 'export function rules() { const a = []; for (;;) a.push({a: [1, 2, 3]}); }'}, {memoryMb: 32, callMs: 30000}, async (host) => {
        host.tick({});
        await until(() => host.info().plugins[0].state === 'failed', 20000);
        assert.match(host.info().plugins[0].error, /^Stopped/);
    });
    await withPlugin('loop', {permissions: ['alerts:raise']}, {'main.js': 'export function rules() { for (;;) {} }'}, {callMs: 200}, async (host) => {
        host.tick({});
        const {child} = host.entries.get('loop').proc;
        await until(() => host.info().plugins[0].state === 'failed');
        await until(() => child.signalCode === 'SIGKILL' || child.exitCode !== null);
    });
});

test('host: changing an option while a rule runs restarts the plugin instead of failing it', async () => {
    await withPlugin('busy', {permissions: ['alerts:raise'], settings: [{key: 'n', label: 'N', type: 'number', default: 1}]},
        {'main.js': `export async function rules(s, ctx) { await new Promise((r) => setTimeout(r, 300)); return [{title: 'n ' + ctx.settings.n, key: 'n'}]; }`}, {}, async (host) => {
            host.tick({});
            await host.update('busy', {settings: {n: 2}});
            await until(() => host.info().plugins[0].state !== 'starting');
            assert.equal(host.info().plugins[0].state, 'running');
            host.tick({});
            assert.equal((await until(() => host.extraAlerts()[0])).title, 'n 2');
        });
});

test('host: another world drops what plugins said, also from a call still running', async () => {
    await withPlugin('w', {permissions: ['read:status', 'alerts:raise']}, {'main.js': `export async function rules(s) { await new Promise((r) => setTimeout(r, 100)); return [{title: s.world}]; }`}, {}, async (host) => {
        host.tick({world: 'one'});
        host.reset();
        await new Promise((r) => setTimeout(r, 300));
        assert.deepEqual(host.extraAlerts(), []);
        host.tick({world: 'two'});
        assert.equal((await until(() => host.extraAlerts()[0])).title, 'two');
        host.reset();
        assert.deepEqual(host.extraAlerts(), []);
    });
});

test('host: a plugin turned off stops even when the settings file cannot be written', async () => {
    let broken = false;
    await withPlugin('p', {permissions: []}, {'main.js': ''}, {
        persist: () => {
            if (broken) throw new Error('disk full');
        },
    }, async (host) => {
        broken = true;
        await assert.rejects(host.update('p', {enabled: false}), /not saved: disk full/);
        assert.equal(host.info().plugins[0].state, 'off');
        assert.equal(host.entries.get('p').proc, null);
        await assert.rejects(host.setCheckList(false), /disk full/);
    });
});

test('host: a slow curated list does not hold up the start', async () => {
    const host = new PluginHost({dir: null, block: {checkList: true}, fetchFn: () => new Promise(() => {})});
    await host.start();
    assert.equal(host.info().listCheckedAt, null);
    await host.stop();
});

test('host: log lines, open requests and web answers are capped', async () => {
    const lines = [];
    let open = 0, most = 0;
    await withPlugin('loud', {permissions: ['read:live', 'alerts:raise', 'net:hooks.example.com']}, {
        'main.js': `export async function rules(s, ctx) {
          for (let i = 0; i < 500; i++) ctx.log('line', i);
          const r = await Promise.allSettled(Array.from({length: 40}, () => ctx.get('/api/live')));
          const text = await (await ctx.fetch('https://hooks.example.com/big')).text();
          return [{title: r.filter((x) => x.status === 'rejected').length + ' refused, ' + text.length}];
        }`,
    }, {
        log: (m) => lines.push(m),
        readApi: async () => {
            most = Math.max(most, ++open);
            await new Promise((r) => setTimeout(r, 50));
            open--;
            return {};
        },
        fetchFn: async () => new Response(new ReadableStream({pull: (c) => c.enqueue(new Uint8Array(65536).fill(120))})), // never ends
    }, async (host) => {
        host.tick({});
        assert.equal((await until(() => host.extraAlerts()[0])).title, '24 refused, 1000000');
        assert.equal(most, 16);
        assert.equal(lines.length, 61);
        assert.match(lines.at(-1), /the rest is dropped/);
    });
});

test('host: an alert or tip without a key stays one problem when only its numbers change', async () => {
    await withPlugin('nokey', {permissions: ['alerts:raise', 'tips:raise']}, {
        'main.js': `let n = 95; export const rules = () => [{title: 'Tank at ' + n++ + '%'}]; export const tips = () => [{text: 'Tank at ' + n++ + '%'}];`,
    }, {}, async (host) => {
        host.tick({});
        await until(() => host.extraAlerts().length && host.extraTips().length);
        assert.equal(host.extraAlerts()[0].key, 'plugin:nokey:Tank at #%');
        assert.equal(host.extraTips()[0].topic, 'plugin:nokey:Tank at #%');
    });
});

test('host: plugin problems are capped, need their permission and leave with their cause, the world or the plugin', async () => {
    const infos = [];
    await withPlugin('p', {permissions: ['read:status', 'problems:raise']}, {
        'main.js': `export const problems = (s) => Array.from({length: s.n}, (_, i) => ({key: 'k' + (i >> 1), title: 'T' + i, machines: ['m', 7], extra: 1}));`,
    }, {onChange: () => infos.push(1)}, async (host) => {
        assert.deepEqual(host.problems(), {heard: [], problems: []}); // not asked yet
        host.tick({n: 20});
        const {problems} = await until(() => host.problems().heard.length && host.problems());
        assert.deepEqual(problems.map((x) => x.title), ['T0', 'T2', 'T4', 'T6', 'T8']); // five, one per key
        assert.deepEqual(problems[0], {key: 'plugin:p:k0', plugin: 'p', name: 'p', title: 'T0', where: '', loss: '', body: '', machines: ['m']});
        await until(async () => { // the cause is gone
            host.tick({n: 0});
            await new Promise((r) => setTimeout(r, 30));
            return !host.problems().problems.length;
        });
        assert.deepEqual(host.problems().heard, ['p']);
        host.tick({n: 1});
        await until(() => host.problems().problems.length);
        host.reset();
        assert.deepEqual(host.problems(), {heard: [], problems: []});
        host.tick({n: 1});
        await until(() => host.problems().problems.length);
        await host.update('p', {enabled: false});
        assert.deepEqual(host.problems(), {heard: [], problems: []});
    });
    await withPlugin('q', {permissions: ['read:status']}, {'main.js': `export const problems = () => [{title: 'No'}];`}, {}, async (host) => {
        host.tick({});
        await new Promise((r) => setTimeout(r, 200));
        assert.deepEqual(host.problems().problems, []);
    });
});

test('examples: every plugin in examples/plugins is valid and does what it says', async () => {
    const dir = fileURLToPath(new URL('../examples/plugins/', import.meta.url));
    const sent = [];
    const host = new PluginHost({
        dir, block: {}, gapMs: 0,
        readApi: async () => ({factories: [{id: 'a', state: 'paused'}, {id: 'b', state: 'producing'}]}),
        fetchFn: async (url, init) => {
            sent.push([url, JSON.parse(init.body)]);
            return new Response('');
        },
    });
    try {
        await host.start();
        const {plugins} = host.info();
        assert.deepEqual(plugins.map((p) => [p.id, p.errors]), [['paused-machines', []], ['power-page', []], ['webhook-alerts', []]]);
        for (const p of plugins) await host.update(p.id, {granted: p.permissions, enabled: true});
        await until(() => host.info().plugins.every((p) => p.state === 'running'));
        host.tick({machines: {total: 40, paused: 6}, power: {circuits: [{id: 3, usagePct: 97.4}, {id: 4, usagePct: 20}]}});
        await until(() => host.extraAlerts().length && host.problems().problems.length);
        assert.deepEqual(host.problems(), {heard: ['paused-machines'], problems: [{
            key: 'plugin:paused-machines:paused', plugin: 'paused-machines', name: 'Paused machines', title: 'Machines paused', where: '',
            loss: '6 of 40 machines', body: 'Turn on the ones you still need.', machines: ['a'],
        }]});
        assert.deepEqual(host.extraAlerts().map((a) => [a.key, a.body]), [['plugin:power-page:circuit-3', 'It uses 97% of its capacity.']]);
        host.deliver([{key: 'k', kind: 'fuse', title: 'Fuse', body: 'b', time: 1}]);
        await until(() => sent.length);
        assert.deepEqual(sent, [['https://hooks.example.com/satiscope', {title: 'Fuse', body: 'b'}]]);
        await host.update('paused-machines', {settings: {atLeast: 10}});
        await until(() => host.info().plugins[0].state === 'running');
        host.tick({machines: {total: 40, paused: 6}});
        await until(() => host.problems().heard.length);
        assert.deepEqual(host.problems().problems, []);
    } finally {
        await host.stop();
    }
});

// ---- pages and routes -----------------------------------------------------------------------------------------

async function serve(host) {
    const json = (res, data, code = 200) => {
        res.writeHead(code, {'Content-Type': 'application/json'});
        res.end(JSON.stringify(data));
    };
    const server = http.createServer(async (req, res) => {
        const p = new URL(req.url, 'http://x').pathname;
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = async () => JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!await pluginRoutes(host, p, req, res, {allowed: () => req.headers.origin === 'http://ok', body, json})) {
            res.writeHead(404);
            res.end('no');
        }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    return {base, close: () => new Promise((r) => server.close(r))};
}

test('routes: page files are served sandboxed, only inside the page folder, only while approved', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'sc-plugins-'));
    try {
        await plugin(root, 'pg', {permissions: ['read:live'], page: {title: 'Notes', entry: 'page/index.html', icon: 'note'}}, {
            'page/index.html': '<p>hello</p>', 'page/app.js': 'x', 'secret.txt': 'secret',
        });
        const host = new PluginHost({dir: root, block: {}});
        await host.start();
        const s = await serve(host);
        try {
            assert.equal((await fetch(`${s.base}/plugins/pg/index.html`)).status, 404, 'off: not served');
            const post = (p, b, origin = 'http://ok') => fetch(`${s.base}${p}`, {method: 'POST', headers: {Origin: origin, 'Content-Type': 'application/json'}, body: JSON.stringify(b)});
            assert.equal((await post('/api/plugins/pg', {granted: ['read:live'], enabled: true}, 'http://evil')).status, 403);
            assert.equal((await post('/api/plugins/pg', {enabled: true})).status, 409);
            assert.equal((await post('/api/plugins/pg', {granted: ['read:live'], enabled: true})).status, 200);
            assert.equal((await post('/api/plugins/nope', {enabled: true})).status, 404);
            assert.equal((await post('/api/plugins', {checkList: true}, 'http://evil')).status, 403, 'the list switch is a write too');
            assert.equal((await post('/api/plugins/pg/restart', {}, 'http://evil')).status, 403);
            assert.equal((await (await fetch(`${s.base}/api/plugins`)).json()).checkList, false);
            const page = await fetch(`${s.base}/plugins/pg/index.html`);
            assert.equal(page.status, 200);
            assert.equal(await page.text(), '<p>hello</p>');
            assert.match(page.headers.get('content-security-policy'), /^sandbox allow-scripts;.*connect-src 'none'/);
            assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
            assert.equal((await fetch(`${s.base}/plugins/pg/app.js`)).headers.get('content-type'), 'text/javascript; charset=utf-8');
            for (const bad of ['../plugin.json', '..%2Fsecret.txt', '%2e%2e/secret.txt', 'missing.html', '']) {
                assert.equal((await fetch(`${s.base}/plugins/pg/${bad}`)).status, 404, bad);
            }
            assert.equal((await fetch(`${s.base}/plugins/sdk.js`)).status, 200);
            assert.equal((await fetch(`${s.base}/plugins/sdk.css`)).status, 200);
            const list = await (await fetch(`${s.base}/api/plugins`)).json();
            assert.equal(list.plugins[0].page.title, 'Notes');
            assert.equal(list.plugins[0].state, 'running');
        } finally {
            await s.close();
            await host.stop();
        }
    } finally {
        await rm(root, {recursive: true, force: true});
    }
});

// ---- engines take extra items ---------------------------------------------------------------------------------

test('alert engine: plugin alerts follow the on switch and the once-then-remind timers', () => {
    let now = 1e9;
    const extra = [{key: 'plugin:x:a', kind: 'plugin:x', title: 'A', body: ''}];
    const engine = new AlertEngine({enabled: true, remindMin: 10, clearMin: 0, quietHours: null}, {now: () => now});
    assert.equal(engine.update({}, {extra}).length, 1);
    assert.equal(engine.update({}, {extra}).length, 0, 'once');
    now += 11 * 60000;
    const again = engine.update({}, {extra});
    assert.equal(again.length, 1);
    assert.equal(again[0].reminder, true);
    const off = new AlertEngine({enabled: false}, {now: () => now});
    assert.equal(off.update({}, {extra}).length, 0);
});

test('tip engine: plugin tips are ranked and de-duplicated with the built-in ones', () => {
    const engine = new TipEngine({now: () => 1});
    const tips = engine.update({}, {extra: [{topic: 'plugin:x:a', text: 'Hello', severity: 2}, {topic: 'plugin:x:b', text: 'Hello', severity: 1}]});
    assert.deepEqual(tips.map((t) => t.text), ['Hello']);
    assert.deepEqual(engine.update({}, {extra: [{topic: 'plugin:x:a', text: 'Hello', severity: 2}]}), [], 'not repeated while suppressed');
});
