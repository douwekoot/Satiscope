// World switching: the switcher under the brand, the quiet status line in the page head and the Worlds window.
// A world is a save's session name; the companion says which one is shown, which is played and which it knows
// (status.world, src/worldviews.js).
import {useCallback, useEffect, useState} from 'react';
import {App as AntApp, Button, Card, Dropdown, Empty, Flex, Input, Modal, Switch, Table, Tag, Tooltip, Typography} from 'antd';
import {CheckOutlined, EllipsisOutlined, ExclamationCircleFilled, FolderOpenOutlined, PauseOutlined} from '@ant-design/icons';
import {Tabler} from './tabler.jsx';
import {C} from './theme.js';
import {seenAt} from './common.jsx';
import {gameState, useCompanion} from './companion.jsx';
import {canOpen, checkFriends, friendState, useFriendFactories} from './friendfactories.jsx';
import {forgetWorldStores, isShared, worldCounts} from './worldscope.js';

const STAY_MS = 30 * 60000; // how long "Stay on <previous>" is offered after the app followed you to another world

export async function postWorld(path, body) {
    const r = await fetch(`/api/worlds/${path}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || r.status), {said: !!d.error});
    return d;
}

function useWorldPost() {
    const {message} = AntApp.useApp();
    return useCallback((path, body, fail = 'Could not switch world') => postWorld(path, body).then(() => true, (e) => {
        message.error(`${fail}: ${e.message}.`);
        return false;
    }), [message]);
}

/* Opens a factory a friend shares with you. The companion fetches it first, so this can take a few seconds. */
function useOpenShared() {
    const {message} = AntApp.useApp();
    return useCallback(async (name, label) => {
        const close = message.loading(`Opening ${label}`, 0);
        try {
            await postWorld('view', {world: name});
        } catch (e) {
            // The companion says why in a sentence of its own.
            message.error(e.said ? e.message.replace(/\.?$/, '.') : `Could not open ${label}: ${e.message}.`);
        } finally {
            close();
        }
    }, [message]);
}

export const labelOf = (world, name) => world?.list.find((w) => w.name === name)?.label ?? name;
const playTime = (s) => (s == null ? '—' : `${s < 36000 ? Math.round(s / 360) / 10 : Math.round(s / 3600)} h`);
const rank = (w, playing) => (w.name === playing ? 0 : w.kind === 'server' ? 1 : w.kind === 'joined' ? 2 : w.kind === 'shared' ? 4 : 3);
const iconOf = (w, playing) => ['device-gamepad-2', 'server', 'users', 'device-floppy', 'world-share'][rank(w, playing)];
const kindText = (w) => (w.kind === 'server' ? 'Dedicated server' : w.kind === 'joined' ? 'Multiplayer' : null);
const subOf = (w, playing) => (w.name === playing ? 'Playing now'
    : w.kind === 'shared' ? (w.state === 'open' ? 'Shared with you, live now' : friendState(w).text)
    : kindText(w) ?? (w.time ? `Saved ${seenAt(w.time)}${w.playSeconds != null ? `, ${playTime(w.playSeconds)}` : ''}` : 'No save yet'));

/* True when no world and no save is known at all: the first run. */
export const noWorlds = (status) => !!status?.world && !status.online && !status.world.shown && !status.world.list.some((w) => !w.placeholder && w.kind !== 'shared');

/* Follow the game: on means the app shows whatever the game has loaded; off keeps the world on screen. */
const follow = (world, post, on) => post('view', {world: on ? null : world.shown});

export function WorldSwitcher({collapsed, onWorlds, onPick}) {
    const {status} = useCompanion();
    const post = useWorldPost();
    const [open, setOpen] = useState(false);
    const world = status?.world;
    const openShared = useOpenShared();
    if (!world) return null;
    const {shown, playing, followed, source} = world;
    const list = world.list.filter((w) => !w.hidden || w.name === shown || w.name === playing)
        .sort((a, b) => rank(a, playing) - rank(b, playing));
    if (!shown && !list.some((w) => !w.placeholder)) return null;
    const name = shown ? labelOf(world, shown) : 'Choose world';
    const icon = shown && shown === playing ? 'device-gamepad-2' : source === 'wait' ? 'hourglass' : world.friend ? 'world-share' : shown ? 'device-floppy' : 'world';
    const body = (
        <>
            <Tabler name={icon} size={16}/>
            {collapsed ? null : <span className="swname">{name}</span>}
        </>
    );
    // One world: its name, nothing to switch.
    if (shown && world.list.length < 2) return <div className="sw swone" title={collapsed ? name : undefined}>{body}</div>;
    const items = [
        {
            type: 'group', label: 'Worlds', children: list.map((w) => ({
                key: `w:${w.name}`,
                icon: <Tabler name={iconOf(w, playing)} size={16}/>,
                disabled: w.placeholder || (w.kind === 'shared' && !canOpen(w)), // a placeholder is a server or joined game whose data is not read yet
                label: (
                    <Flex align="center" justify="space-between" gap={16}>
                        <span className="swtext"><span>{w.label}</span><small>{subOf(w, playing)}</small></span>
                        <span className="swcheck">{w.name === shown ? <CheckOutlined aria-label="Shown"/> : null}</span>
                    </Flex>
                ),
            })),
        },
        {type: 'divider'},
        {
            key: 'follow', disabled: !shown && !world.pick, label: (
                <Flex align="center" justify="space-between" gap={16}>Auto-switch
                    <Switch size="small" checked={!world.pick} disabled={!shown && !world.pick} aria-label="Auto-switch" tabIndex={-1} style={{pointerEvents: 'none'}}/>
                </Flex>
            ),
        },
        {key: 'all', icon: <Tabler name="world" size={16}/>, label: 'All worlds…'},
    ];
    return (
        <Dropdown trigger={['click']} open={open} placement="bottomLeft" classNames={{root: 'swmenu'}}
                  onOpenChange={(o, info) => {
                      if (info.source !== 'trigger' && o) return;
                      setOpen(o);
                      if (o && list.some((w) => w.kind === 'shared')) checkFriends();
                  }}
                  menu={{
                      items, selectedKeys: shown ? [`w:${shown}`] : [], onClick: ({key}) => {
                          if (key === 'follow') return follow(world, post, !!world.pick);
                          setOpen(false);
                          if (key === 'all') {
                              onPick?.();
                              return onWorlds();
                          }
                          onPick?.();
                          const w = key.slice(2);
                          if (isShared(w)) return w === shown ? undefined : openShared(w, labelOf(world, w));
                          // Choosing the world being played (or last played) goes back to following the game.
                          return post('view', {world: w === (playing ?? followed) ? null : w});
                      },
                  }}>
            <button type="button" className="sw" aria-label={shown ? `World: ${name}. Switch world` : 'Switch world'} title={collapsed ? name : undefined}>
                {body}
                {collapsed ? null : <Tabler name="selector" size={16}/>}
            </button>
        </Dropdown>
    );
}

function useSecondsSince(t) {
    const [, tick] = useState(0);
    useEffect(() => {
        const id = setInterval(() => tick((n) => n + 1), 1000);
        return () => clearInterval(id);
    }, []);
    return t ? Math.max(0, Math.round((Date.now() - t) / 1000)) : null;
}

/* One quiet line in the page head: where the figures on screen come from, and the one way back or on. */
export function StatusLine({onWorlds}) {
    const c = useCompanion();
    const post = useWorldPost();
    const gs = gameState(c);
    const world = c.status?.world;
    const secs = useSecondsSince(world?.friend ? world.time : c.updatedAt); // a friend's factory comes only when it changed, but is asked every 3 s
    const name = world?.shown ? labelOf(world, world.shown) : c.status?.health?.world || 'Your world';
    const time = world?.time ?? c.status?.last?.time ?? c.status?.save?.time;
    const dated = world && !world.shown ? 'No world yet' : time ? `${name}, ${seenAt(time)}` : name;
    const link = (text, target) => ({text, onClick: () => post('view', {world: target})});
    let s;
    if (gs === 'loading') s = {label: 'Connecting', detail: 'Waiting for the companion'};
    else if (world?.friend) {
        const {state, scope} = world.friend;
        const back = world.playing ?? world.followed;
        const live = state === 'open' && world.from === 'live';
        s = {
            icon: friendState(world.friend).icon, label: state === 'open' ? 'Shared by a friend' : friendState(world.friend).text,
            detail: [live ? `${name}, updated ${secs ?? 0} s ago` : dated, scope === 'read' ? 'view only' : null].filter(Boolean).join(', '),
            there: world.playingProblems, action: link(back ? `Back to ${labelOf(world, back)}` : 'Back to your own world', null),
        };
    } else if (world?.away) {
        const back = world.playing ?? world.followed;
        s = {
            icon: world.from === 'live' ? 'refresh' : 'device-floppy', label: world.from === 'live' ? 'Live from the server' : world.playing || c.status.game?.running ? 'Saved' : 'Game not running', detail: dated,
            there: world.playingProblems, action: back ? link(`Back to ${labelOf(world, back)}`, null) : null,
        };
    } else if (gs === 'live') s = {label: '', detail: `${name}, updated ${secs ?? 0} s ago`};
    else if (gs === 'paused') s = {paused: true, label: 'Paused', detail: `${name}, figures frozen`};
    else if (world?.source === 'save' && world.playing === world.shown) {
        const from = world.switchedFrom;
        const stay = from && from !== world.shown && Date.now() - world.switchedAt < STAY_MS;
        s = {
            icon: 'device-floppy', label: 'Playing',
            detail: time ? `${name}, ${world.from === 'last' ? 'last live state' : 'autosave'} ${seenAt(time)}` : name,
            action: stay ? link(`Stay on ${labelOf(world, from)}`, from) : null,
        };
    } else if (world?.source === 'wait') {
        s = {icon: 'hourglass', label: 'Waiting for a save', detail: dated, action: world.list.length > 1 ? {text: 'Choose world', onClick: onWorlds} : null};
    } else if (gs === 'menu') s = {label: 'Game running', detail: 'Waiting for a world to load'};
    else s = {label: 'Game not running', detail: dated};
    return (
        <Flex align="center" gap={8} className="status" wrap>
            {/* Paused and saved data are normal states (grey, own shape), not attention. */}
            {s.paused ? <Flex align="center" gap={6}><PauseOutlined style={{color: C.text3}} aria-hidden="true"/><b>{s.label}</b></Flex>
                : s.icon ? <Flex align="center" gap={6}><Tabler name={s.icon} size={14}/><b>{s.label}</b></Flex>
                    : s.label ? <b>{s.label}</b> : null}
            <Typography.Text type="secondary" style={{fontSize: 12}}>{s.detail}</Typography.Text>
            {s.there ? (
                <Tooltip title={`Alerts in ${labelOf(world, world.playing)}`}>
                    <Flex align="center" gap={4} className="sub" tabIndex={0}>
                        <ExclamationCircleFilled style={{color: C.orange}} aria-hidden="true"/>{s.there} there
                    </Flex>
                </Tooltip>
            ) : null}
            {s.action ? <Button type="link" size="small" className="quietlink" onClick={s.action.onClick}>{s.action.text}</Button> : null}
        </Flex>
    );
}

function FolderModal({open, onClose}) {
    const post = useWorldPost();
    const [dir, setDir] = useState('');
    const [busy, setBusy] = useState(false);
    const save = async () => {
        if (!dir.trim()) return;
        setBusy(true);
        const ok = await post('folder', {dir: dir.trim()}, 'Could not use that folder');
        setBusy(false);
        if (ok) onClose();
    };
    return (
        <Modal open={open} onCancel={onClose} title="Choose save folder" centered okText="Use folder" onOk={save} confirmLoading={busy}
               okButtonProps={{disabled: !dir.trim()}}>
            <Input aria-label="Save folder" placeholder="%LOCALAPPDATA%\FactoryGame\Saved\SaveGames" value={dir}
                   onChange={(e) => setDir(e.target.value)} onPressEnter={save}/>
        </Modal>
    );
}

/* First run: no world and no save anywhere. */
export function NoSaves() {
    const [open, setOpen] = useState(false);
    return (
        <Card>
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                   description="No Satisfactory saves found. Start a world, or point Satiscope at your save folder.">
                <Button icon={<FolderOpenOutlined/>} onClick={() => setOpen(true)}>Choose save folder</Button>
            </Empty>
            <FolderModal open={open} onClose={() => setOpen(false)}/>
        </Card>
    );
}

function dataText(w) {
    const {tasks, pins} = worldCounts(w.name, w.tasks);
    const parts = [
        w.historyDays ? `${w.historyDays} ${w.historyDays === 1 ? 'day' : 'days'} history` : null,
        tasks ? `${tasks} ${tasks === 1 ? 'task' : 'tasks'}` : null,
        pins ? `${pins} ${pins === 1 ? 'pin' : 'pins'}` : null,
    ].filter(Boolean);
    return parts.length ? parts.join(', ') : 'No tasks or pins yet';
}

function shownFrom(w, playing) {
    if (!w.from) return '—';
    if (w.from.kind === 'live') return 'Live';
    if (w.from.kind === 'last') return `Live state ${seenAt(w.from.time)}`;
    return `${w.name === playing ? 'Autosave' : 'Save'} ${seenAt(w.from.time)}`;
}

/* Factories friends share with you, under your own worlds. */
function FriendTable({friends, shown, onOpened}) {
    const {modal} = AntApp.useApp();
    const openShared = useOpenShared();
    const remove = (f) => modal.confirm({
        title: `Remove ${f.name}?`, content: 'You need the link from your friend to add it again.',
        okText: 'Remove', okButtonProps: {danger: true}, centered: true, onOk: () => friends.remove(f),
    });
    return (
        <>
            <Typography.Title level={3} style={{fontSize: 14, margin: '20px 0 8px'}}>Shared with you</Typography.Title>
            <Table size="small" pagination={false} rowKey="id" dataSource={friends.items} scroll={{x: 'max-content'}} columns={[
                {title: 'Factory', key: 'name', render: (_, f) => <><b>{f.name}</b><div className="sub">{f.host}</div></>},
                {
                    title: 'Status', key: 'state', render: (_, f) => (
                        <Flex gap={6} align="center"><Tabler name={friendState(f).icon} size={14}/>{friendState(f).text}</Flex>
                    ),
                },
                {title: 'Added', key: 'added', render: (_, f) => seenAt(f.addedAt)},
                {
                    title: <span className="sr-only">Actions</span>, key: 'actions', align: 'right', render: (_, f) => (
                        <Flex gap={4} justify="flex-end" align="center">
                            {shown === `shared:${f.id}` ? <Tag>Shown</Tag> : (
                                <Button size="small" disabled={!canOpen(f)} aria-label={`Open ${f.name}`}
                                        onClick={() => {
                                            openShared(`shared:${f.id}`, f.name);
                                            onOpened();
                                        }}>Open</Button>
                            )}
                            <Button size="small" type="text" aria-label={`Remove ${f.name}`} onClick={() => remove(f)}>Remove</Button>
                        </Flex>
                    ),
                },
            ]}/>
        </>
    );
}

export function WorldsModal({open, onClose}) {
    const {status} = useCompanion();
    const {modal, message} = AntApp.useApp();
    const post = useWorldPost();
    const [rows, setRows] = useState(null);
    const [rename, setRename] = useState(null); // { name, label }
    const world = status?.world;
    // The list changes with the status (a new save, a switch, a rename); the counts are read again with it.
    const stamp = world ? JSON.stringify([world.shown, world.playing, world.list]) : '';
    const friends = useFriendFactories(open && !!world, world);
    const load = useCallback(() => fetch('/api/worlds').then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
        .then(setRows).catch((e) => message.error(`Could not list the worlds: ${e.message}.`)), [message]);
    useEffect(() => {
        if (open) load();
    }, [open, stamp, load]);
    if (!world) return null;
    const {shown, playing, followed} = world;

    const remove = (w) => modal.confirm({
        title: `Delete Satiscope data for ${w.label}?`,
        content: 'Removes its saved history, last known state and area names, and the tasks, pins and hidden problems kept in this window. Game saves and save backups are not touched.',
        okText: 'Delete', okButtonProps: {danger: true}, centered: true,
        onOk: async () => {
            if (await post('delete', {world: w.name}, 'Could not delete')) {
                forgetWorldStores(w.name);
                load();
            }
        },
    });
    const columns = [
        {
            title: 'World', key: 'world', render: (_, w) => (
                <>
                    <Flex gap={8} align="center"><b>{w.label}</b>{w.modded ? <Tag>Modded</Tag> : null}{w.hidden ? <Tag>Hidden</Tag> : null}</Flex>
                    <div className="sub">{w.name === playing ? 'Playing now' : kindText(w) ?? (w.time ? `Played ${seenAt(w.time)}` : 'No save yet')}</div>
                </>
            ),
        },
        {title: 'Playtime', key: 'time', align: 'right', render: (_, w) => <span className="num">{playTime(w.playSeconds)}</span>},
        {title: 'Last save', key: 'from', render: (_, w) => shownFrom(w, playing)},
        {title: 'Tracking since', key: 'data', render: (_, w) => (w.placeholder ? '—' : dataText(w))},
        {title: 'Backups', key: 'backups', align: 'right', render: (_, w) => <span className="num">{w.backups || 'None'}</span>},
        {
            title: <span className="sr-only">Actions</span>, key: 'actions', align: 'right', render: (_, w) => (
                <Flex gap={4} justify="flex-end" align="center">
                    {w.name === shown ? <Tag>Shown</Tag> : (
                        <Button size="small" disabled={w.placeholder} aria-label={`View ${w.label}`}
                                onClick={() => post('view', {world: w.name === (playing ?? followed) ? null : w.name}).then((ok) => ok && onClose())}>View</Button>
                    )}
                    <Dropdown trigger={['click']} disabled={w.placeholder} menu={{
                        items: [
                            {key: 'rename', label: 'Rename'},
                            {key: 'hide', label: w.hidden ? 'Show in switcher' : 'Hide from switcher'},
                            {key: 'delete', label: 'Delete Satiscope data', disabled: w.name === playing},
                        ],
                        onClick: ({key}) => {
                            if (key === 'rename') setRename({name: w.name, label: w.label});
                            if (key === 'hide') post('edit', {world: w.name, hidden: !w.hidden}, 'Could not change the switcher').then(load);
                            if (key === 'delete') remove(w);
                        },
                    }}>
                        <Button size="small" type="text" icon={<EllipsisOutlined/>} aria-label={`More for ${w.label}`} disabled={w.placeholder}/>
                    </Dropdown>
                </Flex>
            ),
        },
    ];
    const submitRename = async () => {
        if (await post('edit', {world: rename.name, label: rename.label}, 'Could not rename')) {
            setRename(null);
            load();
        }
    };
    return (
        <>
            <Modal open={open} onCancel={onClose} title="Worlds" width={940} centered footer={
                <Flex justify="space-between" align="center">
                    <Flex gap={8} align="center">
                        <Switch checked={!world.pick} disabled={!shown} aria-label="Auto-switch to active save" onChange={(on) => follow(world, post, on)}/>
                        Auto-switch to active save
                    </Flex>
                    <Button onClick={onClose}>Close</Button>
                </Flex>
            }>
                <Table size="small" pagination={false} rowKey="name" loading={!rows} dataSource={rows ?? []} columns={columns}
                       scroll={{x: 'max-content'}}/>
                {friends.items.length ? <FriendTable friends={friends} shown={shown} onOpened={onClose}/> : null}
            </Modal>
            <Modal open={!!rename} title="Rename in Satiscope" centered okText="Rename" onOk={submitRename} onCancel={() => setRename(null)}>
                <Input aria-label="Name" value={rename?.label ?? ''} maxLength={60} placeholder={rename?.name}
                       onChange={(e) => setRename({...rename, label: e.target.value})} onPressEnter={submitRename}/>
                <div className="sub" style={{marginTop: 8}}>The save keeps its own name. Leave empty to use it again.</div>
            </Modal>
        </>
    );
}
