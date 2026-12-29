// Host banner: a thin strip under the page head while sharing is on (Sharing card on the Multiplayer page). Reads GET /api/share every 10 s.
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

export default function ShareBanner() {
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

    if (!info?.on) return null;
    const friends = (info.invites || []).filter((i) => !i.expired && i.opened);
    const n = friends.length;
    const online = friends.filter((i) => i.online).length;
    const text = n === 0 ? 'Sharing is on.' : `Sharing with ${n} ${n === 1 ? 'friend' : 'friends'}, ${online} online.`;
    const stop = () => post('/api/share/stop', {})
        .then((d) => setInfo(d))
        .catch((e) => message.error(e.message || NO_ANSWER));

    return (
        <div className="sharebanner" style={{
            display: 'flex', alignItems: 'center', gap: 12, padding: '4px 12px',
            background: C.raised, borderBottom: `1px solid ${C.border}`, color: C.text2,
        }}>
            <ShareAltOutlined aria-hidden="true"/>
            <span style={{flex: 1, minWidth: 0}}>
                {/* The countdown stays outside the live region, or screen readers would read it every minute. */}
                <span role="status">{text}</span>{info.offAt ? ` Turns off in ${untilOff(info.offAt, now)}.` : ''}
            </span>
            <Button size="small" onClick={stop}>Stop sharing</Button>
        </div>
    );
}
