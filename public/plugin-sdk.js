// Satiscope plugin page SDK. Include it in a plugin page with <script src="/plugins/sdk.js"></script>.
// The page runs in a sandboxed frame without network access; satiscope.get() asks the app for a read-only API path,
// and the app answers only what the plugin's approved permissions cover (docs/plugins.md).
(() => {
    let seq = 0;
    const waiting = new Map();
    window.addEventListener('message', (e) => {
        const m = e.data;
        if (e.source !== window.parent || !m || m.type !== 'satiscope:reply') return;
        const w = waiting.get(m.id);
        if (!w) return;
        waiting.delete(m.id);
        clearTimeout(w.timer);
        if (m.ok) w.resolve(m.data);
        else w.reject(new Error(m.error || 'Request failed'));
    });
    window.satiscope = {
        /** GET a path such as '/api/live'. Resolves with the parsed JSON. */
        get(path) {
            return new Promise((resolve, reject) => {
                const id = ++seq;
                const timer = setTimeout(() => {
                    waiting.delete(id);
                    reject(new Error('No answer from Satiscope'));
                }, 30000);
                waiting.set(id, {resolve, reject, timer});
                window.parent.postMessage({type: 'satiscope:get', id, path: String(path)}, '*');
            });
        },
    };
})();
