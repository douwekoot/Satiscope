// Deterministic rule engine: Summary -> short concrete tips, with dedupe/suppression.
import {createHash} from 'node:crypto';

const arr = (v) => (Array.isArray(v) ? v : []);
const fmt = (n) => String(Math.round(Number(n) * 10) / 10);
const plural = (w) =>
    /[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : /(s|x|ch|sh)$/i.test(w) ? `${w}es` : `${w}s`;
// "Train to Copper" stays as is; a custom name "Iron Express" becomes "Train Iron Express".
const trainLabel = (name) => (/^train(?:\s|$)/i.test(String(name)) ? String(name) : `Train ${name}`);

function groupBy(list, keyFn) {
    const m = new Map();
    for (const x of list) {
        const k = keyFn(x);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(x);
    }
    return m;
}

// The one cause the machines share, else a general check.
function powerAdvice(ms) {
    const all = (why) => ms.every((m) => m.noPower?.why === why);
    if (all('wire')) return 'no wire is connected';
    if (all('switch') && ms.every((m) => m.noPower.name === ms[0].noPower.name)) return `the power switch “${ms[0].noPower.name}” is off`;
    if (all('source')) return 'nothing feeds the circuit';
    return 'check the wires and power switches';
}

function machineTips(list, state, minPolls, severity) {
    const tips = [];
    const groups = groupBy(
        arr(list).filter((m) => m && (m.polls ?? 0) >= minPolls),
        (m) => `${m.name ?? 'Machine'}|${m.recipe ?? ''}`,
    );
    for (const ms of groups.values()) {
        const {name = 'Machine', recipe} = ms[0];
        const n = ms.length;
        const label = n === 1 ? name : `${n} ${plural(name)}`;
        const what = recipe ? ` (${recipe})` : '';
        const text =
            state === 'idle'
                ? `${label}${what} ${n === 1 ? 'is' : 'are'} idle: check input supply.`
                : `${label}${what} ${n === 1 ? 'has' : 'have'} no power: ${powerAdvice(ms)}.`;
        tips.push({topic: `machine:${state}:${recipe || name}`, text, severity, count: n, label: `${label}${what}`});
    }
    return tips;
}

export function evaluateRules(summary, opts = {}) {
    const {powerHighPct = 90, idlePolls = 2, trainPolls = 3, maxIdleGroups = 2} = opts;
    const s = summary || {};
    const tips = [];

    for (const c of arr(s.power?.circuits)) {
        if (!c) continue;
        if (c.fuseTripped) {
            tips.push({
                topic: `fuse:${c.id}`,
                text: `Fuse tripped on circuit ${c.id}: reduce load or add generators, then reset it.`,
                severity: 3,
            });
        }
        if (typeof c.usagePct === 'number' && c.usagePct > powerHighPct) {
            tips.push({
                topic: `power:circuit:${c.id}:high`,
                text: `Circuit ${c.id} is at ${fmt(c.usagePct)}% power usage: add generators before it trips.`,
                severity: 2,
            });
        }
    }

    tips.push(...machineTips(s.machines?.unpowered, 'unpowered', idlePolls, 2));
    // Many idle groups -> one summary tip instead of draining them 3 per cycle.
    const idleTips = machineTips(s.machines?.idle, 'idle', idlePolls, 1);
    if (idleTips.length > maxIdleGroups) {
        const top = idleTips.sort((a, b) => b.count - a.count).slice(0, 3);
        const total = idleTips.reduce((a, t) => a + t.count, 0);
        tips.push({
            topic: 'machine:idle:summary',
            text: `${total} machines idle (no input) across ${idleTips.length} recipes, most: ${top.map((t) => t.label).join(', ')}.`,
            severity: 1,
        });
    } else {
        tips.push(...idleTips);
    }

    // Only storage that filled up recently; boxes that stay full are buffers, not news.
    const fullBoxes = groupBy(arr(s.storage?.full).filter((f) => f && f.newlyFull !== false), (f) => f.name ?? 'Storage');
    for (const [name, fs] of fullBoxes) {
        const n = fs.length;
        const text =
            n === 1
                ? `${name} is ${fmt(fs[0].pctFull ?? 100)}% full: add storage or use the surplus.`
                : `${n} ${plural(name)} just filled up (>=95%): add storage or use the surplus.`;
        tips.push({topic: `storage:full:${name}`, text, severity: 1});
    }

    for (const v of arr(s.vehicles?.noFuel)) {
        tips.push({topic: `vehicle:nofuel:${v.id}`, text: `${v.name} is out of fuel: load fuel into it or add a supply at its stop.`, severity: 2});
    }
    for (const v of arr(s.vehicles?.stuck)) {
        tips.push({topic: `vehicle:stuck:${v.id}`, text: `${v.name} looks stuck${v.route ? ` on ${v.route}` : ''}: check for a blocked path near its next stop.`, severity: 2});
    }

    for (const t of arr(s.trains?.derailed)) {
        if (!t) continue;
        tips.push({
            topic: `train:derailed:${t.id ?? t.name}`,
            text: `${trainLabel(t.name)} is derailed: put it back on the track.`,
            severity: 3,
        });
    }
    const stuck = groupBy(
        arr(s.trains?.stuck).filter((t) => t && (t.polls ?? 0) >= trainPolls),
        (t) => `${t.id ?? t.name}|${t.status ?? ''}`,
    );
    for (const ts of stuck.values()) {
        const t = ts[0];
        tips.push({
            topic: `train:stuck:${t.id ?? t.name}`,
            text: `${trainLabel(t.name)} looks stuck${t.status ? ` (${t.status})` : ''}: check signals and its timetable.`,
            severity: 2,
        });
    }

    for (const i of arr(s.items)) {
        if (!i || i.status !== 'deficit') continue;
        const short = (Number(i.consPerMin) || 0) - (Number(i.prodPerMin) || 0);
        tips.push({
            topic: `item:deficit:${i.className}`,
            text: `${i.name ?? i.className} is short by ${fmt(short)}/min: build more production.`,
            severity: 1,
        });
    }

    return tips;
}

export class TipEngine {
    constructor({maxTips = 3, suppressMs = 30 * 60 * 1000, now = Date.now, ...ruleOpts} = {}) {
        this.maxTips = maxTips;
        this.suppressMs = suppressMs;
        this.now = now;
        this.ruleOpts = ruleOpts;
        this.emitted = new Map();
    }

    // One key per topic: the same issue (e.g. "Wire is short") is not repeated while suppressed,
    // even when its numbers change. Tips without a topic fall back to their normalized text.
    tipKey(tip) {
        const norm = String(tip.text).toLowerCase().replace(/\s+/g, ' ').trim().replace(/\d+(?:[.,]\d+)?/g, '#');
        return createHash('sha1').update(tip.topic ? `topic:${tip.topic}` : `text:${norm}`).digest('hex');
    }

    /** Another world: its tips may be said again. */
    reset() {
        this.emitted.clear();
    }

    update(summary, {extra = []} = {}) {
        const t = this.now();
        for (const [k, at] of this.emitted) if (t - at >= this.suppressMs) this.emitted.delete(k);
        const seen = new Set();
        // `extra`: tips from plugin rules (src/plugins/host.js), deduplicated and ranked with the built-in ones.
        const fresh = evaluateRules(summary, this.ruleOpts).concat(extra)
            .filter((tip) => !seen.has(tip.text) && seen.add(tip.text))
            .map((tip, i) => ({tip, i, key: this.tipKey(tip)}))
            .filter((x) => !this.emitted.has(x.key))
            .sort((a, b) => b.tip.severity - a.tip.severity || a.i - b.i)
            .slice(0, this.maxTips);
        for (const x of fresh) this.emitted.set(x.key, t);
        return fresh.map(({tip: {count, label, ...tip}}) => tip);
    }
}
