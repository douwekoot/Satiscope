// Factories friends share with you (src/friendfactories.js): saved by the desktop app from a friend's link, listed in
// the world switcher and the Worlds window. In the app they open below the title bar (sharedview.jsx), in a browser in a
// new tab.
import {useCallback, useEffect, useState} from 'react';
import {App as AntApp} from 'antd';

const inApp = /Electron\//.test(navigator.userAgent);

export const OPENING = 'shared-opening'; // the message while the app looks a factory up

export const FRIEND_STATE = {
    open: {icon: 'world-share', text: 'Shared now'},
    closed: {icon: 'plug-off', text: 'Not shared right now'},
    gone: {icon: 'link-off', text: 'Link no longer works'},
};
export const friendState = (f) => FRIEND_STATE[f.state] ?? {icon: 'world-share', text: 'Checking'};

async function call(path, body) {
    const r = await fetch(`/api/friend-factories${path}`, body && {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.status);
    return d;
}

/** `enabled` is false on a page a friend looks at: the list is the host's own. */
export function useFriendFactories(enabled) {
    const {message} = AntApp.useApp();
    const [items, setItems] = useState([]);
    const load = useCallback(() => call('').then((d) => setItems(d.items ?? []), () => {}), []);
    const check = useCallback(() => call('/status').then((d) => setItems(d.items ?? []), () => {}), []);
    useEffect(() => {
        if (!enabled) return;
        load();
        const events = ['focus', 'satiscope-shared']; // the app may have added one from a link
        for (const e of events) window.addEventListener(e, load);
        return () => {
            for (const e of events) window.removeEventListener(e, load);
        };
    }, [enabled, load]);
    const open = useCallback(async (f) => {
        if (inApp) {
            message.loading({key: OPENING, content: `Opening ${f.name}`, duration: 0});
            return window.location.assign(`/__window/shared/${f.id}`); // electron/main.cjs catches it
        }
        const tab = window.open('', '_blank'); // now, while the click still counts
        try {
            const d = await call('/open', {id: f.id});
            if (d.url && tab) {
                tab.opener = null;
                tab.location.replace(d.url);
                return;
            }
            tab?.close();
            message.warning(tab ? `${f.name}: ${friendState(d).text.toLowerCase()}.` : 'The browser blocked the new tab.');
            check();
        } catch (e) {
            tab?.close();
            message.error(`Could not open ${f.name}: ${e.message}.`);
        }
    }, [message, check]);
    const remove = useCallback((f) => call('/remove', {id: f.id}).then((d) => {
        setItems(d.items ?? []);
        if (inApp) window.location.assign(`/__window/unshared/${f.id}`); // forgets its cookies
    }, (e) => message.error(`Could not remove ${f.name}: ${e.message}.`)), [message]);
    return {items, check, open, remove};
}
