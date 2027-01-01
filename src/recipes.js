// Recipe book: what a recipe makes and uses per minute, and the game's names for items and buildings.
// Read at runtime from the installed game's own docs file (CommunityResources/Docs/en-US.json, UTF-16), so no game
// data is kept in the repo. Recipes the docs do not list (mods) can be learned from live FRM data: FRM reports each
// running machine's full-speed rates at its clock, which divided by the clock gives the recipe's 100% rates.
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {findGameDirs} from './deps.js';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
// Stack sizes by the docs' enum; fluids in m³ (50 m³ per slot), the way FRM reports them.
const STACK = {SS_ONE: 1, SS_SMALL: 50, SS_MEDIUM: 100, SS_BIG: 200, SS_HUGE: 500, SS_FLUID: 50};
const clsOf = (p) => String(p ?? '').split('.').pop().replace(/['"]/g, '');

/** `((ItemClass="...Desc_OreIron.Desc_OreIron_C'",Amount=1),(...))` -> [['Desc_OreIron_C', 1], ...] */
export function parseItemList(s) {
    const out = [];
    for (const m of String(s ?? '').matchAll(/ItemClass="?([^,)]+?)"?,\s*Amount=([\d.]+)/g)) out.push([clsOf(m[1]), num(m[2])]);
    return out;
}

export class RecipeBook {
    constructor() {
        this.recipes = new Map(); // class -> { name, out: [[itemClass, perMin]], in: [...] } at 100% clock
        this.items = new Map(); // item class -> { name, fluid, stack, energy, points (AWESOME Sink), raw }
        this.buildings = new Map(); // building class -> { name, mw }
        this.extractors = new Map(); // building class -> { perMin } on a normal node at 100% (purity unknown)
        this.generators = new Map(); // generator class -> { mw, water }: water litres per MJ (coal, nuclear)
        this.extractorRates = new Map(); // extractor id -> { item, perMin } at 100%, learned from live data
        this.schematics = new Map(); // schematic class -> { name, tier, type, cost: [[itemClass, amount]], unlocks: [recipeClass] }
        this.recipeNames = new Map(); // every recipe class -> name, building recipes included
        this.learned = new Map(); // recipe display name -> { out: [[itemName, perMin]], in: [...] } at 100% clock
        this.source = null; // the docs file read, or null
    }

    /** Fill from the parsed docs JSON (an array of { NativeClass, Classes }). */
    loadDocs(docs, source = null) {
        const fluid = (f) => /RF_LIQUID|RF_GAS/.test(String(f));
        for (const group of Array.isArray(docs) ? docs : []) {
            const nc = String(group?.NativeClass ?? '');
            for (const c of group?.Classes ?? []) {
                // Items: every class with a stack size (parts, resources, ammo, equipment), whatever its native class.
                if (c.mStackSize && c.mDisplayName && !/^(Recipe_|Build_)/.test(c.ClassName)) {
                    this.items.set(c.ClassName, {name: c.mDisplayName, fluid: fluid(c.mForm), stack: STACK[c.mStackSize] ?? null, energy: num(c.mEnergyValue), points: num(c.mResourceSinkPoints), raw: /FGResourceDescriptor'/.test(nc)});
                }
                if (/FGSchematic'/.test(nc) && c.ClassName && c.mDisplayName) {
                    const unlocks = (Array.isArray(c.mUnlocks) ? c.mUnlocks : []).flatMap((u) => String(u?.mRecipes ?? '').match(/Recipe_[\w-]+?_C(?=\W|$)/g) ?? []);
                    this.schematics.set(c.ClassName, {name: c.mDisplayName, tier: num(c.mTechTier), type: c.mType ?? null, cost: parseItemList(c.mCost), unlocks: [...new Set(unlocks)]});
                }
                if (/FGRecipe'/.test(nc) && c.ClassName) {
                    if (c.mDisplayName) this.recipeNames.set(c.ClassName, c.mDisplayName);
                    const s = num(c.mManufactoringDuration);
                    if (s <= 0) continue;
                    const per = ([cls, n]) => [cls, (n * 60) / s];
                    this.recipes.set(c.ClassName, {
                        name: c.mDisplayName,
                        // The building it is made in; hand recipes (workbench, workshop) have none.
                        madeIn: (String(c.mProducedIn ?? '').match(/Build_\w+?_C(?=\W|$)/g) ?? []).find((b) => !/Workshop|WorkBench|BuildGun/i.test(b)) ?? null,
                        out: parseItemList(c.mProduct).map(per),
                        in: parseItemList(c.mIngredients).map(per),
                    });
                }
                if (/FGBuildable/.test(nc) && /^Build_/.test(c.ClassName ?? '') && c.mDisplayName) {
                    this.buildings.set(c.ClassName, {name: c.mDisplayName, mw: num(c.mPowerConsumption) || num(c.mPowerProduction)});
                }
                if (/FGBuildableGenerator/.test(nc) && /^Build_/.test(c.ClassName ?? '')) {
                    this.generators.set(c.ClassName, {mw: num(c.mPowerProduction), water: num(c.mSupplementalToPowerRatio)});
                }
                if (/FGBuildableResourceExtractor'|FGBuildableWaterPump'|FGBuildableFrackingExtractor'/.test(nc) && num(c.mExtractCycleTime) > 0) {
                    this.extractors.set(c.ClassName, {perMin: (num(c.mItemsPerCycle) * 60) / num(c.mExtractCycleTime)});
                }
            }
        }
        // Two items the Docs file names only in costs and unlocks. Without them a save calls the coupon by its class name
        // and neither gets an icon.
        if (this.items.size) {
            for (const [cls, name, stack] of [['Desc_HardDrive_C', 'Hard Drive', STACK.SS_MEDIUM], ['Desc_ResourceSinkCoupon_C', 'FICSIT Coupon', STACK.SS_HUGE]]) {
                if (!this.items.has(cls)) this.items.set(cls, {name, fluid: false, stack, energy: 0, points: 0, raw: false});
            }
        }
        this.source = source;
        return this;
    }

    /** Learn 100% rates from FRM getFactory data (machines the docs do not cover, such as modded recipes). */
    learn(factories) {
        for (const m of Array.isArray(factories) ? factories : []) {
            const clock = num(m?.ManuSpeed) / 100;
            if (!m?.Recipe || clock <= 0) continue;
            const rates = (list, key) => (Array.isArray(list) ? list : []).filter((p) => p?.Name).map((p) => [p.Name, num(p[key]) / clock]);
            this.learned.set(m.Recipe, {out: rates(m.production, 'MaxProd'), in: rates(m.ingredients, 'MaxConsumed')});
        }
        return this;
    }

    /** Every recipe a building makes, rates at 100%: the Rebuild page's Add line. */
    machineRecipes() {
        const out = [];
        for (const [cls, r] of this.recipes) {
            const building = this.buildings.get(r.madeIn);
            if (!building) continue;
            const {name, in: inp, out: made} = this.rates(cls);
            out.push({recipe: name, building: building.name, mw: building.mw || null, in: inp, out: made});
        }
        return out;
    }

    schematic(cls) {
        return this.schematics.get(cls) ?? null;
    }

    stackSize(cls) {
        return this.items.get(cls)?.stack ?? null;
    }

    /**
     * Learn from the companion's own live layers (the last known state): recipe rates by display name, and each
     * extractor's 100% rate by id, since the save does not say how pure a node is.
     */
    learnLayers(live) {
        for (const f of live?.factories ?? []) {
            const clock = num(f.speed) / 100;
            if (!f.recipe || clock <= 0 || !f.rates || this.learned.has(f.recipe)) continue;
            const per = (l) => (Array.isArray(l) ? l : []).map(([n, v]) => [n, num(v) / clock]);
            this.learned.set(f.recipe, {out: per(f.rates.out), in: per(f.rates.in)});
        }
        for (const e of live?.extractors ?? []) {
            const clock = num(e.speed) / 100;
            const item = e.outputs?.[0];
            if (e.id && item && clock > 0 && num(e.maxRate) > 0) this.extractorRates.set(e.id, {item, perMin: num(e.maxRate) / clock});
        }
        return this;
    }

    /**
     * What a generator burns per minute at full power: [[name, perMin]] for its fuel and any water, or [] when unknown.
     * Fuel: MW × 60 / the fuel's energy (MJ per item, or per litre for fluids); water: MW × 60 × the ratio, in litres.
     */
    burn(genCls, fuelCls) {
        const g = this.generators.get(genCls);
        const fuel = this.items.get(fuelCls);
        if (!g || !(g.mw > 0)) return [];
        const out = [];
        if (fuel?.energy > 0) out.push([fuel.name, this.amount(fuelCls, (g.mw * 60) / fuel.energy)]);
        if (g.water > 0) out.push([this.itemName('Desc_Water_C') ?? 'Water', this.amount('Desc_Water_C', g.mw * 60 * g.water)]);
        return out;
    }

    /** Raw resources (ores, oil, water, ...) by display name: only extractors make them. */
    isRaw(name) {
        for (const i of this.items.values()) if (i.name === name) return !!i.raw;
        return false;
    }

    /** Whether a display name is a liquid or gas. Null when the docs were not read. */
    isFluid(name) {
        if (!this.items.size) return null;
        for (const i of this.items.values()) if (i.name === name) return i.fluid;
        return false;
    }

    itemName(cls) {
        return this.items.get(cls)?.name ?? null;
    }

    /** Display amount: fluids are kept in litres in the docs and saves, shown in m³ like FRM. */
    amount(cls, n) {
        return this.items.get(cls)?.fluid ? n / 1000 : n;
    }

    /**
     * Full-speed rates per minute at `clock` (1 = 100%), with item display names:
     * { name, out: [[name, perMin]], in: [...] }, or null when the recipe is unknown.
     */
    rates(recipeCls, clock = 1) {
        const r = this.recipes.get(recipeCls);
        if (r) {
            const conv = ([cls, n]) => [this.itemName(cls) ?? cls, this.amount(cls, n) * clock];
            return {name: r.name, out: r.out.map(conv), in: r.in.map(conv)};
        }
        // Not in the docs: maybe FRM showed it running before (learned by display name).
        for (const [name, l] of this.learned) {
            if (recipeName(recipeCls) === name) return {name, out: l.out.map(([n, v]) => [n, v * clock]), in: l.in.map(([n, v]) => [n, v * clock])};
        }
        return null;
    }
}

/** Readable recipe name from its class when the docs do not know it: Recipe_Alternate_IngotIron_C -> "Alternate: Ingot Iron". */
export function recipeName(cls) {
    return cls ? String(cls).replace(/^Recipe_(Alternate_)?/, (_, alt) => (alt ? 'Alternate: ' : '')).replace(/_C$/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2') : null;
}

/** Recipe book from one docs file. UTF-16 LE with a byte order mark in current builds; older builds wrote UTF-8. */
export async function readRecipeBook(file) {
    const buf = await readFile(file);
    const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le').slice(1) : buf.toString('utf8').replace(/^\uFEFF/, '');
    return new RecipeBook().loadDocs(JSON.parse(text), file);
}

/** The installed game's docs file, or an empty book. Looks in every Steam and Epic install src/deps.js finds. */
export async function loadRecipeBook({gameDirs = findGameDirs(), lang = 'en-US'} = {}) {
    for (const dir of gameDirs) {
        try {
            return await readRecipeBook(path.join(dir, 'CommunityResources', 'Docs', `${lang}.json`));
        } catch { /* next install */
        }
    }
    return new RecipeBook();
}
