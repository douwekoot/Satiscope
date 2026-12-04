// The Server page: your dedicated server through its HTTPS API (src/serverwatch.js). The status strip stays above four
// tabs, which are also under Server in the rail.
import {useState} from 'react';
import {Button, Card, Flex, Segmented, Tooltip} from 'antd';
import {SettingOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {Tabler} from '../tabler.jsx';
import {C} from '../theme.js';
import {addressOf, ago, clock, isAway, TABS, useAct, useServerTab, when} from '../server/shared.jsx';
import Connect from '../server/Connect.jsx';
import {ConfirmModal, SettingsModal} from '../server/modals.jsx';
import StatusTab from '../server/Status.jsx';
import PerformanceTab from '../server/Performance.jsx';
import SavesTab from '../server/Saves.jsx';
import FactoryTab from '../server/Factory.jsx';

/* Tick rate over the last half hour; the dashed line is where the server counts as slow. */
function Spark({values = []}) {
    const y = (t) => 26 - (Math.min(30, t) / 30) * 24;
    let d = '';
    values.forEach((v, i) => {
        if (v != null) d += `${i && values[i - 1] != null ? 'L' : 'M'}${(i / 29) * 120},${y(v)}`;
    });
    return (
        <svg width="120" height="28" role="img" aria-label="Tick rate, last 30 minutes; slow below 10 per second">
            <line x1="0" x2="120" y1={y(10)} y2={y(10)} stroke={C.line} strokeDasharray="2 3"/>
            <path d={d} fill="none" stroke={C.text2} strokeWidth="1.3"/>
        </svg>
    );
}

function Problem({s, ask, reconnect}) {
    const act = useAct();
    const [snoozed, setSnoozed] = useState(() => sessionStorage.getItem('sc-server-snooze'));
    const key = ['blocked', 'off', 'slow'].includes(s.reach) ? s.reach : s.notice ? 'notice' : null;
    if (!key || (key !== 'blocked' && snoozed === key)) return null;
    const rule = {
        off: 'Check that the server box is on and the Satisfactory container is running.',
        slow: 'Restart the server when the tick rate stays below 10 /s.',
        blocked: `${s.problem ?? 'The stored connection cannot be used.'}`,
        notice: `${s.notice} Check the container on the server box.`,
    }[key];
    return (
        <Card size="small">
            <div className="dlead">
                <div className="dwhere">{addressOf(s.address)}</div>
                <div className="dact">
                    <div className="ktitle">What to do</div>
                    <div className="dacttext">{rule}</div>
                </div>
                <Flex gap={8}>
                    {key === 'blocked' ? <Button size="small" onClick={reconnect}>Connect again</Button> : (
                        <Button size="small" onClick={() => {
                            sessionStorage.setItem('sc-server-snooze', key);
                            setSnoozed(key);
                        }}>Snooze</Button>
                    )}
                    {key === 'off' || key === 'notice' ? <Button size="small" onClick={() => act('refresh')}>Try again</Button> : null}
                    {key === 'slow' ? <Button size="small" onClick={() => ask('restart')}>Restart…</Button> : null}
                </Flex>
            </div>
        </Card>
    );
}

function Strip({s, ask, openSettings}) {
    const act = useAct();
    const away = isAway(s);
    const state = s.state;
    const busy = !!s.op;
    return (
        <Card size="small" styles={{body: {padding: 0}}}>
            <Flex className="sv-strip" wrap>
                <div className="sv-cell"><div className="ktitle">World</div><div>{state?.session || '—'}</div></div>
                <div className="sv-cell"><div className="ktitle">Players</div><div className="num">{away || !state ? '—' : `${state.players} of ${state.playerLimit}`}</div></div>
                <div className="sv-cell"><div className="ktitle">Tick rate</div>
                    <Flex align="center" gap={12}><span className="num">{away || !state ? '—' : `${state.tickRate} /s`}</span><Spark values={s.spark}/></Flex></div>
                <div className="sv-cell"><div className="ktitle">Last autosave</div><div className="num">{s.lastAutosave ? `${clock(s.lastAutosave)}, ${ago(s.lastAutosave)}` : '—'}</div></div>
                <Flex className="sv-cell sv-acts" gap={8} align="center">
                    <Button type="primary" disabled={away || busy} loading={s.op?.kind === 'save'} icon={<Tabler name="device-floppy"/>}
                            onClick={() => act('save', {}, 'Saved on the server')}>Save now</Button>
                    <Button disabled={away || busy} loading={s.op?.kind === 'restart'} icon={<Tabler name="refresh"/>} onClick={() => ask('restart')}>Restart…</Button>
                    <Tooltip title="Server settings"><Button icon={<SettingOutlined/>} aria-label="Server settings" onClick={openSettings}/></Tooltip>
                </Flex>
            </Flex>
            {s.waiting ? (
                <Flex className="sv-waitrow" justify="space-between" align="center" gap={12} wrap>
                    <span>Restarts when everyone has left. Planned {when(s.waiting.since).toLowerCase()}.</span>
                    <Button size="small" type="text" onClick={() => act('cancel-restart', {}, 'Planned restart cancelled')}>Cancel restart</Button>
                </Flex>
            ) : null}
        </Card>
    );
}

const PANES = {status: StatusTab, performance: PerformanceTab, saves: SavesTab, factory: FactoryTab};

export default function Server({go}) {
    const {server: s} = useCompanion();
    const tab = useServerTab();
    const [q, setQ] = useState(null); // { kind: 'restart' | 'load' | 'restore' | 'upload', row }
    const [settings, setSettings] = useState(false);
    const [reconnect, setReconnect] = useState(false);
    if (!s) return <div className="pageload" role="status" aria-label="Loading"/>;
    if (!s.configured || reconnect) {
        return <Connect current={s.address} onDone={() => setReconnect(false)} onCancel={reconnect ? () => setReconnect(false) : null}/>;
    }
    const ask = (kind, row) => setQ({kind, row});
    const openSettings = () => setSettings(true);
    const Pane = PANES[tab];
    return (
        <>
            <Problem s={s} ask={ask} reconnect={() => setReconnect(true)}/>
            <Strip s={s} ask={ask} openSettings={openSettings}/>
            <div><Segmented value={tab} onChange={(v) => go('server', v)} aria-label="Server section"
                            options={TABS.map(([value, label]) => ({value, label}))}/></div>
            <Pane s={s} ask={ask} go={go} openSettings={openSettings}/>
            <SettingsModal s={s} open={settings} onClose={() => setSettings(false)} reconnect={() => {
                setSettings(false);
                setReconnect(true);
            }}/>
            {q ? <ConfirmModal key={`${q.kind}${q.row?.key ?? ''}`} s={s} q={q} onClose={() => setQ(null)}/> : null}
        </>
    );
}
