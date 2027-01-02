// Local web server for the map and the tip page. Binds to 127.0.0.1 only (see README, Security).
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fetchEndpoint, isNotReady} from './frm.js';
import {staticLayers, liveLayers} from './geometry.js';
import {sameFloor} from './levels.js';
import {areasOf, stockList, phasesOf, StorageWatch} from './areas.js';
import {cleanPlans, comparePlans, parseSft} from './sftplan.js';
import {resourcesOf, checkNeeds, whereItem} from './resources.js';
import {demoProgression, shapeProgression} from './progression.js';
import {demoInventory, shapeInventory} from './inventory.js';
import {analyzeFluids, demoFluids} from './fluids.js';
import {USER_DIR, saveSetting} from './config.js';
import {ALERT_DEFAULTS, cleanAlertSettings} from './alerts.js';
import {HISTORY_DEFAULTS, cleanHistorySettings} from './history.js';
import {stationsOf} from './vehicles.js';
import {OVERLAY_DEFAULTS, cleanOverlaySettings} from './overlay.js';
import {FORECAST_DEFAULTS, cleanForecastSettings, forecastOf} from './forecast.js';
import {BACKUP_DEFAULTS, cleanBackupSettings} from './backups.js';
import {RepairRefused} from './repairservice.js';
import {UPDATE_DEFAULTS, cleanUpdateSettings} from './updater.js';
import {Doctor} from './doctor.js';
import {markPower} from './powercause.js';
import {analyze, formatSummary, healthOf} from './analysis.js';
import {RecipeBook} from './recipes.js';
import {IconStore} from './icons.js';
import {frmFromSave} from './savesource.js';
import {saveFiles} from './save.js';
import {boardEvent} from './board.js';
import {MAX_BODY_BYTES} from './boardlimits.js';
import {AreaIds, knownFromLive} from './areaids.js';
import {clearLastStates, loadLastState, loadStaticCache, loadWorldState, saveLastState, saveStaticCache} from './laststate.js';
import {WorldViews, worldRoutes} from './worldviews.js';
import {gameLauncher, gameRunning, launchGame, quitGame} from './game.js';
import {sharedId} from './friendworld.js';
import {serverRoutes} from './serverwatch.js';
import {ShareGate} from './share.js';
import {ShareHub} from './sharehub.js';
import {pluginRoutes} from './plugins/routes.js';
import {cloudflaredRoutes} from './cloudflared.js';

const VERSION = (() => {
    try {
        return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
    } catch {
        return null;
    }
})();
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
export const STATIC_ENDPOINTS = [
    'getBelts', 'getPipes', 'getTrainRails', 'getHypertube',
    'getCables', 'getPowerPoles', 'getResourceNode', 'getHyperEntrance',
    'getPowerSlug', 'getArtifacts', 'getDropPod',
];
// What a page asks for by itself: it is told when one changed (the `changed` event).
const PAGE_ENDPOINTS = ['getFluids', 'getCentralStorage', 'getPlayer', 'getProgression'];
// source.fetch puts an answer that is one object in a list (src/source.js): these pages want the object itself.
const one = (data) => Array.isArray(data) ? data[0] : data;
// Map data only FRM has (a save lists none of it): kept per world for when the game is off.
const STATIC_KEPT = ['getResourceNode', 'getPowerSlug', 'getArtifacts', 'getDropPod'];
// After Play, the launcher may update the game before it starts: the button shows Starting for up to this long.
const STARTING_MS = 15 * 60 * 1000;
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.gif': 'image/gif',
    '.glb': 'model/gltf-binary',
    '.json': 'application/json; charset=utf-8',
};
// Flat file names only (no slashes, so no path traversal): page scripts, optional world map and the machine
// models you exported from your own game (assets/models, in %APPDATA%\Satiscope; never shipped).
const ASSET = /^\/(?:[\w-]+\.(?:js|css)|assets\/[\w-]+\.jpg|assets\/res\/[\w-]+\.png|assets\/models\/(?:[\w-]+\.glb|index\.json))$/;
// Bundle files of the new app (public/app/assets): one flat name each, hashed by the build.
const APP_ASSET = /^\/app\/assets\/[\w.-]+\.(?:js|css|woff2?|svg|gif)$/;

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
                    staticLiveMs = 30 * 1000, // how often changed map lines reload while the mod reports changes
                    staticRetryMs = 2000, // initial retry delay for map layers that answer HTTP 503 / "not ready"
                    staticRetryMaxMs = 30 * 1000,
                    changedMs = 1000, // how often pages are told what changed
                    fetchFn = fetchEndpoint,
                    loadWires = null, // async () => ({ file, time, wires }): which power lines the newest save wires together
                    loadSave = null, // async () => ({ static, live, file, time }) when the game is not running
                    maxFeed = 30,
                    areaOpts = {}, // Work layer options (companion.config.json "areas")
                    areaEdits = {}, // your area names and boxes per world (settings key areaEdits, POST /api/areas/edit)
                    floorNames = {}, // your floor names per world (settings key floorNames, POST /api/floors/name)
                    alertEngine = null, // AlertEngine whose options the settings panel reads and changes
                    settingsFile = null, // where changed settings are saved; null = only until the companion stops
                    history = null, // HistoryStore behind /api/history (null: those endpoints answer 503)
                    overlay = {}, // minimap overlay options (src/overlay.js)
                    forecast = {}, // forecast thresholds (src/forecast.js FORECAST_DEFAULTS)
                    updater = null, // Updater (src/updater.js): /api/update and the updates settings; null under --demo
                    announcements = null, // Announcements (src/announcements.js): /api/announcements; null under --demo
                    backups = null, // SaveBackups (or DemoBackups under --demo): /api/backups and the backups settings
                    repair = null, // SaveRepair (src/repairservice.js): /api/repair; null = not available
                    gameWatch = false, // look for the game process while FRM is unreachable (the Play Satisfactory button); off for tests and --demo
                    cacheFile = null, // last-state file (src/laststate.js); null = no caching (demo, tests)
                    mode = 'live', // 'live' or 'demo': reported in /api/status so the app can refuse a companion of the wrong kind
                    onStop = null, // POST /api/stop calls it (the desktop app closes a companion of the wrong kind); null = 404
                    doctor = {}, // factory doctor options (src/doctor.js DOCTOR_DEFAULTS); --demo shows diagnoses at once
                    source = null, // FrmSource (src/source.js): per-endpoint health for status.sources
                    icons = null, // IconStore (src/icons.js); core.js builds the real one
                    flow = null, // FlowRunner (src/flowrun.js), or { get } under --demo: the factory simulator behind /api/flow
                    suggest = null, // the same for /api/suggest (src/flowsuggest.js): { poll }
                    recipes = null, // RecipeBook (src/recipes.js): rates for pages shown from a save; learns from live data
                    worlds = null, // { store: WorldStore, list(dir), build?(name) } (src/worlds.js); null = no world switching
                    saveDir = null, // the save folder, for listing worlds; loadSave gets { files } for one world
                    players = null, // PlayerWatch (src/players.js), so a deleted world's play times go too
                    dedicated = null, // ServerWatch (src/serverwatch.js): the Server page and /api/server
                    board = null, // BoardStore (src/board.js): the Work data on the host, GET/POST /api/board
                    share = null, // { file, opts, saveOptions, tunnel, board }: sharing with friends (src/share.js); null = not available
                    friendFactories = null, // FriendFactories (src/friendfactories.js): factories friends share with you
                    cloudflared = null, // CloudflaredInstaller (src/cloudflared.js): /api/system/cloudflared; null = not available
                    plugins = null, // PluginHost (src/plugins/host.js): /api/plugins, /plugins/..., alert delivery; null = no plugins
                } = {}) {
        this.plugins = plugins;
        this.announcements = announcements;
        this.repair = repair;
        this.players = players;
        this.cloudflared = cloudflared;
        this.flow = flow;
        this.suggest = suggest;
        Object.assign(this, {
            source,
            mode,
            onStop,
            gameWatch,
            cacheFile,
            port,
            frmHost,
            staticTtlMs,
            fetchFn,
            loadSave,
            loadWires,
            maxFeed,
            areaOpts,
            areaEdits: areaEdits && typeof areaEdits === 'object' ? areaEdits : {},
            floorNames: floorNames && typeof floorNames === 'object' ? floorNames : {},
            alertEngine,
            settingsFile,
            history,
            backups,
            updater
        });
        updater?.setOnChange?.(() => this.broadcast('update', updater.info()));
        this.forecastOpts = {...FORECAST_DEFAULTS, ...forecast};
        this.overlayOpts = {...OVERLAY_DEFAULTS, ...overlay};
        this.summary = null; // newest Summary (analysis.analyze), for the forecast's live battery flow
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
        this.staticRaw = {}; // endpoint -> its last good answer for this world
        this.staticGen = 0; // goes up with the world: a load that started before it is thrown away
        this.save = null; // { file, time } when layers come from a save
        this.cached = null; // { time, world } when the live layers are the last known state from a previous run
        this.cacheWrittenAt = 0;
        this.memoryWorld = null; // the world whose saved watch state was taken over
        this.playedWorld = null; // the world the running game last reported
        this.keptStatic = null; // the raw map data last written to disk
        this.onCacheCleared = null; // core.js resets its own watches
        this.areaIds = new AreaIds({
            dir: cacheFile ? path.join(path.dirname(cacheFile), 'area-ids') : null,
            // First run with lasting ids: keep the ones the last known state was shown with.
            seed: (world) => (cacheFile ? knownFromLive(loadWorldState(cacheFile, world)?.live) : null),
        });
        this.game = null; // { running, launcher, starting } while the game watch is on
        this.changedNames = new Set(); // endpoints pages have not been told about yet (endpointsChanged)
        this.changedTimer = null;
        this.changedAt = 0;
        this.changedMs = changedMs;
        this.modGen = {fluids: 0, inventory: 0, progression: 0}; // bumped when invalidated so an in-flight read never caches stale data
        this.linesTimer = null;
        this.staticLiveMs = staticLiveMs;
        this.staticRetryMs = staticRetryMs;
        this.staticRetryMaxMs = staticRetryMaxMs;
        this.staticNotReady = new Set(); // map layers that answered HTTP 503 / "not ready" after loading a world
        this.staticRetryTimer = null;
        this.staticRetryDue = 0;
        this.staticRetryDelayMs = staticRetryMs;
        this.closed = false;
        this.launchedAt = 0; // Play was pressed: the launcher may first update the game, so wait up to STARTING_MS for it
        this.launcher = undefined;
        this.clients = new Map(); // SSE response -> Set of wanted events (null = all)
        this.storageWatch = new StorageWatch();
        this.doctorOpts = doctor;
        this.doctor = new Doctor(doctor);
        this.recipes = recipes ?? new RecipeBook();
        // Game item icons: cached in USER_DIR/assets/icons (wiki on-demand, FRM Icons folder fallback). None under --demo and in tests.
        this.icons = icons ?? new IconStore({cacheDir: null});
        this.icons.recipes = this.recipes;
        this.saveDir = saveDir;
        this.dedicated = dedicated;
        this.areaCtx = null;
        this.friendFactories = friendFactories; // src/friendfactories.js
        this.worlds = worlds ? new WorldViews(this, worlds) : null;
        this.board = board;
        this.held = null; // {live, health}: the last sure state, while a poll could belong to another world (friends get this one)
        this.staticOf = null; // {layers, world}: the layers of which the world is certain, for friends
        this.share = share ? new (worlds ? ShareHub : ShareGate)({host: this, version: VERSION, board, ...share}) : null;
    }

    // --- state updates from index.js ---
    setOnline(online) {
        // Back online (or online for the first time): reload the layers from FRM now, so the map's next fetch is instant.
        // Layers that came from a save are replaced right away; FRM layers are kept until they expire.
        if (online && !this.online) {
            if (this.staticFromSave) this.staticAt = 0;
            this.warm();
        }
        if (this.online && !online && !this.cached) this.#writeCache(Date.now(), true); // the game just closed: keep the very last poll
        this.online = online;
        if (!online) {
            this.playedWorld = null;
            this.#clearStaticRetry();
            this.#dropModCaches();
        }
        this.worlds?.changed();
        this.broadcast('status', this.status());
    }

    setGameRunning(running) {
        if (running) this.launchedAt = 0;
        const starting = !running && !!this.launchedAt && Date.now() - this.launchedAt < STARTING_MS;
        if (!starting) this.launchedAt = 0;
        if (this.game && this.game.running === running && !!this.game.starting === starting) return;
        this.worlds?.gameRunning(running, this.game?.running);
        this.game = {running, launcher: this.launcher?.kind ?? null, starting};
        this.broadcast('status', this.status());
    }

    /** Load the last known state from the previous run, so the app has something to show before (or without) the game. */
    loadCached() {
        if (this.cacheFile === null || this.live) return;
        const c = loadLastState(this.cacheFile);
        if (c) this.#useState(c);
    }

    /** A saved state as the factory to show: { live, health, summaryText, areaCtx, save, cached }. */
    stateBundle(c) {
        const live = c.live;
        this.recipes.learnLayers(live); // rates the save cannot give (modded recipes, extractors on their nodes)
        // A state saved before floors existed: work them out from the data in hand (no elevator names until the game answers).
        if (live.factories && live.areas?.some((a) => !a.levels)) {
            try {
                const fresh = new Map(this.areasFor(live, {}, c.world).map((a) => [a.id, a.levels]));
                for (const a of live.areas) a.levels ??= fresh.get(a.id) || [];
            } catch { /* keep the cached areas */ }
        }
        live.world = c.world ?? null;
        return {
            live,
            health: c.health ? {...c.health, paused: false} : null,
            summaryText: c.summaryText || '',
            areaCtx: null,
            save: null,
            cached: {time: c.time, world: c.world ?? null},
        };
    }

    #useState(c) {
        this.held = null;
        Object.assign(this, this.stateBundle(c));
    }

    #writeCache(now, force = false) {
        if (this.cacheFile === null || !this.live || this.halfPoll || this.held || (!force && now - this.cacheWrittenAt < 20000)) return;
        this.cacheWrittenAt = now;
        const state = {
            time: now,
            world: this.health?.world ?? null,
            live: {...this.live, plugins: undefined}, // a plugin may be off or gone at the next start
            health: this.health,
            summaryText: this.summaryText,
            memory: {doctor: this.doctor.memory(now), storage: this.storageWatch.memory(), ...this.watchMemory}
        };
        saveLastState(state, this.cacheFile).catch(() => {
        }); // a failed write only means a staler cache
    }

    /** What was saved about one world's watches, to carry on after a restart. */
    memoryOf(world) {
        return (this.cacheFile && world && loadWorldState(this.cacheFile, world)?.memory) || null;
    }

    /** A save shown while the game is off has no doctor or Sink figures: add the last ones seen of that world. */
    carry(bundle, last = this.cacheFile && loadWorldState(this.cacheFile, bundle.live.world ?? '')) {
        const {doctor, sink} = last?.live ?? {};
        if (doctor) bundle.live.doctor = {...doctor, paused: true, asOf: doctor.asOf ?? last.time};
        if (sink) bundle.live.sink = {...sink, asOf: sink.asOf ?? last.time};
        return bundle;
    }

    #keepStatic() {
        const raw = this.staticRaw;
        if (!this.cacheFile || !this.online || !this.playedWorld || this.staticFromSave || raw === this.keptStatic) return;
        this.keptStatic = raw;
        const old = loadStaticCache(this.cacheFile, this.playedWorld) ?? {};
        // An empty answer (a world still loading) keeps what was there.
        const kept = Object.fromEntries(STATIC_KEPT.map((e) => [e, raw[e]?.length ? raw[e] : old[e]]).filter(([, v]) => v));
        if (!Object.keys(kept).length) return;
        saveStaticCache(this.cacheFile, this.playedWorld, kept).catch(() => {
        });
    }

    /** Layers from a save, with the world's cached resource nodes and collectibles. A copy: the parsed save is reused. */
    withCachedStatic(layers, world) {
        const raw = this.cacheFile && world ? loadStaticCache(this.cacheFile, world) : null;
        if (!raw) return layers;
        const cached = staticLayers(raw);
        const out = {...layers};
        for (const k of ['resourceNodes', 'collectibles']) if (!out[k]?.length) out[k] = cached[k];
        return out;
    }

    /** Settings > Cache: forget the saved game data, on disk and in memory. */
    async clearCache() {
        if (!this.cacheFile) return;
        await clearLastStates(this.cacheFile);
        this.doctor = new Doctor(this.doctorOpts);
        this.storageWatch = new StorageWatch();
        this.watchMemory = {};
        this.onCacheCleared?.();
        this.static = null;
        this.staticAt = 0;
        this.staticRaw = {};
        this.staticGen++;
        this.#clearStaticRetry();
        this.staticOf = null;
        this.staticJsonOf = null;
        this.keptStatic = null;
        this.cacheWrittenAt = 0;
        this.#dropModCaches();
        this.saveProgression = null;
        this.saveInventory = null;
        this.saveFluids = null;
        if (this.live?.sink) delete this.live.sink.asOf;
        if (!this.online) {
            Object.assign(this, {live: null, health: null, summaryText: '', cached: null, save: null, areaCtx: null});
        }
        await this.refreshStatic().catch(() => {}); // game off: this reads the newest save again
        if (this.worlds) {
            this.worlds.view = null;
            await this.worlds.sync().catch(() => {});
            await this.share?.check?.({all: true});
        }
        this.broadcast('status', this.status());
    }

    // Area options with your edits for one world (names and boxes you set on the area card).
    areaOptsFor(world) {
        const w = world || 'default';
        return {...this.areaOpts, edits: this.areaEdits[w] || [], floorNames: this.floorNames[w] || []};
    }

    /** The areas of one world, with ids that stay the same as factories grow (src/areaids.js). */
    areasFor(live, ctx, world) {
        const keep = !!live.factories?.length; // a poll without its machines must not teach it anything
        const idsFor = world ? (areas) => this.areaIds.assign(world, areas, {keep}) : undefined;
        return areasOf(live, ctx, {...this.areaOptsFor(world), idsFor});
    }

    /** What pages see: the world you picked while another is followed, else this server's own state. */
    get shown() {
        return this.worlds?.view ?? this;
    }

    /** Your area edits or floor names changed: work the areas out again from the data in hand and tell open pages. */
    #recomputeAreas() {
        for (const s of new Set([this, this.shown, ...(this.share?.views?.() ?? [])])) {
            if (!s.live?.factories || s.friend) continue; // a friend's areas are worked out by their companion
            s.live.areas = this.areasFor(s.live, s.areaCtx || {}, s.health?.world);
            s.live.stock = stockList(s.live.areas, this.areaOpts);
        }
        this.broadcastLive();
    }

    broadcastLive() {
        if (this.shown.live) this.toPages('live', this.shown.live); // friends poll it, and only the followed world's
    }

    // POST /api/areas/edit { x, y, name?, box?, reset? } in cm: x, y is where the area sits (its centre, or the anchor
    // of an earlier edit, which this replaces). name: your name (empty = the made-up one); box: [x0, y0, x1, y1].
    async #postAreaEdit(req, res) {
        if (!this.#writeAllowed(req)) return json(res, {error: 'Not allowed'}, 403);
        if (this.shown.friend) return json(res, {error: 'Only the host can change this'}, 409);
        const b = await this.#readJson(req, res);
        if (!b) return;
        const x = Number(b.x), y = Number(b.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return json(res, {error: 'x and y are needed'}, 400);
        const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : '';
        let box = null;
        if (b.box != null) {
            if (!Array.isArray(b.box) || b.box.length !== 4 || !b.box.every(Number.isFinite)) return json(res, {error: 'box must be [x0, y0, x1, y1]'}, 400);
            box = [Math.min(b.box[0], b.box[2]), Math.min(b.box[1], b.box[3]), Math.max(b.box[0], b.box[2]), Math.max(b.box[1], b.box[3])].map(Math.round);
        }
        const world = this.shown.health?.world || 'default';
        const list = (this.areaEdits[world] || []).filter((e) => Math.hypot(e.x - x, e.y - y) > 100); // same anchor: replaced
        const prev = (this.areaEdits[world] || []).find((e) => Math.hypot(e.x - x, e.y - y) <= 100);
        if (!b.reset) {
            const e = {x: Math.round(x), y: Math.round(y)};
            const n = 'name' in b ? name : prev?.name;
            const bx = 'box' in b ? box : prev?.box;
            if (n) e.name = n;
            if (bx) e.box = bx;
            if (e.name || e.box) list.push(e);
        }
        this.areaEdits = {...this.areaEdits, [world]: list};
        if (this.settingsFile) {
            try {
                saveSetting(this.settingsFile, 'areaEdits', this.areaEdits);
            } catch (e) {
                return json(res, {error: `Could not save: ${e.message}`}, 500);
            }
        }
        this.#recomputeAreas();
        return json(res, {edits: list});
    }

    /** An FRM endpoint was quarantined or released: tell open pages. */
    sourcesChanged() {
        this.broadcast('status', this.status());
    }

    #dropModCaches() {
        this.modGen.fluids++;
        this.modGen.inventory++;
        this.modGen.progression++;
        this.modProgression = null;
        this.modInventory = null;
        this.modFluids = null;
        this.fluidsResult = null;
    }

    /** Active live data source changed: drop cached raw static layers and mod page caches so two sources never mix. */
    sourceChanged() {
        this.staticRaw = {};
        this.staticGen++;
        this.#clearStaticRetry();
        this.#dropModCaches();
        this.broadcast('status', this.status());
    }

    setSummary(summary) {
        this.summary = summary;
    }

    /** Another world (`now`) is being played: what was built up about the previous one does not apply. */
    worldChanged(now = null) {
        this.storageWatch = new StorageWatch();
        this.doctor = new Doctor(this.doctorOpts);
        this.alerts = this.alerts.filter((a) => now && a.world === now); // the poll that brought it may have raised some
        this.feed = [];
        this.static = null;
        this.staticOf = null;
        this.staticAt = 0;
        this.staticRaw = {};
        this.staticGen++;
        this.#clearStaticRetry();
        this.memoryWorld = null;
        this.playedWorld = null;
        this.#dropModCaches();
        this.saveProgression = null;
        this.saveInventory = null;
        this.saveFluids = null;
    }

    updateSnapshot(snapshot, summaryText, health = null, extra = {}) {
        const before = this.health?.world;
        if (before && health?.world && before !== health.world) {
            this.share?.leaving?.(before);
            this.worldChanged(health.world);
            this.worlds?.switched(before);
        }
        // A poll that names no world, or the first one after a change, may hold two worlds: friends keep the state from before
        // it and nothing of it is kept on disk (extra.sure, from core.js).
        const sure = extra.sure !== false;
        this.held = sure ? null : this.held ?? {live: this.live, health: this.health};
        this.summaryText = summaryText;
        this.health = health;
        // A poll without one of these looks like an empty factory: shown, but never kept as the last known state.
        this.halfPoll = ['getFactory', 'getStorageInv', 'getTrains'].some((e) => snapshot.errors?.[e] && !snapshot.data?.[e]);
        // Carry on where the last run stopped: taken before this poll's own state overwrites the file.
        const polled = health?.world ?? null;
        if (polled && !this.halfPoll && polled !== this.memoryWorld) {
            this.memoryWorld = polled;
            const m = this.memoryOf(polled);
            this.doctor.restore(m?.doctor);
            this.storageWatch.restore(m?.storage);
        }
        this.playedWorld = polled ?? this.playedWorld;
        this.watchMemory = extra.memory ?? {};
        this.live = liveLayers(snapshot.data);
        this.live.vehicles = extra.vehicles ?? [];
        Object.assign(this.live, stationsOf(snapshot.data));
        this.live.sink = extra.sink ?? null;
        // --demo only: what the 40 recorded machines leave out
        if (extra.lines) Object.assign(this.live, {lines: extra.lines, fullLines: extra.fullLines});
        this.live.players = this.live.players.map((p) => ({...p, ...extra.players?.[p.name]}));
        this.live.plugins = extra.plugins ?? {heard: [], problems: []}; // what plugins add to the problem list
        this.recipes.learn(snapshot.data?.getFactory);
        this.recipes.learnLayers(this.live);
        // Storage use needs history: the watch remembers when each storage last changed (paused time excluded).
        const now = snapshot.time ?? Date.now();
        const use = this.storageWatch.update(snapshot.data?.getStorageInv, now, {paused: !!health?.paused});
        for (const st of this.live.storage) Object.assign(st, use.get(st.id) || {});
        this.live.storageWatchMin = this.storageWatch.watchedMin(now);
        this.live.world = health?.world ?? null;
        this.areaCtx = {
            circuits: snapshot.data?.getPower,
            switches: snapshot.data?.getSwitches,
            elevators: snapshot.data?.getElevators,
        };
        this.live.areas = this.areasFor(this.live, this.areaCtx, this.health?.world);
        this.live.stock = stockList(this.live.areas, this.areaOpts);
        this.live.phases = phasesOf(this.areaOpts);
        // Factory doctor: rule-based diagnoses of slow lines and generators (src/doctor.js), held while paused.
        this.live.doctor = this.doctor.update(snapshot.data, this.live.areas, {paused: !!health?.paused, now});
        this.save = null;
        this.cached = null;
        this.#writeCache(now);
        if (sure) this.#confirmStatic(now);
        this.worlds?.seen(this.health?.world);
        this.broadcast('status', this.status());
        if (!this.worlds?.view) this.broadcast('live', this.live);
        if (this.share?.on) this.warm(); // friends never start a load themselves, and no page of the host may be open
    }

    // Layers from FRM may have been read just after another world was loaded. Only a poll that began later tells whose they are.
    #confirmStatic(at) {
        if (!this.static || this.staticFromSave || at < this.staticAt) return;
        this.#keepStatic();
        if (this.staticOf?.layers === this.static) return;
        this.staticOf = {layers: this.static, world: this.health?.world ?? null};
        this.share?.onEvent('static', {at: this.staticAt});
    }

    /**
     * What moves, between two polls (our mod, src/poller.js 'move'): positions of the trains, players and vehicles
     * already known are brought up to date, and the pages of this PC get them as a small `move` event. Anything new
     * or gone waits for the next snapshot.
     */
    moved(data, vehicles) {
        const live = this.live;
        if (!live || this.held || live.world !== this.health?.world) return;
        const fresh = liveLayers({getTrains: data.getTrains, getPlayer: data.getPlayer});
        const patch = (old = [], list, key, fields) => {
            const by = new Map(list.map((x) => [x[key], x]));
            return old.map((o) => {
                const f = by.get(o[key]);
                return f ? {...o, ...Object.fromEntries(fields.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]))} : o;
            });
        };
        const patchPlayers = (old = [], list, fields) => {
            const byId = new Map();
            const byName = new Map();
            for (const x of list) {
                if (x.id) byId.set(x.id, x);
                if (x.name) byName.set(x.name, x);
            }
            return old.map((o) => {
                const f = o.id && byId.size ? byId.get(o.id) : byName.get(o.name);
                return f ? {...o, ...Object.fromEntries(fields.filter((k) => f[k] !== undefined).map((k) => [k, f[k]]))} : o;
            });
        };
        const next = {
            trains: patch(live.trains, fresh.trains, 'id', ['x', 'y', 'z', 'to', 'speed', 'derailed', 'docked', 'manual']),
            players: patchPlayers(live.players, fresh.players, ['x', 'y', 'z', 'online', 'hp', 'rot', 'dead', 'speed']),
            vehicles: patch(live.vehicles, vehicles, 'id', ['x', 'y', 'speed', 'state', 'stuckSec', 'docking', 'flying']),
        };
        if (['trains', 'players', 'vehicles'].every((k) => JSON.stringify(next[k]) === JSON.stringify(live[k] ?? []))) return;
        this.live = {...live, ...next}; // a new object: cached answers are kept per object
        if (this.worlds?.view || !this.listening('move')) return;
        const pick = (list, keys) => list.map((o) => Object.fromEntries(keys.map((k) => [k, o[k]])));
        this.toPages('move', {
            trains: pick(next.trains, ['id', 'x', 'y', 'to', 'speed', 'derailed', 'docked']),
            players: pick(next.players, ['id', 'name', 'x', 'y', 'online', 'rot', 'dead']),
            vehicles: pick(next.vehicles, ['id', 'x', 'y', 'speed', 'state', 'stuckSec']),
        });
    }

    /**
     * Endpoints the mod reports as changed. What a page asks for by itself (fluids, inventory, progression) is read
     * again on its next request, and open pages are told at most once a second. Changed map lines reload, at most
     * every `staticLiveMs`.
     */
    endpointsChanged(endpoints) {
        if (endpoints.includes('getFluids')) {
            this.modGen.fluids++;
            if (this.modFluids) this.modFluids.at = 0;
        }
        if (endpoints.includes('getPlayer') || endpoints.includes('getCentralStorage')) {
            this.modGen.inventory++;
            if (this.modInventory) this.modInventory.at = 0;
        }
        if (endpoints.includes('getProgression')) {
            this.modGen.progression++;
            if (this.modProgression) this.modProgression.at = 0;
        }
        for (const e of endpoints) if (PAGE_ENDPOINTS.includes(e)) this.changedNames.add(e);
        if (this.changedNames.size && !this.changedTimer) {
            this.changedTimer = setTimeout(() => {
                this.changedTimer = null;
                this.toPages('changed', {endpoints: [...this.changedNames]});
                this.changedNames.clear();
            }, Math.max(0, this.changedAt + this.changedMs - Date.now()));
            this.changedTimer.unref?.();
            this.changedAt = Math.max(Date.now(), this.changedAt + this.changedMs);
        }
        if (endpoints.some((e) => this.staticNotReady.has(e))) this.#scheduleStaticRetry(Math.min(250, this.staticRetryMs), true);
        if (endpoints.some((e) => STATIC_ENDPOINTS.includes(e) && !this.staticNotReady.has(e))) this.#linesChanged();
    }

    #clearStaticRetry() {
        this.staticNotReady.clear();
        clearTimeout(this.staticRetryTimer);
        this.staticRetryTimer = null;
        this.staticRetryDue = 0;
        this.staticRetryDelayMs = this.staticRetryMs;
    }

    #scheduleStaticRetry(ms, shorten = false) {
        if (this.closed || !this.staticNotReady.size) return;
        const due = Date.now() + ms;
        if (this.staticRetryTimer) {
            if (!shorten || due >= this.staticRetryDue) return;
            clearTimeout(this.staticRetryTimer);
        }
        this.staticRetryDue = due;
        this.staticRetryTimer = setTimeout(() => {
            this.staticRetryTimer = null;
            this.staticRetryDue = 0;
            this.#retryStatic();
        }, ms);
        this.staticRetryTimer.unref?.();
    }

    #retryStatic() {
        if (this.closed || !this.staticNotReady.size) return;
        if (this.staticLoading) {
            this.staticLoading.catch(() => {}).then(() => this.#scheduleStaticRetry(this.staticRetryMs));
            return;
        }
        const only = [...this.staticNotReady];
        this.staticLoading = this.#loadStatic(only).finally(() => (this.staticLoading = null));
        this.staticLoading.catch(() => {});
    }

    #linesChanged() {
        if (this.linesTimer) return;
        this.linesTimer = setTimeout(() => {
            this.linesTimer = null;
            // A reload under way may have read the changed lines already: look again after it.
            if (this.staticLoading) return void this.staticLoading.catch(() => {}).then(() => this.#linesChanged());
            // Nothing to do without an open map or a friend: the next request finds the copy expired.
            if (!this.online || (!this.listening('static') && !this.share?.on)) this.staticAt = 0;
            else this.refreshStatic().catch(() => {});
        }, Math.max(0, this.staticAt + this.staticLiveMs - Date.now()));
        this.linesTimer.unref?.();
    }

    /** Plugins changed between polls. Only for a state that came from a poll: saves and stored states carry no plugin problems. */
    setPluginProblems(p) {
        if (!this.live?.plugins || JSON.stringify(this.live.plugins) === JSON.stringify(p)) return;
        this.live = {...this.live, plugins: p}; // a new object: cached answers are kept per object
        if (!this.worlds?.view) this.broadcast('live', this.live);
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
        // Tips are about the followed world: while another one is shown, only friends get them.
        if (this.worlds?.view) this.share?.onEvent('tips', items);
        else this.broadcast('tips', items);
    }

    // Alerts from AlertEngine: one SSE event per batch, so the app can group a burst into one toast.
    // world: the one they are about, when that is not the followed one yet. sure: false = the poll may hold two worlds.
    addAlerts(list, {world, sure = true} = {}) {
        if (!list?.length) return;
        this.worlds?.markAlerts(list, world ?? undefined);
        if (!sure) for (const a of list) a.unsure = true;
        this.share?.sendAlerts(list); // the host's Discord channel, if one is set
        this.alerts.push(...list);
        this.alerts.splice(0, Math.max(0, this.alerts.length - this.maxFeed));
        this.broadcast('alerts', list);
        this.plugins?.deliver(list);
    }

    /** Is the game process running? Only looked at while FRM is unreachable, every 10 s. */
    startGameWatch() {
        if (!this.gameWatch) return;
        this.launcher = gameLauncher();
        const look = async () => {
            if (this.online) {
                this.setGameRunning(true);
                return;
            }
            const running = await gameRunning();
            this.setGameRunning(running);
        };
        look();
        this.gameTimer = setInterval(look, 10000);
        this.gameTimer.unref?.();
    }

    /** How FRM data arrives: 'push' (WebSocket) or 'poll'. */
    setFeed(feed) {
        if (this.frmFeed === feed) return;
        this.frmFeed = feed;
        this.broadcast('status', this.status());
    }

    #activeSource() {
        if (this.worlds?.view) return this.shown.save ? 'save' : 'frm';
        if (this.online) return this.source?.current && this.source.current !== 'save' ? this.source.current : 'frm';
        return 'save';
    }

    status() {
        const s = this.shown;
        return {
            mode: this.mode,
            version: VERSION,
            feed: this.frmFeed ?? 'poll',
            source: this.#activeSource(),
            online: this.worlds?.view ? false : this.online,
            frmOnline: !!this.online, // FRM answers, whichever world is shown (the autostart watcher reads this)
            sources: this.source?.info() ?? [],
            summary: s.summaryText,
            health: s.health,
            save: s.save,
            last: s.cached,
            game: this.game,
            ...(this.worlds ? {world: this.worlds.status()} : {})
        };
    }

    // --- layers ---
    // Stale-while-revalidate: an expired copy is served at once while a fresh one loads behind it
    // (FRM takes about a second for all layers, a save parse longer). Only the very first load is waited for.
    async getStatic() {
        if (this.worlds?.view) return this.worlds.view.static;
        return this.getPlayedStatic();
    }

    async getPlayedStatic() {
        if (this.static && Date.now() - this.staticAt < this.staticTtlMs) return this.static;
        this.staticLoading ??= this.#loadStatic().finally(() => (this.staticLoading = null));
        if (this.static) {
            this.staticLoading.catch(() => {
            }); // a failed refresh keeps the last good copy
            return this.static;
        }
        return this.staticLoading;
    }

    /** Load the layers now, whatever their age (the map's Refresh button). Open maps get them via the `static` event. */
    async refreshStatic() {
        this.staticLoading ??= this.#loadStatic().finally(() => (this.staticLoading = null));
        await this.staticLoading;
        return {at: this.staticAt, fromSave: !!this.staticFromSave};
    }

    /** Start loading the layers in the background (at startup and when the game comes back). */
    warm() {
        this.getPlayedStatic().catch(() => {
        });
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

    async #loadStatic(only = null) {
        const gen = this.staticGen;
        const endpoints = only ?? STATIC_ENDPOINTS;
        const sourcesBefore = this.source ? JSON.stringify(this.source.info()) : null;
        let data = {};
        const notReady = new Set();
        let silent = 0; // in a row without an answer: FRM is gone or hangs, and waiting out the rest would hold up the poller
        for (const e of endpoints) {
            try {
                data[e] = await this.fetchFn(e, {host: this.frmHost, timeoutMs: 20000});
                silent = 0;
            } catch (err) {
                if (isNotReady(err)) notReady.add(e);
                silent = err?.kind === 'timeout' || err?.kind === 'offline' ? silent + 1 : 0;
            }
            if (gen !== this.staticGen) return this.#loadStatic(); // another world was loaded meanwhile
            if (silent < 2) continue;
            data = {};
            notReady.clear();
            break;
        }
        const notifySources = () => {
            if (this.source && JSON.stringify(this.source.info()) !== sourcesBefore) this.sourcesChanged();
        };
        if (only) {
            for (const e of endpoints) if (!notReady.has(e)) this.staticNotReady.delete(e);
            for (const e of notReady) this.staticNotReady.add(e);
        } else {
            this.staticNotReady = notReady;
        }
        if (this.staticNotReady.size) {
            if (!only || Object.keys(data).length > 0) this.staticRetryDelayMs = this.staticRetryMs;
            this.#scheduleStaticRetry(this.staticRetryDelayMs);
            this.staticRetryDelayMs = Math.min(this.staticRetryDelayMs * 2, this.staticRetryMaxMs);
        } else {
            this.#clearStaticRetry();
        }
        if (Object.keys(data).length) {
            this.staticRaw = {...this.staticRaw, ...data}; // one that failed this time keeps its last answer
            this.static = staticLayers(this.staticRaw);
            this.staticFromSave = false;
            this.staticAt = Date.now();
            this.#annotateWires(this.static);
            notifySources();
            this.broadcast('static', {at: this.staticAt}); // open maps fetch the new layers
            return this.static;
        }
        notifySources();
        if (only) return this.static; // a retry of not-ready layers that all answered 503 again keeps what is shown
        // Game not running: fall back to the newest save, if a loader is configured.
        if (this.loadSave) {
            let s = await this.loadSave();
            if (s?.progression) this.saveProgression = {data: s.progression, time: s.time ?? null};
            if (s?.inventory) this.saveInventory = {data: s.inventory, time: s.time ?? null};
            if (s?.fluids) this.saveFluids = {data: s.fluids, time: s.time ?? null};
            if (!this.online) s = await this.#offlineState(s);
            this.static = this.withCachedStatic(s.static, this.health?.world);
            this.staticRaw = {};
            this.staticFromSave = true;
            this.staticAt = Date.now();
            this.staticOf = {layers: this.static, world: s.header?.sessionName?.trim() || null};
            this.#annotateWires(this.static); // the save's own wiring: without it power networks join by distance only
            this.broadcast('static', {at: this.staticAt});
            return this.static;
        }
        if (this.static) return this.static; // keep the last good copy
        throw new Error('FRM unreachable and no save fallback available');
    }

    // The game is away: show the newest world. Its last live state (states, speeds, power) beats its save unless the
    // save is clearly newer (one autosave interval with worlds, a minute without). Returns the save to draw layers from.
    async #offlineState(s) {
        const world = s.header?.sessionName?.trim() || null;
        const slack = this.worlds ? 600000 : 60000;
        const before = this.health?.world;
        const newer = (c) => c.time >= (s.time ?? 0) - slack;
        // The last played world was seen live after anything was saved: keep it, with its own save's layers if it has one.
        if (this.cached?.world && this.cached.world !== world && world && this.cached.time >= (s.time ?? 0)) {
            return (await this.worlds?.saveOf(this.cached.world)) ?? s;
        }
        if (this.cached && (this.cached.world === world || !world) && newer(this.cached)) return s;
        if (before && world && before !== world) this.share?.leaving?.(before);
        const own = this.worlds && this.cacheFile && world ? loadWorldState(this.cacheFile, world) : null;
        if (own && newer(own)) this.#useState(own);
        else if (this.save?.file !== s.file || this.save?.time !== s.time) Object.assign(this, this.carry(this.saveBundle(s)), {held: null});
        else return s;
        if (before && before !== this.health?.world) {
            this.alerts = []; // about the world before
            this.feed = [];
            this.worlds?.switched(before);
        }
        this.broadcast('status', this.status());
        if (!this.worlds?.view) this.broadcast('live', this.live);
        return s;
    }

    // A save as a factory to show: the save answers the FRM endpoints (src/savesource.js) and the same pipeline as a
    // live poll turns them into layers, areas, floors and the item table. Tips, alerts, history and the doctor stay
    // live-only: a save is one moment, and its rates are estimates.
    saveBundle(s) {
        const data = frmFromSave(s, this.recipes);
        return this.dataBundle(data, s, {file: s.file, time: s.time, rates: this.recipes.source ? 'game' : 'learned'});
    }

    dataBundle(data, s, save, history = null) {
        markPower(data);
        const summary = analyze(history ?? [{time: s.time, durationMs: 0, data, errors: {}}]);
        const session = [].concat(data.getSessionInfo ?? [])[0]; // FRM answers a list here, a save one object
        const world = session?.SessionName?.trim() || null;
        const health = healthOf(summary, {world, paused: !!session?.IsPaused});
        const live = liveLayers(data);
        // With a history the data is live FRM data from the dedicated server, so nothing is left out.
        if (!history) {
            // A machine on no circuit has no power figures: leave them out rather than show 0 MW.
            for (const m of [...live.factories, ...live.extractors]) {
                if (m.circuit !== undefined) continue;
                delete m.mw;
                delete m.maxMw;
            }
            for (const t of live.trains) t.saved = true;
        }
        const areaCtx = {switches: data.getSwitches, elevators: data.getElevators};
        live.areas = this.areasFor(live, areaCtx, world);
        live.stock = stockList(live.areas, this.areaOpts);
        live.phases = phasesOf(this.areaOpts);
        live.world = world;
        return {live, health, summaryText: formatSummary(summary), areaCtx, save: history ? null : {...save, world}, cached: null};
    }

    // The save knows which power lines are wired together (FRM does not): lines it lists get `n` (network) and `s` (switch ends).
    // Lines it does not know yet (built since the last autosave) keep the distance rule until a save lists them.
    #applyWires(st) {
        const w = this.wireNets?.wires;
        if (!w || !st?.powerLines) return false;
        let any = false;
        for (const l of st.powerLines) {
            const e = w[l.id];
            if (e) {
                l.n = e.n;
                if (e.s) l.s = e.s;
                any = true;
            }
        }
        return any;
    }

    #annotateWires(st) {
        if (!this.loadWires) return;
        if (this.#applyWires(st)) {
            this.staticJsonOf = null;
        }
        if (this.wireLoading || Date.now() - (this.wireAt || 0) < 120000) return;
        this.wireLoading = this.loadWires().then((r) => {
            this.wireAt = Date.now();
            if (r && r.file !== this.wireNets?.file || r && r.time !== this.wireNets?.time) {
                this.wireNets = r;
                if (this.#applyWires(this.static)) {
                    this.staticJsonOf = null;
                    this.staticAt = Math.max(Date.now(), this.staticAt + 1);
                    this.broadcast('static', {at: this.staticAt});
                }
            }
        }).catch(() => {
            this.wireAt = Date.now();
        }).finally(() => (this.wireLoading = null));
    }

    // --- HTTP ---
    // Back on the followed world: open pages get the tips they missed. They skip ids they already have.
    resendTips() {
        this.#toClients('tips', this.feed);
    }

    broadcast(event, data) {
        this.#toClients(event, data);
        this.share?.onEvent(event, data); // friends get their own filtered stream
    }

    /** To the pages of this PC only, never to friends. */
    toPages(event, data) {
        this.#toClients(event, data);
    }

    /** Does a page listen to this event? The app's own listener asks for alerts and status only. */
    listening(event) {
        return [...this.clients.values()].some((only) => !only || only.has(event));
    }

    #toClients(event, data) {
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
            alerts: this.alertEngine ? {...this.alertEngine.opts} : null,
            history: this.history ? {...this.history.opts} : null,
            forecast: {...this.forecastOpts},
            overlay: {...this.overlayOpts},
            backups: this.backups ? {...this.backups.opts} : null,
            updates: this.updater ? {...this.updater.opts} : null,
            defaults: {
                alerts: {...ALERT_DEFAULTS},
                history: {...HISTORY_DEFAULTS},
                forecast: {...FORECAST_DEFAULTS},
                overlay: {...OVERLAY_DEFAULTS},
                backups: {...BACKUP_DEFAULTS},
                updates: {...UPDATE_DEFAULTS}
            },
            saved: !!this.settingsFile,
        };
    }

    // POST /api/floors/name { x, y, z, name } in cm: x, y, z is where the floor sits now (its centre and bottom, as listed
    // in live.areas[].levels). An empty name resets it to the elevator stop's name or "Floor n".
    async #postFloorName(req, res) {
        if (!this.#writeAllowed(req)) return json(res, {error: 'Not allowed'}, 403);
        if (this.shown.friend) return json(res, {error: 'Only the host can change this'}, 409);
        const b = await this.#readJson(req, res);
        if (!b) return;
        const x = Number(b.x), y = Number(b.y), z = Number(b.z);
        if (![x, y, z].every(Number.isFinite)) return json(res, {error: 'x, y and z are needed'}, 400);
        const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : '';
        const world = this.shown.health?.world || 'default';
        // The same floor (near in x, y and z) is replaced.
        const list = (this.floorNames[world] || []).filter((n) => !sameFloor(n, {x, y, z}));
        if (name) list.push({x: Math.round(x), y: Math.round(y), z: Math.round(z), name});
        this.floorNames = {...this.floorNames, [world]: list};
        if (this.settingsFile) {
            try {
                saveSetting(this.settingsFile, 'floorNames', this.floorNames);
            } catch (e) {
                return json(res, {error: `Could not save: ${e.message}`}, 500);
            }
        }
        this.#recomputeAreas();
        return json(res, {names: list});
    }

    // The request body as JSON (small bodies only); null after an error reply.
    async #readJson(req, res, max = 16384) {
        req.setEncoding('utf8'); // decoder keeps multi-byte characters whole across chunk borders
        let body = '';
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size <= max) body += chunk;
            else if (size > max * 4) break; // the rest is read and dropped up to here: an unread body cuts the connection before the answer
        }
        if (size > max) {
            json(res, {error: 'Too large'}, 413);
            return null;
        }
        try {
            const v = JSON.parse(body || '{}');
            if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Expected an object');
            return v;
        } catch (e) {
            json(res, {error: e.message}, 400);
            return null;
        }
    }

    // Body: { alerts?, history?, forecast?, backups? }. Everything is checked before anything is applied.
    async #postSettings(req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        const body = await this.#readJson(req, res);
        if (!body) return;
        if (!('alerts' in body) && !('history' in body) && !('forecast' in body) && !('overlay' in body) && !('backups' in body) && !('updates' in body)) return json(res, {error: 'Nothing to change: send alerts, history, forecast, overlay, backups and/or updates'}, 400);
        let alerts;
        let historyChange;
        let forecastChange;
        let overlayChange;
        let backups;
        let updates;
        try {
            if ('alerts' in body) alerts = cleanAlertSettings(body.alerts);
            if ('history' in body) {
                historyChange = cleanHistorySettings(body.history);
                if (body.history.deleteStored !== undefined && (body.history.deleteStored !== true || historyChange.enabled !== false)) throw new Error('deleteStored must be true and needs enabled false');
            }
            if ('forecast' in body) {
                forecastChange = cleanForecastSettings(body.forecast);
                const m = {...this.forecastOpts, ...forecastChange};
                if (m.warnMinutes > m.watchMinutes) throw new Error('warnMinutes must not be larger than watchMinutes');
            }
            if ('overlay' in body) overlayChange = cleanOverlaySettings(body.overlay);
            if ('backups' in body) backups = cleanBackupSettings(body.backups);
            if ('updates' in body) {
                updates = cleanUpdateSettings(body.updates);
                // Where installers come from is not changeable over HTTP (a plugin process can reach this port).
                if ('repo' in updates) throw new Error('updates.repo can only be set in the config file');
            }
        } catch (e) {
            return json(res, {error: e.message}, 400);
        }
        if (alerts && !this.alertEngine) return json(res, {error: 'No alerts in this companion'}, 409);
        if (historyChange && !this.history) return json(res, {error: 'No history in this companion'}, 409);
        if (backups && !this.backups) return json(res, {error: 'No backups in this companion'}, 409);
        if (updates && !this.updater) return json(res, {error: 'No updates in this companion'}, 409);
        const saves = [];
        if (alerts) {
            const next = {...this.alertEngine.opts, ...alerts};
            this.alertEngine.setOptions(next);
            // Saved as full blocks, so the file shows every option the panel offers.
            const {clearMin, ...keep} = next;
            saves.push(['alerts', keep]);
        }
        if (historyChange) {
            this.history.setOptions(historyChange);
            if (body.history.deleteStored) this.history.clear();
            saves.push(['history', {...this.history.opts}]);
        }
        if (forecastChange) {
            this.forecastOpts = {...this.forecastOpts, ...forecastChange};
            saves.push(['forecast', {...this.forecastOpts}]);
        }
        if (overlayChange) {
            this.overlayOpts = {...this.overlayOpts, ...overlayChange};
            saves.push(['overlay', {...this.overlayOpts}]);
            this.broadcast('settings', {overlay: {...this.overlayOpts}});
        }
        if (backups) {
            const next = {...this.backups.opts, ...backups};
            this.backups.setOptions(next);
            saves.push(['backups', next]);
        }
        if (updates) {
            this.updater.setOptions(updates);
            saves.push(['updates', {...this.updater.opts}]);
        }
        if (this.settingsFile) {
            try {
                for (const [key, value] of saves) saveSetting(this.settingsFile, key, value);
            } catch (e) {
                return json(res, {...this.settings(), error: `Applied, but not saved: ${e.message}`}, 500);
            }
        }
        return json(res, this.settings());
    }

    // GET /api/history?from&to&step&metrics: from/to are ms since epoch or ISO dates, step in seconds, metrics comma-separated.
    #getHistory(url, res) {
        if (!this.history) return json(res, {error: 'History is not available'}, 503);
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
            return json(res, this.history.query({
                world: this.worlds ? this.shown.health?.world : undefined,
                from: time('from'),
                to: time('to'),
                stepSeconds: step === null || step === '' ? undefined : Number(step),
                metrics
            }));
        } catch (e) {
            if (e instanceof RangeError) return json(res, {error: e.message}, 400);
            throw e;
        }
    }

    // GET /api/history/events and /api/history/trains: what happened and the train station visits of the shown world.
    #getLog(url, res, kind) {
        if (!this.history) return json(res, {error: 'History is not available'}, 503);
        const num = (k) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : undefined);
        const world = this.worlds ? this.shown.health?.world ?? undefined : undefined;
        try {
            return json(res, this.history[kind]({from: num('from'), to: num('to'), world}));
        } catch (e) {
            if (e instanceof RangeError) return json(res, {error: e.message}, 400);
            throw e;
        }
    }

    // GET /api/history/sessions?limit&gap&from: play sessions of the shown world, newest first (history.js sessions()).
    #getSessions(url, res) {
        if (!this.history) return json(res, {error: 'History is not available'}, 503);
        const q = url.searchParams;
        try {
            return json(res, this.history.sessions({
                world: this.worlds ? this.shown.health?.world : undefined,
                limit: q.get('limit') || undefined,
                gapSeconds: q.get('gap') || undefined,
                from: q.get('from') || undefined,
            }));
        } catch (e) {
            if (e instanceof RangeError) return json(res, {error: e.message}, 400);
            throw e;
        }
    }

    // GET /api/history/items?item&from&to&step: one item's made and used per minute (history.js itemSeries()).
    // GET /api/history/recap?from&to&compare: what changed since `from` (history.js recap()).
    #getHistoryMore(url, res, which) {
        if (!this.history) return json(res, {error: 'History is not available'}, 503);
        const q = url.searchParams;
        const num = (k) => (q.get(k) ? Number(q.get(k)) : undefined);
        const args = {world: this.worlds ? this.shown.health?.world : undefined, from: num('from'), to: num('to')};
        try {
            return json(res, which === 'items'
                ? this.history.itemSeries({...args, item: q.get('item'), stepSeconds: num('step')})
                : this.history.recap({...args, compare: q.get('compare') || undefined}));
        } catch (e) {
            if (e instanceof RangeError) return json(res, {error: e.message}, 400);
            throw e;
        }
    }

    // POST /api/plans/import { text }: the text of a Satisfactory Tools .sft export, or { plans }: the `source` of an
    // earlier answer. Reads nothing from disk and keeps nothing; answers { plans, source } with each target compared
    // with what the world on show makes (src/sftplan.js).
    async #postPlansImport(req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        const body = await this.#readJson(req, res, 2_100_000);
        if (!body) return;
        let plans;
        try {
            plans = body.plans === undefined ? parseSft(body.text) : cleanPlans(body.plans);
        } catch (e) {
            return json(res, {error: e.message}, 400);
        }
        const live = this.shown.live;
        const items = live?.factories ? resourcesOf(live, live.areas).items : [];
        return json(res, {plans: comparePlans(plans, items, this.recipes), source: plans, live: !!live?.factories});
    }

    /**
     * The save part behind the Progression, Inventory and Fluids pages ({ data, time } or null). While another world than
     * the followed one is picked it is that world's own save, never the followed world's.
     */
    #stored(kind) {
        const view = this.worlds?.view;
        if (!view) return {progression: this.saveProgression, inventory: this.saveInventory, fluids: this.saveFluids}[kind] ?? null;
        const data = view.stored?.[kind];
        return data ? {data, time: view.stored.time} : null;
    }

    // GET /api/fluids: analyzed pipe networks, problems, buffers, pumps and balance (src/fluids.js).
    // Walks the pipe graph once per new raw answer (cached by reference + areas), not per page view.
    async #getFluids(res) {
        if (this.mode === 'demo' && this.source?.current !== 'mod') {
            return json(res, demoFluids());
        }
        const live = this.shown.live;
        const areas = live?.areas ?? [];
        // Fluids only: the game's Docs file knows which; without it, names (packaged fluids are solid items).
        const balance = live?.factories
            ? resourcesOf(live, areas).items.filter((i) => this.recipes.isFluid(i.name)
                ?? (/Water|Oil|Fuel|Gas|Acid|Alumina|Residue/i.test(i.name) && !/^(Packaged|Solid|Empty)/i.test(i.name)))
            : [];
        if (this.source?.current === 'mod' && !this.worlds?.view) {
            const now = Date.now();
            if (!this.modFluids || now - this.modFluids.at > 5000) {
                const gen = this.modGen.fluids;
                try {
                    const data = await this.fetchFn('getFluids', {host: this.frmHost, timeoutMs: 8000});
                    this.modFluids = {at: this.modGen.fluids === gen ? Date.now() : 0, data: one(data)};
                    this.fluidsResult = null; // new answer: walk the graph once
                } catch {
                    if (!this.modFluids) return json(res, {error: 'Fluid data is not ready yet'}, 503);
                }
            }
            if (!this.fluidsResult || this.fluidsResult.source !== 'mod' || this.fluidsResult.ref !== this.modFluids.data
                || this.fluidsResult.areas !== areas || this.fluidsResult.items !== live?.items || this.fluidsResult.factories !== live?.factories
                || this.fluidsResult.extractors !== live?.extractors || this.fluidsResult.generators !== live?.generators) {
                this.fluidsResult = {
                    source: 'mod',
                    ref: this.modFluids.data,
                    areas,
                    items: live?.items,
                    factories: live?.factories,
                    extractors: live?.extractors,
                    generators: live?.generators,
                    value: analyzeFluids(this.modFluids.data, {source: 'mod', areas, balance, factories: live?.factories ?? []}),
                };
            }
            return json(res, this.fluidsResult.value);
        }
        const fluids = this.#stored('fluids');
        if (fluids?.data) {
            if (!this.fluidsResult || this.fluidsResult.source !== 'save' || this.fluidsResult.ref !== fluids.data
                || this.fluidsResult.areas !== areas || this.fluidsResult.items !== live?.items || this.fluidsResult.factories !== live?.factories
                || this.fluidsResult.extractors !== live?.extractors || this.fluidsResult.generators !== live?.generators) {
                this.fluidsResult = {
                    source: 'save',
                    ref: fluids.data,
                    areas,
                    items: live?.items,
                    factories: live?.factories,
                    extractors: live?.extractors,
                    generators: live?.generators,
                    value: analyzeFluids(fluids.data, {source: 'save', areas, balance, factories: live?.factories ?? [], book: this.recipes}),
                };
            }
            return json(res, this.fluidsResult.value);
        }
        return json(res, {error: 'No fluid data available yet'}, 503);
    }

    // GET /api/inventory: ordered player slots, equipment and Dimensional Depot (src/inventory.js).
    // Private to the host: never exposed on src/share.js.
    async #getInventory(res) {
        if (this.mode === 'demo' && this.source?.current !== 'mod') {
            return json(res, demoInventory());
        }
        if (this.source?.current === 'mod' && !this.worlds?.view) {
            const now = Date.now();
            if (!this.modInventory || now - this.modInventory.at > 2000) {
                const gen = this.modGen.inventory;
                try {
                    const [players, depot] = await Promise.all([
                        this.fetchFn('getPlayer', {host: this.frmHost, timeoutMs: 5000}),
                        this.fetchFn('getCentralStorage', {host: this.frmHost, timeoutMs: 5000}),
                    ]);
                    this.modInventory = {at: this.modGen.inventory === gen ? Date.now() : 0, players, depot: one(depot)};
                } catch {
                    if (!this.modInventory) return json(res, {error: 'Inventory data is not ready yet'}, 503);
                }
            }
            return json(res, shapeInventory(this.modInventory.players, this.modInventory.depot, {
                source: 'mod',
                lastSeen: this.players?.info?.(this.health?.world) ?? null,
            }));
        }
        const inventory = this.#stored('inventory');
        if (inventory?.data) {
            return json(res, shapeInventory(inventory.data.players, inventory.data.depot, {
                source: 'save',
                book: this.recipes,
                saveTime: inventory.time,
            }));
        }
        return json(res, {error: 'No inventory data available yet'}, 503);
    }

    // GET /api/progression: Space Elevator, HUB milestones, MAM, alternate recipes and collectibles (src/progression.js).
    // Mod-first when active (cached 5 s), else from the loaded save, else demo payload in --demo mode. Host-only.
    async #getProgression(res) {
        const live = this.shown.live;
        const rates = {};
        if (live?.factories) {
            for (const it of resourcesOf(live, live.areas).items) rates[it.name] = it.made;
        }
        if (this.mode === 'demo' && this.source?.current !== 'mod') {
            return json(res, demoProgression());
        }
        if (this.source?.current === 'mod' && !this.worlds?.view) {
            const now = Date.now();
            if (!this.modProgression || now - this.modProgression.at > 5000) {
                const gen = this.modGen.progression;
                try {
                    const data = await this.fetchFn('getProgression', {host: this.frmHost, timeoutMs: 5000});
                    this.modProgression = {at: this.modGen.progression === gen ? Date.now() : 0, data: one(data)};
                } catch {
                    if (!this.modProgression) return json(res, {error: 'Progression data is not ready yet'}, 503);
                }
            }
            return json(res, shapeProgression(this.modProgression.data, {source: 'mod', rates, recipeBook: this.recipes}));
        }
        const progression = this.#stored('progression');
        if (progression?.data) {
            return json(res, shapeProgression(progression.data, {
                source: 'save',
                book: this.recipes,
                rates: Object.keys(rates).length ? rates : null,
                saveTime: progression.time,
            }));
        }
        return json(res, {error: 'No progression data available yet'}, 503);
    }

    // GET /api/forecast: rule-based power and battery outlook from the last windowMin of history plus the live Summary.
    // GET /api/resources: flows and stock per item for the world, each area and floor. With `need=Name:amount` and/or
    // `rate=Name:perMin` (repeatable) and optional `area`, `floor`: the shortfall check (src/resources.js).
    #getResources(url, res) {
        const live = this.shown.live;
        if (!live?.factories) return json(res, {error: 'No live game data'}, 503);
        const q = url.searchParams;
        if (q.get('where')) return json(res, whereItem(live, live.areas, q.get('where')));
        const book = resourcesOf(live, live.areas);
        const parse = (key, field) => q.getAll(key).map((v) => {
            const i = v.lastIndexOf(':');
            return i > 0 ? {name: v.slice(0, i), [field]: Number(v.slice(i + 1))} : null;
        }).filter(Boolean);
        const needs = [...parse('need', 'amount'), ...parse('rate', 'perMin')];
        if (needs.length) return json(res, checkNeeds(book, {area: q.get('area'), floor: q.get('floor')}, needs));
        const area = q.get('area');
        if (!area) return json(res, book);
        const a = book.areas.find((x) => x.id === area);
        return a ? json(res, a) : json(res, {error: 'Unknown area'}, 404);
    }

    // GET /api/flow: the factory simulator's prediction for the newest save of the world on show (src/flowview.js). The first
    // answer for a save takes seconds. `have=<saved>`: { unchanged: true } while that save is still the newest.
    async #getFlow(url, res) {
        if (!this.flow) return json(res, {error: 'The simulator is not available'}, 503);
        const world = this.shown.health?.world ?? null;
        try {
            const files = await this.#worldSaves(world);
            const r = await this.flow.get(files, {world, book: this.recipes});
            if (Number(url.searchParams.get('have')) === r.saved) return json(res, {unchanged: true});
            return send(res, 200, 'application/json; charset=utf-8', r.json);
        } catch (e) {
            return json(res, {error: e.message}, 503);
        }
    }

    // GET /api/suggest: what to change, from the newest save of the world on show (src/flowsuggest.js). It takes up to a few
    // minutes, so the answer is { running: true } until it is done. `have=<saved>` as for /api/flow.
    async #getSuggest(url, res) {
        if (!this.suggest) return json(res, {error: 'The simulator is not available'}, 503);
        const world = this.shown.health?.world ?? null;
        try {
            const files = await this.#worldSaves(world);
            const r = await this.suggest.poll(files, {world, book: this.recipes, areas: this.shown.live?.areas ?? []});
            if (r.running) return json(res, {running: true});
            if (Number(url.searchParams.get('have')) === r.saved) return json(res, {unchanged: true});
            return send(res, 200, 'application/json; charset=utf-8', r.json);
        } catch (e) {
            return json(res, {error: e.message}, 503);
        }
    }

    async #worldSaves(world) {
        return this.worlds ? this.worlds.saves.find((w) => w.name === world)?.files ?? [] : saveFiles(this.saveDir ?? undefined);
    }

    /** What the friend's companion answers while their factory is shown: {status, body}, or null for the rest. */
    async #fromFriend(p, url) {
        const f = this.worlds.friend;
        if (!f) return null;
        if (p === '/api/history') return f.history(url.searchParams);
        if (p === '/api/history/info') return f.historyInfo();
        if (p === '/api/forecast') return f.forecast();
        if (p === '/api/refresh') return f.refresh().then((body) => ({status: 200, body}), (e) => ({status: 503, body: {error: e.message}}));
        // Not shared by the host (src/share.js ROUTES), and nothing of it is on this PC.
        if (p.startsWith('/api/history/') || ['/api/flow', '/api/suggest', '/api/progression', '/api/inventory', '/api/fluids'].includes(p)) return {status: 404, body: {error: 'Only the host can see this'}};
        return null;
    }

    #getForecast(res) {
        if (!this.history) return json(res, {error: 'History is not available'}, 503);
        const now = Date.now();
        if (this.worlds?.view) return json(res, {error: 'The forecast is for the world being played'}, 404);
        const data = this.history.query({from: now - this.forecastOpts.windowMin * 60000, to: now, world: this.worlds ? this.health?.world : undefined});
        return json(res, forecastOf({data, summary: this.summary, opts: this.forecastOpts, now}));
    }

    // GET /api/repair lists the saves; with ?save=<id> the players and HUB of one.
    async #getRepair(url, res) {
        if (!this.repair) return json(res, {error: 'Save repair is not available'}, 409);
        const id = url.searchParams.get('save');
        try {
            return json(res, id ? await this.repair.inspect(id) : await this.repair.list());
        } catch (e) {
            if (e instanceof RepairRefused) return json(res, {error: e.message}, 409);
            return json(res, {error: e.message}, 500);
        }
    }

    // POST /api/repair { save, player, action }: in a new copy, move that player to the HUB ('move', the default) or
    // remove them ('remove'). Never while the game runs.
    async #postRepair(req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        if (!this.repair) return json(res, {error: 'Save repair is not available'}, 409);
        const body = await this.#readJson(req, res);
        if (!body) return;
        if (this.mode !== 'demo' && (this.online || this.game?.running || (this.gameWatch && await gameRunning(true)))) {
            return json(res, {error: 'Close Satisfactory to repair a save'}, 409);
        }
        try {
            const action = body.action ?? 'move';
            if (action !== 'move' && action !== 'remove') return json(res, {error: 'Unknown repair'}, 400);
            return json(res, await this.repair[action](String(body.save ?? ''), String(body.player ?? '')));
        } catch (e) {
            if (e instanceof RepairRefused) return json(res, {error: e.message}, 409);
            return json(res, {error: e.message}, 500);
        }
    }

    // Back up the saves now (only those that changed since their newest copy). Same guard as the settings.
    async #postBackupNow(req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        if (!this.backups) return json(res, {error: 'No backups in this companion'}, 409);
        if (!(await this.#readJson(req, res))) return;
        const why = this.backups.problem();
        if (why) return json(res, {error: why}, 409);
        try {
            const r = await this.backups.run();
            if (r.skipped) return json(res, {error: r.skipped}, 409);
            return json(res, {...r, ...(await this.backups.info())});
        } catch (e) {
            return json(res, {error: `Backup failed: ${e.message}`}, 500);
        }
    }

    // Forget the saved game data (Settings > Cache). Same guard as the settings.
    async #postCacheClear(req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        if (!(await this.#readJson(req, res))) return;
        try {
            await this.clearCache();
            return json(res, {cleared: true});
        } catch (e) {
            return json(res, {error: `Could not clear the cache: ${e.message}`}, 500);
        }
    }

    // Restore one backup copy into the game's save folder. Same guard as settings; refused while the game runs.
    async #postBackupRestore(req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        if (!this.backups) return json(res, {error: 'No backups in this companion'}, 409);
        const body = await this.#readJson(req, res);
        if (!body) return;
        const why = this.backups.problem();
        if (why) return json(res, {error: why}, 409);
        const running = this.mode === 'demo'
            ? !!this.game?.running
            : (this.online || this.game?.running || (this.gameWatch && await gameRunning()));
        if (running) return json(res, {error: 'Close the game before restoring a backup'}, 409);
        try {
            const r = await this.backups.restore({save: body.save, file: body.file});
            return json(res, {...r, ...(await this.backups.info())});
        } catch (e) {
            if (e.message === 'Backup not found') return json(res, {error: e.message}, 404);
            if (/Close the game|No backups|No save|outside the save/.test(e.message)) return json(res, {error: e.message}, 409);
            if (/Specify|Invalid/.test(e.message)) return json(res, {error: e.message}, 400);
            return json(res, {error: `Restore failed: ${e.message}`}, 500);
        }
    }

    // GET/POST /api/board: the Work data on the host (src/board.js), for the host's own pages. Friends use the share port.
    async #boardRoute(req, res) {
        const shown = this.shown.health?.world || 'default';
        const answer = (r) => json(res, r.body, r.status);
        if (req.method === 'GET') {
            if (this.shown.friend) return answer(await this.worlds.friend?.getBoard() ?? {status: 503, body: {error: 'The board could not be read'}});
            try {
                return json(res, this.board.read(shown));
            } catch {
                return json(res, {error: 'The board could not be read'}, 503); // the page asks again
            }
        }
        if (req.method !== 'POST') return send(res, 405, 'text/plain', 'Method not allowed');
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        const b = await this.#readJson(req, res, MAX_BODY_BYTES);
        if (!b) return;
        // The page names the world its edit was made in: another one may be shown by the time it arrives.
        const world = typeof b.world === 'string' && b.world ? b.world : shown;
        if (sharedId(world)) {
            const f = this.worlds?.friend; // a friend's board: never one of this PC
            return f?.key === world ? answer(await f.postBoard(b)) : json(res, {error: 'This factory is not open any more. Your last change was not saved.'}, 409);
        }
        let r;
        try {
            r = this.board.write(world, b, {name: 'Host'});
        } catch {
            return json(res, {error: 'The board could not be saved'}, 503);
        }
        if (r.status === 200) {
            const event = boardEvent(world, r.body);
            this.#toClients('board', event);
            this.share?.onEvent('board', event); // to the friends of that world
        }
        return json(res, r.body, r.status);
    }

    // POST /api/update/check | install | token  (same guard as settings; token body: { token: string | null }).
    async #postUpdate(p, req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        const body = await this.#readJson(req, res);
        if (!body) return;
        if (!this.updater) return json(res, {error: 'Updates are not available'}, 503);
        try {
            if (p === '/api/update/check') return json(res, await this.updater.check());
            if (p === '/api/update/install') {
                await this.updater.install();
                return json(res, this.updater.info());
            }
            if (p === '/api/update/token') {
                this.updater.setToken(body.token ?? null);
                return json(res, this.updater.info());
            }
        } catch (e) {
            return json(res, {error: e.message}, 409);
        }
        return send(res, 404, 'text/plain', 'Not found');
    }

    // POST /api/announcements { close: id } or { enabled: bool } (same guard as settings).
    async #postAnnouncements(req, res) {
        if (!this.#writeAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        const body = await this.#readJson(req, res);
        if (!body) return;
        if (!this.announcements) return json(res, {error: 'Announcements are not available'}, 503);
        if (typeof body.enabled === 'boolean') await this.announcements.setEnabled(body.enabled);
        else if (typeof body.close === 'string') this.announcements.close(body.close);
        else return json(res, {error: 'Send close or enabled'}, 400);
        return json(res, this.announcements.info());
    }

    async #handle(req, res) {
        if (!this.#hostAllowed(req)) return send(res, 403, 'text/plain', 'Forbidden');
        const url = new URL(req.url, `http://127.0.0.1:${this.port}`);
        const p = url.pathname;
        // No other site may frame the app (clickjacking).
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        // Browsers say who made a request. A page of another site (or another local port) that fires a GET at the API,
        // such as a refresh that makes the companion work, is refused. Tools without the header (curl, tests) pass.
        const site = req.headers['sec-fetch-site'];
        if (/^\/api\//.test(p) && site && site !== 'same-origin' && site !== 'none') {
            return send(res, 403, 'text/plain', 'Forbidden');
        }
        if (this.worlds && p.startsWith('/api/worlds')) {
            return worldRoutes(this.worlds, p, req, res, {allowed: () => this.#writeAllowed(req), body: () => this.#readJson(req, res), json});
        }
        if ((this.board || this.shown.friend) && p === '/api/board') return this.#boardRoute(req, res);
        if (this.share && (p === '/api/share' || p.startsWith('/api/share/'))) {
            return this.share.hostRoutes(p, req, res, {url, allowed: () => this.#writeAllowed(req), body: () => this.#readJson(req, res), json});
        }
        if (this.friendFactories && (p === '/api/friend-factories' || p.startsWith('/api/friend-factories/'))) {
            return this.friendFactories.routes(p, req, res, {allowed: () => this.#writeAllowed(req), body: () => this.#readJson(req, res), json});
        }
        if (this.dedicated && (p === '/api/server' || p.startsWith('/api/server/'))) {
            return serverRoutes(this.dedicated, p, req, res, {url, allowed: () => this.#writeAllowed(req), body: () => this.#readJson(req, res), json});
        }
        if (this.cloudflared && (p === '/api/system/cloudflared' || p.startsWith('/api/system/cloudflared/'))) {
            return cloudflaredRoutes(this.cloudflared, this.share?.tunnel ?? null, p, req, res, {allowed: () => this.#writeAllowed(req), body: () => this.#readJson(req, res), json});
        }
        if (this.plugins && (p.startsWith('/api/plugins') || p.startsWith('/plugins/'))
            && await pluginRoutes(this.plugins, p, req, res, {allowed: () => this.#writeAllowed(req), body: () => this.#readJson(req, res), json})) return;
        if (req.method === 'POST' && p === '/api/settings') return this.#postSettings(req, res);
        if (req.method === 'POST' && p === '/api/floors/name') return this.#postFloorName(req, res);
        if (req.method === 'POST' && p === '/api/repair') return this.#postRepair(req, res);
        if (req.method === 'POST' && p === '/api/cache/clear') return this.#postCacheClear(req, res);
        if (req.method === 'POST' && p === '/api/backups/now') return this.#postBackupNow(req, res);
        if (req.method === 'POST' && p === '/api/backups/restore') return this.#postBackupRestore(req, res);
        // A made-up alert through the real path (SSE, the app's toast or notification), so alerts can be tried without a
        // real problem. It comes after `delaySec` (0 to 30), so there is time to switch to the game first.
        if (req.method === 'POST' && p === '/api/areas/edit') return this.#postAreaEdit(req, res);
        if (req.method === 'POST' && p === '/api/plans/import') return this.#postPlansImport(req, res);
        if (req.method === 'POST' && p === '/api/alerts/test') {
            if (!this.#writeAllowed(req)) return json(res, {error: 'Not allowed'}, 403);
            const body = await this.#readJson(req, res);
            if (!body) return;
            const delaySec = Math.min(30, Math.max(0, Number(body?.delaySec) || 0));
            const timer = setTimeout(() => this.addAlerts([{
                key: 'test', kind: 'test', test: true, time: Date.now(),
                title: 'Test alert from Satiscope',
                body: 'This is how an alert looks. Nothing is wrong in your factory.',
            }]), delaySec * 1000);
            timer.unref?.();
            return json(res, {sending: true, delaySec});
        }
        if (req.method === 'POST' && p === '/api/game/launch') {
            if (!this.#writeAllowed(req)) return json(res, {error: 'Not allowed'}, 403);
            if (this.online || this.game?.running) return json(res, {error: 'The game is already running.'}, 409);
            try {
                const started = launchGame(this.launcher ?? gameLauncher());
                this.launchedAt = Date.now();
                this.setGameRunning(false); // now "starting" until the game process shows up
                return json(res, {started});
            } catch (e) {
                return json(res, {error: e.message}, 404);
            }
        }
        if (req.method === 'POST' && p === '/api/stop' && this.onStop) {
            if (!this.#writeAllowed(req)) return json(res, {error: 'Not allowed'}, 403);
            json(res, {stopping: true});
            setTimeout(() => this.onStop(), 50); // answer first, then shut down
            return;
        }
        if (req.method === 'POST' && p === '/api/game/quit') {
            if (!this.#writeAllowed(req)) return json(res, {error: 'Not allowed'}, 403);
            if (!this.game?.running) return json(res, {error: 'Game is not running'}, 409);
            try {
                if (!await quitGame()) return json(res, {error: 'Game is not running'}, 409);
                return json(res, {stopped: true});
            } catch (e) {
                return json(res, {error: e.message}, 500);
            }
        }
        if (req.method === 'POST' && p.startsWith('/api/update/')) return this.#postUpdate(p, req, res);
        if (req.method === 'POST' && p === '/api/announcements') return this.#postAnnouncements(req, res);
        if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');

        if (await this.serveAsset(p, req, res)) return;
        if (this.shown.friend) {
            const r = await this.#fromFriend(p, url);
            if (r) return json(res, r.body, r.status);
        }
        if (p === '/api/status') return json(res, this.status());
        if (p === '/api/tips') {
            const since = Number(url.searchParams.get('since')) || 0;
            if (this.worlds?.view) return json(res, []);
            return json(res, this.feed.filter((t) => t.id > since));
        }
        if (p === '/api/live') return json(res, this.shown.live ?? {});
        if (p === '/api/doctor') return this.shown.live?.doctor ? json(res, this.shown.live.doctor) : json(res, {error: 'No live game data'}, 503);
        if (p === '/api/alerts') return json(res, this.alerts);
        if (p === '/api/settings') return json(res, this.settings());
        if (p === '/api/announcements') return this.announcements ? json(res, this.announcements.info()) : json(res, {error: 'Announcements are not available'}, 503);
        if (p === '/api/update') return this.updater ? json(res, this.updater.info()) : json(res, {error: 'Updates are not available'}, 503);
        if (p === '/api/history') return this.#getHistory(url, res);
        if (p === '/api/history/sessions') return this.#getSessions(url, res);
        if (p === '/api/history/items') return this.#getHistoryMore(url, res, 'items');
        if (p === '/api/history/recap') return this.#getHistoryMore(url, res, 'recap');
        if (p.startsWith('/api/icon/')) {
            let key = '';
            try {
                key = decodeURIComponent(p.slice('/api/icon/'.length));
            } catch { /* bad escape */
            }
            const png = key.length < 80 ? await this.icons.get(key) : null;
            if (!png) return send(res, 404, 'text/plain', 'No icon');
            res.writeHead(200, {'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'max-age=86400'});
            return res.end(png);
        }
        if (p === '/api/forecast') return this.#getForecast(res);
        if (p === '/api/resources') return this.#getResources(url, res);
        if (p === '/api/progression') return this.#getProgression(res);
        if (p === '/api/inventory') return this.#getInventory(res);
        if (p === '/api/fluids') return this.#getFluids(res);
        if (p === '/api/flow') return this.#getFlow(url, res);
        if (p === '/api/suggest') return this.#getSuggest(url, res);
        if (p === '/api/recipes') return json(res, {recipes: this.recipes.machineRecipes()});
        if (p === '/api/history/events') return this.#getLog(url, res, 'events');
        if (p === '/api/history/trains') return this.#getLog(url, res, 'visits');
        if (p === '/api/history/info') return this.history ? json(res, this.history.info()) : json(res, {error: 'History is not available'}, 503);
        if (p === '/api/repair') return this.#getRepair(url, res);
        if (p === '/api/backups') return json(res, this.backups ? await this.backups.info() : {
            enabled: false,
            items: [],
            problem: 'No backups in this companion'
        });
        if (p === '/api/static') {
            try {
                return send(res, 200, 'application/json; charset=utf-8', await this.staticJson());
            } catch (e) {
                return json(res, {error: e.message}, 503);
            }
        }
        if (p === '/api/refresh') {
            try {
                return json(res, await this.refreshStatic());
            } catch (e) {
                return json(res, {error: e.message}, 503);
            }
        }
        if (p === '/api/events') {
            // ?only=alerts,status: just those events (the desktop app listens for alerts without the big live layers).
            const only = url.searchParams.get('only') ? new Set(url.searchParams.get('only').split(',')) : null;
            res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                Connection: 'keep-alive'
            });
            res.write(': connected\n\n'); // a comment line, so the headers go out even when no event is due yet
            if (!only || only.has('status')) res.write(`event: status\ndata: ${JSON.stringify(this.status())}\n\n`);
            if (!only || only.has('tips')) res.write(`event: tips\ndata: ${JSON.stringify(this.worlds?.view ? [] : this.feed)}\n\n`);
            if (this.dedicated && (!only || only.has('server'))) res.write(`event: server\ndata: ${JSON.stringify(this.dedicated.info())}\n\n`);
            this.clients.set(res, only);
            if (this.worlds?.friend && this.listening('live')) this.worlds.friend.tick(); // it stood still while nobody looked
            req.on('close', () => this.clients.delete(res));
            return;
        }
        send(res, 404, 'text/plain', 'Not found');
    }

    // The app page and its files (also served on the share port). True when a reply was sent.
    async serveAsset(p, req, res) {
        await this.#assetInner(p, req, res);
        return res.headersSent;
    }

    async #assetInner(p, req, res) {
        // The app (npm run web:build writes public/app): the page at / and /app, and its hashed bundle files.
        if (p === '/' || p === '/app' || p === '/app/' || APP_ASSET.test(p)) {
            const file = p.startsWith('/app/assets/') ? p.slice(1) : 'app/index.html';
            try {
                return send(res, 200, TYPES[path.extname(file)] ?? 'application/octet-stream', await readAsset(file));
            } catch {
                return send(res, 404, 'text/plain', p.startsWith('/app/assets/') ? 'Not found' : 'The app is not built yet: run npm run web:build');
            }
        }
        if (ASSET.test(p)) {
            const file = p.slice(1);
            try {
                const body = await readAsset(file);
                if (file.startsWith('assets/')) {
                    // The world map images are big (HD: 8 MB): the browser keeps them and only asks whether they changed.
                    const etag = `"${createHash('sha1').update(body).digest('hex').slice(0, 20)}"`;
                    if (req.headers['if-none-match'] === etag) {
                        res.writeHead(304, {ETag: etag, 'Cache-Control': 'no-cache'});
                        return res.end();
                    }
                    res.writeHead(200, {
                        'Content-Type': TYPES[path.extname(file)],
                        'X-Content-Type-Options': 'nosniff',
                        ETag: etag,
                        'Cache-Control': 'no-cache'
                    });
                    return res.end(body);
                }
                return send(res, 200, TYPES[path.extname(file)], body);
            } catch {
                return send(res, 404, 'text/plain', 'Not found');
            }
        }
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
        this.closed = true;
        clearInterval(this.gameTimer);
        clearTimeout(this.changedTimer);
        clearTimeout(this.linesTimer);
        this.#clearStaticRetry();
        this.worlds?.stop();
        this.dedicated?.stop();
        const shares = this.share?.close();
        this.flow?.close?.();
        this.suggest?.close?.();
        for (const res of this.clients.keys()) res.end();
        this.clients.clear();
        const closed = new Promise((resolve) => (this.http ? this.http.close(() => resolve()) : resolve()));
        return Promise.all([closed, shares]).then(() => {});
    }
}

function send(res, code, type, body) {
    // frame-src: a plugin's page (an iframe in the app) cannot send its frame to a web address, which could carry data out.
    const csp = type.startsWith('text/html') ? {'Content-Security-Policy': "frame-src 'self'; frame-ancestors 'self'"} : {};
    res.writeHead(code, {'Content-Type': type, 'X-Content-Type-Options': 'nosniff', ...csp});
    res.end(body);
}

const json = (res, data, code = 200) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(data));
