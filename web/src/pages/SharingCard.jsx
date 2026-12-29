// Sharing on the Multiplayer page: the state (useSharing) and three cards. ShareCard has the one switch (share port and
// tunnel together), the way from this PC to friends and the link for everyone; FriendsCard the invite links; ShareSettings the options.
// Reads GET /api/share (every 5 s while on, 15 s while off); changes go through POST /api/share/*. Errors come as {error}.
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {App as AntApp, Button, Card, Dropdown, Empty, Flex, Input, Modal, Pagination, Segmented, Select, Skeleton, Switch, Typography} from 'antd';
import {CopyOutlined, EditOutlined, EllipsisOutlined, ExclamationCircleFilled, EyeOutlined, PlusOutlined} from '@ant-design/icons';
import {CloudflaredConfirmModal, CloudflaredInstallButton, CloudflaredProgress, SHARE_GUIDE as GUIDE, useCloudflared} from '../cloudflared.jsx';
import {untilOff} from '../sharebanner.jsx';
import {Tabler} from '../tabler.jsx';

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
    if (ms < DAY) return `${Math.max(1, Math.round(ms / 36e5))} h left`;
    const d = Math.round(ms / DAY);
    return `${d} ${d === 1 ? 'day' : 'days'} left`;
};

function AddFriend({expiryDays, onClose, onMade, copy}) {
    const {message} = AntApp.useApp();
    const [name, setName] = useState('');
    const [scope, setScope] = useState('read');
    const [days, setDays] = useState(nearest(expiryDays));
    const [busy, setBusy] = useState(false);
    const [link, setLink] = useState(null);
    const create = async () => {
        setBusy(true);
        try {
            const d = await post('/api/share/invite', {name: name.trim(), scope, days});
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
                        <Segmented size="small" value={scope} onChange={setScope} options={[
                            {label: 'View', value: 'read'},
                            {label: 'View and edit Work', value: 'board'},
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

/** The state of sharing and what the cards can do with it. */
export function useSharing() {
    const {message} = AntApp.useApp();
    const [info, setInfo] = useState(null);
    const [err, setErr] = useState(null);
    const [now, setNow] = useState(() => Date.now());
    const [looking, setLooking] = useState(true); // for cloudflared on this PC
    const [switching, setSwitching] = useState(false);
    const [everyone, setEveryone] = useState(null); // {link, lost} for guests; null = not known yet
    const checked = useRef(false);
    const on = !!info?.on;

    const load = useCallback(() => fetch('/api/share').then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json();
    }).then((d) => {
        setInfo(d);
        setErr(null);
        setNow(Date.now());
    }).catch(() => setErr(NO_ANSWER)), []);

    const starting = info?.tunnel?.state === 'starting';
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
    const checkTunnel = useCallback(() => post('/api/share/tunnel', {action: 'check'}).then(apply).catch(() => {}), [apply]);

    const act = (url, body, ok) => post(url, body).then(apply).then(() => {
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
            if (on && !info.address) await startTunnel(); // it was the missing step
        },
        onRemoved: load,
    });
    const copy = (text, ok) => navigator.clipboard.writeText(text)
        .then(() => message.success(ok))
        .catch(() => message.error('Could not copy. Select the text and copy it by hand.'));

    /* The companion looks for cloudflared only when asked. Once per visit, so one installed by hand is found too. */
    useEffect(() => {
        if (!info || checked.current) return;
        checked.current = true;
        if (info.tunnel?.found === true) setLooking(false);
        else checkTunnel().finally(() => setLooking(false));
    }, [info, checkTunnel]);

    /* The link for everyone, shown in its field. Asked again when the address changes, since the link holds it. */
    const address = on ? info.address : null;
    useEffect(() => {
        let old = false;
        setEveryone(null);
        if (address) {
            post('/api/share/link', {...EVERYONE, show: true})
                .then((d) => !old && setEveryone({link: d.link, lost: !d.link}))
                .catch(() => !old && setEveryone({link: null, lost: true}));
        }
        return () => (old = true);
    }, [address]);

    // "Copy link" gives the same link again; "Make new link" replaces it and the old one stops working.
    const getLink = (inv, what) => post(`/api/share/${what}`, {id: inv.id})
        .then((d) => {
            apply(d);
            if (inv === EVERYONE) setEveryone({link: d.link, lost: false});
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
        if (!ok || !on) return;
        if (!url) await startTunnel();
        else if (['running', 'starting'].includes(info.tunnel?.state)) await act('/api/share/tunnel', {action: 'stop'});
    };

    return {
        info, now, on, address, everyone, looking, switching, cf, act, apply, copy, getLink, toggle, startTunnel, saveAddress,
        own: info?.address && !info.addressFromTunnel ? info.address : '',
        failed: (!info && err) || (!cf.info && cf.loadErr) || null,
        ready: !!info && !!cf.info,
        retry: () => {
            load();
            cf.reload();
        },
    };
}

/* What the tunnel step of the drawing says: {bad, text} and what helps. */
function tunnelState({info, on, address, looking, cf}) {
    const t = info.tunnel || {};
    if (cf.info.busy === 'downloading') return {text: 'Installing', busy: true};
    if (cf.info.busy === 'removing') return {text: 'Removing', busy: true};
    if (!on || address) return {};
    if (t.state === 'starting') return {text: 'Starting', busy: true};
    if (t.state === 'waiting') return {text: 'Waiting', busy: true, wait: t.message};
    if (t.found !== true && !cf.info.installed) return looking ? {text: 'Checking', busy: true} : {bad: true, text: 'Not installed', install: true};
    return {bad: true, text: 'Stopped', start: true};
}

const NODES = [['device-desktop', 'Your PC'], ['cloud', 'Tunnel'], ['users', 'Friends']];

/** The way from this PC through the tunnel to friends: filled as far as it works. */
function Route({on, open, step}) {
    const lit = [on, open, open];
    return (
        <div className="shroute">
            {NODES.map(([icon, name], i) => (
                <div key={name} className={`shnode${lit[i] ? ' lit' : ''}${i === 1 && step.bad ? ' bad' : ''}`}>
                    <span className="shicon" aria-hidden="true"><Tabler name={icon} size={26}/></span>
                    <span>{name}</span>
                    {i === 1 && step.text ? <span className={step.bad ? 'attn' : 'sub'} role="status">
                        {step.bad ? <ExclamationCircleFilled aria-hidden="true"/> : null} {step.text}</span> : null}
                </div>
            ))}
            <i className={`shpipe p1${on ? ' lit' : ''}`}/>
            <i className={`shpipe p2${open ? ' lit' : ''}`}/>
        </div>
    );
}

export function ShareCard({s}) {
    const {info, on, address, everyone, cf} = s;
    if (s.failed || !s.ready) {
        return (
            <Card size="small" title="Sharing">
                {s.failed ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span role="alert">{s.failed}</span>}>
                        <Button size="small" onClick={s.retry}>Try again</Button>
                    </Empty>
                ) : <Skeleton active paragraph={{rows: 1}}/>}
            </Card>
        );
    }
    const step = tunnelState(s);
    const why = cf.error || (step.start && info.tunnel?.message !== PLAIN_STOP ? info.tunnel?.message : null);
    const more = [
        ...(on && info.lastingGuestLink ? [{key: 'rotate', label: 'Make new link'}] : []),
        ...(cf.info.installed && !cf.info.busy ? [{key: 'remove', label: 'Remove Cloudflare Tunnel'}] : []),
    ];
    const menu = more.length ? (
        <Dropdown trigger={['click']} placement="bottomRight" menu={{
            items: more,
            onClick: ({key}) => (key === 'rotate' ? s.getLink(EVERYONE, 'rotate') : cf.confirmRemove()),
        }}>
            <Button type="text" icon={<EllipsisOutlined/>} aria-label="Actions for sharing"/>
        </Dropdown>
    ) : null;
    return (
        <Card size="small" title="Sharing" extra={(
            <Flex align="center" gap={12}>
                {on && info.offAt ? <span className="sub num">Turns off in {untilOff(info.offAt, s.now)}</span> : null}
                <Switch aria-label="Share with friends" checked={on} loading={s.switching} onChange={s.toggle}/>
            </Flex>
        )}>
            <div className="shgrid">
                <Route on={on} open={!!address} step={step}/>
                <div className="shside">
                    {cf.info.busy === 'downloading' ? <CloudflaredProgress progress={cf.info.progress}/>
                        : step.install ? (
                            <Flex gap={8} wrap>
                                <CloudflaredInstallButton cf={cf}/>
                                <Button href={GUIDE} target="_blank" rel="noopener noreferrer">Open setup guide</Button>
                            </Flex>
                        ) : step.start ? <Flex gap={8}><Button type="primary" onClick={s.startTunnel}>Start tunnel</Button>{menu}</Flex>
                            : (
                                <Flex vertical gap={6}>
                                    <Typography.Text type="secondary">Anyone with the link</Typography.Text>
                                    <Flex gap={8} align="center" className="shlink">
                                        <Input readOnly disabled={!address} value={everyone?.link ?? ''} aria-label="Link for everyone"
                                               placeholder={!on ? 'Sharing is off' : !address ? 'No link yet' : everyone?.lost ? 'Press Copy link to get the link' : 'Getting the link'}/>
                                        <Segmented aria-label="Anyone with the link" value={info.guestAccess ?? 'read'} disabled={!on}
                                                   options={[{label: 'Viewer', value: 'read'}, {label: 'Editor', value: 'board'}]}
                                                   onChange={(access) => s.act('/api/share/guests', {access})}/>
                                        <Button icon={<CopyOutlined/>} disabled={!address} aria-label="Copy link for everyone"
                                                onClick={() => s.getLink(EVERYONE, 'link')}>Copy link</Button>
                                        {menu}
                                    </Flex>
                                </Flex>
                            )}
                    {why ? <span role="alert">{why}</span> : null}
                    {step.wait ? <span className="sub" role="status">{step.wait}</span> : null}
                    {info.directoryError ? (
                        <span role="status"><ExclamationCircleFilled className="attn" aria-hidden="true"/> {info.directoryError}</span>
                    ) : null}
                </div>
            </div>
            <CloudflaredConfirmModal cf={cf}/>
        </Card>
    );
}

const ROW = 53; // height of .frrow

/** How many rows fit the card, at least 3. A card that grows with its content (narrow windows) shows 8. */
function useFit(box) {
    const [n, setN] = useState(8);
    useLayoutEffect(() => {
        const el = box.current;
        const f = () => setN(window.matchMedia('(min-width: 1100px)').matches ? Math.max(3, Math.floor(el.clientHeight / ROW)) : 8);
        f();
        const ro = new ResizeObserver(f);
        ro.observe(el);
        return () => ro.disconnect();
    }, [box]);
    return n;
}

function Friend({f, s}) {
    const {now, address, info} = s;
    const watching = f.online && !!address;
    const soon = f.expiresAt !== null && f.expiresAt - now < DAY;
    const part = f.expiresAt === null ? null : f.expired ? 0 : Math.max(2, Math.min(100, ((f.expiresAt - now) / (f.expiresAt - f.createdAt)) * 100));
    return (
        <div className="frrow" role="listitem" aria-label={f.name}>
            <i className={`frdot${watching ? ' on' : ''}`} aria-hidden="true"/>
            <span className="frname"><span title={f.name}>{f.name}</span>
                <span className="sub">{watching ? 'Watching' : f.opened && f.lastSeen ? ago(f.lastSeen, now) : 'Never opened'}</span></span>
            <span className="fraccess">{f.scope === 'board' ? <><EditOutlined aria-hidden="true"/> Edit Work</> : <><EyeOutlined aria-hidden="true"/> View</>}</span>
            <span className="frleft"><span className={`num${soon ? ' attn' : ''}`}>{f.expired ? 'Expired' : left(f.expiresAt, now)}</span>
                {part === null ? null : <span className="frbar"><i className={soon ? 'soon' : ''} style={{width: `${part}%`}}/></span>}</span>
            <Button size="small" icon={<CopyOutlined/>} disabled={f.expired || !address} onClick={() => s.getLink(f, 'link')}
                    aria-label={`Copy link for ${f.name}`}>Copy link</Button>
            <Dropdown trigger={['click']} placement="bottomRight" menu={{
                items: [
                    {key: 'rotate', label: 'Make new link', disabled: f.expired || !address},
                    {key: 'revoke', label: 'Revoke', danger: true},
                ],
                onClick: ({key}) => {
                    if (key === 'rotate') s.getLink(f, 'rotate');
                    else s.act('/api/share/revoke', {id: f.id}, info.guestAccess === 'board'
                        ? `${f.name} revoked. Anyone with the link can still edit Work.` : `${f.name} revoked`);
                },
            }}>
                <Button type="text" size="small" icon={<EllipsisOutlined/>} aria-label={`Actions for ${f.name}`}/>
            </Dropdown>
        </div>
    );
}

export function FriendsCard({s}) {
    const {info, address} = s;
    const [adding, setAdding] = useState(false);
    const [page, setPage] = useState(1);
    const box = useRef(null);
    const fit = useFit(box);
    const all = info.invites || [];
    const cur = Math.min(page, Math.max(1, Math.ceil(all.length / fit)));
    return (
        <Card size="small" className="frcard" title="Friends" extra={(
            <Flex align="center" gap={8}>
                {all.length > fit ? <Pagination simple size="small" current={cur} pageSize={fit} total={all.length} onChange={setPage}/> : null}
                <Button size="small" type="primary" icon={<PlusOutlined/>} disabled={!address} onClick={() => setAdding(true)}>Add friend</Button>
            </Flex>
        )}>
            <div className="frlist" ref={box} role="list" aria-label="Friends">
                {all.length ? all.slice((cur - 1) * fit, cur * fit).map((f) => <Friend key={f.id} f={f} s={s}/>)
                    : <div className="sub frnone">No friends yet.</div>}
            </div>
            {adding ? <AddFriend expiryDays={info.options?.expiryDays ?? 7} copy={s.copy} onClose={() => setAdding(false)} onMade={s.apply}/> : null}
        </Card>
    );
}

/* A text field with a Save button while it holds something new. */
function SaveField({label, placeholder, value = '', onSave}) {
    const [v, setV] = useState(value);
    useEffect(() => setV(value), [value]);
    const changed = v.trim() !== value;
    const save = () => changed && onSave(v.trim());
    return (
        <Flex gap={8}>
            <Input value={v} placeholder={placeholder} aria-label={label} onChange={(e) => setV(e.target.value)} onPressEnter={save}/>
            {changed ? <Button onClick={save}>Save</Button> : null}
        </Flex>
    );
}

export function ShareSettings({s}) {
    const {info, act} = s;
    const o = info.options || {};
    const discord = info.discord;
    const saveDiscord = (url) => act('/api/share/discord', {url}, url ? 'Discord address saved' : 'Discord address removed');
    return (
        <Card size="small" title="Sharing settings">
            <div className="shset">
                <span>Show inventories</span>
                <div><Switch aria-label="Show inventories" checked={!!o.showInventory} onChange={(v) => act('/api/share/options', {showInventory: v})}/></div>
                <span>Turn off after</span>
                <Select aria-label="Turn off after" value={o.autoOffHours ?? 0} options={HOURS.map(([value, label]) => ({value, label}))}
                        onChange={(v) => act('/api/share/options', {autoOffHours: v})}/>
                <span>Discord alerts</span>
                <div>
                    {discord?.set ? <Flex gap={8} align="center"><span style={{flex: 1}}>On</span><Button onClick={() => saveDiscord(null)}>Remove</Button></Flex>
                        : <SaveField label="Webhook address" placeholder="Webhook address" onSave={saveDiscord}/>}
                    {discord?.lastError ? <div role="alert">{discord.lastError}</div> : null}
                </div>
                <span>Your own tunnel</span>
                <SaveField label="Your own tunnel" placeholder="https://" value={s.own} onSave={s.saveAddress}/>
            </div>
        </Card>
    );
}
