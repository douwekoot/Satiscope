// Inventory page data shaping (mod `getPlayer` + `getCentralStorage`, and save fallback).
// Private to the host: never exposed on the share port (src/share.js).
import {stacksOf} from './savefacts.js';

const SHORT_PREFIX = /^Persistent_Level:PersistentLevel\./;
const clsOf = (raw) => {
    if (!raw) return null;
    const s = String(raw).replace(SHORT_PREFIX, '');
    const i = s.lastIndexOf('.');
    return (i >= 0 ? s.slice(i + 1) : s).replace(/['"]/g, '') || null;
};
const niceClass = (cls) => {
    if (!cls) return null;
    return String(cls)
        .replace(/^(Desc_|BP_|Char_)/, '')
        .replace(/_C$/, '')
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .trim() || null;
};
const fin = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
};
const val = (o, k) => o?.properties?.[k]?.value;
const vals = (o, k) => o?.properties?.[k]?.values;

const equipEntry = (raw) => {
    if (!raw) return null;
    if (typeof raw === 'string') return {className: raw, name: niceClass(raw)};
    const className = raw.ClassName ?? raw.className ?? null;
    const name = raw.Name ?? raw.name ?? niceClass(className);
    return className || name ? {className, name} : null;
};

/**
 * Normalize mod (`getPlayer`, `getCentralStorage`) or save-extracted inventory into one shape for
 * GET /api/inventory and web/src/pages/Inventory.jsx.
 */
export function shapeInventory(rawPlayers, rawDepot, {source = 'mod', lastSeen = null, saveTime = null, book = null} = {}) {
    // A save only holds class names and, for fluids, litres: the game's Docs file (RecipeBook) has the rest.
    const fromSave = source === 'save' && book;
    const nameOf = (cls, fallback) => (fromSave ? book.itemName(cls) : null) ?? fallback;
    const amountOf = (cls, n) => (fromSave && cls && n ? book.amount(cls, n) : n);
    const equip = (raw) => {
        const e = equipEntry(raw);
        return e && {...e, name: nameOf(e.className, e.name)};
    };
    const players = (Array.isArray(rawPlayers) ? rawPlayers : []).map((p, idx) => {
        const name = p.Name ?? p.name ?? `Player ${idx + 1}`;
        const rawSlots = Array.isArray(p.Slots ?? p.slots) ? (p.Slots ?? p.slots) : null;
        let slots;
        if (rawSlots) {
            slots = rawSlots.map((s, i) => {
                const className = s.ClassName ?? s.className ?? null;
                const amount = amountOf(className, fin(s.Amount ?? s.amount) ?? 0);
                const sName = amount > 0 ? nameOf(className, s.Name ?? s.name ?? niceClass(className)) : null;
                return {
                    index: fin(s.Index ?? s.index) ?? i,
                    className: amount > 0 ? className : null,
                    name: sName,
                    amount,
                    maxAmount: fin(s.MaxAmount ?? s.maxAmount) ?? (fromSave && amount > 0 ? book.stackSize(className) : null),
                };
            });
        } else {
            const inv = Array.isArray(p.Inventory ?? p.inventory) ? (p.Inventory ?? p.inventory) : [];
            slots = inv.map((s, i) => ({
                index: i,
                className: s.ClassName ?? s.className ?? null,
                name: s.Name ?? s.name ?? niceClass(s.ClassName ?? s.className),
                amount: fin(s.Amount ?? s.amount) ?? 0,
                maxAmount: fin(s.MaxAmount ?? s.maxAmount),
            }));
        }
        const slotsTotal = fin(p.SlotsTotal ?? p.slotsTotal) ?? slots.length;
        const slotsUsed = fin(p.SlotsUsed ?? p.slotsUsed) ?? slots.filter((s) => s.amount > 0).length;
        const eq = p.Equipment ?? p.equipment ?? {};
        const lsRaw = lastSeen instanceof Map ? lastSeen.get(name) : lastSeen?.[name];
        const lastSeenMs = fin(lsRaw?.lastSeen ?? lsRaw);
        return {
            id: p.ID ?? p.id ?? `player-${idx}`,
            name,
            online: source === 'save' ? null : (typeof (p.Online ?? p.online) === 'boolean' ? (p.Online ?? p.online) : null),
            lastSeenMs,
            slotsTotal,
            slotsUsed,
            slotsFree: Math.max(0, slotsTotal - slotsUsed),
            slots,
            equipment: {
                hands: equip(eq.Hands ?? eq.hands),
                body: equip(eq.Body ?? eq.body),
                head: equip(eq.Head ?? eq.head),
                legs: equip(eq.Legs ?? eq.legs),
                back: equip(eq.Back ?? eq.back),
            },
        };
    });

    let depot = null;
    if (rawDepot && typeof rawDepot === 'object') {
        const stacks = fin(rawDepot.Stacks);
        const items = (Array.isArray(rawDepot.Items ?? rawDepot.items) ? (rawDepot.Items ?? rawDepot.items) : []).map((it) => {
            const className = it.ClassName ?? it.className ?? null;
            return {
                className,
                name: nameOf(className, it.Name ?? it.name ?? niceClass(className) ?? 'Unknown item'),
                amount: amountOf(className, fin(it.Amount ?? it.amount) ?? 0),
                // A save has no limit per item: it is the item's stack size times the stacks researched.
                limit: fin(it.Limit ?? it.limit) ?? (fromSave && stacks ? (book.stackSize(className) ?? 0) * stacks || null : null),
                uploadRate: source === 'save' ? null : (fin(it.UploadRate ?? it.uploadRate) ?? 0),
            };
        }).filter((it) => it.amount > 0 || it.uploadRate > 0); // game and save keep a row for everything ever stored
        depot = {
            researched: typeof (rawDepot.Researched ?? rawDepot.researched) === 'boolean'
                ? (rawDepot.Researched ?? rawDepot.researched)
                : null,
            built: typeof (rawDepot.Built ?? rawDepot.built) === 'boolean'
                ? (rawDepot.Built ?? rawDepot.built)
                : null,
            items,
        };
    }

    return {source, saveTime: saveTime ?? null, players, depot};
}

/** Extract player inventories, equipment, and Dimensional Depot items from parsed save objects. */
export function inventoryFromSaveObjects(objects, book = null) {
    if (!Array.isArray(objects)) return null;
    const byName = new Map();
    for (const o of objects) {
        if (o?.instanceName && /FGInventoryComponent/i.test(o.typePath ?? '')) {
            byName.set(o.instanceName, o);
        }
    }
    const readStackItem = (refPath) => {
        const inv = byName.get(refPath);
        if (!inv) return null;
        const stacks = stacksOf(inv);
        const active = stacks[fin(val(inv, 'mActiveEquipmentIndex')) ?? 0];
        const first = active?.item ? active : stacks.find((s) => s.item && s.n > 0);
        if (!first) return null;
        return {ClassName: first.item, Name: book?.itemName?.(first.item) ?? niceClass(first.item)};
    };

    const players = [];
    for (const o of objects) {
        if (!/^Char_Player/i.test(clsOf(o?.typePath) ?? '')) continue;
        const id = String(o.instanceName ?? '').replace(SHORT_PREFIX, '');
        const rawName = val(o, 'mCachedPlayerName');
        const name = (typeof rawName === 'string' && rawName.trim()) ? rawName.trim() : `Player ${players.length + 1}`;
        const invObj = byName.get(val(o, 'mInventory')?.pathName);
        const rawStacks = invObj ? stacksOf(invObj) : [];
        const Slots = rawStacks.map((s, index) => {
            const amount = s.item ? (book?.amount ? book.amount(s.item, s.n) : s.n) : 0;
            return {
                Index: index,
                ClassName: s.item,
                Name: s.item ? (book?.itemName?.(s.item) ?? niceClass(s.item)) : null,
                Amount: amount,
                MaxAmount: s.item ? (book?.stackSize?.(s.item) ?? null) : null,
            };
        });
        players.push({
            ID: id,
            Name: name,
            Online: null,
            SlotsTotal: Slots.length,
            SlotsUsed: Slots.filter((s) => s.Amount > 0).length,
            Slots,
            Equipment: {
                Hands: readStackItem(val(o, 'mArmsEquipmentSlot')?.pathName),
                Body: readStackItem(val(o, 'mBodyEquipmentSlot')?.pathName),
                Head: readStackItem(val(o, 'mHeadEquipmentSlot')?.pathName),
                Legs: readStackItem(val(o, 'mLegsEquipmentSlot')?.pathName),
                Back: readStackItem(val(o, 'mBackEquipmentSlot')?.pathName),
            },
        });
    }

    const cs = objects.find((o) => clsOf(o?.typePath) === 'FGCentralStorageSubsystem');
    const sm = objects.find((o) => /^(FG|BP_)SchematicManager(_C)?$/.test(clsOf(o?.typePath) ?? ''));
    let depot = null;
    if (cs || sm) {
        const stored = vals(cs, 'mStoredItems') ?? [];
        const Items = stored.map((entry) => {
            const p = entry?.properties ?? entry;
            const cls = clsOf(p?.ItemClass?.value?.pathName ?? p?.ItemClass?.pathName);
            const rawAmt = fin(p?.amount?.value ?? p?.amount ?? p?.Amount?.value ?? p?.Amount) ?? 0;
            return {
                ClassName: cls,
                Name: book?.itemName?.(cls) ?? niceClass(cls) ?? 'Unknown item',
                Amount: cls && book?.amount ? book.amount(cls, rawAmt) : rawAmt,
                Limit: null,
                UploadRate: null,
            };
        }).filter((x) => x.ClassName);
        const purchased = (vals(sm, 'mPurchasedSchematics') ?? []).map((x) => clsOf(x?.pathName ?? x) ?? '');
        const researched = sm ? purchased.some((c) => /CentralStorage|Depot/i.test(c)) || Items.length > 0 : (Items.length > 0 ? true : null);
        // One stack per item, plus one for each Depot expansion researched.
        const stacks = sm ? 1 + purchased.filter((c) => /CentralStackExpansion/i.test(c)).length : null;
        depot = {Researched: researched, Built: Items.length > 0 ? true : null, Stacks: stacks, Items};
    }

    if (!players.length && !depot) return null;
    return {players, depot};
}

/** Realistic demo inventory matching the approved mock-up (used only under --demo). */
export function demoInventory() {
    const slot = (name, amount) => ({Name: name, Amount: amount});
    const pad = (list, total = 45) => Array.from({length: total}, (_, i) => (
        list[i] ? {Index: i, ClassName: `Desc_${list[i].Name.replace(/\s+/g, '')}_C`, Name: list[i].Name, Amount: list[i].Amount}
            : {Index: i, ClassName: null, Name: null, Amount: 0}
    ));
    const p1 = [
        slot('Concrete', 500), slot('Concrete', 500), slot('Concrete', 450),
        slot('Iron Plate', 200), slot('Iron Plate', 200), slot('Iron Plate', 200),
        slot('Iron Rod', 200), slot('Iron Rod', 200), slot('Iron Rod', 20),
        slot('Steel Pipe', 200), slot('Steel Pipe', 200), slot('Steel Beam', 200),
        slot('Steel Beam', 60), slot('Wire', 500), slot('Cable', 200),
        slot('Copper Sheet', 200), slot('Copper Sheet', 180), slot('Plastic', 180),
        slot('Rubber', 200), slot('Rubber', 20), slot('Computer', 45),
        slot('Modular Frame', 32), slot('Motor', 50), slot('Encased Industrial Beam', 280),
        slot('Nobelisk', 40), slot('Packaged Fuel', 90), slot('Gas Filter', 14),
        slot('Quickwire', 100), slot('Quartz Crystal', 20),
    ];
    const p2 = [slot('Concrete', 500), slot('Iron Plate', 200), slot('Computer', 12), slot('Cable', 150)];
    const p3 = [slot('Steel Beam', 100), slot('Wire', 500), slot('Copper Sheet', 80)];
    const p4 = [slot('Iron Rod', 120), slot('Plastic', 90)];
    const now = Date.now();
    return shapeInventory(
        [
            {ID: 'demo-p1', Name: 'Player 1', Online: true, SlotsTotal: 45, SlotsUsed: p1.length, Slots: pad(p1), Equipment: {Hands: 'Xeno-Basher', Body: 'Blade Runners', Head: 'Gas Mask', Legs: 'Jetpack'}},
            {ID: 'demo-p2', Name: 'Player 2', Online: true, SlotsTotal: 45, SlotsUsed: p2.length, Slots: pad(p2), Equipment: {Hands: 'Rifle', Body: null, Head: null, Legs: 'Blade Runners'}},
            {ID: 'demo-p3', Name: 'Player 3', Online: false, SlotsTotal: 45, SlotsUsed: p3.length, Slots: pad(p3), Equipment: {Hands: null, Body: null, Head: null, Legs: null}},
            {ID: 'demo-p4', Name: 'Player 4', Online: true, SlotsTotal: 45, SlotsUsed: p4.length, Slots: pad(p4), Equipment: {Hands: null, Body: null, Head: null, Legs: null}},
        ],
        {
            Researched: true,
            Built: true,
            Items: [
                {ClassName: 'Desc_Computer_C', Name: 'Computer', Amount: 92, Limit: 150, UploadRate: 15},
                {ClassName: 'Desc_CopperSheet_C', Name: 'Copper Sheet', Amount: 310, Limit: 600, UploadRate: 60},
                {ClassName: 'Desc_IronPlate_C', Name: 'Iron Plate', Amount: 480, Limit: 600, UploadRate: 60},
                {ClassName: 'Desc_ModularFrameHeavy_C', Name: 'Heavy Modular Frame', Amount: 140, Limit: 150, UploadRate: 0},
                {ClassName: 'Desc_Cement_C', Name: 'Concrete', Amount: 1500, Limit: 1500, UploadRate: 0},
                {ClassName: 'Desc_SteelPipe_C', Name: 'Steel Pipe', Amount: 600, Limit: 600, UploadRate: 0},
            ],
        },
        {source: 'demo', lastSeen: {'Player 3': now - 2 * 3600 * 1000}},
    );
}
