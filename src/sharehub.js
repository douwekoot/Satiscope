// Sharing per world (docs/sharing.md): one ShareGate (src/share.js) for every world you share, each with its own port,
// tunnel, address, links, sessions, options and Discord webhook. A gate belongs to one world for good, so picking or
// playing another world never changes what its link shows.
//
// Rules, don't weaken:
//  - A gate reads a WorldFeed, never the server. The feed gives the data of its own world or nothing.
//  - No two worlds share a host name: the browser would send one world's cookie to the other.
//  - A factory a friend shares with you is never shared on.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync} from 'node:fs';
import path from 'node:path';
import {ShareGate, SHARE_DEFAULTS, cleanShareSettings} from './share.js';
import {sharedId} from './friendworld.js';

// Our game mod listens here, fixed (MOD_HOST in src/livesource.js): a share port never takes it.
const MOD_PORT = 8093;

const idOf = (world) => createHash('sha256').update(world).digest('hex').slice(0, 16);

/** What a gate sees of the companion: one world, live while it is the followed one, else its last state or save. */
export class WorldFeed {
    constructor(server, world) {
        this.server = server;
        this.world = world;
        this.view = null; // WorldViews.build(world), while another world is followed
        this.stamp = null; // the save the view was built from
        this.worlds = true; // history is always asked for one world
        this.queue = Promise.resolve();
    }

    // The followed state, when it is this world's. While a poll could not name its world, the state from before it.
    get #own() {
        const s = this.server.held ?? this.server;
        return s.health?.world === this.world && s.live?.world === this.world ? s : null;
    }

    get own() {
        return !!this.#own;
    }

    get #state() {
        return this.#own ?? this.view;
    }

    get live() {
        return this.#state?.live ?? null;
    }

    get health() {
        return this.#state?.health ?? null;
    }

    get static() {
        const s = this.server.staticOf;
        return (this.own && s?.world === this.world ? s.layers : null) ?? this.view?.static ?? null;
    }

    get save() {
        return this.own ? this.server.save : this.view?.save ?? null;
    }

    get cached() {
        return this.own ? this.server.cached : this.view?.cached ?? null;
    }

    get online() {
        return this.own ? this.server.online : this.view?.from === 'live';
    }

    get alerts() {
        return this.mine(this.server.alerts);
    }

    get feed() {
        return this.own ? this.server.feed : [];
    }

    get summary() {
        return this.own ? this.server.summary : null;
    }

    get mode() {
        return this.server.mode;
    }

    get frmFeed() {
        return this.server.frmFeed;
    }

    get history() {
        const h = this.server.history;
        return h?.worlds === false ? null : h; // one that could not be split by world is not for friends
    }

    get forecastOpts() {
        return this.server.forecastOpts;
    }

    /** The alerts about this world, without those of a poll that could have mixed two worlds. */
    mine(alerts) {
        return alerts.filter((a) => a.world === this.world && !a.server && !a.unsure);
    }

    serveAsset(...args) {
        return this.server.serveAsset(...args);
    }

    broadcast(event, data) {
        this.server.broadcast(event, data);
    }

    /** Read the world's last state or newest save. A failed read keeps the earlier view. */
    load(stamp = null) {
        return (this.queue = this.queue.then(async () => {
            const view = await this.server.worlds.build(this.world).catch(() => null);
            return this.take(view, stamp);
        }));
    }

    take(view, stamp = null) {
        if (view?.live?.world !== this.world) return false;
        this.view = view;
        this.stamp = stamp;
        return true;
    }
}

export class ShareHub {
    /**
     * @param host the CompanionServer, with `worlds`
     * @param dir where each world's links and options are kept, <hash of world>.json and .discord.dat; null = memory
     * @param legacy {file, discord}: the one share.json and share-discord.dat from before worlds had their own
     * @param opts the settings key `share`: `port` and `cloudflared` for every world, the rest only for the legacy links
     * @param tunnel () => a new Tunnel; @param discord (file) => a new DiscordHook
     */
    constructor({host, dir = null, legacy = null, opts = {}, tunnel = null, discord = null, ...rest}) {
        this.host = host;
        this.dir = dir;
        this.make = {tunnel, discord, rest};
        try {
            this.config = cleanShareSettings(opts);
        } catch {
            this.config = {...SHARE_DEFAULTS}; // a bad config value must not stop the companion
        }
        this.gates = new Map(); // world -> ShareGate; gate.host is its WorldFeed
        this.#loadAll();
        this.legacy = legacy?.file && existsSync(legacy.file) ? legacy : legacy?.discord && existsSync(legacy.discord) ? legacy : null;
        this.ready = this.legacy ? new Promise((resolve) => (this.settled = resolve)) : Promise.resolve();
    }

    #file(world, ext = '.json') {
        return this.dir ? path.join(this.dir, idOf(world) + ext) : null;
    }

    #loadAll() {
        if (!this.dir || !existsSync(this.dir)) return;
        for (const f of readdirSync(this.dir)) {
            if (!/^[0-9a-f]{16}\.json$/.test(f)) continue;
            try {
                const {world} = JSON.parse(readFileSync(path.join(this.dir, f), 'utf8'));
                if (typeof world !== 'string' || `${idOf(world)}.json` !== f) continue;
                const gate = this.#gate(world);
                if (gate.forgotten) gate.publish(); // its links are still to be taken out of the link service
            } catch { /* unreadable: that world starts without links */
            }
        }
        // Earlier versions gave the second world the mod's port. A tunnel set up by hand points at it, so that one stays.
        for (const gate of this.gates.values()) {
            if (!gate.manual && gate.opts.port === MOD_PORT) gate.setOptions({port: this.#port()});
        }
    }

    #gate(world, {from, opts} = {}) {
        let gate = this.gates.get(world);
        if (gate) return gate;
        const {tunnel, discord, rest} = this.make;
        gate = new ShareGate({
            ...rest, world, from, host: new WorldFeed(this.host, world), file: this.#file(world),
            opts: opts ?? {port: this.config.port, cloudflared: this.config.cloudflared},
            tunnel: tunnel?.() ?? null, discord: discord?.(this.#file(world, '.discord.dat')) ?? null,
            about: () => this.#about(world), onStop: () => this.#drop(world),
        });
        this.gates.set(world, gate);
        return gate;
    }

    /**
     * The links from before worlds had their own go to `world`, the one they showed. Called once the worlds are known;
     * without any world they wait for the first one.
     */
    adopt(world) {
        const old = this.legacy;
        if (old && world) {
            this.legacy = null;
            const target = this.#file(world);
            if (existsSync(old.file) && !existsSync(target)) {
                this.gates.delete(world);
                const gate = this.#gate(world, {from: old.file, opts: this.config});
                if (!gate.fresh) { // it could be read
                    gate.fresh = true; // so that it is written to its own file
                    gate.keep();
                    if (existsSync(target)) rmSync(old.file, {force: true});
                }
            }
            const hook = this.#file(world, '.discord.dat');
            try {
                if (old.discord && existsSync(old.discord) && !existsSync(hook)) {
                    mkdirSync(this.dir, {recursive: true});
                    renameSync(old.discord, hook);
                    this.#gate(world).keep();
                }
            } catch { /* tried again at the next start */
            }
        }
        this.settled?.();
        if (!this.resumed) {
            this.resumed = true;
            this.resume().catch(() => {});
        }
    }

    /** Shares through satiscope.app stay on over a restart. */
    async resume() {
        for (const [world, gate] of this.gates) {
            if (gate.relayOn && !gate.host.own) await gate.host.load(this.host.worlds.stamp(world));
            await gate.resume().catch(() => {});
        }
    }

    // --- what the server tells ---
    /** Is any world shared now? */
    get on() {
        return [...this.gates.values()].some((g) => g.on);
    }

    serves(world) {
        return !!this.gates.get(world)?.on;
    }

    /** Every tunnel at once, for removing the tunnel program. */
    get tunnel() {
        const all = (what) => Promise.all([...this.gates.values()].map((g) => g.tunnel?.[what]()));
        return {stop: () => all('stop'), detect: () => all('detect')};
    }

    /** The states built for shared worlds that are not followed (area names are worked out again in them). */
    views() {
        return [...this.gates.values()].map((g) => g.host.view).filter(Boolean);
    }

    /** `world` stops being the followed one: friends keep its last state until its save is read. */
    leaving(world) {
        const gate = this.gates.get(world);
        if (!gate?.on || !gate.host.own) return;
        const {live, health, static: layers, cached, save} = gate.host;
        gate.host.take({live, health, static: layers, save, cached: cached ?? (save ? null : {time: Date.now(), world}), from: 'last'});
    }

    /** Bring what friends see of the worlds that are not followed up to date. `all`: also without a newer save. */
    async check({all = false} = {}) {
        for (const [world, gate] of this.gates) {
            const feed = gate.host;
            if (!gate.on) continue;
            if (feed.own) {
                if (this.host.staticOf?.world === world) feed.view = null;
                continue;
            }
            const stamp = this.host.worlds.stamp(world);
            if (!all && feed.view && feed.stamp === stamp) continue;
            if (await feed.load(stamp)) gate.onEvent('static', {at: Date.now()});
            if (!gate.on) this.#drop(world);
        }
    }

    /** New data of the dedicated server's world. */
    changed(world, view) {
        const gate = this.gates.get(world);
        if (!gate?.on) return;
        const before = gate.host.view?.static;
        if (gate.host.take(view, this.host.worlds.stamp(world)) && JSON.stringify(before) !== JSON.stringify(view.static)) gate.onEvent('static', {at: Date.now()});
    }

    #drop(world) {
        const feed = this.gates.get(world)?.host;
        if (feed) feed.view = null;
    }

    /** From the server's broadcast: each event goes only to the friends of the world it is about. */
    onEvent(event, data) {
        if (event === 'board') return void this.gates.get(data.world)?.onEvent(event, data);
        for (const gate of this.gates.values()) {
            if (!gate.on) continue;
            if (event === 'alerts') {
                const mine = gate.host.mine(data);
                if (mine.length) gate.onEvent(event, mine);
            } else if (gate.host.own && (event === 'tips' || (event === 'static' && this.host.staticOf?.layers === this.host.static))) gate.onEvent(event, data);
        }
    }

    /** Alerts to the Discord channel of the world they are about; a test goes to the world on show. */
    sendAlerts(list) {
        const followed = this.host.health?.world;
        const shown = this.host.shown.health?.world;
        for (const [world, gate] of this.gates) {
            const mine = list.filter((a) => world === (a.test ? shown : a.server ? followed : a.world));
            if (mine.length) gate.sendAlerts(mine);
        }
    }

    /** A deleted world stops being shared, and its links stop working. */
    async forget(world) {
        await this.gates.get(world)?.forget();
    }

    async close() {
        await Promise.all([...this.gates.values()].map((g) => g.close()));
    }

    // --- the host's side ---
    #about(world) {
        return {
            world, label: this.host.worlds.label(world),
            sharing: this.#sharing(),
        };
    }

    #sharing() {
        return [...this.gates].filter(([, g]) => g.on).map(([world, g]) => ({world, label: this.host.worlds.label(world), offAt: g.offAt, ...g.friendsNow()}));
    }

    // The first port that no other world keeps. A tunnel set up by hand points at it, so a world with one keeps its port.
    #port(from = this.config.port) {
        const used = new Set([this.host.port, MOD_PORT, ...[...this.gates.values()].filter((g) => !g.fresh).map((g) => g.opts.port)]);
        let p = from;
        while (p && used.has(p) && p < 65535) p++;
        return p;
    }

    // GET /api/share?world=, POST /api/share/* with `world` in the body (without it: the world on show).
    async hostRoutes(p, req, res, {url, allowed, body, json}) {
        await this.ready;
        const post = req.method === 'POST';
        if (post && !allowed()) return json(res, {error: 'Forbidden'}, 403);
        const b = post ? await body() : {world: url?.searchParams.get('world')};
        if (!b) return undefined;
        const asked = typeof b.world === 'string' && b.world ? b.world : null;
        const world = asked ?? (this.host.shown.friend ? null : this.host.shown.health?.world ?? null);
        if (!world || sharedId(world) || !(this.gates.has(world) || this.host.worlds.known(world))) {
            if (post || (asked && !sharedId(asked))) return json(res, {error: 'This world cannot be shared'}, 409);
            return json(res, {on: false, world: null, sharing: this.#sharing()});
        }
        const gate = this.#gate(world);
        if (gate.fresh) gate.opts.port = this.#port();
        if (post && p === '/api/share/address' && b.url != null) {
            const other = this.#withHost(b.url, world);
            if (other) return json(res, {error: `${this.host.worlds.label(other)} already uses this address. Each world needs its own.`}, 409);
        }
        if (post && p === '/api/share/start' && !gate.on && !gate.host.own && !await gate.host.load(this.host.worlds.stamp(world))) {
            return json(res, {error: 'Nothing to show for this world yet'}, 409);
        }
        if (post && !(p === '/api/share/tunnel' && b.action === 'check')) gate.keep();
        if (post && p === '/api/share/start') await this.#startOnFreePort(gate);
        const {world: _, ...rest} = b;
        return gate.hostRoutes(p, req, res, {allowed: () => true, body: async () => rest, json});
    }

    // Another program may hold the port. Without a tunnel that points at it, the next one does as well.
    async #startOnFreePort(gate) {
        for (let i = 0; i < 20 && !gate.on; i++) {
            try {
                return void await gate.start();
            } catch (e) {
                if (e?.code !== 'EADDRINUSE' || gate.manual) return; // the gate's own start says what is wrong
                gate.setOptions({port: this.#port(gate.opts.port + 1)});
            }
        }
    }

    // Cookies do not tell ports apart, so the port in the address makes no difference here.
    #withHost(url, world) {
        const name = (u) => {
            try {
                return new URL(String(u)).hostname;
            } catch {
                return null; // the gate says what is wrong with it
            }
        };
        const want = name(url);
        return want && [...this.gates].find(([w, g]) => w !== world && [g.manual, g.address].some((a) => a && name(a.url) === want))?.[0];
    }
}
