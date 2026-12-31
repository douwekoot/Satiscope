// A made-up Durable Object `ctx` for services/relay/share.js, and a host and viewer that speak its protocol.
import {Share} from '../../services/relay/share.js';
import {
    authHash, b64u, hostProof, importPrivate, linkSecrets, newHostKey, newKey, pack, random, sealKeys, sealPart, shareIdOf, sign, PARTS,
} from '../../src/relayproto.js';

export const RELAY_HOST = 'view.satiscope.app';

export function fakeCtx() {
    const data = new Map();
    const sockets = [];
    const storage = {
        data,
        writes: 0,
        alarm: null,
        async get(k) {
            return structuredClone(data.get(k));
        },
        async put(k, v) {
            for (const [key, value] of typeof k === 'string' ? [[k, v]] : Object.entries(k)) {
                data.set(key, structuredClone(value));
                storage.writes++;
            }
        },
        async delete(k) {
            for (const key of [k].flat()) if (data.delete(key)) storage.writes++;
        },
        async list({prefix}) {
            return new Map([...data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)]));
        },
        async setAlarm(t) {
            storage.alarm = t;
        },
        async deleteAll() {
            data.clear();
        },
    };
    return {storage, sockets, getWebSockets: () => sockets.filter((s) => !s.gone)};
}

export class FakeSocket {
    constructor(ctx) {
        this.sent = [];
        this.code = null;
        this.attachment = null;
        ctx.sockets.push(this);
    }

    send(data) {
        if (this.code !== null) throw new Error('closed');
        this.sent.push(data);
    }

    close(code) {
        this.code ??= code;
    }

    serializeAttachment(a) {
        this.attachment = structuredClone(a);
    }

    deserializeAttachment() {
        return structuredClone(this.attachment);
    }

    /** Messages of one type, oldest first. */
    of(type) {
        return this.sent.filter((m) => typeof m === 'string').map((m) => JSON.parse(m)).filter((m) => m.type === type);
    }

    last(type) {
        return this.of(type).at(-1);
    }

    frames() {
        return this.sent.filter((m) => typeof m !== 'string');
    }
}

export function world({now = 1_800_000_000_000, registry = null} = {}) {
    const clock = {t: now};
    const ctx = fakeCtx();
    const share = new Share(ctx, {registry, now: () => clock.t});
    return {clock, ctx, share};
}

/** A host with its key, set keys and links, connected to `w`. */
export async function makeHost(w) {
    const key = await newHostKey();
    const host = {
        ...key, privateKey: await importPrivate(key.secret), shareId: await shareIdOf(key.pub),
        keys: {guest: newKey(), friend: newKey(), inv: newKey()}, v: 1, lv: 1, seq: 0, links: [], ws: null,
    };
    host.connect = async ({sign: signWith = host.privateKey, pub = host.pub} = {}) => {
        const ws = new FakeSocket(w.ctx);
        await w.share.connect(ws, {role: 'host', shareId: host.shareId, relayHost: RELAY_HOST});
        const {nonce} = ws.last('challenge');
        await w.share.message(ws, JSON.stringify({type: 'hello', pub, sig: await sign(signWith, hostProof(RELAY_HOST, host.shareId, nonce))}));
        host.ws = ws;
        return ws;
    };
    host.addLink = async ({id = b64u(random(6)), scope = 'read', sets = ['guest', 'friend'], general = false, expiresAt = null, openBy = w.clock.t + 86400000} = {}) => {
        const token = b64u(random(32));
        const secrets = await linkSecrets(token, host.shareId);
        const link = {id, rev: 1, scope, sets, general, expiresAt, openBy, openedAt: null, token, ...secrets};
        host.links.push(link);
        return link;
    };
    host.linkMessage = async () => ({
        type: 'links', lv: host.lv, v: host.v,
        links: await Promise.all(host.links.map(async (l) => ({
            id: l.id, rev: l.rev, scope: l.scope, sets: l.sets, general: l.general, expiresAt: l.expiresAt, openBy: l.openBy,
            openedAt: l.openedAt, authHash: await authHash(l.auth), blob: await sealKeys(l.wrap, host.shareId, l, host.v, host.keys),
        }))),
    });
    host.publish = async () => w.share.message(host.ws, JSON.stringify(await host.linkMessage()));
    host.part = async (part, value, {save = false, seq = ++host.seq, v = host.v} = {}) => sealPart({
        privateKey: host.privateKey, key: host.keys[PARTS[part]], shareId: host.shareId, part, v, seq, time: w.clock.t,
        packed: await pack(value), save,
    });
    host.put = async (part, value, opts) => w.share.message(host.ws, await host.part(part, value, opts));
    return host;
}

export async function view(w, host, link, device = b64u(random(16))) {
    const ws = new FakeSocket(w.ctx);
    await w.share.connect(ws, {role: 'view', shareId: host.shareId, relayHost: RELAY_HOST});
    await w.share.message(ws, JSON.stringify({type: 'open', auth: link.auth, device}));
    ws.device = device;
    return ws;
}

export async function leave(w, ws) {
    ws.gone = true;
    await w.share.closed(ws);
}

/** A WebSocket class for the companion whose other end is the Share of `w`. */
export function webSocketTo(w) {
    return class {
        constructor(url) {
            this.url = new URL(url);
            this.readyState = 0;
            this.listeners = {};
            const [, , shareId, role] = this.url.pathname.split('/');
            const server = new FakeSocket(w.ctx);
            this.server = server;
            server.send = (data) => {
                if (server.code !== null) throw new Error('closed');
                server.sent.push(data);
                setImmediate(() => this.readyState === 1 && this.emit('message', {data}));
            };
            server.close = (code) => {
                if (server.code !== null) return;
                server.code = code;
                setImmediate(() => this.lost(code));
            };
            setImmediate(async () => {
                if (w.down) return this.lost(1006);
                this.readyState = 1;
                await w.share.connect(server, {role, shareId, relayHost: this.url.host});
                this.emit('open', {});
            });
        }

        addEventListener(name, fn) {
            (this.listeners[name] ??= []).push(fn);
        }

        emit(name, e) {
            for (const fn of this.listeners[name] ?? []) fn(e);
        }

        lost(code) {
            if (this.readyState === 3) return;
            this.readyState = 3;
            this.server.gone = true;
            w.share.closed(this.server);
            this.emit('close', {code});
        }

        send(data) {
            if (data === 'ping') return void setImmediate(() => this.emit('message', {data: 'pong'}));
            w.share.message(this.server, typeof data === 'string' ? data : new Uint8Array(data).slice().buffer);
        }

        close(code = 1000) {
            setImmediate(() => this.lost(code));
        }
    };
}

/** Wait for something that happens a few turns later. */
export async function until(fn, what = 'it') {
    for (let i = 0; i < 400; i++) {
        const v = await fn();
        if (v) return v;
        await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`Timed out waiting for ${what}`);
}
