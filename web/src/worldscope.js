// Which browser stores belong to a world. The owner world (the one all data from before worlds belongs to) keeps the
// original keys, so nothing is moved; every other world gets `<key>::<world>`. Pins, networks, categories and area
// icons were per world already (`sc-pins-<world>` and friends).
export const WORLD_KEYS = ['sc-work-done', 'sc-work-extra', 'sc-work-projects', 'sc-work-user', 'sc-work-phases',
    'sc-work-scope', 'sc-hidden', 'sc-doc-auto', 'sc-doc-seen', 'sc-factories', 'sc-map-view', 'sc-st-area', 'sc-simple-work', 'sc-res-area', 'sc-res-check', 'sc-res-where', 'sc-res-plans', 'sc-recap-seen', 'sc-flow-area', 'sc-rebuild'];
const NAMED = ['sc-pins-', 'sc-nets-', 'sc-nets-hidden-', 'sc-cats-', 'sc-cats-hidden-', 'sc-area-icons-'];
const BACKUP = 'sc-backup-pre-worlds';

let scope = ''; // the shown world when it is not the owner, else ''
let owner = null;

// A factory a friend shares with you is a world too, under the name `shared:<id>` (src/friendworld.js).
export const isShared = (world) => typeof world === 'string' && world.startsWith('shared:');

const scoped = (key, world) => (world ? `${key}::${encodeURIComponent(world)}` : key);
export const storeKey = (key) => (WORLD_KEYS.includes(key) ? scoped(key, scope) : key);
export const worldStoreKey = (key, world) => scoped(key, world && world !== owner ? world : '');

/* Called with every status, before the pages render with it. */
export function setWorldScope(world) {
    owner = world?.owner ?? null;
    scope = world?.shown && (isShared(world.shown) || (owner && world.shown !== owner)) ? world.shown : '';
    if (owner) backupOnce();
}

/* A friend's page: scoped by the world the host plays. While the host names none, the last one stays. */
export function setGuestScope(world) {
    owner = null;
    scope = world || scope;
}
export const worldScope = () => scope;

/* The name the per-world stores and the Work board of the world on screen go by. A friend's factory has one from the start,
   also before any of its data is here, so it never uses your own world's. */
export const worldKey = (status) => (isShared(status?.world?.shown) ? status.world.shown : status?.health?.world);

// One copy of everything these stores held before worlds, kept in this window's storage.
function backupOnce() {
    try {
        if (localStorage.getItem(BACKUP)) return;
        const keys = Object.keys(localStorage).filter((k) => WORLD_KEYS.includes(k) || NAMED.some((p) => k.startsWith(p)));
        localStorage.setItem(BACKUP, JSON.stringify({at: Date.now(), values: Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)]))}));
    } catch { /* storage full or blocked: the originals stay untouched anyway */
    }
}

/* How many tasks of your own and pins a world has. `onBoard`: the board's own count (null = it has none); tasks the
   board did not take are still in this window. */
export function worldCounts(world, onBoard = null) {
    const count = (key) => {
        try {
            const v = JSON.parse(localStorage.getItem(key));
            return Array.isArray(v) ? v.length : 0;
        } catch {
            return 0;
        }
    };
    const key = worldStoreKey('sc-work-user', world);
    let kept = false;
    try {
        kept = localStorage.getItem(`sc-board-kept:${key}`) != null;
    } catch { /* storage blocked */
    }
    return {
        tasks: kept ? count(key) : onBoard ?? count(key),
        pins: count(`sc-pins-${world}`) + (world === owner ? count('sc-pins-default') : 0),
    };
}

export function forgetWorldStores(world) {
    try {
        for (const k of WORLD_KEYS) {
            localStorage.removeItem(worldStoreKey(k, world));
            localStorage.removeItem(`sc-board-kept:${worldStoreKey(k, world)}`);
        }
        // Edits still waiting for this world's board (boardstore.js) go too.
        for (const k of Object.keys(localStorage)) {
            if (!k.startsWith('sc-board-unsent:')) continue;
            const e = JSON.parse(localStorage.getItem(k));
            if (e?.world === world || e?.token === `world:${world}`) localStorage.removeItem(k);
        }
        for (const p of NAMED) {
            localStorage.removeItem(`${p}${world}`);
            if (world === owner) localStorage.removeItem(`${p}default`);
        }
    } catch { /* ignore */
    }
}
