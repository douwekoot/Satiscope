// A made-up dedicated server for --demo and the tests: answers the HTTPS API calls the companion makes, in the
// server's shapes, from memory. Nothing leaves this process.

import {copyName, folderOf} from './servercopies.js';

export const DEMO_SERVER_WORLD = 'Home server';
export const DEMO_ADDRESS = {host: '192.168.1.20', port: 7777};
export const DEMO_FINGERPRINT = '9F2C770BD4186AE05391CC2F08B741AE9F2C770BD4186AE05391CC2F08B741AE';

const pad = (n) => String(n).padStart(2, '0');
export const saveDate = (t) => {
    const d = new Date(t);
    return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}-${pad(d.getUTCHours())}.${pad(d.getUTCMinutes())}.${pad(d.getUTCSeconds())}`;
};

/**
 * @param opts now(), players, awayMs (how long a load or restart keeps the server from answering)
 * The returned object has the DedicatedApi methods, `world` (change it to script a scene) and `calls` (what was asked).
 */
export function createDemoServerApi({now = Date.now, players = 2, awayMs = 8000, world = DEMO_SERVER_WORLD} = {}) {
    const start = now();
    const header = (saveName, time, playSeconds, session = world) => ({
        saveName, sessionName: session, saveDateTime: saveDate(time), playDurationSeconds: playSeconds, buildVersion: 463028, isModdedSave: false,
    });
    const minute = 60000;
    const lastAuto = Math.floor((start - 2 * minute) / 1000) * 1000;
    const w = {
        session: world, players, playerLimit: 4, tickRate: 27.4, running: true, paused: false, autoLoad: world, down: false, downUntil: 0,
        advanced: {enabled: false, settings: {'FG.GameRules.NoPower': 'False', 'FG.GameRules.UnlockAllResearch': 'False'}},
        error: null, // a ServerError every call throws (a revoked token, another certificate)
        options: {'FG.AutosaveInterval': '300.0', 'FG.DSAutoPause': 'True', 'FG.DSAutoSaveOnDisconnect': 'True', 'FG.ServerRestartTimeSlot': '1440.0'},
        saves: [
            header(`${world}_autosave_2`, lastAuto, 147600),
            header(`${world}_autosave_1`, lastAuto - 5 * minute, 147300),
            header(`${world}_autosave_0`, lastAuto - 10 * minute, 147000),
            header('Before coal power', Math.floor((start - 27 * 60 * minute) / 1000) * 1000, 136800),
        ],
    };
    const calls = [];
    const alive = () => {
        if (w.error) throw w.error;
        if (w.down || now() < w.downUntil) throw Object.assign(new Error('No answer from the server'), {code: 'unreachable'});
    };
    const add = (name) => {
        w.saves = [header(name, now(), 147700, w.session), ...w.saves.filter((s) => s.saveName !== name)];
    };
    return {
        world: w,
        calls,
        async call(fn, data) {
            calls.push(data ? [fn, data] : [fn]);
            alive();
            switch (fn) {
                case 'QueryServerState':
                    return {
                        serverGameState: {
                            activeSessionName: w.session, numConnectedPlayers: w.players, playerLimit: w.playerLimit, techTier: 5,
                            gamePhase: "/Script/FactoryGame.FGGamePhase'GP_Project_Assembly_Phase_2'", isGameRunning: w.running,
                            totalGameDuration: 11520 + Math.round((now() - start) / 1000), isGamePaused: w.paused,
                            averageTickRate: w.tickRate, autoLoadSessionName: w.autoLoad,
                        },
                    };
                case 'EnumerateSessions':
                    return {sessions: [...new Set(w.saves.map((s) => s.sessionName))].map((sessionName) => ({sessionName, saveHeaders: w.saves.filter((s) => s.sessionName === sessionName)})), currentSessionIndex: 0};
                case 'GetServerOptions':
                    return {serverOptions: {...w.options}, pendingServerOptions: {}};
                case 'ApplyServerOptions':
                    Object.assign(w.options, data.updatedServerOptions);
                    return null;
                case 'RenameServer':
                    w.name = data.ServerName;
                    return null;
                case 'GetAdvancedGameSettings':
                    return {creativeModeEnabled: w.advanced.enabled, advancedGameSettings: {...w.advanced.settings}};
                case 'ApplyAdvancedGameSettings':
                    w.advanced.enabled = true;
                    Object.assign(w.advanced.settings, data.AppliedAdvancedGameSettings);
                    return null;
                case 'DeleteSaveFile':
                    if (!w.saves.some((x) => x.saveName === data.SaveName)) throw Object.assign(new Error('No such save'), {code: 'delete_save_file_failed'});
                    w.saves = w.saves.filter((x) => x.saveName !== data.SaveName);
                    return null;
                case 'SaveGame':
                    add(data.saveName);
                    return null;
                case 'LoadGame': {
                    const s = w.saves.find((x) => x.saveName === data.saveName);
                    if (!s) throw Object.assign(new Error('No such save'), {code: 'file_not_found'});
                    w.session = s.sessionName;
                    w.players = 0;
                    w.downUntil = now() + awayMs;
                    return null;
                }
                case 'Shutdown':
                    w.players = 0;
                    w.downUntil = now() + awayMs;
                    return null;
                case 'SetAutoLoadSessionName':
                    w.autoLoad = data.sessionName;
                    return null;
                default:
                    throw Object.assign(new Error(`Unknown function ${fn}`), {code: 'bad_answer'});
            }
        },
        async download(saveName) {
            calls.push(['DownloadSaveGame', {saveName}]);
            alive();
            return 6100000;
        },
        async upload(saveName) {
            calls.push(['UploadSaveGame', {saveName}]);
            alive();
            add(saveName);
        },
    };
}

/** A week of made-up history for a watch on the demo server: mostly fine, once slow, once away. */
export function seedDemoServer(watch, {now = watch.now()} = {}) {
    const minute = Math.floor(now / 60000) * 60000;
    const ago = (m) => minute - m * 60000;
    const samples = [];
    for (let m = 7 * 1440; m > 0; m--) {
        const slow = m > 300 && m <= 372;
        const off = m > 600 && m <= 645;
        const day = 1440 - (m % 1440);
        const players = day < 200 ? 0 : day < 500 ? 1 : day < 800 ? 3 : day < 900 ? 0 : day < 1200 ? 2 : 3;
        const tick = slow ? 8.6 + Math.sin(m) * 0.4 : 27.2 + Math.sin(m / 40) * 1.4 + Math.sin(m / 3) * 0.5 - players * 0.4;
        samples.push([ago(m), off ? 'off' : slow ? 'slow' : 'ok', off ? null : Math.round(tick * 10) / 10, off ? null : players]);
    }
    watch.samples = samples;
    watch.mods = {key: 'demo', list: [['Ficsit Remote Monitoring', 'FicsitRemoteMonitoring', '1.4.2'], ['Satisfactory Mod Loader', 'SML', '3.11.0'], ['Refined Power', 'RefinedPower', '3.3.1']]
        .map(([name, reference, version]) => ({name, reference, version}))};
    watch.activity = [
        [ago(2), 'Autosave'], [ago(22), 'A player joined, 2 connected'], [ago(35), 'Backed up to this PC'],
        [ago(163), 'Saved “Before coal power”'], [ago(196), 'Server restarted'], [ago(213), 'Everyone left, world paused'], [ago(300), 'Running slow for 1 h 12 min'],
    ];
    const week = (back, bytes, machines, tick, slowMin) => {
        const d = new Date(now);
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * back);
        watch.weeks[d.getTime()] = {tickSum: tick * 1000, tickN: 1000, slowMin, bytes, machines};
    };
    week(0, 6100000, 86, 26.8, 60);
    week(1, 4900000, 64, 27.9, 10);
    week(2, 2800000, 31, 29.4, 0);
    week(3, 1200000, 9, 29.9, 0);
    watch.backup.at = ago(5);
    // Copies already on this PC: the manual save still on the server, and an older autosave it has rotated away.
    const copy = (name, time, playSeconds) => watch.d.copies.items?.push({
        id: `${folderOf(DEMO_SERVER_WORLD)}/${copyName(name, time)}`, name, time, size: 5900000, session: DEMO_SERVER_WORLD, playSeconds,
    });
    const manual = Math.floor((now - 27 * 3600000) / 1000) * 1000;
    copy('Before coal power', manual, 136800);
    copy(`${DEMO_SERVER_WORLD}_autosave_1`, ago(25 * 60 + 40), 133200);
}
