// One connection to sharing through satiscope.app with what is saved for a friend's link (src/friendfactories.js): for the
// factory on show (src/friendrelay.js) and for the look whether a saved link still works.
import {RelayView} from './relayview.js';

export const OVER = new Set(['gone', 'off', 'full', 'busy']);

/** One connection with what is saved for this link. Ends with close(). */
export async function reader(friends, id, {onPart, onChange}) {
    const item = friends.items.get(id);
    const view = new RelayView({
        relay: friends.relay, h: item.h, t: await friends.token(id), device: item.device, seen: item.seen ?? {},
        onSeen: (seen) => friends.saveSeen(id, seen), onPart: (name, value) => onPart(view, name, value), onChange: () => onChange(view),
        WebSocket: friends.WebSocket, now: friends.now,
    });
    await view.start();
    return view;
}

export const nameIn = (head) => head?.status?.health?.world ?? null;

/** Whether a saved link still works: {state: 'open' | 'closed' | 'gone', name}. */
export async function probeRelay(friends, id, {timeoutMs = 8000} = {}) {
    if (!friends.relay) return {state: 'closed', name: null};
    let done;
    let head = null;
    const answer = new Promise((resolve) => (done = resolve));
    const look = (view) => {
        if (view.state === 'gone') done('gone');
        else if (view.state === 'full') done('open'); // it works, on three other devices
        else if (OVER.has(view.state)) done('closed');
        else if (head) done('open'); // also with the host's PC off: the last data can be seen
    };
    const view = await reader(friends, id, {onPart: (v, name, value) => (name === 'head' && (head = value), look(v)), onChange: look});
    const timer = setTimeout(() => done('closed'), timeoutMs);
    try {
        return {state: await answer, name: nameIn(head)};
    } finally {
        clearTimeout(timer);
        view.close();
    }
}
