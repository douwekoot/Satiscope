// Which world is loaded, for the autostart watcher (src/autostart.js). FRM can crash the game when a request arrives
// while its push loop runs, and the companion spaces its own requests around that. So while a companion runs the
// watcher asks the companion, never FRM. Only with no companion at all does it send FRM one request.

// Windows takes about 2 s to report a closed port, so the wait is well above that.
/** 'up' with its status, 'none' (nothing listens on the port), or 'unknown' (something is there but gave no usable answer). */
export async function companionState(port, {fetchFn = fetch, timeoutMs = 6000} = {}) {
    try {
        const res = await fetchFn(`http://127.0.0.1:${port}/api/status`, {signal: AbortSignal.timeout(timeoutMs)});
        if (!res.ok) return {state: 'unknown', status: null};
        return {state: 'up', status: await res.json()};
    } catch (e) {
        return {state: e?.cause?.code === 'ECONNREFUSED' ? 'none' : 'unknown', status: null};
    }
}

/** The world the companion follows, or null while it gets no answer from FRM. */
export function worldOfStatus(status) {
    if (!(status?.frmOnline ?? status?.online)) return null;
    return status.world?.followed ?? status.health?.world ?? null;
}

/**
 * Whether the watcher opens the map window with its companion. Not in a world where you ran Satiscope yourself: you
 * closed that window. Another world or the next game start opens it again.
 */
export class WindowRule {
    #world = null;

    /** A companion that is not the watcher's own runs in this world. */
    seen(world) {
        this.#world = world;
    }

    reset() {
        this.#world = null;
    }

    opens(world) {
        return this.#world !== world;
    }
}

/**
 * { session, companion }. `ownChild`: the watcher's own companion process is alive (it may still be starting, so a
 * closed port does not mean FRM is free). `askFrm`: async () => world name or null.
 */
export async function loadedWorld({port, ownChild, askFrm, state = companionState}) {
    const c = await state(port);
    if (c.state === 'up') return {session: worldOfStatus(c.status), companion: true};
    if (ownChild || c.state === 'unknown') return {session: null, companion: c.state === 'unknown'};
    return {session: await askFrm(), companion: false};
}
