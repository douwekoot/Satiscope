// Drones, trucks, tractors and other vehicles: FRM getVehicles and getDrone turned into one list for the Transport page
// and the map, plus what only time shows (round-trip time, stuck). Pure and read-only; nothing here asks FRM for anything.
// Field names follow FRM's docs (getVehicles, getDrone); check them against real data before tuning the rules.

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r = (n) => Math.round(num(n));

export const VEHICLE_DEFAULTS = {stuckSec: 150, speedEps: 1, tripsKept: 3};

const TYPE = [[/Tractor/i, 'Tractor'], [/Truck/i, 'Truck'], [/Explorer/i, 'Explorer'], [/Cart|Golf/i, 'Factory Cart'], [/Drone/i, 'Drone']];
const typeOf = (e) => TYPE.find(([re]) => re.test(`${e.ClassName ?? ''} ${e.Name ?? ''}`))?.[1] ?? String(e.Name ?? 'Vehicle');
const stack = (i) => ({name: i.Name, amount: num(i.Amount), max: num(i.MaxAmount)});

/** The raw FRM answers as one list of vehicles (no time-based state yet). */
export function vehiclesOf(data = {}) {
    const out = [];
    for (const e of arr(data.getVehicles)) {
        if (!e || typeof e !== 'object' || !e.location || !e.ID) continue;
        const stops = arr(e.Route).map((s) => s?.Name).filter(Boolean);
        const fuel = arr(e.FuelInventory).map(stack).filter((f) => f.name);
        out.push({
            id: e.ID, type: typeOf(e), x: r(e.location.x), y: r(e.location.y),
            route: e.PathName && e.PathName !== 'None' ? String(e.PathName).replaceAll(' -> ', ' → ') : stops.join(' → '),
            stops, next: Number.isInteger(e.NextStopIndex) ? e.NextStopIndex : -1, nextName: e.NextStop || '',
            speed: Math.round(Math.abs(num(e.ForwardSpeed))), docking: !!e.IsCurrentlyDocking, auto: !!e.Autopilot,
            hasFuel: e.HasFuel !== false,
            fuelPct: fuel.length && fuel[0].max ? Math.round((100 * fuel[0].amount) / fuel[0].max) : null,
            fuelName: fuel[0]?.name ?? null,
            cargo: arr(e.Inventory).map(stack).filter((i) => i.name && i.amount > 0),
        });
    }
    for (const e of arr(data.getDrone)) {
        if (!e || typeof e !== 'object' || !e.location || !e.ID) continue;
        const home = e.HomeStation && e.HomeStation !== 'None' ? e.HomeStation : '';
        const paired = e.HasPairedStation && e.PairedStation !== 'None' ? e.PairedStation : '';
        const dest = e.CurrentDestination && e.CurrentDestination !== 'No Destination' ? e.CurrentDestination : '';
        out.push({
            id: e.ID, type: 'Drone', x: r(e.location.x), y: r(e.location.y),
            route: home && paired ? `${home} → ${paired}` : home,
            stops: [home, paired].filter(Boolean), next: dest && dest === paired ? 1 : dest ? 0 : -1, nextName: dest,
            speed: Math.round(Math.abs(num(e.FlyingSpeed))), docking: false, auto: !!paired,
            hasFuel: true, fuelPct: null, fuelName: null, home,
            flying: /^(flying|travelling)$/i.test(e.CurrentFlyingMode ?? ''),
            cargo: arr(e.Inventory).map(stack).filter((i) => i.name && i.amount > 0),
        });
    }
    // "Truck 1", "Truck 2": numbered by id within a type, so a name stays while the fleet does not change.
    const seen = {};
    for (const v of [...out].sort((a, b) => (a.id < b.id ? -1 : 1))) v.name = `${v.type} ${(seen[v.type] = (seen[v.type] ?? 0) + 1)}`;
    return out;
}

/** Remembers each vehicle between polls: how long it stood still and the time between its trips. */
export class VehicleWatch {
    constructor(opts = {}) {
        this.opts = {...VEHICLE_DEFAULTS, ...opts};
        this.mem = new Map(); // id -> { still, last, trips: [ms], lastTrip, nextSeen }
    }

    reset() {
        this.mem.clear();
    }

    /** @returns the vehicle list with `state` (moving, docked, stuck, nofuel, idle), `stuckSec` and `roundTripMs`. */
    update(data, now, {paused = false} = {}) {
        const list = vehiclesOf(data);
        const ids = new Set(list.map((v) => v.id));
        for (const id of this.mem.keys()) if (!ids.has(id)) this.mem.delete(id);
        for (const v of list) {
            const m = this.mem.get(v.id) ?? this.mem.set(v.id, {still: null, last: now, trips: [], lastTrip: null, key: null}).get(v.id);
            const moving = v.speed > this.opts.speedEps || v.flying;
            if (!paused) {
                // A trip is the time between two starts of the same leg: the next stop (or drone destination) becoming the first one again.
                const key = v.type === 'Drone' ? v.nextName : v.next;
                if (m.key !== null && key !== m.key && (v.type === 'Drone' ? key && key === v.home : key === 0)) {
                    if (m.lastTrip != null && now - m.lastTrip < 6 * 3600000) m.trips = [...m.trips, now - m.lastTrip].slice(-this.opts.tripsKept);
                    m.lastTrip = now;
                }
                m.key = key;
                if (moving || v.docking || !v.auto || v.type === 'Drone') m.still = null; // drones wait at their stations: never stuck
                else m.still ??= now;
            }
            m.last = now;
            const stuckSec = m.still != null ? Math.round((now - m.still) / 1000) : 0;
            v.stuckSec = stuckSec;
            v.state = !v.hasFuel ? 'nofuel' : stuckSec >= this.opts.stuckSec ? 'stuck' : v.docking ? 'docked' : moving ? 'moving' : v.auto ? 'docked' : 'idle';
            v.roundTripMs = m.trips.length ? Math.round(m.trips.reduce((a, b) => a + b, 0) / m.trips.length) : null;
        }
        return list;
    }
}

/** Problems for the tip rules: stuck and out of fuel (src/tips.js). */
export function vehicleSummary(list = []) {
    const pick = (state) => list.filter((v) => v.state === state).map((v) => ({id: v.id, name: v.name, route: v.route, stuckSec: v.stuckSec}));
    return {total: list.length, stuck: pick('stuck'), noFuel: pick('nofuel')};
}
