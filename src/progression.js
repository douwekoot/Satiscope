// Progression page data shaping (mod `getProgression` and save fallback).
// Pure: never throws on partial data and never turns unknown values into 0.

export const PHASE_INFO = {
    1: {number: 1, name: 'Distribution Platform', lastTier: 2},
    2: {number: 2, name: 'Construction', lastTier: 4},
    3: {number: 3, name: 'Main Body', lastTier: 6},
    4: {number: 4, name: 'Propulsion', lastTier: 8},
    5: {number: 5, name: 'Assembly', lastTier: 9},
};

// What each Space Elevator phase takes at the standard cost (wiki, 1.0). A save only holds what has been delivered.
export const PHASE_COSTS = {
    1: [['Smart Plating', 50]],
    2: [['Smart Plating', 1000], ['Versatile Framework', 1000], ['Automated Wiring', 100]],
    3: [['Versatile Framework', 2500], ['Modular Engine', 500], ['Adaptive Control Unit', 100]],
    4: [['Assembly Director System', 500], ['Magnetic Field Generator', 500], ['Thermal Propulsion Rocket', 250], ['Nuclear Pasta', 100]],
    5: [['Nuclear Pasta', 1000], ['Biochemical Sculptor', 1000], ['AI Expansion Server', 256], ['Ballistic Warp Drive', 200]],
};

// The parts by class name, so a save reads right without the game's Docs file.
const PART_NAMES = Object.fromEntries(['Smart Plating', 'Versatile Framework', 'Automated Wiring', 'Modular Engine', 'Adaptive Control Unit',
    'Magnetic Field Generator', 'Assembly Director System', 'Thermal Propulsion Rocket', 'Nuclear Pasta', 'Biochemical Sculptor',
    'Ballistic Warp Drive', 'AI Expansion Server'].map((name, i) => [`Desc_SpaceElevatorPart_${i + 1}_C`, name]));

export const PHASE_UNLOCKS_TIER = {3: 1, 4: 1, 5: 2, 6: 2, 7: 3, 8: 3, 9: 4};

// Satisfactory 1.0 wiki world totals.
export const COLLECTIBLE_DEFS = [
    {key: 'mercer', item: 'Mercer Sphere', label: 'Mercer Spheres', total: 298, match: /WAT2/i},
    {key: 'somersloop', item: 'Somersloop', label: 'Somersloops', total: 106, match: /WAT1/i},
    {key: 'blue', item: 'Blue Power Slug', label: 'Blue slugs', total: 596, match: /Crystal_C$/i},
    {key: 'yellow', item: 'Yellow Power Slug', label: 'Yellow slugs', total: 389, match: /Crystal_mk2_C$/i},
    {key: 'purple', item: 'Purple Power Slug', label: 'Purple slugs', total: 257, match: /Crystal_mk3_C$/i},
    {key: 'drive', item: 'Hard Drive', label: 'Hard drives', total: 118, isDropPod: true},
];

const SHORT_PREFIX = /^Persistent_Level:PersistentLevel\./;
const clsOf = (raw) => {
    if (!raw) return null;
    const s = String(raw).replace(SHORT_PREFIX, '');
    const i = s.lastIndexOf('.');
    const tail = (i >= 0 ? s.slice(i + 1) : s).replace(/['"]/g, '');
    return tail || null;
};
const fin = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const lookup = (map, key) => {
    if (!map || !key) return null;
    const raw = map instanceof Map ? map.get(key) : map[key];
    return fin(raw);
};
const val = (o, k) => o?.properties?.[k]?.value;
const vals = (o, k) => o?.properties?.[k]?.values;

const niceClass = (cls) => {
    if (!cls) return null;
    return String(cls)
        .replace(/^(Schematic_|BP_|Desc_|Research_|Recipe_|Alt_)/, '')
        .replace(/_C$/, '')
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .trim() || null;
};

const MILESTONE = /^Schematic_(\d+)-\d+/i;
const unique = (list) => [...new Set(list.filter(Boolean))];
const isMilestone = (cls, s) => (s.type ? s.type === 'EST_Milestone' : MILESTONE.test(cls));

// The phase's parts with what was delivered. Null when a delivered part is not in the table (a mod, or a raised
// cost multiplier delivering more than the standard amount): the page then shows only what the save holds.
function phaseParts(number, parts, book) {
    const table = PHASE_COSTS[number];
    if (!table || parts.some((p) => p.needed !== null)) return null;
    const paid = new Map(parts.map((p) => [book?.itemName(p.className) ?? p.name, p]));
    if ([...paid].some(([name, p]) => !table.some(([n, needed]) => n === name && !(p.delivered > needed)))) return null;
    return table.map(([name, needed]) => {
        const delivered = paid.get(name)?.delivered ?? 0;
        return {className: paid.get(name)?.className ?? null, name, needed, delivered, remaining: needed - delivered};
    });
}

const rewardsOf = (book, doc) => unique((doc?.unlocks ?? []).map((r) => book.recipeNames.get(r)))
    .map((name) => ({type: 'Recipe', className: null, name: name.replace(/^Alternate:\s*/, ''), amount: null}));

// Every alternate recipe the game has, with the ones in the save marked unlocked.
function bookAlternates(book, purchased, highestTier) {
    const out = [];
    for (const [cls, s] of book.schematics) {
        if (s.type !== 'EST_Alternate' || !s.unlocks.some((r) => book.recipeNames.has(r))) continue;
        const made = s.unlocks.map((r) => book.recipes.get(r)?.out[0]?.[0]).find(Boolean);
        out.push({
            className: cls,
            name: s.name.replace(/^Alternate:\s*/, ''),
            tier: s.tier,
            unlocked: purchased.has(cls),
            available: null,
            output: book.itemName(made) ?? null,
            later: !purchased.has(cls) && highestTier !== null && s.tier > highestTier,
            recipes: [],
        });
    }
    return out.length ? out.sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name)) : null;
}

const phaseNumberOf = (raw) => {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    const m = /Phase_(\d+)/i.exec(String(raw));
    if (m) return Number(m[1]);
    const e = {EGP_EarlyGame: 1, EGP_MidGame: 2, EGP_LateGame: 3, EGP_EndGame: 4, EGP_FoodCourt: 5};
    const key = String(raw).split('::').pop();
    return e[key] ?? null;
};

const TREE_NAMES = {AlienTech: 'Alien Technology', XMas: 'FICSMAS'};
// BPD_ResearchTree_PowerSlugs_C -> Power Slugs; a mod's InfiniteZoop_ResearchTree_C -> Infinite Zoop.
const treeName = (cls) => {
    const stem = cls.replace(/_C$/, '').replace(/^BPD?_/, '').replace(/_?ResearchTree_?/, '');
    return TREE_NAMES[stem] ?? niceClass(stem);
};

const readItemAmounts = (arr) => {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const entry of arr) {
        const p = entry?.properties ?? entry;
        const item = clsOf(p?.ItemClass?.value?.pathName ?? p?.ItemClass?.pathName ?? p?.ItemClass ?? p?.ClassName);
        const amount = fin(p?.Amount?.value ?? p?.Amount);
        if (item && amount !== null) out.push({className: item, amount});
    }
    return out;
};

function shapePhase(p) {
    if (!p || typeof p !== 'object') return null;
    const number = fin(p.Number ?? p.number);
    if (number === null) return null;
    const info = PHASE_INFO[number];
    return {
        number,
        name: p.Name ?? p.name ?? info?.name ?? `Phase ${number}`,
        lastTier: fin(p.LastTier ?? p.lastTier) ?? info?.lastTier ?? null,
    };
}

/**
 * Normalize a `getProgression` mod response or save-extracted progression object into the single shape
 * consumed by GET /api/progression and web/src/pages/Progression.jsx.
 */
export function shapeProgression(raw, {source = 'mod', rates = null, have = null, saveTime = null, book = null, recipeBook = book} = {}) {
    // A save only holds class names: the game's Docs file (RecipeBook) has the display names and milestone costs.
    const known = (cls) => book?.schematic?.(cls) ?? null;
    const missing = [];
    if (!raw || typeof raw !== 'object') {
        return {
            source,
            estimated: source === 'save',
            saveTime: saveTime ?? null,
            missing: ['spaceElevator', 'hub', 'mam', 'alternateRecipes', 'collectibles'],
            spaceElevator: null,
            hub: null,
            mam: null,
            alternateRecipes: null,
            collectibles: null,
            collectiblesExtra: null,
        };
    }

    const seRaw = raw.SpaceElevator ?? raw.spaceElevator ?? null;
    let spaceElevator = null;
    if (seRaw && typeof seRaw === 'object') {
        const parts = Array.isArray(seRaw.Parts ?? seRaw.parts)
            ? (seRaw.Parts ?? seRaw.parts).map((p) => {
                const className = p.ClassName ?? p.className ?? null;
                const name = p.Name ?? p.name ?? niceClass(className) ?? 'Unknown part';
                const needed = fin(p.Needed ?? p.needed);
                const delivered = fin(p.Delivered ?? p.delivered);
                const remaining = fin(p.Remaining ?? p.remaining)
                    ?? (needed !== null && delivered !== null ? Math.max(0, needed - delivered) : null);
                const rate = lookup(rates, name) ?? lookup(rates, className) ?? fin(p.Rate ?? p.rate);
                return {className, name, needed, delivered, remaining, rate};
            })
            : [];
        spaceElevator = {
            currentPhase: shapePhase(seRaw.CurrentPhase ?? seRaw.currentPhase),
            targetPhase: shapePhase(seRaw.TargetPhase ?? seRaw.targetPhase),
            completed: !!(seRaw.Completed ?? seRaw.completed),
            parts,
        };
        const number = spaceElevator.targetPhase?.number;
        const full = source === 'save' && !spaceElevator.completed ? phaseParts(number, parts, book) : null;
        if (full) spaceElevator.parts = full.map((p) => ({...p, rate: lookup(rates, p.name)}));
    } else {
        missing.push('spaceElevator');
    }

    const hubRaw = raw.Hub ?? raw.hub ?? null;
    let hub = null;
    if (hubRaw && typeof hubRaw === 'object') {
        let highestTier = fin(hubRaw.HighestTier ?? hubRaw.highestTier);
        // The game's "highest available tier" also counts tiers that the phase being delivered still locks.
        const phaseTier = source === 'mod' && !spaceElevator?.completed ? PHASE_INFO[spaceElevator?.targetPhase?.number]?.lastTier : null;
        if (phaseTier && highestTier !== null) {
            const bought = (hubRaw.Milestones ?? hubRaw.milestones ?? []).filter((m) => (m.State ?? m.state) === 'Purchased');
            highestTier = Math.min(highestTier, Math.max(phaseTier, ...bought.map((m) => fin(m.Tier ?? m.tier) ?? 0)));
        }
        const listsAll = source === 'save' && !!book?.schematics?.size;
        const listed = hubRaw.Milestones ?? hubRaw.milestones;
        let entries = Array.isArray(listed) ? listed : [];
        // The save lists bought and started milestones only: the Docs file has the rest of each tier.
        if (listsAll) {
            const present = new Set(entries.map((m) => m.ClassName ?? m.className));
            entries = [...entries, ...[...book.schematics]
                .filter(([cls, s]) => !present.has(cls) && isMilestone(cls, s))
                .map(([cls]) => ({ClassName: cls}))];
        }
        const milestones = entries.map((m) => {
            const className = m.ClassName ?? m.className ?? null;
            const doc = known(className);
            let rawCost = m.Cost ?? m.cost;
            if (doc?.cost.length && (m.State ?? m.state) !== 'Purchased') {
                const paid = new Map((rawCost ?? []).map((c) => [c.ClassName, c.PaidOff]));
                rawCost = doc.cost.map(([cls, needed]) => ({ClassName: cls, Name: book.itemName(cls), Needed: book.amount(cls, needed), PaidOff: paid.has(cls) ? book.amount(cls, paid.get(cls)) : (source === 'save' ? 0 : null)}));
            }
            const cost = Array.isArray(rawCost)
                ? rawCost.map((c) => {
                    const cCls = c.ClassName ?? c.className ?? null;
                    const cName = c.Name ?? c.name ?? niceClass(cCls) ?? 'Unknown item';
                    const needed = fin(c.Needed ?? c.needed);
                    const paidOff = fin(c.PaidOff ?? c.paidOff);
                    const remaining = fin(c.Remaining ?? c.remaining)
                        ?? (needed !== null && paidOff !== null ? Math.max(0, needed - paidOff) : null);
                    const rate = lookup(rates, cName) ?? lookup(rates, cCls) ?? fin(c.Rate ?? c.rate);
                    return {className: cCls, name: cName, needed, paidOff, remaining, rate};
                })
                : [];
            let rewards = Array.isArray(m.Rewards ?? m.rewards)
                ? (m.Rewards ?? m.rewards).map((r) => ({
                    type: r.Type ?? r.type ?? 'Unlock',
                    className: r.ClassName ?? r.className ?? null,
                    name: r.Name ?? r.name ?? niceClass(r.ClassName ?? r.className) ?? null,
                    amount: fin(r.Amount ?? r.amount),
                }))
                : [];
            if (!rewards.length && source === 'save' && book) rewards = rewardsOf(book, doc);
            return {
                className,
                name: doc?.name ?? m.Name ?? m.name ?? niceClass(className) ?? 'Unknown milestone',
                tier: fin(m.Tier ?? m.tier) ?? doc?.tier ?? null,
                state: m.State ?? m.state ?? 'Available',
                isActive: !!(m.IsActive ?? m.isActive),
                cost,
                rewards,
            };
        });
        if (listsAll) milestones.sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0) || String(a.className).localeCompare(String(b.className), 'en', {numeric: true}));
        hub = {
            listsAll, // every milestone of every tier is in the list
            highestTier,
            activeMilestone: hubRaw.ActiveMilestone ?? hubRaw.activeMilestone ?? null,
            shipAtHub: typeof (hubRaw.ShipAtHub ?? hubRaw.shipAtHub) === 'boolean' ? (hubRaw.ShipAtHub ?? hubRaw.shipAtHub) : null,
            shipReturnSeconds: fin(hubRaw.ShipReturnSeconds ?? hubRaw.shipReturnSeconds),
            milestones,
        };
    } else {
        missing.push('hub');
    }

    const mamRaw = raw.Mam ?? raw.mam ?? null;
    let mam = null;
    if (mamRaw && typeof mamRaw === 'object') {
        const ongoingRaw = mamRaw.Ongoing ?? mamRaw.ongoing ?? null;
        const ongoing = ongoingRaw && typeof ongoingRaw === 'object' ? {
            schematic: ongoingRaw.Schematic ?? ongoingRaw.schematic ?? null,
            name: ongoingRaw.Name ?? ongoingRaw.name ?? niceClass(ongoingRaw.Schematic ?? ongoingRaw.schematic) ?? 'Research',
            tree: ongoingRaw.Tree ?? ongoingRaw.tree ?? null,
            timeLeftSeconds: fin(ongoingRaw.TimeLeftSeconds ?? ongoingRaw.timeLeftSeconds),
            durationSeconds: fin(ongoingRaw.DurationSeconds ?? ongoingRaw.durationSeconds),
        } : null;
        const trees = Array.isArray(mamRaw.Trees ?? mamRaw.trees)
            ? (mamRaw.Trees ?? mamRaw.trees).map((t) => ({
                className: t.ClassName ?? t.className ?? null,
                name: t.Name ?? t.name ?? niceClass(t.ClassName ?? t.className) ?? 'Research tree',
                unlocked: !!(t.Unlocked ?? t.unlocked),
                status: t.Status ?? t.status ?? (t.Unlocked || t.unlocked ? 'Unlocked' : 'Locked'),
                nodes: Array.isArray(t.Nodes ?? t.nodes)
                    ? (t.Nodes ?? t.nodes).map((n) => {
                        const coordRaw = n.Coordinates ?? n.coordinates ?? null;
                        const x = fin(coordRaw?.X ?? coordRaw?.x);
                        const y = fin(coordRaw?.Y ?? coordRaw?.y);
                        const cost = Array.isArray(n.Cost ?? n.cost)
                            ? (n.Cost ?? n.cost).map((c) => {
                                const cCls = c.ClassName ?? c.className ?? null;
                                const cName = c.Name ?? c.name ?? niceClass(cCls) ?? 'Unknown item';
                                const amount = fin(c.Amount ?? c.amount ?? c.Needed ?? c.needed);
                                const ownHave = fin(c.Have ?? c.have) ?? lookup(have, cName) ?? lookup(have, cCls);
                                return {className: cCls, name: cName, amount, have: ownHave};
                            })
                            : [];
                        return {
                            className: n.ClassName ?? n.className ?? null,
                            name: n.Name ?? n.name ?? niceClass(n.ClassName ?? n.className) ?? 'Research node',
                            state: n.State ?? n.state ?? 'Locked',
                            durationSeconds: fin(n.DurationSeconds ?? n.durationSeconds),
                            coordinates: x !== null && y !== null ? {x, y} : null,
                            parents: Array.isArray(n.Parents ?? n.parents) ? n.Parents ?? n.parents : [],
                            cost,
                        };
                    })
                    : [],
            }))
            : [];
        mam = {
            activated: !!(mamRaw.Activated ?? mamRaw.activated),
            ongoing,
            completedUnclaimed: Array.isArray(mamRaw.CompletedUnclaimed ?? mamRaw.completedUnclaimed)
                ? (mamRaw.CompletedUnclaimed ?? mamRaw.completedUnclaimed)
                : [],
            hardDrives: Array.isArray(mamRaw.HardDrives ?? mamRaw.hardDrives)
                ? (mamRaw.HardDrives ?? mamRaw.hardDrives).map((d) => ({
                    id: fin(d.Id ?? d.id),
                    choices: fin(d.Choices ?? d.choices),
                    rerollsUsed: fin(d.RerollsUsed ?? d.rerollsUsed),
                    rewards: Array.isArray(d.Rewards ?? d.rewards) ? (d.Rewards ?? d.rewards) : [],
                }))
                : [],
            trees,
        };
    } else {
        missing.push('mam');
    }

    const highestTier = hub?.highestTier ?? null;
    const altRaw = raw.AlternateRecipes ?? raw.alternateRecipes ?? null;
    let alternateRecipes = source === 'save' && book?.schematics && Array.isArray(altRaw)
        ? bookAlternates(book, new Set(altRaw.map((a) => a.ClassName ?? a.className)), highestTier)
        : null;
    if (alternateRecipes) {
        // Built from the Docs file above.
    } else if (Array.isArray(altRaw)) {
        const plain = (name) => name?.replace(/^Alternate:\s*/, '') ?? null;
        // A hard drive can also give something that is no recipe (inventory slots): the mod lists it without one.
        alternateRecipes = altRaw.filter((a) => source !== 'mod' || (a.Recipes ?? a.recipes)?.length !== 0).map((a) => {
            const tier = fin(a.Tier ?? a.tier);
            const recipes = Array.isArray(a.Recipes ?? a.recipes)
                ? (a.Recipes ?? a.recipes).map((r) => ({
                    className: r.ClassName ?? r.className ?? null,
                    name: plain(r.Name ?? r.name ?? niceClass(r.ClassName ?? r.className)),
                }))
                : [];
            const unlocked = !!(a.Unlocked ?? a.unlocked);
            const later = typeof a.later === 'boolean'
                ? a.later
                : (highestTier !== null && tier !== null && tier > highestTier);
            return {
                className: a.ClassName ?? a.className ?? null,
                name: plain(known(a.ClassName ?? a.className)?.name ?? a.Name ?? a.name ?? niceClass(a.ClassName ?? a.className)) ?? 'Unknown recipe',
                tier,
                unlocked,
                available: typeof (a.Available ?? a.available) === 'boolean' ? (a.Available ?? a.available) : null,
                // The mod names the recipe, not what it makes: the Docs file does.
                output: a.Output ?? a.output ?? recipeBook?.itemName(recipes.map((r) => recipeBook.recipes.get(r.className)?.out[0]?.[0]).find(Boolean)) ?? recipes[0]?.name ?? null,
                later,
                recipes,
            };
        });
    } else {
        missing.push('alternateRecipes');
    }

    const colRaw = raw.Collectibles ?? raw.collectibles ?? null;
    let collectibles = null;
    let collectiblesExtra = null;
    if (colRaw && typeof colRaw === 'object') {
        const pickups = Array.isArray(colRaw.Pickups ?? colRaw.pickups) ? (colRaw.Pickups ?? colRaw.pickups) : null;
        const dropPods = colRaw.DropPods ?? colRaw.dropPods ?? null;
        collectibles = COLLECTIBLE_DEFS.map((def) => {
            if (def.isDropPod) {
                const total = fin(dropPods?.Total ?? dropPods?.total) ?? def.total;
                const found = fin(dropPods?.Looted ?? dropPods?.looted);
                return {key: def.key, item: def.item, label: def.label, found, total};
            }
            if (!pickups) return {key: def.key, item: def.item, label: def.label, found: null, total: def.total};
            const hit = pickups.find((p) => def.match.test(String(p.ClassName ?? p.className ?? '')));
            if (!hit) return {key: def.key, item: def.item, label: def.label, found: null, total: def.total};
            return {
                key: def.key,
                item: def.item,
                label: def.label,
                found: fin(hit.Collected ?? hit.collected),
                total: fin(hit.Total ?? hit.total) ?? def.total,
            };
        });
        const totalDestroyed = fin(colRaw.PickupsDestroyedTotal ?? colRaw.pickupsDestroyedTotal);
        if (totalDestroyed !== null) collectiblesExtra = {pickupsDestroyedTotal: totalDestroyed};
    } else {
        missing.push('collectibles');
    }

    return {
        source,
        estimated: source === 'save',
        saveTime: saveTime ?? null,
        missing,
        spaceElevator,
        hub,
        mam,
        alternateRecipes,
        collectibles,
        collectiblesExtra,
    };
}

/**
 * Read what a Satisfactory .sav file stores about progression (FGGamePhaseManager, FGSchematicManager,
 * FGResearchManager, FGScannableSubsystem). Unknown fields stay null rather than becoming 0.
 */
export function progressionFromSaveObjects(objects) {
    if (!Array.isArray(objects)) return null;
    // A save names most of these after their Blueprint: BP_SchematicManager_C for FGSchematicManager.
    const native = (t) => clsOf(t)?.replace(/^BP_/, 'FG').replace(/_C$/, '');
    const find = (cls) => objects.find((o) => native(o?.typePath) === cls) ?? null;
    const gpm = find('FGGamePhaseManager');
    const sm = find('FGSchematicManager');
    const rm = find('FGResearchManager');
    const scan = find('FGScannableSubsystem');
    if (!gpm && !sm && !rm && !scan) return null;

    let SpaceElevator = null;
    if (gpm) {
        const curNum = phaseNumberOf(val(gpm, 'mCurrentGamePhase')?.pathName ?? val(gpm, 'mCurrentGamePhase') ?? val(gpm, 'mGamePhase'));
        const tgtNum = phaseNumberOf(val(gpm, 'mTargetGamePhase')?.pathName ?? val(gpm, 'mTargetGamePhase'));
        const completed = val(gpm, 'mIsGameCompleted') === true;
        const paidOff = readItemAmounts(vals(gpm, 'mTargetGamePhasePaidOffCosts'));
        const paidMap = new Map(paidOff.map((x) => [x.className, x.amount]));
        const allCosts = vals(gpm, 'mGamePhaseCosts');
        let targetCost = [];
        if (Array.isArray(allCosts) && tgtNum !== null) {
            const match = allCosts.find((c) => phaseNumberOf(c?.properties?.GamePhase?.value ?? c?.GamePhase) === tgtNum);
            if (match) targetCost = readItemAmounts(match?.properties?.Cost?.values ?? match?.Cost);
        }
        const partClasses = [...new Set([...targetCost.map((x) => x.className), ...paidOff.map((x) => x.className)])];
        const neededMap = new Map(targetCost.map((x) => [x.className, x.amount]));
        const Parts = partClasses.map((className) => {
            const needed = neededMap.get(className) ?? null;
            const delivered = paidMap.get(className) ?? (needed !== null ? 0 : null);
            const remaining = needed !== null && delivered !== null ? Math.max(0, needed - delivered) : null;
            return {
                ClassName: className,
                Name: PART_NAMES[className] ?? niceClass(className),
                Needed: needed,
                Delivered: delivered,
                Remaining: remaining,
            };
        });
        const phaseObj = (n) => (n !== null && PHASE_INFO[n] ? {Number: n, Name: PHASE_INFO[n].name, LastTier: PHASE_INFO[n].lastTier} : null);
        SpaceElevator = {
            CurrentPhase: phaseObj(curNum),
            TargetPhase: completed ? null : phaseObj(tgtNum),
            Completed: completed,
            Parts,
        };
    }

    let Hub = null;
    let AlternateRecipes = null;
    if (sm) {
        const active = clsOf(val(sm, 'mActiveSchematic')?.pathName ?? val(sm, 'mActiveSchematic'));
        const purchased = (vals(sm, 'mPurchasedSchematics') ?? []).map((x) => clsOf(x?.pathName ?? x)).filter(Boolean);
        const purchasedSet = new Set(purchased);
        const paidEntries = vals(sm, 'mPaidOffSchematic') ?? [];
        const paidBySchematic = new Map();
        for (const e of paidEntries) {
            const sc = clsOf(e?.properties?.Schematic?.value?.pathName ?? e?.properties?.Schematic?.pathName);
            if (!sc) continue;
            paidBySchematic.set(sc, readItemAmounts(e?.properties?.ItemCost?.values));
        }
        const tierOf = (cls) => {
            const m = /Schematic_(\d+)-(\d+)/i.exec(cls ?? '');
            return m ? Number(m[1]) : null;
        };
        // Tiers open up to the phase being delivered (the save's "current" phase is the last one finished).
        const current = SpaceElevator?.CurrentPhase?.Number;
        const working = SpaceElevator?.TargetPhase?.Number ?? (current != null ? current + 1 : null);
        const open = SpaceElevator?.Completed ? 9 : PHASE_INFO[working]?.lastTier;
        const tiers = [open, ...purchased.map((c) => tierOf(c))].filter((t) => t != null);
        const highestTier = tiers.length ? Math.max(...tiers) : null;
        const milestoneClasses = new Set([...purchased.filter((c) => /^Schematic_\d+-\d+/i.test(c)), ...paidBySchematic.keys()]);
        if (active) milestoneClasses.add(active);
        const Milestones = [...milestoneClasses].map((cls) => {
            const paid = paidBySchematic.get(cls) ?? [];
            const isPurchased = purchasedSet.has(cls);
            return {
                ClassName: cls,
                Name: niceClass(cls),
                Tier: tierOf(cls),
                State: isPurchased ? 'Purchased' : 'Available',
                IsActive: cls === active,
                Cost: paid.map((x) => ({
                    ClassName: x.className,
                    Name: niceClass(x.className),
                    Needed: null,
                    PaidOff: x.amount,
                    Remaining: null,
                })),
                Rewards: [],
            };
        });
        Hub = {
            HighestTier: highestTier,
            ActiveMilestone: active,
            ShipAtHub: null,
            ShipReturnSeconds: null,
            Milestones,
        };
        AlternateRecipes = purchased
            .filter((c) => /Alt_|Alternate_/i.test(c))
            .map((cls) => ({
                ClassName: cls,
                Name: niceClass(cls).replace(/^Alternate\s*/i, ''),
                Tier: null,
                Unlocked: true,
                Available: null,
                Recipes: [],
            }));
    }

    let Mam = null;
    if (rm) {
        const unlockedTrees = (vals(rm, 'mUnlockedResearchTrees') ?? []).map((x) => clsOf(x?.pathName ?? x)).filter(Boolean);
        const ongoingList = vals(rm, 'mSavedOngoingResearch') ?? [];
        const firstOngoing = ongoingList[0]?.properties;
        const ongoingSch = clsOf(firstOngoing?.ResearchData?.value?.properties?.Schematic?.value?.pathName
            ?? firstOngoing?.ResearchData?.properties?.Schematic?.value?.pathName);
        const hardDrives = (vals(rm, 'mUnclaimedHardDriveData') ?? []).map((d) => ({
            Id: fin(d?.properties?.HardDriveID?.value),
            Choices: (d?.properties?.PendingRewards?.values ?? []).length,
            RerollsUsed: fin(d?.properties?.PendingRewardsRerollsExecuted?.value),
            Rewards: (d?.properties?.PendingRewards?.values ?? []).map((r) => ({ClassName: clsOf(r?.pathName ?? r)})),
        }));
        Mam = {
            Activated: val(rm, 'mIsActivated') === true,
            Ongoing: ongoingSch ? {
                Schematic: ongoingSch,
                Name: niceClass(ongoingSch),
                Tree: clsOf(firstOngoing?.ResearchData?.value?.properties?.InitiatingResearchTree?.value?.pathName),
                TimeLeftSeconds: null,
                DurationSeconds: null,
            } : null,
            CompletedUnclaimed: [],
            HardDrives: hardDrives,
            Trees: unlockedTrees.map((cls) => ({
                ClassName: cls,
                Name: treeName(cls),
                Unlocked: true,
                Status: 'Unlocked',
                Nodes: [],
            })),
        };
    }

    let Collectibles = null;
    if (scan) {
        const destroyed = vals(scan, 'mDestroyedPickups');
        const looted = vals(scan, 'mLootedDropPods');
        Collectibles = {
            Pickups: null,
            PickupsDestroyedTotal: Array.isArray(destroyed) ? destroyed.length : null,
            DropPods: Array.isArray(looted) ? {Total: 118, Looted: looted.length, Remaining: Math.max(0, 118 - looted.length)} : null,
        };
    }

    return {SpaceElevator, Hub, Mam, AlternateRecipes, Collectibles};
}

/** Realistic demo payload matching the approved version-8 mock-up (used only under --demo). */
export function demoProgression() {
    const raw = {
        SpaceElevator: {
            CurrentPhase: {Number: 3, Name: 'Main Body', LastTier: 6},
            TargetPhase: {Number: 3, Name: 'Main Body', LastTier: 6},
            Completed: false,
            Parts: [
                {ClassName: 'Desc_SpaceElevatorPart_2_C', Name: 'Versatile Framework', Needed: 2500, Delivered: 1840, Remaining: 660, Rate: 12},
                {ClassName: 'Desc_SpaceElevatorPart_5_C', Name: 'Modular Engine', Needed: 500, Delivered: 320, Remaining: 180, Rate: 2},
                {ClassName: 'Desc_SpaceElevatorPart_4_C', Name: 'Adaptive Control Unit', Needed: 100, Delivered: 100, Remaining: 0, Rate: 0},
            ],
        },
        Hub: {
            HighestTier: 6,
            ActiveMilestone: 'Schematic_6-2_C',
            ShipAtHub: true,
            ShipReturnSeconds: 0,
            Milestones: [
                {ClassName: 'Schematic_6-1_C', Name: 'Industrial Manufacturing', Tier: 6, State: 'Purchased', IsActive: false, Cost: [], Rewards: []},
                {
                    ClassName: 'Schematic_6-2_C', Name: 'Monorail Train Technology', Tier: 6, State: 'Available', IsActive: true,
                    Cost: [
                        {ClassName: 'Desc_Motor_C', Name: 'Motor', Needed: 250, PaidOff: 250, Remaining: 0, Rate: 0},
                        {ClassName: 'Desc_SteelPlateReinforced_C', Name: 'Encased Industrial Beam', Needed: 500, PaidOff: 500, Remaining: 0, Rate: 0},
                        {ClassName: 'Desc_SteelPlate_C', Name: 'Steel Beam', Needed: 1000, PaidOff: 640, Remaining: 360, Rate: 30},
                        {ClassName: 'Desc_SteelPipe_C', Name: 'Steel Pipe', Needed: 1000, PaidOff: 400, Remaining: 600, Rate: 20},
                    ],
                    Rewards: [
                        {Type: 'Recipe', Name: 'Electric Locomotive'},
                        {Type: 'Recipe', Name: 'Freight Car'},
                        {Type: 'Recipe', Name: 'Railway'},
                        {Type: 'Recipe', Name: 'Train Station'},
                        {Type: 'Recipe', Name: 'Freight Platform'},
                        {Type: 'Recipe', Name: 'Fluid Freight Platform'},
                        {Type: 'Recipe', Name: 'Empty Platform'},
                    ],
                },
                {ClassName: 'Schematic_6-3_C', Name: 'Railway Signalling', Tier: 6, State: 'Available', IsActive: false, Cost: [], Rewards: []},
                {ClassName: 'Schematic_6-4_C', Name: 'Pipeline Engineering Mk.2', Tier: 6, State: 'Purchased', IsActive: false, Cost: [], Rewards: []},
                {ClassName: 'Schematic_6-5_C', Name: 'FICSIT Blueprints Mk.2', Tier: 6, State: 'Available', IsActive: false, Cost: [], Rewards: []},
            ],
        },
        Mam: {
            Activated: true,
            Ongoing: {Schematic: 'HardDrive', Name: 'Hard drive', Tree: 'HardDrive', TimeLeftSeconds: 270, DurationSeconds: 600},
            CompletedUnclaimed: [],
            HardDrives: [],
            Trees: [
                {
                    ClassName: 'Research_AlienTech_C', Name: 'Alien Technology', Unlocked: true, Status: 'Started',
                    Nodes: [
                        {ClassName: 'n_sam', Name: 'SAM Analysis', State: 'Researched', Coordinates: {X: 0, Y: 3}, Parents: [], Cost: [{Name: 'SAM', Amount: 10, Have: 320}]},
                        {ClassName: 'n_rean', Name: 'SAM Reanimation', State: 'Researched', Coordinates: {X: 1, Y: 3}, Parents: ['n_sam'], Cost: [{Name: 'SAM', Amount: 20, Have: 320}]},
                        {ClassName: 'n_fluc', Name: 'SAM Fluctuator', State: 'Researched', Coordinates: {X: 2, Y: 3}, Parents: ['n_rean'], Cost: [{Name: 'Reanimated SAM', Amount: 10, Have: 24}, {Name: 'Steel Pipe', Amount: 100, Have: 900}, {Name: 'Wire', Amount: 200, Have: 2400}]},
                        {ClassName: 'n_merc', Name: 'Mercer Sphere Analysis', State: 'Researched', Coordinates: {X: 2, Y: 1}, Parents: [], Cost: [{Name: 'Mercer Sphere', Amount: 1, Have: 8}]},
                        {ClassName: 'n_som', Name: 'Somersloop Analysis', State: 'Available', Coordinates: {X: 2, Y: 4}, Parents: [], Cost: [{Name: 'Somersloop', Amount: 1, Have: 3}]},
                        {ClassName: 'n_depot', Name: 'Dimensional Depot', State: 'Researched', Coordinates: {X: 3, Y: 1}, Parents: ['n_merc', 'n_fluc'], Cost: [{Name: 'Mercer Sphere', Amount: 1, Have: 8}, {Name: 'SAM Fluctuator', Amount: 11, Have: 160}]},
                        {ClassName: 'n_man', Name: 'Manual Depot Uploader', State: 'Available', Coordinates: {X: 4, Y: 1}, Parents: ['n_depot'], Cost: [{Name: 'Mercer Sphere', Amount: 3, Have: 8}, {Name: 'Computer', Amount: 17, Have: 140}, {Name: 'SAM Fluctuator', Amount: 29, Have: 160}]},
                        {ClassName: 'n_u30', Name: 'Upload Upgrade: 30/min', State: 'Researched', Coordinates: {X: 4, Y: 2}, Parents: ['n_depot'], Cost: [{Name: 'Mercer Sphere', Amount: 3, Have: 8}, {Name: 'SAM Fluctuator', Amount: 47, Have: 160}]},
                        {ClassName: 'n_harv', Name: 'Alien Energy Harvesting', State: 'Locked', Coordinates: {X: 3, Y: 4}, Parents: ['n_som', 'n_fluc'], Cost: [{Name: 'SAM Fluctuator', Amount: 10, Have: 160}]},
                    ],
                },
                {ClassName: 'Research_AlienMegafauna_C', Name: 'Alien Megafauna', Unlocked: true, Status: 'Started', Nodes: []},
                {ClassName: 'Research_Caterium_C', Name: 'Caterium', Unlocked: true, Status: 'Started', Nodes: []},
                {ClassName: 'Research_Mycelia_C', Name: 'Mycelia', Unlocked: true, Status: 'Started', Nodes: []},
                {ClassName: 'Research_Nutrients_C', Name: 'Nutrients', Unlocked: true, Status: 'Started', Nodes: []},
                {ClassName: 'Research_PowerSlugs_C', Name: 'Power Slugs', Unlocked: true, Status: 'Started', Nodes: []},
                {ClassName: 'Research_Quartz_C', Name: 'Quartz', Unlocked: true, Status: 'Started', Nodes: []},
                {ClassName: 'Research_Sulfur_C', Name: 'Sulfur', Unlocked: true, Status: 'Started', Nodes: []},
            ],
        },
        AlternateRecipes: [
            {ClassName: 'Alt_CastScrew_C', Name: 'Cast Screw', Tier: 1, Unlocked: true, Available: true, Output: 'Screw'},
            {ClassName: 'Alt_IronWire_C', Name: 'Iron Wire', Tier: 1, Unlocked: true, Available: true, Output: 'Wire'},
            {ClassName: 'Alt_StitchedPlate_C', Name: 'Stitched Iron Plate', Tier: 2, Unlocked: true, Available: true, Output: 'Reinforced Iron Plate'},
            {ClassName: 'Alt_SolidSteel_C', Name: 'Solid Steel Ingot', Tier: 3, Unlocked: true, Available: true, Output: 'Steel Ingot'},
            {ClassName: 'Alt_FusedWire_C', Name: 'Fused Wire', Tier: 2, Unlocked: false, Available: true, Output: 'Wire'},
            {ClassName: 'Alt_SteelScrew_C', Name: 'Steel Screw', Tier: 3, Unlocked: true, Available: true, Output: 'Screw'},
            {ClassName: 'Alt_CoatedCable_C', Name: 'Coated Cable', Tier: 5, Unlocked: false, Available: true, Output: 'Cable'},
            {ClassName: 'Alt_QuickwireCable_C', Name: 'Quickwire Cable', Tier: 5, Unlocked: true, Available: true, Output: 'Cable'},
            {ClassName: 'Alt_WetConcrete_C', Name: 'Wet Concrete', Tier: 5, Unlocked: true, Available: true, Output: 'Concrete'},
            {ClassName: 'Alt_IronPipe_C', Name: 'Iron Pipe', Tier: 3, Unlocked: true, Available: true, Output: 'Steel Pipe'},
            {ClassName: 'Alt_SloppyAlumina_C', Name: 'Sloppy Alumina', Tier: 7, Unlocked: false, Available: false, Output: 'Alumina Solution'},
            {ClassName: 'Alt_PureAlum_C', Name: 'Pure Aluminum Ingot', Tier: 7, Unlocked: false, Available: false, Output: 'Aluminum Ingot'},
            {ClassName: 'Alt_NitroRocket_C', Name: 'Nitro Rocket Fuel', Tier: 8, Unlocked: false, Available: false, Output: 'Rocket Fuel'},
        ],
        Collectibles: {
            Pickups: [
                {ClassName: 'BP_WAT2_C', Total: 298, Remaining: 256, Collected: 42},
                {ClassName: 'BP_WAT1_C', Total: 106, Remaining: 95, Collected: 11},
                {ClassName: 'BP_Crystal_C', Total: 596, Remaining: 488, Collected: 108},
                {ClassName: 'BP_Crystal_mk2_C', Total: 389, Remaining: 335, Collected: 54},
                {ClassName: 'BP_Crystal_mk3_C', Total: 257, Remaining: 233, Collected: 24},
            ],
            DropPods: {Total: 118, Looted: 19, Remaining: 99},
        },
    };
    return shapeProgression(raw, {source: 'demo'});
}
