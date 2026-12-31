// Sharing with friends in co-op: a second, read-only listener for a tunnel (see docs/sharing.md).
//
// The listener binds 127.0.0.1 only, like every server here. The tunnel program on the host (cloudflared, Tailscale
// Serve) connects to it, so nothing listens on the network. It is off at every start. It has its own router with a
// fixed list of GET routes and never falls through to the main server's handler.
//
// Rules, don't weaken:
//  - A gate belongs to one world (src/sharehub.js). Friends read host.live, host.static, ... where `host` is that world's
//    WorldFeed, never host.shown (the world the host picked) and never another world.
//  - Friends never trigger work: replies come from small caches that rebuild at most every few seconds. No FRM
//    request, no custom SQLite range, nothing that grows with the number of friends.
//  - Friends have their own event stream. They never join the main server's `clients` map.
//  - The Host header must be the address the host set (the tunnel's host name).
//  - Anyone with that address is a guest: they see the gate's world and, only while the host has picked Editor, may
//    write the Work board. A friend's invite link gives a cookie with its own name and scope. Guests never get
//    inventories or plugin data, and Editor is never saved: it is Viewer again when sharing stops.
//  - The link for everyone (GENERAL) follows the tunnel but gives nothing more than the bare address does: opening it
//    makes no session and no cookie. It exists only once the host has copied it.
//  - Replies are fixed strings, never an error message from the code.
import http from 'node:http';
import zlib from 'node:zlib';
import {createHash, randomBytes} from 'node:crypto';
import {readFileSync, writeFileSync, renameSync, rmSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {resourcesOf, checkNeeds} from './resources.js';
import {forecastOf} from './forecast.js';
import {boardEvent} from './board.js';
import {MAX_BODY_BYTES} from './boardlimits.js';
import {dpapiProtectAsync, dpapiUnprotectAsync} from './updater.js';
import {DIRECTORY, MAX_ENTRIES, TUNNEL_HOST, buildRecord, hostKeys, keyOf, slotOf} from './directory.js';
import {RelayShare} from './relayhost.js';
import {linkSecrets} from './relayproto.js';

export const SHARE_DEFAULTS = {
    port: 8092, // the share listener (127.0.0.1)
    autoOffHours: 4, // sharing turns itself off after this long; 0 = never
    showInventory: false, // friends see what players carry
    expiryDays: 7, // default life of an invite
    cloudflared: null, // path to cloudflared when it is not on the PATH; settings file only, it names a program to run
    via: null, // 'relay' (satiscope.app) or 'tunnel'; null = satiscope.app for a new share, once there is a relay
};

// The website page that passes friends on to a tunnel (site/join/). null: links go straight to the tunnel.
export const JOIN_PAGE = 'https://satiscope.app/join/';
// The relay for sharing through satiscope.app (services/relay). null until it is deployed: sharing is then by tunnel only.
export const RELAY = null; // 'https://view.satiscope.app'
const GUEST_EDIT_MS = 4 * 3600000; // over the relay sharing stays on, so guests' Edit Work ends by itself
const SCOPES = ['read', 'board'];
const COOKIE = '__Host-sc_share';
const DAY = 86400000;
const EXPIRED = 'This invite has expired. Revoke it and add the friend again.';
const COOKIE_DAYS = 400; // browsers keep no cookie longer, so no session either
// expiresAt null: no end date. Anything else that is not a date in the future counts as expired.
const isExpired = (inv, t) => inv.expiresAt !== null && !(t <= inv.expiresAt);
const OPEN_BY_MS = DAY; // an invite link must be opened within 24 h of being made (or renewed)
const GENERAL = 'everyone'; // the id of the link for guests, beside the invites
const MAX_INVITES = MAX_ENTRIES - 1; // the link for everyone takes a place in the directory too
const MAX_SESSIONS = 3; // per invite; the oldest is dropped
const IN_USE_MS = 60000; // a session seen this recently is open somewhere (the app asks every 3 s)
const MAX_STREAMS = 3; // per session (per address for guests)
const MAX_INFLIGHT = 150; // below a quick tunnel's 200
const GUEST_INFLIGHT = 75; // guests (no invite link) never crowd out friends
const GUEST_STREAMS = 30;
const GUEST_RANGE = 86400000; // guests read at most a day of history
const MAX_BUCKETS = 5000;
const EVENTS = ['live', 'status', 'static', 'alerts', 'tips', 'board'];

// Every route of the main server (src/server.js #handle) must be decided here. test/share.test.js reads the source
// and fails when a route is in neither list, so a new GET is never exposed by accident.
export const ROUTES = {
    allow: ['/api/status', '/api/live', '/api/static', '/api/doctor', '/api/alerts', '/api/tips', '/api/forecast', '/api/resources',
        '/api/history', '/api/history/info', '/api/events', '/api/board', '/app/assets'],
    deny: ['/api/history/sessions', '/api/history/events', '/api/history/trains', '/api/history/items', '/api/history/recap', '/api/settings', '/api/floors/name', '/api/backups', '/api/backups/now', '/api/backups/restore', '/api/cache/clear', '/api/repair', '/api/areas/edit', '/api/plans/import',
        '/api/alerts/test', '/api/game/launch', '/api/game/quit', '/api/stop', '/api/update', '/api/update/check', '/api/update/install', '/api/update/token',
        '/api/refresh', '/api/flow', '/api/suggest', '/api/recipes', '/api/icon', '/api/progression', '/api/inventory', '/api/fluids', '/api/worlds', '/api/server', '/api/share', '/api/plugins', '/api/friend-factories', '/plugins', '/api/system/cloudflared', '/app', '/'],
};

/** Check and clean the options (POST /api/share/options, config key share). Throws RangeError on a bad value. */
export function cleanShareSettings(p, base = SHARE_DEFAULTS) {
    const out = {...base};
    if (p == null || typeof p !== 'object') throw new RangeError('Expected an object');
    for (const k of Object.keys(p)) {
        if (!(k in SHARE_DEFAULTS)) throw new RangeError(`Unknown option: ${k}`);
        const v = p[k];
        if (k === 'showInventory') {
            if (typeof v !== 'boolean') throw new RangeError('showInventory must be true or false');
        } else if (k === 'via') {
            if (v !== null && v !== 'relay' && v !== 'tunnel') throw new RangeError('via must be relay or tunnel');
        } else if (k === 'cloudflared') {
            if (v !== null && (typeof v !== 'string' || v.length > 400 || /[\r\n\0]/.test(v))) throw new RangeError('cloudflared must be a path or null');
        } else if (k === 'port') {
            if (!Number.isInteger(v) || v < 0 || v > 65535) throw new RangeError('port must be a port number');
        } else if (k === 'autoOffHours') {
            if (!Number.isFinite(v) || v < 0 || v > 72) throw new RangeError('autoOffHours must be 0 to 72');
        } else if (k === 'expiryDays') {
            if (!Number.isInteger(v) || v < 1 || v > 30) throw new RangeError('expiryDays must be 1 to 30');
        }
        out[k] = v;
    }
    return out;
}

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const token = (n = 32) => randomBytes(n).toString('base64url');

function fixed(res, code, text) {
    res.writeHead(code, {'Content-Type': 'application/json; charset=utf-8'});
    res.end(JSON.stringify({error: text}));
}

function jsonReply(res, data, code = 200) {
    res.writeHead(code, {'Content-Type': 'application/json; charset=utf-8'});
    res.end(JSON.stringify(data));
}

const JOIN_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>Satiscope</title></head><body style="margin:0;background:#1a1a1c;color:#d4d4d4;font:14px Roboto,system-ui,sans-serif">'
    + '<p id="m" style="padding:24px">Opening your link.</p><script src="/share/join.js"></script></body></html>';
// app=1 comes from the website's join page, once per host: the app then offers to open the factory in Satiscope
// (web/src/appoffer.jsx). The link waits in this tab only until the page has read it.
const JOIN_JS = `(function(){var q=new URLSearchParams(location.hash.slice(1)),t=q.get('t');history.replaceState(null,'','/join');`
    + `var m=document.getElementById('m');if(!t){m.textContent='This link is incomplete.';return;}`
    + `fetch('/share/redeem',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({t:t})})`
    + `.then(function(r){if(r.ok){if(q.get('app')==='1'){try{sessionStorage.setItem('satiscope.offer',JSON.stringify({h:q.get('h'),t:t}));}catch(e){}}location.replace('/');}`
    + `else if(r.status===409){m.textContent='This link is open on 3 devices. Close Satiscope on one of them, wait a minute and open the link again.';}else{throw 0;}})`
    + `.catch(function(){m.textContent='This link does not work. Ask the host for a new one.';});})();`;

// What a friend may load from the app's files (the page itself, its bundle, the world map and item icons, the map worker).
const MAP_IMAGE = /^\/assets\/[\w-]+\.jpg$/;
const ASSET = /^\/(?:app\/assets\/[\w.-]+\.(?:js|css|woff2?|svg|gif)|ink\.js|assets\/[\w-]+\.jpg|assets\/res\/[\w-]+\.png)$/;

const MAX_BACKLOG = 8 * 1024 * 1024; // bytes one event stream may leave unread

/** Alerts and tips as the share port may show them: nothing about the dedicated server, and no plugin data for guests. */
const visible = (event, list, guest) => (event !== 'alerts' && event !== 'tips' ? list
    : list.filter((x) => !x.server && !(guest && String(x.topic ?? x.key ?? '').startsWith('plugin:'))));

export class ShareGate {
    /**
     * @param host what friends see (live, static, alerts, feed, health, online, save, cached, history, forecastOpts, summary,
     *   serveAsset): one world's WorldFeed (src/sharehub.js), or the CompanionServer when it knows no worlds
     * @param world the world this gate is for; null without worlds. Its options are then kept in `file` too
     * @param from read the links from this file instead of `file` (links from before worlds had their own)
     * @param about optional () => more fields for info(); @param onStop optional, called when sharing went off
     * @param file where invites are kept (hashes only); null = memory
     * @param board optional { read(world), write(world, body, who) -> { status, body } } (src/board.js)
     * @param saveOptions optional (options) => void, persists the options in the settings file
     * @param tunnel optional Tunnel (src/tunnel.js)
     */
    constructor({host, file = null, opts = {}, version = null, board = null, saveOptions = null, tunnel = null, discord = null, now = Date.now,
                    protect = process.platform === 'win32' ? dpapiProtectAsync : null, unprotect = dpapiUnprotectAsync, joinPage = JOIN_PAGE,
                    directory = DIRECTORY, fetch = globalThis.fetch, world = null, from = null, about = null, onStop = null,
                    relay = RELAY, relayOpts = null}) {
        this.host = host;
        this.file = file;
        try {
            this.opts = cleanShareSettings(opts);
        } catch {
            this.opts = {...SHARE_DEFAULTS}; // a bad config value must not stop the companion
        }
        this.world = world;
        this.about = about;
        this.onStop = onStop;
        this.fresh = true; // nothing of it was ever kept
        this.forgotten = false; // the world was deleted: the file goes once the link service has dropped its links
        this.turn = Promise.resolve(); // starting and stopping, one at a time
        this.version = version;
        this.board = board;
        this.saveOptions = saveOptions;
        this.tunnel = tunnel;
        this.discord = discord; // DiscordHook (src/discord.js): alerts to the host's channel
        this.now = now;
        this.joinPage = joinPage;
        this.directory = joinPage ? directory : null; // the link directory (src/directory.js); null = links as before
        this.fetch = fetch;
        this.keys = null; // this host's signing key for the directory
        this.savedKey = null; // {pub, enc} on disk
        this.seq = 0;
        this.publishing = null;
        this.publishAgain = false;
        this.published = ''; // what the directory holds, to skip a write that changes nothing
        this.publishedAt = 0;
        this.publishFails = 0;
        this.keyFails = 0;
        this.publishError = null;
        this.lastTo = null; // the last tunnel host: a revoke with the tunnel off still has an address to publish
        this.protect = protect; // encrypts invite tokens so a link can be copied again; null = kept in memory only
        this.unprotect = unprotect;
        this.tokens = new Map(); // invite id -> token, this run only
        this.guestAccess = 'read'; // what anyone with the address may do: 'read' | 'board'; never saved
        this.http = null;
        this.port = null;
        this.offAt = null;
        this.address = null; // { url, host, tunnel }
        this.manual = null; // the address set by hand: a tunnel's own one takes its place only while the tunnel runs
        this.invites = new Map();
        this.general = null; // the link for everyone: an invite's token fields, without a name or sessions
        this.sessions = new Map(); // sha(session token) -> { inviteId, createdAt, lastSeen }
        this.streams = new Set();
        this.buckets = new Map();
        this.cache = new Map();
        this.histCache = new Map();
        this.guestHist = new Map();
        this.histBudgets = {friend: {n: 0, at: 0}, guest: {n: 0, at: 0}};
        this.inflight = 0;
        this.guestInflight = 0;
        this.relayUrl = relay;
        this.relayOpts = relayOpts; // tests: how often the relay is told, another WebSocket
        this.relay = null; // RelayShare, while this world is shared through satiscope.app
        this.relayState = null; // its keys and numbers, kept in `file`
        this.relayOn = false; // the switch: it stays on over a restart
        this.histParts = {};
        this.tunnelLinks = false; // it had tunnel links before there was a relay: it stays on the tunnel
        this.#load(from ?? file);
        if (tunnel) {
            tunnel.on('url', (url) => this.setAddress(url, {tunnel: true}));
            tunnel.on('stop', () => this.address?.tunnel && (this.address = this.manual));
        }
    }

    // --- state on disk (hashes only) ---
    #load(file) {
        if (!file) return;
        try {
            const raw = JSON.parse(readFileSync(file, 'utf8'));
            this.fresh = false;
            for (const i of raw.invites || []) this.invites.set(i.id, i);
            for (const s of raw.sessions || []) this.sessions.set(s.hash, {inviteId: s.inviteId, createdAt: s.createdAt, lastSeen: s.lastSeen || 0, host: s.host});
            if (raw.general?.tokenHash) this.general = {...raw.general, id: GENERAL, expiresAt: null};
            this.savedKey = raw.hostKey ?? null;
            this.seq = raw.seq || 0;
            this.lastTo = raw.lastTo ?? null;
            if (raw.address?.url) this.address = this.manual = {...raw.address, tunnel: false};
            this.forgotten = raw.forgotten === true;
            this.relayState = raw.relay ?? null;
            this.relayOn = raw.relayOn === true && !!this.relayUrl;
            if (raw.options) this.opts = cleanShareSettings({...raw.options, cloudflared: this.opts.cloudflared}, this.opts);
            this.tunnelLinks = !raw.relay && !!(this.invites.size || this.general || this.manual);
        } catch { /* no file yet, or unreadable: start empty */
        }
    }

    /** From now on this world has links or options of its own. */
    keep() {
        if (!this.fresh && !this.forgotten) return;
        this.fresh = this.forgotten = false;
        this.#save();
    }

    #save() {
        if (!this.file || (this.forgotten && this.fresh)) return;
        try {
            mkdirSync(path.dirname(this.file), {recursive: true});
            const tmp = `${this.file}.tmp`;
            writeFileSync(tmp, JSON.stringify({
                version: 1,
                ...(this.world ? {world: this.world, options: {...this.opts, cloudflared: undefined}, forgotten: this.forgotten} : null),
                address: this.manual ? {url: this.manual.url, host: this.manual.host} : null,
                invites: [...this.invites.values()],
                general: this.general,
                sessions: [...this.sessions].map(([hash, s]) => ({hash, inviteId: s.inviteId, createdAt: s.createdAt, lastSeen: s.lastSeen, host: s.host})),
                hostKey: this.savedKey, seq: this.seq, lastTo: this.lastTo,
                ...(this.relayState ? {relay: this.relayState, relayOn: this.relayOn} : null),
            }), {mode: 0o600});
            renameSync(tmp, this.file);
        } catch { /* the invites then last until the companion stops */
        }
    }

    // --- the host's side (main port, POST routes need the same-origin guard) ---
    get on() {
        return !!this.http || this.relayOn;
    }

    /** Which way friends reach this world now: 'relay' (satiscope.app) or 'tunnel'. */
    get via() {
        if (!this.relayUrl) return 'tunnel';
        return this.opts.via ?? (this.tunnelLinks ? 'tunnel' : 'relay');
    }

    // Once a share goes through satiscope.app it stays so until the host picks a tunnel.
    #relayShare() {
        this.opts = {...this.opts, via: 'relay'};
        return (this.relay ??= this.#newRelay());
    }

    #invitesInfo() {
        const t = this.now();
        const live = new Set([...[...this.streams].map((s) => s.inviteId), ...this.relay?.watching ?? []]);
        return [...this.invites.values()].map((i) => ({
            id: i.id, name: i.name, scope: i.scope, createdAt: i.createdAt, expiresAt: i.expiresAt,
            opened: !!i.openedAt, lastSeen: i.lastSeen, expired: isExpired(i, t),
            online: live.has(i.id) || (i.lastSeen && t - i.lastSeen < 60000),
        }));
    }

    info() {
        return {
            on: this.on,
            port: this.port,
            via: this.via,
            relayAvailable: !!this.relayUrl,
            relay: this.via === 'relay' ? this.relay?.info() ?? {state: 'off', watchers: 0, sentAt: null, error: null} : null,
            address: this.address?.url ?? null,
            addressFromTunnel: !!this.address?.tunnel,
            offAt: this.offAt,
            guestAccess: this.guestAccess,
            lastingGuestLink: this.#lasting(),
            directoryError: this.publishError,
            options: {...this.opts},
            tunnel: this.#tunnelInfo(),
            discord: this.discord?.info() ?? null,
            invites: this.#invitesInfo(),
            ...this.about?.(),
        };
    }

    /** For the strip at the top of the app: friends who opened their link, and how many look now. */
    friendsNow() {
        const mine = this.#invitesInfo().filter((i) => i.opened && !i.expired);
        return {friends: mine.length, online: mine.filter((i) => i.online).length};
    }

    #tunnelInfo() {
        const t = this.tunnel?.info() ?? null;
        // Lasting links follow to the next address by themselves.
        return this.directory && t?.message ? {...t, message: t.message.replace(' and send friends a new link', '')} : t;
    }

    /** Set the address friends use (the tunnel's URL). Only https, or http on a loopback name for tests. */
    setAddress(url, {tunnel = false} = {}) {
        let u;
        try {
            u = new URL(String(url));
        } catch {
            throw new RangeError('That is not an address');
        }
        const loop = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
        if (!(u.protocol === 'https:' || (u.protocol === 'http:' && loop))) throw new RangeError('The address must start with https://');
        if (u.username || u.password) throw new RangeError('The address must not hold a name or password');
        this.address = {url: u.origin, host: u.host.toLowerCase(), tunnel};
        if (!tunnel) this.manual = this.address;
        this.#save();
        this.publish();
        return this.address.url;
    }

    clearAddress() {
        this.address = this.manual = null;
        this.#save();
    }

    /** Can the join page open this address? */
    #joinable() {
        return !!this.joinPage && !!this.address?.url.startsWith('https:') && TUNNEL_HOST.test(this.address.host);
    }

    /** Does a link made now follow to the next address? */
    #lasting() {
        return this.via === 'relay' || (!!this.directory && this.#joinable());
    }

    #link(tok) {
        if (this.via === 'relay') return `${this.relayUrl}/#h=${this.relay.shareId}&t=${tok}`;
        const a = this.address;
        if (this.#joinable()) {
            const h = this.directory && this.keys ? `h=${this.keys.id}&` : '';
            return `${this.joinPage}#${h}to=${a.host}&t=${tok}`;
        }
        return `${this.address?.url ?? ''}/join#t=${tok}`;
    }

    async createInvite({name, scope = 'read', days} = {}) {
        const n = typeof name === 'string' ? name.trim() : '';
        if (!n || n.length > 40 || /[\r\n\0]/.test(n)) throw new RangeError('Give the friend a name of up to 40 characters');
        if (/^(guest|host)$/i.test(n)) throw new RangeError('Pick another name');
        if (!SCOPES.includes(scope)) throw new RangeError('Access must be read or board');
        const d = days === undefined ? this.opts.expiryDays : days;
        if (!Number.isInteger(d) || d < 0 || d > 30) throw new RangeError('Days must be 1 to 30, or 0 for no end date');
        if (this.invites.size >= MAX_INVITES) throw new RangeError('Revoke an invite first');
        const t = this.now();
        const tok = token();
        const inv = {
            id: randomBytes(6).toString('hex'), name: n, scope, tokenHash: sha(tok), createdAt: t, expiresAt: d ? t + d * DAY : null,
            openBy: t + OPEN_BY_MS, openedAt: null, lastSeen: null, rev: 1,
        };
        if (this.via === 'relay') await this.#relayShare().open();
        this.invites.set(inv.id, inv);
        await this.#keep(inv, tok);
        await this.#hostKey();
        this.publish();
        await this.#relayLinks();
        return {id: inv.id, link: this.#link(tok)};
    }

    // An invite, or the link for everyone, which rotate() keeps once it has a token.
    #entry(id) {
        const inv = id === GENERAL ? this.general ?? {id, expiresAt: null} : this.invites.get(id);
        if (!inv) throw new RangeError('Unknown invite');
        return inv;
    }

    #live() {
        const t = this.now();
        return [...this.invites.values()].filter((i) => i.slot && !isExpired(i, t));
    }

    // The token stays in memory and, encrypted for this Windows user, on disk, so the host can copy the link again.
    async #keep(inv, tok) {
        this.tokens.set(inv.id, tok);
        delete inv.tokenEnc;
        delete inv.tokenOpened;
        inv.slot = slotOf(tok);
        inv.linkKey = keyOf(tok); // reads this host's address from the directory, nothing else
        delete inv.relayKeys;
        // Without DPAPI the token cannot be read back after a restart, so what the relay needs is kept beside it.
        if (!this.protect && this.relayUrl && this.via === 'relay') inv.relayKeys = await linkSecrets(tok, this.relay.shareId);
        this.#save();
        if (!this.protect) return;
        try {
            const enc = await this.protect(tok);
            if (inv.tokenHash !== sha(tok)) return; // replaced meanwhile
            inv.tokenEnc = enc;
            this.#save();
        } catch { /* the link can then be copied until the companion stops */
        }
    }

    /**
     * The invite's current link again, open for another 24 h. An invite whose token cannot be read back (made before
     * links were kept) gets a new one: `renewed`, and the old link stops working. The link for everyone is made here
     * the first time, and is the plain address where no link can follow it. With `show` a link in use is never replaced:
     * the answer is then null.
     */
    async link(id, {show = false} = {}) {
        const inv = this.#entry(id);
        if (isExpired(inv, this.now())) throw new RangeError(EXPIRED);
        const relay = this.via === 'relay';
        if (relay) await this.#relayShare().open();
        else if (!this.address) throw new RangeError('Start a tunnel or set an address first');
        if (id === GENERAL && !this.#lasting()) return {id, link: this.address.url};
        let tok = this.tokens.get(id);
        if (!tok && inv.tokenEnc) {
            try {
                tok = await this.unprotect(inv.tokenEnc);
            } catch {
                throw new RangeError('The link could not be read. Make a new link.');
            }
        }
        if (!tok || sha(tok) !== inv.tokenHash) {
            const first = !inv.tokenHash;
            if (show && !first) return {id, link: null};
            const made = await this.rotate(id);
            return first ? made : {...made, renewed: true};
        }
        inv.openBy = this.now() + OPEN_BY_MS;
        if (!inv.slot) { // made before links had a slot
            inv.slot = slotOf(tok);
            inv.linkKey = keyOf(tok);
        }
        this.#save();
        await this.#hostKey();
        this.publish();
        await this.#relayLinks();
        return {id, link: this.#link(tok)};
    }

    /**
     * A new link for the same friend. The old link stops working. Sessions that are already open stay, except without an
     * end date: nothing else would ever end the session of someone who got hold of the old link.
     */
    async rotate(id) {
        const inv = this.#entry(id);
        if (isExpired(inv, this.now())) throw new RangeError(EXPIRED);
        if (id === GENERAL) {
            if (!this.#lasting()) throw new RangeError('Start a tunnel first');
            if (this.#live().length >= MAX_ENTRIES) throw new RangeError('Revoke a friend link first'); // 20 from before 1.1
            this.general = inv;
        }
        if (this.via === 'relay') await this.#relayShare().open();
        const tok = token();
        const replaced = !!inv.tokenHash;
        if (inv.expiresAt === null) this.#signOut(id);
        inv.tokenHash = sha(tok);
        inv.openBy = this.now() + OPEN_BY_MS;
        inv.rev = (inv.rev ?? 1) + 1;
        inv.openedAt = null;
        await this.#keep(inv, tok);
        await this.#hostKey();
        this.publish();
        await this.#relayLinks({rotate: replaced}); // the old link must read nothing more
        return {id, link: this.#link(tok)};
    }

    // --- the link directory ---
    async #hostKey() {
        if (!this.directory || this.keys) return;
        if (this.savedKey?.enc && this.unprotect) {
            try {
                this.keys = hostKeys({pub: this.savedKey.pub, secret: await this.unprotect(this.savedKey.enc)});
                return;
            } catch {
                // One failed read must not cost every friend their link: a new key only when it stays unreadable.
                if (++this.keyFails < 3) return;
            }
        }
        const keys = hostKeys();
        const enc = this.protect ? await this.protect(keys.secret).catch(() => null) : null;
        if (this.keys) return; // another call made it meanwhile
        this.keys = keys;
        this.savedKey = enc ? {pub: keys.pub, enc} : null;
        this.#save();
    }

    /** Publish the address for every live invite and the link for everyone. Calls while one runs are folded into one more run. */
    publish() {
        if (!this.directory) {
            if (this.forgotten) this.#remove();
            return Promise.resolve();
        }
        if (this.publishing) {
            this.publishAgain = true;
            return this.publishing;
        }
        clearTimeout(this.retryTimer);
        this.publishing = (async () => {
            do {
                this.publishAgain = false;
                await this.#publishOnce();
            } while (this.publishAgain);
            if (this.forgotten && !this.publishError) this.#remove();
        })().finally(() => (this.publishing = null));
        return this.publishing;
    }

    async #publishOnce() {
        const a = this.address;
        if (a && TUNNEL_HOST.test(a.host)) this.lastTo = a.host;
        if (!this.lastTo || (!this.invites.size && !this.general && !this.seq)) return; // seq: something was published once
        try {
            await this.#hostKey();
            if (!this.keys) throw new Error('key');
            const live = [...this.#live(), ...(this.general?.slot ? [this.general] : [])].slice(0, MAX_ENTRIES); // friends first
            const what = `${this.lastTo}|${live.map((i) => i.slot).sort().join(',')}`;
            // Written again once a day, since the directory drops a record nobody renews for 30 days.
            if (what === this.published && this.now() - this.publishedAt < DAY) return;
            for (let tries = 0; tries < 2; tries++) {
                this.seq = Math.max(this.seq + 1, this.now());
                const record = buildRecord(this.keys, this.seq, live.map((i) => ({slot: i.slot, key: i.linkKey})), this.lastTo);
                const r = await this.fetch(`${this.directory}/v1/${this.keys.id}`, {method: 'PUT', body: JSON.stringify(record), signal: AbortSignal.timeout(10000)});
                if (r.ok) {
                    this.published = what;
                    this.publishedAt = this.now();
                    this.publishError = null;
                    this.publishFails = 0;
                    this.#save();
                    return;
                }
                if (r.status !== 409) break;
                this.seq = Number((await r.json()).seq) || this.seq; // an older share.json: jump past what is stored
            }
            throw new Error('refused');
        } catch {
            this.publishError = 'Could not update the satiscope.app links. Links made at an earlier address may not work yet.';
            this.retryTimer = setTimeout(() => this.publish(), Math.min(3600000, 60000 * 2 ** this.publishFails++));
            this.retryTimer.unref?.();
        }
    }

    #remove() {
        if (this.relayState?.off && !this.relayState.gone && this.relayUrl) return; // the relay still has a copy to delete
        this.fresh = true;
        try {
            if (this.file) rmSync(this.file, {force: true});
        } catch { /* in use: it holds no links any more and goes at the next start */
        }
    }

    /** The world was deleted: stop, and take every link back. The file stays until the link service has dropped them too. */
    async forget() {
        await this.stop();
        this.forgotten = true;
        for (const id of [...this.invites.keys()]) this.#signOut(id);
        this.invites.clear();
        this.sessions.clear();
        this.tokens.clear();
        this.general = this.address = this.manual = null;
        this.opts = {...SHARE_DEFAULTS, port: this.opts.port, cloudflared: this.opts.cloudflared};
        this.discord?.clear();
        this.#save();
        this.publish().catch(() => {});
    }

    /** Alerts for the host's Discord channel, if one is set. */
    sendAlerts(list) {
        this.discord?.send(list).catch(() => {});
    }

    setGuestAccess(access) {
        if (!SCOPES.includes(access)) throw new RangeError('Access must be read or board');
        if (access === 'board' && this.guestAccess !== 'board') this.board?.backup?.(this.#world()); // a copy from before strangers can write
        this.guestAccess = access;
        clearTimeout(this.guestTimer);
        if (access === 'board' && this.via === 'relay') {
            this.guestTimer = setTimeout(() => this.setGuestAccess('read'), GUEST_EDIT_MS);
            this.guestTimer.unref?.();
        }
        this.#relayLinks().catch(() => {});
    }

    revoke(id) {
        if (!this.invites.delete(id)) throw new RangeError('Unknown invite');
        this.tokens.delete(id);
        this.#signOut(id);
        this.#save();
        this.publish();
        this.#relayLinks({rotate: true}).catch(() => {});
    }

    #signOut(id) {
        for (const [h, s] of this.sessions) if (s.inviteId === id) this.sessions.delete(h);
        for (const s of [...this.streams]) if (s.inviteId === id) this.#closeStream(s);
    }

    setOptions(patch) {
        const next = cleanShareSettings(patch, this.opts);
        const rearm = next.autoOffHours !== this.opts.autoOffHours;
        const hidden = this.opts.showInventory && !next.showInventory;
        const shown = !this.opts.showInventory && next.showInventory;
        if (next.via !== this.opts.via && this.on) throw new RangeError('Turn sharing off first');
        this.opts = next;
        if (hidden || shown) this.#relayLinks({rotate: hidden}).catch(() => {});
        this.cache.clear(); // inventories may now show or hide
        if (this.on && rearm) this.#armAutoOff();
        this.saveOptions?.({...next});
        if (this.world) this.#save();
        return {...next};
    }

    // One at a time: two starts at once would leave a listener that nothing can stop.
    #inTurn(fn) {
        return (this.turn = this.turn.catch(() => {}).then(fn));
    }

    start() {
        return this.#inTurn(() => this.#start());
    }

    stop() {
        return this.#inTurn(() => this.#stop());
    }

    // --- through satiscope.app (src/relayhost.js) ---
    #newRelay() {
        return new RelayShare({
            relay: this.relayUrl, state: this.relayState, protect: this.protect, unprotect: this.unprotect, now: this.now, ...this.relayOpts,
            save: (state) => {
                this.relayState = state;
                this.#save();
            },
            links: () => this.#relayList(),
            collect: () => this.#parts(),
            onEdit: (id, change) => this.#editFromRelay(id, change),
            onOpened: (id, rev, at) => {
                const inv = this.invites.get(id);
                if (!inv || (inv.rev ?? 1) !== rev || inv.openedAt) return;
                inv.openedAt = inv.lastSeen = at;
                this.#save();
            },
            onChange: () => {
                const t = this.now();
                for (const id of this.relay?.watching ?? []) if (this.invites.has(id)) this.invites.get(id).lastSeen = t;
            },
            onGone: () => this.forgotten && this.#remove(),
        });
    }

    /** The links the relay has to know about, with the secrets each one's token gives. */
    async #relayList() {
        const t = this.now();
        const list = [...this.invites.values()].filter((i) => !isExpired(i, t));
        if (this.general?.tokenHash) list.push(this.general);
        const out = [];
        for (const inv of list) {
            let secrets = inv.relayKeys;
            if (!secrets) {
                try {
                    const tok = this.tokens.get(inv.id) ?? (inv.tokenEnc ? await this.unprotect(inv.tokenEnc) : null);
                    if (!tok || sha(tok) !== inv.tokenHash) continue; // made before links were kept: Make new link
                    this.tokens.set(inv.id, tok);
                    secrets = await linkSecrets(tok, this.relay.shareId);
                } catch {
                    continue;
                }
            }
            const general = inv.id === GENERAL;
            out.push({
                id: inv.id, rev: inv.rev ?? 1, general, scope: general ? this.guestAccess : inv.scope,
                sets: general ? ['guest'] : ['guest', 'friend', ...(this.opts.showInventory ? ['inv'] : [])],
                expiresAt: inv.expiresAt, openBy: general ? 0 : inv.openBy, openedAt: general ? null : inv.openedAt, ...secrets,
            });
        }
        this.relayExpired = [...this.invites.values()].filter((i) => isExpired(i, t)).length;
        return out;
    }

    async #relayLinks(opts) {
        if (this.relayOn) await this.relay?.publish(opts);
    }

    // One day of history in two-minute steps for everyone, a month in half hours for friends; worked out again only now and then.
    #historyPart(key, range, step, every) {
        const h = this.host;
        if (!h.history || (h.worlds && !h.health)) return null;
        const t = this.now();
        const kept = this.histParts[key];
        if (kept && t - kept.at < every) return kept.value;
        const world = this.world ?? (h.worlds ? h.health?.world : undefined);
        const {t: times, series} = h.history.query({world, from: t - range, to: t, stepSeconds: step});
        const value = {info: h.history.info(world), t: times, series};
        this.histParts[key] = {at: t, value};
        return value;
    }

    /** What the relay gets: the same things a friend reads over a tunnel, split by who may see them. */
    #parts() {
        const h = this.host;
        const online = !!h.online;
        const live = h.live;
        const parts = {};
        try {
            parts.board = this.board?.read(this.#world());
        } catch { /* the board file cannot be read: the relay keeps the last one */
        }
        if (live || h.health) {
            let forecast = null;
            try {
                forecast = this.#forecastData();
            } catch { /* no history for it */
            }
            parts.head = {status: this.#statusOf(), forecast, tips: visible('tips', h.feed, true)};
        }
        if (h.static) parts.static = h.static;
        parts.history = this.#historyPart('day', DAY, 120, 60000);
        parts.history31 = this.#historyPart('month', 31 * DAY, 1800, 600000);
        if (live) {
            const players = live.players;
            parts.live = this.#liveOf(true);
            parts.extra = {plugins: live.plugins ?? [], alerts: visible('alerts', h.alerts, false), tips: visible('tips', h.feed, false)};
            if (this.opts.showInventory && Array.isArray(players)) parts.inv = {players: players.map((p) => ({name: p.name, inv: p.inv}))};
        }
        return {parts, online};
    }

    async #editFromRelay(id, change) {
        const guest = id === GENERAL;
        const inv = guest ? this.general : this.invites.get(id);
        const scope = guest ? this.guestAccess : inv && !isExpired(inv, this.now()) ? inv.scope : null;
        if (!this.board || scope !== 'board') return {status: 403, body: {error: guest ? 'The host lets you view only' : 'Your link is read-only'}};
        if (guest && !this.#take('write:guests', 0.2, 10)) return {status: 429, body: {error: 'Too many changes. Wait a moment.'}};
        if (!change || typeof change !== 'object') return {status: 400, body: {error: 'The board change could not be read'}};
        return this.#writeBoard(change, guest ? 'Guest' : inv.name);
    }

    #writeBoard(change, name) {
        const world = this.#world();
        // An edit made in another world is refused, never written over this world's board.
        if (change.world !== undefined && change.world !== world) return {status: 409, body: {error: 'The host plays another world now. Your last change was not saved.'}};
        const r = this.board.write(world, change, {name});
        if (r.status === 200) this.host.broadcast('board', boardEvent(world, r.body)); // the host's pages and every friend
        return r;
    }

    async #start() {
        if (this.via === 'relay') {
            this.relayOn = true;
            const relay = this.#relayShare();
            this.#save();
            await relay.start();
            this.sweepTimer ??= setInterval(() => this.#sweep(), 600000);
            this.sweepTimer.unref?.();
            return this.info();
        }
        if (this.http) return this.info();
        const srv = http.createServer({requestTimeout: 15000, headersTimeout: 10000, keepAliveTimeout: 5000, maxHeaderSize: 16384},
            (req, res) => this.#handle(req, res).catch(() => (res.headersSent ? res.end() : fixed(res, 500, 'Something went wrong'))));
        srv.maxConnections = 200;
        await new Promise((resolve, reject) => {
            srv.once('error', reject);
            srv.listen(this.opts.port, '127.0.0.1', resolve);
        });
        this.http = srv;
        this.port = srv.address().port;
        this.#armAutoOff();
        this.publish(); // an address set by hand is there already
        this.pushTimer = setInterval(() => this.#pushState(), 2000);
        this.beatTimer = setInterval(() => this.#beat(), 20000);
        this.sweepTimer = setInterval(() => this.#sweep(), 600000);
        for (const t of [this.pushTimer, this.beatTimer, this.sweepTimer]) t.unref?.();
        return this.info();
    }

    #armAutoOff() {
        clearTimeout(this.offTimer);
        this.offAt = null;
        if (this.opts.autoOffHours > 0) {
            const ms = this.opts.autoOffHours * 3600000;
            this.offAt = this.now() + ms;
            this.offTimer = setTimeout(() => this.stop(), ms);
            this.offTimer.unref?.();
        }
    }

    async #stop() {
        clearTimeout(this.offTimer);
        clearInterval(this.pushTimer);
        clearInterval(this.beatTimer);
        clearInterval(this.sweepTimer);
        this.offAt = null;
        this.guestAccess = 'read';
        clearTimeout(this.guestTimer);
        this.sweepTimer = null;
        if (this.relayOn) {
            this.relayOn = false;
            this.#save();
            if (this.relayUrl) await this.#relayShare().stop();
        }
        for (const s of [...this.streams]) this.#closeStream(s);
        const srv = this.http;
        this.http = null;
        this.port = null;
        if (this.address?.tunnel) this.address = this.manual;
        const closed = srv && new Promise((resolve) => {
            srv.close(() => resolve()); // first: the port must be free when sharing is switched on again
            srv.closeAllConnections?.();
        });
        await this.tunnel?.stop(); // a tunnel left running would keep an address nobody is shown
        await closed;
        this.cache.clear();
        this.onStop?.();
        return this.info();
    }

    /** The companion stops. A share through satiscope.app keeps its latest data there and stays on. */
    async close() {
        clearTimeout(this.retryTimer);
        if (this.relayOn) {
            clearInterval(this.sweepTimer);
            clearTimeout(this.guestTimer);
            return void await this.relay?.close();
        }
        this.relay?.close();
        await this.stop();
    }

    /** At the start of the companion: go on sharing through satiscope.app, or delete a copy that is still there. */
    async resume() {
        if (this.relayOn && this.via === 'relay') return void await this.start();
        if (this.relayState?.off && !this.relayState.gone && this.relayUrl) await this.#relayShare().resume();
    }

    // POST /api/share/{start,stop,address,invite,rotate,revoke,options,tunnel}, GET /api/share
    async hostRoutes(p, req, res, {allowed, body, json}) {
        if (req.method === 'GET' && p === '/api/share') return json(res, this.info());
        if (req.method !== 'POST') return json(res, {error: 'Not found'}, 404);
        if (!allowed()) return json(res, {error: 'Forbidden'}, 403);
        const b = await body();
        if (!b) return;
        try {
            switch (p) {
                case '/api/share/start':
                    await this.start();
                    if (b.tunnel === true && !this.manual && this.port) await this.tunnel?.start(this.port); // the page's one switch
                    return json(res, this.info());
                case '/api/share/stop':
                    return json(res, await this.stop());
                case '/api/share/address':
                    if (b.url == null) this.clearAddress(); else this.setAddress(b.url);
                    return json(res, this.info());
                case '/api/share/invite':
                    return json(res, {...await this.createInvite(b), info: this.info()});
                case '/api/share/link':
                    return json(res, {...await this.link(b.id, {show: b.show === true}), info: this.info()});
                case '/api/share/guests':
                    this.setGuestAccess(b.access);
                    return json(res, this.info());
                case '/api/share/rotate':
                    return json(res, {...await this.rotate(b.id), info: this.info()});
                case '/api/share/revoke':
                    this.revoke(b.id);
                    return json(res, this.info());
                case '/api/share/options':
                    if ('cloudflared' in b) throw new RangeError('cloudflared can only be set in the settings file');
                    this.setOptions(b);
                    return json(res, this.info());
                case '/api/share/discord':
                    if (!this.discord) return json(res, {error: 'Discord is not available'}, 409);
                    if (b.url == null) this.discord.clear(); else this.discord.setUrl(b.url);
                    return json(res, this.info());
                case '/api/share/tunnel': {
                    if (!this.tunnel) return json(res, {error: 'No tunnel program in this companion'}, 409);
                    if (b.action === 'start') {
                        if (!this.port) return json(res, {error: 'Turn sharing on first'}, 409);
                        await this.tunnel.start(this.port);
                    } else if (b.action === 'stop') await this.tunnel.stop();
                    else if (b.action === 'check') await this.tunnel.detect();
                    else return json(res, {error: 'Unknown action'}, 400);
                    return json(res, this.info());
                }
                default:
                    return json(res, {error: 'Not found'}, 404);
            }
        } catch (e) {
            if (e instanceof RangeError) return json(res, {error: e.message}, 400);
            if (e?.code === 'EADDRINUSE') return json(res, {error: `Port ${this.opts.port} is in use`}, 409);
            return json(res, {error: 'Something went wrong'}, 500);
        }
    }

    // --- the friends' side ---
    #take(key, perSec, burst) {
        const t = this.now();
        let b = this.buckets.get(key);
        if (!b) {
            if (this.buckets.size >= MAX_BUCKETS) key = `${key.split(':')[0]}:overflow`; // forged addresses cannot grow the map
            b = this.buckets.get(key);
            if (!b) this.buckets.set(key, (b = {n: burst, at: t}));
        }
        b.n = Math.min(burst, b.n + ((t - b.at) / 1000) * perSec);
        b.at = t;
        if (b.n < 1) return false;
        b.n -= 1;
        return true;
    }

    #sweep() {
        const t = this.now();
        for (const [k, b] of this.buckets) if (t - b.at > 120000) this.buckets.delete(k);
        for (const [h, s] of this.sessions) {
            const i = this.invites.get(s.inviteId);
            if (!i || isExpired(i, t) || t - s.createdAt > COOKIE_DAYS * DAY) this.sessions.delete(h);
        }
        this.publish(); // drops invites that expired
        // A link that ran out gets no more data: new keys without it.
        if (this.relayOn && [...this.invites.values()].filter((i) => isExpired(i, t)).length > (this.relayExpired ?? 0)) this.#relayLinks({rotate: true}).catch(() => {});
    }

    #ip(req) {
        // Cloudflare sets cf-connecting-ip; through any other tunnel a visitor could make it up.
        const h = (this.address?.tunnel && req.headers['cf-connecting-ip']) || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '';
        return String(h).trim().slice(0, 64); // for rate limits only, never for access
    }

    #session(req) {
        const m = /(?:^|;\s*)__Host-sc_share=([\w-]{20,64})/.exec(String(req.headers.cookie || ''));
        if (!m) return null;
        const hash = sha(m[1]);
        const s = this.sessions.get(hash);
        if (!s) return null;
        const inv = this.invites.get(s.inviteId);
        const t = this.now();
        if (!inv || isExpired(inv, t) || t - s.createdAt > COOKIE_DAYS * DAY) {
            this.sessions.delete(hash);
            return null;
        }
        s.lastSeen = t;
        if (!inv.lastSeen || t - inv.lastSeen > 15000) inv.lastSeen = t;
        return {hash, invite: inv};
    }

    #sameOrigin(req) {
        try {
            return new URL(String(req.headers.origin || '')).host.toLowerCase() === String(req.headers.host || '').toLowerCase();
        } catch {
            return false;
        }
    }

    async #readBody(req, max) {
        let n = 0;
        const chunks = [];
        for await (const c of req) {
            n += c.length;
            if (n <= max) chunks.push(c);
            else if (n > max * 4) break; // the rest is read and dropped up to here: an unread body cuts the connection before the answer
        }
        if (n > max) return null;
        try {
            const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
        } catch {
            return null;
        }
    }

    async #handle(req, res) {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex');
        const hostHdr = String(req.headers.host || '').toLowerCase();
        if (!this.address || hostHdr !== this.address.host) return fixed(res, 421, 'Not available');
        if (this.inflight >= MAX_INFLIGHT) return fixed(res, 503, 'Busy');
        this.inflight++;
        let counted = true;
        const release = () => counted && ((counted = false), this.inflight--);
        res.on('close', release);
        let url;
        try {
            url = new URL(req.url, 'http://x');
        } catch {
            return fixed(res, 400, 'Bad request');
        }
        const p = url.pathname;

        // Open to anyone with the link: the join page and the redeem call.
        if (req.method === 'GET' && p === '/join') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'",
            });
            return res.end(JOIN_HTML);
        }
        if (req.method === 'GET' && p === '/share/join.js') {
            res.writeHead(200, {'Content-Type': 'text/javascript; charset=utf-8'});
            return res.end(JOIN_JS);
        }
        if (req.method === 'POST' && p === '/share/redeem') return this.#redeem(req, res);

        const page = req.method === 'GET' && (p === '/' || p === '/app' || p === '/app/');
        let s = this.#session(req);
        if (!s) {
            // A cookie that no longer matches (revoked, expired, replaced): calls get 401 so an open page says so. Loading
            // the page again drops the cookie and shows what anyone with the address sees.
            const stale = String(req.headers.cookie || '').includes(`${COOKIE}=`);
            if (stale && !page) return fixed(res, 401, 'This link no longer works');
            if (stale) res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
            if (this.guestInflight >= GUEST_INFLIGHT) return fixed(res, 503, 'Busy');
            this.guestInflight++;
            let held = true;
            const done = () => held && ((held = false), this.guestInflight--);
            res.on('close', done);
            const ip = this.#ip(req);
            s = {guest: true, hash: `g:${ip}`, invite: {id: null, name: 'Guest', scope: this.guestAccess}, release: done};
        }
        // Files have their own buckets: a full load is over 40 of them and must not use up the calls. The world map images
        // are megabytes each, so they get far fewer.
        const file = page || (req.method === 'GET' && ASSET.test(p));
        const [bucket, perSec, burst] = !file ? ['s', 20, 40] : MAP_IMAGE.test(p) ? ['m', 0.2, 6] : ['f', 10, 80];
        // Guests share a second bucket per class, since their addresses cannot be trusted to tell them apart.
        if (!this.#take(`${bucket}:${s.hash}`, perSec, burst) || (s.guest && !this.#take(`${bucket}all:guests`, perSec * 10, burst * 5))) {
            res.setHeader('Retry-After', '2');
            return fixed(res, 429, 'Too many requests');
        }

        if (req.method === 'POST' && p === '/api/board') return this.#postBoard(req, res, s);
        if (req.method !== 'GET') return fixed(res, 404, 'Not found');

        const h = this.host;
        switch (p) {
            case '/share/me':
                return jsonReply(res, {name: s.invite.name, scope: s.invite.scope, world: this.world ?? h.health?.world ?? null, shared: true, ...(s.guest ? {general: true} : null)});
            case '/api/status':
                return this.#cached(req, res, 'status', 1000, () => this.#statusOf());
            case '/api/live':
                return this.#cached(req, res, s.guest ? 'live:guest' : 'live', 1000, () => this.#liveOf(s.guest), h.live);
            case '/api/doctor':
                return h.live?.doctor ? this.#cached(req, res, 'doctor', 1000, () => h.live.doctor, h.live?.doctor) : fixed(res, 503, 'No live game data');
            case '/api/static':
                if (!h.static) return fixed(res, 503, 'Not ready');
                return this.#cached(req, res, 'static', 10000, () => h.static, h.static, s.hash);
            case '/api/alerts':
                return jsonReply(res, visible('alerts', h.alerts, s.guest));
            case '/api/tips': {
                const since = Number(url.searchParams.get('since')) || 0;
                return jsonReply(res, visible('tips', h.feed, s.guest).filter((t) => t.id > since));
            }
            case '/api/forecast':
                return this.#forecast(req, res);
            case '/api/resources':
                if (s.guest && (url.searchParams.has('need') || url.searchParams.has('rate')) && !this.#take('check:guests', 1, 5)) return fixed(res, 429, 'Too many requests');
                return this.#resources(req, res, url);
            case '/api/history':
                return this.#history(res, url, s.guest);
            case '/api/history/info':
                return h.history ? jsonReply(res, h.history.info(this.world ?? undefined)) : fixed(res, 503, 'History is not available');
            case '/api/board':
                return this.board ? jsonReply(res, this.board.read(this.#world())) : fixed(res, 404, 'Not found');
            case '/api/events':
                return this.#events(req, res, url, s, () => {
                    release();
                    s.release?.();
                });
            default:
        }
        if (file) {
            if (!page) res.removeHeader('Cache-Control');
            if (await h.serveAsset(p, req, res)) return;
        }
        return fixed(res, 404, 'Not found');
    }

    #world() {
        return this.world ?? (this.host.health?.world || 'default');
    }

    #redeem(req, res) {
        return (async () => {
            const ip = this.#ip(req);
            if (!this.#take(`r:${ip}`, 10 / 60, 10) || !this.#take('r:all', 120 / 60, 120)) {
                res.setHeader('Retry-After', '30');
                return fixed(res, 429, 'Too many tries');
            }
            const json = /^application\/json\b/i.test(String(req.headers['content-type'] || ''));
            if (!json || !this.#sameOrigin(req)) return fixed(res, 403, 'This link does not work');
            const b = await this.#readBody(req, 512);
            const t = this.now();
            const hash = b && typeof b.t === 'string' && b.t.length <= 64 ? sha(b.t) : null;
            // The link for everyone: the page then loads as it does for anyone with the address. A friend keeps their cookie.
            if (hash && hash === this.general?.tokenHash) return jsonReply(res, {ok: true});
            const inv = hash ? [...this.invites.values()].find((i) => i.tokenHash === hash) : null;
            // With the directory a link is opened again after the address changed (a new origin has no cookie), so
            // the 24 h then limits only the first opening of each token.
            const late = !(this.directory && inv?.tokenOpened) && t > inv?.openBy;
            if (!inv || isExpired(inv, t) || late) return fixed(res, 403, 'This link does not work');
            const tok = token();
            if (this.directory) {
                const old = this.#session(req); // the same device opening its link again takes its own place
                if (old?.invite.id === inv.id) this.sessions.delete(old.hash);
            }
            // With lasting links, a leaked one must not push out a friend who is looking at the factory. A cookie from
            // an earlier address is never sent again, so those sessions go first.
            const host = this.address.host;
            const mine = [...this.sessions].filter(([, x]) => x.inviteId === inv.id);
            const gone = ([, x]) => (x.host && x.host !== host ? 0 : 1);
            const busy = ([, x]) => gone([0, x]) && t - x.lastSeen < IN_USE_MS;
            mine.sort((a, c) => (this.directory ? gone(a) - gone(c) || a[1].lastSeen - c[1].lastSeen : 0) || a[1].createdAt - c[1].createdAt);
            while (mine.length >= MAX_SESSIONS) {
                if (this.directory && busy(mine[0])) return fixed(res, 409, 'This link is open on too many devices');
                const [h] = mine.shift();
                this.sessions.delete(h);
                for (const s of [...this.streams]) if (s.hash === h) this.#closeStream(s);
            }
            this.sessions.set(sha(tok), {inviteId: inv.id, createdAt: t, lastSeen: t, host});
            inv.openedAt ??= t;
            inv.tokenOpened = true;
            inv.lastSeen = t;
            this.#save();
            const maxAge = Math.max(60, Math.floor(inv.expiresAt === null ? COOKIE_DAYS * DAY / 1000 : (inv.expiresAt - t) / 1000));
            res.writeHead(200, {
                'Content-Type': 'application/json; charset=utf-8',
                'Set-Cookie': `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`,
            });
            res.end(JSON.stringify({ok: true, name: inv.name, scope: inv.scope}));
        })();
    }

    async #postBoard(req, res, s) {
        if (!this.board) return fixed(res, 404, 'Not found');
        const denied = s.guest ? 'The host lets you view only' : 'Your link is read-only';
        if (s.invite.scope !== 'board') return fixed(res, 403, denied);
        if (s.guest && !this.#take('write:guests', 0.2, 10)) return fixed(res, 429, 'Too many changes. Wait a moment.');
        if (!/^application\/json\b/i.test(String(req.headers['content-type'] || '')) || !this.#sameOrigin(req)) return fixed(res, 403, 'Not allowed');
        const b = await this.#readBody(req, MAX_BODY_BYTES);
        if (!b) return fixed(res, 400, 'The board change could not be read');
        // Access is read again here: the host may have switched to Viewer, or revoked the link, while the body arrived.
        const now = s.guest ? this.guestAccess : this.sessions.has(s.hash) && this.invites.get(s.invite.id)?.scope;
        if (now !== 'board') return fixed(res, 403, denied);
        const r = this.#writeBoard(b, s.invite.name);
        return jsonReply(res, r.body, r.status);
    }

    // --- cached replies: built from what `host` gives, at most once per ttl, whatever the number of friends ---
    #cached(req, res, key, ttl, build, ref, rateKey = null) {
        const t = this.now();
        let c = this.cache.get(key);
        if (!c || t - c.at > ttl || (ref !== undefined && c.ref !== ref)) {
            const text = JSON.stringify(build());
            const etag = `"${sha(text).slice(0, 20)}"`;
            c = {at: t, ref, text, body: Buffer.from(text), etag, gz: null};
            this.cache.set(key, c);
        }
        if (req.headers['if-none-match'] === c.etag) {
            res.writeHead(304, {ETag: c.etag, 'Cache-Control': 'no-cache'});
            return res.end();
        }
        if (rateKey && !this.#take(`${key}:${rateKey}`, 0.1, 3)) {
            res.setHeader('Retry-After', '10');
            return fixed(res, 429, 'Too many requests');
        }
        const head = {'Content-Type': 'application/json; charset=utf-8', ETag: c.etag, Vary: 'Accept-Encoding', 'Cache-Control': 'no-cache'};
        if (/\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && c.body.length > 1024) {
            c.gz ??= zlib.gzipSync(c.body, {level: 4});
            res.writeHead(200, {...head, 'Content-Encoding': 'gzip'});
            return res.end(c.gz);
        }
        res.writeHead(200, head);
        return res.end(c.body);
    }

    #statusOf() {
        const h = this.host;
        return {
            mode: h.mode, version: this.version, feed: h.frmFeed ?? 'poll', online: !!h.online, sources: [], summary: '',
            health: h.health ?? null,
            save: h.save ? {time: h.save.time ?? null, world: h.save.world ?? null} : null,
            last: h.cached ? {time: h.cached.time, world: h.cached.world ?? null} : null,
            game: null, shared: true,
        };
    }

    #liveOf(guest = false) {
        let live = this.host.live;
        if (!live) return {};
        if (guest) {
            const {plugins, ...rest} = live;
            live = rest;
        }
        if ((this.opts.showInventory && !guest) || !Array.isArray(live.players)) return live;
        return {...live, players: live.players.map(({inv, ...p}) => p)};
    }

    #forecast(req, res) {
        const h = this.host;
        if (h.own === false) return fixed(res, 404, 'The forecast is for the world being played');
        if (!h.history || (h.worlds && !h.health)) return fixed(res, 503, 'History is not available'); // no world known: never all of them
        return this.#cached(req, res, 'forecast', 30000, () => this.#forecastData());
    }

    #forecastData() {
        const h = this.host;
        if (h.own === false || !h.history || (h.worlds && !h.health)) return null;
        const now = this.now();
        const data = h.history.query({from: now - h.forecastOpts.windowMin * 60000, to: now, world: this.world ?? (h.worlds ? h.health?.world : undefined)});
        return forecastOf({data, summary: h.summary, opts: h.forecastOpts, now});
    }

    #resources(req, res, url) {
        const live = this.host.live;
        if (!live?.factories) return fixed(res, 503, 'No live game data');
        const c = this.#bookOf(live);
        const q = url.searchParams;
        const parse = (key, field) => q.getAll(key).slice(0, 10).map((v) => {
            const i = v.lastIndexOf(':');
            return i > 0 ? {name: v.slice(0, i).slice(0, 80), [field]: Number(v.slice(i + 1))} : null;
        }).filter(Boolean);
        const needs = [...parse('need', 'amount'), ...parse('rate', 'perMin')];
        if (needs.length) return jsonReply(res, checkNeeds(c, {area: q.get('area'), floor: q.get('floor')}, needs));
        const area = q.get('area');
        if (!area) return jsonReply(res, c);
        const a = c.areas.find((x) => x.id === area);
        return a ? jsonReply(res, a) : fixed(res, 404, 'Unknown area');
    }

    #bookOf(live) {
        const t = this.now();
        const c = this.cache.get('book');
        if (c && c.ref === live && t - c.at < 5000) return c.book;
        const book = resourcesOf(live, live.areas);
        this.cache.set('book', {ref: live, at: t, book});
        return book;
    }

    // History for friends: times are rounded to 30 s, the range is at most 31 days, the number of points at most 1000,
    // and the same query is answered from a cache. At most 4 new queries per 10 s for all friends together.
    #history(res, url, guest = false) {
        const h = this.host;
        if (!h.history || (h.worlds && !h.health)) return fixed(res, 503, 'History is not available');
        const q = url.searchParams;
        const t = this.now();
        const time = (k, d) => {
            const v = q.get(k);
            if (v === null || v === '') return d;
            const n = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : Date.parse(v);
            return Number.isFinite(n) ? n : NaN;
        };
        const snap = (n) => Math.round(n / 30000) * 30000;
        let to = time('to', t);
        let from = time('from', to - 3600000);
        if (!Number.isFinite(to) || !Number.isFinite(from)) return fixed(res, 400, 'from and to must be times');
        to = Math.min(snap(to), snap(t));
        from = Math.max(snap(from), to - (guest ? GUEST_RANGE : 31 * DAY));
        if (from >= to) return fixed(res, 400, 'from must be before to');
        const metrics = q.get('metrics') ? q.get('metrics').split(',').map((m) => m.trim()).filter((m) => /^[\w.]{1,40}$/.test(m)).slice(0, 12) : undefined;
        let step = q.get('step') ? Number(q.get('step')) : undefined;
        if (step !== undefined && !Number.isFinite(step)) return fixed(res, 400, 'step must be a number');
        const floor = Math.max(10, Math.ceil((to - from) / 1000 / 1000));
        step = step === undefined ? undefined : Math.max(step, floor);
        const key = JSON.stringify([from, to, step, metrics]);
        const cache = guest ? this.guestHist : this.histCache;
        const hit = cache.get(key);
        if (hit && t - hit.at < 30000) return jsonReply(res, hit.data);
        const who = guest ? 'guest' : 'friend';
        if (t - this.histBudgets[who].at > 10000) this.histBudgets[who] = {n: 0, at: t};
        if (this.histBudgets[who].n >= (guest ? 2 : 4)) {
            res.setHeader('Retry-After', '10');
            return fixed(res, 429, 'Too many requests');
        }
        this.histBudgets[who].n++;
        let data;
        try {
            data = h.history.query({world: this.world ?? (h.worlds ? h.health?.world : undefined), from, to, stepSeconds: step, metrics});
        } catch (err) {
            if (!(err instanceof RangeError)) throw err;
            return fixed(res, 400, 'Unknown metric'); // the times and step are checked above
        }
        cache.set(key, {at: t, data});
        while (cache.size > 32) cache.delete(cache.keys().next().value);
        return jsonReply(res, data);
    }

    // --- the friends' event stream (not available through a quick tunnel; the app then polls) ---
    #events(req, res, url, s, release) {
        release(); // a stream is not a request in flight
        const asked = url.searchParams.get('only');
        const only = new Set((asked ? asked.split(',') : EVENTS).filter((e) => EVENTS.includes(e)));
        const mine = [...this.streams].filter((x) => x.hash === s.hash);
        // A guest over the limit is refused, not swapped in: guests behind one address would keep cutting each other off.
        if (s.guest && (mine.length >= MAX_STREAMS || [...this.streams].filter((x) => x.guest).length >= GUEST_STREAMS)) return fixed(res, 503, 'Busy');
        if (mine.length >= MAX_STREAMS) this.#closeStream(mine[0]);
        if (this.streams.size >= 100) return fixed(res, 503, 'Busy');
        res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive'});
        res.write(': connected\n\n');
        const stream = {res, hash: s.hash, inviteId: s.invite.id, guest: !!s.guest, only, sent: {}};
        this.streams.add(stream);
        req.on('close', () => this.streams.delete(stream));
        if (only.has('status')) this.#send(stream, 'status', JSON.stringify(this.#statusOf()), 'status');
        if (only.has('tips')) this.#send(stream, 'tips', JSON.stringify(visible('tips', this.host.feed, stream.guest)));
    }

    #send(stream, event, text, mark) {
        if (mark) {
            const tag = sha(text).slice(0, 16);
            if (stream.sent[mark] === tag) return;
            stream.sent[mark] = tag;
        }
        this.#write(stream, `event: ${event}\ndata: ${text}\n\n`);
    }

    // A reader that stopped reading is cut off: what it does not take would pile up in the companion's memory.
    #write(stream, text) {
        if (stream.res.writableLength > MAX_BACKLOG) {
            this.streams.delete(stream);
            stream.res.destroy();
            return;
        }
        stream.res.write(text);
    }

    #closeStream(s) {
        this.streams.delete(s);
        s.res.end();
    }

    #beat() {
        for (const s of [...this.streams]) {
            const inv = s.guest ? null : this.invites.get(s.inviteId);
            if (!s.guest && (!inv || isExpired(inv, this.now()))) this.#closeStream(s); // expired while it was open
            else this.#write(s, ': ping\n\n');
        }
    }

    // Live and status come from `host` every 2 s, whatever the main server broadcasts.
    #pushState() {
        if (!this.streams.size) return;
        const texts = new Map(); // guest or friend -> the live text, built once each
        const liveText = (guest) => {
            if (!texts.has(guest)) texts.set(guest, this.host.live ? JSON.stringify(this.#liveOf(guest)) : null);
            return texts.get(guest);
        };
        const status = JSON.stringify(this.#statusOf());
        for (const s of this.streams) {
            const text = s.only.has('live') && liveText(s.guest);
            if (text) this.#send(s, 'live', text, 'live');
            if (s.only.has('status')) this.#send(s, 'status', status, 'status');
        }
    }

    /** From the main server's broadcast: only events about this gate's world that hold nothing private. */
    onEvent(event, data) {
        if (!['alerts', 'tips', 'static', 'board'].includes(event)) return;
        if (this.relayOn && (event !== 'board' || data.world === this.#world())) queueMicrotask(() => this.relay?.tick().catch(() => {}));
        if (!this.streams.size) return;
        if (event === 'board' && data.world !== this.#world()) return;
        const texts = new Map(); // guest or friend -> the text, or null when nothing is left for them
        const textFor = (guest) => {
            if (!texts.has(guest)) {
                const seen = visible(event, data, guest);
                texts.set(guest, Array.isArray(seen) && !seen.length ? null : JSON.stringify(seen));
            }
            return texts.get(guest);
        };
        for (const s of this.streams) {
            const text = s.only.has(event) && textFor(s.guest);
            if (text) this.#send(s, event, text);
        }
    }
}
