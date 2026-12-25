// Who plays: per player and per world, how long the companion has seen them online and when it saw them last, plus
// join and leave events. FRM has no play time of its own, so only time while the companion runs counts.
// Memory only when dir is null, else one file per world (the world name never becomes part of a path).
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';

const MAX_GAP_MS = 60000; // (or 2.5 polls, set by core.js) a longer hole between two polls (FRM away, PC asleep) is not counted
const LEAVE_MS = 30000; // gone this long before it counts as leaving, so a flap says nothing
const SAVE_EVERY_MS = 60000;
const MAX_PLAYERS = 64;

const dayOf = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export class PlayerWatch {
    #dir;
    #gapMs;
    #worlds = new Map(); // world -> {name: {totalMs, todayMs, day, lastSeen}}
    #live = new Map(); // name -> {online, since, goneAt}, of the world being watched
    #world = null;
    #last = 0;
    #savedAt = 0;

    constructor({dir = null, gapMs = MAX_GAP_MS} = {}) {
        this.#dir = dir;
        this.#gapMs = gapMs;
    }

    #file(world) {
        return path.join(this.#dir, `players-${createHash('sha256').update(world, 'utf8').digest('hex').slice(0, 16)}.json`);
    }

    #records(world) {
        if (!this.#worlds.has(world)) {
            let players = {};
            if (this.#dir) {
                try {
                    const d = JSON.parse(readFileSync(this.#file(world), 'utf8'));
                    if (d && typeof d.players === 'object' && d.players) players = d.players;
                } catch { /* missing or unreadable: start empty */
                }
            }
            this.#worlds.set(world, players);
        }
        return this.#worlds.get(world);
    }

    save(now = Date.now()) {
        this.#savedAt = now;
        if (!this.#dir || this.#world === null) return;
        mkdirSync(this.#dir, {recursive: true});
        const file = this.#file(this.#world);
        writeFileSync(`${file}.tmp`, JSON.stringify({world: this.#world, players: this.#records(this.#world)}));
        renameSync(`${file}.tmp`, file);
    }

    /**
     * `list` is FRM getPlayer. Returns {stats: {name: {todayMs, totalMs, since, lastSeen}}, events: [{type, name, time}]}.
     * The first look at a world, or the first after a long hole, only takes stock: nobody "joins" then.
     * Without a list (the request failed) nobody left either: everything stays as it was.
     */
    update(world, list, now = Date.now(), {paused = false} = {}) {
        const w = typeof world === 'string' && world ? world : 'default';
        if (!Array.isArray(list)) return {stats: this.#stats(w, now), events: []};
        if (this.#world !== null && this.#world !== w) this.save(now);
        const fresh = this.#world !== w || now - this.#last > this.#gapMs;
        const gap = fresh || paused ? 0 : Math.max(0, now - this.#last);
        if (fresh) this.#live.clear();
        this.#world = w;
        this.#last = now;

        const records = this.#records(w);
        const online = new Set(list.filter((p) => p?.Online && typeof p.Name === 'string' && p.Name).map((p) => p.Name));
        const events = [];
        for (const name of online) {
            if (!Object.hasOwn(records, name)) {
                if (Object.keys(records).length >= MAX_PLAYERS) continue;
                records[name] = {totalMs: 0, todayMs: 0, day: dayOf(now), lastSeen: now};
            }
            const r = records[name];
            if (r.day !== dayOf(now)) Object.assign(r, {day: dayOf(now), todayMs: 0});
            let s = this.#live.get(name);
            if (!s) {
                s = {since: now, goneAt: null, counted: false};
                this.#live.set(name, s);
                if (!fresh) events.push({type: 'join', name, time: now});
            } else if (s.goneAt === null) {
                r.totalMs += gap;
                r.todayMs += gap;
            }
            s.goneAt = null;
            r.lastSeen = now;
        }
        for (const [name, s] of this.#live) {
            if (online.has(name)) continue;
            s.goneAt ??= now;
            if (now - s.goneAt < LEAVE_MS) continue;
            this.#live.delete(name);
            events.push({type: 'leave', name, time: now});
        }

        if (events.length || now - this.#savedAt >= SAVE_EVERY_MS) {
            try {
                this.save(now);
            } catch { /* a full or locked disk must not stop the poll */
            }
        }
        return {stats: this.#stats(w, now), events};
    }

    #stats(world, now) {
        const live = world === this.#world && now - this.#last <= this.#gapMs ? this.#live : new Map();
        const stats = {};
        for (const [name, r] of Object.entries(this.#records(world))) {
            stats[name] = {
                todayMs: r.day === dayOf(now) ? r.todayMs : 0,
                totalMs: r.totalMs,
                since: live.get(name)?.since ?? null,
                lastSeen: r.lastSeen,
            };
        }
        return stats;
    }

    /** Delete what is kept about a world's players. */
    forget(world) {
        this.#worlds.delete(world);
        if (this.#world === world) {
            this.#world = null;
            this.#live.clear();
        }
        if (this.#dir) rmSync(this.#file(world), {force: true});
    }
}

/** A join or leave as an alert, for the same toasts and Discord channel as the other alerts. */
export const playerAlert = (e) => ({
    key: `player:${e.type}:${e.name}`,
    kind: e.type === 'join' ? 'playerJoin' : 'playerLeave',
    title: `${e.name} ${e.type === 'join' ? 'joined' : 'left'} the game`,
    body: '',
    target: {type: 'player', id: e.name},
    time: e.time,
    reminder: false,
});
