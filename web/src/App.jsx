import {lazy, Suspense, useEffect, useMemo, useRef, useState} from 'react';
import {Tabler, hasTabler} from './tabler.jsx';
import {pluginIdOfHash} from './shared.js';
import {
    App as AntApp,
    Button,
    ConfigProvider,
    Drawer,
    Flex,
    Grid,
    Layout,
    Menu,
    Popconfirm,
    Tooltip,
    Typography
} from 'antd';
import {
    AppstoreOutlined,
    BarChartOutlined,
    CloudServerOutlined,
    CompassOutlined,
    CompressOutlined,
    NodeIndexOutlined,
    ExpandOutlined,
    ExperimentOutlined,
    MedicineBoxOutlined,
    MenuFoldOutlined,
    MenuOutlined,
    MenuUnfoldOutlined,
    ReloadOutlined,
    SettingOutlined,
    TeamOutlined,
    ThunderboltOutlined,
    CheckSquareOutlined,
    DownloadOutlined,
    ExclamationCircleFilled,
    SyncOutlined,
} from '@ant-design/icons';
import {C, themeConfig} from './theme.js';
import {ServerHead, TABS as SERVER_TABS, useServerTab} from './server/shared.jsx';
import {CompanionProvider, useCompanion, useRestartCountdown} from './companion.jsx';
import GuestNote from './guestbar.jsx';
import SharedView from './sharedview.jsx';
import AppOffer from './appoffer.jsx';
import ShareBanner from './sharebanner.jsx';
import {NoSaves, noWorlds, postWorld, StatusLine, WorldsModal, WorldSwitcher} from './worlds.jsx';
import Dashboard from './pages/Dashboard.jsx';
import {useDoctorLifecycle} from './doctorstate.jsx';
import Simple from './pages/Simple.jsx';

import ErrorBoundary from './ErrorBoundary.jsx';
import {useStore} from './store.js';
import {Motion} from './motion.js';
import Announcement from './announcement.jsx';
import {markSeen} from './recapseen.js';
import OverviewTabs, {OV_PAGES} from './ovtabs.jsx';
import AppContextMenu from './contextmenu.jsx';
import logoUrl from '../logo.svg';
import logo24Url from '../logo-24.svg'; // its own drawing: 16 pixels do not divide into 24
import {worldScope} from './worldscope.js';
import './styles.css';
import './pages.css';

// Every page except the Dashboard (and Simple mode, which shares its code) loads as its own chunk when first opened.
const OverlayView = lazy(() => import('./pages/Overlay.jsx'));
const Overview = lazy(() => import('./pages/Overview.jsx'));
const Doctor = lazy(() => import('./pages/Doctor.jsx'));
const MapPage = lazy(() => import('./pages/MapPage.jsx'));
const Transport = lazy(() => import('./pages/Transport.jsx'));
const Power = lazy(() => import('./pages/Power.jsx'));
const Work = lazy(() => import('./pages/Work.jsx'));
const Resources = lazy(() => import('./pages/Resources.jsx'));
const Progression = lazy(() => import('./pages/Progression.jsx'));
const Fluids = lazy(() => import('./pages/Fluids.jsx'));
const Sink = lazy(() => import('./pages/Sink.jsx'));
const Flow = lazy(() => import('./pages/Flow.jsx'));
const Multiplayer = lazy(() => import('./pages/Multiplayer.jsx'));
const Server = lazy(() => import('./pages/Server.jsx'));
const Rebuild = lazy(() => import('./pages/Rebuild.jsx'));
const Timeline = lazy(() => import('./pages/Timeline.jsx'));
const Recap = lazy(() => import('./recap.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const PluginPage = lazy(() => import('./pages/PluginPage.jsx'));

const NAV = [
    {key: 'dashboard', icon: <AppstoreOutlined/>, label: 'Dashboard'},
    {key: 'overview', icon: <BarChartOutlined/>, label: 'Overview'},
    {key: 'doctor', icon: <MedicineBoxOutlined/>, label: 'Doctor'},
    {key: 'map', icon: <CompassOutlined/>, label: 'Map'},
    {key: 'work', icon: <CheckSquareOutlined/>, label: 'Work'},
    {key: 'power', icon: <ThunderboltOutlined/>, label: 'Power'},
    {key: 'trains', icon: <NodeIndexOutlined/>, label: 'Transport'},
    {key: 'resources', icon: <ExperimentOutlined/>, label: 'Resources'},
    {key: 'fluids', icon: <Tabler name="droplet" size={14}/>, label: 'Fluids'},
    {key: 'progression', icon: <Tabler name="trophy" size={14}/>, label: 'Progression'},
    {key: 'sink', icon: <Tabler name="coins" size={14}/>, label: 'AWESOME Sink'},
    {type: 'divider'},
    {key: 'mp', icon: <TeamOutlined/>, label: 'Multiplayer'},
    {key: 'server', icon: <CloudServerOutlined/>, label: 'Server', children: SERVER_TABS.map(([k, label]) => ({key: `server/${k}`, label}))},
];
const FOOT = [{key: 'settings', icon: <SettingOutlined/>, label: 'Settings'}];
const TITLES = {
    overview: 'Overview',
    timeline: 'Timeline', // a tab of Overview
    recap: 'Recap', // a tab of Overview
    doctor: 'Doctor',
    dashboard: 'Dashboard',
    map: 'Map',
    work: 'Work',
    trains: 'Transport',
    power: 'Power',
    storage: 'Resources', // the containers view of Resources; the address stays, links and alerts use it
    resources: 'Resources',
    fluids: 'Fluids',
    progression: 'Progression',
    sink: 'AWESOME Sink',
    flow: 'Flow', // a tab of Overview
    rebuild: 'Rebuild', // opened from an area on the Map
    mp: 'Multiplayer',
    server: 'Server',
    plugin: 'Plugin', // a plugin's own page: #/plugin?show=<id>, titled with the plugin's page title
    settings: 'Settings'
};

// Pages register here as the port goes on. Until a page exists it shows a placeholder.
const PAGES = {
    dashboard: Dashboard,
    overview: Overview,
    timeline: Timeline,
    recap: Recap,
    doctor: Doctor,
    map: MapPage,
    trains: Transport,
    power: Power,
    work: Work,
    storage: Resources,
    resources: Resources,
    fluids: Fluids,
    progression: Progression,
    sink: Sink,
    flow: Flow,
    rebuild: Rebuild,
    mp: Multiplayer,
    server: Server,
    plugin: PluginPage,
    settings: Settings
};

// Ant Design's card titles are plain divs. Marking them as headings lets a screen reader jump between sections,
// in every card and window without each page saying so.
function useCardHeadings() {
    useEffect(() => {
        const mark = () => {
            for (const el of document.querySelectorAll('.ant-card-head-title:not([role])')) {
                if (!el.textContent.trim() || el.querySelector('h1, h2, h3, button, input')) continue;
                el.setAttribute('role', 'heading');
                el.setAttribute('aria-level', '2');
            }
        };
        mark();
        const seen = new MutationObserver(mark);
        seen.observe(document.body, {childList: true, subtree: true});
        return () => seen.disconnect();
    }, []);
}

/* The address holds the page, so the skip link moves focus itself. */
const SkipLink = () => (
    <Button className="skiplink" onClick={() => {
        const main = document.querySelector('.content');
        if (!main) return;
        main.tabIndex = -1;
        main.focus();
    }}>Skip to content</Button>
);

function useHashPage() {
    const pageOf = (hash) => {
        const k0 = hash.replace(/^#\/?/, '').split(/[/?]/)[0];
        const k = k0 === 'history' ? 'power' : k0; /* History became charts on Power and Overview */
        return TITLES[k] ? k : 'dashboard';
    };
    // The app opens on the page it was left on (an explicit link, like a toast click, wins).
    // The whole hash is kept, not only the page: a link to the same page with another target must show at once too.
    const [hash, setHash] = useState(() => {
        if (!window.location.hash.replace(/^#\/?/, '')) {
            const last = localStorage.getItem('sc-page');
            if (last && TITLES[last]) window.location.hash = `/${last}`;
        }
        return window.location.hash;
    });
    const page = pageOf(hash);
    useEffect(() => {
        if (page !== 'plugin') localStorage.setItem('sc-page', page); // a plugin page needs its id, which the hash carries
    }, [page]);
    useEffect(() => {
        const f = () => setHash(window.location.hash);
        window.addEventListener('hashchange', f);
        return () => window.removeEventListener('hashchange', f);
    }, []);
    // go('map', 'np-A9') opens the Map tab with that target ringed (#/map?show=...)
    return [page, (p, show) => {
        window.location.hash = `/${p}${show ? `?show=${encodeURIComponent(show)}` : ''}`;
    }];
}

// The Satiscope logo from scripts/app-icon.js. Show it at 16, 32 or 48 px, or at 24 px with its own drawing, so its pixels stay sharp.
function Logo({size = 32}) {
    return <img src={size === 24 ? logo24Url : logoUrl} width={size} height={size} alt="Satiscope logo"/>;
}

/* The rail's collapse control: an icon and a word on a bar at the foot of the rail, so it is seen. */
function SiderTrigger({collapsed}) {
    return (
        <Tooltip title={collapsed ? 'Expand the menu' : null} placement="right">
            <Flex className="sider-trigger" align="center" justify={collapsed ? 'center' : 'flex-start'} gap={12}>
                {collapsed ? <MenuUnfoldOutlined aria-label="Expand the menu"/> :
                    <MenuFoldOutlined aria-hidden="true"/>}
                {collapsed ? null : <span>Collapse menu</span>}
            </Flex>
        </Tooltip>
    );
}

function Brand({collapsed}) {
    return (
        <div className="brand">
            <Logo size={24}/>
            {collapsed ? null : <span>Satiscope</span>}
        </div>
    );
}

/* Play / Quit Satisfactory, in the rail just above the foot's separator. Play shows while the game is not running at all
   (not "running but no world loaded"), like the launcher's Play button; Quit while it runs, after a confirmation. Play keeps its
   primary (orange) fill on purpose, Douwe's call; Quit is Ant's danger (red) button, Douwe's call. */
function PlayGame({collapsed}) {
    const c = useCompanion();
    const {message} = AntApp.useApp();
    const [busy, setBusy] = useState(false);
    const g = c.status?.game;
    const running = !!g?.running;
    const starting = !running && !!g?.starting; // the launcher may update the game first: the companion waits for it
    // The game starting or stopping is the answer to the click: drop the spinner then.
    useEffect(() => setBusy(false), [running, starting]);
    if (!g || !g.launcher) return null;
    // No message on success: the button itself shows Starting, then Quit. Only a failure gets one.
    const send = (path, fail) => {
        setBusy(true);
        fetch(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'})
            .then((r) => (r.ok ? null : r.json().then((d) => Promise.reject(new Error(d.error || r.status)))))
            .catch((e) => {
                message.error(`${fail}: ${e.message}.`);
                setBusy(false);
            });
        // Quitting: do not leave the button spinning forever. Starting is held by the companion (status.game.starting).
        setTimeout(() => setBusy(false), 30000);
    };
    const label = running ? 'Quit Satisfactory' : starting ? 'Starting Satisfactory' : 'Play Satisfactory';
    return (
        <Tooltip title={collapsed ? label : null} placement="right">
            {running ? (
                <Popconfirm title="Quit Satisfactory?" description="The game closes at once. Unsaved progress is lost."
                            okText="Quit" cancelText="Cancel" placement="right"
                            onConfirm={() => send('/api/game/quit', 'Could not quit Satisfactory')}>
                    <Button className="railplay" danger icon={<Tabler name="door-exit"/>} loading={busy} aria-label={label}>
                        {collapsed ? null : label}
                    </Button>
                </Popconfirm>
            ) : (
                <Button className="railplay" type="primary" icon={<Tabler name="player-play"/>} loading={busy || starting}
                        aria-label={label}
                        onClick={() => !starting && send('/api/game/launch', 'Could not start Satisfactory')}>
                    {collapsed ? null : label}
                </Button>
            )}
        </Tooltip>
    );
}

/* After an update the new version starts, and says so once: a small friendly message ("Updated to 0.1-a7!"). The version the
   app last ran as is remembered in localStorage; a first run only records it. */
function UpdatedNotice() {
    const {message} = AntApp.useApp();
    const {update} = useCompanion();
    const current = update?.current;
    useEffect(() => {
        // The page that played the restart reloads in a moment: leave the message to the page that loads next.
        if (!current || window.__scRestarting) return;
        const seen = localStorage.getItem('sc-seen-version');
        if (seen && seen !== current) message.success({
            key: 'updated',
            duration: 8,
            content: `Updated to ${displayVersion(current)}!`
        });
        localStorage.setItem('sc-seen-version', current);
    }, [current, message]);
    return null;
}

// Alerts raised while the Satiscope window is not focused (fuse, batteries, derailed train, full storage) show as an
// Ant notification with a Show action. In-app feedback uses messages instead. While the window has
// no focus, Electron also shows its own Windows toast (electron/main.cjs).
const ALERT_PAGE = {
    fuse: 'power',
    batteryEmpty: 'power',
    batteryLow: 'power',
    derailed: 'trains',
    storageFull: 'storage',
    playerJoin: 'map',
    playerLeave: 'map',
    serverOff: 'server',
    serverSlow: 'server',
    serverNoAutosave: 'server',
    serverJoin: 'server'
};

function useDesktopAlerts(go) {
    const {notification, message} = AntApp.useApp();
    const {onAlerts, status} = useCompanion();
    const away = useRef(false);
    away.current = !!status?.world?.away;
    useEffect(() => onAlerts((list) => {
        // A test alert (Settings, Send a test alert) shows here even when the window has focus, so it is never lost.
        const shown = document.hasFocus() ? list.filter((a) => a.test) : list;
        for (const a of shown) {
            // One per problem, so a reminder replaces the older one. A test always shows as a new one.
            const key = a.test ? `alert-test-${Date.now()}` : `alert-${a.key ?? a.kind}`;
            const page = ALERT_PAGE[a.kind] || 'dashboard';
            notification[a.test || a.kind === 'playerJoin' || a.kind === 'playerLeave' ? 'info' : a.kind === 'fuse' || a.kind === 'derailed' || a.kind === 'batteryEmpty' ? 'error' : 'warning']({
                key, placement: 'bottomRight', duration: 0, title: a.title, description: a.body,
                actions: <Button size="small" onClick={async () => {
                    notification.destroy(key);
                    // An alert about the played world while another is on screen: switch back first.
                    if (a.world && away.current) {
                        try {
                            await postWorld('view', {world: null});
                        } catch (e) {
                            message.error(`Could not switch world: ${e.message}.`);
                            return;
                        }
                    }
                    go(page);
                }}>Show</Button>,
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [notification, message, onAlerts]);
}

// Install from the rail button. The progress shows as the button's state (update.busy comes from the companion); only a failure is announced.
function startInstall(message) {
    return fetch('/api/update/install', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'})
        .then(async (r) => {
            if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
        })
        .catch((e) => message.error(`Could not install the update: ${e.message}.`));
}

const isBusy = (update) => ['downloading', 'installing', 'restarting'].includes(update?.busy);

/* Short display form of a SemVer version (docs/versioning.md): x.y.0-alpha.N -> x.y-aN, x.y.0-beta.N -> x.y-bN,
   x.y.0 -> x.y, x.y.Z (Z >= 1) -> x.y.Z. Anything else is shown as it is. */
export function displayVersion(v) {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta)\.(\d+))?$/i.exec(String(v));
    if (!m) return String(v);
    const [, x, y, z, stage, n] = m;
    if (stage) return z === '0' ? `${x}.${y}-${stage[0].toLowerCase()}${n}` : String(v);
    return z === '0' ? `${x}.${y}` : `${x}.${y}.${z}`;
}

/* Foot of the rail, above the collapse control: the update (when one is available) and Settings. Clicking the update installs it
   in the installed app, else opens the release page. */
function RailFoot({page, go, collapsed, onPick}) {
    const {message} = AntApp.useApp();
    const {update, guest} = useCompanion();
    const working = isBusy(update);
    const install = () => {
        if (!update.canInstall) {
            window.open(update.latest.url, '_blank', 'noopener');
            return;
        }
        startInstall(message);
    };
    const label = working ? 'Installing update' : `Update to ${displayVersion(update?.latest?.version || '')}`;
    return (
        <div className="railfoot">
            {update?.available ? (
                <Tooltip title={collapsed ? label : null} placement="right">
                    <Button className="railupdate" icon={working ? <SyncOutlined spin/> : <DownloadOutlined/>}
                            disabled={working} onClick={install} aria-label={label}>
                        {collapsed ? null : label}
                    </Button>
                </Tooltip>
            ) : null}
            <Menu mode="inline" selectedKeys={[page]} items={guest ? [] : FOOT} onClick={(e) => {
                onPick?.();
                go(e.key);
            }} style={{borderInlineEnd: 0, background: 'transparent'}}/>
        </div>
    );
}

const OWN_PAGES = ['settings', 'server', 'plugin', 'mp', 'progression', 'fluids']; // about this Satiscope, not about the world on screen
const HOST_PAGES = ['timeline', 'recap', 'rebuild']; // need the saves or the history on the PC the world is played on

function Shell() {
    const [rawPage, go] = useHashPage();
    useDesktopAlerts(go);
    useDoctorLifecycle();
    const c = useCompanion();
    const guest = !!c.guest; // a friend's link: no Settings, no Server, nothing that changes the host
    const missing = (guest && OWN_PAGES.includes(rawPage)) || (c.limited && HOST_PAGES.includes(rawPage));
    const page = missing ? 'dashboard' : rawPage;
    const nav = guest ? NAV.filter((n) => !n.type && !['mp', 'server', 'progression', 'fluids'].includes(n.key)) : NAV;
    const narrow = !Grid.useBreakpoint().md;
    const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sc-rail-collapsed') === '1');
    const setCollapsedStored = (v) => {
        setCollapsed(v);
        try {
            localStorage.setItem('sc-rail-collapsed', v ? '1' : '0');
        } catch { /* ignore */
        }
    };
    const Page = PAGES[page];

    const [navOpen, setNavOpen] = useState(false);
    // The window title names the page, so tabs, history and screen readers can tell pages apart.
    useEffect(() => {
        document.title = TITLES[page] === 'Dashboard' ? 'Satiscope' : `${TITLES[page]} - Satiscope`;
    }, [page]);
    useCardHeadings();
    const [worlds, setWorlds] = useState(false);
    const openWorlds = () => setWorlds(true);
    const shownWorld = c.status?.world?.shown ?? worldScope(); // pages start over when another world comes on screen
    // Remember when the app was last open, for the recap's While away.
    const known = !!c.status;
    useEffect(() => {
        if (!known) return undefined;
        const mark = () => document.visibilityState === 'visible' && markSeen();
        mark();
        const id = setInterval(mark, 60000);
        return () => clearInterval(id);
    }, [known, shownWorld]);
    const empty = noWorlds(c.status);
    // On a phone a horizontal menu collapsed to one page and "â€¦"; the pages go in a drawer instead.
    const serverTab = useServerTab();
    const serverConfigured = !!c.server?.configured;
    // Server carries an orange mark while the server needs you; its tabs sit under it.
    const serverNeeds = ['slow', 'off', 'blocked'].includes(c.server?.reach);
    const shut = collapsed && !narrow;
    // Plugins that run and have a page get a rail item each, above the divider (page: src/plugins, docs/plugins.md).
    const pluginPages = (c.plugins?.plugins ?? []).filter((x) => x.page && x.state === 'running');
    const pluginKey = pluginPages.map((x) => `${x.id}:${x.page.title}`).join('|');
    const openId = page === 'plugin' ? pluginIdOfHash() : null;
    const menu = useMemo(() => (
        <Menu key={shut ? 'shut' : 'open'} mode="inline"
              selectedKeys={[page === 'server' && serverConfigured ? `server/${serverTab}` : page === 'plugin' ? `plugin/${openId}` : page === 'storage' ? 'resources' : OV_PAGES.includes(page) ? 'overview' : page === 'rebuild' ? 'map' : page]}
              openKeys={shut ? undefined : page === 'server' ? ['server'] : []} items={(guest ? nav : [
                  ...NAV.slice(0, NAV.findIndex((n) => n.type === 'divider')),
                  ...pluginPages.map((x) => ({key: `plugin/${x.id}`, icon: <Tabler name={hasTabler(x.page.icon) ? x.page.icon : 'puzzle'} size={14}/>, label: x.page.title})),
                  ...NAV.slice(NAV.findIndex((n) => n.type === 'divider')),
              ]).map((n) => {
                  if (n.key !== 'server') return n;
                  return {
                      ...n,
                      children: serverConfigured ? n.children : undefined,
                      onTitleClick: serverConfigured ? () => {
                          setNavOpen(false);
                          go('server', 'status');
                      } : undefined,
                      label: serverNeeds
                          ? <Flex justify="space-between" align="center">Server<ExclamationCircleFilled aria-label="Needs attention" style={{color: C.orange}}/></Flex>
                          : n.label,
                  };
        })} onClick={(e) => {
            setNavOpen(false);
            const [p, show] = e.key.split('/');
            go(p, show);
        }}
              style={{borderInlineEnd: 0, flex: 'none', minWidth: 0, background: 'transparent'}}/>
        // eslint-disable-next-line react-hooks/exhaustive-deps
    ), [page, serverTab, serverNeeds, serverConfigured, shut, guest, pluginKey, openId]);

    /* Simple mode (Dashboard only, remembered as sc-simple): no rail, just the problems and a few figures for a window
       beside the game. Leaving it, or clicking a problem in it, opens the full app. */
    const [simple, setSimple] = useStore('sc-simple', false);
    if (simple && page === 'dashboard') {
        const open = (p, show) => {
            setSimple(false);
            go(p, show);
        };
        return (
            <Layout style={{minHeight: 'var(--vh)'}}>
                <Layout.Content className="content simple">
                    <Flex className="pagehead" align="center" justify="space-between" wrap gap={8}>
                        <Flex align="center" gap={10}><Logo/><h1>Satiscope</h1></Flex>
                        <Flex align="center" gap={12} wrap>
                            <StatusLine onWorlds={openWorlds}/>
                            <Tooltip title="Back to the full app with every page">
                                <Button icon={<ExpandOutlined/>} onClick={() => setSimple(false)}>Full view</Button>
                            </Tooltip>
                        </Flex>
                    </Flex>
                    <UpdatedNotice/>
                    {empty ? <NoSaves/> : <Simple key={shownWorld} open={open}/>}
                    <WorldsModal open={worlds} onClose={() => setWorlds(false)}/>
                </Layout.Content>
            </Layout>
        );
    }

    const content = (
        <Layout.Content className={`content${page === 'map' ? ' mappage' : page === 'plugin' || page === 'progression' || page === 'fluids' ? ' fitpage' : ''}`}>
            <Flex className="pagehead" align="center" justify="space-between" wrap gap={8}>
                <Flex align="baseline" gap={8}>
                    <h1>{page === 'plugin' ? (c.plugins?.plugins.find((x) => x.id === openId)?.page?.title ?? TITLES.plugin) : TITLES[page]}</h1>
                    {page === 'server' && serverConfigured ? (
                        <>
                            <span className="sv-crumb" aria-hidden="true">/</span>
                            <h2 className="sv-tabhead">{SERVER_TABS.find(([k]) => k === serverTab)?.[1] ?? 'Status'}</h2>
                        </>
                    ) : null}
                </Flex>
                <Flex align="center" gap={12} wrap>
                    {page === 'server' ? <ServerHead/> : <StatusLine onWorlds={openWorlds}/>}
                    {page === 'dashboard' ? (
                        <Tooltip title="Only the problems and a few figures, for a window beside the game">
                            <Button icon={<CompressOutlined/>} onClick={() => setSimple(true)}>Simple</Button>
                        </Tooltip>
                    ) : null}
                    {page === 'server' || guest ? null : <Button icon={<ReloadOutlined/>} loading={c.refreshing} onClick={c.refresh}
                                                       aria-label="Refresh">Refresh</Button>}
                </Flex>
            </Flex>
            <UpdatedNotice/>
            {guest ? <AppOffer/> : <ShareBanner except={page === 'mp' ? shownWorld : null}/>}
            {OV_PAGES.includes(page) && !empty ? <OverviewTabs page={page} limited={c.limited} go={go}/> : null}
            <ErrorBoundary label={TITLES[page] || 'This page'} resetKey={`${shownWorld}${window.location.hash}`}>
                <Suspense fallback={<div className="pageload" role="status" aria-label="Loading"/>}>
                    {empty && page !== 'settings' && page !== 'server' && page !== 'mp' ? <NoSaves/>
                        : <Page key={page === 'server' ? 'server' : `${shownWorld}${window.location.hash}`} go={go}/>}
                </Suspense>
            </ErrorBoundary>
            <WorldsModal open={worlds} onClose={() => setWorlds(false)}/>
        </Layout.Content>
    );

    return narrow
        ? (
            <Layout style={{minHeight: 'var(--vh)'}}>
                <SkipLink/>
                <Layout.Header className="topbar">
                    <Brand/><span style={{flex: 1}}/>
                    <Button icon={<MenuOutlined/>} onClick={() => setNavOpen(true)} aria-label="Open pages"
                            aria-expanded={navOpen}>Pages</Button>
                </Layout.Header>
                <Drawer open={navOpen} onClose={() => setNavOpen(false)} placement="left" width={240} title={<Brand/>}
                        closable={{'aria-label': 'Close pages'}}
                        styles={{body: {padding: 4, display: 'flex', flexDirection: 'column'}}}><WorldSwitcher
                    onWorlds={openWorlds} onPick={() => setNavOpen(false)}/>{menu}<PlayGame/><GuestNote/><RailFoot
                    page={page} go={go} onPick={() => setNavOpen(false)}/></Drawer>
                {content}
            </Layout>
        )
        : (
            <Layout style={{minHeight: 'var(--vh)'}}>
                <SkipLink/>
                <Layout.Sider collapsible collapsed={collapsed} onCollapse={setCollapsedStored} width={200}
                              collapsedWidth={64} className="sider"
                              trigger={<SiderTrigger collapsed={collapsed}/>}>
                    <Brand collapsed={collapsed}/>
                    <WorldSwitcher collapsed={collapsed} onWorlds={openWorlds}/>
                    <div className="railbody">{menu}<PlayGame collapsed={collapsed}/><GuestNote collapsed={collapsed}/><RailFoot page={page} go={go} collapsed={collapsed}/></div>
                </Layout.Sider>
                <Layout>{content}</Layout>
            </Layout>
        );
}

function RightClickMenu() {
    const [page, go] = useHashPage();
    const c = useCompanion();
    const pages = useMemo(() => NAV.filter((n) => !n.type && !n.disabled && !(c.guest && (n.key === 'server' || n.key === 'mp'))), [c.guest]);
    return <AppContextMenu page={page} pages={pages} go={go} refresh={c.refresh}/>;
}

/* The installer closes Satiscope and starts the new version. The companion reports busy 'restarting' (the demo plays it), the
   page covers the app with a plain message and loads again when that ends, so it runs as the new version. */
function RestartOverlay() {
    const {update} = useCompanion();
    const restarting = update?.busy === 'restarting';
    const restartIn = useRestartCountdown(update);
    const was = useRef(false);
    useEffect(() => {
        if (restarting) {
            was.current = true;
            window.__scRestarting = true;
        }
        else if (was.current) window.location.reload();
    }, [restarting]);
    if (!restarting) return null;
    return (
        <Flex className="restarting" role="alert" align="center" justify="center" vertical gap={12}>
            <SyncOutlined spin aria-hidden="true" style={{fontSize: 24}}/>
            <Typography.Text strong>Restarting in {restartIn} sec.</Typography.Text>
            <Typography.Text type="secondary">Installing {displayVersion(update.latest?.version || '')}.</Typography.Text>
        </Flex>
    );
}

export default function App() {
    // The desktop app's minimap overlay window opens #/overlay: just the map, no shell, no notifications.
    if (window.location.hash.startsWith('#/overlay')) {
        document.documentElement.classList.add('overlay');
        return (
            <ConfigProvider theme={themeConfig}>
                <Motion overlay/>
                <ErrorBoundary><CompanionProvider><Suspense fallback={null}><OverlayView/></Suspense></CompanionProvider></ErrorBoundary>
            </ConfigProvider>
        );
    }
    return (
        <ConfigProvider theme={themeConfig}>
            <AntApp message={{maxCount: 3}} notification={{placement: 'bottomRight'}}>
                <Motion/>
                <SharedView/>
                <Announcement/>
                <ErrorBoundary><CompanionProvider><Shell/><RightClickMenu/><RestartOverlay/></CompanionProvider></ErrorBoundary>
            </AntApp>
        </ConfigProvider>
    );
}
