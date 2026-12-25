// Keeps FRM's HTTP server and its WebSocket push from working at the same moment.
// FRM (uWebSockets) crashed inside AsyncSocket::cork() while answering an HTTP request on the loop thread, with the
// push loop (PushUpdatedData) running on a timer at the same time: the two share socket state and FRM does not lock it
// (crash in the game log 2026-12-07 19:30, and an earlier one in PushUpdatedData). We cannot fix FRM, so while the
// socket is live every HTTP request
// - waits its turn (one at a time, never several in parallel), and
// - starts only in the quiet gap right after a push burst finished, as far from the next push as it can be.
// With no live socket (--no-push, FRM older, the socket quiet for `staleMs`) nothing waits: there is no push to collide with.
// Read-only like frm.js: it only delays requests, never sends or changes any.

export class FrmGate {
    /**
     * @param socket   FrmSocket (src/frmsocket.js): `connected`, `lastCycle`, events `cycle` and `close`
     * @param staleMs  a socket quiet this long counts as not pushing (same value as the Poller's)
     * @param windowMs a request may start this long after a burst ended
     */
    constructor({socket, staleMs = 15000, windowMs = 250, now = Date.now} = {}) {
        Object.assign(this, {socket, staleMs, windowMs, now});
        this.tail = Promise.resolve();
    }

    // True from the first message of a push until it is over (a push that follows another at once included).
    get #receiving() {
        return !!this.socket?.receiving;
    }

    get pushing() {
        return !!this.socket?.connected && this.now() - this.#lastBurst() < this.staleMs;
    }

    // Time of the last push burst; before the first one, the time the socket connected.
    #lastBurst() {
        const {socket} = this;
        return Math.max(socket.lastCycle || 0, socket.connectedAt || 0);
    }

    /** Runs `fn` (one FRM HTTP request) after the requests queued before it, in a quiet gap while FRM pushes. */
    run(fn) {
        const result = this.tail.then(() => this.#quiet()).then(fn);
        this.tail = result.catch(() => {}); // a failed request must not block the queue
        return result;
    }

    async #quiet() {
        while (this.pushing && (this.#receiving || this.now() - this.#lastBurst() > this.windowMs)) await this.#nextBurst();
    }

    // Resolves when a push burst completes, the socket closes, or (never stuck) the socket would count as stale.
    #nextBurst() {
        const {socket} = this;
        return new Promise((resolve) => {
            const done = () => {
                clearTimeout(timer);
                socket.off('cycle', done);
                socket.off('close', done);
                resolve();
            };
            const timer = setTimeout(done, this.staleMs);
            timer.unref?.();
            socket.on('cycle', done);
            socket.on('close', done);
        });
    }
}
