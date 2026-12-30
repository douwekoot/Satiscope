// Host banner: a thin strip under the page head while any world is shared, also one that is not on show (Sharing card on
// the Multiplayer page). Reads GET /api/share every 10 s.
import {useEffect, useState} from 'react';
import {App as AntApp, Button} from 'antd';
import {ShareAltOutlined} from '@ant-design/icons';
import {C} from './theme.js';

const NO_ANSWER = 'No answer from the companion. Check that it is running.';
const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body)
})
    .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `${r.status}`);
        return d;
    });

/* "3 h 41 min" from one hour up, "41 min" under an hour. */
export function untilOff(offAt, now) {
    const m = Math.max(0, Math.round((offAt - now) / 6e4));
    const h = Math.floor(m / 60);
    if (!h) return `${m} min`;
    return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

const list = new Intl.ListFormat('en');

/* except: a world the page itself already shows the sharing of. */
export default function ShareBanner({except = null}) {
    const {message} = AntApp.useApp();
    const [info, setInfo] = useState(null);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const load = () => fetch('/api/share')
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
                if (!d) return;
                setInfo(d);
                setNow(Date.now());
            })
            .catch(() => {});
        load();
        const t = setInterval(load, 10000);
        return () => clearInterval(t);
    }, []);

    const shared = (info?.sharing ?? []).filter((s) => s.world !== except);
    if (!shared.length) return null;
    const [one] = shared;
    const many = shared.length > 1;
    const text = many ? `Sharing ${list.format(shared.map((s) => s.label))}.`
        : one.friends ? `Sharing ${one.label} with ${one.friends} ${one.friends === 1 ? 'friend' : 'friends'}, ${one.online} online.` : `Sharing ${one.label}.`;
    const stop = () => Promise.all(shared.map((s) => post('/api/share/stop', {world: s.world})))
        .then((all) => setInfo(all.at(-1)))
        .catch((e) => message.error(e.message || NO_ANSWER));

    return (
        <div className="sharebanner" style={{
            display: 'flex', alignItems: 'center', gap: 12, padding: '4px 12px',
            background: C.raised, borderBottom: `1px solid ${C.border}`, color: C.text2,
        }}>
            <ShareAltOutlined aria-hidden="true"/>
            <span style={{flex: 1, minWidth: 0}}>
                {/* The countdown stays outside the live region, or screen readers would read it every minute. */}
                <span role="status">{text}</span>{!many && one.offAt ? ` Turns off in ${untilOff(one.offAt, now)}.` : ''}
            </span>
            <Button size="small" onClick={stop}>{many ? 'Stop all' : 'Stop sharing'}</Button>
        </div>
    );
}
