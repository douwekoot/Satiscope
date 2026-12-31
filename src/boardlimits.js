// What the shared Work board takes. Pure, so the page checks an edit against the same limits before it sends it.
// The Work data: one store per key (src/board.js).
export const BOARD_KEYS = ['sc-work-done', 'sc-work-extra', 'sc-work-projects', 'sc-work-user', 'sc-work-phases'];
export const MAX_VALUE_BYTES = 200000; // one store
export const MAX_BODY_BYTES = 262144; // one request
export const MAX_USER = 500;
export const MAX_PROJECTS = 100;
const MAX_STRING = 2000;
const MAX_DEPTH = 8; // nested objects or arrays, the top level counting as 1
const ARRAY_KEYS = new Set(['sc-work-user', 'sc-work-projects']);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const utf8 = new TextEncoder();
export const bytesOf = (value) => utf8.encode(JSON.stringify(value) ?? '').length;

// Strings (and object keys) at most MAX_STRING chars, containers nested at most MAX_DEPTH deep.
function shapeOk(v, depth) {
    if (typeof v === 'string') return v.length <= MAX_STRING;
    if (v === null || typeof v !== 'object') return true;
    if (depth > MAX_DEPTH) return false;
    if (Array.isArray(v)) return v.every((item) => shapeOk(item, depth + 1));
    return Object.keys(v).every((k) => k.length <= MAX_STRING && shapeOk(v[k], depth + 1));
}

export function valueOk(name, value) {
    if (JSON.stringify(value) === undefined || bytesOf(value) > MAX_VALUE_BYTES) return false;
    if (ARRAY_KEYS.has(name)) {
        if (!Array.isArray(value)) return false;
        if (value.length > (name === 'sc-work-user' ? MAX_USER : MAX_PROJECTS)) return false;
    } else if (!isPlainObject(value)) {
        return false;
    }
    return shapeOk(value, 1);
}
