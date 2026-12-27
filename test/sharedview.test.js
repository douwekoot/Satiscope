// The view that shows a friend's factory (electron/sharedwin.cjs), with stand-ins for Electron's own parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';

const {SharedView, boundsIn} = createRequire(import.meta.url)('../electron/sharedwin.cjs');

function setup() {
    const sessions = new Map();
    const session = {
        fromPartition(name) {
            if (!sessions.has(name)) {
                const s = new EventEmitter();
                Object.assign(s, {
                    name, cleared: false, ua: 'Mozilla/5.0 Satiscope/1.1.0 Chrome/140 Electron/45.5.0 Safari/537',
                    setPermissionRequestHandler: (f) => (s.request = f), setPermissionCheckHandler: (f) => (s.check = f),
                    setDevicePermissionHandler: (f) => (s.device = f), webRequest: {onBeforeRequest: (f) => (s.before = f)},
                    getUserAgent: () => s.ua, setUserAgent: (u) => (s.ua = u), clearStorageData: async () => (s.cleared = true),
                });
                sessions.set(name, s);
            }
            return sessions.get(name);
        },
    };
    class WebContentsView {
        constructor({webPreferences}) {
            this.prefs = webPreferences;
            const c = this.webContents = new EventEmitter();
            Object.assign(c, {
                session: webPreferences.session, closed: false, focus: () => (c.focused = true), close: () => (c.closed = true),
                loadURL: async (u) => (c.url = u), setWindowOpenHandler: (f) => (c.opens = f),
            });
            shared.harden(c); // main.cjs does it in web-contents-created
        }

        setBounds(b) { this.bounds = b; }
        setVisible(v) { this.visible = v; }
        setBackgroundColor() {}
    }
    const win = new EventEmitter();
    Object.assign(win, {
        size: [1400, 900], max: false, children: [], getContentSize: () => win.size, isMaximized: () => win.max, isDestroyed: () => false,
        webContents: {focus() {}}, contentView: {addChildView: (v) => win.children.push(v), removeChildView: (v) => win.children.splice(win.children.indexOf(v), 1)},
    });
    const calls = [];
    const shared = new SharedView({WebContentsView, session}, {
        background: '#000', webPreferences: {sandbox: true, contextIsolation: true}, onFail: (n) => calls.push(`fail ${n}`), onLeave: () => calls.push('leave'),
    });
    const open = (id = 'a', host = 'kim.trycloudflare.com') => {
        shared.open(win, {id, name: id, url: `https://${host}/join#t=x`});
        return win.children[0];
    };
    return {shared, win, open, calls, sessions};
}

const stopped = (c, event, ...args) => {
    let n = 0;
    c.emit(event, {preventDefault: () => n++, url: args[0]}, ...args);
    return n > 0;
};

test('shared view: it leaves the title bar free, and the edges of a window that is not maximised', () => {
    const {win, open} = setup();
    const v = open();
    assert.deepEqual(v.bounds, {x: 5, y: 32, width: 1390, height: 863});
    win.size = [1920, 1080];
    win.max = true;
    win.emit('maximize');
    assert.deepEqual(v.bounds, {x: 0, y: 32, width: 1920, height: 1048});
    assert.deepEqual(boundsIn([4, 20], false), {x: 5, y: 32, width: 0, height: 0});
});

test('shared view: the page reaches its own address and nothing else', () => {
    const {shared, open} = setup();
    const v = open();
    const c = v.webContents;
    assert.ok(shared.owns(c));
    assert.ok(v.prefs.sandbox && v.prefs.disableDialogs && !v.prefs.preload);
    for (const url of ['https://evil.example/', 'http://127.0.0.1:8091/', 'http://127.0.0.1:8091/__window/close', 'satiscope://join#x', 'file:///c:/x', 'https://kim.trycloudflare.com.evil.example/']) {
        for (const e of ['will-navigate', 'will-frame-navigate', 'will-redirect']) assert.ok(stopped(c, e, url), `${e} ${url}`);
        let cancel;
        c.session.before({url}, (r) => (cancel = r.cancel));
        assert.ok(cancel, url);
    }
    assert.ok(!stopped(c, 'will-navigate', 'https://kim.trycloudflare.com/#/map'));
    assert.ok(stopped(c, 'content-bounds-updated'));
    assert.deepEqual(c.opens({url: 'https://kim.trycloudflare.com/'}), {action: 'deny'});
    for (const p of ['fullscreen', 'clipboard-read', 'notifications', 'media']) {
        let ok;
        c.session.request(c, p, (x) => (ok = x));
        assert.equal(ok, false, p);
        assert.equal(c.session.check(c, p), false);
    }
    assert.ok(stopped(c.session, 'will-download'));
    assert.doesNotMatch(c.session.ua, /Electron|Satiscope/);
});

test('shared view: one factory at a time, each with its own session, closed for good', async () => {
    const {shared, win, open, calls, sessions} = setup();
    const a = open('a');
    shared.show(true);
    assert.ok(a.visible && a.webContents.focused && shared.shown);
    const b = open('b', 'mara.trycloudflare.com');
    assert.ok(a.webContents.closed && !shared.shown && !b.visible);
    assert.notEqual(a.webContents.session, b.webContents.session);
    assert.equal(win.children.length, 1);
    a.webContents.emit('destroyed');
    a.webContents.emit('did-fail-load', {}, -105, '', '', true);
    b.webContents.emit('did-fail-load', {}, -3, '', '', true);
    assert.deepEqual(calls, [], 'an earlier page and a replaced load say nothing');
    b.webContents.emit('did-fail-load', {}, -105, '', '', true);
    b.webContents.emit('before-input-event', {preventDefault() {}}, {type: 'keyDown', alt: true, key: 'ArrowLeft'});
    assert.deepEqual(calls, ['fail b', 'leave']);
    shared.close();
    assert.equal(win.children.length + win.listenerCount('resize'), 0);
    await shared.forget('b');
    assert.ok(sessions.get('persist:shared-b').cleared);
});
