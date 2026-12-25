// Constants that Simple mode and workdata.js share with the Map and Work pages. They live here so that the two pages
// can load as their own chunks (App.jsx lazy-loads every page except the Dashboard).

export const LAYERS0 = ['machines', 'generators', 'extractors', 'storage', 'belts', 'pipes', 'hypertubes', 'rails', 'trains', 'vehicles', 'stations', 'nodes', 'areaboxes', 'areas', 'grid', 'players', 'pins', 'drawings'];

// "own" is the phase of your tasks that sit in no phase.
export const PHASE_LABEL = {
    own: 'No phase',
    power: 'Power circuits',
    floors: 'Clear floors and storage',
    stock: 'Outposts',
    local: 'Local parts',
    ore: 'Miners',
    fix: 'Fix factories'
};
export const PHASE_ORDER = ['own', 'fix', 'power', 'floors', 'stock', 'local', 'ore'];

export const headOf = (text) => text.split(/[:.;]/)[0].trim() || text;

/** The plugin id of the open plugin page (#/plugin?show=<id>). */
export const pluginIdOfHash = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('show');

/* "2 h 14 min", "14 min"; a dash when there is nothing to show. */
export function duration(ms) {
    if (ms == null) return '–';
    const min = Math.floor(ms / 60000);
    return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

export const when = (t) => (t ? new Date(t).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : '–');

/* What a train is doing. One you drive by hand and left outside a station is parked, like one read from a save. */
export const trainState = (t) => (t.derailed ? 'derailed' : t.saved ? 'saved' : t.speed > 0 ? 'moving' : t.docked ? 'docked' : t.manual ? 'saved' : 'stopped');

/* Everything a container holds, one entry per item, most first. `stock` has one entry per stack. */
export function itemsHeld(stock) {
    const sum = new Map();
    for (const [item, n] of stock || []) sum.set(item, (sum.get(item) ?? 0) + n);
    return [...sum].map(([item, n]) => ({item, n})).sort((a, b) => b.n - a.n);
}

/* A page's own file could not be loaded: replaced by an update, or the companion is away. Only a reload gets it. */
export const isLoadError = (e) => /dynamically imported module|importing a module script failed|unable to preload css/i.test(String(e?.message ?? e));

/* A pressed key combination as "Ctrl+Alt+M", or null. The key's place on the keyboard (`code`) helps where Shift or
   Alt makes it type another character. */
export function hotkeyOf(e) {
    const ok = (k) => /^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4]))$/.test(k);
    const k = [e.key.length === 1 ? e.key.toUpperCase() : e.key, String(e.code ?? '').replace(/^(Key|Digit)/, '')].find(ok);
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    return k && mods.length ? [...mods, k].join('+') : null;
}

/* Time to the next AWESOME Sink coupon (Sink page and the Dashboard figure). */
export function eta(min) {
    if (min == null) return '—';
    if (min < 1) return 'under 1 min';
    return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`;
}
