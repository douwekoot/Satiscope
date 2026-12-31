// Live data from the companion on the same origin: /api/status, /api/live, /api/tips, /api/alerts and the
// /api/events stream. One provider at the top of the app; pages read it with useCompanion().
import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {message} from 'antd';

import {setGuestScope, setWorldScope, storeKey, worldKey} from './worldscope.js';
import {configureBoard, loadBoard, noteBoard} from './boardstore.js';
import {onStoreFail} from './store.js';
import {emitChanged, setMoves} from './moves.js';
import GuestEnded from './guestended.jsx';
import GuestWelcome from './guestwelcome.jsx';

const Ctx = createContext(null);
export const useCompanion = () => useContext(Ctx);

/* While an update is restarting the app: whole seconds left, counting 2 then 1 (null when not restarting). The
   installer's own time varies, so the count only tells that the restart has begun; it stays at 1 until the page reloads. */
export function useRestartCountdown(update) {
    const restarting = update?.busy === 'restarting';
    const [left, setLeft] = useState(null);
    useEffect(() => {
        if (!restarting) {
            setLeft(null);
            return undefined;
        }
        setLeft(2);
        const id = setTimeout(() => setLeft(1), 1000);
        return () => clearTimeout(id);
    }, [restarting]);
    return restarting ? left ?? 2 : null;
}

const SHARE_MISSES = 3; // unanswered checks in a row before a friend sees Sharing stopped
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Asks the host's share whether it still answers: null = yes, 'rejected' = a 401 (link revoked, expired or replaced), 'stopped' = no answer.
const probeShare = () => fetch('/api/status', {cache: 'no-store', signal: AbortSignal.timeout(8000)}).then((r) => (r.status === 401 ? 'rejected' : r.ok || r.status === 429 ? null : 'stopped')).catch(() => 'stopped');

// A shared page, by invite link or ({ general: true }) by the address alone: { name, scope, world }; null on the host's own page (404). A dropped request must not make a friend's
// page act as the host's, so it is asked again.
async function whoAmI() {
    for (let i = 0; i < 5; i++) {
        if (i) await wait(1000);
        const r = await fetch('/share/me').catch(() => null);
        if (r && r.status < 500 && r.status !== 429) return r.ok ? r.json().catch(() => null) : null;
    }
    return null;
}

// Which world the page's stores belong to. A friend's status names only the world the host plays.
function scopeTo(d) {
    if (d.shared) return setGuestScope(d.health?.world ?? d.save?.world ?? d.last?.world);
    setWorldScope(d.world);
    configureBoard({friend: d.world?.friend ?? null}); // a friend's board may be view only
}

const getJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${url}: ${r.status}`))));

export function CompanionProvider({children}) {
    const [status, setStatus] = useState(null); // { online, summary, health, save }
    const [live, setLive] = useState(null);
    const [tips, setTips] = useState([]);
    const [alerts, setAlerts] = useState([]);
    const [connected, setConnected] = useState(false);
    const [updatedAt, setUpdatedAt] = useState(null);
    const [staticAt, setStaticAt] = useState(0); // changes when the companion has reloaded the static layers
    const [refreshing, setRefreshing] = useState(false);
    const [overlay, setOverlay] = useState(null); // the overlay options after a change (the hotkey, another window)
    const [update, setUpdate] = useState(null); // /api/update: { current, available, latest, error, busy, tokenSet, canInstall }; null when not offered
    const [unreachable, setUnreachable] = useState(false);
    const [ended, setEnded] = useState(null); // a friend's link whose host stopped answering: 'stopped' | 'rejected'
    const [retrying, setRetrying] = useState(false);
    const [server, setServer] = useState(null); // the dedicated server (/api/server); null when the companion has none
    const [me, setMe] = useState(undefined); // a friend's link: { name, scope, world }; null on the host's own page; undefined until known
    const [boardReady, setBoardReady] = useState(false); // the Work board has been asked for (or there is none)
    const [polling, setPolling] = useState(false); // a friend's link through a tunnel without a live stream: the app asks every 3 s
    const [plugins, setPlugins] = useState(null); // /api/plugins: { checkList, listCheckedAt, listError, plugins: [...] }; null when the companion has none
    const alertListeners = useRef(new Set());
    const meP = useRef(null);
    const guestRef = useRef(null);
    const esRef = useRef(null);
    const gone = useRef(false); // the page is closing
    const checking = useRef(false);
    const boardTok = useRef(null);
    const world = useRef(null);
    const followed = useRef(null);

    // The Work board follows the world on screen.
    const startBoard = useCallback((d) => {
        meP.current.then(() => {
            const t = `world:${worldKey(d) ?? ''}`; // the same name the server picks the board by
            if (boardTok.current === t) return;
            boardTok.current = t;
            loadBoard(t, storeKey).finally(() => setBoardReady(true));
        });
    }, []);

    // A friend's page lost the host: ask again a few times before saying so, and keep asking, so it comes back by itself.
    const checkShare = useCallback(async () => {
        if (checking.current || !(await meP.current) || checking.current) return;
        checking.current = true;
        let misses = 0;
        let kind = null;
        while (!gone.current && (kind = await probeShare())) {
            misses++;
            if (kind === 'rejected' || misses >= SHARE_MISSES) setEnded(kind);
            await wait(kind === 'rejected' ? 30000 : 3000);
        }
        checking.current = false;
        if (gone.current) return;
        setEnded(null);
        if (esRef.current?.readyState === 2) setPolling(true); // the browser gave up on the live stream
    }, []);

    useEffect(() => {
        let closed = false;
        gone.current = false;
        onStoreFail(message.error);
        meP.current = whoAmI().then((d) => {
            guestRef.current = d;
            configureBoard({guest: d, notify: message});
            if (!closed) setMe(d);
            return d;
        });
        getJson('/api/live').then((d) => {
            if (!closed && d && Object.keys(d).length) {
                setLive(d);
                setUpdatedAt(Date.now());
            }
        }).catch(() => {
        });
        getJson('/api/update').then((d) => !closed && setUpdate(d)).catch(() => {
        });
        getJson('/api/server').then((d) => !closed && setServer(d)).catch(() => {
        });
        getJson('/api/plugins').then((d) => !closed && setPlugins(d)).catch(() => {
        });
        getJson('/api/alerts').then((d) => !closed && setAlerts(d)).catch(() => {
        });
        const es = new EventSource('/api/events');
        esRef.current = es;
        let heard = false;
        // A tunnel without a live stream accepts the request and never sends: after 10 s of silence the app asks instead.
        const quiet = setTimeout(() => !heard && meP.current.then((d) => d && !closed && setPolling(true)), 10000);
        es.onopen = () => {
            setConnected(true);
            setEnded(null);
        };
        es.onerror = () => {
            setConnected(false); // EventSource reconnects by itself
            setUnreachable(true);
            checkShare();
        };
        const on = (name, fn) => es.addEventListener(name, (e) => {
            heard = true;
            try {
                fn(JSON.parse(e.data));
            } catch { /* ignore a bad frame */
            }
        });
        on('status', (d) => {
            scopeTo(d); // before anything renders for this world
            const shown = d.world?.shown ?? null;
            if (world.current !== shown) {
                world.current = shown;
                staticCache = null;
                setMoves(null);
            }
            // Another world is followed: the feed and the alert list were about the previous one.
            const now = d.world?.followed ?? null;
            if (followed.current && now && followed.current !== now) {
                setTips([]);
                setAlerts([]);
            }
            if (now) followed.current = now;
            setStatus(d);
            startBoard(d);
        });
        on('board', (d) => noteBoard(d, storeKey));
        on('live', (d) => {
            setMoves(null); // it holds where everything is
            setLive(d);
            setUpdatedAt(Date.now());
        });
        on('tips', (d) => setTips((old) => {
            // The first frame is the whole feed, later frames add to it.
            const seen = new Set(old.map((t) => t.id));
            return [...old, ...d.filter((t) => !seen.has(t.id))].slice(-60);
        }));
        on('alerts', (d) => {
            setAlerts((old) => [...old, ...d].slice(-30));
            alertListeners.current.forEach((fn) => fn(d));
        });
        on('static', (d) => setStaticAt(d.at));
        on('move', (d) => setMoves(d));
        on('changed', (d) => emitChanged(d.endpoints));
        on('settings', (d) => d.overlay && setOverlay(d.overlay));
        on('update', (d) => setUpdate(d));
        on('server', (d) => setServer(d));
        on('plugins', (d) => setPlugins(d));
        return () => {
            closed = true;
            gone.current = true;
            clearTimeout(quiet);
            es.close();
        };
    }, []);

    // The host can switch what anyone with the address may do while the page is open. A failed ask changes nothing.
    useEffect(() => {
        if (!me) return undefined;
        const id = setInterval(() => fetch('/share/me').then((r) => (r.ok ? r.json() : null)).then((d) => {
            if (!d || (d.scope === me.scope && !!d.general === !!me.general)) return;
            guestRef.current = d;
            configureBoard({guest: d});
            setMe(d);
        }).catch(() => {
        }), 30000);
        return () => clearInterval(id);
    }, [me]);

    const [welcomed, setWelcomed] = useState(() => !!localStorage.getItem('sc-guest-seen'));
    const welcome = useCallback(() => {
        try {
            localStorage.setItem('sc-guest-seen', '1');
        } catch { /* it then shows again next time */
        }
        setWelcomed(true);
    }, []);

    // Polling for a friend whose link has no live stream: status and live every 3 s (the server answers 304 when nothing changed).
    useEffect(() => {
        if (!polling) return undefined;
        let n = 0;
        const tick = () => {
            n++;
            getJson('/api/status').then((d) => {
                scopeTo(d);
                setStatus(d);
                startBoard(d);
            }).catch(() => {
                setUnreachable(true);
                checkShare();
            });
            getJson('/api/live').then((d) => {
                if (d && Object.keys(d).length) {
                    setLive(d);
                    setUpdatedAt(Date.now());
                }
            }).catch(() => {
            });
            if (n % 3 === 0) {
                getJson('/api/alerts').then((d) => setAlerts(d)).catch(() => {
                });
                noteBoard(null, storeKey);
            }
            if (n % 20 === 0) setStaticAt(Date.now());
        };
        tick();
        const id = setInterval(tick, 3000);
        return () => clearInterval(id);
    }, [polling]);

    const retry = useCallback(() => {
        setRetrying(true);
        probeShare().then((k) => (k ? setEnded(k) : window.location.reload())).finally(() => setRetrying(false));
    }, []);

    const refresh = useCallback(async () => {
        setRefreshing(true);
        try {
            await getJson('/api/refresh');
        } catch { /* the status line shows the state */
        } finally {
            setRefreshing(false);
        }
    }, []);

    const onAlerts = useCallback((fn) => {
        alertListeners.current.add(fn);
        return () => alertListeners.current.delete(fn);
    }, []);

    // Pages only get data of the world the status names: live data of another one waits for its status.
    const shown = status?.world?.shown;
    const match = live && shown && live.world && live.world !== shown ? null : live;
    const away = !!status?.world?.away;
    const friend = status?.world?.friend ?? null;
    const value = useMemo(
        () => ({
            status, live: match, tips: away ? [] : tips, alerts: away ? [] : alerts, connected, updatedAt, staticAt,
            refresh, refreshing, onAlerts, update, server, polling, plugins, overlay,
            guest: me ?? null, // this page is a friend's link to someone else's Satiscope
            friend, // { id, scope, state }: your own app shows a factory a friend shares with you
            limited: !!(me || friend), // either way, nothing that needs the host's own PC (saves, history of play, area edits)
        }),
        [status, match, away, tips, alerts, connected, updatedAt, staticAt, refresh, refreshing, onAlerts, update, server, me, friend, polling, plugins, overlay],
    );
    // Nothing renders before the first status: until it names the world, a page could write into the wrong one's stores.
    return <Ctx.Provider value={value}>{(status || unreachable) && me !== undefined && (boardReady || unreachable) ? (ended ? <GuestEnded kind={ended} world={status?.health?.world} updatedAt={updatedAt} onRetry={retry} retrying={retrying}/> : me?.general && !welcomed ? <GuestWelcome world={status?.health?.world} scope={me.scope} onOpen={welcome}/> : children) : <div className="pageload" role="status" aria-label="Loading"/>}</Ctx.Provider>;
}

// The static layers (belts, rails, power lines, about 1 MB): loaded on first use and again when the companion reloads them.
let staticCache = null;

export function useStaticLayers() {
    const {staticAt} = useCompanion();
    const [layers, setLayers] = useState(staticCache?.layers ?? null);
    useEffect(() => {
        let live = true;
        if (staticCache && staticCache.at === staticAt) {
            setLayers(staticCache.layers);
            return undefined;
        }
        fetch('/api/static').then((r) => (r.ok ? r.text() : Promise.reject(new Error(`/api/static: ${r.status}`)))).then((text) => {
            // They are asked for every minute and rarely differ: the same answer keeps the same objects, so nothing is worked out or drawn again.
            const d = staticCache?.text === text ? staticCache.layers : JSON.parse(text);
            staticCache = {at: staticAt, text, layers: d};
            if (live) setLayers(d);
        }).catch(() => {
        });
        return () => {
            live = false;
        };
    }, [staticAt]);
    return layers;
}

/* True while the figures on screen come from a .sav: no power, tips or doctor, and item rates are estimates. */
export const fromSave = (status) => !!status?.save && !status.online;

// 'live' | 'paused' | 'menu' | 'closed' | 'away' | 'loading': what the header shows.
export function gameState({status, connected}) {
    if (!connected && !status) return 'loading';
    if (!status) return 'loading';
    if (status.world?.away) return 'away'; // another world than the followed one: saved data
    if (status.online) return status.health?.paused ? 'paused' : 'live';
    if (status.game?.running === true && status.online === false) return 'menu';
    return 'closed';
}
