// The ranges and loading shared by the Timeline page and Transport > Analytics (recorded history, host only).
import {useEffect, useState} from 'react';

export const DAY = 86400000;
export const LOG_RANGES = [{value: 'session', label: 'Last session'}, {value: '7', label: '7 days'}, {value: '30', label: '30 days'}];
const POLL_MS = 30000;

const read = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'History could not be read');
    return r.json();
};

/** load(from, to, read) for the picked range, again every 30 s: { data, error }. */
export function useLog(range, load) {
    const [got, setGot] = useState({data: null, error: null});
    useEffect(() => {
        let live = true;
        setGot({data: null, error: null});
        const run = async () => {
            try {
                const to = Date.now();
                let from = to - Number(range) * DAY;
                if (range === 'session') from = (await read('/api/history/sessions?limit=1')).sessions[0]?.startT ?? to - DAY;
                // All: from the first sample of this world that is still kept (Settings > History).
                if (range === 'all') from = (await read('/api/history/sessions?limit=1000')).sessions.at(-1)?.startT ?? to - DAY;
                const data = await load(from, to, read);
                if (live) setGot({data, error: null});
            } catch (e) {
                if (live) setGot((g) => ({data: g.data, error: g.data ? null : e.message}));
            }
        };
        run();
        const timer = setInterval(() => document.hidden || run(), POLL_MS);
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [range]); // eslint-disable-line react-hooks/exhaustive-deps
    return got;
}
