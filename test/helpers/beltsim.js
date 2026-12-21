// A second, independent way to get the same answer as src/flowsolve.js: moves single items along belts in small time
// steps, through round-robin splitters and mergers and machines with input and output slots. Slow, for tests only.
// Takes the same model (nodes, edges); no pipes or stations. Rates are measured after `warmMin` minutes.

export function simulateItems(model, {warmMin = 60, measureMin = 40, step = 0.05, craftSec = 1, slots = 8} = {}) {
    let now = 0;
    const belts = model.edges.map((e) => ({
        ...e, gap: 60 / e.cap, queue: [], nextIn: 0, nextOut: 0, passed: new Map(),
    }));
    const roomOn = (b) => b.queue.length < slots && now >= b.nextIn;
    const put = (b, item) => {
        b.queue.push({item, at: now + 1});
        b.nextIn = Math.max(b.nextIn, now - step) + b.gap;
    };
    const head = (b) => (b.queue.length && b.queue[0].at <= now && now >= b.nextOut ? b.queue[0].item : null);
    const take = (b) => {
        const {item} = b.queue.shift();
        b.nextOut = Math.max(b.nextOut, now - step) + b.gap;
        if (now >= warmMin * 60) b.passed.set(item, (b.passed.get(item) ?? 0) + 1);
        return item;
    };
    const nodes = model.nodes.map((n) => ({
        ...n, ins: belts.filter((b) => b.to === n.id), outs: belts.filter((b) => b.from === n.id),
        turn: 0, inTurn: 0, have: new Map(), made: new Map(), due: new Map(), busy: 0, crafts: 0,
    }));
    const VISIT = {
        sink: (n) => {
            for (const b of n.ins) while (head(b)) take(b);
        },
        splitter: (n) => {
            for (let moved = true; moved;) {
                moved = false;
                const ways = n.outs.length;
                const item = n.ins[0] && head(n.ins[0]);
                if (!item) return;
                for (let k = 0; k < ways && !moved; k++) {
                    const o = n.outs[(n.turn + k) % ways];
                    if (!roomOn(o)) continue;
                    put(o, take(n.ins[0]));
                    n.turn = (n.turn + k + 1) % ways;
                    moved = true;
                }
            }
        },
        smart: (n) => {
            const named = new Set(n.rules.map((r) => r.item));
            const fits = (o, i) => n.rules.some((r) => r.out === o.fromPort && (r.item === i || r.item === 'any' || (r.item === 'undefined' && !named.has(i))));
            const spill = (o) => n.rules.some((r) => r.out === o.fromPort && r.item === 'overflow');
            for (let moved = true; moved;) {
                moved = false;
                const item = n.ins[0] && head(n.ins[0]);
                if (!item) return;
                n.turns ??= new Map();
                for (const way of [n.outs.filter((o) => fits(o, item)), n.outs.filter((o) => !fits(o, item) && spill(o))]) {
                    const key = `${item}|${way.map((o) => o.fromPort)}`;
                    const turn = n.turns.get(key) ?? 0;
                    for (let k = 0; k < way.length && !moved; k++) {
                        const o = way[(turn + k) % way.length];
                        if (!roomOn(o)) continue;
                        put(o, take(n.ins[0]));
                        n.turns.set(key, (turn + k + 1) % way.length);
                        moved = true;
                    }
                    if (moved) break;
                }
            }
        },
        merger: (n) => {
            const o = n.outs[0];
            while (o && roomOn(o)) {
                const ways = n.ins.length;
                const rank = (b) => (n.kind === 'priority' ? n.priorities[b.toPort] ?? 1 : 1);
                const ready = n.ins.filter((b) => head(b));
                if (!ready.length) return;
                const best = Math.max(...ready.map(rank));
                for (let k = 0; k < ways; k++) {
                    const b = n.ins[(n.inTurn + k) % ways];
                    if (!head(b) || rank(b) < best) continue;
                    put(o, take(b));
                    n.inTurn = (n.inTurn + k + 1) % ways;
                    break;
                }
            }
        },
        machine: (n) => {
            if (n.off) return;
            const per = (v) => (v * craftSec) / 60; // may be a fraction: amounts are counted, items move whole
            // One item per belt in turn, so two belts with the same item are used equally.
            for (let idle = 0; idle < n.ins.length;) {
                const b = n.ins[n.inTurn % n.ins.length];
                const i = head(b);
                const need = i && n.in.find(([x]) => x === i)?.[1];
                if (!need || (n.have.get(i) ?? 0) >= Math.max(2, 3 * per(need))) idle++;
                else {
                    n.have.set(i, (n.have.get(i) ?? 0) + 1);
                    take(b);
                    idle = 0;
                }
                n.inTurn++;
            }
            if (n.busy > 0 && now >= n.busy) {
                for (const [i, v] of n.out) n.made.set(i, (n.made.get(i) ?? 0) + per(v));
                if (now >= warmMin * 60) n.crafts++;
                n.busy = -n.busy;
            }
            if (n.busy <= 0 && n.in.every(([i, v]) => (n.have.get(i) ?? 0) >= per(v) - 1e-9)
                && n.out.every(([i, v]) => (n.made.get(i) ?? 0) < Math.max(2, 2 * per(v)))) {
                for (const [i, v] of n.in) n.have.set(i, n.have.get(i) - per(v));
                n.busy = Math.max(-n.busy, now - step) + craftSec;
            }
            for (const [i] of n.out) for (const o of n.outs) while ((n.made.get(i) ?? 0) >= 1 && roomOn(o)) {
                n.made.set(i, n.made.get(i) - 1);
                put(o, i);
            }
        },
    };
    VISIT.extractor = VISIT.machine;
    VISIT.priority = VISIT.merger;
    for (const end = (warmMin + measureMin) * 60; now < end; now += step) for (const n of nodes) VISIT[n.kind](n);
    return {
        flows: new Map(belts.map((b) => [b.id, Object.fromEntries([...b.passed].map(([i, v]) => [i, v / measureMin]))])),
        makers: new Map(nodes.filter((n) => n.in).map((n) => [n.id, (n.crafts * craftSec) / 60 / measureMin])),
    };
}
