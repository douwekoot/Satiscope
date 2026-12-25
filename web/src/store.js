// useState that remembers its value in localStorage (the Work page's projects, tasks and check-offs).
// Every hook that uses the same key follows the others, so the Doctor, Work and Dashboard agree on shared state
// (check-offs, hidden problems) without a reload.
import {useEffect, useRef, useState} from 'react';
import {storeKey} from './worldscope.js';
import {BOARD_KEYS, boardActive, boardGet, boardSet, onBoard} from './boardstore.js';

const listeners = new Set();
const read = (key, init) => {
    try {
        const x = JSON.parse(localStorage.getItem(key));
        return x == null ? init : x;
    } catch {
        return init;
    }
};

let onFail = () => {};
/** `fn(text)` tells the user that something could not be kept in this browser. */
export const onStoreFail = (fn) => {
    onFail = fn;
};
const failed = new Set(); // keys whose last write failed: said once, until one works again

/** Keep a value in the browser. A full or blocked storage is reported, not swallowed. */
export function saveLocal(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        failed.delete(key);
    } catch {
        if (failed.has(key)) return;
        failed.add(key);
        onFail('This could not be saved in the browser.');
    }
}

/** What a store holds right now, for an Undo that comes after the page has moved on. */
export const readStore = (name, init) => read(storeKey(name), init);

export function useStore(name, init) {
    const key = storeKey(name); // some stores are kept per world (worldscope.js)
    const onBoardKey = BOARD_KEYS.includes(name); // the Work data: on the host's board while the companion has one (boardstore.js)
    const now = () => (onBoardKey && boardActive() ? boardGet(name) ?? init : read(key, init));
    // The value is held with the key it belongs to: a key that changes (per-world stores such as sc-nets-<world>, where
    // the world name arrives after the first render) reads the new key at once instead of keeping the old key's value.
    const [state, setState] = useState(() => ({key, v: now()}));
    let v = state.v;
    if (state.key !== key) {
        v = now();
        setState({key, v});
    }
    const setV = (n) => setState({key, v: n});
    const me = useRef({});
    useEffect(() => {
        const f = (k, src, n) => {
            if (k === key && src !== me.current) setState({key, v: n});
        };
        listeners.add(f);
        // Another window of the app (the minimap overlay) changed the same key: follow it.
        const onStorage = (e) => {
            if (e.key !== key || e.storageArea !== localStorage) return;
            try {
                setState({key, v: e.newValue == null ? init : JSON.parse(e.newValue)});
            } catch { /* ignore */
            }
        };
        window.addEventListener('storage', onStorage);
        const offBoard = onBoardKey ? onBoard(() => setState({key, v: now()})) : null;
        return () => {
            offBoard?.();
            listeners.delete(f);
            window.removeEventListener('storage', onStorage);
        };
    }, [key]);
    return [v, (n) => {
        setV(n);
        if (onBoardKey && boardActive()) {
            if (!boardSet(name, n)) return;
        } else {
            saveLocal(key, n);
        }
        listeners.forEach((f) => f(key, me.current, n));
    }];
}
