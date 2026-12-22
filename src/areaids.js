// Lasting ids for areas. Areas are worked out again from the machines on every poll, so an id has to be carried over:
// Work check-offs, projects, categories and hidden problems are all stored under it. Each world remembers which machines
// every id has held; an area takes the id it shares the most machines with, and a new area gets a number never used before.
//
// Storage: one file per world in `dir` (area-ids/<first 16 hex of sha256(world)>.json); memory only when dir is null.
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';

const MAX_MACHINES = 20000; // remembered per area, newest kept
const numberOf = (id) => Number(/^A(\d+)$/.exec(id)?.[1]) || 0;
const inside = (b, x, y) => Array.isArray(b) && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

/**
 * An id per area, in the order given. areas: [{x, y, ids}] (ids of its machines); known: [{id, box, ids}].
 * Pairs that share the most machines go first. An area that shares none takes an unused id whose box holds its centre.
 */
export function matchIds(areas, known) {
    const holders = new Map(); // machine id -> indexes in known
    known.forEach((k, i) => k.ids.forEach((m) => (holders.has(m) ? holders.get(m).push(i) : holders.set(m, [i]))));
    const pairs = [];
    areas.forEach((a, ai) => {
        const shared = new Map();
        for (const m of a.ids) for (const ki of holders.get(m) || []) shared.set(ki, (shared.get(ki) || 0) + 1);
        for (const [ki, n] of shared) pairs.push({ai, ki, n});
    });
    pairs.sort((p, q) => q.n - p.n || numberOf(known[p.ki].id) - numberOf(known[q.ki].id));
    const out = areas.map(() => null);
    const used = new Set();
    for (const {ai, ki} of pairs) {
        if (out[ai] || used.has(ki)) continue;
        out[ai] = known[ki].id;
        used.add(ki);
    }
    areas.forEach((a, ai) => {
        if (out[ai]) return;
        const ki = known.findIndex((k, i) => !used.has(i) && inside(k.box, a.x, a.y));
        if (ki < 0) return;
        out[ai] = known[ki].id;
        used.add(ki);
    });
    let next = Math.max(0, ...known.map((k) => numberOf(k.id))) + 1;
    return out.map((id) => id ?? `A${next++}`);
}

/** What a saved state (src/laststate.js) says about its areas: the ids an older version gave them. */
export function knownFromLive(live) {
    return (live?.areas || []).filter((a) => numberOf(a.id)).map((a) => ({
        id: a.id,
        box: a.box ?? null,
        ids: [...new Set([...(a.levels || a.floors || []).flatMap((l) => l.ids || []), ...(a.extractorIds || [])])],
    }));
}

export class AreaIds {
    #dir;
    #seed;
    #worlds = new Map(); // world -> [{id, box, ids}]

    /** @param seed (world) => known list for a world without a file yet, or null */
    constructor({dir = null, seed = null} = {}) {
        this.#dir = dir;
        this.#seed = seed;
    }

    #file(world) {
        return path.join(this.#dir, `${createHash('sha256').update(world, 'utf8').digest('hex').slice(0, 16)}.json`);
    }

    #known(world) {
        if (!this.#worlds.has(world)) this.#worlds.set(world, this.#load(world) ?? this.#seed?.(world) ?? []);
        return this.#worlds.get(world);
    }

    #load(world) {
        if (!this.#dir) return null;
        try {
            const d = JSON.parse(readFileSync(this.#file(world), 'utf8'));
            const list = Array.isArray(d.areas) ? d.areas.filter((a) => numberOf(a?.id) && Array.isArray(a.ids)) : [];
            return list.length ? list : null;
        } catch {
            return null; // no file yet, or unreadable: start from the last known state
        }
    }

    /** The ids for these areas. `keep`: remember them (false for incomplete data). */
    assign(world, areas, {keep = true} = {}) {
        const known = this.#known(world);
        const ids = matchIds(areas, known);
        if (keep) this.#remember(world, known, areas, ids);
        return ids;
    }

    #remember(world, known, areas, ids) {
        const next = new Map(known.map((k) => [k.id, k]));
        let changed = false;
        areas.forEach((a, i) => {
            const old = next.get(ids[i]);
            const had = new Set(old?.ids);
            const fresh = a.ids.filter((m) => !had.has(m));
            if (old && !fresh.length) return;
            // Machines that are gone stay listed: data that comes in half (a world still loading) must not cost an area its id.
            next.set(ids[i], {id: ids[i], box: a.box ?? null, ids: [...(old?.ids || []), ...fresh].slice(-MAX_MACHINES)});
            changed = true;
        });
        // Areas that stand side by side now each own their machines: what one took along when they split leaves the other.
        const owner = new Map();
        areas.forEach((a, i) => a.ids.forEach((m) => owner.set(m, ids[i])));
        for (const id of ids) {
            const k = next.get(id);
            const own = k.ids.filter((m) => (owner.get(m) ?? id) === id);
            if (own.length === k.ids.length) continue;
            next.set(id, {...k, ids: own});
            changed = true;
        }
        if (!changed) return;
        this.#worlds.set(world, [...next.values()]);
        this.#save(world);
    }

    #save(world) {
        if (!this.#dir) return;
        try {
            mkdirSync(this.#dir, {recursive: true});
            const file = this.#file(world);
            writeFileSync(`${file}.tmp`, JSON.stringify({world, areas: this.#worlds.get(world)}));
            renameSync(`${file}.tmp`, file);
        } catch { /* the ids then hold until the companion stops */
        }
    }

    forget(world) {
        this.#worlds.delete(world);
        if (this.#dir) rmSync(this.#file(world), {force: true});
    }
}
