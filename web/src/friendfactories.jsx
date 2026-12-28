// Factories friends share with you (src/friendfactories.js): saved by the desktop app from a friend's link. Each one is a
// world named `shared:<id>`, so the switcher and every page treat it like your own (worlds.jsx).
import {useCallback, useEffect, useState} from 'react';
import {App as AntApp} from 'antd';
import {forgetWorldStores} from './worldscope.js';

export const FRIEND_STATE = {
    open: {icon: 'world-share', text: 'Shared now'},
    closed: {icon: 'plug-off', text: 'Not shared right now'},
    gone: {icon: 'link-off', text: 'Link no longer works'},
};
export const friendState = (f) => FRIEND_STATE[f.state] ?? {icon: 'world-share', text: 'Checking'};
export const canOpen = (f) => f.state !== 'closed' && f.state !== 'gone';

async function call(path, body) {
    const r = await fetch(`/api/friend-factories${path}`, body && {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.status);
    return d;
}

/** Ask every host whether it shares now; the answer comes back in status.world.list. */
export const checkFriends = () => call('/status').catch(() => {});

/** The saved factories with their address, for the Worlds window. Whether each is shared now comes with `world` (status.world). */
export function useFriendFactories(enabled, world) {
    const {message} = AntApp.useApp();
    const [items, setItems] = useState([]);
    const known = world?.list.filter((w) => w.kind === 'shared') ?? [];
    const names = JSON.stringify(known.map((w) => [w.name, w.label])); // one was added, renamed or removed
    useEffect(() => {
        if (enabled) checkFriends();
    }, [enabled]);
    useEffect(() => {
        if (enabled) call('').then((d) => setItems(d.items ?? []), () => {});
    }, [enabled, names]);
    const remove = useCallback((f) => call('/remove', {id: f.id}).then((d) => {
        setItems(d.items ?? []);
        forgetWorldStores(`shared:${f.id}`);
    }, (e) => message.error(`Could not remove ${f.name}: ${e.message}.`)), [message]);
    return {items: items.map((f) => ({...f, state: known.find((w) => w.name === `shared:${f.id}`)?.state ?? f.state})), remove};
}
