// The relay as a Cloudflare Worker: one Durable Object per shared world (share.js) and one that counts them
// (registry.js). Everything else is the viewer's static files. Not deployed yet: see README.md.
import {DurableObject} from 'cloudflare:workers';
import {Share} from './share.js';
import {Registry} from './registry.js';
import {SHARE_ID} from '../../src/relayproto.js';

export class ShareObject extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        const registry = () => env.REGISTRY.get(env.REGISTRY.idFromName('all'));
        this.share = new Share(ctx, {registry: {admit: (id) => registry().admit(id), release: (id) => registry().release(id)}});
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking
    }

    async fetch(request) {
        const url = new URL(request.url);
        const [, , shareId, role] = url.pathname.split('/');
        const [client, server] = Object.values(new WebSocketPair());
        this.ctx.acceptWebSocket(server);
        await this.share.connect(server, {role, shareId, relayHost: url.host});
        return new Response(null, {status: 101, webSocket: client});
    }

    webSocketMessage(ws, data) {
        return this.share.message(ws, data);
    }

    async webSocketClose(ws, code) {
        try {
            ws.close(code === 1005 || code === 1006 ? 1000 : code, '');
        } catch { /* already closed */
        }
        await this.share.closed(ws);
    }

    webSocketError(ws) {
        return this.share.closed(ws);
    }

    alarm() {
        return this.share.alarm();
    }
}

export class RegistryObject extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.registry = new Registry(ctx.storage);
    }

    admit(id) {
        return this.ctx.blockConcurrencyWhile(() => this.registry.admit(id));
    }

    release(id) {
        return this.ctx.blockConcurrencyWhile(() => this.registry.release(id));
    }
}

const refuse = (status, text) => new Response(text, {status, headers: {'Cache-Control': 'no-store'}});

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (!url.pathname.startsWith('/r/')) return env.ASSETS ? env.ASSETS.fetch(request) : refuse(404, 'Not found');
        if (env.RELAY_OFF === '1') return refuse(503, 'Sharing through satiscope.app is switched off');
        const m = /^\/r\/([^/]+)\/(host|view)$/.exec(url.pathname);
        if (!m || !SHARE_ID.test(m[1])) return refuse(404, 'Not found');
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return refuse(426, 'Expected a WebSocket');
        // Approximate and counted per Cloudflare location, so the caps in share.js are the real limits. The address is
        // used for this only and not stored.
        const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
        if (env.LIMIT && !(await env.LIMIT.limit({key: ip})).success) return refuse(429, 'Too many tries');
        // The stored data stays in the EU. Local runs have no jurisdictions (JURISDICTION is then empty).
        const shares = env.JURISDICTION ? env.SHARES.jurisdiction(env.JURISDICTION) : env.SHARES;
        return shares.get(shares.idFromName(m[1])).fetch(request);
    },
};
