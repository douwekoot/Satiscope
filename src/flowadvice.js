// Factory simulator, part 8: the suggestions of src/flowsuggest.js in words, for scripts/flow-suggest.js and later the app.
// Pure: no files, no game.
import {BELTS} from './doctor.js';

const tier = (cap) => BELTS.find(([v]) => v === cap)?.[1] ?? `${cap}/min`;
const whole = (v) => Math.round(v).toLocaleString('en-US');
const amount = (v) => (Math.abs(v) >= 10 ? whole(v) : String(Math.round(v * 10) / 10));
const pct = (v) => `${Math.round(v * 1000) / 10}%`;
const many = (n, one, more = `${one}s`) => `${whole(n)} ${n === 1 ? one : more}`;

/** Names for a model: item, building and place. `areaOf`: node -> area name, when known. */
function namesOf(model, book, areaOf) {
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const item = (c) => book?.itemName(c) ?? c;
    const building = (c) => book?.buildings?.get(c)?.name ?? String(c ?? '').replace(/^Build_|_C$/g, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    const maker = (cls, recipe, out) => {
        const what = book?.recipes?.get(recipe)?.name ?? (out ? item(out) : null);
        return what ? `${building(cls)} (${what})` : building(cls);
    };
    const place = (id) => {
        const n = nodes.get(id);
        if (!n) return null;
        const area = areaOf?.(n);
        const at = `${whole((n.x ?? 0) / 100)} / ${whole((n.y ?? 0) / 100)} m`;
        return area ? `${area}, ${at}` : at;
    };
    return {item, building, maker, place, nodes};
}

/** One step as a sentence. */
export function stepText(step, {item, building, maker, place, nodes}) {
    const list = (l) => l.map((i) => item(Array.isArray(i) ? i[0] : i)).slice(0, 3).join(', ');
    const at = (id) => (place(id) ? ` at ${place(id)}` : '');
    switch (step.kind) {
        case 'belt':
            return `Replace ${many(step.pieces, 'belt or lift piece')} with ${tier(step.to)} (now ${tier(step.from)}) for ${list(step.items)}, starting${at(step.between[0] ?? step.between[1])}.`;
        case 'pipe':
            return `Replace ${many(step.pieces, 'pipe')} for ${item(step.item)} with Mk.2.`;
        case 'clock':
            return `Set ${step.ids.length} × ${maker(step.cls, step.recipe, step.item)} to ${Math.round(step.to * 100)}% clock speed (now ${Math.round(step.from * 100)}%)${at(step.ids[0])}.`;
        case 'machines':
            return `Build ${step.more} more next to ${step.ids.length === 1 ? 'the' : `each of ${step.ids.length} ×`} ${maker(step.cls, step.recipe, step.item)}, on the same belts,${at(step.ids[0])}.`;
        case 'miner':
            return `Replace ${step.ids.length} × ${building(step.cls)} (${item(step.item)}) with ${building(step.to)}${at(step.ids[0])}.`;
        case 'power':
            return `Connect ${many(step.ids.length, 'machine')} to a grid with power, starting with the ${maker(nodes.get(step.ids[0])?.cls, nodes.get(step.ids[0])?.recipe, nodes.get(step.ids[0])?.out?.[0]?.[0])}${at(step.ids[0])}.`;
        case 'resume':
            return `Switch the ${maker(nodes.get(step.ids[0])?.cls, nodes.get(step.ids[0])?.recipe, nodes.get(step.ids[0])?.out?.[0]?.[0])} back on${at(step.ids[0])}.`;
        case 'overflow':
            return `Add a Smart Splitter with its overflow to an AWESOME Sink on the ${list(step.items) || 'full'} belt${at(step.between[0] ?? step.between[1])}.`;
        default:
            return step.kind;
    }
}

/**
 * @param advice from suggestFlow, model: the same model, book: RecipeBook
 * @returns [{ title, steps: [text], notes: [text], or: [{ share, steps: [text] }] }], in the order of advice.suggestions
 */
export function adviceOf(advice, model, book, {areaOf} = {}) {
    const names = namesOf(model, book, areaOf);
    const fluids = new Set(model.fluids ?? []);
    return advice.suggestions.map((s) => {
        const more = s.now.items.filter(([i, v]) => v > 0 && !fluids.has(i)).slice(0, 3).map(([i, v]) => `+${amount(v)}/min ${names.item(i)}`);
        if (s.now.mw >= 0.5) more.unshift(`+${whole(s.now.mw)} MW`);
        const notes = [`${many(s.faster.length, 'machine')} faster${s.slower.length ? `, ${many(s.slower.length, 'machine')} slower` : ''}.`];
        if (s.cost.shards > 0) notes.push(`Needs ${many(s.cost.shards, 'power shard')}.`);
        if (s.draw >= 0.5) notes.push(`Uses ${whole(s.draw)} MW more.`);
        if (s.later && s.later.share < s.now.share * 0.7) notes.push(`Falls to ${pct(s.later.share)} within the hour, once stock runs out or fills up.`);
        if (!s.later) notes.push('Not checked for how long it lasts.');
        if (s.checked !== true) notes.push(s.checked === false ? 'A second calculation gave another figure, shown here.' : 'Not calculated a second time.');
        return {
            title: `${more.join(', ') || `${many(s.faster.length, 'machine')} faster`} (${pct(s.now.share)} of the factory)`,
            steps: s.steps.map((x) => stepText(x, names)), notes, or: s.or.map((o) => ({share: o.now.share, steps: o.steps.map((x) => stepText(x, names))})),
        };
    });
}

/** What a change takes, short: "14 belts, 6 power shards". */
function needsOf(cost) {
    const out = [
        cost.belts && many(cost.belts, 'belt'), cost.pipes && many(cost.pipes, 'pipe'), cost.machines && many(cost.machines, 'machine'),
        cost.miners && many(cost.miners, 'miner'), cost.sinks && many(cost.sinks, 'Smart Splitter'), cost.shards > 0 && many(cost.shards, 'power shard'),
        cost.links && 'power lines',
    ].filter(Boolean);
    return out.join(', ') || 'Nothing to build';
}

/**
 * The suggestions for the app (GET /api/suggest): the words of adviceOf with their figures. `areas`: live.areas, whose
 * boxes (cm) name the place of a change.
 */
export function viewSuggest(advice, model, book, {areas = []} = {}) {
    const nodes = new Map(model.nodes.map((n) => [n.id, n]));
    const areaOf = (n) => areas.find((a) => a.box && n.x >= a.box[0] && n.x <= a.box[2] && n.y >= a.box[1] && n.y <= a.box[3])?.name;
    const said = adviceOf(advice, model, book, {areaOf});
    return {
        base: {full: advice.base.full, machines: advice.base.machines},
        complete: advice.complete !== false,
        plan: advice.plan.map((p) => ({at: p.at, share: p.share})),
        suggestions: advice.suggestions.map((s, k) => {
            const ids = s.faster.length ? s.faster : s.steps.flatMap((x) => x.ids ?? []);
            const first = ids.map((id) => nodes.get(id)).find(Boolean);
            return {
                ...said[k],
                title: said[k].title.replace(/ \([\d.]+% of the factory\)$/, ''),
                share: s.now.share, later: s.later?.share ?? null, mw: s.now.mw, draw: s.draw, shards: s.cost.shards,
                faster: s.faster.length, slower: s.slower.length, needs: needsOf(s.cost), area: (first && areaOf(first)) || null, ids,
            };
        }),
    };
}

/** Everything as plain text. */
export function adviceText(advice, model, book, opts = {}) {
    const lines = [`${whole(advice.base.full)} of ${whole(advice.base.machines)} machines run at full speed.`];
    if (!advice.suggestions.length) lines.push('No change that helps was found.');
    adviceOf(advice, model, book, opts).forEach((s, k) => {
        lines.push('', `${k + 1}. ${s.title}`, ...s.steps.map((t) => `   - ${t}`), `   ${s.notes.join(' ')}`);
        for (const o of s.or) lines.push(`   Or, for ${pct(o.share)}: ${o.steps.join(' ')}`);
    });
    if (advice.plan.length > 1) {
        lines.push('', `Best order: ${advice.plan.map((p) => `${p.at + 1} (+${pct(p.share)})`).join(', ')}. Each figure counts on top of the ones before it.`);
        const left = advice.suggestions.map((_, k) => k + 1).filter((k) => !advice.plan.some((p) => p.at + 1 === k));
        if (left.length) lines.push(`${left.join(', ')} ${left.length === 1 ? 'adds' : 'add'} nothing after these.`);
    }
    if (Object.keys(advice.skipped).length) lines.push('', 'Causes without a suggestion:', ...Object.entries(advice.skipped).map(([why, n]) => `   ${n} × ${why}`));
    if (advice.base.restless) lines.push('', `${many(advice.base.restless, 'machine')} never settled in the simulation and ${advice.base.restless === 1 ? 'is' : 'are'} left out of every gain.`);
    if (!advice.complete) lines.push('', `Out of time: ${advice.followed} of ${advice.problems} causes looked at. Allow more with --seconds.`);
    return lines.join('\n');
}
