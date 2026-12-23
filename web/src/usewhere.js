// Where one item is held, made, used and mined (GET /api/resources?where=, src/resources.js whereItem). null while loading
// and for a friend, whose link does not answer it.
import {useEffect, useState} from 'react';

/* Asks again when `tick` changes (the live data). */
export function useWhere(name, tick) {
    const [w, setW] = useState(null);
    useEffect(() => {
        if (!name) return undefined;
        let on = true;
        fetch(`/api/resources?where=${encodeURIComponent(name)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            .then((x) => on && setW(x));
        return () => {
            on = false;
        };
    }, [name, tick]);
    return w?.name === name ? w : null;
}
