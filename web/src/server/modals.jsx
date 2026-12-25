// The Server page's dialogs: settings, and the confirmations for restart, load, restore and upload.
import {useEffect, useState} from 'react';
import {App as AntApp, Button, Checkbox, Divider, Flex, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Switch, Typography} from 'antd';
import {addressOf, getServer, isAway, playtime, postServer, useAct, when} from './shared.jsx';

const row = (label, control) => <Flex key={label} justify="space-between" align="center" gap={16} className="sv-row"><span>{label}</span>{control}</Flex>;
const head = (t) => <Typography.Title level={5} className="sv-sect">{t}</Typography.Title>;
const people = (n) => (n === 1 ? '1 player is' : `${n} players are`);
const ALERTS = [['off', 'Server not reachable'], ['slow', 'Running slow'], ['noAutosave', 'No autosave while people play'], ['join', 'A player joins'], ['back', 'Server is back after being unreachable'], ['full', 'Server is full']];
const AUTO_LABEL = 'The server starts again by itself after it shuts down';
const AUTOSAVES = [300, 600, 900, 1800];

function SettingsForm({s, onClose, reconnect}) {
    const act = useAct();
    const [busy, setBusy] = useState(false);
    const [start] = useState(() => ({
        autosaveSec: s.options?.autosaveSec, autosaveOnLeave: !!s.options?.autosaveOnLeave, autoPause: !!s.options?.autoPause,
        live: !!s.live, startKind: s.start?.kind ?? '', startUser: s.start?.user ?? '', startName: s.start?.name ?? '', startPort: s.start?.port ?? 22,
        autoRestart: s.autoRestart, every: s.backup.enabled ? s.backup.intervalMin : 0, keep: s.backup.keep, alerts: s.alerts,
    }));
    const [v, setV] = useState(start);
    const set = (k, x) => setV((o) => ({...o, [k]: x}));
    const canWrite = !!s.options && !isAway(s);
    const toggle = (k, label, disabled) => <Switch size="small" checked={v[k]} disabled={disabled} onChange={(x) => set(k, x)} aria-label={label}/>;
    const choose = (k, label, options, disabled) => <Select value={v[k]} onChange={(x) => set(k, x)} aria-label={label} disabled={disabled} style={{width: 160}} options={options}/>;
    const save = async () => {
        setBusy(true);
        const changed = {};
        for (const k of ['autosaveSec', 'autosaveOnLeave', 'autoPause']) if (canWrite && v[k] !== start[k]) changed[k] = v[k];
        const startOn = v.startKind ? {kind: v.startKind, user: v.startUser, name: v.startName, port: v.startPort} : null;
        let ok = await act('settings', {live: v.live, start: startOn, autoRestart: v.autoRestart, backup: {enabled: v.every > 0, ...(v.every > 0 ? {intervalMin: v.every} : {}), keep: v.keep}, alerts: v.alerts},
            Object.keys(changed).length ? undefined : 'Server settings saved');
        if (ok && Object.keys(changed).length) ok = await act('options', changed, 'Server settings saved');
        setBusy(false);
        if (ok) onClose();
    };
    const intervals = [...new Set([...AUTOSAVES, v.autosaveSec])].filter(Boolean)
        .map((x) => ({value: x, label: `${Math.round(x / 60)} min`, disabled: !AUTOSAVES.includes(x)}));
    const backups = [...new Set([0, 15, 30, 60, v.every])].map((x) => ({value: x, label: !x ? 'Off' : x === 60 ? 'Every hour' : `Every ${x} min`}));
    return (
        <>
            {head('On the server')}
            {row('Autosave every', choose('autosaveSec', 'Autosave every', intervals, !canWrite))}
            {row('Autosave when a player leaves', toggle('autosaveOnLeave', 'Autosave when a player leaves', !canWrite))}
            {row('Pause when nobody is connected', toggle('autoPause', 'Pause when nobody is connected', !canWrite))}
            {row(AUTO_LABEL, toggle('autoRestart', AUTO_LABEL))}
            <Divider/>
            {head('Factory')}
            {row('Read it live from FRM on the server', toggle('live', 'Read the factory live from FRM on the server'))}
            <Divider/>
            {head('Starting a stopped server')}
            {row('Start with', choose('startKind', 'Start with', [{value: '', label: 'Off'}, {value: 'docker', label: 'Docker over SSH'}, {value: 'systemd', label: 'systemd over SSH'}]))}
            {v.startKind ? (
                <>
                    {row('SSH user', <Input value={v.startUser} onChange={(e) => set('startUser', e.target.value)} aria-label="SSH user" style={{width: 160}}/>)}
                    {row(v.startKind === 'docker' ? 'Container name' : 'Service name',
                        <Input value={v.startName} onChange={(e) => set('startName', e.target.value)} aria-label={v.startKind === 'docker' ? 'Container name' : 'Service name'} style={{width: 160}}/>)}
                    {row('SSH port', <InputNumber value={v.startPort} onChange={(x) => set('startPort', x ?? 22)} min={1} max={65535} aria-label="SSH port" style={{width: 160}}/>)}
                    <div className="sub">Uses your own SSH key. Log in once by hand first, without a password prompt.</div>
                </>
            ) : null}
            <Divider/>
            {head('Backups to this PC')}
            {row('Back up', choose('every', 'Back up', backups))}
            {row('Keep', <InputNumber value={v.keep} onChange={(x) => set('keep', x ?? 1)} min={1} max={500} suffix="copies" style={{width: 160}} aria-label="Copies to keep"/>)}
            <Divider/>
            {head('Alerts')}
            {ALERTS.map(([k, label]) => row(label, <Switch size="small" checked={v.alerts[k]} onChange={(x) => set('alerts', {...v.alerts, [k]: x})} aria-label={label}/>))}
            <Divider/>
            {head('Connection')}
            {row('Address', <span className="num">{addressOf(s.address)}</span>)}
            {row('Token', <Button size="small" onClick={reconnect}>Replace token</Button>)}
            {row('This server', (
                <Popconfirm title="Remove the connection?" description="The token and this server's history are deleted from this PC. Backups stay." okText="Remove" cancelText="Cancel"
                            onConfirm={() => act('remove', {}, 'Connection removed').then((ok) => ok && onClose())}>
                    <Button size="small" danger>Remove</Button>
                </Popconfirm>
            ))}
            <Flex justify="flex-end" gap={8} className="sv-gap">
                <Button type="text" onClick={onClose}>Cancel</Button>
                <Button type="primary" loading={busy} onClick={save}>Save changes</Button>
            </Flex>
        </>
    );
}

export function SettingsModal({s, open, onClose, reconnect}) {
    return (
        <Modal open={open} onCancel={onClose} centered width={520} title="Server settings" footer={null} destroyOnHidden>
            <SettingsForm s={s} onClose={onClose} reconnect={reconnect}/>
        </Modal>
    );
}

/* Everything that disconnects players or replaces the running world is confirmed here, with the player count on screen;
   the companion refuses when that count has changed meanwhile. */
export function ConfirmModal({s, q, onClose}) {
    const act = useAct();
    const players = s.state?.players ?? 0;
    const [busy, setBusy] = useState(false);
    const [mode, setMode] = useState('empty');
    const [auto, setAuto] = useState(s.autoRestart);
    const [saveFirst, setSaveFirst] = useState(true);
    const [loadNow, setLoadNow] = useState(false);
    const [local, setLocal] = useState([]);
    const [localErr, setLocalErr] = useState(false);
    const [world, setWorld] = useState(null);
    useEffect(() => {
        if (q.kind === 'upload') {
            setLocalErr(false);
            getServer('local').then(setLocal, () => {
                setLocal([]);
                setLocalErr(true);
            });
        }
    }, [q.kind]);

    const run = async (action, body, done) => {
        setBusy(true);
        const ok = await act(action, body, done);
        setBusy(false);
        if (ok) onClose();
    };
    const sure = {confirm: true, players};
    const r = q.row;
    let title;
    let body;
    let label;
    let go;
    let off = isAway(s);
    if (q.kind === 'restart') {
        title = 'Restart the server';
        label = 'Restart';
        off = !auto || (isAway(s) && mode === 'now');
        body = (
            <Flex vertical gap={12}>
                <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} className="sv-radios" options={[
                    {value: 'empty', label: 'When everyone has left'},
                    {value: 'now', label: players ? `Now. ${people(players)} disconnected.` : 'Now'},
                ]}/>
                <div className="sub">The world is saved first.</div>
                {s.autoRestart ? null : <Checkbox checked={auto} onChange={(e) => setAuto(e.target.checked)}>{AUTO_LABEL} (in Docker: a restart policy)</Checkbox>}
            </Flex>
        );
        go = async () => {
            setBusy(true);
            if (!s.autoRestart && !(await act('settings', {autoRestart: true}))) return setBusy(false);
            return run('restart', {when: mode, ...sure}, mode === 'empty' ? 'The server restarts when everyone has left' : 'Saved, now restarting');
        };
    } else if (q.kind === 'load') {
        title = `Load ${r.name}?`;
        label = 'Load';
        body = (
            <>
                <p>Saved {when(r.time).toLowerCase()}, {playtime(r.playSeconds)} played. {players ? `${people(players)} disconnected while it loads.` : 'Nobody is connected.'}</p>
                <Checkbox checked={saveFirst} onChange={(e) => setSaveFirst(e.target.checked)}>Save the current world first</Checkbox>
            </>
        );
        go = () => run('load', {key: r.key, saveFirst, ...sure}, 'Loading the save');
    } else if (q.kind === 'delete') {
        title = `Delete ${r.name}?`;
        label = 'Delete';
        body = <p>Saved {when(r.time).toLowerCase()}. It is deleted from the server. A copy is kept on this PC.</p>;
        go = () => run('delete-save', {key: r.key, time: r.time, confirm: true}, 'Save deleted from the server');
    } else if (q.kind === 'start') {
        title = 'Start the server';
        label = 'Start';
        off = !s.canStart;
        body = <p>Runs <Typography.Text code>{s.start?.kind === 'docker' ? `docker start ${s.start.name}` : `systemctl start ${s.start?.name}`}</Typography.Text> on <span className="num">{s.address?.host}</span> over SSH.</p>;
        go = () => run('start', {confirm: true}, 'Starting the server');
    } else {
        const restore = q.kind === 'restore';
        title = restore ? 'Put this backup back on the server?' : 'Upload a save';
        label = restore ? 'Restore' : 'Upload';
        off = isAway(s) || (!restore && !world);
        const loadBox = <Checkbox checked={loadNow} onChange={(e) => setLoadNow(e.target.checked)}>Load it now. The current world is saved first{players ? ` and ${people(players)} disconnected` : ''}.</Checkbox>;
        body = restore ? (
            <><p>{r.name}, saved {when(r.time).toLowerCase()}.</p>{loadBox}</>
        ) : (
            <Form layout="vertical">
                <Form.Item label="Save from this PC"
                           validateStatus={localErr ? 'error' : undefined}
                           help={localErr ? 'Could not read saves from this PC.' : undefined}
                           extra={world ? `The server lists it under ${world}.` : null}>
                    <Select value={world} onChange={setWorld} aria-label="Save from this PC" placeholder="Pick a world"
                            options={local.map((w) => ({value: w.name, label: `${w.name}, saved ${when(w.time).toLowerCase()}`}))}/>
                </Form.Item>
                {loadBox}
            </Form>
        );
        go = () => run('upload', {...(restore ? {copy: r.copy} : {world}), load: loadNow, saveFirst: true, ...sure}, loadNow ? 'Uploaded, now loading' : 'Save uploaded');
    }
    return (
        <Modal open centered width={440} title={title} onCancel={onClose} footer={
            <Flex justify="flex-end" gap={8}>
                <Button type="text" onClick={onClose}>Cancel</Button>
                <Button type="primary" loading={busy} disabled={off} onClick={go}>{label}</Button>
            </Flex>
        }>
            {body}
        </Modal>
    );
}

function InstallFrmBody({s, onClose}) {
    const {message} = AntApp.useApp();
    const [checking, setChecking] = useState(false);
    const [opening, setOpening] = useState(false);
    const [missingSmm, setMissingSmm] = useState(false);
    const host = s.address?.host;
    const openSmm = async () => {
        setOpening(true);
        try {
            const d = await postServer('frm-install');
            if (d.result?.opened) message.info('Opened Satisfactory Mod Manager');
            else setMissingSmm(true);
        } catch (e) {
            message.error(`${String(e.message).replace(/\.$/, '')}.`);
        } finally {
            setOpening(false);
        }
    };
    const checkAgain = async () => {
        setChecking(true);
        try {
            const d = await postServer('refresh');
            if (d.server?.frm) {
                message.success('Ficsit Remote Monitoring detected');
                onClose();
            } else {
                message.info(`FRM is still not answering${host ? ` on ${host}:8080` : ''}`);
            }
        } catch (e) {
            message.error(`${String(e.message).replace(/\.$/, '')}.`);
        } finally {
            setChecking(false);
        }
    };
    return (
        <>
            <ol className="sv-howto">
                <li>In <b>Satisfactory Mod Manager</b>, select your dedicated server profile (or add the server under Server Manager) and install <b>Ficsit Remote Monitoring</b>. For Docker containers with a mod list, add <Typography.Text code copyable>FicsitRemoteMonitoring</Typography.Text>.</li>
                <li>Switch on FRM’s web server autostart (<Typography.Text code>FicsitRemoteMonitoring.uWS.Autostart</Typography.Text>) or run <Typography.Text code>/frm http start</Typography.Text>, and allow port <span className="num">8080</span>{host ? <> on <span className="num">{host}</span></> : ''} from this PC.</li>
                <li>Restart the server if needed, then click <b>Check again</b>.</li>
            </ol>
            {missingSmm ? (
                <p className="sub">
                    Satisfactory Mod Manager was not found on this PC. Download it from{' '}
                    <a href="https://smm.ficsit.app/" target="_blank" rel="noopener noreferrer">smm.ficsit.app</a>.
                </p>
            ) : null}
            <Flex justify="flex-end" gap={8} className="sv-gap">
                <Button type="text" onClick={onClose}>Close</Button>
                {s.canInstallFrm && !missingSmm
                    ? <Button loading={opening} onClick={openSmm}>Open Mod Manager</Button>
                    : <Button href="https://smm.ficsit.app/" target="_blank" rel="noopener noreferrer">Get Mod Manager</Button>}
                <Button type="primary" loading={checking} onClick={checkAgain}>Check again</Button>
            </Flex>
        </>
    );
}

export function InstallFrmModal({s, open, onClose}) {
    return (
        <Modal open={open} onCancel={onClose} centered width={500} title="Install Ficsit Remote Monitoring" footer={null} destroyOnHidden>
            <InstallFrmBody s={s} onClose={onClose}/>
        </Modal>
    );
}
