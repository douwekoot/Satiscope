// Why a machine has no power: { why: 'wire' } nothing is connected to it, { why: 'switch', name } a power switch that is
// off cuts it from a grid that has power, { why: 'source' } nothing feeds its grid. Set as `NoPower` on the machine.

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export class Union {
    parent = new Map();

    find(a) {
        if (!this.parent.has(a)) this.parent.set(a, a);
        let r = a;
        while (this.parent.get(r) !== r) r = this.parent.get(r);
        while (a !== r) {
            const n = this.parent.get(a);
            this.parent.set(a, r);
            a = n;
        }
        return r;
    }

    join(a, b) {
        const x = this.find(a);
        const y = this.find(b);
        if (x !== y) this.parent.set(x, y);
    }
}

/**
 * Circuits and switches as a graph. circuitsOf: id -> [circuit]; switches: [{ a, b, on, name }] (a, b: its two circuits);
 * feeds: circuits that have power. Returns why(circuit): null when powered, else the cause.
 */
export function gridCauses(switches, feeds) {
    const now = new Union();
    const closed = new Union(); // as it would be with every switch on
    const wired = switches.filter((s) => s.a != null && s.b != null);
    for (const s of wired) {
        if (s.on) now.join(s.a, s.b);
        closed.join(s.a, s.b);
    }
    const fed = new Set(feeds.map((c) => now.find(c)));
    const reachable = new Set(feeds.map((c) => closed.find(c)));
    return (circuit) => {
        const grid = now.find(circuit);
        if (fed.has(grid)) return null;
        if (!reachable.has(closed.find(circuit))) return {why: 'source'};
        const off = wired.filter((s) => !s.on && closed.find(s.a) === closed.find(circuit));
        // The switch that has power on its other side; with two in a row, the one on this grid.
        const on = (c) => now.find(c);
        const near = off.find((s) => (on(s.a) === grid && fed.has(on(s.b))) || (on(s.b) === grid && fed.has(on(s.a))))
            ?? off.find((s) => on(s.a) === grid || on(s.b) === grid) ?? off[0];
        return {why: 'switch', name: near?.name || 'Power Switch'};
    };
}

/**
 * Marks the machines of live FRM data (getFactory, getExtractor) that a switched-off power switch cuts off. FRM gives
 * them a circuit of their own, so without this they only look idle. A machine without any wire has circuit -1.
 */
export function markPower(data) {
    const fed = arr(data?.getPower).filter((c) => num(c?.PowerCapacity) > 0 || num(c?.PowerProduction) > 0 || num(c?.BatteryPercent) > 0)
        .flatMap((c) => arr(c.AssociatedCircuits).map(Number));
    const id = (v) => (v != null && Number(v) >= 0 ? Number(v) : null);
    const switches = arr(data?.getSwitches).map((s) => ({
        a: id(s?.Primary), b: id(s?.Secondary), on: !!s?.IsOn, name: s?.SwitchTag || s?.Name,
    }));
    const why = fed.length && switches.some((s) => !s.on) ? gridCauses(switches, fed) : null;
    for (const m of [...arr(data?.getFactory), ...arr(data?.getExtractor)]) {
        const pi = m?.PowerInfo;
        if (!pi || pi.fromSave) continue; // a save: savesource.js has set NoPower
        delete m.NoPower;
        if (pi.CircuitID === -1 || pi.CircuitGroupID === -1) m.NoPower = {why: 'wire'};
        else if (why && !m.IsProducing && !m.IsPaused) {
            const cause = why(Number(pi.CircuitID));
            if (cause?.why === 'switch') m.NoPower = cause;
        }
    }
}
