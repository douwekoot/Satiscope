// Sharing on the Multiplayer page: the state (useSharing) and two cards. ShareCard has the one switch (share port and
// tunnel together), the way from this PC to friends, the link for everyone and the options; FriendsCard the invite links.
// The way is a tunnel or, once there is a relay (info.relayAvailable), satiscope.app.
// Each world has its own state: `world` goes along with every request, so a click never lands on another world.
// Reads GET /api/share?world= (every 5 s while on, 15 s while off); changes go through POST /api/share/*. Errors come as {error}.
import {useCallback, useEffect, useRef, useState} from 'react';
import {App as AntApp, Button, Card, Dropdown, Empty, Flex, Input, Modal, Radio, Segmented, Select, Skeleton, Switch, Table, Typography} from 'antd';
import {CopyOutlined, EllipsisOutlined, ExclamationCircleFilled, PlusOutlined} from '@ant-design/icons';
import {CloudflaredConfirmModal, CloudflaredInstallButton, CloudflaredProgress, SHARE_GUIDE as GUIDE, useCloudflared} from '../cloudflared.jsx';
import {untilOff} from '../sharebanner.jsx';
import {useWide} from '../parts.jsx';
import {Tabler} from '../tabler.jsx';
import {isShared} from '../worldscope.js';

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

const EVERYONE = {id: 'everyone'}; // the link that is not a friend's: guests, with the access picked for them
const NO_ANSWER = 'No answer from the companion. Check that it is running.';
const PLAIN_STOP = 'The tunnel stopped. Start it again.'; // src/tunnel.js: says no more than the drawing and its button
const PLAIN_WAIT = 'Waiting for Cloudflare to publish the address. This can take 20 minutes.'; // the same, until it is overdue
const DAY = 864e5;
const DAYS = [1, 3, 7, 14, 30];
const HOURS = [[0, 'Never'], [1, '1 hour'], [2, '2 hours'], [4, '4 hours'], [8, '8 hours']];

const nearest = (x) => DAYS.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a), DAYS[0]);
const ago = (t, now) => {
    const m = Math.round((now - t) / 6e4);
    if (m < 1) return 'Just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} h ago` : new Date(t).toLocaleDateString([], {dateStyle: 'medium'});
};
const left = (t, now) => {
    if (t === null) return 'No end date';
    const ms = t - now;
    if (ms < DAY) return `${Math.max(1, Math.round(ms / 36e5))} h`;
    const d = Math.round(ms / DAY);
    return `${d} ${d === 1 ? 'day' : 'days'}`;
};

function AddFriend({world, expiryDays, onClose, onMade, copy}) {
    const {message} = AntApp.useApp();
    const [name, setName] = useState('');
    const [scope, setScope] = useState('read');
    const [days, setDays] = useState(nearest(expiryDays));
    const [busy, setBusy] = useState(false);
    const [link, setLink] = useState(null);
    const create = async () => {
        setBusy(true);
        try {
            const d = await post('/api/share/invite', {world, name: name.trim(), scope, days});
            setLink(d.link);
            onMade(d);
        } catch (e) {
            message.error(e.message || NO_ANSWER);
        } finally {
            setBusy(false);
        }
    };
    return (
        <Modal open title={link ? `Link for ${name.trim()}` : 'Add friend'} onCancel={onClose} footer={null}
               centered width={480} destroyOnClose>
            {link ? (
                <>
                    <Flex gap={8}>
                        <Input readOnly value={link} aria-label="Friend link"/>
                        <Button icon={<CopyOutlined/>} onClick={() => copy(link, 'Link copied')}>Copy</Button>
                    </Flex>
                    <Typography.Paragraph type="secondary" style={{marginTop: 8}}>
                        It must be opened within 24 hours. You can copy it again from the list.
                    </Typography.Paragraph>
                    <Flex justify="flex-end" style={{marginTop: 20}}>
                        <Button onClick={onClose}>Done</Button>
                    </Flex>
                </>
            ) : (
                <>
                    <Flex vertical gap={4} style={{marginBottom: 16}}>
                        <Typography.Text type="secondary">Name</Typography.Text>
                        <Input value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)}/>
                    </Flex>
                    <Flex vertical gap={4} style={{marginBottom: 16}}>
                        <Typography.Text type="secondary">Access</Typography.Text>
                        <Segmented size="small" style={{alignSelf: 'flex-start'}} value={scope} onChange={setScope} options={[
                            {label: 'View', value: 'read'},
                            {label: 'Edit Work', value: 'board'},
                        ]}/>
                    </Flex>
                    <Flex vertical gap={4} style={{marginBottom: 16}}>
                        <Typography.Text type="secondary">Link works for</Typography.Text>
                        <Select value={days} style={{width: 160}} onChange={setDays}
                                options={[...DAYS.map((d) => ({value: d, label: `${d} ${d === 1 ? 'day' : 'days'}`})), {value: 0, label: 'No end date'}]}/>
                    </Flex>
                    <Flex justify="flex-end" gap={8} style={{marginTop: 20}}>
                        <Button type="text" onClick={onClose}>Cancel</Button>
                        <Button type="primary" disabled={!name.trim()} loading={busy} onClick={create}>Create link</Button>
                    </Flex>
                </>
            )}
        </Modal>
    );
}

/** The state of sharing one world and what the cards can do with it. */
export function useSharing(world) {
    const {message} = AntApp.useApp();
    const [info, setInfo] = useState(null);
    const [err, setErr] = useState(null);
    const [now, setNow] = useState(() => Date.now());
    const [looking, setLooking] = useState(true); // for cloudflared on this PC
    const [switching, setSwitching] = useState(false);
    const checked = useRef(false);
    const on = !!info?.on;

    const load = useCallback(() => fetch(`/api/share${world ? `?world=${encodeURIComponent(world)}` : ''}`).then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
    }).then((d) => {
        setInfo(d);
        setErr(null);
        setNow(Date.now());
    }).catch(() => setErr(NO_ANSWER)), [world]);

    const starting = info?.tunnel?.state === 'starting' || (on && info.via === 'relay' && info.relay.state === 'connecting');
    useEffect(() => {
        load();
        const t = setInterval(load, starting ? 1000 : on ? 5000 : 15000);
        return () => clearInterval(t);
    }, [load, on, starting]);

    /* Each response is the share info, or {info} for the answers that also carry a link. */
    const apply = useCallback((d) => {
        const next = d?.info ?? d;
        if (next && 'on' in next) setInfo(next);
        return d;
    }, []);
    const checkTunnel = useCallback(() => post('/api/share/tunnel', {world, action: 'check'}).then(apply).catch(() => {}), [apply, world]);

    const act = (url, body, ok) => post(url, {...body, world}).then(apply).then(() => {
        if (ok) message.success(ok);
        return true;
    }).catch((e) => {
        message.error(e.message || NO_ANSWER);
        return false;
    });
    const startTunnel = () => act('/api/share/tunnel', {action: 'start'});
    const cf = useCloudflared({
        onInstalled: async () => {
            await checkTunnel();
            if (on && info.via !== 'relay' && !info.address) await startTunnel(); // it was the missing step
        },
        onRemoved: load,
    });
    const copy = (text, ok) => navigator.clipboard.writeText(text)
        .then(() => message.success(ok))
        .catch(() => message.error('Could not copy. Select the text and copy it by hand.'));

    /* The companion looks for cloudflared only when asked. Once per visit, so one installed by hand is found too. */
    useEffect(() => {
        if (!info || info.world === null || checked.current) return;
        checked.current = true;
        if (info.tunnel?.found === true) setLooking(false);
        else checkTunnel().finally(() => setLooking(false));
    }, [info, checkTunnel]);

    // Is there something for a link to lead to? Through satiscope.app the address is always there.
    const address = !on ? null : info.via === 'relay' ? 'relay' : info.address;

    // "Copy link" gives the same link again; "Make new link" replaces it and the old one stops working.
    const getLink = (inv, what) => post(`/api/share/${what}`, {world, id: inv.id})
        .then((d) => {
            apply(d);
            return copy(d.link, what === 'rotate' ? 'New link copied. The old one no longer works.'
                : d.renewed ? 'A new link was copied. The earlier one no longer works.' : 'Link copied');
        })
        .catch((e) => message.error(e.message || NO_ANSWER));

    const toggle = (v) => {
        setSwitching(true);
        return act(v ? '/api/share/start' : '/api/share/stop', v ? {tunnel: true} : {}).finally(() => setSwitching(false));
    };
    /* Your own tunnel takes the place of Cloudflare's, and the other way round. */
    const saveAddress = async (url) => {
        const ok = await act('/api/share/address', {url: url || null}, url ? 'Address saved' : 'Address removed');
        if (!ok || !on) return ok;
        if (!url) await startTunnel();
        else if (['running', 'starting'].includes(info.tunnel?.state)) await act('/api/share/tunnel', {action: 'stop'});
        return true;
    };
    /* `way`: 'relay' (satiscope.app), or a tunnel with `url` as your own address ('' for Cloudflare's). */
    const saveWay = async (way, url) => {
        const via = way === 'relay' ? 'relay' : 'tunnel';
        if (info.relayAvailable && info.via !== via && !await act('/api/share/options', {via})) return false;
        if (way === 'relay') return true;
        return info.relayAvailable && url === own ? true : saveAddress(url);
    };
    const own = info?.address && !info.addressFromTunnel ? info.address : '';

    return {
        world, info, now, on, address, own, looking, switching, cf, act, apply, copy, getLink, toggle, startTunnel, saveWay,
        failed: (!info && err) || (!cf.info && cf.loadErr) || null,
        ready: !!info && !!cf.info,
        retry: () => {
            load();
            cf.reload();
        },
    };
}

/* What the tunnel step of the drawing says, and what helps: {text, bad, act}. */
function tunnelState({info, on, address, looking, cf}) {
    if (info.via === 'relay') {
        if (!on) return {};
        return info.relay.state === 'on' ? {open: true} : {text: 'Connecting', bad: !!info.relay.error};
    }
    const t = info.tunnel || {};
    if (cf.info.busy === 'downloading') return {text: 'Installing', act: 'progress'};
    if (cf.info.busy === 'removing') return {text: 'Removing'};
    if (!on) return {};
    if (t.state === 'waiting') return {text: 'Waiting for Cloudflare, up to 20 min', overdue: t.message !== PLAIN_WAIT};
    if (address) return {open: true};
    if (t.state === 'starting') return {text: 'Starting'};
    if (t.found !== true && !cf.info.installed) {
        return looking ? {text: 'Checking'} : {bad: true, text: 'Not installed', act: 'install'};
    }
    return {bad: true, text: 'Stopped', act: 'start'};
}

/** The way from this PC through the tunnel or satiscope.app to friends: filled as far as it works. */
function Route({on, step, middle}) {
    const NODES = [['device-desktop', 'Your PC'], ['cloud', middle], ['users', 'Friends']];
    const lit = [on, step.open, step.open];
    return (
        <div className="shroute">
            {NODES.map(([icon, name], i) => (
                <div key={name} className={`shnode${lit[i] ? ' lit' : ''}${i === 1 && step.bad ? ' bad' : ''}`}>
                    <span className="shicon" aria-hidden="true"><Tabler name={icon} size={24}/></span>
                    <span>{name}</span>
                    {i === 1 && step.text ? <span className={step.bad ? 'attn' : 'sub'} role="status">
                        {step.bad ? <><ExclamationCircleFilled aria-hidden="true"/> </> : null}{step.text}</span> : null}
                </div>
            ))}
            <i className={`shpipe p1${on ? ' lit' : ''}`}/>
            <i className={`shpipe p2${step.open ? ' lit' : ''}`}/>
        </div>
    );
}

/** One address in a window: the Discord webhook or your own tunnel. */
function AddressModal({title, label, placeholder, value = '', onSave, onClose}) {
    const [v, setV] = useState(value);
    const [busy, setBusy] = useState(false);
    const save = async () => {
        setBusy(true);
        if (await onSave(v.trim())) onClose();
        else setBusy(false);
    };
    return (
        <Modal open centered width={480} title={title} onCancel={onClose} okText="Save" onOk={save} confirmLoading={busy}
               okButtonProps={{disabled: !v.trim() || v.trim() === value}} cancelButtonProps={{type: 'text'}}>
            <Flex vertical gap={4}>
                <Typography.Text type="secondary">{label}</Typography.Text>
                <Input autoFocus value={v} placeholder={placeholder} aria-label={label} onChange={(e) => setV(e.target.value)} onPressEnter={save}/>
            </Flex>
        </Modal>
    );
}

/** The way friends come in: satiscope.app (once there is a relay), Cloudflare's tunnel, or an address of your own. */
function TunnelModal({s, onClose}) {
    const {cf, own, on, info} = s;
    const relayed = info.via === 'relay';
    const [kind, setKind] = useState(relayed ? 'relay' : own ? 'own' : 'cf');
    const [url, setUrl] = useState(own);
    const [busy, setBusy] = useState(false);
    const want = kind === 'own' ? url.trim() : '';
    const save = async () => {
        setBusy(true);
        if (await s.saveWay(kind, want)) onClose();
        else setBusy(false);
    };
    const inst = cf.info.installed;
    return (
        <Modal open centered width={480} title={info.relayAvailable ? 'Sharing through' : 'Tunnel'} onCancel={onClose} okText="Save" onOk={save}
               confirmLoading={busy} cancelButtonProps={{type: 'text'}}
               okButtonProps={{disabled: kind === 'relay' ? relayed : (kind === 'own' && !want) || (!relayed && want === own)}}>
            <Flex vertical gap={12}>
                {info.relayAvailable ? (
                    <Radio checked={kind === 'relay'} disabled={on && !relayed} onChange={() => setKind('relay')}>satiscope.app</Radio>
                ) : null}
                <Flex justify="space-between" align="center">
                    <Radio checked={kind === 'cf'} disabled={on && relayed} onChange={() => setKind('cf')}>Cloudflare Tunnel{inst ? <span className="sub num"> {inst.version}</span> : null}</Radio>
                    {inst ? <Button size="small" disabled={!!cf.info.busy} onClick={cf.confirmRemove}>Remove</Button> : null}
                </Flex>
                <Radio checked={kind === 'own'} disabled={on && relayed} onChange={() => setKind('own')}>Your own tunnel</Radio>
                {kind === 'own' ? (
                    <>
                        <Input value={url} placeholder="https://" aria-label="Address of your own tunnel" onChange={(e) => setUrl(e.target.value)}/>
                        <Typography.Text type="secondary">Point it at http://127.0.0.1:{s.info.options.port}</Typography.Text>
                    </>
                ) : null}
                {info.relayAvailable && on ? <Typography.Text type="secondary">Turn sharing off to switch between satiscope.app and a tunnel.</Typography.Text> : null}
            </Flex>
        </Modal>
    );
}

function Row({label, children}) {
    return <div className="shrow"><span>{label}</span><span>{children}</span></div>;
}

export function ShareCard({s}) {
    const {info, on, address, cf, act} = s;
    const [open, setOpen] = useState(null); // 'discord' | 'tunnel'
    if (s.failed || !s.ready) {
        return (
            <Card size="small" title="Sharing">
                {s.failed ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span role="alert">{s.failed}</span>}>
                        <Button size="small" onClick={s.retry}>Try again</Button>
                    </Empty>
                ) : <Skeleton active paragraph={{rows: 4}}/>}
            </Card>
        );
    }
    if (info.world === null) {
        return (
            <Card size="small" title="Sharing">
                <div className="mpnone">{isShared(s.world) ? 'A friend shares this factory with you. Pick your own world to share it.' : 'Pick a world to share it.'}</div>
            </Card>
        );
    }
    const step = tunnelState(s);
    const o = info.options || {};
    const {discord} = info;
    const relayed = info.via === 'relay';
    const why = relayed ? info.relay.error
        : cf.error || (step.overdue || (step.act === 'start' && info.tunnel?.message !== PLAIN_STOP) ? info.tunnel.message : null);
    const way = relayed ? 'satiscope.app' : s.own ? (info.relayAvailable ? 'Your own tunnel' : 'Your own') : 'Cloudflare';
    const saveDiscord = (url) => act('/api/share/discord', {url}, url ? 'Discord address saved' : 'Discord address removed');
    return (
        <Card size="small" title="Sharing" extra={(
            <Flex align="center" gap={12}>
                {on && info.offAt ? <span className="sub num">Turns off in {untilOff(info.offAt, s.now)}</span> : null}
                <Switch aria-label="Share with friends" checked={on} loading={s.switching} onChange={s.toggle}/>
            </Flex>
        )}>
            <div className="shpart"><Route on={on} step={step} middle={relayed ? 'satiscope.app' : 'Tunnel'}/></div>
            {step.act || why ? (
                <div className="shpart">
                    {step.act === 'progress' ? <CloudflaredProgress progress={cf.info.progress}/> : null}
                    {step.act === 'start' ? <div><Button type="primary" onClick={s.startTunnel}>Start tunnel</Button></div> : null}
                    {step.act === 'install' ? (
                        <Flex gap={8} wrap>
                            <CloudflaredInstallButton cf={cf}/>
                            <Button href={GUIDE} target="_blank" rel="noopener noreferrer">Setup guide</Button>
                        </Flex>
                    ) : null}
                    {why ? <span role="alert">{why}</span> : null}
                </div>
            ) : null}
            <div className="shpart shopts">
                <Row label="Anyone with the link">
                    <Select size="small" variant="borderless" aria-label="Anyone with the link" value={info.guestAccess ?? 'read'} disabled={!on} popupMatchSelectWidth={false}
                            options={[{label: 'View', value: 'read'}, {label: 'Edit Work', value: 'board'}]}
                            onChange={(access) => act('/api/share/guests', {access})}/>
                    <Button size="small" icon={<CopyOutlined/>} disabled={!address} aria-label="Copy link for everyone" onClick={() => s.getLink(EVERYONE, 'link')}>Copy link</Button>
                    {on && info.lastingGuestLink ? (
                        <Dropdown trigger={['click']} placement="bottomRight" menu={{
                            items: [{key: 'rotate', label: 'Make new link'}],
                            onClick: () => s.getLink(EVERYONE, 'rotate'),
                        }}>
                            <Button type="text" size="small" icon={<EllipsisOutlined/>} aria-label="Actions for the link for everyone"/>
                        </Dropdown>
                    ) : null}
                </Row>
                {info.directoryError ? <span role="status"><ExclamationCircleFilled className="attn" aria-hidden="true"/> {info.directoryError}</span> : null}
                <Row label="Show inventories">
                    <Switch size="small" aria-label="Show inventories" checked={!!o.showInventory} onChange={(v) => act('/api/share/options', {showInventory: v})}/>
                </Row>
                {relayed ? null : (
                    <Row label="Turn off after">
                        <Select size="small" variant="borderless" aria-label="Turn off after" value={o.autoOffHours ?? 0} popupMatchSelectWidth={false}
                                options={HOURS.map(([value, label]) => ({value, label}))} onChange={(v) => act('/api/share/options', {autoOffHours: v})}/>
                    </Row>
                )}
                <Row label="Discord alerts">
                    {discord?.lastError ? <span role="alert"><ExclamationCircleFilled className="attn" aria-hidden="true"/> {discord.lastError}</span> : discord?.set ? 'On' : null}
                    {discord?.set ? <Button size="small" onClick={() => saveDiscord(null)}>Remove</Button>
                        : <Button size="small" onClick={() => setOpen('discord')}>Set up</Button>}
                </Row>
                <Row label={info.relayAvailable ? 'Sharing through' : 'Tunnel'}>
                    {way}
                    <Button size="small" onClick={() => setOpen('tunnel')}>Change</Button>
                </Row>
            </div>
            {open === 'discord' ? <AddressModal title="Discord alerts" label="Webhook address" placeholder="https://discord.com/api/webhooks/"
                                                onSave={saveDiscord} onClose={() => setOpen(null)}/> : null}
            {open === 'tunnel' ? <TunnelModal s={s} onClose={() => setOpen(null)}/> : null}
            <CloudflaredConfirmModal cf={cf}/>
        </Card>
    );
}

export function FriendsCard({s}) {
    const wide = useWide();
    const {info, address, now} = s;
    const [adding, setAdding] = useState(false);
    const all = info.invites || [];
    const watching = (f) => f.online && !!address;
    const revoke = (f) => s.act('/api/share/revoke', {id: f.id}, info.guestAccess === 'board'
        ? `${f.name} revoked. Anyone with the link can still edit Work.` : `${f.name} revoked`);
    return (
        <Card size="small" className="mplist" title="Friends" extra={(
            <Button size="small" type={address ? 'primary' : 'default'} icon={<PlusOutlined/>} disabled={!address} onClick={() => setAdding(true)}>Add friend</Button>
        )}>
            {all.length ? (
                <Table size="small" pagination={false} rowKey="id" dataSource={all} tableLayout="fixed"
                       columns={[
                           {title: 'Friend', dataIndex: 'name', ellipsis: true},
                           {title: 'Access', key: 'access', responsive: ['sm'], width: wide ? undefined : 78, render: (_, f) => (f.scope === 'board' ? 'Edit Work' : 'View')},
                           {title: 'Last seen', key: 'seen', width: wide ? undefined : 98, className: 'num', render: (_, f) => (watching(f) ? 'Watching'
                               : <span className="dim">{f.opened && f.lastSeen ? ago(f.lastSeen, now) : 'Never opened'}</span>)},
                           {title: wide ? 'Link works for' : 'Link', key: 'ends', width: wide ? undefined : 94, className: 'num', render: (_, f) => (f.expired ? <span className="dim">Expired</span>
                               : f.expiresAt !== null && f.expiresAt - now < DAY
                                   ? <><ExclamationCircleFilled className="attn" aria-hidden="true"/> {left(f.expiresAt, now)}</> : left(f.expiresAt, now))},
                           {title: <span className="vh">Link</span>, key: 'link', align: 'right', width: wide ? 148 : 72, render: (_, f) => (
                               <Flex gap={4} justify="flex-end">
                                   <Button size="small" icon={<CopyOutlined/>} disabled={f.expired || !address} onClick={() => s.getLink(f, 'link')}
                                           aria-label={`Copy link for ${f.name}`}>{wide ? 'Copy link' : null}</Button>
                                   <Dropdown trigger={['click']} placement="bottomRight" menu={{
                                       items: [
                                           {key: 'rotate', label: 'Make new link', disabled: f.expired || !address},
                                           {key: 'revoke', label: 'Revoke', danger: true},
                                       ],
                                       onClick: ({key}) => (key === 'rotate' ? s.getLink(f, 'rotate') : revoke(f)),
                                   }}>
                                       <Button type="text" size="small" icon={<EllipsisOutlined/>} aria-label={`Actions for ${f.name}`}/>
                                   </Dropdown>
                               </Flex>
                           )},
                       ]}/>
            ) : <div className="mpnone">No friends yet.</div>}
            {adding ? <AddFriend world={s.world} expiryDays={info.options?.expiryDays ?? 7} copy={s.copy} onClose={() => setAdding(false)} onMade={s.apply}/> : null}
        </Card>
    );
}
