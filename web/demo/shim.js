// The public demo site (scripts/build-demo-site.js): no companion, so this answers the app's /api calls in the
// browser from demo-data.json, recorded from `--demo` at build time. Imported before the app, only in that build.
import {checkNeeds, resourcesOf, whereItem} from '../../src/resources.js';
import {cleanPlans, comparePlans, sftData, sftPlans} from '../../src/sftplan.js';
import {querySeries} from './series.js';

// Each visit starts fresh: drop what the app saved in this browser last time.
localStorage.clear();
sessionStorage.clear();

const DEMO_TUNNEL = 'https://demo-factory.trycloudflare.com';
const OFF = 'Not available in the online demo';
const realFetch = window.fetch.bind(window);
const DAY = 86400000;

// Recorded times are moved so the data ends now.
function shift(v, from, by) {
    const near = (n) => n > from - 100 * DAY && n < from + 40 * DAY;
    if (typeof v === 'number') return near(v) ? v + by : v;
    if (typeof v === 'string') return /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) && near(Date.parse(v)) ? new Date(Date.parse(v) + by).toISOString() : v;
    if (Array.isArray(v)) return v.map((x) => shift(x, from, by));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x, from, by)]));
    return v;
}

const FRAME_MS = 8000; // how often the played world moves on, about the companion's own pace

let world = null;
let index = 0;
let alerts = [];
const streams = new Set();
const edits = {floors: [], areas: []}; // what you renamed, kept over later frames
const emit = (name, d) => streams.forEach((es) => es.emit(name, d));

// Frame i of the recording as it stands now, with your names applied.
function frame(data, i) {
    const f = data.frames[i];
    const out = shift(f, f.at, Date.now() - f.at);
    rename(out.live);
    return out;
}

function rename(live) {
    for (const a of live?.areas ?? []) {
        for (const e of edits.areas) if (Math.hypot(a.x - e.x, a.y - e.y) <= 100 && e.name) a.name = e.name;
        for (const l of a.levels ?? []) {
            for (const e of edits.floors) if (Math.hypot(l.x - e.x, l.y - e.y) <= 30000 && Math.abs(l.z0 * 100 - e.z) <= 300) l.name = e.name;
        }
    }
}

function show(data, f) {
    Object.assign(data.worlds[data.followed], {status: f.status, live: f.live, tips: f.tips, doctor: f.doctor, forecast: f.forecast});
}

const ready = realFetch(new URL('demo-data.json', document.baseURI)).then((r) => r.json()).then((d) => {
    const {frames, ...rest} = d;
    const data = {...shift(rest, d.capturedAt, Date.now() - d.capturedAt), frames};
    world = data.followed;
    show(data, frame(data, 0));
    const go = (i) => {
        const before = new Set(data.frames[index].alerts.map((a) => `${a.key}|${a.time}`));
        index = i % data.frames.length;
        const f = frame(data, index);
        show(data, f);
        const raw = data.frames[index].alerts; // recorded times on both sides: those of `f` are moved to now
        const fresh = f.alerts.filter((_, n) => !before.has(`${raw[n].key}|${raw[n].time}`));
        alerts = [...alerts, ...fresh].slice(-30);
        if (world !== data.followed) return;
        emit('status', f.status);
        emit('live', f.live);
        if (fresh.length) emit('alerts', fresh);
    };
    const timer = setInterval(() => go(index + 1), FRAME_MS);
    window.demoReplay = {go, stop: () => clearInterval(timer)}; // scripts/video films with the replay in its own hand
    return data;
});

const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

function resources(live, q) {
    if (q.get('where')) return json(whereItem(live, live.areas, q.get('where')));
    const book = resourcesOf(live, live.areas);
    const parse = (key, field) => q.getAll(key).map((v) => {
        const i = v.lastIndexOf(':');
        return i > 0 ? {name: v.slice(0, i), [field]: Number(v.slice(i + 1))} : null;
    }).filter(Boolean);
    const needs = [...parse('need', 'amount'), ...parse('rate', 'perMin')];
    if (needs.length) return json(checkNeeds(book, {area: q.get('area'), floor: q.get('floor')}, needs));
    const area = q.get('area');
    if (!area) return json(book);
    const a = book.areas.find((x) => x.id === area);
    return a ? json(a) : json({error: 'Unknown area'}, 404);
}

// The browser's own inflate, for Resources > Plans.
async function importPlans(data, body) {
    const plans = body.plans === undefined ? await readPlans(body.text) : cleanPlans(body.plans);
    const live = data.worlds[world].live;
    return {plans: comparePlans(plans, resourcesOf(live, live.areas).items), source: plans, live: true};
}

async function readPlans(text) {
    let parsed;
    const b64 = sftData(text);
    try {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        parsed = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).json();
    } catch {
        throw new Error('This is not a Satisfactory Tools export.');
    }
    return sftPlans(parsed);
}

// The buttons. Changes last until the page is reloaded, like everything else in the demo.
async function act(data, p, body) {
    const common = data.common;
    // Every world has its own sharing (src/sharehub.js). `mine` is the one the page asks about.
    const w = body.world ?? world;
    const mine = shareOf(data, w);
    const share = (next) => {
        shares[w] = next;
        return json(shareOf(data, w));
    };
    const changed = () => {
        rename(data.worlds[world].live);
        emit('live', data.worlds[world].live);
    };
    switch (p) {
        case '/api/worlds/view': {
            const name = body.world ?? data.followed;
            if (!data.worlds[name]) break;
            world = name;
            streams.forEach((es) => es.sendWorld(data));
            return json(data.worlds[name].status.world);
        }
        case '/api/worlds/edit': {
            const w = common.worlds.worlds?.find((x) => x.name === body.world);
            if (!w) break;
            if (typeof body.label === 'string') w.label = body.label.trim() || w.name;
            if (typeof body.hidden === 'boolean') w.hidden = body.hidden;
            return json(data.worlds[world].status.world);
        }
        case '/api/settings':
            for (const [k, v] of Object.entries(body)) common.settings[k] = {...common.settings[k], ...v};
            emit('settings', {overlay: common.settings.overlay});
            return json(common.settings);
        case '/api/floors/name':
            edits.floors = [...edits.floors.filter((e) => Math.hypot(e.x - body.x, e.y - body.y) > 30000 || Math.abs(e.z - body.z) > 300), body];
            changed();
            return json({names: edits.floors});
        case '/api/areas/edit':
            if (body.box) return json({error: 'Area boxes cannot be changed in the online demo'}, 409);
            edits.areas = [...edits.areas.filter((e) => Math.hypot(e.x - body.x, e.y - body.y) > 100), body];
            changed();
            return json({edits: edits.areas});
        case '/api/alerts/test': {
            const delaySec = Math.min(30, Math.max(0, Number(body.delaySec) || 0));
            setTimeout(() => {
                const test = [{key: 'test', kind: 'test', test: true, time: Date.now(), title: 'Test alert from Satiscope', body: 'This is how an alert looks. Nothing is wrong in your factory.'}];
                alerts = [...alerts, ...test].slice(-30);
                emit('alerts', test);
            }, delaySec * 1000);
            return json({sending: true, delaySec});
        }
        case '/api/plans/import':
            return importPlans(data, body).then(json, (e) => json({error: e.message}, 400));
        case '/api/system/cloudflared/check':
            return json(common['system/cloudflared']);
        case '/api/system/cloudflared/install':
            common['system/cloudflared'] = {...common['system/cloudflared'], installed: common['system/cloudflared'].latest};
            return json(common['system/cloudflared']);
        case '/api/system/cloudflared/remove':
            common['system/cloudflared'] = {...common['system/cloudflared'], installed: null};
            return json(common['system/cloudflared']);
        case '/api/share/start':
            return share({...data.share.on, invites: mine.invites, ...(body.tunnel ? {address: DEMO_TUNNEL, addressFromTunnel: true, tunnel: {...data.share.on.tunnel, state: 'running', url: DEMO_TUNNEL}} : {})});
        case '/api/share/stop':
            return share({...data.share.off, options: mine.options, invites: mine.invites});
        case '/api/share/options':
            return share({...mine, options: {...mine.options, ...body}});
        case '/api/share/invite': {
            const invite = {...data.share.invite.info.invites.at(-1), id: Math.random().toString(16).slice(2, 14), name: body.name, scope: body.scope,
                expiresAt: body.days ? Date.now() + body.days * 86400000 : null};
            shares[w] = {...mine, invites: [...mine.invites, invite]};
            return json({id: invite.id, link: data.share.invite.link, info: shareOf(data, w)});
        }
        case '/api/share/revoke':
            return share({...mine, invites: mine.invites.filter((i) => i.id !== body.id)});
        case '/api/share/tunnel': {
            if (body.action === 'check') return json(mine);
            const url = body.action === 'start' ? DEMO_TUNNEL : null;
            return share({...mine, address: url, addressFromTunnel: !!url, tunnel: {...mine.tunnel, state: url ? 'running' : 'stopped', url}});
        }
        case '/api/share/address':
            return share({...mine, address: body.url ?? null, addressFromTunnel: false});
        case '/api/share/link':
            if (body.id === 'everyone') return json({id: body.id, link: 'https://satiscope.app/join/#demo', info: shareOf(data, w)});
        // falls through
        case '/api/share/rotate':
            return json({id: body.id, link: data.share.invite.link, info: shareOf(data, w)});
        case '/api/share/discord':
            return share({...mine, discord: body.url == null ? data.share.off.discord : data.share.discord});
        default: {
            if (p.startsWith('/api/server/')) return serverAction(data, p.slice('/api/server/'.length), body);
            const recorded = data.actions[p];
            if (recorded) return json(recorded.body, recorded.status);
        }
    }
    return json({error: OFF}, 403);
}

// The Server page's buttons. The server is made up, so a change shows on the page and goes nowhere else.
function serverAction(data, what, body) {
    const common = data.common;
    let server = common.server;
    let result = null;
    const recorded = data.actions[`/api/server/${what}`];
    if (recorded?.status === 200) {
        const {saves, activity, backup, lastAutosave} = recorded.body.server;
        server = {...server, saves, activity, backup, lastAutosave};
        result = recorded.body.result;
    }
    if (what === 'settings') {
        for (const k of ['live', 'autoRestart']) if (k in body) server = {...server, [k]: body[k]};
        for (const k of ['backup', 'alerts']) if (body[k]) server = {...server, [k]: {...server[k], ...body[k]}};
    }
    if (what === 'options') server = {...server, options: {...server.options, ...body}};
    if (what === 'autoload') server = {...server, state: {...server.state, autoLoad: server.saves.find((x) => x.key === body.key)?.session ?? server.state.autoLoad}};
    if (what === 'delete-save') server = {...server, saves: server.saves.filter((x) => x.key !== body.key)};
    if (what === 'advanced-apply') {
        const a = common['server/advanced'];
        common['server/advanced'] = {enabled: true, settings: {...a.settings, ...body.settings}};
    }
    common.server = server;
    emit('server', server);
    return json({result, server});
}

const shares = {};
function shareOf(data, w) {
    const label = (name) => data.common.worlds?.worlds?.find((x) => x.name === name)?.label ?? name;
    shares[w] ??= {...data.share.off, invites: []};
    const sharing = Object.entries(shares).filter(([, s]) => s.on).map(([name, s]) => ({
        world: name, label: label(name), offAt: s.offAt, friends: s.invites.filter((i) => i.opened).length, online: 0,
    }));
    return {...shares[w], world: w, label: label(w), sharing};
}

async function answer(url, init) {
    const data = await ready;
    const p = url.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method !== 'GET') return act(data, p, init.body ? JSON.parse(init.body) : {});
    if (p === '/api/alerts') return json(alerts);
    const shown = data.worlds[world];
    if (p === '/api/share') return json(shareOf(data, url.searchParams.get('world') ?? world));
    if (p === '/api/history') return json(querySeries(data, url.searchParams));
    if (p === '/api/resources') return resources(shown.live, url.searchParams);
    if (p === '/api/server/history') return json(data.serverHistory[url.searchParams.get('range') ?? '24h'] ?? data.serverHistory['24h']);
    if (p === '/api/history/items') {
        const d = data.items[`${url.searchParams.get('item')}|${url.searchParams.get('step')}`];
        return d ? json(d) : json({error: OFF}, 404);
    }
    if (p === '/api/history/recap') return json(data.recap[url.searchParams.get('compare') ?? 'window']);
    if (p === '/api/history/events' || p === '/api/history/trains') {
        const q = url.searchParams;
        const to = Number(q.get('to') ?? Date.now());
        const from = Number(q.get('from') ?? to - 7 * DAY);
        const field = p.endsWith('events') ? 'events' : 'visits';
        const all = data.log[field === 'events' ? 'events' : 'trains'][field];
        return json({from, to, [field]: all.filter((e) => e.t >= from && e.t <= to)});
    }
    const key = p.replace(/^\/api\//, '') + (p === '/api/repair' ? url.search : '');
    if (key === 'refresh') return json({ok: true});
    if (key in shown) return json(shown[key]);
    if (key.startsWith('friend-factories')) return json({items: []});
    return key in data.common ? json(data.common[key]) : json({error: OFF}, 404);
}

window.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, window.location.href);
    if (url.origin !== window.location.origin || url.pathname.endsWith('demo-data.json')) return realFetch(input, init);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/share/')) return answer(url, init);
    return realFetch(input, init);
};

// /api/events: the current state once, then again when another world is picked.
window.EventSource = class {
    readyState = 0;
    listeners = {};

    constructor() {
        streams.add(this);
        ready.then((data) => {
            if (!streams.has(this)) return;
            this.readyState = 1;
            this.onopen?.();
            this.emit('status', data.worlds[world].status);
            this.emit('tips', data.worlds[world].tips);
            if (data.common.server) this.emit('server', data.common.server);
        });
    }

    sendWorld(data) {
        const w = data.worlds[world];
        this.emit('status', w.status);
        this.emit('live', w.live);
        this.emit('static', {at: Date.now()});
    }

    addEventListener(name, fn) {
        (this.listeners[name] ??= []).push(fn);
    }

    emit(name, d) {
        this.listeners[name]?.forEach((fn) => fn({data: JSON.stringify(d)}));
    }

    close() {
        streams.delete(this);
        this.readyState = 2;
    }
};
