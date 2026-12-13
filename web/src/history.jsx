// Saved history for the charts on Power and Overview: GET /api/history (docs/client-api.md), polled every 30 s.
// One range (5 / 10 / 30 min, or Custom: a from-to window of your own) is shared by every page and remembered as
// sc-history-range; the custom window is sc-history-custom ({ from, to } in ms).
import {useCallback, useEffect, useMemo, useState} from 'react';
import {Button, DatePicker, Empty, Flex, Segmented, Skeleton} from 'antd';
import dayjs from 'dayjs';
import {SettingOutlined} from '@ant-design/icons';
import {fmt} from './common.jsx';
import {useStore} from './store.js';

// The ranges you pick with one click. A sample is saved every minute by default, so these show 5 to 30 points; longer
// windows (1 h, 24 h, 7 d) are quick picks inside Custom.
export const RANGES = {
    '5m': {ms: 300e3, step: 60, label: '5 min'},
    '10m': {ms: 600e3, step: 60, label: '10 min'},
    '30m': {ms: 1800e3, step: 60, label: '30 min'}
};
// Metrics a companion started before they existed rejects (400): asked for again without them.
const NEWER = ['powerMaxMW'];
const METRICS = ['powerUsedMW', 'powerMaxMW', 'powerCapacityMW', 'batteryPct', 'fuseTripped', 'machinesTotal', 'machinesProducing', 'machinesBlocked',
    'machinesIdle', 'machinesUnpowered', 'storageFull', 'topItem', 'topItemNetPerMin'];
const POLL_MS = 30000;

export const getHistory = async (from, to, step, metrics) => {
    const x = await fetch(`/api/history?from=${from}&to=${to}&step=${step}&metrics=${metrics.join(',')}`);
    if (x.status === 400 && metrics.some((m) => NEWER.includes(m))) return getHistory(from, to, step, metrics.filter((m) => !NEWER.includes(m)));
    return {status: x.status, body: x.ok ? await x.json() : null};
};

export const CUSTOM = 'custom';
const DAY = 86400e3;
const fmtWhen = (t) => dayjs(t).format('D MMM HH:mm');

export function useRange() {
    const [range, setRange] = useStore('sc-history-range', '30m');
    return [RANGES[range] || range === CUSTOM ? range : '30m', setRange];
}

/** The window a range covers now: { from, to, step, label }. Custom: about 300 buckets over the window you picked. */
export function useWindow(range) {
    const [custom] = useStore('sc-history-custom', null);
    return windowOf(range, custom);
}

function windowOf(range, custom) {
    if (range === CUSTOM) {
        const to = custom?.to ?? Date.now();
        const from = custom?.from ?? to - DAY;
        const step = Math.max(60, Math.round((to - from) / 1000 / 300 / 60) * 60);
        return {from, to, step, label: `${fmtWhen(from)} to ${fmtWhen(to)}`, custom: true};
    }
    const r = RANGES[range];
    const to = Date.now();
    return {from: to - r.ms, to, step: r.step, label: `the last ${r.label}`, custom: false};
}

/* 5 / 10 / 30 min / Custom (its picker has Last 1 h, 24 h and 7 d). Custom shows a from-to picker beside it, limited to the history that exists. */
export function RangePick({range, setRange}) {
    const [custom, setCustom] = useStore('sc-history-custom', null);
    const [oldest, setOldest] = useState(null);
    useEffect(() => {
        if (range !== CUSTOM) return;
        fetch('/api/history/info').then((x) => (x.ok ? x.json() : null)).then((i) => setOldest(i?.oldest ?? null)).catch(() => {
        });
    }, [range]);
    const pick = (v) => {
        // First time on Custom: start from the last 24 h, so the picker shows something sensible to change.
        if (v === CUSTOM && !custom) setCustom({from: Date.now() - DAY, to: Date.now()});
        setRange(v);
    };
    // Memoised: a new array on every render (each poll) makes the picker drop a half-made selection.
    const value = useMemo(() => (custom ? [dayjs(custom.from), dayjs(custom.to)] : null), [custom?.from, custom?.to]);
    const presets = [['Last 1 h', 3600e3], ['Last 24 h', DAY], ['Last 7 d', 7 * DAY]].map(([label, ms]) => ({
        label, value: () => [dayjs().subtract(ms, 'ms'), dayjs()]
    }));
    return (
        <Flex align="center" gap={8} wrap>
            {range === CUSTOM ? (
                <DatePicker.RangePicker size="small" showTime={{format: 'HH:mm'}} presets={presets} format="D MMM HH:mm" value={value}
                                        allowClear={false} aria-label="Custom time range"
                                        disabledDate={(d) => d.isAfter(dayjs(), 'day') || (oldest != null && d.isBefore(dayjs(oldest), 'day'))}
                                        onChange={(v) => v?.[0] && v?.[1] && setCustom({from: v[0].valueOf(), to: v[1].valueOf()})}/>
            ) : null}
            <Segmented size="small" value={range} onChange={pick} aria-label="Time range"
                       options={[...Object.entries(RANGES).map(([value, x]) => ({value, label: x.label})), {value: CUSTOM, label: 'Custom'}]}/>
        </Flex>
    );
}

/* { state: 'loading' | 'off' | 'none' | 'error' | 'ok', info, data } */
export function useHistory(range) {
    const [res, setRes] = useState({state: 'loading'});
    const [custom] = useStore('sc-history-custom', null);
    const load = useCallback(async () => {
        const w = windowOf(range, custom);
        const {from, to} = w;
        try {
            const [info, hist] = await Promise.all([
                fetch('/api/history/info').then((x) => (x.ok ? x.json() : null)),
                getHistory(from, to, w.step, METRICS),
            ]);
            if (hist.status === 503) {
                setRes({state: 'none'});
                return;
            }
            if (!hist.body) {
                setRes({state: 'error'});
                return;
            }
            setRes({
                state: info && info.active === false && !hist.body.t.length ? 'off' : 'ok',
                info,
                data: {...hist.body, from, to}
            });
        } catch {
            setRes((old) => (old.state === 'ok' ? old : {state: 'error'}));
        }
    }, [range, custom?.from, custom?.to]);
    useEffect(() => {
        setRes((old) => (old.state === 'ok' ? old : {state: 'loading'}));
        load();
        const id = setInterval(load, POLL_MS);
        return () => clearInterval(id);
    }, [load]);
    return res;
}

/* What a chart card shows until there is something to draw; children render once there are samples. */
export function HistoryGate({res, range, go, children}) {
    const w = useWindow(range);
    const n = res.data?.t.length ?? 0;
    const empty = (text, extra) => <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}>{extra}</Empty>;
    if (res.state === 'loading') return <Skeleton active paragraph={{rows: 4}}/>;
    if (res.state === 'none') return empty('History needs Node 22.13 or newer');
    if (res.state === 'off') return empty('History is off',
        <Button icon={<SettingOutlined/>} onClick={() => go('settings')}>Open Settings</Button>);
    if (res.state === 'error') return empty('History couldn\'t be read, retrying in 30 seconds');
    // An empty period still draws the chart frame; the chart itself says there is nothing in it.
    if (!n && !res.data) return empty(w.custom ? `Nothing recorded from ${w.label}.` : `Nothing recorded in ${w.label}.`);
    return (
        <>
            {children}
        </>
    );
}

/* A jump of more than two buckets (or two samples) means the game was off or paused: break the line there. */
export const gapOf = (data, info) => Math.max(data.stepSeconds || 60, info?.sampleSeconds || 60) * 2500;
export const S = (key, label, values, color, line, marker, extra = {}) => ({
    key,
    label,
    values,
    color,
    line,
    marker, ...extra
});
export const lastOf = (arr) => {
    for (let i = (arr || []).length - 1; i >= 0; i--) if (arr[i] != null) return i;
    return -1;
};
