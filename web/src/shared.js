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
