// Factory doctor: rule-based diagnoses of slow factory lines and generators, from the newest FRM snapshot.
// No AI: every diagnosis is a fixed rule over FRM's own numbers (clock, max rate per input and output, slot fill).
//
// A line is every machine in one area with the same building and recipe. For each line:
//   - starved: machines below 95% with an empty input slot. The line needs N /min of that input, M arrives.
//       * belt or pipe limit (likely): M sits at a belt or pipe tier rate (FRM has no belt load, so it is a guess);
//       * supply: the world makes less of the input than it uses, or all of it is used, machines ask for more and
//         nothing that makes it is backed up (traced back to the line that causes it);
//       * delivery: the world makes enough, but too little arrives here.
//     When M is within 2% of N the machines are still filling up: not a problem, listed apart.
//   - backed up: machines below 95% with a full output slot. Only part of the output is taken.
// Generators, per area and kind: out of fuel, without water, nuclear waste full.
// Fixes carry exact numbers: machines that run on what arrives, the clock that matches it, the rate to add.
// The Doctor holds first-seen times, so a diagnosis shows once it has lasted `persistMs` (a filling manifold or a
// train delivery gap does not flicker in and out), and keeps its "since" while it lasts.

import {FUEL} from './fuel.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r1 = (n) => Math.round(n * 10) / 10;
const NUMBER = new Intl.NumberFormat('en-US', {maximumFractionDigits: 1}); // toLocaleString builds one on every call
const fmt = (n) => {
    const v = Math.abs(n) >= 100 ? Math.round(n) : r1(n);
    return NUMBER.format(v);
};
const pct = (n) => `${r1(n)}%`;
const fullOut = (m) => arr(m.OutputInventory).filter((s) => s && num(s.MaxAmount) > 0 && num(s.Amount) >= num(s.MaxAmount) * 0.98).map((s) => s.Name);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const PLURAL = {Refinery: 'Refineries', Foundry: 'Foundries', 'Blender': 'Blenders'};
const pluralOf = (name) => PLURAL[name] || `${name}s`;
const machines = (n, name) => (n === 1 ? `1 ${name}` : `${n} ${pluralOf(name)}`);
const allOf = (n, name) => (n === 1 ? `the ${name}` : `all ${n} ${pluralOf(name)}`);

export const DOCTOR_DEFAULTS = {
    persistMs: 2 * 60 * 1000, // a diagnosis must last this long before it shows
    lowPct: 95, // machines below this productivity count as slow
    slotEmptyPct: 5, // an input slot at or under this share of its size counts as empty
    fillPct: 98, // a line that gets this share of what it needs is filling up, not short
    tierPct: 2, // a rate within this share of a belt or pipe tier counts as sitting at the limit
};

export const BELTS = [[60, 'Mk.1'], [120, 'Mk.2'], [270, 'Mk.3'], [480, 'Mk.4'], [780, 'Mk.5'], [1200, 'Mk.6']];
export const PIPES = [[300, 'Mk.1'], [600, 'Mk.2']];

const DEFAULT_FUEL = {
    'Coal-Powered Generator': 'Coal',
    'Fuel-Powered Generator': 'Fuel',
    'Nuclear Power Plant': 'Uranium Fuel Rod'
};
const PATH_MAX = 12; // lines from the first cause to a diagnosis that its chain lists
const SLOWED_MAX = 20; // lines further down that a chain lists; the rest is a count
const SEV_ORDER = {red: 0, orange: 1, blocked: 2};

/** The belt or pipe tier a rate sits at (within tierPct), or null. */
export function tierOf(rate, fluid, tierPct = DOCTOR_DEFAULTS.tierPct) {
    if (!(rate >= 55)) return null;
    const hit = (fluid ? PIPES : BELTS).find(([t]) => Math.abs(rate - t) <= (t * tierPct) / 100);
    if (!hit) return null;
    const tiers = fluid ? PIPES : BELTS;
    const next = tiers[tiers.indexOf(hit) + 1] || null;
    return {
        rate: hit[0],
        name: hit[1],
        kind: fluid ? 'pipe' : 'belt',
        next: next ? {rate: next[0], name: next[1]} : null
    };
}

const slotOf = (list, name) => arr(list).find((s) => s && s.Name === name);
const isOff = (m) => {
    const pi = m.PowerInfo;
    return m.NoPower || (pi && (pi.CircuitID === -1 || pi.CircuitGroupID === -1)) || m.IsPaused || !m.IsConfigured;
};

/** Smallest area whose box (cm, padded 2 m) holds the point. */
function areaFinder(areas) {
    const list = arr(areas).filter((a) => Array.isArray(a.box));
    return (x, y) => list
        .filter((a) => a.box[0] - 200 <= x && x <= a.box[2] + 200 && a.box[1] - 200 <= y && y <= a.box[3] + 200)
        .sort((a, b) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]) - (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]))[0] || null;
}

function groupBy(list, keyFn) {
    const m = new Map();
    for (const x of list) {
        const k = keyFn(x);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(x);
    }
    return m;
}

const mostCommon = (names) => {
    const c = {};
    for (const n of names) c[n] = (c[n] || 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/**
 * Diagnoses for one snapshot, without persistence (Doctor adds that).
 * data: FRM responses (getFactory, getGenerators, getExtractor, getProdStats); areas: areasOf() result (ids, names, boxes in cm).
 * Returns { diagnoses, filling }.
 */
export function diagnose(data = {}, areas = [], opts = {}) {
    const o = {...DOCTOR_DEFAULTS, ...opts};
    const areaAt = areaFinder(areas);
    const world = new Map(arr(data.getProdStats).filter((p) => p?.Name).map((p) => [p.Name, {
        made: num(p.CurrentProd),
        used: num(p.CurrentConsumed),
        asked: num(p.MaxConsumed),
        fluid: p.Type && p.Type !== 'Solid'
    }]));
    const isFluid = (name) => !!world.get(name)?.fluid;
    const unit = (name) => (isFluid(name) ? 'm³/min' : '/min');
    const diagnoses = [];
    const filling = [];

    // ---------- Production lines ----------
    const prod = arr(data.getFactory).filter((m) => m && typeof m === 'object' && m.location && !isOff(m));
    const backedUp = new Set([...prod, ...arr(data.getExtractor).filter((m) => m && typeof m === 'object')].flatMap(fullOut));
    // Starved machines use only what they get, so in a steady shortage used equals made; the demand they ask for tells.
    const worldShort = (item) => {
        const w = world.get(item);
        if (!w) return false;
        return (w.used > 0 && w.made < (w.used * o.fillPct) / 100)
            || (w.made <= w.used * 1.02 && w.used < (w.asked * o.fillPct) / 100 && !backedUp.has(item));
    };
    const madeText = (item) => {
        const w = world.get(item);
        return `Made ${fmt(w.made)}, used ${fmt(w.used)}${w.asked > w.used * 1.02 ? `, needed ${fmt(w.asked)}` : ''} ${unit(item)}`;
    };
    const lines = groupBy(prod, (m) => {
        const a = areaAt(num(m.location.x), num(m.location.y));
        m._area = a;
        return `${a?.id ?? '-'}|${m.Name}|${m.Recipe}`;
    });
    const lineList = [];
    for (const [lkey, ms] of lines) {
        const area = ms[0]._area;
        const name = ms[0].Name;
        const recipe = ms[0].Recipe || name;
        const line = {
            key: lkey.replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase(),
            area, name, recipe, ms,
            outputs: [...new Set(ms.flatMap((m) => arr(m.production).map((p) => p?.Name).filter(Boolean)))],
        };
        lineList.push(line);
        const where = `${recipe} line`;
        const clock = ms.reduce((s, m) => s + num(m.ManuSpeed), 0) / ms.length;
        const sum = (key, list, item) => ms.reduce((s, m) => s + num(slotOf(m[list], item)?.[key]), 0);
        // The clock every machine would need for `rate`: the line's rate at 100% clock, from each machine's own clock.
        const clockFor = (rate, key, list, item) => {
            const base = ms.reduce((s, m) => s + (num(slotOf(m[list], item)?.[key]) * 100) / (num(m.ManuSpeed) || 100), 0);
            return base > 0 ? r1((rate / base) * 100) : 100;
        };
        const main = line.outputs[0];
        const lostOut = main ? Math.max(0, sum('MaxProd', 'production', main) - sum('CurrentProd', 'production', main)) : 0;
        const slow = ms.filter((m) => num(m.Productivity) < o.lowPct);
        if (!slow.length) continue;

        const emptyIn = (m) => arr(m.ingredients).filter(Boolean).filter((i) => {
            const s = slotOf(m.InputInventory, i.Name);
            return !s || num(s.Amount) <= Math.max(0, (num(s.MaxAmount) * o.slotEmptyPct) / 100);
        }).map((i) => i.Name);
        const machineRows = (slotList, item) => ms.map((m, i) => {
            const s = slotOf(m[slotList], item);
            const p = Math.round(num(m.Productivity));
            const blocked = fullOut(m).length > 0;
            return {
                id: m.ID, name: `${name} ${i + 1}`, clock: r1(num(m.ManuSpeed)), productivity: p,
                slot: Math.round(num(s?.Amount)), slotMax: Math.round(num(s?.MaxAmount)),
                state: m.IsProducing || p >= o.lowPct ? 'producing' : blocked ? 'blocked' : 'idle',
            };
        });

        // Starved
        const starved = slow.filter((m) => emptyIn(m).length && !fullOut(m).length);
        if (starved.length) {
            const item = mostCommon(starved.flatMap(emptyIn));
            const need = sum('MaxConsumed', 'ingredients', item);
            const got = sum('CurrentConsumed', 'ingredients', item);
            const u = unit(item);
            if (need > 0 && got >= (need * o.fillPct) / 100) {
                filling.push({
                    key: `fill-${line.key}`,
                    title: `${recipe} line filling up`,
                    area: area?.id ?? null,
                    areaName: area?.name ?? 'Outside any area',
                    where,
                    text: `Gets ${fmt(got)} of ${fmt(need)} ${u} ${item}. The last ${plural(starved.length, 'machine', 'machines')} fill up by themselves.`,
                    ids: ms.map((m) => m.ID)
                });
            } else if (need > 0) {
                const per = need / ms.length;
                const runs = Math.min(ms.length, Math.floor(got / per + 1e-6));
                const setClock = clockFor(got, 'MaxConsumed', 'ingredients', item);
                const add = need - got;
                const tier = tierOf(got, isFluid(item), o.tierPct);
                const kind = tier ? 'limit' : worldShort(item) ? 'supply' : 'delivery';
                const d = {
                    key: `${kind}-${line.key}`,
                    kind,
                    line: line.key,
                    item,
                    need: r1(need),
                    got: r1(got),
                    unit: u,
                    area: area?.id ?? null,
                    areaName: area?.name ?? 'Outside any area',
                    where,
                    machines: machineRows('InputInventory', item),
                    slotItem: item,
                    slotSide: 'in',
                    loss: main && lostOut >= 0.05 ? `−${fmt(lostOut)} ${unit(main)} ${main}` : `−${fmt(add)} ${u} ${item}`,
                    sev: 'orange',
                    likely: kind === 'limit',
                    facts: [['Machines', `${machines(ms.length, name)}, ${runs} running`], ['Clock', pct(clock)]],
                };
                const runsText = `${fmt(got)} ${u} of ${item} runs ${runs} of ${machines(ms.length, name)}.`;
                // A line that gets (almost) nothing has no useful clock to match.
                const clockFix = setClock < 1 ? [] : [[`Or set ${allOf(ms.length, name)} to ${pct(setClock)}.`, 'Same output as now, with a steady flow and no empty machines.', pct(clock), pct(setClock)]];
                const arrival = [`${fmt(got)} ${u}`, `${fmt(need)} ${u}`];
                if (kind === 'limit') {
                    const up = tier.next;
                    Object.assign(d, {
                        type: 'Transport', title: tier.kind === 'belt' ? 'Belt limit' : 'Pipe limit',
                        rule: `${item} arrives at ${fmt(got)} ${u}, the ${tier.name} ${tier.kind} limit. ${up ? `${tier.kind === 'belt' ? 'Upgrade the input belt' : 'Replace the input pipe'} to ${up.name}.` : 'Split the input over two lines.'}`,
                        fixes: [
                            up
                                ? [`${tier.kind === 'belt' ? 'Upgrade the input belt' : 'Replace the input pipe'} to ${up.name} (${fmt(up.rate)} ${u}).`, `All ${machines(ms.length, name)} can run${lostOut >= 0.05 && main ? `: +${fmt(lostOut)} ${unit(main)} ${main}` : ''}.`, tier.name, up.name]
                                : [`Add a second input ${tier.kind}.`, `Brings the missing ${fmt(add)} ${u}.`, ...arrival],
                            ...clockFix,
                        ],
                    });
                    d.facts.unshift([tier.kind === 'belt' ? 'Input belt' : 'Input pipe', `${tier.name}, ${fmt(tier.rate)} ${u}`]);
                } else if (kind === 'supply') {
                    Object.assign(d, {
                        type: 'Supply', title: `Starved of ${item}`,
                        rule: `${runsText} Add ${fmt(add)} ${u} ${item}${setClock < 1 ? '' : `, or set ${allOf(ms.length, name)} to ${pct(setClock)}`}.`,
                        fixes: [[`Add ${fmt(add)} ${u} ${item}.`, `All ${machines(ms.length, name)} run.`, ...arrival], ...clockFix],
                    });
                    d.facts.unshift([`${item} in the world`, madeText(item)]);
                } else {
                    Object.assign(d, {
                        type: 'Transport', title: `${item} does not arrive`,
                        rule: `Enough ${item} is made, but only ${fmt(got)} of ${fmt(need)} ${u} arrives here. Check the belts and splitters into this line.`,
                        fixes: [[`Bring ${fmt(add)} ${u} more ${item} to this line.`, `All ${machines(ms.length, name)} run.`, ...arrival], ...clockFix],
                    });
                }
                diagnoses.push(d);
            }
        }

        // Backed up
        const blocked = slow.filter((m) => fullOut(m).length);
        if (blocked.length) {
            const item = mostCommon(blocked.flatMap(fullOut));
            const made = sum('MaxProd', 'production', item);
            const taken = sum('CurrentProd', 'production', item);
            if (made > 0 && taken < (made * o.fillPct) / 100) {
                const u = unit(item);
                const per = made / ms.length;
                const keep = Math.ceil(taken / per - 1e-6);
                const pause = ms.length - keep;
                const setClock = clockFor(taken, 'MaxProd', 'production', item);
                diagnoses.push({
                    key: `blocked-${line.key}`,
                    kind: 'blocked',
                    line: line.key,
                    type: 'Transport',
                    sev: 'blocked',
                    title: `Backed up: ${item}`,
                    item,
                    need: r1(made),
                    got: r1(taken),
                    unit: u,
                    coverLabel: ['Taken', 'Made at full clock'],
                    area: area?.id ?? null,
                    areaName: area?.name ?? 'Outside any area',
                    where,
                    machines: machineRows('OutputInventory', item),
                    slotItem: item,
                    slotSide: 'out',
                    loss: `${fmt(made - taken)} ${u} not used`,
                    rule: taken < 0.05
                        ? `Nothing takes ${item}: the storage and belts after it are full, or the output is not connected. Pause ${ms.length === 1 ? `the ${name}` : 'the line'} or send it to an AWESOME Sink.`
                        : pause > 0
                            ? `Everything after this line is full: only ${fmt(taken)} ${u} of ${item} is taken. Pause ${pause} of ${machines(ms.length, name)}, or send the rest to an AWESOME Sink.`
                            : `Everything after this line is full: only ${fmt(taken)} ${u} of ${item} is taken. Set ${allOf(ms.length, name)} to ${pct(setClock)}, or send the rest to an AWESOME Sink.`,
                    fixes: [
                        taken < 0.05 ? [`Pause ${ms.length === 1 ? `the ${name}` : `all ${machines(ms.length, name)}`}.`, 'Less Consumption. Nothing is lost.', `${ms.length} on`, '0 on']
                            : pause > 0 ? [`Pause ${pause} of ${machines(ms.length, name)}.`, 'Less Consumption. Nothing is lost.', `${ms.length} on`, `${keep} on`] : [`Set ${allOf(ms.length, name)} to ${pct(setClock)}.`, 'Less Consumption. Nothing is lost.', pct(clock), pct(setClock)],
                        ['Or send the output to an AWESOME Sink.', `${fmt(made - taken)} ${u} more ${item} for points.`],
                    ],
                    facts: [['Made at full clock', `${fmt(made)} ${u}`], ['Taken', `${fmt(taken)} ${u}`], ['Machines', `${machines(ms.length, name)}, ${ms.length - blocked.length} running`]],
                });
            }
        }
    }

    // ---------- Generators ----------
    const extractors = arr(data.getExtractor).filter((m) => m?.location);
    const gens = arr(data.getGenerators).filter((g) => g?.location && FUEL[g.Name]);
    for (const [, gs] of groupBy(gens, (g) => {
        g._area = areaAt(num(g.location.x), num(g.location.y));
        return `${g._area?.id ?? '-'}|${g.Name}`;
    })) {
        const area = gs[0]._area;
        const name = gs[0].Name;
        const running = (g) => num(g.LoadPercentage) > 0;
        const supName = gs.map((g) => g.Supplement?.Name).find((n) => n && n !== 'N/A');
        const fuelSlot = (g) => arr(g.FuelInventory).find((s) => s && s.Name !== supName);
        const potential = (g) => num(g.PowerProductionPotential) || num(g.DefaultProductionCapacity) || num(g.ProductionCapacity);
        const circuit = gs.map((g) => num(g.PowerInfo?.CircuitID)).find((c) => c >= 0);
        const base = {
            area: area?.id ?? null,
            areaName: area?.name ?? 'Outside any area',
            type: 'Power',
            ids: gs.map((g) => g.ID)
        };
        const rows = (slot) => gs.map((g, i) => {
            const s = slot(g);
            return {
                id: g.ID,
                name: `${name} ${i + 1}`,
                clock: r1(num(g.CurrentPotential) || 100),
                productivity: Math.round(num(g.LoadPercentage)),
                slot: Math.round(num(s?.Amount)),
                slotMax: Math.round(num(s?.MaxAmount ?? s?.Capacity)),
                state: running(g) ? 'producing' : 'idle'
            };
        });
        const where = `${pluralOf(name)}${circuit != null ? `, circuit ${circuit}` : ''}`;

        // No water: the supplement is empty.
        const dry = gs.filter((g) => num(g.Supplement?.MaxConsumed) > 0 || num(g.Supplement?.Capacity) > 0).filter((g) => num(g.Supplement?.Amount) < 1 && !running(g));
        if (dry.length && supName) {
            const lost = dry.reduce((s, g) => s + potential(g), 0);
            const pumps = extractors.filter((e) => /water/i.test(e.Name) && areaAt(num(e.location.x), num(e.location.y))?.id === area?.id);
            const pumpCircuits = pumps.map((e) => num(e.PowerInfo?.CircuitID));
            const sameCircuit = pumps.length && circuit != null && pumpCircuits.every((c) => c === circuit);
            const noPower = pumps.length && pumpCircuits.every((c) => c < 0);
            diagnoses.push({
                ...base,
                key: `water-${(area?.id ?? 'x').toLowerCase()}-${name.replace(/\W+/g, '-').toLowerCase()}`,
                kind: 'water',
                sev: noPower ? 'red' : 'orange',
                mark: noPower ? '†' : undefined,
                title: `Generators without ${supName.toLowerCase()}`,
                item: supName,
                need: r1(dry.length * num(dry[0].Supplement?.MaxConsumed || 45)),
                got: 0,
                unit: 'm³/min',
                where,
                loss: `−${fmt(lost)} MW Capacity`,
                rule: sameCircuit
                    ? `The Water Extractors run on the circuit these generators feed. Power them from another circuit.`
                    : noPower ? `The Water Extractors that feed them have no power. Connect them to a circuit.` : `No ${supName.toLowerCase()} reaches ${machines(dry.length, name)}. Check the extractors and pipes.`,
                fixes: sameCircuit
                    ? [[`Connect ${plural(pumps.length, 'Water Extractor', 'Water Extractors')} to another circuit.`, `${supName} returns, then the generators start: +${fmt(lost)} MW.`],
                        ['Or start the circuit with a Biomass Burner.', 'One burner can power the Water Extractors until the generators run.']]
                    : [[`Bring ${supName.toLowerCase()} to ${machines(dry.length, name)}.`, `+${fmt(lost)} MW Capacity.`]],
                facts: [['Generators', `${machines(gs.length, name)}, ${gs.filter(running).length} running`], ['Capacity lost', `${fmt(lost)} MW`],
                    ...(pumps.length ? [['Water Extractors', `${pumps.length}${noPower ? ', no power' : ''}`]] : [])],
                rootStep: noPower || sameCircuit ? {
                    title: noPower ? 'Water Extractors have no power' : 'Water Extractors on the same circuit',
                    where: `${area?.name ?? 'Outside any area'} · ${plural(pumps.length, 'machine', 'machines')}`,
                    sev: noPower ? 'red' : 'orange',
                    mark: noPower ? '†' : undefined
                } : null,
                machines: rows((g) => ({Amount: g.Supplement?.Amount, MaxAmount: g.Supplement?.Capacity})),
                slotItem: supName,
                slotSide: 'in',
            });
        }

        // Out of fuel (and not already explained by water).
        const dryIds = new Set(dry.map((g) => g.ID));
        const empty = gs.filter((g) => !dryIds.has(g.ID) && !running(g) && num(fuelSlot(g)?.Amount) < 1);
        if (empty.length) {
            const fuel = gs.map((g) => fuelSlot(g)).find((s) => s && num(s.Amount) > 0)?.Name || fuelSlot(empty[0])?.Name || DEFAULT_FUEL[name];
            const rate = FUEL[name][fuel] || null;
            const clock = (g) => (num(g.CurrentPotential) || 100) / 100;
            const need = rate ? gs.reduce((s, g) => s + rate * clock(g), 0) : null;
            const got = rate ? gs.filter((g) => !empty.includes(g)).reduce((s, g) => s + rate * clock(g), 0) : null;
            const lost = empty.reduce((s, g) => s + potential(g), 0);
            const u = unit(fuel);
            const run = gs.length - empty.length;
            diagnoses.push({
                ...base,
                key: `fuel-${(area?.id ?? 'x').toLowerCase()}-${name.replace(/\W+/g, '-').toLowerCase()}`,
                kind: 'fuel',
                sev: 'orange',
                title: `Generators short of ${fuel}`,
                item: fuel,
                need: need != null ? r1(need) : null,
                got: got != null ? r1(got) : null,
                unit: u,
                where,
                loss: `−${fmt(lost)} MW Capacity`,
                rule: rate
                    ? `${fmt(got)} ${u} of ${fuel} runs ${run} of ${machines(gs.length, name)}. Add ${fmt(need - got)} ${u} ${fuel} to get ${fmt(lost)} MW back.`
                    : `${machines(empty.length, name)} have no ${fuel}. Feed them to get ${fmt(lost)} MW back.`,
                fixes: [[rate ? `Add ${fmt(need - got)} ${u} ${fuel}.` : `Feed ${fuel} to ${machines(empty.length, name)}.`, `+${fmt(lost)} MW Capacity.`, ...(rate ? [`${fmt(got)} ${u}`, `${fmt(need)} ${u}`] : [])],
                    ['Or move load off this circuit.', 'Until the fuel is back, the circuit has less Capacity.']],
                facts: [['Generators', `${machines(gs.length, name)}, ${run} running`], ['Capacity lost', `${fmt(lost)} MW`], ...(circuit != null ? [['Circuit', `${circuit}`]] : [])],
                machines: rows(fuelSlot),
                slotItem: fuel,
                slotSide: 'in',
            });
        }

        // Nuclear waste full.
        const waste = gs.filter((g) => g.NuclearWarning && String(g.NuclearWarning).trim());
        if (waste.length) {
            diagnoses.push({
                ...base,
                key: `waste-${(area?.id ?? 'x').toLowerCase()}`,
                kind: 'waste',
                sev: 'orange',
                title: 'Nuclear waste full',
                item: 'Uranium Waste',
                need: null,
                got: null,
                unit: '/min',
                where,
                loss: `−${fmt(waste.reduce((s, g) => s + potential(g), 0))} MW Capacity`,
                rule: `Waste is full in ${machines(waste.length, name)}. Take it out with a belt, or the plant stays off.`,
                fixes: [['Belt the waste out to storage or a Nuclear Waste process.', 'The plant starts again once there is room.']],
                facts: [['Plants', `${waste.length} of ${gs.length}`], ['Warning', String(waste[0].NuclearWarning)]],
                machines: rows((g) => arr(g.WasteInventory)[0]),
                slotItem: 'Waste',
                slotSide: 'out',
            });
        }
    }

    // ---------- Root causes, across all factories ----------
    // A line starved of X points at a line that makes X and is itself slowed (starved or at a limit).
    // One cause per item, never one that leads back to the item itself (lines that feed each other): so a path is at
    // most as long as the list of items, and a loop keeps a line with its own fix.
    const byKey = new Map(diagnoses.map((d) => [d.key, d]));
    const lineOf = new Map(lineList.map((l) => [l.key, l]));
    const makers = new Map(); // item -> slowed lines that make it
    for (const d of diagnoses) if (d.line && d.kind !== 'blocked') for (const item of lineOf.get(d.line)?.outputs ?? []) {
        (makers.get(item) ?? makers.set(item, []).get(item)).push(d);
    }
    const causeOf = new Map(); // item -> the line that keeps it short, or null
    const leadsTo = (d, item) => {
        for (let cur = d; cur?.kind === 'supply'; cur = causeOf.get(cur.item)) if (cur.item === item) return true;
        return false;
    };
    const slows = new Map(); // key -> diagnoses it causes
    for (const d of diagnoses) {
        if (d.kind !== 'supply') continue;
        if (!causeOf.has(d.item)) {
            const all = makers.get(d.item) ?? [];
            const back = new Map(all.map((x) => [x.kind === 'supply' ? x.item : null, x])); // one test per item is enough
            for (const [item, x] of back) back.set(item, leadsTo(x, d.item));
            const free = all.filter((x) => !back.get(x.kind === 'supply' ? x.item : null));
            // With a loop around, a line that has no cause of its own is the safe pick.
            causeOf.set(d.item, (free.length < all.length && free.find((x) => x.kind !== 'supply')) || free[0] || null);
        }
        const up = causeOf.get(d.item);
        if (!up) continue;
        d.causedBy = up.key;
        (slows.get(up.key) ?? slows.set(up.key, []).get(up.key)).push(d);
    }
    const stepOf = (d) => ({
        key: d.key,
        title: d.title + (d.kind === 'limit' ? `: ${d.item}` : ''),
        where: `${d.areaName} · ${d.got != null ? `${fmt(d.got)} of ${fmt(d.need)} ${d.unit}` : d.where}`,
        sev: d.sev,
        mark: d.mark
    });
    const shortStep = (item) => {
        return worldShort(item) ? {title: `${item} short`, where: madeText(item), sev: 'orange'} : null;
    };
    const more = (n) => ({title: `${n} more slowed ${n === 1 ? 'line' : 'lines'}`, where: '', sev: 'orange'});
    // The fault in words, for the lines it slows.
    const faultOf = (d) => (d.kind === 'supply' ? `${d.item} shortage` : d.kind === 'delivery' ? `missing ${d.item}` : d.title.toLowerCase());
    for (const d of diagnoses) {
        const path = [];
        const seen = new Set();
        for (let cur = d; cur && !seen.has(cur.key); cur = cur.causedBy ? byKey.get(cur.causedBy) : null) {
            seen.add(cur.key);
            path.unshift(cur);
        }
        const root = path[0];
        const skipped = path.length > PATH_MAX ? path.splice(1, path.length - PATH_MAX).length : 0;
        const chain = [];
        if (d.rootStep) chain.push({...d.rootStep, root: true});
        path.forEach((x, i) => {
            if (i === 1 && skipped) chain.push(more(skipped));
            if (i > 0) {
                const s = shortStep(x.item);
                if (s) chain.push(s);
            }
            chain.push({...stepOf(x), root: !d.rootStep && i === 0});
        });
        // What it slows further down: lines starved of this line's output, and those they slow in turn.
        const down = [];
        let slowed = 0;
        const walk = (cur, depth) => {
            if (depth > 4) return;
            for (const x of slows.get(cur.key) ?? []) if (!seen.has(x.key)) {
                seen.add(x.key);
                if (++slowed <= SLOWED_MAX) {
                    const s = shortStep(x.item);
                    if (s) down.push(s);
                    down.push(stepOf(x));
                }
                walk(x, depth + 1);
            }
        };
        walk(d, 0);
        if (slowed > SLOWED_MAX) down.push(more(slowed - SLOWED_MAX));
        d.chain = [...chain, ...down];
        d.root = !d.causedBy;
        if (d.causedBy) {
            d.rootKey = root.key;
            d.rule = `Caused by the ${faultOf(root)} in ${root.areaName}. Fix that first; this line recovers by itself.`;
            d.fixes = [[`Fix the ${faultOf(root)} in ${root.areaName}.`, `${d.item} rises to what this line needs.`]];
        }
        delete d.rootStep;
    }
    diagnoses.sort((a, b) => (SEV_ORDER[a.sev] ?? 3) - (SEV_ORDER[b.sev] ?? 3) || Number(b.root) - Number(a.root) || a.areaName.localeCompare(b.areaName));
    return {diagnoses, filling};
}

/** Holds first-seen times so a diagnosis shows only after it lasted persistMs, and reports how long it has lasted. */
export class Doctor {
    constructor(opts = {}) {
        this.opts = {...DOCTOR_DEFAULTS, ...opts};
        this.firstSeen = new Map();
        this.last = {checkedAt: null, paused: false, diagnoses: [], filling: [], pending: 0, pendingKeys: []};
    }

    /** What a restart must not lose: when each diagnosis was first seen, and the last result. */
    memory(now = Date.now()) {
        return {time: now, seen: [...this.firstSeen], last: this.last};
    }

    restore(m) {
        if (!Array.isArray(m?.seen) || !m.last) return;
        this.firstSeen = new Map(m.seen);
        this.last = m.last;
        this.restoredAt = m.time; // the time the companion was off does not count
    }

    /** New snapshot. Paused: keep the last result (data is frozen). */
    update(data, areas, {paused = false, now = Date.now()} = {}) {
        if (this.restoredAt != null) {
            const off = Math.max(0, now - this.restoredAt);
            for (const [k, t] of this.firstSeen) this.firstSeen.set(k, t + off);
            this.restoredAt = null;
            // A world that is still loading can answer with nothing: don't forget what was restored right away.
            this.keepUntil = now + this.opts.persistMs;
        }
        if (paused) {
            this.last = {...this.last, paused: true};
            return this.last;
        }
        const {diagnoses, filling} = diagnose(data, areas, this.opts);
        const seen = new Set();
        for (const d of diagnoses) {
            seen.add(d.key);
            if (!this.firstSeen.has(d.key)) this.firstSeen.set(d.key, now);
            d.since = this.firstSeen.get(d.key);
        }
        if (!(now < this.keepUntil)) for (const k of [...this.firstSeen.keys()]) if (!seen.has(k)) this.firstSeen.delete(k);
        const shown = diagnoses.filter((d) => now - d.since >= this.opts.persistMs);
        const keys = new Set(shown.map((d) => d.key));
        // A chain step or cause that is not shown yet stays as plain text.
        for (const d of shown) {
            if (d.causedBy && !keys.has(d.causedBy)) {
                d.causedBy = undefined;
            }
            for (const s of d.chain) if (s.key && !keys.has(s.key)) delete s.key;
        }
        // Found but not yet old enough to show (backed up lines are not counted: the pages leave them out).
        const waiting = diagnoses.filter((d) => !keys.has(d.key));
        const pending = waiting.filter((d) => d.sev !== 'blocked').length;
        // The keys of all of them: after a restart nothing is old enough yet, which does not mean it is over.
        this.last = {checkedAt: now, paused: false, diagnoses: shown, filling, pending, pendingKeys: waiting.map((d) => d.key)};
        return this.last;
    }
}
