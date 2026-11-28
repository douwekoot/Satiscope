// Local web server for the map and the tip page. Binds to 127.0.0.1 only (see README, Security).
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fetchEndpoint } from './frm.js';
import { staticLayers, liveLayers } from './geometry.js';
import { areasOf, stockList, phasesOf, StorageWatch } from './areas.js';
import { USER_DIR, saveSetting } from './config.js';
import { ALERT_DEFAULTS, cleanAlertSettings } from './alerts.js';
import { HISTORY_DEFAULTS, cleanHistorySettings } from './history.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
export const STATIC_ENDPOINTS = [
  'getBelts', 'getPipes', 'getTrainRails', 'getHypertube',
  'getCables', 'getPowerPoles', 'getResourceNode', 'getHyperEntrance',
];
const PAGES = { '/map': 'map.html', '/tips': 'tips.html', '/model': 'model.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};
// Flat file names only (no slashes, so no path traversal): page scripts, fonts, optional world map.
// 3D models: public/models/<slug>/{as-built,rebuild}.json and notes.md.
const ASSET = /^\/(?:[\w-]+\.(?:js|css)|fonts\/[\w-]+\.woff2|assets\/[\w-]+\.jpg|models\/[\w-]+\/(?:as-built\.json|rebuild\.json|notes\.md))$/;
// Bundle files of the new app (public/app/assets): one flat name each, hashed by the build.
const APP_ASSET = /^\/app\/assets\/[\w.-]+\.(?:js|css|woff2?|svg)$/;
// three.js for the 3D model page, a fixed list from node_modules (no path from the request reaches the disk).
const NODE_MODULES = path.join(PUBLIC, '..', 'node_modules');
const VENDOR = {
  '/vendor/three.module.js': 'three/build/three.module.js',
  '/vendor/three.core.js': 'three/build/three.core.js',
  '/vendor/OrbitControls.js': 'three/examples/jsm/controls/OrbitControls.js',
};

// public/ first; the world map image may also sit in %APPDATA%\Satiscope\assets (where the installer puts it,
// so it survives updates and never ships inside the app).
async function readAsset(file) {
  try {
    return await readFile(path.join(PUBLIC, file));
  } catch (e) {
    if (!USER_DIR || !file.startsWith('assets/')) throw e;
    return readFile(path.join(USER_DIR, file));
  }
}

export class CompanionServer {
  constructor({
    port = 8091,
    frmHost,
    staticTtlMs = 60 * 1000,
    fetchFn = fetchEndpoint,
    loadSave = null, // async () => ({ static, live, file, time }) when the game is not running
    maxFeed = 30,
    areaOpts = {}, // Work layer options (companion.config.json "areas")
    alertEngine = null, // AlertEngine whose options the settings panel reads and changes
    settingsFile = null, // where changed settings are saved; null = only until the companion stops
    history = null, // HistoryStore behind /api/history (null: those endpoints answer 503)
  } = {}) {
    Object.assign(this, { port, frmHost, staticTtlMs, fetchFn, loadSave, maxFeed, areaOpts, alertEngine, settingsFile, history });
    this.alerts = []; // recent alerts, newest last (the desktop app shows them as toasts)
    this.feed = []; // newest last: { id, time, text, severity, topic }
    this.nextId = 1;
    this.summaryText = '';
    this.health = null; // compact structured summary for the map sheet (analysis.healthOf)
    this.online = false;
    this.live = null;
    this.static = null;
    this.staticAt = 0;
    this.staticLoading = null;
    this.save = null; // { file, time } when layers come from a save
    this.clients = new Map(); // SSE response -> Set of wanted events (null = all)
    this.storageWatch = new StorageWatch();
  }

  // --- state updates from index.js ---
  setOnline(online) {
    // Back online (or online for the first time): reload the layers from FRM now, so the map's next fetch is instant.
    // Layers that came from a save are replaced right away; FRM layers are kept until they expire.
    if (online && !this.online) {
      if (this.staticFromSave) this.staticAt = 0;
      this.warm();
    }
    this.online = online;
    this.#broadcast('status', this.status());
  }

  updateSnapshot(snapshot, summaryText, health = null) {
    this.summaryText = summaryText;
    this.health = health;
    this.live = liveLayers(snapshot.data);
    // Storage use needs history: the watch remembers when each storage last changed (paused time excluded).
    const now = snapshot.time ?? Date.now();
    const use = this.storageWatch.update(snapshot.data?.getStorageInv, now, { paused: !!health?.paused });
    for (const st of this.live.storage) Object.assign(st, use.get(st.id) || {});
    this.live.storageWatchMin = this.storageWatch.watchedMin(now);
    this.live.areas = areasOf(this.live, {
      circuits: snapshot.data?.getPower,
      switches: snapshot.data?.getSwitches,
      elevators: snapshot.data?.getElevators,
    }, this.areaOpts);
    this.live.stock = stockList(this.live.areas, this.areaOpts);
    this.live.phases = phasesOf(this.areaOpts);
    this.save = null;
    this.#broadcast('status', this.status());
    this.#broadcast('live', this.live);
  }

  addTips(texts) {
    const items = texts.map((t) => ({
      id: this.nextId++,
      time: Date.now(),
      text: typeof t === 'string' ? t : t.text,
      severity: typeof t === 'string' ? 1 : t.severity ?? 1,
      topic: typeof t === 'string' ? undefined : t.topic,
    }));
    if (!items.length) return;
    this.feed.push(...items);
    this.feed.splice(0, Math.max(0, this.feed.length - this.maxFeed));
    this.#broadcast('tips', items);
  }

  // Alerts from AlertEngine: one SSE event per batch, so the app can group a burst into one toast.
  addAlerts(list) {
    if (!list?.length) return;
    this.alerts.push(...list);
    this.alerts.splice(0, Math.max(0, this.alerts.length - this.maxFeed));
    this.#broadcast('alerts', list);
  }

  status() {
    return { online: this.online, summary: this.summaryText, health: this.health, save: this.save };
  }

  // --- layers ---
  // Stale-while-revalidate: an expired copy is served at once while a fresh one loads behind it
  // (FRM takes about a second for all layers, a save parse longer). Only the very first load is waited for.
  async getStatic() {
    if (this.static && Date.now() - this.staticAt < this.staticTtlMs) return this.static;
    this.staticLoading ??= this.#loadStatic().finally(() => (this.staticLoading = null));
    if (this.static) {
      this.staticLoading.catch(() => {}); // a failed refresh keeps the last good copy
      return this.static;
    }
    return this.staticLoading;
  }

  /** Load the layers now, whatever their age (the map's Refresh button). Open maps get them via the `static` event. */
  async refreshStatic() {
    this.staticLoading ??= this.#loadStatic().finally(() => (this.staticLoading = null));
    await this.staticLoading;
    return { at: this.staticAt, fromSave: !!this.staticFromSave };
  }

  /** Start loading the layers in the background (at startup and when the game comes back). */
  warm() {
    this.getStatic().catch(() => {});
  }

  // /api/static body, serialised once per layer set rather than per request (about 1 MB).
  async staticJson() {
    const st = await this.getStatic();
    if (this.staticJsonOf !== st) {
      this.staticJsonOf = st;
      this.staticJsonText = JSON.stringify(st);
    }
    return this.staticJsonText;
  }

  async #loadStatic() {
    const res = await Promise.allSettled(
      STATIC_ENDPOINTS.map((e) => this.fetchFn(e, { host: this.frmHost, timeoutMs: 20000 })),
    );
    const data = {};
    res.forEach((r, i) => r.status === 'fulfilled' && (data[STATIC_ENDPOINTS[i]] = r.value));
    if (Object.keys(data).length) {
      this.static = staticLayers(data);
      this.staticFromSave = false;
      this.staticAt = Date.now();
      this.#broadcast('static', { at: this.staticAt }); // open maps fetch the new layers
      return this.static;
    }
    // Game not running: fall back to the newest save, if a loader is configured.
    if (this.loadSave) {
      const s = await this.loadSave();
      this.static = s.static;
      this.staticFromSave = true;
      this.staticAt = Date.now();
      if (!this.online) {
        this.live = { ...s.live, areas: areasOf(s.live, {}, this.areaOpts), phases: phasesOf(this.areaOpts) };
        this.save = { file: s.file, time: s.time };
      }
      this.#broadcast('static', { at: this.staticAt });
      return this.static;
    }
    if (this.static) return this.static; // keep the last good copy
    throw new Error('FRM unreachable and no save fallback available');
  }

  // --- HTTP ---
  #broadcast(event, data) {
    let msg = null; // serialised once, only if a client wants it
    for (const [res, only] of this.clients) {
      if (only && !only.has(event)) continue;
      msg ??= `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      res.write(msg);
    }
  }

  #hostAllowed(req) {
    // Reject foreign Host headers (DNS rebinding): only loopback names on our port.
    const h = String(req.headers.host || '').toLowerCase();
    return h === `127.0.0.1:${this.port}` || h === `localhost:${this.port}`;
  }

  // Writes come only from our own pages: same Origin and a JSON body (a form post from another site has neither,
  // and a cross-site JSON post needs a CORS preflight this server never answers).
  #writeAllowed(req) {
    const o = String(req.headers.origin || '').toLowerCase();
    const json = /^application\/json\b/i.test(String(req.headers['content-type'] || ''));
    return json && (o === `http://127.0.0.1:${this.port}` || o === `http://localhost:${this.port}`);
  }

  settings() {
    return {
      alerts: this.alertEngine ? { ...this.alertEngine.opts } : null,
      history: this.history ? { ...this.history.opts } : null,
      defaults: { alerts: { ...ALERT_DEFAULTS }, history: { ...HISTORY_DEFAULTS } },
      saved: !!this.settingsFile,
    };
  }

  async #postSettings(req, res) {
    if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 16384) return json(res, { error: 'Too large' }, 413);
    }
    // Body: { alerts?: {...}, history?: {...} }. Everything is checked before anything is applied.
    let alertChange;
    let historyChange;
    try {
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Expected an object');
      if (!('alerts' in parsed) && !('history' in parsed)) throw new Error('Nothing to change: send alerts and/or history');
      if ('alerts' in parsed) alertChange = cleanAlertSettings(parsed.alerts);
      if ('history' in parsed) historyChange = cleanHistorySettings(parsed.history);
    } catch (e) {
      return json(res, { error: e.message }, 400);
    }
    if (alertChange && !this.alertEngine) return json(res, { error: 'No alerts in this companion' }, 409);
    if (historyChange && !this.history) return json(res, { error: 'No history in this companion' }, 409);
    const saves = [];
    if (alertChange) {
      const next = { ...this.alertEngine.opts, ...alertChange };
      this.alertEngine.setOptions(next);
      // Saved as the full alerts block, so the file shows every option the panel offers.
      const { clearMin, ...keep } = next;
      saves.push(['alerts', keep]);
    }
    if (historyChange) {
      this.history.setOptions(historyChange);
      saves.push(['history', { ...this.history.opts }]);
    }
    if (this.settingsFile) {
      try {
        for (const [key, value] of saves) saveSetting(this.settingsFile, key, value);
      } catch (e) {
        return json(res, { ...this.settings(), error: `Applied, but not saved: ${e.message}` }, 500);
      }
    }
    return json(res, this.settings());
  }

  // GET /api/history?from&to&step&metrics: from/to are ms since epoch or ISO dates, step in seconds, metrics comma-separated.
  #getHistory(url, res) {
    if (!this.history) return json(res, { error: 'History is not available' }, 503);
    const q = url.searchParams;
    const time = (k) => {
      const v = q.get(k);
      if (v === null || v === '') return undefined;
      const n = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : Date.parse(v);
      if (!Number.isFinite(n)) throw new RangeError(`${k} must be a time (ms since epoch or an ISO date)`);
      return n;
    };
    try {
      const metrics = q.get('metrics') ? q.get('metrics').split(',').map((m) => m.trim()).filter(Boolean) : undefined;
      const step = q.get('step');
      return json(res, this.history.query({ from: time('from'), to: time('to'), stepSeconds: step === null || step === '' ? undefined : Number(step), metrics }));
    } catch (e) {
      if (e instanceof RangeError) return json(res, { error: e.message }, 400);
      throw e;
    }
  }

  async #handle(req, res) {
    if (!this.#hostAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
    const url = new URL(req.url, `http://127.0.0.1:${this.port}`);
    const p = url.pathname;
    if (req.method === 'POST' && p === '/api/settings') return this.#postSettings(req, res);
    if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');

    if (VENDOR[p]) {
      try {
        return send(res, 200, TYPES['.js'], await readFile(path.join(NODE_MODULES, VENDOR[p])));
      } catch {
        return send(res, 404, 'text/plain', 'Not found');
      }
    }
    // The new app (npm run web:build writes public/app): the page at / and /app, and its hashed bundle files.
    // The old map stays at /map; / shows it only while the new app is not built.
    if (p === '/') {
      try {
        return send(res, 200, TYPES['.html'], await readAsset('app/index.html'));
      } catch {
        return send(res, 200, TYPES['.html'], await readAsset('map.html'));
      }
    }
    if (p === '/app' || p === '/app/' || APP_ASSET.test(p)) {
      const file = p.startsWith('/app/assets/') ? p.slice(1) : 'app/index.html';
      try {
        return send(res, 200, TYPES[path.extname(file)] ?? 'application/octet-stream', await readAsset(file));
      } catch {
        return send(res, 404, 'text/plain', p.startsWith('/app/assets/') ? 'Not found' : 'The new app is not built yet: run npm run web:build');
      }
    }
    if (PAGES[p] || ASSET.test(p)) {
      const file = PAGES[p] || p.slice(1);
      try {
        return send(res, 200, TYPES[path.extname(file)], await readAsset(file));
      } catch {
        return send(res, 404, 'text/plain', 'Not found');
      }
    }
    if (p === '/api/status') return json(res, this.status());
    if (p === '/api/tips') {
      const since = Number(url.searchParams.get('since')) || 0;
      return json(res, this.feed.filter((t) => t.id > since));
    }
    if (p === '/api/live') return json(res, this.live ?? {});
    if (p === '/api/alerts') return json(res, this.alerts);
    if (p === '/api/settings') return json(res, this.settings());
    if (p === '/api/history') return this.#getHistory(url, res);
    if (p === '/api/history/info') return this.history ? json(res, this.history.info()) : json(res, { error: 'History is not available' }, 503);
    if (p === '/api/models') return json(res, await listModels());
    if (p === '/api/static') {
      try {
        return send(res, 200, 'application/json; charset=utf-8', await this.staticJson());
      } catch (e) {
        return json(res, { error: e.message }, 503);
      }
    }
    if (p === '/api/refresh') {
      try {
        return json(res, await this.refreshStatic());
      } catch (e) {
        return json(res, { error: e.message }, 503);
      }
    }
    if (p === '/api/events') {
      // ?only=alerts,status: just those events (the desktop app listens for alerts without the big live layers).
      const only = url.searchParams.get('only') ? new Set(url.searchParams.get('only').split(',')) : null;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': connected\n\n'); // a comment line, so the headers go out even when no event is due yet
      if (!only || only.has('status')) res.write(`event: status\ndata: ${JSON.stringify(this.status())}\n\n`);
      if (!only || only.has('tips')) res.write(`event: tips\ndata: ${JSON.stringify(this.feed)}\n\n`);
      this.clients.set(res, only);
      req.on('close', () => this.clients.delete(res));
      return;
    }
    send(res, 404, 'text/plain', 'Not found');
  }

  listen() {
    this.http = http.createServer((req, res) =>
      this.#handle(req, res).catch((e) => send(res, 500, 'text/plain', String(e?.message ?? e))),
    );
    return new Promise((resolve, reject) => {
      this.http.once('error', reject);
      this.http.listen(this.port, '127.0.0.1', () => resolve(this.http.address()));
    });
  }

  close() {
    for (const res of this.clients.keys()) res.end();
    this.clients.clear();
    return new Promise((resolve) => (this.http ? this.http.close(() => resolve()) : resolve()));
  }
}

// Local 3D models (public/models/<slug>/): slug, name, the area they model, and whether a rebuild design exists.
async function listModels() {
  const dir = path.join(PUBLIC, 'models');
  const read = (slug, f) => readFile(path.join(dir, slug, f), 'utf8').then(JSON.parse).catch(() => null);
  let slugs = [];
  try { slugs = (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory() && /^[\w-]+$/.test(d.name)).map((d) => d.name); } catch { return []; }
  const out = await Promise.all(slugs.map(async (slug) => {
    const [built, plan] = await Promise.all([read(slug, 'as-built.json'), read(slug, 'rebuild.json')]);
    if (!built && !plan) return null;
    return { slug, name: built?.name || plan?.name || slug, areaId: built?.areaId || null, rebuild: !!plan, summary: plan?.summary || '' };
  }));
  return out.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
const json = (res, data, code = 200) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(data));
