// A friend's factory inside the app's window: the one place where the app shows a page that is not from this PC.
// Rules, don't weaken:
//  - Its own session per factory: no cookies, storage or permissions shared with the app's own pages.
//  - It loads the friend's address and nothing else: no other site, no server on this PC (the companion, FRM), no
//    pop-ups, no message boxes, no downloads, and it never opens the browser.
//  - It is a view of its own below the app's title bar. The bar is the app's page (web/src/main.jsx): it names the
//    address and has the way back. The friend's page cannot cover, move or change it, so no full screen either.
//  - It is hidden while the app itself asks or says something (main.cjs, pushShared).
//  - No preload, sandboxed, like every page here.
'use strict';

// A satiscope:// link as Windows passes it on. Any website can open one, so src/friendfactories.js checks it again.
const LINK = /^satiscope:\/\/join\/?#[\w=&.:-]{20,300}$/;

/** The friend link among the app's arguments, or null. Two of them, or anything longer, is not ours. */
function linkIn(argv) {
    const found = argv.filter((a) => /^satiscope:/i.test(a));
    return found.length === 1 && LINK.test(found[0]) ? found[0] : null;
}

const sameOrigin = (url, origin) => {
    try {
        return new URL(url).origin === origin;
    } catch {
        return false;
    }
};

const BAR = 32; // the title bar (--titlebar-h in web/src/styles.css)
const EDGE = 5; // left free, so the frameless window can still be resized by its edges
const RESIZED = ['resize', 'maximize', 'unmaximize', 'restore'];

/** Where the view goes in a window of this content size. */
function boundsIn([width, height], maximized) {
    const edge = maximized ? 0 : EDGE;
    return {x: edge, y: BAR, width: Math.max(0, width - 2 * edge), height: Math.max(0, height - BAR - edge)};
}

class SharedView {
    /** @param electron {WebContentsView, session}; options: background, webPreferences, onFail(name), onLeave() */
    constructor({WebContentsView, session}, options) {
        this.WebContentsView = WebContentsView;
        this.session = session;
        this.options = options;
        this.origins = new Map(); // session -> the one origin it may load
        this.current = null; // {id, name, view, win, layout}
        this.shown = false;
    }

    /** Is this page a friend's? Then it gets these rules, and none of the app's own handlers. */
    owns(contents) {
        return this.origins.has(contents.session);
    }

    harden(contents) {
        const stay = (e, url) => {
            if (!sameOrigin(url ?? e.url, this.origins.get(contents.session))) e.preventDefault();
        };
        contents.on('will-navigate', stay);
        contents.on('will-frame-navigate', (e) => stay(e, e.url));
        contents.on('will-redirect', stay);
        contents.on('will-attach-webview', (e) => e.preventDefault());
        contents.on('content-bounds-updated', (e) => e.preventDefault()); // moveTo and resizeTo would move the app
        contents.setWindowOpenHandler(() => ({action: 'deny'}));
        contents.on('before-input-event', (e, input) => {
            if (input.type !== 'keyDown' || !input.alt || input.control || input.key !== 'ArrowLeft') return;
            e.preventDefault();
            this.options.onLeave();
        });
    }

    #session(id, origin) {
        const s = this.session.fromPartition(`persist:shared-${id}`);
        const known = this.origins.has(s);
        this.origins.set(s, origin);
        if (known) return s;
        s.setPermissionRequestHandler((_c, _p, cb) => cb(false)); // full screen too: it would cover the title bar
        s.setPermissionCheckHandler(() => false);
        s.setDevicePermissionHandler(() => false);
        s.on('will-download', (e) => e.preventDefault());
        s.webRequest.onBeforeRequest((d, cb) => cb({cancel: !(sameOrigin(d.url, this.origins.get(s)) || /^(data|blob):/.test(d.url))}));
        // The page must not take this for the app's own page, which draws the title bar.
        s.setUserAgent(s.getUserAgent().split(' ').filter((x) => !/^(electron|satiscope)\//i.test(x)).join(' '));
        return s;
    }

    /** Show a factory in this window, in place of the one that was there. */
    open(win, {id, name, url}) {
        this.close();
        const session = this.#session(id, new URL(url).origin);
        const view = new this.WebContentsView({webPreferences: {...this.options.webPreferences, session, disableDialogs: true}});
        const layout = () => view.setBounds(boundsIn(win.getContentSize(), win.isMaximized()));
        const mine = this.current = {id, name, view, win, layout};
        view.setBackgroundColor(this.options.background);
        view.setVisible(false);
        const contents = view.webContents;
        const fail = () => {
            if (this.current === mine) this.options.onFail(name);
        };
        contents.on('did-fail-load', (_e, code, _text, _url, mainFrame) => mainFrame && code !== -3 && fail()); // -3: replaced by another load
        contents.on('render-process-gone', fail);
        contents.on('destroyed', () => this.current === mine && this.options.onLeave()); // window.close() in the page
        win.contentView.addChildView(view);
        layout();
        for (const e of RESIZED) win.on(e, layout);
        contents.loadURL(url).catch(() => { /* did-fail-load says so */
        });
    }

    /** Put it on screen, or away while the app itself has something to say. */
    show(on) {
        const c = this.current;
        on = !!on && !!c;
        if (on === this.shown) return;
        this.shown = on;
        if (!c || c.win.isDestroyed()) return;
        c.view.setVisible(on);
        (on ? c.view : c.win).webContents?.focus();
    }

    close() {
        const c = this.current;
        if (!c) return;
        this.show(false);
        this.current = null; // first: the page's own events no longer count
        if (!c.win.isDestroyed()) {
            for (const e of RESIZED) c.win.off(e, c.layout);
            c.win.contentView.removeChildView(c.view);
        }
        c.view.webContents?.close(); // a view's page is not closed with its window
    }

    /** Removed from the list: forget its cookies. */
    async forget(id) {
        if (this.current?.id === id) this.options.onLeave();
        await this.session.fromPartition(`persist:shared-${id}`).clearStorageData();
    }
}

module.exports = {SharedView, linkIn, boundsIn};
