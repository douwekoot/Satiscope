// Alerts: the few problems worth a Windows toast while you play. Rule-based, from the same Summary as the tips.
// evaluateAlerts(summary) lists what is wrong now; AlertEngine decides what to announce:
//   - once when a problem starts, then a reminder every `remindMin` while it lasts (0 = never remind);
//   - a problem counts as fixed only after it is gone for `clearMin`, so a flapping fuse doesn't fire twice;
//   - nothing during quiet hours: a problem still there when they end fires then;
//   - nothing while the game is paused (data is frozen).
// The server sends the result to the desktop app (SSE event "alerts"), which shows the toasts.

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Settings file key "alerts" (see companion.config.example.json). Each kind can be switched off.
export const ALERT_DEFAULTS = {
    enabled: true, // master switch
    fuse: true, // fuse tripped on a circuit
    batteryLow: true, // batteries discharging and empty within `batteryMinutes`
    batteryEmpty: true, // batteries empty while the circuit draws more than it makes
    derailed: true, // train derailed
    storageFull: false, // storage that just filled up (full boxes are often deliberate buffers)
    players: true, // another player joins or leaves (src/players.js)
    batteryMinutes: 10,
    remindMin: 30, // reminder while a problem lasts; 0 = only once
    clearMin: 5, // gone this long before it counts as fixed (and can fire again)
    quietHours: null, // "23:00-07:00": no toasts in this local time range
};

export const ALERT_KINDS = ['fuse', 'batteryLow', 'batteryEmpty', 'derailed', 'storageFull'];

export function alertOptions(raw = {}) {
    return {...ALERT_DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {})};
}

const QUIET = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*-\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/;

/**
 * Alert settings from the map's settings panel, checked: known keys only, booleans for switches, whole minutes
 * in range, quiet hours "HH:MM-HH:MM" or null. Throws with a short message on a bad value.
 */
export function cleanAlertSettings(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected an object');
    const out = {};
    for (const k of ['enabled', 'players', ...ALERT_KINDS]) {
        if (!(k in input)) continue;
        if (typeof input[k] !== 'boolean') throw new Error(`${k} must be true or false`);
        out[k] = input[k];
    }
    const minutesIn = (k, lo, hi) => {
        if (!(k in input)) return;
        const v = Number(input[k]);
        if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`${k} must be a whole number from ${lo} to ${hi}`);
        out[k] = v;
    };
    minutesIn('batteryMinutes', 1, 120);
    minutesIn('remindMin', 0, 1440);
    if ('quietHours' in input) {
        const q = input.quietHours;
        if (q !== null && !(typeof q === 'string' && QUIET.test(q))) throw new Error('quietHours must look like 23:00-07:00, or null');
        out.quietHours = q === null ? null : q.replace(/\s+/g, '');
    }
    return out;
}

/** "HH:MM:SS" (FRM's BatteryTimeEmpty) to seconds; 0 when missing or malformed. */
export function hmsToSec(v) {
    const m = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(String(v ?? '').trim());
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

const minutes = (sec) => (sec < 60 ? 'under a minute' : `${Math.round(sec / 60)} min`);
// The map rings the circuit's machines and shows these figures in the alert's entry.
const circuitTarget = (c) => ({
    type: 'circuit',
    id: c.id,
    circuits: arr(c.circuits).length ? c.circuits : [c.id],
    usedMW: Math.round(num(c.consumedMW)),
    madeMW: Math.round(num(c.productionMW)),
    batteryPct: Math.round(num(c.batteryPct)),
    hasBatteries: num(c.batteryCapacity) > 0,
});

/**
 * Problems in this summary that are worth a toast. Each has a stable `key` (one per problem),
 * a `kind`, a short `title` and `body`, and a `target` the map can show: {type: 'circuit'|'trains'|'storage', id}.
 */
export function evaluateAlerts(summary, opts = {}) {
    const o = alertOptions(opts);
    if (!o.enabled) return [];
    const s = summary || {};
    const out = [];

    for (const c of arr(s.power?.circuits)) {
        if (!c) continue;
        if (o.fuse && c.fuseTripped) {
            out.push({
                key: `fuse:${c.id}`,
                kind: 'fuse',
                title: `Fuse tripped on circuit ${c.id}`,
                body: 'Machines on it have stopped. Reduce load or add power, then reset the fuse.',
                target: circuitTarget(c),
            });
            continue; // a tripped circuit's batteries are not the news
        }
        if (!(num(c.batteryCapacity) > 0)) continue;
        const draining = num(c.batteryOutputMW) > num(c.batteryInputMW);
        const left = num(c.batteryEmptySec);
        if (o.batteryEmpty && num(c.batteryPct) < 1 && num(c.consumedMW) > num(c.productionMW)) {
            out.push({
                key: `battery:empty:${c.id}`,
                kind: 'batteryEmpty',
                title: `Batteries empty on circuit ${c.id}`,
                body: 'The circuit uses more than it makes. The fuse trips next: add power or cut load.',
                target: circuitTarget(c),
            });
        } else if (o.batteryLow && draining && left > 0 && left <= o.batteryMinutes * 60) {
            out.push({
                key: `battery:low:${c.id}`,
                kind: 'batteryLow',
                title: `Batteries draining on circuit ${c.id}`,
                body: `Empty in ${minutes(left)} at ${Math.round(num(c.batteryPct))}%. Add power or cut load.`,
                target: circuitTarget(c),
            });
        }
    }

    if (o.derailed) {
        for (const t of arr(s.trains?.derailed)) {
            if (!t) continue;
            const name = /^train(?:\s|$)/i.test(String(t.name)) ? String(t.name) : `Train ${t.name}`;
            out.push({
                key: `train:derailed:${t.id ?? t.name}`,
                kind: 'derailed',
                title: `${name} derailed`,
                body: 'Re-rail it. Trains behind it are blocked.',
                target: {type: 'trains', id: t.id ?? t.name},
            });
        }
    }

    if (o.storageFull) {
        for (const f of arr(s.storage?.full)) {
            if (!f || f.newlyFull === false) continue;
            out.push({
                key: `storage:full:${f.id}`,
                kind: 'storageFull',
                title: `${f.name ?? 'Storage'} is full`,
                body: 'Machines feeding it back up. Add storage or use the surplus.',
                target: {type: 'storage', id: f.id},
            });
        }
    }
    return out;
}

/** Quiet hours "HH:MM-HH:MM" (may wrap past midnight) contain this local time? Malformed = never quiet. */
export function inQuietHours(range, date = new Date()) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/.exec(String(range ?? ''));
    if (!m) return false;
    const from = Number(m[1]) * 60 + Number(m[2]);
    const to = Number(m[3]) * 60 + Number(m[4]);
    const t = date.getHours() * 60 + date.getMinutes();
    if (from === to) return false;
    return from < to ? t >= from && t < to : t >= from || t < to;
}

export class AlertEngine {
    constructor(opts = {}, {now = Date.now} = {}) {
        this.opts = alertOptions(opts);
        this.now = now;
        this.active = new Map(); // key -> { firedAt (null = not yet), seenAt }
    }

    /** Another world is being played: what was active belonged to the previous one. */
    reset() {
        this.active.clear();
    }

    /** Problems that have raised an alert and are not fixed yet. */
    get firing() {
        return [...this.active.values()].filter((s) => s.firedAt !== null).length;
    }

    /** New settings from the panel; what is active stays active (no repeat toasts for a known problem). */
    setOptions(opts) {
        this.opts = alertOptions(opts);
    }

    /** Alerts to announce now, each with `reminder: true` when it is a repeat. */
    update(summary, {paused = false, extra = []} = {}) {
        const t = this.now();
        if (paused) return []; // frozen data: keep state, announce nothing
        const o = this.opts;
        // `extra`: alerts from plugin rules (src/plugins/host.js); they follow the same on/off, timers and quiet hours.
        const current = evaluateAlerts(summary, o).concat(o.enabled ? extra : []);
        const keys = new Set(current.map((a) => a.key));
        for (const [k, st] of this.active) if (!keys.has(k) && t - st.seenAt >= o.clearMin * 60000) this.active.delete(k);
        const quiet = inQuietHours(o.quietHours, new Date(t));
        const fire = [];
        for (const a of current) {
            const st = this.active.get(a.key) ?? {firedAt: null, seenAt: t};
            st.seenAt = t;
            this.active.set(a.key, st);
            if (quiet) continue;
            const due = st.firedAt === null || (o.remindMin > 0 && t - st.firedAt >= o.remindMin * 60000);
            if (!due) continue;
            fire.push({...a, reminder: st.firedAt !== null, time: t});
            st.firedAt = t;
        }
        return fire;
    }
}
