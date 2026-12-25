// What happened in the factory, worked out from one poll to the next: machines built and removed, tripped fuses,
// derailed trains, full storage (the Timeline page) and each train's, vehicle's and drone's visits to its stops
// (Transport > Analytics).
// Pure: it keeps state between polls and returns what to store (src/history.js). Times are only as fine as the polls.
const GAP_MS = 60000; // (or 2.5 polls, set by core.js) longer without a poll: the game was off or paused, so nothing may be measured across it
const SETTLE_MS = 5 * 60000; // building goes machine by machine: one event once nothing changed for this long
const LONG_MS = 60 * 60000; // ... or after this long anyway
const FULL_MS = 2 * 60000; // storage that is full this long

// Everything that drives between stops, in the shape of a train. Vehicle and drone ids carry their kind, which is how
// analytics tells them apart. A drone only shows flying or at a port, so it has no waiting time of its own.
function movers(live, errors) {
    const trains = errors.getTrains ? [] : live.trains ?? [];
    const others = (live.vehicles ?? []).filter((v) => !(v.type === 'Drone' ? errors.getDrone : errors.getVehicles)).map((v) => {
        const drone = v.type === 'Drone';
        return {
            id: `${drone ? 'drone' : 'vehicle'}:${v.id}`, name: v.name, route: v.stops, to: v.nextName, manual: !v.auto,
            docked: drone ? !v.flying : v.docking, speed: drone ? Number(v.flying) : v.speed,
        };
    });
    return [...trains, ...others];
}

export class EventWatch {
    constructor({gapMs = GAP_MS} = {}) {
        this.gapMs = gapMs;
        this.reset();
    }

    reset() {
        this.last = null;
        this.machines = null; // ids at the last event
        this.build = null; // { since, changed, ids }
        this.open = new Map(); // key -> the event that is still going on
        this.full = new Map(); // storage id -> since
        this.trains = new Map();
    }

    /**
     * live: the layers of the followed world (server.live), health: analysis.healthOf, errors: snapshot.errors.
     * Returns { events: [new], ended: [events that now have an end], visits: [] }. Events carry `end` once over.
     */
    update({time, live, health, errors = {}, paused = false}) {
        const out = {events: [], ended: [], visits: []};
        const gap = this.last !== null && time - this.last > this.gapMs;
        if (paused || gap) {
            this.trains.clear();
            for (const id of this.full.keys()) if (!this.open.has(`full:${id}`)) this.full.delete(id); // an open event goes on
        }
        this.last = time;
        if (paused || !live) return out;
        if (!errors.getFactory && !errors.getGenerators && !errors.getExtractor) this.#built(time, live, out);
        const bad = new Map();
        if (!errors.getPower) for (const c of health?.power?.circuits ?? []) if (c.fuse) {
            const on = c.circuits?.length ? c.circuits : [c.id];
            const ids = [...(live.machines ?? []), ...(live.generators ?? []), ...(live.extractors ?? [])].filter((m) => on.includes(m.circuit)).map((m) => m.id);
            bad.set(`fuse:${c.id}`, {kind: 'fuse', name: `Circuit ${c.id}`, ids});
        }
        if (!errors.getTrains) for (const t of live.trains ?? []) if (t.derailed) bad.set(`derailed:${t.id}`, {kind: 'derailed', name: t.name, ids: [t.id]});
        if (!errors.getStorageInv) {
            const full = new Set(health?.storageFullIds ?? []);
            for (const id of this.full.keys()) if (!full.has(id)) this.full.delete(id);
            for (const id of full) {
                const since = this.full.get(id) ?? this.full.set(id, time).get(id);
                if (time - since < FULL_MS) continue;
                const s = (live.storage ?? []).find((x) => x.id === id);
                bad.set(`full:${id}`, {kind: 'full', name: s?.name ?? 'Storage', ids: [id], t: since});
            }
        }
        for (const [key, e] of bad) {
            if (this.open.has(key)) continue;
            const event = {t: time, end: null, delta: null, ...e};
            this.open.set(key, event);
            out.events.push(event);
        }
        const skipped = {fuse: errors.getPower, derailed: errors.getTrains, full: errors.getStorageInv};
        for (const [key, event] of this.open) {
            if (bad.has(key) || skipped[event.kind]) continue;
            this.open.delete(key);
            event.end = time;
            out.ended.push(event);
        }
        this.#visits(time, movers(live, errors), out);
        return out;
    }

    #built(time, live, out) {
        const now = new Set([...(live.machines ?? []), ...(live.generators ?? []), ...(live.extractors ?? [])].map((m) => m.id).filter(Boolean));
        if (!now.size) return; // nothing loaded yet, not a factory torn down
        if (!this.machines) {
            this.machines = now;
            return;
        }
        const added = [...now].filter((id) => !this.machines.has(id));
        const removed = [...this.machines].filter((id) => !now.has(id));
        if (!added.length && !removed.length) {
            this.build = null;
            return;
        }
        const sig = `${added.join()}|${removed.join()}`;
        if (!this.build) this.build = {since: time, changed: time, sig};
        if (this.build.sig !== sig) Object.assign(this.build, {changed: time, sig});
        if (time - this.build.changed < SETTLE_MS && time - this.build.since < LONG_MS) return;
        const areaOf = new Map();
        for (const a of live.areas ?? []) for (const l of a.levels ?? []) for (const id of l.ids ?? []) areaOf.set(id, a.name);
        const groups = new Map();
        for (const id of added) {
            const name = areaOf.get(id) ?? 'Outside the factories';
            (groups.get(name) ?? groups.set(name, []).get(name)).push(id);
        }
        for (const [name, ids] of groups) out.events.push({t: this.build.since, end: this.build.since, kind: 'built', name, delta: ids.length, ids});
        if (removed.length) out.events.push({t: this.build.since, end: this.build.since, kind: 'removed', name: 'Machines', delta: -removed.length, ids: []});
        this.machines = now;
        this.build = null;
    }

    // A visit is the way to a station, the wait outside it and the time docked, stored when the train leaves.
    #visits(time, trains, out) {
        const seen = new Set();
        for (const t of trains) {
            seen.add(t.id);
            let s = this.trains.get(t.id);
            if (!s || t.derailed || t.manual) {
                // The first leg is only seen in part, so it is not kept.
                this.trains.set(t.id, {time, docked: t.docked, stop: t.docked ? null : t.to, travel: 0, wait: 0, load: 0, part: true});
                continue;
            }
            const dt = (time - s.time) / 1000;
            s.time = time;
            if (t.docked) s.load += dt;
            else if (t.speed !== 0) s.travel += dt;
            else s.wait += dt;
            if (s.docked && !t.docked) {
                if (!s.part && s.stop) {
                    out.visits.push({
                        t: time, train: String(t.id), name: t.name, route: (t.route ?? []).join('\n'), stop: s.stop,
                        travel: Math.round(s.travel), wait: Math.round(s.wait), load: Math.round(s.load),
                    });
                }
                Object.assign(s, {travel: 0, wait: 0, load: 0, part: false, stop: t.to});
            } else if (!t.docked) s.stop = t.to; // the game moves on to the next stop while docked: keep the one it came for
            s.docked = t.docked;
        }
        for (const id of this.trains.keys()) if (!seen.has(id)) this.trains.delete(id);
    }
}
