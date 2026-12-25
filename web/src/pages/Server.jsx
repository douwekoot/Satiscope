// The Server page: your dedicated server through its HTTPS API (src/serverwatch.js). The status strip stays above the
// active tab pane (selected in the rail; sub-page section bars are parked for individual tabs like Status later).
import {useEffect, useState} from 'react';
import {Alert, Button, Card, Flex, Skeleton, Tooltip} from 'antd';
import {SettingOutlined} from '@ant-design/icons';
import {useCompanion} from '../companion.jsx';
import {Mark} from '../common.jsx';
import {Tabler} from '../tabler.jsx';
import {C} from '../theme.js';
import {addressOf, ago, clock, isAway, useAct, useServerTab, when} from '../server/shared.jsx';
import Connect from '../server/Connect.jsx';
import {ConfirmModal, InstallFrmModal, SettingsModal} from '../server/modals.jsx';
import StatusTab from '../server/Status.jsx';
import PerformanceTab from '../server/Performance.jsx';
import SavesTab from '../server/Saves.jsx';
import FactoryTab from '../server/Factory.jsx';
import AdminTab from '../server/Admin.jsx';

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

function Problem({s, ask, reconnect, openSettings}) {
    const act = useAct();
    const [snoozed, setSnoozed] = useState(() => sessionStorage.getItem('sc-server-snooze'));
    const key = ['blocked', 'off', 'slow'].includes(s.reach) ? s.reach : s.notice ? 'notice' : null;
    // A snooze is for this outage only: the next one has another start.
    const outage = `${key}:${key === 'notice' ? s.notice : key === 'off' ? s.lastAnswer : ''}`;
    const fine = s.reach === 'ok' && !s.notice;
    useEffect(() => {
        if (!fine) return;
        sessionStorage.removeItem('sc-server-snooze');
        setSnoozed(null);
    }, [fine]);
    if (!key || (key !== 'blocked' && snoozed === outage)) return null;
    const rule = {
        off: s.start ? 'Start the server. If it stays unreachable, check that the server box is on.' : 'Check that the server box is on and the Satisfactory container is running.',
        slow: 'Restart the server when the tick rate stays below 10 /s.',
        blocked: `${s.problem ?? 'The stored connection cannot be used.'}`,
        notice: `${s.notice} ${s.state?.running === false && s.reach === 'ok' ? 'Load a save.' : 'Check the container on the server box.'}`,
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
                            sessionStorage.setItem('sc-server-snooze', outage);
                            setSnoozed(outage);
                        }}>Snooze</Button>
                    )}
                    {key === 'off' && s.canStart ? <Button size="small" type="primary" onClick={() => ask('start')}>Start server…</Button> : null}
                    {key === 'off' && !s.start ? <Button size="small" type="text" onClick={openSettings}>Set up starting</Button> : null}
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

function FrmAlert({s, onInstall}) {
    const act = useAct();
    const [busy, setBusy] = useState(false);
    const [snoozed, setSnoozed] = useState(() => sessionStorage.getItem('sc-server-frm-snooze') === '1');
    if (isAway(s) || s.frm !== false || snoozed) return null;
    const host = s.address?.host;
    return (
        <Alert
            type="warning"
            showIcon={false}
            title={(
                <Flex align="center" justify="space-between" wrap gap={8}>
                    <Flex align="center" gap={8}>
                        <Mark sev="orange" title="Ficsit Remote Monitoring not detected"/>
                        <span>
                            <b>Ficsit Remote Monitoring was not detected{host ? ` on ${host}:8080` : ''}. </b>
                            Install FRM on the server and enable its web server for live factory data.
                        </span>
                    </Flex>
                    <Flex gap={8} wrap>
                        <Button className="railinstall" size="small" type="primary" icon={<Tabler name="download"/>} onClick={onInstall}>Install FRM</Button>
                        <Button size="small" icon={<Tabler name="refresh"/>} loading={busy} onClick={() => {
                            setBusy(true);
                            act('refresh').finally(() => setBusy(false));
                        }}>Refresh</Button>
                        <Button size="small" icon={<Tabler name="x"/>} aria-label="Snooze" onClick={() => {
                            sessionStorage.setItem('sc-server-frm-snooze', '1');
                            setSnoozed(true);
                        }}></Button>
                    </Flex>
                </Flex>
            )}
        />
    );
}

const PANES = {status: StatusTab, performance: PerformanceTab, saves: SavesTab, factory: FactoryTab, admin: AdminTab};

export default function Server({go}) {
    const {server: s} = useCompanion();
    const tab = useServerTab();
    const [q, setQ] = useState(null); // { kind: 'restart' | 'load' | 'restore' | 'upload', row }
    const [settings, setSettings] = useState(false);
    const [installFrm, setInstallFrm] = useState(false);
    const [reconnect, setReconnect] = useState(false);
    if (!s) return <Card size="small"><Skeleton active paragraph={{rows: 4}}/></Card>;
    if (!s.configured || reconnect) {
        return <Connect current={s.address} onDone={() => setReconnect(false)} onCancel={reconnect ? () => setReconnect(false) : null}/>;
    }
    const ask = (kind, row) => setQ({kind, row});
    const openSettings = () => setSettings(true);
    const Pane = PANES[tab];
    return (
        <>
            <Problem s={s} ask={ask} openSettings={openSettings} reconnect={() => setReconnect(true)}/>
            <Strip s={s} ask={ask} openSettings={openSettings}/>
            <FrmAlert s={s} onInstall={() => setInstallFrm(true)}/>
            <Pane s={s} ask={ask} go={go} openSettings={openSettings}/>
            <SettingsModal s={s} open={settings} onClose={() => setSettings(false)} reconnect={() => {
                setSettings(false);
                setReconnect(true);
            }}/>
            <InstallFrmModal s={s} open={installFrm} onClose={() => setInstallFrm(false)}/>
            {q ? <ConfirmModal key={`${q.kind}${q.row?.key ?? ''}`} s={s} q={q} onClose={() => setQ(null)}/> : null}
        </>
    );
}
