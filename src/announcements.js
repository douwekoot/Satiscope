// Announcements: the companion reads a small list from satiscope.app (site/announcements.json) and offers the app the
// first entry it hasn't closed yet. The switch and the closed ids live in USER_DIR/announcements.json. Nothing about
// you is sent with the request.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import path from 'node:path';

export const NEWS_URL = 'https://satiscope.app/announcements.json';
const SITE = 'https://satiscope.app/';

const text = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const https = (v) => (typeof v === 'string' && v.startsWith('https://') && URL.canParse(v) ? v : null);

/** One entry of the list, checked, or null. Pictures only from satiscope.app, so no other site sees who opens one. */
export function cleanAnnouncement(a) {
    const id = typeof a?.id === 'string' && /^[a-z0-9-]{1,64}$/.test(a.id) ? a.id : null;
    const title = text(a?.title, 120);
    const body = text(a?.text, 1000);
    if (!id || !title || !body) return null;
    const image = https(a.image);
    const label = text(a.link?.label, 40);
    const url = https(a.link?.url);
    return {
        id, title, text: body,
        image: image && new URL(image).href.startsWith(SITE) ? image : null,
        link: label && url ? {label, url} : null,
    };
}

export class Announcements {
    constructor({file = null, url = NEWS_URL, hours = 3, fetchFn = fetch} = {}) {
        Object.assign(this, {file, url, hours, fetchFn});
        this.enabled = true;
        this.closed = [];
        this.list = [];
        this.timer = null;
        try {
            const s = JSON.parse(readFileSync(file, 'utf8'));
            this.enabled = s.enabled !== false;
            if (Array.isArray(s.closed)) this.closed = s.closed.filter((x) => typeof x === 'string');
        } catch { /* first run */
        }
    }

    info() {
        const news = this.enabled ? this.list.find((a) => !this.closed.includes(a.id)) : null;
        return {enabled: this.enabled, news: news ?? null};
    }

    /** Reads the list again. No answer or a broken file keeps what was there. */
    async check() {
        if (!this.enabled) return;
        try {
            const r = await this.fetchFn(this.url, {signal: AbortSignal.timeout(15000), cache: 'no-store'});
            if (!r.ok) return;
            const list = (await r.json())?.announcements;
            if (Array.isArray(list)) this.list = list.map(cleanAnnouncement).filter(Boolean);
        } catch { /* offline: try again later */
        }
    }

    close(id) {
        if (typeof id !== 'string' || !this.list.some((a) => a.id === id) || this.closed.includes(id)) return;
        this.closed.push(id);
        this.#save();
    }

    setEnabled(on) {
        this.enabled = !!on;
        this.#save();
        this.check(); // not awaited: the switch must not wait for the network
    }

    start() {
        this.check();
        this.timer = setInterval(() => this.check(), this.hours * 3600000);
        this.timer.unref();
    }

    stop() {
        clearInterval(this.timer);
    }

    #save() {
        if (!this.file) return;
        try {
            mkdirSync(path.dirname(this.file), {recursive: true});
            writeFileSync(this.file, JSON.stringify({enabled: this.enabled, closed: this.closed}));
        } catch { /* not remembered: it is offered again after a restart */
        }
    }
}
