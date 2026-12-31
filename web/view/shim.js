// The satiscope.app viewer (scripts/build-view-site.js): no companion behind the page, so this answers the app's /api
// calls in the browser from what the relay sends (src/relayview.js). Imported before the app, only in that build.
// Everything that arrives is another computer's data and goes through src/friendshape.js first.
import {RelayView, readRelayHash} from '../../src/relayview.js';
import {b64u, random} from '../../src/relayproto.js';
import {
    cleanBoardKeys, cleanForecast, cleanHealth, cleanHistoryInfo, cleanLive, cleanNotes, cleanPlugins, cleanStatic, cleanStatus,
    text,
} from '../../src/friendshape.js';
import {liveWithInventories, mergeHistory} from '../../src/relayanswers.js';
import {METRICS} from '../../src/metrics.js';
import {checkNeeds, resourcesOf, whereItem} from '../../src/resources.js';
import {querySeries} from '../../src/series.js';

const realFetch = window.fetch.bind(window);
const FIRST_MS = 15000; // how long the first calls wait for the relay

const read = (key) => {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
};
const keep = (key, value) => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch { /* private window: the link still works */
    }
};

// The link's token leaves the address bar at once; this browser remembers the last link it opened.
const asked = readRelayHash(window.location.hash);
if (asked) {
    keep('sv.link', asked);
    window.history.replaceState(null, '', window.location.pathname);
    // Offer the Windows app once per host (web/src/appoffer.jsx reads it).
    if (/Windows NT/.test(navigator.userAgent) && !read(`sv.offered.${asked.h}`)) {
        keep(`sv.offered.${asked.h}`, 1);
        try {
            sessionStorage.setItem('satiscope.offer', JSON.stringify({...asked, relay: true}));
        } catch { /* no storage: no offer */
        }
    }
}
const link = asked ?? read('sv.link');

const parts = {};
let fresh = null; // what was cleaned from `parts`, until one changes
let view = null;
let opened; // resolves once there is something to show, or nothing will come
const ready = new Promise((resolve) => (opened = resolve));
const streams = new Set();
let alertSeen = new Set();

const emit = (name, d) => streams.forEach((es) => es.emit(name, d));
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

const friend = () => !!view?.link?.sets.includes('friend');

const DOWN = ['gone', 'off', 'full', 'busy']; // the relay's states in which the host's data is not to be had
const silent = () => DOWN.includes(view.state) || !parts.head;

// The app hears of a lost or returned share as it does from a companion: its event stream fails or opens.
function tell(es) {
    const up = !silent();
    if (es.up === up) return;
    es.up = up;
    es.readyState = up ? 1 : 0;
    if (!up) return void es.onerror?.();
    es.onopen?.();
    es.emit('status', statusNow());
    es.emit('tips', cleaned().tips);
}

// Streams that have had their first word; the others wait for `ready`.
const retell = () => streams.forEach((es) => es.up !== undefined && tell(es));

function cleaned() {
    if (fresh) return fresh;
    const head = parts.head ?? {};
    const status = cleanStatus(head.status);
    const world = status.world ?? text(parts.board?.world, 200) ?? '';
    const health = cleanHealth(status.health, world);
    let live = null;
    if (parts.live) {
        live = cleanLive(liveWithInventories(parts.live, parts.inv), world);
        if (live && parts.extra?.plugins) live.plugins = cleanPlugins(parts.extra.plugins);
    }
    const layers = cleanStatic(parts.static);
    const alerts = cleanNotes(parts.extra?.alerts);
    const tips = cleanNotes(parts.extra?.tips ?? head.tips);
    const forecast = head.forecast ? cleanForecast(head.forecast) : null;
    return (fresh = {status, world, health, live, layers, alerts, tips, forecast});
}

// The host's PC on and its game running, as far as this page knows.
const online = () => !!view?.host && parts.head?.status?.online === true;

function statusNow() {
    const c = cleaned();
    const live = online();
    return {
        mode: 'live', version: text(parts.head?.status?.version, 40), feed: 'push', online: live, sources: [], summary: '',
        health: c.health, save: null,
        last: live ? null : {time: c.status.time ?? view.time, world: c.world},
        game: null, shared: true,
    };
}

const boardNow = () => {
    const b = parts.board;
    const keys = cleanBoardKeys(b?.keys);
    return keys ? {world: text(b.world, 200) ?? '', rev: Number.isSafeInteger(b.rev) ? b.rev : 0, keys} : null;
};

function received(name, value) {
    parts[name] = value;
    fresh = null;
    const c = cleaned();
    if (parts.head) {
        emit('status', statusNow());
        if (parts.live) opened();
    }
    if ((name === 'live' || name === 'inv' || name === 'extra') && c.live) emit('live', c.live);
    if (name === 'static') emit('static', {at: Date.now()});
    if (name === 'head' && !parts.extra) emit('tips', c.tips);
    if (name === 'extra') {
        emit('tips', c.tips);
        const news = c.alerts.filter((a) => !alertSeen.has(`${a.key}|${a.time}`));
        if (news.length && alertSeen.size) emit('alerts', news);
        alertSeen = new Set(c.alerts.map((a) => `${a.key}|${a.time}`));
        if (!alertSeen.size) alertSeen.add('');
    }
    if (name === 'board') {
        const b = boardNow();
        if (b) emit('board', {world: b.world, rev: b.rev, keys: Object.fromEntries(Object.entries(b.keys).map(([k, e]) => [k, {rev: e.rev}]))});
    }
    retell();
}

function changed() {
    fresh = null;
    if (DOWN.includes(view.state)) opened();
    else if (parts.head) emit('status', statusNow());
    retell();
}

function start() {
    let device = read('sv.device');
    if (typeof device !== 'string') keep('sv.device', (device = b64u(random(16))));
    const seenKey = `sv.seen:${link.h}`;
    view = new RelayView({
        relay: window.location.origin, ...link, device, seen: read(seenKey) ?? {}, onSeen: (s) => keep(seenKey, s),
        onPart: received, onChange: changed,
    });
    view.start().catch(() => opened());
    // A copy the relay kept may hold less than everything: show what there is.
    setTimeout(opened, FIRST_MS);
    const soon = () => view.state === 'open' && parts.head && setTimeout(opened, 1500);
    const wait = setInterval(() => soon() && clearInterval(wait), 500);
}

function resources(live, q) {
    if (q.get('where')) return json(whereItem(live, live.areas, q.get('where')));
    const book = resourcesOf(live, live.areas);
    const pairs = (key, field) => q.getAll(key).slice(0, 10).map((v) => {
        const i = v.lastIndexOf(':');
        return i > 0 ? {name: v.slice(0, i), [field]: Number(v.slice(i + 1))} : null;
    }).filter(Boolean);
    const needs = [...pairs('need', 'amount'), ...pairs('rate', 'perMin')];
    if (needs.length) return json(checkNeeds(book, {area: q.get('area'), floor: q.get('floor')}, needs));
    const area = q.get('area');
    if (!area) return json(book);
    const a = book.areas.find((x) => x.id === area);
    return a ? json(a) : json({error: 'Unknown area'}, 404);
}

async function answer(url, init) {
    await ready;
    const p = url.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    // This page is never the host's own, whatever became of the share: without an answer here the app waits for ever.
    if (p === '/share/me') {
        return json({name: 'Guest', scope: view.link?.scope === 'board' ? 'board' : 'read', world: cleaned().world, shared: true, ...(!view.link || friend() ? null : {general: true})});
    }
    // What the app already knows how to show: 401 = the link is over, no answer = the host does not share.
    if (view.state === 'gone' || view.state === 'full') return json({error: 'This link no longer works'}, 401);
    if (silent()) return json({error: 'Not shared right now'}, 503);
    const c = cleaned();
    if (p === '/api/board') {
        if (method === 'GET') {
            const b = boardNow();
            return b ? json(b) : json({error: 'Not found'}, 404);
        }
        const r = await view.edit(JSON.parse(init.body));
        const keys = cleanBoardKeys(r.body?.keys);
        return json(keys ? {world: text(r.body.world, 200), rev: Number(r.body.rev) || 0, keys} : {error: text(r.body?.error, 200) ?? 'Not saved'}, Number(r.status) || 500);
    }
    if (method !== 'GET') return json({error: 'Not found'}, 404);
    switch (p) {
        case '/api/status':
            return json(statusNow());
        case '/api/live':
            return json(c.live ?? {});
        case '/api/doctor':
            return c.live?.doctor ? json(c.live.doctor) : json({error: 'No live game data'}, 503);
        case '/api/static':
            return parts.static ? json(c.layers) : json({error: 'Not ready'}, 503);
        case '/api/alerts':
            return json(c.alerts);
        case '/api/tips':
            return json(c.tips.filter((t) => t.id > (Number(url.searchParams.get('since')) || 0)));
        case '/api/forecast':
            return c.forecast ? json(c.forecast) : json({error: 'History is not available'}, 503);
        case '/api/resources':
            return c.live ? resources(c.live, url.searchParams) : json({error: 'No live game data'}, 503);
        case '/api/history': {
            const series = mergeHistory(parts, friend());
            return json(querySeries({series, metrics: METRICS}, url.searchParams, series.t.at(-1) ?? Date.now()));
        }
        case '/api/history/info':
            return json(cleanHistoryInfo({...parts.history?.info, oldest: mergeHistory(parts, friend()).t[0]}));
        case '/api/refresh':
            return json({ok: true});
        default:
            return json({error: 'Not found'}, 404);
    }
}

window.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, window.location.href);
    if (url.origin !== window.location.origin || !/^\/(api|share)\//.test(url.pathname)) return realFetch(input, init);
    return answer(url, init);
};

// /api/events: the current state once, then whatever arrives; an error while nothing is shared.
window.EventSource = class {
    readyState = 0;
    listeners = {};

    constructor() {
        streams.add(this);
        ready.then(() => streams.has(this) && tell(this));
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

if (link) start();
else {
    // No link was opened in this browser: the app has nothing to show.
    document.body.innerHTML = '<p style="padding:24px;margin:0">This link is incomplete. Ask the host for a new one.</p>';
}
