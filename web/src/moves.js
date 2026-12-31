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

/** A `move` event, or null: a whole snapshot arrived and says it all. */
export function setMoves(event) {
    if (!event && !moves) return;
    moves = event ? {trains: patch(event.trains, 'id'), vehicles: patch(event.vehicles, 'id'), players: patch(event.players, 'name')} : null;
    moveListeners.forEach((fn) => fn());
}

/** The model's list of 'trains', 'vehicles' or 'players' with what moved since. */
export function moved(list, kind) {
    const by = moves?.[kind];
    if (!by?.size || !list) return list ?? [];
    const key = kind === 'players' ? 'name' : 'id';
    return list.map((o) => {
        const now = by.get(o[key]);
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
