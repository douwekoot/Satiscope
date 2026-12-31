// A factory a friend shares with you, shown as the picked world `shared:<id>` (src/worldviews.js). The friend's page is
// never loaded: this reads the data of their share port (src/share.js) and nothing of it is run. The rules:
//  - Only the address FriendFactories holds (a tunnel), only the fixed paths below, never a redirect, always a time and
//    a size limit. Every answer is rebuilt by src/friendshape.js.
//  - It lives in memory only: never in the last-state cache, history, recipes, area ids, boards or player files.
//  - Friends of this companion never get it: src/share.js reads the followed world.
//  - The token and the cookie stay in FriendFactories. No error, log or answer holds one.
//  - It asks only while the factory is on show and a page listens.
import {smallJson} from './friendfactories.js';
import {
    cleanBoardKeys, cleanForecast, cleanHealth, cleanHistory, cleanHistoryInfo, cleanLive, cleanStatic, cleanStatus, text,
} from './friendshape.js';
import {METRICS} from './history.js';
import {boardEvent} from './board.js';

const MAX_BYTES = 32 * 1024 * 1024; // of one answer, unpacked
const TICK_MS = 3000;
const ME_MS = 30000;
const STATIC_MS = 60000;
const BOARD_MS = 9000;
const RETRY_MS = 15000; // while it is closed, and between two looks for a new address
const GONE_MS = 60000;
const MISSES = 3;
const KEY = /^shared:([\w-]{16})$/;
const EMPTY = {
    'sc-work-done': {}, 'sc-work-extra': {}, 'sc-work-projects': [], 'sc-work-user': [], 'sc-work-phases': {},
};

/** The id in a world name `shared:<id>`, or null. */
export const sharedId = (name) => KEY.exec(String(name ?? ''))?.[1] ?? null;

/** state: what the world list shows for it. */
class FriendError extends Error {
    constructor(state, message) {
        super(message);
        this.state = state;
    }
}

const no = (status, error) => ({status, body: {error}});

export class FriendWorld {
    /**
     * friends: FriendFactories. listening: is a page open that shows live data? onChange({live, status, static, board}):
     * what is new; board is the event for the pages.
     */
    constructor(friends, id, {listening = () => true, onChange = () => {}, now = Date.now} = {}) {
        this.friends = friends;
        this.id = id;
        this.key = `shared:${id}`;
        this.listening = listening;
        this.onChange = onChange;
        this.now = now;
        this.state = 'closed';
        this.scope = 'read';
        this.data = null; // {live, health, static, from, time}: the last good answers
        this.etags = {}; // path -> ETag
        this.hostWorld = null; // the host's own name for it
        this.board = null; // {world, base, rev, keys}, as the pages know it
        this.at = {me: 0, static: 0, board: 0, try: 0, locate: 0, tick: 0};
        this.misses = 0;
        this.ticking = null;
        this.stop = new AbortController();
    }

    get item() {
        const i = this.friends.items.get(this.id);
        if (!i || this.stop.signal.aborted) throw new FriendError('closed', 'Not on show any more');
        return i;
    }

    get name() {
        const name = this.friends.items.get(this.id)?.name;
        return !name || name === 'Shared factory' ? 'This factory' : name; // never reached yet, so its name is unknown
    }

    sentence(state) {
        if (state === 'gone') return 'This link no longer works. Ask the host for a new one.';
        if (state === 'full') return 'This link is open on 3 devices. Close one and try again in a minute.';
        return `${this.name} is not shared right now`;
    }

    // --- requests ---
    /** One request to the host. src/friendrelay.js answers it from what satiscope.app sends instead. */
    request(path, {method = 'GET', body = null, headers = {}, timeoutMs = 10000} = {}) {
        const {to} = this.item;
        if (!this.friends.hostOk(to)) throw new FriendError('closed', 'Not a tunnel address');
        const origin = this.friends.origin(to);
        return this.friends.fetch(`${origin}${path}`, {
            method, body, redirect: 'error',
            headers: {Accept: 'application/json', ...(body === null ? null : {'Content-Type': 'application/json', Origin: origin}), ...headers},
            signal: AbortSignal.any([this.stop.signal, AbortSignal.timeout(timeoutMs)]),
        });
    }

    /** Show the link's token to the host. It answers with a cookie for this device; the link for everyone needs none. */
    async #redeem() {
        const {to} = this.item;
        const old = this.friends.sessions.get(this.id);
        const r = await this.request('/share/redeem', {
            method: 'POST', body: JSON.stringify({t: await this.friends.token(this.id)}),
            headers: old?.host === to && old.cookie ? {Cookie: old.cookie} : {}, // takes its own place again
        });
        const d = await smallJson(r).catch(() => null);
        if (r.status === 403 && typeof d?.error === 'string') throw new FriendError('gone', this.sentence('gone')); // any other 403 is the tunnel's
        if (r.status === 409) throw new FriendError('full', this.sentence('full'));
        if (r.status !== 200 || d?.ok !== true) throw new Error('No answer');
        const cookie = r.headers.getSetCookie().map((c) => /^(__Host-sc_share=[\w-]{20,64})(?:;|$)/.exec(c)?.[1]).find(Boolean) ?? null;
        if (this.friends.items.has(this.id)) this.friends.sessions.set(this.id, {host: to, cookie});
    }

    #login() {
        return (this.redeeming ??= this.#redeem().finally(() => (this.redeeming = null)));
    }

    async #ask(path, options = {}) {
        const send = async () => {
            if (this.friends.sessions.get(this.id)?.host !== this.item.to) await this.#login(); // the cookie is for one address
            const cookie = this.friends.sessions.get(this.id)?.cookie;
            return this.request(path, {...options, headers: {...options.headers, ...(cookie ? {Cookie: cookie} : null)}});
        };
        const r = await send();
        if (r.status !== 401) return r;
        r.body?.cancel().catch(() => {
        });
        await this.#login();
        return send();
    }

    /** One of the big answers: its JSON, or null when nothing is new. */
    async #read(path, timeoutMs) {
        const etag = this.etags[path];
        const r = await this.#ask(path, {timeoutMs, headers: etag ? {'If-None-Match': etag} : {}});
        if (r.status !== 200) {
            r.body?.cancel().catch(() => {
            });
            if (r.status === 304 && etag) return null;
            throw Object.assign(new Error('No answer'), {status: r.status});
        }
        const d = await smallJson(r, MAX_BYTES);
        this.etags[path] = text(r.headers.get('etag'), 200);
        return d;
    }

    async #me() {
        const r = await this.#ask('/share/me');
        const me = r.status === 200 ? await smallJson(r) : null;
        if (me?.shared !== true) throw new Error('No answer');
        this.at.me = this.now();
        const scope = me.scope === 'board' ? 'board' : 'read';
        const changed = scope !== this.scope;
        this.scope = scope;
        this.worldName = text(me.world, 200);
        return changed;
    }

    // --- reading ---
    /** The first read. Throws a sentence for the person when there is nothing to show. */
    async open() {
        try {
            await this.#find();
            await this.#pull(true);
        } catch (e) {
            const state = e.state ?? 'closed';
            if (this.friends.items.has(this.id) && state !== 'full' && !this.stop.signal.aborted) this.#note(state);
            throw new Error(this.sentence(state));
        }
        if (!this.data) throw new Error('Nothing to show for this world yet');
        this.state = 'open';
        this.#note('open');
    }

    async #find() {
        this.at.locate = this.now();
        const state = await this.friends.locate(this.item.id);
        if (state) throw new FriendError(state, this.sentence(state));
    }

    #note(state) {
        this.friends.note(this.id, state, {name: this.worldName, refused: state === 'gone'});
    }

    /** Everything that is due, or all of it. Answers what is new. */
    async #pull(all = false) {
        const due = (what, ms) => all || this.now() - this.at[what] >= ms;
        const fresh = {};
        if (due('me', ME_MS)) await this.#me();
        const [status, live] = await Promise.all([this.#read('/api/status'), this.#read('/api/live', 20000)]);
        const s = status ? cleanStatus(status) : this.status;
        if (!s) throw new Error('No answer');
        this.status = s;
        const moved = this.hostWorld !== null && s.world !== this.hostWorld; // the host went to another world
        this.hostWorld = s.world;
        if (moved) this.worldName = s.world;
        const next = live ? cleanLive(live, this.key) : this.data?.live;
        if (next) {
            fresh.live = !!live;
            this.data = {
                static: this.data?.static ?? cleanStatic({}), live: next, health: cleanHealth(s.health, this.key),
                from: s.from, time: s.time ?? this.now(),
            };
        }
        if (this.data && (moved || due('static', STATIC_MS))) fresh.static = await this.#static(moved);
        if (this.data && (moved || due('board', BOARD_MS))) {
            const before = this.board;
            const now = await this.#readBoard().catch(() => null);
            if (before && now && (before.base !== now.base || JSON.stringify(before.keys) !== JSON.stringify(now.keys))) fresh.board = this.#boardEvent(now);
        }
        return fresh;
    }

    /** The map layers. The host gives them out slowly: a refusal keeps the ones in hand and asks again soon. */
    async #static(moved) {
        if (moved) delete this.etags['/api/static'];
        this.at.static = this.now() - STATIC_MS + RETRY_MS;
        try {
            const d = await this.#read('/api/static', 30000);
            this.at.static = this.now();
            if (!d) return false;
            this.data.static = cleanStatic(d);
            return true;
        } catch (e) {
            if (e.state || !e.status) throw e;
            if (moved) this.data.static = cleanStatic({}); // never the layers of the world before
            return moved;
        }
    }

    /** One round. Rounds never overlap; `force` asks at once and for everything. */
    tick(force = false) {
        if (this.ticking) return this.ticking;
        const t = this.now();
        const wait = this.state === 'open' ? 0 : this.state === 'gone' ? GONE_MS : RETRY_MS;
        if (!force && t - this.at.try < wait) return Promise.resolve();
        this.at.try = t;
        return (this.ticking = this.#round(force).finally(() => (this.ticking = null)));
    }

    async #round(force) {
        const before = this.state;
        let fresh = {};
        try {
            if (before !== 'open') await this.#find();
            fresh = await this.#pull(force || before !== 'open');
            this.misses = 0;
            this.state = 'open';
        } catch (e) {
            if (this.stop.signal.aborted || !this.friends.items.has(this.id)) return;
            let state = e.state === 'gone' ? 'gone' : 'closed';
            if (state === 'closed' && before === 'open' && this.now() - this.at.locate >= RETRY_MS) {
                if (await this.#find().then(() => null, (x) => x.state) === 'gone') state = 'gone'; // a new address is used from the next round
            }
            if (state === 'closed' && before === 'open' && ++this.misses < MISSES) return;
            this.state = before === 'gone' && state === 'closed' ? 'gone' : state;
        }
        if (this.stop.signal.aborted || !this.friends.items.has(this.id)) return;
        this.#note(this.state);
        if (this.state === 'open' || this.state !== before) this.onChange({...fresh, status: true});
    }

    /** Keeps it fresh while a page listens. */
    start() {
        this.timer = setInterval(() => {
            if (this.listening()) this.tick();
        }, TICK_MS);
        this.timer.unref?.();
    }

    close() {
        clearInterval(this.timer);
        this.stop.abort();
    }

    /** Everything again now (Refresh). */
    async refresh() {
        await this.ticking;
        await this.tick(true);
        if (this.state !== 'open' || this.misses) throw new Error(this.sentence(this.state));
        return {at: this.at.static, fromSave: false};
    }

    /** The state the server shows (WorldViews.view). */
    view() {
        const from = this.state === 'open' ? this.data.from : 'last';
        const {live, health, static: layers, time} = this.data;
        return {
            name: this.key, live, health, static: layers, summaryText: '', areaCtx: null, save: null,
            cached: from === 'live' ? null : {time, world: this.key},
            from, time, friend: {id: this.id, scope: this.scope, state: this.state},
        };
    }

    // --- the friend's Work board ---
    // Pages keep the highest revision they saw. When the host goes to another world its board starts lower, so from then
    // on every revision is counted from `base`, and a store the new board lacks is given empty.
    async #readBoard() {
        this.at.board = this.now();
        const r = await this.#ask('/api/board');
        if (r.status === 404) {
            r.body?.cancel().catch(() => {
            });
            return (this.board = {world: 'default', base: 0, rev: 0, keys: {}, none: true}); // the host has no board
        }
        const d = r.status === 200 ? await smallJson(r, MAX_BYTES) : null;
        const keys = cleanBoardKeys(d?.keys);
        const world = text(d?.world, 200);
        if (!keys || world === null) throw new Error('No answer');
        const old = this.board;
        const top = (b) => Math.max(b.base, ...Object.values(b.keys).map((k) => k.rev));
        const base = !old ? 0 : old.world === world ? old.base : top(old) + 1;
        for (const k of Object.values(keys)) k.rev += base;
        if (base) for (const [name, value] of Object.entries(EMPTY)) keys[name] ??= {rev: base, value};
        return (this.board = {world, base, rev: Math.max(0, ...Object.values(keys).map((k) => k.rev)), keys});
    }

    #boardEvent(b) {
        return boardEvent(this.key, b);
    }

    async getBoard() {
        const b = await (this.state === 'open' ? this.#readBoard().catch(() => this.board) : this.board);
        if (!b) return no(503, 'The board could not be read');
        return {status: 200, body: {world: this.key, rev: b.rev, keys: b.keys}};
    }

    /** An edit made here, on the friend's board. The host decides whether this link may write. */
    async postBoard(body) {
        const b = this.board;
        if (this.state !== 'open' || !b) return no(503, this.sentence(this.state === 'gone' ? 'gone' : 'closed'));
        if (b.none) return no(404, 'The host has no board');
        const set = {};
        for (const [name, e] of Object.entries(body.set && typeof body.set === 'object' ? body.set : {})) {
            if (!Object.hasOwn(EMPTY, name) || !Number.isSafeInteger(e?.rev) || !('value' in e)) return no(400, 'The board change could not be read');
            // Made on the board of the world the host has left.
            if (e.rev < b.base) return no(409, 'The host plays another world now. Your last change was not saved.');
            set[name] = {rev: e.rev - b.base, value: e.value};
        }
        let r, d;
        try {
            r = await this.#ask('/api/board', {method: 'POST', timeoutMs: 15000, body: JSON.stringify({world: b.world, set})});
            d = await smallJson(r, MAX_BYTES);
        } catch {
            return no(503, 'The board could not be saved');
        }
        const keys = cleanBoardKeys(d?.keys, r.status !== 200);
        for (const k of Object.values(keys ?? {})) k.rev += b.base;
        if (r.status === 200 && keys) {
            const out = {rev: Math.max(b.rev, ...Object.values(keys).map((k) => k.rev)), keys};
            this.at.board = 0; // read it back in the next round
            this.onChange({board: this.#boardEvent(out)});
            return {status: 200, body: out};
        }
        if (r.status === 403) this.at.me = 0; // the host changed what this link may do
        const error = text(d?.error, 200) || 'The board could not be saved';
        if (r.status === 409) return {status: 409, body: {error, ...(keys ? {keys} : null)}};
        return no([400, 403, 404, 413, 429].includes(r.status) ? r.status : 503, error);
    }

    // --- history and the forecast, which the friend's companion works out ---
    async #answer(path, clean) {
        if (this.state !== 'open') return no(503, this.sentence(this.state));
        try {
            const r = await this.#ask(path, {timeoutMs: 15000});
            if (r.status === 200) return {status: 200, body: clean(await smallJson(r, MAX_BYTES))};
            r.body?.cancel().catch(() => {
            });
            return no([400, 429].includes(r.status) ? r.status : 503, r.status === 429 ? 'Too many requests' : 'The host has no answer to this');
        } catch {
            return no(503, 'The host did not answer');
        }
    }

    /** q: the page's own query. Only a time range, a step and known metrics go to the host. */
    history(q) {
        const out = new URLSearchParams();
        for (const k of ['from', 'to', 'step']) if (/^[\w.:+-]{1,40}$/.test(q.get(k) ?? '')) out.set(k, q.get(k));
        const metrics = (q.get('metrics') ?? '').split(',').map((m) => m.trim()).filter((m) => Object.hasOwn(METRICS, m));
        if (metrics.length) out.set('metrics', [...new Set(metrics)].join(','));
        return this.#answer(`/api/history?${out}`, cleanHistory);
    }

    historyInfo() {
        return this.#answer('/api/history/info', cleanHistoryInfo);
    }

    forecast() {
        return this.#answer('/api/forecast', cleanForecast);
    }
}
