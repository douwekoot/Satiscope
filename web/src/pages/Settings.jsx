// Settings: a section list on the left, one section's rows on the right. Options go through POST /api/settings and save
// at once; each section has "Reset to recommended". The backups list comes from GET /api/backups, "Back up now" posts
// /api/backups/now, "Restore" posts /api/backups/restore, save repair /api/repair, updates use /api/update/*. Doctor's snooze length is a browser setting (sc-doc-snooze).
import {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {
    Alert,
    App as AntApp,
    Button,
    Checkbox,
    Empty,
    Flex,
    Grid,
    Input,
    InputNumber,
    Menu,
    Modal,
    Slider,
    Popconfirm,
    Radio,
    Segmented,
    Select,
    Skeleton,
    Space,
    Switch,
    Table,
    Tag,
    Tooltip,
    Typography
} from 'antd';
import {Tabler} from '../tabler.jsx';
import {C} from '../theme.js';
import {
    BorderOutlined,
    SaveOutlined,
    SyncOutlined,
} from '@ant-design/icons';
import {useCompanion, useRestartCountdown} from '../companion.jsx';
import {useStore} from '../store.js';
import {hotkeyOf} from '../shared.js';
import {SNOOZE_DEFAULT, SNOOZE_OPTIONS} from '../doctorstate.jsx';
import {withContext} from '../contextmenu.jsx';
import {useMapDetail} from '../map/areaicon.jsx';
import {DETAIL0, PROBLEM_TYPES, RANGES} from '../map/zoom.js';
import {MOTION0, MOTION_OPTIONS, useMotion} from '../motion.js';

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

/* Errors say what failed and what to try: the companion is local, so "not running" is the usual cause. */
const NO_ANSWER = 'No answer from the companion. Check that it is running.';
const mb = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const when = (t) => new Date(t).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'});
const sameAs = (cur, rec) => !!cur && !!rec && Object.keys(rec).every((k) => cur[k] === rec[k]);

const SettingsCtx = createContext(null);

/* Autosave: every change posts at once. `key` is the settings section; the answer updates the shared settings state. */
function useSection(key) {
    const {message} = AntApp.useApp();
    const {data, err, setData, reload} = useContext(SettingsCtx);
    const save = async (patch) => {
        try {
            const body = await post('/api/settings', {[key]: patch});
            setData(body);
            message.success({key: `set-${key}`, content: body.saved ? 'Saved' : 'Applied until the companion stops'});
            return true;
        } catch (e) {
            message.error({
                key: `set-${key}`,
                content: e.message ? `Not saved: ${e.message}.` : `Not saved. ${NO_ANSWER}`
            });
            return false;
        }
    };
    return {data, err, reload, save};
}

/* One setting: label left, control right, the error under the control. Rows are divided by a thin line (.setrow). */
function Row({id, label, error, children, wide}) {
    return (
        <div className={wide ? 'setrow wide' : 'setrow'}>
            {id ? <label htmlFor={id}>{label}</label> : <span>{label}</span>}
            <Flex vertical align={wide ? 'stretch' : 'flex-end'} gap={4} className="setctl">
                {children}
                {error ? <Typography.Text type="danger" role="alert">{error}</Typography.Text> : null}
            </Flex>
        </div>
    );
}

/* The section name, its actions on the right, then the rows. `reset` is the Reset to recommended button. */
function Section({title, actions, reset, children}) {
    const sid = `sec-${title.toLowerCase().replace(/\s+/g, '-')}`;
    return (
        <section className="setsec" aria-labelledby={sid}>
            <Flex align="center" justify="space-between" gap={16} wrap className="sethead">
                <h2 id={sid}>{title}</h2>
                <Flex gap={8} wrap>{actions}{reset}</Flex>
            </Flex>
            {children}
        </section>
    );
}

const ResetButton = ({label, disabled, onClick}) => (
    <Button size="small" aria-label={`Reset ${label} to recommended`} disabled={disabled} onClick={onClick}>Reset to
        recommended</Button>
);

const Missing = ({title, text}) => <Section title={title}><Typography.Text
    type="secondary">{text}</Typography.Text></Section>;

const LoadError = ({title, err, onRetry}) => (
    <Section title={title}>
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={err}>
            <Button size="small" onClick={onRetry}>Try again</Button>
        </Empty>
    </Section>
);

/* A whole-number field that saves on blur or Enter. An empty or out-of-range entry shows an error and is not saved. */
function NumField({id, label, value, min, max, step, suffix, disabled, error, onCommit}) {
    const [v, setV] = useState(value);
    const [touched, setTouched] = useState(false);
    useEffect(() => {
        setV(value);
        setTouched(false);
    }, [value]);
    const own = v === null || v === undefined || v === '' ? 'Enter a number.'
        : !Number.isInteger(v) || v < min || v > max ? `Enter a whole number from ${min} to ${max}.` : null;
    const shown = error || (touched ? own : null);
    const commit = () => {
        setTouched(true);
        if (!own && v !== value) onCommit(v);
    };
    return (
        <Row id={id} label={label} error={shown}>
            <InputNumber id={id} step={step} precision={0} suffix={suffix} value={v} disabled={disabled}
                         status={shown ? 'error' : undefined} style={{width: 128}}
                         onChange={(x) => {
                             setV(x);
                             setTouched(false);
                         }} onBlur={commit} onPressEnter={commit}/>
        </Row>
    );
}

const SwitchRow = ({id, label, checked, disabled, onChange}) => (
    <Row id={id} label={label}><Switch id={id} checked={checked} disabled={disabled} onChange={onChange}/></Row>
);

const ALERT_KINDS = [
    ['fuse', 'Fuse tripped'],
    ['batteryLow', 'Batteries running low'],
    ['batteryEmpty', 'Batteries empty'],
    ['derailed', 'Train derailed'],
    ['storageFull', 'Storage just filled up'],
    ['players', 'A player joins or leaves'],
];
const QUIET_DEFAULT = ['23:00', '07:00'];

/* Sends a made-up alert through the real path after a few seconds: time to minimise the window or switch to the game,
   where it arrives as a Windows notification; with the window in front it shows as the app's own notification. */
const TEST_DELAY = 5;

function TestAlert() {
    const {message} = AntApp.useApp();
    const [left, setLeft] = useState(0);
    useEffect(() => {
        if (!left) return undefined;
        const t = setTimeout(() => setLeft(left - 1), 1000);
        return () => clearTimeout(t);
    }, [left]);
    const send = () => post('/api/alerts/test', {delaySec: TEST_DELAY})
        .then(() => setLeft(TEST_DELAY))
        .catch((e) => message.error(e.message ? `Could not send a test alert: ${e.message}.` : NO_ANSWER));
    return (
        <Row label="Test alert">
            <Button onClick={send} disabled={left > 0}>
                {left > 0 ? `Sending in ${left} s` : 'Send a test alert'}
            </Button>
            <Typography.Text type="secondary">
                In {TEST_DELAY} s. Minimise Satiscope to get the Windows one.
            </Typography.Text>
        </Row>
    );
}

function AlertsSection() {
    const {data, err, reload, save} = useSection('alerts');
    const a = data?.alerts;
    const [quiet, setQuiet] = useState(QUIET_DEFAULT);
    const [quietErr, setQuietErr] = useState(null);
    useEffect(() => {
        if (a?.quietHours) setQuiet(a.quietHours.split('-').map((t) => t.padStart(5, '0')));
        setQuietErr(null);
    }, [a?.quietHours]);
    if (!data) return err ? <LoadError title="Alerts" err={err} onRetry={reload}/> : <Skeleton active/>;
    if (!a) return <Missing title="Alerts" text="This companion has no alerts."/>;

    const off = !a.enabled;
    const commitQuiet = () => {
        if (!quiet[0] || !quiet[1]) {
            setQuietErr('Enter both times.');
            return;
        }
        setQuietErr(null);
        const value = `${quiet[0]}-${quiet[1]}`;
        if (value !== a.quietHours) save({quietHours: value});
    };
    const time = (i, label) => (
        <Input type="time" aria-label={label} value={quiet[i]} style={{width: 112}} disabled={off || !a.quietHours}
               status={quietErr ? 'error' : undefined}
               onChange={(e) => setQuiet(quiet.map((t, j) => (j === i ? e.target.value : t)))} onBlur={commitQuiet}
               onPressEnter={commitQuiet}/>
    );

    return (
        <Section title="Alerts" reset={<ResetButton label="alerts" disabled={sameAs(a, data.defaults.alerts)}
                                                    onClick={() => save({...data.defaults.alerts})}/>}>
            <SwitchRow id="al-enabled" label="Show alerts" checked={!!a.enabled} onChange={(v) => save({enabled: v})}/>
            {ALERT_KINDS.map(([k, l]) => <SwitchRow key={k} id={`al-${k}`} label={l} checked={!!a[k]} disabled={off}
                                                    onChange={(v) => save({[k]: v})}/>)}
            <NumField id="al-battery" label="Batteries low when empty within" suffix="min" min={1} max={120}
                      value={a.batteryMinutes} disabled={off}
                      onCommit={(batteryMinutes) => save({batteryMinutes})}/>
            <NumField id="al-remind" label="Remind every (0 = once)" suffix="min" min={0} max={1440} value={a.remindMin}
                      disabled={off}
                      onCommit={(remindMin) => save({remindMin})}/>
            <Row id="al-quiet" label="Quiet hours" error={quietErr}>
                <Flex align="center" gap={8}>
                    {time(0, 'Quiet from')}<span>to</span>{time(1, 'Quiet until')}
                    <Switch id="al-quiet" checked={!!a.quietHours} disabled={off}
                            onChange={(v) => save({quietHours: v ? `${quiet[0] || QUIET_DEFAULT[0]}-${quiet[1] || QUIET_DEFAULT[1]}` : null})}/>
                </Flex>
            </Row>
            <TestAlert/>
        </Section>
    );
}

const EARLY = [
    {value: 'beta', label: 'Betas'},
    {value: 'alpha', label: 'Betas and alphas'},
];

/* You run a less steady version than you chose: it stays until a newer version of the chosen kind is out. */
function waitingFor({stage, channel}) {
    if (channel === 'stable' && stage !== 'stable') return 'full release';
    return channel === 'beta' && stage === 'alpha' ? 'beta or full release' : null;
}

/* The switch for announcements from satiscope.app (announcement.jsx). Saved at once. */
function AnnouncementRow() {
    const {message} = AntApp.useApp();
    const [on, setOn] = useState(null);
    useEffect(() => {
        fetch('/api/announcements').then((r) => (r.ok ? r.json() : null)).then((d) => d && setOn(d.enabled)).catch(() => {});
    }, []);
    if (on === null) return null;
    return <SwitchRow id="upd-news" label="Show announcements" checked={on}
                      onChange={(enabled) => post('/api/announcements', {enabled}).then(() => setOn(enabled))
                          .catch((e) => message.error(e.message ? `${e.message}.` : NO_ANSWER))}/>;
}

/* Updates: look for a newer version on GitHub Releases (src/updater.js). Installing works only in the installed app. */
function UpdatesSection() {
    const {message} = AntApp.useApp();
    const {update} = useCompanion();
    const restartIn = useRestartCountdown(update);
    const {data, save} = useSection('updates');
    const [token, setToken] = useState('');
    const [busy, setBusy] = useState(null); // 'check' | 'install' | 'token'
    if (!update || !data?.updates) return null;
    const o = data.updates;
    const channel = o.channel ?? update.channel;

    const run = async (kind, fn, ok) => {
        setBusy(kind);
        try {
            await fn();
            if (ok) message.success(ok);
        } catch (e) {
            message.error(e.message ? `${e.message}.` : NO_ANSWER);
        } finally {
            setBusy(null);
        }
    };
    const saveToken = () => run('token', async () => {
        await post('/api/update/token', {token});
        setToken('');
        await post('/api/update/check', {});
    }, 'Token saved');
    const working = ['downloading', 'installing', 'restarting'].includes(update.busy);
    const status = restartIn != null ? `Restarting in ${restartIn} sec.`
        : update.busy === 'checking' ? 'Checking for updates.'
        : update.busy === 'downloading' ? 'Downloading the update.'
            : update.busy === 'installing' ? 'Installing.'
                : update.error ? update.error
                    : update.available ? `Version ${update.latest.version} is available.`
                        : update.checkedAt ? `${waitingFor(update) ? `Waiting for the next ${waitingFor(update)}` : 'Up to date'} (${when(update.checkedAt)})` : 'Not checked yet.';

    const actions = [
        <Button key="check" size="small" icon={<SyncOutlined/>} loading={busy === 'check' || update.busy === 'checking'}
                onClick={() => run('check', () => post('/api/update/check', {}))}>Check now</Button>,
        update.available ? (update.canInstall
            ? <Button key="inst" size="small" type="primary" loading={busy === 'install' || working}
                      onClick={() => run('install', () => post('/api/update/install', {}))}>Install {update.latest.version}</Button>
            : <Button key="inst" size="small" type="primary" href={update.latest.url} target="_blank">Open release
                page</Button>) : null,
    ];

    return (
        <Section title="Updates" actions={actions}>
            <Row label="Version">
                <Flex vertical align="flex-end">
                    <span className="num">{update.current}</span>
                    <Typography.Text type={update.error ? 'danger' : 'secondary'}
                                     role={update.error ? 'alert' : undefined}>{status}</Typography.Text>
                </Flex>
            </Row>
            <SwitchRow id="upd-on" label="Look for updates" checked={o.enabled}
                       onChange={(enabled) => save({enabled})}/>
            <Typography.Paragraph type="secondary">After a game update, this also downloads a new build of Satiscope’s
                game mod.</Typography.Paragraph>
            <SwitchRow id="upd-auto" label="Install updates without asking" checked={o.auto}
                       disabled={!o.enabled || !update.canInstall} onChange={(auto) => save({auto})}/>
            <Row id="upd-token" label="GitHub token (read-only)" wide>
                <Flex gap={8}>
                    <Input.Password id="upd-token" value={token} autoComplete="off"
                                    placeholder={update.tokenSet ? 'A token is stored' : 'For a private repo'}
                                    onChange={(e) => setToken(e.target.value)}
                                    onPressEnter={() => token && saveToken()}/>
                    <Button disabled={!token} loading={busy === 'token'} onClick={saveToken}>Save token</Button>
                    <Button disabled={!update.tokenSet || busy === 'token'}
                            onClick={() => run('token', () => post('/api/update/token', {token: null}), 'Token removed')}>Remove</Button>
                </Flex>
            </Row>
            <SwitchRow id="upd-early" label="Opt in to early versions" checked={channel !== 'stable'} disabled={working}
                       onChange={(on) => save({channel: on ? 'beta' : 'stable'})}/>
            {channel !== 'stable' ? (
                <div className="setrow setnest">
                    <Radio.Group aria-label="Early versions" className="sv-radios" value={channel} options={EARLY}
                                 disabled={working} onChange={(e) => save({channel: e.target.value})}/>
                </div>
            ) : null}
            <AnnouncementRow/>
        </Section>
    );
}

function BackupsSection() {
    const {message, modal} = AntApp.useApp();
    const {status} = useCompanion();
    const {backups: info, backupsErr: err, setBackups: setInfo, loadBackups: load} = useContext(SettingsCtx);
    const [busy, setBusy] = useState(false);
    const gameRunning = status?.mode !== 'demo' && !!(status?.online || status?.game?.running);

    useEffect(() => {
        if (!info) load();
    }, [info, load]);

    const change = async (patch) => {
        setInfo((old) => ({...old, ...patch}));
        try {
            const d = await post('/api/settings', {backups: patch});
            setInfo((old) => ({...old, ...d.backups, dir: old?.dir}));
            if (d.error) message.warning(d.error);
            else message.success({
                key: 'set-backups',
                content: d.saved ? 'Saved' : 'Applied until the companion stops'
            });
        } catch (e) {
            message.error(`Not saved: ${e.message}.`);
            load();
        }
    };

    const now = async () => {
        setBusy(true);
        try {
            const d = await post('/api/backups/now', {});
            setInfo(d);
            message.success(d.made.length ? `Backed up ${d.made.length === 1 ? '1 save' : `${d.made.length} saves`}` : 'No changes since the last backup');
        } catch (e) {
            message.error(e.message);
        } finally {
            setBusy(false);
        }
    };

    const confirmRestore = (b) => modal.confirm({
        title: `Restore ${b.save} from ${when(b.time)}?`,
        content: 'The current save is backed up first, then overwritten with this copy.',
        okText: 'Restore',
        okButtonProps: {danger: true},
        cancelButtonProps: {type: 'text'},
        centered: true,
        onOk: async () => {
            setBusy(true);
            try {
                const d = await post('/api/backups/restore', {save: b.save, file: b.file});
                setInfo(d);
                message.success(`Restored ${b.save} from ${when(b.time)}`);
            } catch (e) {
                message.error(e.message);
            } finally {
                setBusy(false);
            }
        },
    });

    const off = !info || info.enabled === false;
    const REC = {enabled: true, intervalMin: 30, keep: 20}; // BACKUP_DEFAULTS in src/backups.js
    return (
        <Section title="Backups"
                 actions={<Button size="small" icon={<SaveOutlined/>} loading={busy} disabled={!info || !!info.problem}
                                  onClick={now}>Back up now</Button>}
                 reset={<ResetButton label="backups" disabled={!info || sameAs(info, REC)}
                                     onClick={() => change(REC)}/>}>
            <div onContextMenu={withContext([{
                key: 'now',
                icon: <SaveOutlined/>,
                label: 'Back up now',
                disabled: busy || !info || !!info.problem
            }], () => now())}>
                <SwitchRow id="bk-on" label="Back up saves" checked={!off} disabled={!info}
                           onChange={(v) => change({enabled: v})}/>
                <NumField id="bk-int" label="Check every" min={5} max={1440} step={5} suffix="min"
                          value={info?.intervalMin ?? REC.intervalMin} disabled={off}
                          onCommit={(intervalMin) => change({intervalMin})}/>
                <NumField id="bk-keep" label="Copies kept per save" min={1} max={500}
                          value={info?.keep ?? REC.keep} disabled={off}
                          onCommit={(keep) => change({keep})}/>
                {info?.dir ? (
                    <Row label="Folder">
                        <Typography.Text copyable={{text: info.dir}}
                                         className="num setpath">{info.dir}</Typography.Text>
                    </Row>
                ) : null}
                {err ? <Typography.Text type="secondary">Could not load the backups. {err}</Typography.Text> : null}
                {info?.problem ? <Typography.Paragraph type="secondary">{info.problem}.</Typography.Paragraph> : null}
                <Table size="small" className="settable" rowKey={(b) => `${b.save}/${b.file}`} loading={!info && !err}
                       dataSource={info?.items || []}
                       pagination={{pageSize: 10, hideOnSinglePage: true}}
                       locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No backups yet"/>}}
                       columns={[
                           {title: 'Save', dataIndex: 'save'},
                           {
                               title: 'Saved',
                               dataIndex: 'time',
                               render: (t) => <span className="num" style={{whiteSpace: 'nowrap'}}>{when(t)}</span>,
                               sorter: (a, b) => a.time - b.time,
                               defaultSortOrder: 'descend'
                           },
                           {
                               title: 'Size',
                               dataIndex: 'size',
                               align: 'right',
                               render: (n) => <span className="num" style={{whiteSpace: 'nowrap'}}>{mb(n)}</span>
                           },
                           {
                               title: '',
                               key: 'actions',
                               align: 'right',
                               width: 96,
                               render: (_, b) => (
                                   <Button size="small" disabled={busy || !!info?.problem || gameRunning}
                                           onClick={() => confirmRestore(b)}>Restore</Button>
                               ),
                           },
                       ]}/>
            </div>
        </Section>
    );
}

const metres = (n) => `${Math.round(n).toLocaleString('en-US')} m`;

function RepairSection() {
    const {message, modal} = AntApp.useApp();
    const {status} = useCompanion();
    const [list, setList] = useState(null);
    const [save, setSave] = useState(null);
    const [info, setInfo] = useState(null); // { hub, players } of the picked save, or { error }
    const [busy, setBusy] = useState(false);
    const [removing, setRemoving] = useState(null); // the player of the open removal dialog
    const [understood, setUnderstood] = useState(false);
    const [failed, setFailed] = useState(null); // why the last repair wrote nothing; stays on screen
    const chosen = useRef(false); // you picked the save yourself
    const asked = useRef(0); // only the answer to the newest question about the list counts
    const gameRunning = status?.mode !== 'demo' && !!(status?.online || status?.game?.running);

    const read = async (url) => {
        const r = await fetch(url);
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || `${r.status}`);
        return d;
    };

    const loadList = (keep) => {
        const n = ++asked.current;
        read('/api/repair').then((d) => {
            if (n !== asked.current) return;
            setList(d);
            setSave((s) => ((keep || chosen.current) && d.saves.some((x) => x.id === s) ? s : d.saves[0]?.id ?? null));
        }).catch((e) => n === asked.current && setList({saves: [], problem: e.message}));
    };
    // Again when the game closes, since it may just have written a save: the newest is picked unless you chose one.
    useEffect(() => loadList(false), [gameRunning]);
    const saveTime = list?.saves.find((s) => s.id === save)?.time; // the game may write the same file again

    useEffect(() => {
        if (!save) return undefined;
        let stale = false;
        setInfo(null);
        read(`/api/repair?save=${encodeURIComponent(save)}`)
            .then((d) => stale || setInfo(d), (e) => stale || setInfo({error: e.message}));
        return () => {
            stale = true;
        };
    }, [save, saveTime]);

    const rows = (info?.players || []).map((p, i) => ({
        ...p, label: `Player ${i + 1}`,
        away: info.hub ? Math.hypot(p.x - info.hub.x, p.y - info.hub.y) : null,
        up: info.hub ? p.z - info.hub.z : null
    }));
    const name = list?.saves.find((s) => s.id === save)?.name;

    const confirm = (p) => modal.confirm({
        title: `Move ${p.label} to the HUB?`,
        content: `Satiscope writes "${name} (repaired)" next to your save and puts a copy of the original in your backups.`,
        okText: 'Write repaired save',
        cancelButtonProps: {type: 'text'},
        centered: true,
        onOk: async () => {
            setBusy(true);
        setFailed(null);
            try {
                const d = await post('/api/repair', {save, player: p.id});
                message.success(`Saved as ${d.name}`);
                loadList(true); // the save you repaired stays picked
            } catch (e) {
                setFailed(e.message);
            } finally {
                setBusy(false);
            }
        },
    });

    const remove = async () => {
        setBusy(true);
        setFailed(null);
        try {
            const d = await post('/api/repair', {save, player: removing.id, action: 'remove'});
            message.success(`Saved as ${d.name}`);
            loadList(true); // the save you repaired stays picked
        } catch (e) {
            setFailed(e.message);
        } finally {
            setBusy(false);
            setRemoving(null);
        }
    };

    const carries = (items) => {
        if (!items?.total) return 'Nothing';
        return `${items.total.toLocaleString('en-US')} (${items.top.map((i) => i.name).join(', ')})`;
    };

    if (!list) return <Skeleton active/>;
    return (
        <Section title="Save repair">
            {gameRunning ? <Alert type="warning" showIcon title="Close Satisfactory to repair a save."/> : null}
            {failed ? <Alert type="warning" showIcon closable={{onClose: () => setFailed(null)}} title="No save was written" description={`${failed}.`}/> : null}
            {list.problem ? <Typography.Paragraph type="secondary">{list.problem}.</Typography.Paragraph> : null}
            <Row label="Save" wide>
                <Select aria-label="Save" style={{width: '100%'}} value={save} disabled={busy}
                        onChange={(id) => {
                            chosen.current = true;
                            setSave(id);
                        }}
                        notFoundContent="No saves found"
                        options={list.saves.map((s) => ({value: s.id, label: `${s.name}, ${when(s.time)}`}))}/>
            </Row>
            {info?.error ? <Typography.Paragraph type="secondary">{info.error}.</Typography.Paragraph> : null}
            {info && !info.error && !info.hub ? <Typography.Paragraph type="secondary">This save has no HUB to move a player to.</Typography.Paragraph> : null}
            <Table size="small" className="settable" rowKey="id" loading={!!save && !info} dataSource={rows}
                   pagination={false}
                   locale={{emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={info ? 'No players in this save' : 'Reading the save. A large one takes a while.'}/>}}
                   columns={[
                       {title: 'Player', dataIndex: 'label'},
                       {title: 'Distance from HUB', dataIndex: 'away', render: (v) => <span className="num">{v === null ? '' : metres(v)}</span>},
                       {title: 'Height vs HUB', dataIndex: 'up', render: (v) => <span className="num">{v === null ? '' : `${v > 0 ? '+' : ''}${metres(v)}`}</span>},
                       {title: 'Items carried', dataIndex: 'items', render: carries},
                       {
                           title: '', key: 'actions', align: 'right',
                           render: (_, p) => <Space>
                               <Button size="small" disabled={busy || gameRunning || !info?.hub || !!list.problem}
                                       onClick={() => confirm(p)}>Move to HUB</Button>
                               <Button size="small" disabled={busy || gameRunning || rows.length < 2 || !!list.problem}
                                       onClick={() => {
                                           setUnderstood(false);
                                           setRemoving(p);
                                       }}>Remove</Button>
                           </Space>
                       },
                   ]}/>
            <Typography.Paragraph type="secondary">Repairs go into a new save and your original stays as it is.</Typography.Paragraph>
            <Modal title={`Remove ${removing?.label}?`} open={!!removing} centered okText="Write repaired save"
                   okButtonProps={{disabled: !understood || gameRunning}} cancelButtonProps={{type: 'text'}}
                   confirmLoading={busy} onOk={remove} onCancel={() => busy || setRemoving(null)}>
                <Typography.Paragraph>
                    Satiscope writes "{name} (repaired)" without this player and puts a copy of the original in your backups.
                    The save does not show player names, so check the position and items first.
                </Typography.Paragraph>
                <Checkbox checked={understood} onChange={(e) => setUnderstood(e.target.checked)}>
                    Delete this player's character and everything they carry
                </Checkbox>
            </Modal>
        </Section>
    );
}

function HistorySection() {
    const {data, err, reload, save} = useSection('history');
    if (!data) return err ? <LoadError title="History" err={err} onRetry={reload}/> : <Skeleton active/>;
    if (!data.history) return <Missing title="History" text="Saved history is not available in this companion."/>;

    const d = data.defaults.history;
    const h = data.history;
    return (
        <Section title="History" reset={<ResetButton label="history"
                                                     disabled={h.enabled === d.enabled && h.retentionDays === d.retentionDays}
                                                     onClick={() => save({
                                                         enabled: d.enabled,
                                                         retentionDays: d.retentionDays
                                                     })}/>}>
            <Row id="hist-on" label="Save history">
                <Popconfirm title="Turn history off?"
                            description="Deletes the stored history of every world for good."
                            okText="Turn off and delete" okButtonProps={{danger: true}} cancelText="Keep history"
                            disabled={!h.enabled}
                            onConfirm={() => save({enabled: false, deleteStored: true})}>
                    <Switch id="hist-on" checked={h.enabled} onChange={h.enabled ? undefined : (enabled) => save({
                        enabled,
                        retentionDays: h.retentionDays
                    })}/>
                </Popconfirm>
            </Row>
            <NumField id="hist-days" label="Keep for" suffix="days" min={1} max={3650} value={h.retentionDays}
                      disabled={!h.enabled}
                      onCommit={(retentionDays) => save({enabled: h.enabled, retentionDays})}/>
        </Section>
    );
}

function ForecastSection() {
    const {data, err, reload, save} = useSection('forecast');
    const [errs, setErrs] = useState({});
    if (!data) return err ? <LoadError title="Power forecast" err={err} onRetry={reload}/> : <Skeleton active/>;
    if (!data.forecast) return <Missing title="Power forecast"
                                        text="The forecast is not available in this companion."/>;

    const d = data.defaults.forecast;
    const f = data.forecast;
    const commit = (key) => async (v) => {
        const next = {...f, [key]: v};
        if (next.warnMinutes > next.watchMinutes) {
            setErrs(key === 'watchMinutes' ? {watchMinutes: 'Watch must not be shorter than warn.'} : {warnMinutes: 'Warn must not be longer than watch.'});
            return;
        }
        setErrs({});
        await save(next);
    };
    const num = (id, label, key, min, max) => (
        <NumField id={id} label={label} suffix="min" min={min} max={max} value={f[key]} error={errs[key]}
                  onCommit={commit(key)}/>
    );

    return (
        <Section title="Power forecast"
                 reset={<ResetButton label="power forecast" disabled={sameAs(f, d)} onClick={async () => {
                     setErrs({});
                     await save(d);
                 }}/>}>
            {num('fc-window', 'Trend window', 'windowMin', 10, 1440)}
            {num('fc-watch', 'Watch when the limit is within', 'watchMinutes', 1, 10080)}
            {num('fc-warn', 'Warn when the limit is within', 'warnMinutes', 1, 10080)}
        </Section>
    );
}

/* Doctor: how long Snooze hides a diagnosis (the Snooze buttons on Doctor use it). A browser setting, not a companion one. */
function DoctorSection() {
    const [snooze, setSnooze] = useStore('sc-doc-snooze', SNOOZE_DEFAULT);
    return (
        <Section title="Doctor" reset={<ResetButton label="doctor" disabled={snooze === SNOOZE_DEFAULT}
                                                    onClick={() => setSnooze(SNOOZE_DEFAULT)}/>}>
            <Row id="doc-snooze" label="Snooze for">
                <Select id="doc-snooze" value={snooze} style={{width: 160}}
                        options={SNOOZE_OPTIONS.map(([value, label]) => ({value, label}))} onChange={setSnooze}/>
            </Row>
        </Section>
    );
}

/* Display: when the app may animate. A browser setting (motion.js). */
function DisplaySection() {
    const [motion, setMotion] = useMotion();
    return (
        <Section title="Display" reset={<ResetButton label="display" disabled={motion === MOTION0}
                                                     onClick={() => setMotion(MOTION0)}/>}>
            <Row id="display-motion" label="Animations">
                <Segmented id="display-motion" size="small" value={motion} options={MOTION_OPTIONS} onChange={setMotion}/>
            </Row>
        </Section>
    );
}

/* Map: which problems the map marks and where each level of detail starts. A browser setting, like the map's layers. */
const THRESHOLDS = [
    ['machinesFrom', 'Machines show from', 'px/m'],
    ['detailFrom', 'Belts, poles and names from', 'px/m'],
    ['cluster', 'Merge markers within', 'px'],
];

function MapSection() {
    const [d, setDetail] = useMapDetail();
    const same = THRESHOLDS.every(([k]) => d[k] === DETAIL0[k]) && PROBLEM_TYPES.every(([k]) => d.problems[k] === DETAIL0.problems[k]);
    return (
        <Section title="Map" reset={<ResetButton label="map" disabled={same} onClick={() => setDetail(DETAIL0)}/>}>
            <h3 className="setsub">Problems on the map</h3>
            {PROBLEM_TYPES.map(([k, l]) => <SwitchRow key={k} id={`map-${k}`} label={l} checked={d.problems[k]}
                                                      onChange={(v) => setDetail({...d, problems: {...d.problems, [k]: v}})}/>)}
            <h3 className="setsub">Detail by zoom</h3>
            {THRESHOLDS.map(([k, l, unit]) => {
                const [min, max, step] = RANGES[k];
                return (
                    <Row key={k} id={`map-${k}`} label={l}>
                        <Flex align="center" gap={12}>
                            <Slider id={`map-${k}`} min={min} max={max} step={step} value={d[k]} style={{width: 180}}
                                    ariaLabelForHandle={l} tooltip={{open: false}}
                                    onChange={(v) => setDetail({...d, [k]: v})}/>
                            <span className="num setval">{d[k]} {unit}</span>
                        </Flex>
                    </Row>
                );
            })}
        </Section>
    );
}

/* Overlay: the small always-on-top minimap window (electron/main.cjs). The hotkey field records a key combination. */
const OVERLAY_CORNERS = [{value: 'tl', label: 'Top left'}, {value: 'tr', label: 'Top right'}, {value: 'bl', label: 'Bottom left'}, {value: 'br', label: 'Bottom right'}];

function OverlaySlider({id, label, value, min, max, step, unit, onSave}) {
    const [v, setV] = useState(value);
    useEffect(() => setV(value), [value]);
    return (
        <Row id={id} label={label}>
            <Flex align="center" gap={12}>
                <Slider id={id} min={min} max={max} step={step} value={v} style={{width: 180}} ariaLabelForHandle={label}
                        tooltip={{open: false}} onChange={setV} onChangeComplete={onSave}/>
                <span className="num setval">{v} {unit}</span>
            </Flex>
        </Row>
    );
}

function OverlaySection() {
    const {data, err, reload, save} = useSection('overlay');
    const [hk, setHk] = useState(false);
    if (!data) return err ? <LoadError title="Overlay" err={err} onRetry={reload}/> : <Skeleton active/>;
    if (!data.overlay) return <Missing title="Overlay" text="This companion has no overlay options."/>;
    const o = data.overlay;
    const d = data.defaults.overlay;
    const inApp = /Electron\//.test(navigator.userAgent);
    return (
        <Section title="Overlay"
                 reset={<ResetButton label="overlay" disabled={sameAs(o, {...d, enabled: o.enabled})}
                                     onClick={() => save({...d, enabled: undefined})}/>}>
            {inApp ? null : (
                <Typography.Paragraph type="secondary">
                    The overlay is a window of the Satiscope desktop app. These settings apply when you use it.
                </Typography.Paragraph>
            )}
            <SwitchRow id="ov-on" label="Show overlay" checked={o.enabled} onChange={(v) => save({enabled: v})}/>
            <Row id="ov-key" label="Hotkey" wide>
                <Input id="ov-key" readOnly value={hk ? 'Press the keys' : o.hotkey.replace(/\+/g, ' + ')} style={{width: 180}}
                       onFocus={() => setHk(true)} onBlur={() => setHk(false)}
                       onKeyDown={(e) => {
                           if (e.key === 'Tab') return;
                           e.preventDefault();
                           if (e.key === 'Escape') return e.currentTarget.blur();
                           const h = hotkeyOf(e);
                           if (h) save({hotkey: h}).then(() => e.target.blur());
                       }}/>
                <Typography.Text type="secondary">Click the field, then press the keys. Shows or hides the overlay while the game has focus.</Typography.Text>
            </Row>
            <Row label="Corner">
                <Segmented size="small" value={o.corner} options={OVERLAY_CORNERS} onChange={(v) => save({corner: v})}/>
            </Row>
            <Row label="Display">
                <Segmented size="small" value={o.monitor} onChange={(v) => save({monitor: v})}
                           options={[{value: 'cursor', label: 'Where the mouse is'}, {value: 'primary', label: 'Primary display'}]}/>
            </Row>
            <Row label="Shape">
                <Segmented size="small" value={o.shape} onChange={(v) => save({shape: v})}
                           options={[{value: 'round', label: 'Round'}, {value: 'square', label: 'Square', icon: <BorderOutlined/>}]}/>
            </Row>
            <OverlaySlider id="ov-size" label="Size" value={o.size} min={160} max={600} step={10} unit="px" onSave={(v) => save({size: v})}/>
            <OverlaySlider id="ov-opacity" label="Opacity" value={o.opacity} min={30} max={100} step={5} unit="%" onSave={(v) => save({opacity: v})}/>
            <OverlaySlider id="ov-view" label="Map width" value={o.viewM} min={200} max={4000} step={100} unit="m" onSave={(v) => save({viewM: v})}/>
            <SwitchRow id="ov-turn" label="Turn with player" checked={o.turn} onChange={(v) => save({turn: v})}/>
            <SwitchRow id="ov-click" label="Click through" checked={o.clickThrough} onChange={(v) => save({clickThrough: v})}/>
            <Typography.Paragraph type="secondary" style={{marginTop: 12}}>
                Shows over Satisfactory in borderless or windowed mode, not over exclusive fullscreen. The map is centred on you, with north up unless Turn with player is on. With Click through on, the overlay cannot be clicked, so use the hotkey to hide it. Scroll over it to change the map width.
            </Typography.Paragraph>
        </Section>
    );
}

/* Plugins: folders in the plugin folder (docs/plugins.md). Turning one on shows what it may do and asks first; plugins that are not
   on the curated list carry a warning badge, listed ones a Verified badge. */
const PERM_TEXT = {
    'read:status': 'Read status, alerts and tips',
    'read:live': 'Read live factory data',
    'read:static': 'Read map layers',
    'read:history': 'Read saved history',
    'problems:raise': 'Add problems to the Dashboard',
    'alerts:raise': 'Raise alerts',
    'alerts:deliver': 'Receive every alert',
    'tips:raise': 'Add tips',
    storage: 'Keep files in its own data folder',
};
const permText = (p) => (p.startsWith('net:') ? `Connect to ${p.slice(4)}` : PERM_TEXT[p] ?? p);
const PLUGIN_STATE = {running: 'On', starting: 'Starting', off: 'Off', failed: 'Failed', 'needs-approval': 'Needs approval', broken: 'Has a problem'};

function PluginBadge({p}) {
    return p.badge === 'verified'
        ? <Tag icon={<Tabler name="rosette-discount-check" size={13}/>} style={{margin: 0}}>Verified</Tag>
        : (
            <Tooltip title="This plugin is not on the curated list. Install it only if you trust it.">
                <Tag icon={<Tabler name="alert-triangle" size={13}/>}
                     style={{margin: 0, color: C.orange, borderColor: C.orange, background: 'transparent'}}>Unverified</Tag>
            </Tooltip>
        );
}

function PluginOption({s, onSave}) {
    const key = `${s.key}:${s.value}`;
    if (s.type === 'boolean') return <Switch key={key} aria-label={s.label} checked={s.value} onChange={(v) => onSave(s.key, v)}/>;
    if (s.type === 'number') {
        return <InputNumber key={key} aria-label={s.label} defaultValue={s.value} style={{width: 120}}
                            onBlur={(e) => e.target.value !== '' && Number(e.target.value) !== s.value && onSave(s.key, Number(e.target.value))}/>;
    }
    return <Input key={key} aria-label={s.label} defaultValue={s.value} style={{width: 240}}
                  onBlur={(e) => e.target.value !== s.value && onSave(s.key, e.target.value)}/>;
}

function PluginsSection() {
    const {message, modal} = AntApp.useApp();
    const {plugins} = useCompanion();
    const [busy, setBusy] = useState(null);
    if (!plugins) return <Missing title="Plugins" text="This companion has no plugins."/>;

    const run = async (key, fn) => {
        setBusy(key);
        try {
            await fn();
        } catch (e) {
            message.error(e.message ? `${e.message}.` : NO_ANSWER);
        } finally {
            setBusy(null);
        }
    };
    const patch = (id, body) => post(`/api/plugins/${id}`, body);
    const turnOn = (p) => modal.confirm({
        title: `Turn on ${p.name}?`,
        okText: 'Turn on',
        cancelText: 'Cancel',
        content: (
            <Flex vertical gap={8}>
                {p.badge === 'verified' ? null : (
                    <Typography.Text strong>This plugin is not on the curated list. Install it at your own risk.</Typography.Text>
                )}
                <Typography.Text>{p.permissions.length ? 'It will be allowed to:' : 'It asks for no permissions.'}</Typography.Text>
                <ul style={{margin: 0, paddingLeft: 20}}>{p.permissions.map((x) => <li key={x}>{permText(x)}</li>)}</ul>
            </Flex>
        ),
        onOk: () => run(p.id, () => patch(p.id, {granted: p.permissions, enabled: true})),
    });

    return (
        <Section title="Plugins">
            <SwitchRow id="pl-list" label="Check the curated list" checked={plugins.checkList} disabled={busy === 'list'}
                       onChange={(v) => run('list', () => post('/api/plugins', {checkList: v}))}/>
            <Typography.Paragraph type="secondary" style={{marginTop: 8}}>
                Asks GitHub once a day which plugins are reviewed. Without it, every plugin shows as uncurated.
            </Typography.Paragraph>
            {plugins.checkList && plugins.listError ? <Typography.Text type="danger" role="alert">{plugins.listError}</Typography.Text> : null}
            {plugins.plugins.length === 0 ? (
                <Typography.Paragraph type="secondary">
                    No plugins found. Put a plugin folder in {plugins.dir ?? 'the plugins folder'} and restart Satiscope.
                </Typography.Paragraph>
            ) : plugins.plugins.map((p) => {
                const on = ['running', 'starting', 'failed'].includes(p.state);
                return (
                    <Row key={p.id} wide label={
                        <Flex align="center" gap={8} wrap>
                            <strong>{p.name}</strong>
                            {p.version ? <span className="num">{p.version}</span> : null}
                            {p.state === 'broken' ? null : <PluginBadge p={p}/>}
                        </Flex>
                    }>
                        <Flex vertical gap={8}>
                            {p.description ? <Typography.Text type="secondary">{p.description}</Typography.Text> : null}
                            {p.state === 'broken' ? p.errors.map((e) => <Typography.Text key={e} type="danger">{e}</Typography.Text>) : (
                                <Typography.Text type="secondary">
                                    {p.permissions.length ? `Allowed: ${p.permissions.map(permText).join(', ')}.` : 'Asks for no permissions.'}
                                </Typography.Text>
                            )}
                            {p.state === 'failed' ? <Typography.Text type="danger" role="alert">{p.error}</Typography.Text> : null}
                            {on ? p.settings.map((s) => (
                                <Flex key={s.key} align="center" justify="space-between" gap={12} wrap>
                                    <span>{s.label}</span>
                                    <PluginOption s={s} onSave={(k, v) => run(p.id, () => patch(p.id, {settings: {[k]: v}}))}/>
                                </Flex>
                            )) : null}
                            <Flex align="center" gap={8} wrap>
                                <Switch aria-label={`Turn ${p.name} on`} checked={on} disabled={p.state === 'broken' || busy === p.id}
                                        onChange={(v) => (v ? turnOn(p) : run(p.id, () => patch(p.id, {enabled: false})))}/>
                                <span>{PLUGIN_STATE[p.state] ?? p.state}</span>
                                {p.state === 'failed' ? (
                                    <Button size="small" icon={<SyncOutlined/>} loading={busy === p.id}
                                            onClick={() => run(p.id, () => post(`/api/plugins/${p.id}/restart`, {}))}>Restart</Button>
                                ) : null}
                                {p.page && p.state === 'running' ? (
                                    <Button size="small" onClick={() => {
                                        window.location.hash = `/plugin?show=${encodeURIComponent(p.id)}`;
                                    }}>Open page</Button>
                                ) : null}
                            </Flex>
                        </Flex>
                    </Row>
                );
            })}
        </Section>
    );
}

/* Cache: the game data kept for when the game is off (src/laststate.js). */
function CacheSection() {
    const {message} = AntApp.useApp();
    const [busy, setBusy] = useState(false);
    const clear = async () => {
        setBusy(true);
        try {
            await post('/api/cache/clear', {});
            message.success('Cache cleared');
        } catch (e) {
            message.error(`Not cleared: ${e.message}.`);
        } finally {
            setBusy(false);
        }
    };
    return (
        <Section title="Cache">
            <Row label="Saved game data">
                <Popconfirm title="Clear the cache?" okText="Clear" cancelButtonProps={{type: 'text'}} onConfirm={clear}>
                    <Button loading={busy}>Clear cache</Button>
                </Popconfirm>
            </Row>
            <Typography.Paragraph type="secondary">
                Satiscope keeps the last data from the game to show while it is off. History, tasks, settings and backups stay when you clear it.
            </Typography.Paragraph>
        </Section>
    );
}

const SECTIONS = [
    {key: 'alerts', label: 'Alerts', View: AlertsSection},
    {key: 'display', label: 'Display', View: DisplaySection},
    {key: 'map', label: 'Map', View: MapSection},
    {key: 'overlay', label: 'Overlay', View: OverlaySection},
    {key: 'doctor', label: 'Doctor', View: DoctorSection},
    {key: 'updates', label: 'Updates', View: UpdatesSection},
    {key: 'backups', label: 'Backups', View: BackupsSection},
    {key: 'repair', label: 'Save repair', View: RepairSection},
    {key: 'history', label: 'History', View: HistorySection},
    {key: 'cache', label: 'Cache', View: CacheSection},
    {key: 'forecast', label: 'Power forecast', View: ForecastSection},
    {key: 'plugins', label: 'Plugins', View: PluginsSection},
];

const KEY = 'sc-settings-section';
const read = () => {
    try {
        return localStorage.getItem(KEY);
    } catch {
        return null;
    }
};

export default function Settings() {
    const {message} = AntApp.useApp();
    const {update, overlay} = useCompanion();
    const wide = Grid.useBreakpoint().md !== false;
    const [data, setData] = useState(null);
    const [err, setErr] = useState(null);
    const [backups, setBackups] = useState(null);
    const [backupsErr, setBackupsErr] = useState(null);

    const reload = useCallback(() => fetch('/api/settings').then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
    }).then((d) => {
        setData(d);
        setErr(null);
    }).catch(() => {
        const msg = `Could not read the settings. ${NO_ANSWER}`;
        setErr(msg);
        message.error(msg);
    }), [message]);

    const loadBackups = useCallback(() => fetch('/api/backups').then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
    }).then((d) => {
        setBackups(d);
        setBackupsErr(null);
    }).catch(() => setBackupsErr(NO_ANSWER)), []);

    useEffect(() => {
        reload();
    }, [reload]);
    useEffect(() => { // the overlay's hotkey changes its switch
        if (overlay) setData((d) => d && {...d, overlay});
    }, [overlay]);

    const sections = SECTIONS.filter((s) => s.key !== 'updates' || update);
    const [key, setKey] = useState(() => (SECTIONS.some((s) => s.key === read()) ? read() : 'alerts'));
    const pick = (k) => {
        setKey(k);
        try {
            localStorage.setItem(KEY, k);
        } catch { /* storage blocked: the choice just is not remembered */
        }
    };
    const current = sections.find((s) => s.key === key) || sections[0];
    const {View} = current;

    return (
        <SettingsCtx.Provider value={{data, err, setData, reload, backups, backupsErr, setBackups, loadBackups}}>
            <div className="setlay">
                <Menu className="setnav" mode={wide ? 'inline' : 'horizontal'} selectedKeys={[current.key]}
                      aria-label="Settings sections"
                      items={sections.map(({key: k, label}) => ({key: k, label}))}
                      onClick={(e) => pick(e.key)}/>
                <div className="setbody">
                    <View/>
                </div>
            </div>
        </SettingsCtx.Provider>
    );
}
