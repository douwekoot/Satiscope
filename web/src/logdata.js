// The ranges and loading shared by the Timeline page and Transport > Analytics (recorded history, host only).
import {useEffect, useState} from 'react';

export const DAY = 86400000;
export const LOG_RANGES = [{value: 'session', label: 'Last session'}, {value: '7', label: '7 days'}, {value: '30', label: '30 days'}];
const POLL_MS = 30000;
const SLOW_MS = 300000; // long ranges read a lot and change little

const read = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'History could not be read');
    return r.json();
};

/** load(from, to, read, sessions) for the picked range, again every 30 s (5 min for 30 days and All): { data, error }. */
export function useLog(range, load) {
    const [got, setGot] = useState({data: null, error: null});
    useEffect(() => {
        let live = true;
        setGot({data: null, error: null});
        const run = async () => {
            try {
                const to = Date.now();
                let from = to - Number(range) * DAY;
                let sessions = null; // read once: load gets them when the range already needed them
                if (range === 'session') from = (await read('/api/history/sessions?limit=1')).sessions[0]?.startT ?? to - DAY;
                // All: from the first sample of this world that is still kept (Settings > History).
                if (range === 'all') from = (sessions = (await read('/api/history/sessions?limit=1000')).sessions).at(-1)?.startT ?? to - DAY;
                const data = await load(from, to, read, sessions);
                if (live) setGot({data, error: null});
            } catch (e) {
                if (live) setGot((g) => ({data: g.data, error: g.data ? null : e.message}));
            }
        };
        run();
        const timer = setInterval(() => document.hidden || run(), range === '30' || range === 'all' ? SLOW_MS : POLL_MS);
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
    return got;
}
