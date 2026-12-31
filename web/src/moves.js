// What arrives between two live snapshots (our mod, src/server.js): where trains, players and vehicles are now (the
// `move` event) and which endpoints changed (`changed`). Kept outside React state: a moving train redraws the map's
// canvas and renders nothing.
import {useEffect, useRef} from 'react';

const m = (cm) => Math.round(cm) / 100;

let moves = null; // {trains: Map, vehicles: Map, players: Map}, or null when the last snapshot is the newest
const moveListeners = new Set();
const changeListeners = new Set();

const patch = (list, key) => new Map((list ?? []).map((o) => {
    const {x, y, ...rest} = o;
    delete rest[key];
    if (rest.speed !== undefined) rest.speed = Math.abs(rest.speed);
    return [o[key], {...rest, xy: [m(x), m(y)]}];
}));

// Match players by ID, with name only as a fallback when no ID is present.
const patchPlayers = (list) => {
    const byId = new Map();
    const byName = new Map();
    for (const o of list ?? []) {
        const {x, y, id, name, ...rest} = o;
        if (rest.speed !== undefined) rest.speed = Math.abs(rest.speed);
        const entry = {...rest, xy: [m(x), m(y)]};
        if (id) byId.set(id, entry);
        if (name) byName.set(name, entry);
    }
    return {byId, byName};
};

/** A `move` event, or null: a whole snapshot arrived and says it all. */
export function setMoves(event) {
    if (!event && !moves) return;
    moves = event ? {trains: patch(event.trains, 'id'), vehicles: patch(event.vehicles, 'id'), players: patchPlayers(event.players)} : null;
    moveListeners.forEach((fn) => fn());
}

/** The model's list of 'trains', 'vehicles' or 'players' with what moved since. */
export function moved(list, kind) {
    if (!list) return [];
    if (kind === 'players') {
        const p = moves?.players;
        if (!p || (!p.byId.size && !p.byName.size)) return list;
        return list.map((o) => {
            const now = o.id && p.byId.size ? p.byId.get(o.id) : p.byName.get(o.name);
            return now ? {...o, ...now} : o;
        });
    }
    const by = moves?.[kind];
    if (!by?.size) return list;
    return list.map((o) => {
        const now = by.get(o.id);
        return now ? {...o, ...now} : o;
    });
}

export function onMoves(fn) {
    moveListeners.add(fn);
    return () => moveListeners.delete(fn);
}

export function emitChanged(endpoints) {
    changeListeners.forEach((fn) => fn(endpoints));
}

/** Runs `load` as soon as one of `endpoints` changes, so a page that fetches its own figures does not wait for its timer. */
export function useOnChange(endpoints, load) {
    const now = useRef(load);
    now.current = load;
    useEffect(() => {
        const fn = (changed) => changed.some((e) => endpoints.includes(e)) && now.current?.();
        changeListeners.add(fn);
        return () => changeListeners.delete(fn);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
