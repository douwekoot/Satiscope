// A friend's factory in its own window: the one place where the app shows a page that is not from this PC.
// Rules, don't weaken:
//  - Its own session per factory: no cookies, storage or permissions shared with the app's own pages.
//  - It loads the friend's address and nothing else: no other site, no server on this PC (the companion, FRM), no
//    pop-ups, no downloads, and it never opens the browser.
//  - It is a normal framed window. Its title is set here, with the address, and the page cannot change it.
//  - No preload, sandboxed, like every window here.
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

class SharedWindows {
    /** @param electron {BrowserWindow, session}; options: icon, background, webPreferences, onFail(name) */
    constructor({BrowserWindow, session}, options) {
        this.BrowserWindow = BrowserWindow;
        this.session = session;
        this.options = options;
        this.origins = new Map(); // session -> the one origin it may load
        this.windows = new Map(); // factory id -> window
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
        contents.setWindowOpenHandler(() => ({action: 'deny'}));
    }

    #session(id, origin) {
        const s = this.session.fromPartition(`persist:shared-${id}`);
        const known = this.origins.has(s);
        this.origins.set(s, origin);
        if (known) return s;
        s.setPermissionRequestHandler((_c, _p, cb) => cb(false));
        s.setPermissionCheckHandler(() => false);
        s.setDevicePermissionHandler(() => false);
        s.on('will-download', (e) => e.preventDefault());
        s.webRequest.onBeforeRequest((d, cb) => cb({cancel: !(sameOrigin(d.url, this.origins.get(s)) || /^(data|blob):/.test(d.url))}));
        // The page must not take this for the app's own window, which has the app's title bar.
        s.setUserAgent(s.getUserAgent().split(' ').filter((x) => !/^(electron|satiscope)\//i.test(x)).join(' '));
        return s;
    }

    open({id, name, host, url}) {
        const origin = new URL(url).origin;
        const session = this.#session(id, origin);
        let win = this.windows.get(id);
        if (!win) {
            win = new this.BrowserWindow({
                width: 1400, height: 900, minWidth: 720, minHeight: 480,
                icon: this.options.icon, backgroundColor: this.options.background, autoHideMenuBar: true,
                webPreferences: {...this.options.webPreferences, session},
            });
            this.windows.set(id, win);
            win.on('page-title-updated', (e) => e.preventDefault());
            win.on('closed', () => this.windows.delete(id));
            win.webContents.on('did-fail-load', (_e, code, _text, _url, mainFrame) => {
                if (!mainFrame || code === -3) return; // -3: replaced by another load
                win.close();
                this.options.onFail(name);
            });
        }
        win.setTitle(`${host}: ${name}`);
        if (win.isMinimized()) win.restore();
        win.focus();
        win.loadURL(url).catch(() => { /* did-fail-load says so */
        });
        return win;
    }

    /** Removed from the list: close its window and forget its cookies. */
    async forget(id) {
        this.windows.get(id)?.close();
        await this.session.fromPartition(`persist:shared-${id}`).clearStorageData();
    }
}

module.exports = {SharedWindows, linkIn};
