// A friend's factory shared through satiscope.app, in the app. The relay sends the parts (src/relayview.js); this answers
// FriendWorld's requests from them, so the same rules clean and show them as for a tunnel (src/friendworld.js). The relay
// is connected only while the factory is on show and a page listens, and nothing but the floor of RelayView.seen is kept.
import {FriendWorld} from './friendworld.js';
import {OVER, nameIn, reader} from './relayreader.js';
import {liveWithInventories, mergeHistory} from './relayanswers.js';
import {querySeries} from './series.js';
import {METRICS} from './metrics.js';

const FIRST_MS = 10000; // how long the first parts are waited for
const IDLE_MS = 60000; // no page listens for this long: leave the relay

const reply = (status, body, headers) => new Response(status === 304 ? null : JSON.stringify(body), {status, headers});

export class FriendRelay extends FriendWorld {
    constructor(friends, id, options = {}) {
        super(friends, id, options);
        this.parts = {};
        this.count = {}; // part -> how often it came, as its ETag
        this.reader = null;
        this.connecting = null;
        this.heard = null; // resolves open()'s wait
        this.listened = this.now();
    }

    // --- the connection ---
    #connect() {
        if (this.reader || this.connecting || this.stop.signal.aborted) return this.connecting;
        return (this.connecting = reader(this.friends, this.id, {onPart: (v, name, value) => this.#part(name, value), onChange: () => this.#changed()})
            .then((view) => {
                if (this.stop.signal.aborted) return view.close();
                this.reader = view;
            })
            .finally(() => (this.connecting = null)));
    }

    #disconnect() {
        if (this.reader) this.friends.saveSeen(this.id, this.reader.seen, {now: true});
        this.reader?.close();
        this.reader = null;
    }

    #part(name, value) {
        this.parts[name] = value;
        this.count[name] = (this.count[name] ?? 0) + 1;
        if (name === 'static') this.at.static = 0;
        if (name === 'board') this.at.board = 0;
        if (this.parts.head && this.parts.live && this.parts.board) this.heard?.();
        if (this.state === 'open') this.tick();
    }

    #changed() {
        if (OVER.has(this.reader?.state)) this.heard?.();
        if (this.state === 'open') this.tick();
    }

    async open() {
        let timer;
        const first = new Promise((resolve) => {
            this.heard = resolve;
            timer = setTimeout(resolve, FIRST_MS);
        });
        try {
            await this.#connect();
            await first;
        } finally {
            clearTimeout(timer);
            this.heard = null;
        }
        return super.open();
    }

    start() {
        super.start();
        this.idle = setInterval(() => {
            if (this.listening()) {
                this.listened = this.now();
                this.#connect();
            } else if (this.now() - this.listened >= IDLE_MS) this.#disconnect();
        }, 3000);
        this.idle.unref?.();
    }

    close() {
        clearInterval(this.idle);
        this.#disconnect();
        super.close();
    }

    // --- what FriendWorld asks ---
    #status() {
        const status = this.parts.head.status ?? {};
        const online = !!this.reader?.host && status.online === true;
        if (online) return status;
        return {...status, online: false, last: status.last ?? {time: status.time ?? this.reader?.time, world: status.health?.world}};
    }

    async request(path, {method = 'GET', body = null, headers = {}} = {}) {
        const {pathname: p, searchParams: q} = new URL(path, 'http://relay');
        const state = this.reader?.state;
        if (state === 'gone' || state === 'full') throw Object.assign(new Error('No answer'), {state});
        if (state === 'off' || state === 'busy' || !this.parts.head) throw new Error('No answer');
        const tagged = (tag, value) => {
            if (value === undefined || value === null) return reply(503, {error: 'Not ready'});
            return headers['If-None-Match'] === tag ? reply(304) : reply(200, value(), {ETag: tag});
        };
        const {head, live, inv, board} = this.parts;
        const c = this.count;
        const friend = () => !!this.reader?.link?.sets.includes('friend');
        if (p === '/share/me') {
            return reply(200, {shared: true, scope: this.reader?.link?.scope === 'board' ? 'board' : 'read', world: nameIn(head)});
        }
        if (p === '/api/board') {
            // Not there yet is not "no board": FriendWorld would count a new board from it as another world's.
            if (method === 'GET') return board ? reply(200, board) : reply(503, {error: 'Not ready'});
            const r = await this.reader?.edit(JSON.parse(body));
            return r ? reply(r.status, r.body) : reply(503, {error: 'The board could not be saved'});
        }
        switch (p) {
            case '/api/status':
                return tagged(`s${c.head}-${!!this.reader?.host}`, () => this.#status());
            case '/api/live':
                return tagged(`l${c.live}-${c.inv ?? 0}`, live && (() => liveWithInventories(live, inv)));
            case '/api/static':
                return tagged(`m${c.static}`, this.parts.static && (() => this.parts.static));
            case '/api/forecast':
                return head.forecast ? reply(200, head.forecast) : reply(503, {error: 'History is not available'});
            case '/api/history': {
                const series = mergeHistory(this.parts, friend());
                return reply(200, querySeries({series, metrics: METRICS}, q, series.t.at(-1) ?? this.now()));
            }
            case '/api/history/info':
                return reply(200, {...this.parts.history?.info, oldest: mergeHistory(this.parts, friend()).t[0]});
            default:
                return reply(404, {error: 'Not found'});
        }
    }
}
