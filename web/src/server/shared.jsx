// What the Server page's shell and tabs share: the API calls, the tab in the address, formats and the state mark.
import {useCallback, useEffect, useState} from 'react';
import {App as AntApp, Button, Flex} from 'antd';
import {CheckCircleFilled, ExclamationCircleFilled, MinusCircleOutlined, ReloadOutlined, SyncOutlined} from '@ant-design/icons';
import {C} from '../theme.js';
import {useCompanion} from '../companion.jsx';

export const TABS = [['status', 'Status'], ['performance', 'Performance'], ['saves', 'Saves'], ['factory', 'Factory'], ['admin', 'Admin']];

const readTab = () => {
    const t = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('show');
    return TABS.some(([k]) => k === t) ? t : 'status';
};

/** The open tab, from #/server?show=<tab>. */
export function useServerTab() {
    const [tab, setTab] = useState(readTab);
    useEffect(() => {
        const f = () => setTab(readTab());
        window.addEventListener('hashchange', f);
        return () => window.removeEventListener('hashchange', f);
    }, []);
    return tab;
}

/** GET /api/server/<what>. */
export const getServer = (what) => fetch(`/api/server/${what}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));

/** POST /api/server/<action>. Resolves to the answer; throws an Error with the companion's sentence. */
export async function postServer(action, body = {}) {
    const r = await fetch(`/api/server/${action}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.status);
    return d;
}

/** act(action, body, done): run one action; `done` is the success message. Resolves true when it worked. */
export function useAct() {
    const {message} = AntApp.useApp();
    return useCallback((action, body, done) => postServer(action, body).then(() => {
        if (done) message.success(done);
        return true;
    }, (e) => {
        message.error(`${String(e.message).replace(/\.$/, '')}.`);
        return false;
    }), [message]);
}

export const clock = (t) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});

/** "Today 02:09", "Yesterday 23:31", "12 Nov 14:03". */
export function when(t) {
    if (!t) return '—';
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
    if (days === 0) return `Today ${clock(t)}`;
    if (days === 1) return `Yesterday ${clock(t)}`;
    return `${new Date(t).toLocaleDateString([], {day: 'numeric', month: 'short'})} ${clock(t)}`;
}

/** Minutes as "25 min", "1 h 15 min", "3 days". */
export function span(min) {
    if (min < 60) return `${Math.max(0, Math.round(min))} min`;
    if (min >= 48 * 60) return `${Math.round(min / 1440)} days`;
    const m = Math.round(min);
    return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export const ago = (t) => (t ? (Date.now() - t < 60000 ? 'just now' : `${span((Date.now() - t) / 60000)} ago`) : '—');
export const inTime = (t) => (!t ? '—' : t - Date.now() < 60000 ? 'any moment' : `in ${span((t - Date.now()) / 60000)}`);
export const playtime = (sec) => (sec == null ? '—' : `${Math.round(sec / 3600)} h`);
export const bytes = (n) => (n == null ? '—' : n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} MB`);

/** The address as people write it: the port only when it is not the usual one. */
export const addressOf = (a) => (a ? (a.port === 7777 ? a.host : `${a.host}:${a.port}`) : '');

/** True while the server cannot be asked anything. */
export const isAway = (s) => !s || ['off', 'blocked', 'loading', 'restarting', 'starting', 'checking', 'none'].includes(s.reach);

const STATES = {
    ok: [CheckCircleFilled, C.text2, 'Running'],
    slow: [ExclamationCircleFilled, C.orange, 'Running slow'],
    off: [ExclamationCircleFilled, C.orange, 'Not reachable'],
    blocked: [ExclamationCircleFilled, C.orange, 'Not connected'],
    loading: [SyncOutlined, C.text2, 'Loading'],
    restarting: [SyncOutlined, C.text2, 'Restarting'],
    starting: [SyncOutlined, C.text2, 'Starting'],
    checking: [SyncOutlined, C.text3, 'Connecting'],
    none: [MinusCircleOutlined, C.text3, 'No server'],
};

/** State mark and word, the world and how fresh the figures are, for the page head. */
export function ServerHead() {
    const {server: s} = useCompanion();
    const act = useAct();
    const [busy, setBusy] = useState(false);
    if (!s?.configured) return null;
    const [Icon, color, label] = STATES[s.reach] ?? STATES.checking;
    let fresh = s.updatedAt ? `updated ${ago(s.updatedAt)}` : '';
    if (s.away) fresh = `since ${clock(s.away.since)}`;
    else if (s.reach === 'off' || s.reach === 'blocked') fresh = s.lastAnswer ? `last answer ${when(s.lastAnswer).toLowerCase()}` : 'no answer yet';
    return (
        <Flex align="center" gap={8} wrap role="status">
            <Icon style={{color}} aria-hidden="true"/>
            <b>{label}</b>
            <span className="sub">{[s.state?.session, fresh].filter(Boolean).join(', ')}</span>
            <Button icon={<ReloadOutlined/>} loading={busy} aria-label="Refresh" onClick={() => {
                setBusy(true);
                act('refresh').finally(() => setBusy(false));
            }}/>
        </Flex>
    );
}

/** Label and value rows: rows = [[label, value], ...]. */
export const KV = ({rows}) => (
    <dl className="sv-kv">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
);
