// Windows toasts for alerts: pure helpers for electron/main.cjs (tested in test/notify.test.js).
// The companion sends alert batches over SSE (/api/events?only=alerts); each batch becomes one toast.
'use strict';

// Most urgent first: a burst of alerts becomes one toast led by the worst one.
const ORDER = ['fuse', 'batteryEmpty', 'derailed', 'batteryLow', 'storageFull'];
const rank = (a) => {
    const i = ORDER.indexOf(a?.kind);
    return i < 0 ? ORDER.length : i;
};

/** Map URL hash that shows an alert and rings its target (electron/main.cjs turns it into #/map?show=). */
function showHash(alert) {
    if (!alert?.target) return '';
    const {kind, title, body, target} = alert;
    return `#show=${encodeURIComponent(JSON.stringify({kind, title, body, target}))}`;
}

/** One toast for a batch of alerts: { title, body, hash }, or null for an empty batch. */
function toastFor(list) {
    const alerts = (Array.isArray(list) ? list : []).filter((a) => a && a.title).sort((a, b) => rank(a) - rank(b));
    if (!alerts.length) return null;
    const [first] = alerts;
    const still = (a) => (a.reminder ? `Still: ${a.title}` : a.title);
    if (alerts.length === 1) return {title: still(first), body: first.body || '', hash: showHash(first)};
    return {
        title: `${alerts.length} problems in your factory`,
        body: alerts.slice(0, 3).map(still).join('\n') + (alerts.length > 3 ? `\nand ${alerts.length - 3} more` : ''),
        hash: showHash(first),
    };
}

/** Incremental text/event-stream parser: push() chunks, onEvent(name, parsedData) per complete event. */
class SseParser {
    constructor(onEvent) {
        this.onEvent = onEvent;
        this.buf = '';
    }

    push(chunk) {
        this.buf += String(chunk).replace(/\r\n/g, '\n');
        let i;
        while ((i = this.buf.indexOf('\n\n')) >= 0) {
            const block = this.buf.slice(0, i);
            this.buf = this.buf.slice(i + 2);
            let event = 'message';
            const data = [];
            for (const line of block.split('\n')) {
                if (line.startsWith('event:')) event = line.slice(6).trim();
                else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
            }
            if (!data.length) continue;
            try {
                this.onEvent(event, JSON.parse(data.join('\n')));
            } catch { /* malformed event: skip */
            }
        }
    }
}

module.exports = {toastFor, showHash, SseParser};
