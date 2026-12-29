// Sharing card on the Multiplayer page: switch the share port on and off, the tunnel (and the cloudflared program for it),
// the link for everyone, friends (invite links) and the share options.
// Reads GET /api/share (every 5 s while on, 15 s while off); changes go through POST /api/share/*. Errors come as {error}.
import {useCallback, useEffect, useRef, useState} from 'react';
import {
    App as AntApp,
    Button,
    Card,
    Dropdown,
    Empty,
    Flex,
    Input,
    Modal,
    Segmented,
    Select,
    Skeleton,
    Switch,
    Table,
    Tag,
    Typography
} from 'antd';
import {BorderOutlined, CheckCircleFilled, CopyOutlined, EllipsisOutlined, ExclamationCircleFilled} from '@ant-design/icons';
import {C} from '../theme.js';
import {
    CloudflaredConfirmModal,
    CloudflaredInstallButton,
    CloudflaredProgress,
    formatSize,
    SHARE_GUIDE as GUIDE,
    useCloudflared,
} from '../cloudflared.jsx';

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
    if (ms < 864e5) return `in ${Math.max(1, Math.round(ms / 36e5))} h`;
    const d = Math.round(ms / 864e5);
    return `in ${d} ${d === 1 ? 'day' : 'days'}`;
};

/* One row: label and hint on the left, controls on the right. */
function Row({label, hint, children, last}) {
    return (
        <div className="setrow" style={{flexWrap: 'wrap', ...(last ? {borderBottom: 0} : null)}}>
            <div style={{flex: '1 1 260px', minWidth: 0}}>
                <div>{label}</div>
                {hint ? <div><Typography.Text type="secondary">{hint}</Typography.Text></div> : null}
            </div>
            <Flex align="center" gap={8} wrap justify="flex-end" style={{flex: '0 1 auto', maxWidth: '100%'}}>{children}</Flex>
        </div>
    );
}

function AddressRow({address, save}) {
    const [v, setV] = useState(address || '');
    useEffect(() => setV(address || ''), [address]);
    return (
        <Row label="Use another address" hint="Tailscale Funnel or your own tunnel.">
            <Input value={v} placeholder="https://" aria-label="Use another address" style={{width: 280, maxWidth: '100%'}}
                   onChange={(e) => setV(e.target.value)} onPressEnter={() => save(v)}/>
            <Button onClick={() => save(v)}>Save</Button>
        </Row>
    );
}

function DiscordRow({discord, save}) {
    const [v, setV] = useState('');
    const send = async (url) => {
        if (await save(url)) setV('');
    };
    return (
        <Row label="Discord alerts" hint={(
            <span>
                Alerts also post to this channel.
                {discord?.lastError ? <><br/><span role="alert">{discord.lastError}</span></> : null}
            </span>
        )}>
            <Input value={v} placeholder="Webhook address" aria-label="Webhook address" style={{width: 240, maxWidth: '100%'}}
                   onChange={(e) => setV(e.target.value)} onPressEnter={() => v.trim() && send(v.trim())}/>
            <Button disabled={!v.trim()} onClick={() => send(v.trim())}>Save</Button>
            {discord?.set ? <Button onClick={() => send(null)}>Remove</Button> : null}
        </Row>
    );
}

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

export default function SharingCard() {
    const {message} = AntApp.useApp();
    const [info, setInfo] = useState(null);
    const [err, setErr] = useState(null);
    const [addOpen, setAddOpen] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    const [looking, setLooking] = useState(true); // for cloudflared on this PC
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

    useEffect(() => {
        load();
        const t = setInterval(load, on ? 5000 : 15000);
        return () => clearInterval(t);
    }, [load, on]);

    /* Each response is the share info, or {info} for the answers that also carry a link. */
    const apply = useCallback((d) => {
        const next = d?.info ?? d;
        if (next && 'on' in next) setInfo(next);
        return d;
    }, []);
    const checkTunnel = useCallback(() => post('/api/share/tunnel', {action: 'check'}).then(apply).catch(() => {}), [apply]);
    const cf = useCloudflared({onInstalled: checkTunnel, onRemoved: load});

    const act = (url, body, ok) => post(url, body).then(apply).then(() => {
        if (ok) message.success(ok);
        return true;
    }).catch((e) => {
        message.error(e.message || NO_ANSWER);
        return false;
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

    /* The link for everyone, shown in its row. Asked again when the address changes, since the link holds it. */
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

    const failed = (!info && err) || (!cf.info && cf.loadErr);
    if (failed || !info || !cf.info) {
        return (
            <Card title="Sharing">
                {failed ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span role="alert">{failed}</span>}>
                        <Button size="small" onClick={() => {
                            load();
                            cf.reload();
                        }}>Try again</Button>
                    </Empty>
                ) : <Skeleton active/>}
            </Card>
        );
    }

    const t = info.tunnel || {};
    const running = t.state === 'running';
    const o = info.options || {};

    // "Copy link" gives the same link again; "Make new link" replaces it and the old one stops working.
    const getLink = (inv, what) => post(`/api/share/${what}`, {id: inv.id})
        .then((d) => {
            apply(d);
            if (inv === EVERYONE) setEveryone({link: d.link, lost: false});
            return copy(d.link, what === 'rotate' ? 'New link copied. The old one no longer works.'
                : d.renewed ? 'A new link was copied. The earlier one no longer works.' : 'Link copied');
        })
        .catch((e) => message.error(e.message || NO_ANSWER));

    const tunnelRow = () => {
        if (running) {
            return (
                <Row label="Tunnel">
                    <Tag icon={<CheckCircleFilled/>}>Running</Tag>
                    <Button onClick={() => act('/api/share/tunnel', {action: 'stop'}, 'Tunnel stopped')}>Stop tunnel</Button>
                </Row>
            );
        }
        if (t.state === 'starting') {
            return <Row label="Tunnel" last={!on} hint="Starting the tunnel program."><Tag>Starting</Tag></Row>;
        }
        if (cf.info.busy === 'downloading') {
            return (
                <Row label="Tunnel" last={!on} hint={<CloudflaredProgress progress={cf.info.progress}/>}>
                    <Tag>Installing</Tag>
                </Row>
            );
        }
        if (cf.info.busy === 'removing') {
            return <Row label="Tunnel" last={!on} hint="Removing Cloudflare Tunnel."><Tag>Removing</Tag></Row>;
        }
        const problem = cf.error ? <><br/><Typography.Text type="danger" role="alert">{cf.error}</Typography.Text></> : null;
        const {installed} = cf.info;
        if (t.found === true || installed) {
            return (
                <Row label="Tunnel" last={!on} hint={(
                    <>
                        {t.state === 'error' && t.message ? t.message
                            : installed ? <>Cloudflare Tunnel <span className="num">{installed.version}</span>, <span className="num">{formatSize(installed.size)}</span></>
                                : 'Using cloudflared installed on this PC.'}
                        {problem}
                    </>
                )}>
                    <Tag icon={<BorderOutlined/>}>{t.state === 'error' ? 'Error' : 'Not running'}</Tag>
                    {on && t.found === true ? <Button onClick={() => act('/api/share/tunnel', {action: 'start'}, 'Tunnel starting')}>Start tunnel</Button> : null}
                    {installed ? <Button loading={cf.removing} disabled={!!cf.info.busy} onClick={cf.confirmRemove}>Remove</Button> : null}
                </Row>
            );
        }
        if (looking) return <Row label="Tunnel" last={!on} hint="Looking for cloudflared on this PC."/>;
        return (
            <Row label="Tunnel" last={!on} hint={<>{t.state === 'error' && t.message ? t.message : 'cloudflared was not found on this PC.'}{problem}</>}>
                <CloudflaredInstallButton cf={cf}/>
                <Button href={GUIDE} target="_blank" rel="noopener noreferrer">Open setup guide</Button>
            </Row>
        );
    };

    const activeFriends = (info.invites || []).filter((i) => !i.expired && i.opened);
    const friendCount = activeFriends.length;
    const onlineCount = activeFriends.filter((i) => i.online).length;
    const onHint = friendCount ? `${friendCount} ${friendCount === 1 ? 'friend' : 'friends'}, ${onlineCount} online` : null;

    return (
        <>
            <Card title="Sharing">
                <Row label="Share with friends"
                     hint={on ? onHint : 'Friends see your live factory in a browser. Sharing stops when you turn it off or close Satiscope.'}>
                    <Switch aria-label="Share with friends" checked={on}
                            onChange={(v) => act(v ? '/api/share/start' : '/api/share/stop', {})}/>
                </Row>
                {tunnelRow()}
                {on && !running ? <AddressRow address={info.address} save={(url) => act('/api/share/address', {url: url?.trim() || null}, 'Address saved')}/> : null}
                {on ? (
                    <>
                        <Row label="Anyone with the link" hint={info.guestAccess === 'board'
                            ? 'They can change the Work list, signed Guest. Back to Viewer when sharing stops.'
                            : 'They see your factory and player positions. Friend links add their own name and access.'}>
                            <Segmented aria-label="Anyone with the link" value={info.guestAccess ?? 'read'}
                                       options={[{label: 'Viewer', value: 'read'}, {label: 'Editor', value: 'board'}]}
                                       onChange={(access) => act('/api/share/guests', {access})}/>
                            <Input readOnly disabled={!address} value={everyone?.link ?? ''} aria-label="Link for everyone"
                                   placeholder={!address ? 'No link while the tunnel is off' : everyone?.lost ? 'Press Copy link to get the link' : 'Getting the link'}
                                   style={{width: 280, maxWidth: '100%'}}/>
                            <Button icon={<CopyOutlined/>} disabled={!info.address} aria-label="Copy link for everyone"
                                    onClick={() => getLink(EVERYONE, 'link')}>Copy link</Button>
                            {info.lastingGuestLink ? (
                                <Dropdown trigger={['click']} placement="bottomRight" menu={{
                                    items: [{key: 'rotate', label: 'Make new link'}],
                                    onClick: () => getLink(EVERYONE, 'rotate'),
                                }}>
                                    <Button type="text" icon={<EllipsisOutlined/>} aria-label="Actions for the link for everyone"/>
                                </Dropdown>
                            ) : null}
                        </Row>
                        <Flex justify="space-between" align="center" style={{marginTop: 16, marginBottom: 8}}>
                            <Typography.Text strong>Friends</Typography.Text>
                            <Button type="primary" onClick={() => setAddOpen(true)}>Add friend</Button>
                        </Flex>
                        {info.directoryError ? (
                            <Flex gap={6} align="center" role="status" style={{marginBottom: 8}}>
                                <ExclamationCircleFilled style={{color: C.orange}} aria-hidden="true"/>{info.directoryError}
                            </Flex>
                        ) : null}
                        <Table size="small" rowKey="id" pagination={false} scroll={{x: 'max-content'}} dataSource={info.invites || []}
                               locale={{emptyText: 'No friends yet.'}}
                               columns={[
                                   {title: 'Name', dataIndex: 'name', render: (n) => <span title={n} style={{display: 'inline-block', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'bottom'}}>{n}</span>},
                                   {title: 'Access', render: (_, i) => (i.scope === 'board' ? 'View and edit Work' : 'View')},
                                   {
                                       title: 'Last seen',
                                       render: (_, i) => (
                                           <span className="num">{i.opened && i.lastSeen ? ago(i.lastSeen, now) : 'Never opened'}</span>
                                       ),
                                   },
                                   {
                                       title: 'Expires',
                                       render: (_, i) => <span className="num">{i.expired ? 'Expired' : left(i.expiresAt, now)}</span>,
                                   },
                                   {
                                       title: '',
                                       key: 'actions',
                                       align: 'right',
                                       width: 140,
                                       render: (_, i) => (<Flex gap={4} justify="flex-end">
                                           <Button size="small" icon={<CopyOutlined/>} disabled={i.expired} onClick={() => getLink(i, 'link')}
                                                   aria-label={`Copy link for ${i.name}`}>Copy link</Button>
                                           <Dropdown trigger={['click']} placement="bottomRight" menu={{
                                               items: [
                                                   {key: 'rotate', label: 'Make new link', disabled: i.expired},
                                                   {key: 'revoke', label: 'Revoke', danger: true},
                                               ],
                                               onClick: ({key}) => {
                                                   if (key === 'rotate') getLink(i, 'rotate');
                                                   else act('/api/share/revoke', {id: i.id}, info.guestAccess === 'board'
                                                       ? `${i.name} revoked. Anyone with the link can still edit Work.` : `${i.name} revoked`);
                                               },
                                           }}>
                                               <Button type="text" size="small" icon={<EllipsisOutlined/>} aria-label={`Actions for ${i.name}`}/>
                                           </Dropdown>
                                       </Flex>),
                                   },
                               ]}/>
                        {addOpen ? (
                            <AddFriend expiryDays={o.expiryDays ?? 7} copy={copy} onClose={() => setAddOpen(false)}
                                       onMade={apply}/>
                        ) : null}
                        <Row label="Show inventories" hint="Friends always see player positions.">
                            <Switch aria-label="Show inventories" checked={!!o.showInventory}
                                    onChange={(v) => act('/api/share/options', {showInventory: v})}/>
                        </Row>
                        <Row label="Turn sharing off after">
                            <Select value={o.autoOffHours ?? 0} style={{width: 160}}
                                    options={HOURS.map(([value, label]) => ({value, label}))}
                                    onChange={(v) => act('/api/share/options', {autoOffHours: v})}/>
                        </Row>
                        <DiscordRow discord={info.discord} save={(url) => act('/api/share/discord', {url},
                            url ? 'Discord address saved' : 'Discord address removed')}/>
                    </>
                ) : null}
            </Card>
            <CloudflaredConfirmModal cf={cf}/>
        </>
    );
}
