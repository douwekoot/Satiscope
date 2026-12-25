// A plugin's own page (#/plugin?show=<id>). The page is a sandboxed frame without network access; it asks this app for data
// through postMessage (public/plugin-sdk.js), and the app answers only the read paths its approved permissions cover.
import {useEffect, useRef} from 'react';
import {Button, Empty} from 'antd';
import {useCompanion} from '../companion.jsx';
import {pluginIdOfHash} from '../shared.js';

// The same read paths as src/plugins/manifest.js READ_PATHS: the permission each one needs.
const READ = {
    '/api/status': 'read:status', '/api/alerts': 'read:status', '/api/tips': 'read:status',
    '/api/live': 'read:live', '/api/doctor': 'read:live', '/api/forecast': 'read:live', '/api/resources': 'read:live',
    '/api/static': 'read:static',
    '/api/history': 'read:history', '/api/history/info': 'read:history', '/api/history/items': 'read:history',
};

function needOf(path) {
    try {
        const u = new URL(path, window.location.origin);
        return u.origin === window.location.origin ? READ[u.pathname] ?? null : null;
    } catch {
        return null;
    }
}

export default function PluginPage() {
    const {plugins} = useCompanion();
    const id = pluginIdOfHash();
    const p = plugins?.plugins.find((x) => x.id === id);
    const frame = useRef(null);
    const granted = p?.granted.join(',') ?? '';

    useEffect(() => {
        const allowed = granted.split(',');
        const onMessage = async (e) => {
            const m = e.data;
            const win = frame.current?.contentWindow;
            if (!win || e.source !== win || m?.type !== 'satiscope:get') return;
            const reply = (r) => win.postMessage({type: 'satiscope:reply', id: m.id, ...r}, '*'); // the frame's origin is opaque
            const need = typeof m.path === 'string' ? needOf(m.path) : null;
            if (!need) return reply({ok: false, error: 'That path is not available to plugins'});
            if (!allowed.includes(need)) return reply({ok: false, error: `Needs the ${need} permission`});
            try {
                const r = await fetch(m.path);
                if (!r.ok) throw new Error(`${m.path} answered ${r.status}`);
                reply({ok: true, data: await r.json()});
            } catch (err) {
                reply({ok: false, error: err.message});
            }
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [granted]);

    if (!plugins) return <div className="pageload" role="status" aria-label="Loading"/>;
    if (!p?.page || p.state !== 'running') {
        return (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
                   description={p ? `${p.name} is not turned on.` : 'This plugin is not installed.'}>
                <Button onClick={() => {
                    try {
                        localStorage.setItem('sc-settings-section', 'plugins');
                    } catch { /* ignore */
                    }
                    window.location.hash = '/settings';
                }}>Open plugin settings</Button>
            </Empty>
        );
    }
    return (
        <iframe key={p.id} ref={frame} title={p.page.title} sandbox="allow-scripts"
                src={`/plugins/${encodeURIComponent(p.id)}/${p.page.file.split('/').map(encodeURIComponent).join('/')}`}
                style={{flex: 1, minHeight: 0, width: '100%', border: 0, background: 'transparent'}}/>
    );
}
