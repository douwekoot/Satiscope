// Headless core: poller, summary, tips, alerts, saved history, save backups and the local HTTP API, with no UI of its own.
// index.js (CLI), the Electron app, the browser and a phone are all clients of this: they read the HTTP API on
// 127.0.0.1 (see docs/client-api.md). startCore() does not touch process.exit or the console unless `log` says so.
import {lastStateFile} from './laststate.js';
import {WorldStore} from './worlds.js';
import path from 'node:path';
import {FAST_ENDPOINTS, Poller} from './poller.js';
import {FrmSocket} from './frmsocket.js';
import {FrmGate} from './frmgate.js';
import {fetchEndpoint, setGate} from './frm.js';
import {FRM_INSTALL_URI, findGameDirs, smmInstalled} from './deps.js';
import {LiveSource, MOD_HOST, REQUIRED_ENDPOINTS} from './livesource.js';
import {runCompare} from './compare.js';
import {ModFeed} from './modfeed.js';
import {blameEndpoint} from './blame.js';
import {analyze, compactSnapshot, formatSummary, healthOf} from './analysis.js';
import {markPower} from './powercause.js';
import {TipEngine} from './tips.js';
import {CompanionServer} from './server.js';
import {loadSaveLayers, loadWireNets} from './save.js';
import {FlowRunner} from './flowrun.js';
import {EventWatch} from './eventlog.js';
import {HistoryStore} from './history.js';
import {SaveBackups, DemoBackups} from './backups.js';
import {SaveRepair, DemoSaveRepair} from './repairservice.js';
import {DEFAULTS, USER_DIR, historyFile, saveSetting} from './config.js';
import {Tunnel} from './tunnel.js';
import {FriendFactories} from './friendfactories.js';
import {RELAY} from './relayproto.js';
import {CloudflaredInstaller, DemoCloudflared} from './cloudflared.js';
import {BoardStore} from './board.js';
import {DiscordHook} from './discord.js';
import {PlayerWatch, playerAlert} from './players.js';
import {AlertEngine, inQuietHours} from './alerts.js';
import {DedicatedApi, dpapiServerStore, memoryServerStore, probeCertificate} from './dedicated.js';
import {ServerFeed} from './serverfeed.js';
import {runStart} from './serverstart.js';
import {ServerWatch, factorySummary} from './serverwatch.js';
import {DiskCopies, MemoryCopies} from './servercopies.js';
import {frmFromSave} from './savesource.js';
import {mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {gameRunning} from './game.js';
import {Updater, DemoUpdater} from './updater.js';
import {Announcements} from './announcements.js';
import {loadRecipeBook} from './recipes.js';
import {IconStore} from './icons.js';
import {watchModels} from './gamemodels.js';
import {watchMod} from './modinstall.js';
import {VehicleWatch, vehicleSummary} from './vehicles.js';
import {SinkWatch} from './sink.js';
import {PluginHost, localGet} from './plugins/host.js';

const noop = () => {
};

/**
 * Start polling and (unless `serve` is false) the local server.
 * Options (all resolved by the caller, see index.js):
 *   host, intervalS, historySize, port, serve, saveDir, areas, alerts (alert options), settingsFile,
 *   history ({enabled, retentionDays, sampleSeconds}), forecast ({windowMin, watchMinutes, warnMinutes}), historyFile (default: config.historyFile(); ':memory:' ok),
 *   backups ({enabled, intervalMin, keep, dir}; see src/backups.js),
 *   demo / demoAlerts, fetchFn, once,
 *   friendFactories (tests, with demo only): options for FriendFactories, such as {directory: null, origin, hostOk}
 *   log(line)       lifecycle lines (connected, offline, alerts, tips); default silent
 *   printSummary    also log the per-poll summary (the CLI's normal mode)
 * Returns { poller, server, alerts, tips, history, backups, finished, stop() }. `finished` resolves in `once` mode after the
 * first cycle (or the first failure); server start-up errors reject startCore.
 */
export async function startCore(o = {}) {
    const {
        host, intervalS = DEFAULTS.interval, push = false, historySize = 10, port = DEFAULTS.port, serve = true,
        saveDir, areas = {}, settingsFile = null, demo = false, demoAlerts = false, demoMenu = false, demoUpdate = false, demoBoard = false, once = false,
        log = noop, printSummary = false, onStop = null,
    } = o;
    if (demoMenu && !demo) throw new Error('--demo-menu needs --demo.');
    if (demoMenu && demoAlerts) throw new Error('--demo-menu cannot be combined with --demo-alerts.');
    let fetchFn = o.fetchFn; // undefined: the real FRM client
    // Loaded only for demo: packaged builds leave out test/fixtures, which demo.js reads.
    if (demo && (demoMenu || !fetchFn)) {
        try {
            fetchFn = (await import('./demo.js')).createDemoFetch({
                alerts: demoAlerts,
                menu: demoMenu,
                stepMs: 2 * intervalS * 1000
            });
        } catch {
            throw new Error('--demo needs the recorded data in test/fixtures (run it from the source checkout).');
        }
    }
    // Every live request goes through one chooser: our mod (127.0.0.1:8093), else FRM, else save (src/livesource.js).
    // --demo replays fixtures and never probes a real mod port (tests may opt in with enableMod: true).
    const enableMod = o.enableMod ?? !demo;
    const source = new LiveSource({
        frmHost: host,
        ...(fetchFn ? {fetchFn} : {}),
        ...(o.modFetchFn ? {modFetchFn: o.modFetchFn} : {}),
        ...(o.modHost ? {modHost: o.modHost} : {}),
        enableMod,
        ...(o.requiredEndpoints ? {requiredEndpoints: o.requiredEndpoints} : {}),
    });
    if (demo) log('Demo mode: replaying recorded FRM data, not the game.');
    if (demoMenu) log('Demo main menu: simulating a running game with FRM unavailable.');
    if (demoAlerts) log(`Demo alerts: a new problem every ${4 * intervalS} s, each lasting two polls.`);

    // Persistence thresholds are time-based so they don't depend on the interval:
    // a machine must be idle/unpowered for ~1 min, a train stopped for ~2 min (waiting at a signal is normal).
    const idlePolls = Math.max(2, Math.ceil(60 / intervalS));
    const trainPolls = Math.max(3, Math.ceil(120 / intervalS));
    const tips = new TipEngine({idlePolls, trainPolls});
    const gapMs = Math.max(60000, 2.5 * intervalS * 1000); // longer without a poll: nothing is measured across it
    // Demo alerts: every kind on, each scripted problem fires every loop.
    const alerts = new AlertEngine(demoAlerts
        ? {
            ...o.alerts,
            enabled: true,
            fuse: true,
            batteryLow: true,
            batteryEmpty: true,
            derailed: true,
            storageFull: true,
            clearMin: 0,
            quietHours: null
        }
        : o.alerts);

    // Saved history: a missing node:sqlite (old Node) or an unreadable file must not stop the companion.
    let history = null;
    const hopts = {...DEFAULTS.history, ...(o.history || {})};
    if (!once) {
        try {
            history = new HistoryStore({file: demo ? ':memory:' : o.historyFile ?? historyFile(), ...hopts});
            if (demo) (await import('./demo.js')).seedDemoHistory(history, {earlierDays: 13});
        } catch (e) {
            log(`History unavailable (${e.message}); continuing without it.`);
        }
    }

    // Local save backups (copies of the newest world saves in USER_DIR/backups). Demo: a fake list, no disk.
    const backups = once ? null : demo
        ? new DemoBackups(o.backups)
        : new SaveBackups({
            ...(o.backups || {}),
            saveDir: saveDir || undefined,
            gameRunning: () => gameRunning(true), // a restore is refused when the process list cannot be read
            log: (m) => log(`[${new Date().toLocaleTimeString()}] ${m}`)
        });
    backups?.start();
    const repair = once ? null : demo ? new DemoSaveRepair() : new SaveRepair({saveDir: saveDir || undefined, backups});

    // Update check (packaged and source runs alike; the install step only works in the installed app). Demo: only with --demo-update (a made-up release).
    const updater = once || !serve ? null : demo ? (demoUpdate ? new DemoUpdater(o.updates) : null) : new Updater(o.updates, {log: (m) => log(m)});

    const announcements = once || !serve || demo ? null : new Announcements({file: USER_DIR ? path.join(USER_DIR, 'announcements.json') : null});

    let server = null;
    let stopModels = null;
    let stopMod = null;
    let plugins = null;
    const playerWatch = new PlayerWatch({dir: demo || !USER_DIR ? null : path.join(USER_DIR, 'players'), gapMs});
    if (serve && !once) {
        // Recipe rates and names from the installed game's docs file, for the pages shown from a save (src/recipes.js).
        const recipes = demo ? null : await loadRecipeBook().catch(() => null);
        if (recipes && !recipes.source) log('Game docs not found: pages from a save show rates only for recipes seen live before.');
        // World switching. worlds.json sits beside the last-state file, so tests with their own folder stay in it.
        const cacheFile = demo ? null : o.cacheFile ?? lastStateFile();
        const worlds = demo
            ? (await import('./demo.js')).createDemoWorlds()
            : {store: new WorldStore(path.join(path.dirname(cacheFile), 'worlds.json'))};
        // The dedicated server (Server page). Demo: a made-up one in memory.
        let dedicated;
        const fromServer = {
            muted: () => !alerts.opts.enabled || inQuietHours(alerts.opts.quietHours),
            alert: (list) => server.addAlerts(list),
            emit: (info) => server.broadcast('server', info),
        };
        if (demo) {
            const fake = await import('./demoserver.js');
            const api = fake.createDemoServerApi();
            const conn = {...fake.DEMO_ADDRESS, fingerprint: fake.DEMO_FINGERPRINT, token: 'demo'};
            const made = () => worlds.build(fake.DEMO_SERVER_WORLD);
            dedicated = new ServerWatch({
                ...fromServer,
                config: {...fake.DEMO_ADDRESS, fingerprint: fake.DEMO_FINGERPRINT},
                tokens: memoryServerStore(conn),
                apiFor: () => api,
                probe: async () => fake.DEMO_FINGERPRINT,
                probeFrm: async () => true,
                runStart: async () => {
                    api.world.down = false;
                },
                installFrm: async () => ({opened: true}),
                copies: new MemoryCopies([]),
                persist: () => {
                },
                localWorlds: async () => (await worlds.list()).slice(1).map((w) => ({...w, file: `${w.name}.sav`})),
                factoryOf: async () => {
                    const r = await made();
                    return {save: null, factory: factorySummary(r.data, 4)};
                },
            });
            fake.seedDemoServer(dedicated);
            const demoServerWorld = await made();
            worlds.remote = {list: dedicated.worlds.list, data: (name) => (name === fake.DEMO_SERVER_WORLD ? demoServerWorld : null)};
        } else {
            const own = path.dirname(cacheFile);
            dedicated = new ServerWatch({
                ...fromServer,
                config: o.dedicated,
                tokens: dpapiServerStore(),
                apiFor: (c) => new DedicatedApi(c),
                probe: probeCertificate,
                probeFrm: async (host) => {
                    try {
                        const addr = host.includes(':') ? `[${host}]` : host;
                        const d = await fetchEndpoint('getSessionInfo', {host: `http://${addr}:8080`, timeoutMs: 2500});
                        return !!d && typeof d === 'object';
                    } catch (e) {
                        return e.kind === 'http' && /401|403/.test(e.message);
                    }
                },
                installFrm: process.platform === 'win32' ? async () => {
                    if (!smmInstalled()) return {opened: false};
                    spawn('cmd.exe', ['/c', 'start', '', FRM_INSTALL_URI], {detached: true, stdio: 'ignore', windowsHide: true}).unref();
                    return {opened: true};
                } : null,
                copies: new DiskCopies(USER_DIR ? path.join(own, 'server-backups') : null),
                stateFile: path.join(own, 'server-history.json'),
                runStart,
                feed: new ServerFeed(),
                viewed: (name) => server.worlds?.store.data.pick === name || !!server.share?.serves(name),
                fed: (name) => server.worlds?.update(name),
                persist: (block) => settingsFile && saveSetting(settingsFile, 'server', block),
                localWorlds: async () => (await server.worlds.scan()).filter((w) => w.files.length)
                    .map((w) => ({name: w.name, time: w.time, playSeconds: w.playSeconds, file: w.files[0].file})),
                parseFactory: async (file, time) => {
                    const save = await loadSaveLayers({files: [{file, time}]});
                    return {save, factory: factorySummary(frmFromSave(save, server.recipes), server.saveBundle(save).health.storageFull)};
                },
                openFolder: process.platform === 'win32' ? async (dir) => {
                    await mkdir(dir, {recursive: true});
                    spawn('explorer.exe', [dir], {detached: true, stdio: 'ignore'}).unref();
                } : null,
            });
            worlds.remote = dedicated.worlds;
        }
        // Plugins (src/plugins/host.js): one process each, only what the user approved. Demo: settings last until the companion stops.
        plugins = new PluginHost({
            dir: o.pluginsDir ?? process.env.SATISCOPE_PLUGINS_DIR ?? (USER_DIR ? path.join(USER_DIR, 'plugins') : null),
            block: o.plugins,
            curatedFile: demo || !USER_DIR ? null : path.join(USER_DIR, 'plugins-curated.json'),
            persist: (block) => (demo || !settingsFile ? null : saveSetting(settingsFile, 'plugins', block)),
            log: (m) => log(m),
            onChange: (info) => {
                server?.broadcast('plugins', info);
                server?.setPluginProblems(plugins.problems()); // a plugin turned off takes its problems along, also without a next poll
            },
            readApi: (p) => localGet(port, p),
        });
        // The system plugin for Multiplayer: installs cloudflared on request (src/cloudflared.js).
        const cloudflared = demo ? new DemoCloudflared() : new CloudflaredInstaller({dir: USER_DIR ? path.join(USER_DIR, 'system', 'cloudflared') : null, log: (m) => log(m)});
        server = new CompanionServer({
            cloudflared,
            plugins,
            dedicated,
            players: playerWatch,
            board: demo && !demoBoard ? null : new BoardStore({dir: demo || !USER_DIR ? null : path.join(USER_DIR, 'boards')}), // --demo: Work stays in the browser, as the other tests expect
            share: {
                dir: demo || !USER_DIR ? null : path.join(USER_DIR, 'shares'),
                legacy: demo || !USER_DIR ? null : {file: path.join(USER_DIR, 'share.json'), discord: path.join(USER_DIR, 'share-discord.dat')},
                opts: o.share,
                // A demo's made-up factory stays off the live relay. `o.relay` is for tests: another one than RELAY.
                relay: o.relay !== undefined ? o.relay : demo ? null : RELAY,
                discord: (file) => new DiscordHook({file}),
                tunnel: () => new Tunnel({command: o.share?.cloudflared, resolve: () => cloudflared.verifiedPath(), log: (m) => log(m)}),
            },
            friendFactories: new FriendFactories({
                file: demo || !USER_DIR ? null : path.join(USER_DIR, 'friend-factories.json'),
                ...(demo ? o.friendFactories : null), // tests: a share port on this PC stands in for a friend's tunnel. No flag or setting reaches it
            }),
            worlds,
            saveDir: saveDir ?? null,
            port,
            mode: demo ? 'demo' : 'live',
            onStop,
            frmHost: host,
            areaOpts: areas,
            areaEdits: o.areaEdits ?? {},
            alertEngine: alerts,
            floorNames: o.floorNames ?? {},
            history,
            forecast: o.forecast,
            overlay: o.overlay,
            backups,
            repair,
            updater,
            announcements,
            settingsFile: demo ? null : settingsFile, // demo: panel changes last until the companion stops
            doctor: demo ? {persistMs: 0} : {}, // demo: the recorded data never changes, so show diagnoses at once
            fetchFn: source.fetch,
            source,
            recipes,
            flow: demo ? (await import('./demoflow.js')).createDemoFlow() : new FlowRunner(),
            suggest: demo ? (await import('./demoflow.js')).createDemoSuggest() : new FlowRunner({task: 'suggest', timeoutMs: 400000}),
            icons: demo || !USER_DIR ? null : new IconStore({cacheDir: path.join(USER_DIR, 'assets', 'icons'), gameDirs: findGameDirs()}),
            cacheFile,
            gameWatch: !demo && !once,
            loadSave: demo ? null : ({files} = {}) => loadSaveLayers({dir: server.saveDir ?? undefined, files}),
            loadWires: demo ? null : () => loadWireNets({dir: server.saveDir ?? undefined}),
        });
        try {
            await server.listen();
        } catch (e) {
            history?.close();
            backups?.stop();
            const err = new Error(`Could not start the local server on 127.0.0.1:${port} (${e.code || e.message}). Use --port or --no-serve.`);
            err.cause = e;
            throw err;
        }
        await server.worlds.init(); // before anything new is written
        server.worlds.start();
        dedicated.start();
        await plugins.start().catch((e) => log(`Plugins unavailable (${e.message}); continuing without them.`));
        if (demoMenu) server.setGameRunning(true);
        updater?.start();
        announcements?.start();
        if (!demo) {
            stopModels = watchModels({log});
            stopMod = watchMod({enabled: o.gameMod !== false, fetch: () => (updater?.opts ?? o.updates)?.enabled !== false, log});
        }
        server.startGameWatch();
        server.onCacheCleared = () => {
            vehicleWatch.reset();
            sinkWatch.reset();
        };
        server.loadCached(); // the last known state, until the game answers
        server.warm(); // map layers (FRM, or the newest save) start loading before the first page asks for them
    }

    // Live: FRM pushes the fast endpoints over its WebSocket; polling only while it does not (src/frmsocket.js).
    // Off while the mod is active, and never under --demo or --once.
    const socket = push && !demo && !once && !o.fetchFn
        ? new FrmSocket({host, endpoints: FAST_ENDPOINTS, accept: (e, json) => source.accept(e, json)})
        : null;
    // Our mod says what changes, so it is read at once (src/modfeed.js). Only while the mod is the source.
    const modFeed = enableMod && !once ? new ModFeed({host: source.modHost}) : null;
    const poller = new Poller({
        changes: modFeed,
        ...(o.live || {}), // tests: shorter live gaps
        host,
        intervalMs: intervalS * 1000,
        historySize: Math.max(Number(historySize) || 10, idlePolls, trainPolls),
        fetchFn: source.fetch,
        beforePoll: () => source.choose(),
        socket,
        autoStartSocket: !enableMod,
        compact: compactSnapshot,
    });
    // FRM's HTTP and push sides crash it when they work at once: requests go one at a time, in the gap after a push burst.
    const gate = socket ? new FrmGate({socket, staleMs: poller.staleMs}) : null;
    if (socket && !enableMod) setGate(host, gate);
    source.on('change', (active) => {
        if (socket) {
            if (active === 'frm') {
                setGate(host, gate);
                socket.start();
            } else {
                socket.stop();
                setGate(host, null);
            }
        }
        if (source.modPushes) modFeed?.start();
        else modFeed?.stop();
        server?.sourcesChanged();
    });
    source.on('switch', () => {
        modFeed?.stop(); // the 'change' that follows starts it again if the mod is the new source
        poller.resetSource();
        server?.sourceChanged();
    });
    poller.on('feed', (feed) => {
        const mod = source.current === 'mod';
        log(`[${new Date().toLocaleTimeString()}] ${feed === 'push' ? (mod ? 'Live: the Satiscope mod sends changes' : 'Live: FRM pushes over its WebSocket') : `Polling ${mod ? 'the Satiscope mod' : 'FRM'} every ${intervalS} s`}`);
        server?.setFeed(feed);
    });
    poller.on('unpushed', (list) => log(`[${new Date().toLocaleTimeString()}] Not pushed by FRM, polled every ${intervalS} s: ${list.join(', ')}`));
    let done;
    const finished = new Promise((r) => (done = r));
    modFeed?.on('changed', (endpoints) => server?.endpointsChanged(endpoints));
    const finish = () => {
        poller.stop();
        done();
    };
    const ts = () => new Date().toLocaleTimeString();

    let playedWorld = null;
    let lastWorld = null; // kept while FRM is away: the next world is usually loaded through the main menu
    poller.on('online', () => {
        source.releaseAll(); // source is back (maybe a restarted game): quarantined endpoints get a new chance
        log(`[${ts()}] Connected to ${demo ? 'the demo data' : source.current === 'mod' ? `Satiscope mod at ${MOD_HOST}` : `FRM at ${host}`}`);
        server?.setOnline(true);
    });
    poller.on('offline', (err) => {
        source.onOffline();
        server?.setOnline(false);
        playedWorld = null;
        log(`[${ts()}] Live source unreachable (${err.message}). Is the game running and did you run "/frm http start"?`);
        if (once) finish();
    });
    let retries = 0;
    let lastPrint = 0;
    poller.on('retry', ({delayMs}) => {
        source.chooseAgain(); // 'offline' comes once per outage, and the game may start with the mod at any retry
        if (retries++ % 12 === 0) log(`[${ts()}] Retrying every ${Math.round(delayMs / 1000)} s`);
    }); // not every probe: a closed game retries for hours

    // One poll's data broke processing: find the endpoint to blame, skip it for a while and process the poll without it.
    // Nothing to blame: skip this poll and keep the last good state.
    poller.on('process-error', (err, snap) => {
        const found = blameEndpoint(snap.data, areas);
        const endpoint = found?.endpoint;
        if (!endpoint) {
            log(`[${ts()}] Could not process this poll (${err.message}); keeping the last good state.`);
            return;
        }
        source.quarantine(endpoint, `its data broke processing: ${found.error.message}`);
        log(`[${ts()}] ${endpoint} sent data the companion cannot use (${found.error.message}); skipping it for now.`);
        for (const s of poller.history) delete s.data[endpoint];
        snap.errors[endpoint] = 'skipped: its data broke processing';
        server?.sourcesChanged();
        try {
            onSnapshot(snap, poller.history);
        } catch (e) {
            log(`[${ts()}] Could not process this poll (${e.message}); keeping the last good state.`);
        }
    });

    const eventWatch = new EventWatch({gapMs});
    let eventWorld = null;
    const vehicleWatch = new VehicleWatch({gapMs});
    const sinkWatch = new SinkWatch({gapMs});
    let watchedWorld = null; // the world those two have restored
    const demoLines = demo ? await import('./demolines.js') : null;
    const onSnapshot = (snap, hist) => {
        markPower(snap.data);
        // Another world loaded: trends, tips and alert timers built on the previous one start over.
        const name = [].concat(snap.data.getSessionInfo ?? [])[0]?.SessionName?.trim() || null;
        const changed = !!name && !!lastWorld && name !== lastWorld;
        const sure = !!name && !changed; // else its answers may come from two worlds
        if (changed) {
            source.onWorldChange();
            hist.splice(0, hist.length - 1);
            tips.reset();
            alerts.reset();
            plugins?.reset();
            vehicleWatch.reset();
            sinkWatch.reset();
        }
        // A world seen for the first time (or again): take up where its saved state left off.
        if (name && name !== watchedWorld) {
            watchedWorld = name;
            const m = server?.memoryOf(name);
            sinkWatch.restore(m?.sink);
            vehicleWatch.restore(m?.vehicles);
        }
        if (name) playedWorld = lastWorld = name;
        const world = name ?? playedWorld;
        const summary = analyze(hist);
        const pausedNow = !![].concat(snap.data.getSessionInfo ?? [])[0]?.IsPaused;
        const extra = {vehicles: vehicleWatch.update(snap.data, snap.time, {paused: pausedNow}), sink: sinkWatch.update(snap.data, snap.time, {paused: pausedNow}), plugins: plugins?.problems(), sure};
        extra.memory = {sink: sinkWatch.memory(), vehicles: vehicleWatch.memory()};
        if (demoLines) {
            extra.lines = demoLines.DEMO_LINES;
            extra.fullLines = demoLines.demoFullLines(snap.data.getProdStats);
        }
        summary.vehicles = vehicleSummary(extra.vehicles);
        const text = formatSummary(summary);
        retries = 0;
        // The full summary at most once a minute: with a poll every few seconds it would fill the log.
        const printNow = printSummary && (once || snap.time - lastPrint >= 60000);
        if (printNow) lastPrint = snap.time;
        if (printNow) {
            log(`[${ts()}] poll ${snap.durationMs} ms | history ${hist.length}`);
            log(text);
            for (const [e, msg] of Object.entries(snap.errors)) log(`  ! ${e}: ${msg}`);
        }
        // Paused game: data is frozen, so trains look stuck and nothing changes. Show the summary, no tips, no history.
        const session = [].concat(snap.data.getSessionInfo ?? [])[0];
        const paused = !!session?.IsPaused;
        const health = healthOf(summary, {paused, world});
        server?.setSummary(summary);
        plugins?.tick(summary, {paused});
        const raised = alerts.update(summary, {paused, extra: plugins?.extraAlerts()});
        for (const a of raised) log(`  alert: ${a.title}${a.reminder ? ' (still)' : ''}`);
        server?.addAlerts(raised, {world, sure});
        const who = playerWatch.update(world, snap.data.getPlayer, snap.time, {paused});
        const o2 = alerts.opts;
        if (o2.enabled && o2.players && !inQuietHours(o2.quietHours, new Date(snap.time))) server?.addAlerts(who.events.map(playerAlert), {world, sure});
        extra.players = who.stats;
        if (paused) {
            if (printNow) log('  (game paused: tips on hold)');
            eventWatch.update({time: snap.time, paused: true});
            server?.updateSnapshot(snap, `${text}\n(game paused)`, health, extra);
            if (once) finish();
            return;
        }
        try {
            if (!changed) history?.record(summary, snap.time, world);
        } catch (e) {
            log(`  history: ${e.message}`);
        }
        const fresh = tips.update(summary, {extra: plugins?.extraTips()});
        if (printSummary) for (const tip of fresh) log(`  tip: ${tip.text}`);
        server?.updateSnapshot(snap, text, health, extra);
        server?.addTips(fresh);
        // After updateSnapshot: the factories' names come from the server. A change of world starts over.
        if (history && server?.live) {
            try {
                if (world !== eventWorld) eventWatch.reset();
                eventWorld = world;
                history.log(eventWatch.update({time: snap.time, live: server.live, health, errors: snap.errors}), world);
            } catch (e) {
                log(`  history: ${e.message}`);
            }
        }
        if (once) finish();
    };
    poller.on('snapshot', onSnapshot);
    // What moves, between two snapshots: positions only, for the map (the mod only).
    poller.on('move', (data, time) => {
        const session = [].concat(data.getSessionInfo ?? [])[0];
        if (session?.IsPaused || !session?.SessionName || session.SessionName.trim() !== lastWorld) return;
        try {
            server?.moved(data, vehicleWatch.update(data, time));
        } catch (e) {
            log(`[${ts()}] Could not read what moved (${e.message}).`); // the next snapshot finds the endpoint to blame
        }
    });

    poller.start();

    return {
        poller, server, source, alerts, tips, history, backups, plugins, finished,
        /** --compare: our mod's answers against FRM's (src/compare.js). Each keeps to its own request queue. */
        compare: () => runCompare({mod: source.modSource.fetch, frm: source.frmSource.fetch, endpoints: REQUIRED_ENDPOINTS}),
        /** Stop polling and backups, close the server and the history file. */
        async stop() {
            modFeed?.stop();
            poller.stop();
            backups?.stop();
            try {
                playerWatch.save();
            } catch { /* nothing to lose but a minute */
            }
            updater?.stop();
            announcements?.stop();
            stopModels?.();
            stopMod?.();
            await plugins?.stop();
            await server?.close();
            history?.close();
        },
    };
}
