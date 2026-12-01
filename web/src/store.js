// useState that remembers its value in localStorage (the Work page's projects, tasks and check-offs).
// Every hook that uses the same key follows the others, so the Doctor, Work and Dashboard agree on shared state
// (check-offs, hidden problems) without a reload.
import {useEffect, useRef, useState} from 'react';

const listeners = new Set();
const read = (key, init) => {
    try {
        const x = JSON.parse(localStorage.getItem(key));
        return x == null ? init : x;
    } catch {
        return init;
    }
};

export function useStore(key, init) {
    const [v, setV] = useState(() => read(key, init));
    const me = useRef({});
    useEffect(() => {
        const f = (k, src, n) => {
            if (k === key && src !== me.current) setV(n);
        };
        listeners.add(f);
        return () => listeners.delete(f);
    }, [key]);
    return [v, (n) => {
        setV(n);
        try {
            localStorage.setItem(key, JSON.stringify(n));
        } catch { /* ignore */
        }
        listeners.forEach((f) => f(key, me.current, n));
    }];
}
