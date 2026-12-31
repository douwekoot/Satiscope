// World switching for the local server: which world is followed, which one you picked to look at, and the /api/worlds
// routes. The server keeps polling and recording the played world; a picked world is a second, read-only state beside it.
// A factory a friend shares with you is one of them, named `shared:<id>` (src/friendworld.js).
import path from 'node:path';
import {saveSetting} from './config.js';
import {deleteWorldState, loadLastState, loadWorldState} from './laststate.js';
import {staticLayers} from './geometry.js';
import {Doctor} from './doctor.js';
import {saveNameOf} from './backups.js';
import {FriendWorld, sharedId} from './friendworld.js';
import {FriendRelay} from './friendrelay.js';
import {chooseOwner, detectPlaying, listSaveWorlds, worldName} from './worlds.js';

const SCAN_MS = 30000;
const HOST_ONLY = 'Only the host can change this';
const SLACK_MS = 600000; // a last live state wins over a save unless the save is newer than one autosave interval

export class WorldViews {
    /**
     * source: { store: WorldStore, list?(dir), fixed?: entries without saves, build?(name) } (demo passes the last two),
     * remote?: the dedicated server's world, { list() -> [{ name, time }], save?(name), data?(name) } (src/serverwatch.js).
     */
    constructor(server, source) {
        this.server = server;
        this.source = source;
        this.store = source.store;
        this.saves = []; // listSaveWorlds
        this.view = null; // { name, live, health, ..., static, from, time } while another world than the followed one is picked
        this.friend = null; // FriendWorld while a friend's factory is picked: this pick lives in memory only, so a restart starts on your own world
        this.opening = null; // the one being opened
        this.friends = server.friendFactories;
        if (this.friends) this.friends.onChange = (id) => this.#friendsChanged(id);
        this.playing = null;
        this.playSource = null;
        this.running = null;
        this.since = null;
        this.switchedFrom = null;
        this.switchedAt = 0;
        this.queue = Promise.resolve();
        this.newest = null;
    }

    async scan() {
        this.saves = await (this.source.list ?? listSaveWorlds)(this.server.saveDir);
        return this.saves;
    }

    /** Before anything new is written: list the worlds and settle which one owns the data from before. */
    async init() {
        await this.scan();
        this.newest = this.saves[0]?.time ?? null;
        const s = this.server;
        const lastWorld = s.cacheFile ? loadLastState(s.cacheFile)?.world : null;
        this.#own(chooseOwner({lastWorld, worlds: this.saves}));
        // Links from before worlds had their own belong to the world they show: what the server picks while the game is off.
        const last = s.cacheFile ? loadLastState(s.cacheFile) : null;
        const newest = this.saves[0];
        s.share?.adopt?.(last?.world && last.time >= (newest?.time ?? 0) ? last.world : newest?.name ?? last?.world);
    }

    #own(candidate) {
        const owner = this.store.ensureOwner(candidate);
        if (this.server.history) this.server.history.owner = owner;
    }

    start() {
        this.timer = setInterval(() => this.refresh().catch(() => {
        }), SCAN_MS);
        this.timer.unref?.();
    }

    stop() {
        clearInterval(this.timer);
        this.opening?.close();
        this.friend?.close();
    }

    /** The world to show instead of the followed one, or null. */
    get picked() {
        return this.friend?.key ?? this.store.data.pick;
    }

    async refresh() {
        await this.scan();
        const newest = this.saves[0]?.time ?? null;
        const moved = newest !== this.newest;
        this.newest = newest;
        // A new save while the game is away from FRM: show it now, not when a page next asks for the map.
        if (moved && !this.server.online) await this.server.refreshStatic().catch(() => {
        });
        this.changed();
        await this.sync();
        await this.server.share?.check?.();
        this.server.broadcast('status', this.server.status());
    }

    changed() {
        const {playing, source} = detectPlaying({
            online: this.server.online,
            liveName: this.server.health?.world,
            running: this.running,
            since: this.since,
            worlds: this.saves,
        });
        this.playing = playing;
        this.playSource = source;
    }

    gameRunning(running, before) {
        if (running && before === false) this.since = Date.now();
        if (!running) this.since = null;
        this.running = running;
        this.changed();
    }

    /** The followed world reported in (a poll). */
    seen(world) {
        this.#own(worldName(world));
        this.server.share?.adopt?.(worldName(world)); // only when no world was known at the start
        this.changed();
        const pick = this.picked;
        if (pick && !this.friend && (pick === world ? this.view : !this.view)) this.sync().catch(() => {
        });
    }

    /** Another world is followed now. */
    switched(from) {
        this.switchedFrom = from;
        this.switchedAt = Date.now();
        this.sync().catch(() => {
        });
        this.server.share?.check?.().catch(() => {
        });
    }

    /** Bring the view in line with the pick. Runs one at a time. */
    sync() {
        return (this.queue = this.queue.catch(() => {
        }).then(async () => {
            if (this.friend) {
                if (this.view?.name === this.friend.key) return;
                this.view = this.friend.view();
                this.#announce();
                return;
            }
            const pick = this.store.data.pick;
            if (!pick || pick === this.server.health?.world) {
                if (this.view) {
                    this.view = null;
                    this.#announce();
                    this.server.resendTips();
                }
                return;
            }
            if (this.view?.name === pick) return;
            const view = await this.build(pick);
            if (this.picked !== pick) return;
            if (!view) {
                this.store.set({pick: null});
                if (!this.view) return;
            }
            this.view = view;
            this.#announce();
        }));
    }

    /** New live data from the dedicated server: build its view again. */
    update(name) {
        return (this.queue = this.queue.catch(() => {
        }).then(async () => {
            const shared = () => this.server.share?.serves?.(name);
            if (this.view?.name !== name && !shared()) return;
            const view = await this.build(name);
            if (view && shared()) this.server.share.changed(name, view);
            if (!view || this.view?.name !== name || this.picked !== name) return;
            const moved = JSON.stringify(view.static) !== JSON.stringify(this.view.static);
            this.view = view;
            const s = this.server;
            s.broadcastLive();
            s.broadcast('status', s.status());
            if (moved) s.broadcast('static', {at: Date.now()});
        }));
    }

    #announce() {
        const s = this.server;
        s.toPages('status', s.status());
        s.broadcastLive();
        s.toPages('static', {at: Date.now()}); // not to friends: theirs did not change
    }

    // --- factories friends share with you ---
    /** The friend's companion answered: show it and tell the pages. Never the friends of this one. */
    #fromFriend(f, {live, status, static: layers, board}) {
        if (this.friend !== f || this.view?.name !== f.key) return;
        const s = this.server;
        this.view = f.view();
        if (live) s.toPages('live', this.view.live);
        if (status) s.toPages('status', s.status());
        if (layers) s.toPages('static', {at: Date.now()});
        if (board) s.toPages('board', board);
    }

    /** The list, a name or a state changed. */
    #friendsChanged(id) {
        const f = this.friend;
        if (f?.id === id && !this.friends.items.has(id)) return void this.pick(null).catch(() => {
        });
        if (f?.id === id && f.state === 'closed' && this.friends.states.get(id)?.state === 'open') f.tick(true); // seen again by a check
        this.server.toPages('status', this.server.status());
    }

    /** Throws the sentence for the person when it cannot be shown; what is on show then stays. */
    async #pickFriend(name) {
        const id = sharedId(name);
        if (!this.friends?.items.has(id)) throw new Error('Unknown world');
        if (this.friend?.key === name) {
            await this.friend.tick(true);
            if (this.friend?.key === name && this.friend.state !== 'open') throw new Error(this.friend.sentence(this.friend.state));
            return;
        }
        this.opening?.close();
        const Kind = this.friends.items.get(id).relay ? FriendRelay : FriendWorld;
        const f = this.opening = new Kind(this.friends, id, {
            listening: () => this.server.listening('live'),
            onChange: (what) => this.#fromFriend(f, what),
        });
        try {
            await f.open();
        } catch (e) {
            f.close();
            if (this.opening !== f) return; // another world was picked meanwhile
            this.opening = null;
            throw e;
        }
        if (this.opening !== f) return f.close();
        this.opening = null;
        this.friend?.close();
        this.friend = f;
        f.start();
        await this.sync();
    }

    #friendEntries() {
        return (this.friends?.list() ?? []).map((f) => ({
            name: `shared:${f.id}`, label: f.name, time: null, playSeconds: null, modded: false, kind: 'shared', state: f.state, placeholder: false, hidden: false,
        }));
    }

    async saveOf(name) {
        const files = this.saves.find((w) => w.name === name)?.files;
        if (!files?.length || !this.server.loadSave) return null;
        return this.server.loadSave({files}).catch(() => null);
    }

    /** One world as a state to show: its last live state, or its newest save when that is clearly newer. */
    async build(name) {
        const s = this.server;
        const onServer = this.source.remote?.list().find((w) => w.name === name);
        const made = onServer ? this.source.remote.data?.(name) : null;
        if (made || this.source.build) {
            const r = made ?? await this.source.build(name);
            if (!r) return null;
            const bundle = s.dataBundle(r.data, {time: r.time}, {file: null, time: r.time, rates: 'game'}, r.live ? r.history : null);
            if (r.live) {
                if (this.feedDoctor?.name !== name) this.feedDoctor = {name, doctor: new Doctor(s.doctorOpts)};
                bundle.live.doctor = this.feedDoctor.doctor.update(r.data, bundle.live.areas, {now: r.time});
            }
            return {name, ...bundle, static: r.static, from: r.live ? 'live' : 'save', time: r.time};
        }
        // The dedicated server's newest save wins over an older one on this PC.
        const local = this.saves.find((w) => w.name === name);
        const fetched = onServer && (!local || onServer.time > local.time) ? await this.source.remote.save(name).catch(() => null) : null;
        const save = fetched ?? await this.saveOf(name);
        const last = s.cacheFile ? loadWorldState(s.cacheFile, name) : null;
        const layers = s.withCachedStatic(save?.static ?? staticLayers({}), name);
        // What the Progression, Inventory and Fluids pages read, from this world's save also when its last state is shown.
        const stored = save && {progression: save.progression, inventory: save.inventory, fluids: save.fluids, time: save.time ?? null};
        for (const l of layers.powerLines ?? []) {
            const w = save?.wires?.[l.id];
            if (w) Object.assign(l, w);
        }
        if (last && (!save || last.time >= save.time - SLACK_MS)) return {name, ...s.stateBundle(last), static: layers, stored, from: 'last', time: last.time};
        if (save) return {name, ...s.carry(s.saveBundle(save), last), static: layers, stored, from: 'save', time: save.time};
        return null;
    }

    /** Is this a world of this PC or of the dedicated server, with data to show? */
    known(name) {
        return this.#entries().some((w) => w.name === name && !w.placeholder);
    }

    /** Changes when a world has a newer save. */
    stamp(name) {
        return `${this.saves.find((w) => w.name === name)?.time}|${this.source.remote?.list().find((w) => w.name === name)?.time}`;
    }

    label(name) {
        return this.store.data.names[name] ?? name;
    }

    #entries() {
        const found = new Map([...this.saves, ...(this.source.fixed ?? [])].map((w) => [w.name, w]));
        for (const w of this.source.remote?.list() ?? []) {
            const here = found.get(w.name);
            found.set(w.name, {...here, ...w, time: Math.max(here?.time ?? 0, w.time), kind: 'server'});
        }
        for (const name of [this.server.health?.world, this.friend ? null : this.view?.name, this.playing]) {
            if (name && !found.has(name)) found.set(name, {name, time: null});
        }
        return [...found.values()].map((w) => ({
            name: w.name,
            label: this.label(w.name),
            time: w.time,
            playSeconds: w.playSeconds ?? null,
            modded: !!w.modded,
            kind: w.kind ?? 'local',
            placeholder: !!w.placeholder,
            hidden: this.store.data.hidden.includes(w.name),
        }));
    }

    status() {
        const s = this.server;
        const v = this.view;
        return {
            shown: v?.name ?? s.health?.world ?? null,
            followed: s.health?.world ?? null,
            playing: this.playing,
            source: this.playSource,
            pick: this.picked,
            away: !!v,
            owner: this.store.owner,
            from: v ? v.from : s.online ? 'live' : s.cached ? 'last' : s.save ? 'save' : null,
            time: v ? v.time : s.online ? null : s.cached?.time ?? s.save?.time ?? null,
            switchedFrom: this.switchedFrom,
            switchedAt: this.switchedAt,
            playingProblems: v && s.online ? s.alertEngine?.firing ?? 0 : 0,
            list: [...this.#entries(), ...this.#friendEntries()],
            friend: v?.friend ?? null, // {id, scope, state} while a friend's factory is shown
        };
    }

    /** Alerts are always about the followed world; while you look at another one, the title says which. */
    markAlerts(list, world = this.server.health?.world) {
        if (!world) return;
        for (const a of list) {
            if (a.server) continue; // about the dedicated server, not a world on this PC
            a.world = world;
            if (this.view) a.title = `${this.label(world)}: ${a.title}`;
        }
    }

    // GET /api/worlds: the list for the Worlds window, with what each is shown from and what Satiscope holds on it.
    async overview() {
        await this.scan();
        const s = this.server;
        const backups = s.backups ? await s.backups.list().catch(() => []) : [];
        return this.#entries().map((w) => {
            const last = s.cacheFile ? loadWorldState(s.cacheFile, w.name) : null;
            let from = null;
            if (w.name === s.health?.world && s.online) from = {kind: 'live', time: null};
            else if (last && (!w.time || last.time >= w.time - SLACK_MS)) from = {kind: 'last', time: last.time};
            else if (w.time) from = {kind: 'save', time: w.time};
            const folder = saveNameOf(`${w.name}.sav`);
            return {
                ...w,
                from,
                tasks: s.board?.taskCount(w.name) ?? null,
                historyDays: s.history?.daysOf(w.name) ?? 0,
                backups: backups.filter((b) => b.save === folder).length,
            };
        });
    }

    async pick(name) {
        if (sharedId(name)) {
            await this.#pickFriend(name);
            this.switchedFrom = null;
            return this.server.toPages('status', this.server.status());
        }
        if (name !== null) {
            const w = this.#entries().find((e) => e.name === name);
            if (!w || w.placeholder) throw new Error('Unknown world');
        }
        this.opening?.close();
        this.opening = null;
        this.friend?.close();
        this.friend = null;
        this.store.set({pick: name});
        this.switchedFrom = null;
        await this.sync();
        if (name !== null && name !== this.server.health?.world && this.view?.name !== name) throw new Error('Nothing to show for this world yet');
        this.server.broadcast('status', this.server.status());
    }

    edit(name, change) {
        if (sharedId(name)) throw new Error(HOST_ONLY);
        this.store.edit(name, change);
        this.server.broadcast('status', this.server.status());
    }

    /** Delete what Satiscope holds on a world. Game saves and save backups are never touched. */
    async remove(name) {
        const s = this.server;
        if (sharedId(name)) throw new Error(HOST_ONLY);
        if (name === this.playing || (s.online && name === s.health?.world)) throw new Error('Not while this world is being played');
        s.history?.deleteWorld(name);
        if (s.cacheFile) await deleteWorldState(s.cacheFile, name);
        s.areaIds.forget(name);
        s.board?.forget(name);
        s.players?.forget(name);
        await s.share?.forget?.(name);
        for (const key of ['areaEdits', 'floorNames']) {
            if (!s[key][name]) continue;
            const next = {...s[key]};
            delete next[name];
            s[key] = next;
            if (s.settingsFile) saveSetting(s.settingsFile, key, next);
        }
        this.store.forget(name);
        await this.sync();
        s.broadcast('status', s.status());
    }

    async folder(dir) {
        const s = this.server;
        const found = await listSaveWorlds(dir);
        if (!found.length) throw new Error('No world saves in that folder');
        s.saveDir = dir;
        if (s.backups) s.backups.saveDir = dir;
        if (s.repair) s.repair.saveDir = path.resolve(dir);
        if (s.settingsFile) saveSetting(s.settingsFile, 'saveDir', dir);
        await this.refresh();
        await s.refreshStatic().catch(() => {
        });
    }
}

export async function worldRoutes(worlds, p, req, res, {allowed, body, json}) {
    if (req.method === 'GET' && p === '/api/worlds') return json(res, await worlds.overview());
    if (req.method !== 'POST') return json(res, {error: 'Not found'}, 404);
    if (!allowed()) return json(res, {error: 'Not allowed'}, 403);
    const b = await body();
    if (!b) return undefined;
    const name = worldName(b.world);
    try {
        if (p === '/api/worlds/view') {
            if (b.world !== null && !name) return json(res, {error: 'world is needed (null follows the game)'}, 400);
            await worlds.pick(name);
        } else if (p === '/api/worlds/edit') {
            if (!name) return json(res, {error: 'world is needed'}, 400);
            const change = {};
            if (typeof b.label === 'string') change.label = b.label.trim().slice(0, 60);
            if (typeof b.hidden === 'boolean') change.hidden = b.hidden;
            worlds.edit(name, change);
        } else if (p === '/api/worlds/delete') {
            if (!name) return json(res, {error: 'world is needed'}, 400);
            await worlds.remove(name);
        } else if (p === '/api/worlds/folder') {
            if (typeof b.dir !== 'string' || !b.dir.trim()) return json(res, {error: 'dir is needed'}, 400);
            await worlds.folder(b.dir.trim());
        } else {
            return json(res, {error: 'Not found'}, 404);
        }
    } catch (e) {
        return json(res, {error: e.message}, 409);
    }
    return json(res, worlds.status());
}
