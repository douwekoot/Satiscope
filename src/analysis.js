// Poller history -> compact Summary, plus a short text formatter.
import {hmsToSec} from './alerts.js';
import {namedTrains} from './trainnames.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round1 = (n) => Math.round(n * 10) / 10;

function powerSection(list) {
    const circuits = list.map((c) => {
        const consumedMW = num(c.PowerConsumed);
        const capacityMW = num(c.PowerCapacity);
        return {
            id: c.CircuitGroupID,
            productionMW: num(c.PowerProduction),
            consumedMW,
            capacityMW,
            maxConsumedMW: num(c.PowerMaxConsumed),
            usagePct: capacityMW > 0 ? (consumedMW / capacityMW) * 100 : 0,
            fuseTripped: !!c.FuseTriggered,
            batteryPct: num(c.BatteryPercent),
            batteryCapacity: num(c.BatteryCapacity),
            batteryInputMW: num(c.BatteryInput),
            batteryOutputMW: num(c.BatteryOutput),
            batteryEmptySec: hmsToSec(c.BatteryTimeEmpty),
            circuits: arr(c.AssociatedCircuits).map(Number).filter(Number.isFinite), // circuit ids machines carry
        };
    });
    const sum = (k) => circuits.reduce((a, c) => a + c[k], 0);
    const consumedMW = sum('consumedMW');
    const capacityMW = sum('capacityMW');
    return {
        circuits,
        consumedMW,
        capacityMW,
        productionMW: sum('productionMW'), // the game's own figure, so power buildings that are no generator count too
        maxConsumedMW: sum('maxConsumedMW'),
        headroomMW: capacityMW - consumedMW,
        usagePct: capacityMW > 0 ? (consumedMW / capacityMW) * 100 : 0,
        anyFuseTripped: circuits.some((c) => c.fuseTripped),
    };
}

function itemsSection(list, eps) {
    return list
        .map((p) => {
            const prodPerMin = num(p.CurrentProd);
            const consPerMin = num(p.CurrentConsumed);
            const netPerMin = prodPerMin - consPerMin;
            const status = consPerMin - prodPerMin > eps ? 'deficit' : prodPerMin - consPerMin > eps ? 'surplus' : 'balanced';
            return {name: p.Name, className: p.ClassName, prodPerMin, consPerMin, netPerMin, status};
        })
        .filter((i) => i.prodPerMin > 0 || i.consPerMin > 0)
        .sort((a, b) => a.netPerMin - b.netPerMin);
}

// Output slot full: the machine is backed up (normal when overproducing), not broken.
const outputFull = (m) =>
    arr(m.OutputInventory).some((i) => i && num(i.MaxAmount) > 0 && num(i.Amount) >= num(i.MaxAmount));

// Classify a machine: 'unpowered' | 'paused' | 'producing' | 'blocked' | 'idle' | null (unconfigured).
function machineState(m) {
    const pi = m.PowerInfo;
    if (m.NoPower || (pi && (pi.CircuitID === -1 || pi.CircuitGroupID === -1))) return 'unpowered';
    if (m.IsPaused) return 'paused';
    if (m.IsProducing || num(m.Productivity) > 0) return 'producing';
    if (!m.IsConfigured) return null;
    return outputFull(m) ? 'blocked' : 'idle';
}

// How full a container is. FRM sums each item over the slots, while MaxAmount is what one slot holds, so with a slot
// count the share is the stacks it holds out of its slots. Without one (tanks) it is the amount out of the maximum.
function storagePct(s) {
    const inv = arr(s.Inventory).filter((i) => i && num(i.MaxAmount) > 0);
    const slots = num(s.Slots);
    if (inv.length && slots > 0) return Math.min(100, (inv.reduce((a, i) => a + num(i.Amount) / num(i.MaxAmount), 0) / slots) * 100);
    if (inv.length) {
        const amt = inv.reduce((a, i) => a + num(i.Amount), 0);
        const max = inv.reduce((a, i) => a + num(i.MaxAmount), 0);
        return Math.min(100, (amt / max) * 100);
    }
    return slots > 0 ? Math.min(100, (num(s.SlotsUsed) / slots) * 100) : 0;
}

const isDocked = (t) => !!t.Docking && t.Docking !== 'TDS_None';
const isSelfDriving = (t) => /self/i.test(t.Status || '');

/**
 * What analyze() reads from a snapshot that is no longer the newest one. The poller keeps ten or more, and whole FRM answers for a
 * very large factory are hundreds of MB. A field machineState or the streaks start to read must be added here.
 */
export function compactSnapshot(snap) {
    const {getFactory, getStorageInv, getTrains} = snap.data ?? {};
    const data = {getStorageInv, getTrains};
    if (getFactory !== undefined) {
        data.getFactory = arr(getFactory).map((m) => m && {
            ID: m.ID, NoPower: m.NoPower, IsPaused: m.IsPaused, IsProducing: m.IsProducing, IsConfigured: m.IsConfigured, Productivity: m.Productivity,
            PowerInfo: m.PowerInfo && {CircuitID: m.PowerInfo.CircuitID, CircuitGroupID: m.PowerInfo.CircuitGroupID},
            OutputInventory: arr(m.OutputInventory).map((i) => i && {Amount: i.Amount, MaxAmount: i.MaxAmount}),
        });
    }
    snap.data = data;
}

// Very large factories: each earlier snapshot is read once, not once per machine asked about. Keyed by the list itself,
// so a snapshot whose endpoint is dropped later (core.js quarantine) gets no stale answer.
const seenIds = new WeakMap(); // list -> key -> Set of ids
function idsIn(list, key, pred, idOf = (x) => x.ID) {
    if (!Array.isArray(list)) return new Set();
    let byKey = seenIds.get(list);
    if (!byKey) seenIds.set(list, (byKey = new Map()));
    let ids = byKey.get(key);
    if (!ids) byKey.set(key, (ids = new Set(list.filter((x) => x && pred(x)).map(idOf))));
    return ids;
}

// Consecutive snapshots ending at the latest where pred(snapshotData) contains the key.
function streak(history, keyFn) {
    return (key) => {
        let n = 0;
        for (let i = history.length - 1; i >= 0; i--) {
            if (!keyFn(history[i], key)) break;
            n++;
        }
        return n;
    };
}

export function analyze(history, opts = {}) {
    const {storageFullPct = 95, itemEpsilon = 0.5, trainStuckSpeed = 1} = opts;
    const hist = arr(history);
    const last = hist.at(-1);
    const data = last?.data && typeof last.data === 'object' ? last.data : {};

    const factory = arr(data.getFactory).filter((m) => m && typeof m === 'object');
    const trains = namedTrains(arr(data.getTrains)).filter((t) => t && typeof t === 'object');
    const storage = arr(data.getStorageInv).filter((s) => s && typeof s === 'object');

    const machinePolls = (state) => streak(hist, (snap, id) =>
        idsIn(snap?.data?.getFactory, state, (m) => machineState(m) === state).has(id));
    const trainPolls = (name, pred) =>
        streak(hist, (snap, key) => idsIn(snap?.data?.getTrains, name, pred, trainKey).has(key));

    const states = factory.map((m) => [m, machineState(m)]);
    const listOf = (state) => {
        const polls = machinePolls(state);
        return states
            .filter(([, s]) => s === state)
            .map(([m]) => ({id: m.ID, name: m.Name, recipe: m.Recipe, polls: polls(m.ID), ...(state === 'unpowered' ? {noPower: m.NoPower ?? {why: 'wire'}} : {})}));
    };

    const trainKey = (t) => t.ID ?? t.Name;
    const trainLabel = (t) => (t.TrainStation ? `${t.Name ?? 'Train'} to ${t.TrainStation}` : t.Name ?? 'Train');
    const derailedP = (t) => !!(t.Derailed || t.PendingDerail);
    const stuckP = (t) => Math.abs(num(t.ForwardSpeed)) <= trainStuckSpeed && !isDocked(t) && isSelfDriving(t);
    const dp = trainPolls('derailed', derailedP);
    const sp = trainPolls(`stuck ${trainStuckSpeed}`, stuckP);

    return {
        time: last?.time,
        polls: hist.length,
        errors: {...(last?.errors || {})},
        power: powerSection(arr(data.getPower).filter((c) => c && typeof c === 'object')),
        items: itemsSection(arr(data.getProdStats).filter((p) => p && typeof p === 'object'), itemEpsilon),
        machines: {
            total: factory.length,
            producing: states.filter(([, s]) => s === 'producing').length,
            paused: states.filter(([, s]) => s === 'paused').length,
            blocked: states.filter(([, s]) => s === 'blocked').length,
            idle: listOf('idle'),
            unpowered: listOf('unpowered'),
        },
        generators: Array.isArray(data.getGenerators) ? data.getGenerators.length : null,
        storage: {
            total: storage.length,
            // newlyFull: below the threshold in some earlier snapshot, so it filled up recently.
            full: storage
                .map((s) => ({id: s.ID, name: s.Name, pctFull: storagePct(s)}))
                .filter((s) => s.pctFull >= storageFullPct)
                .map((s) => ({
                    ...s,
                    newlyFull: hist.slice(0, -1).some((snap) =>
                        idsIn(snap?.data?.getStorageInv, `notFull ${storageFullPct}`, (x) => storagePct(x) < storageFullPct).has(s.id)),
                })),
        },
        trains: {
            total: trains.length,
            moving: trains.filter((t) => Math.abs(num(t.ForwardSpeed)) > trainStuckSpeed).length,
            derailed: trains.filter(derailedP).map((t) => ({
                id: trainKey(t),
                name: trainLabel(t),
                polls: dp(trainKey(t))
            })),
            stuck: trains.filter(stuckP).map((t) => ({
                id: trainKey(t),
                name: trainLabel(t),
                status: t.Status,
                polls: sp(trainKey(t))
            })),
        },
    };
}

export function formatSummary(s) {
    const p = s?.power;
    const lines = [];
    if (p?.circuits?.length) {
        lines.push(
            `Power: ${round1(p.consumedMW)}/${round1(p.capacityMW)} MW (${round1(p.usagePct)}%), headroom ${round1(p.headroomMW)} MW${p.anyFuseTripped ? ', FUSE TRIPPED' : ''}`,
        );
    } else {
        lines.push('Power: no data');
    }
    const items = s?.items || [];
    const def = items.filter((i) => i.status === 'deficit').slice(0, 3);
    const sur = items.filter((i) => i.status === 'surplus').slice(-3).reverse();
    const it = (i) => `${i.name} ${round1(i.netPerMin)}/min`;
    if (def.length) lines.push(`Deficits: ${def.map(it).join(', ')}`);
    if (sur.length) lines.push(`Surpluses: ${sur.map(it).join(', ')}`);
    const m = s?.machines;
    if (m) lines.push(`Machines: ${m.total} total, ${m.producing} producing, ${m.paused} paused, ${m.blocked ?? 0} backed up, ${m.idle.length} idle, ${m.unpowered.length} unpowered`);
    if (s?.storage) lines.push(`Storage: ${s.storage.full.length}/${s.storage.total} full (${s.storage.full.filter((f) => f.newlyFull).length} newly)`);
    const t = s?.trains;
    if (t) lines.push(`Trains: ${t.total} total, ${t.moving} moving, ${t.derailed.length} derailed, ${t.stuck.length} stuck`);
    return lines.join('\n');
}

// Compact, structured health for the map's timetable sheet (no raw dumps).
export function healthOf(s, {paused = false, world = null} = {}) {
    const p = s?.power;
    return {
        world,
        paused,
        power: p?.circuits?.length
            ? {
                usedMW: Math.round(p.consumedMW),
                capacityMW: Math.round(p.capacityMW),
                productionMW: Math.round(p.productionMW),
                peakMW: Math.round(p.maxConsumedMW),
                fuse: p.anyFuseTripped,
                // Circuits with a tripped fuse or batteries, so the app can raise them as Power problems.
                circuits: p.circuits
                    .filter((c) => c.fuseTripped || c.batteryCapacity > 0)
                    .map((c) => ({
                        id: c.id,
                        fuse: c.fuseTripped,
                        batteryPct: c.batteryCapacity > 0 ? Math.round(c.batteryPct) : null,
                        draining: c.batteryOutputMW > c.batteryInputMW,
                        minutesLeft: c.batteryEmptySec > 0 ? Math.round(c.batteryEmptySec / 60) : null,
                        short: c.consumedMW > c.productionMW,
                        circuits: c.circuits?.length ? c.circuits : [c.id],
                    })),
            }
            : null,
        // Every item with its made and used rate per minute (the app's Items table).
        items: (s?.items || []).map((i) => ({
            name: i.name ?? i.className,
            made: round1(i.prodPerMin),
            used: round1(i.consPerMin)
        })),
        short: (s?.items || [])
            .filter((i) => i.status === 'deficit')
            .slice(0, 6)
            .map((i) => ({name: i.name ?? i.className, perMin: round1(i.netPerMin)})),
        trains: s?.trains
            ? {
                total: s.trains.total,
                moving: s.trains.moving,
                derailed: s.trains.derailed.map((t) => t.id),
                stuck: s.trains.stuck.map((t) => t.id),
            }
            : null,
        storageFull: s?.storage?.full?.length ?? 0,
        storageNew: (s?.storage?.full || []).filter((f) => f.newlyFull).map((f) => f.id),
        storageFullIds: (s?.storage?.full || []).map((f) => f.id), // so the map can highlight them
    };
}
