// Shared client state and UI for the built-in Cloudflare Tunnel system plugin (/api/system/cloudflared).
// Used by both the Multiplayer page and the Sharing card in Settings.
import {useCallback, useEffect, useRef, useState} from 'react';
import {App as AntApp, Button, Flex, Modal, Progress, Typography} from 'antd';
import {Tabler} from './tabler.jsx';
import {C} from './theme.js';

const NO_ANSWER = 'No answer from the companion. Check that it is running.';
export const SHARE_GUIDE = 'https://github.com/douwekoot/Satiscope/blob/a1-test/docs/sharing.md';

const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
}).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `${r.status}`);
    return d;
});

export function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
    if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
    return `${bytes} B`;
}

export function sourceHost(source) {
    return String(source || 'github.com/cloudflare/cloudflared')
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
}

/** State and actions for GET/POST /api/system/cloudflared. Polls every second while busy. */
export function useCloudflared({onInstalled, onRemoved} = {}) {
    const {message, modal} = AntApp.useApp();
    const [info, setInfo] = useState(null);
    const [loadErr, setLoadErr] = useState(null);
    const [actionErr, setActionErr] = useState(null);
    const [checking, setChecking] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [startingInstall, setStartingInstall] = useState(false);
    const [removing, setRemoving] = useState(false);

    const mounted = useRef(true);
    const wasBusy = useRef(null);
    const callbacks = useRef({onInstalled, onRemoved});
    callbacks.current = {onInstalled, onRemoved};

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const apply = useCallback((d, {fromPoll = false} = {}) => {
        if (!mounted.current || !d) return;
        const prev = wasBusy.current;
        wasBusy.current = d.busy || null;
        setInfo(d);
        setLoadErr(null);
        if (fromPoll && prev === 'downloading' && !d.busy && d.installed && !d.error) {
            Promise.resolve(callbacks.current.onInstalled?.(d)).catch(() => {});
            message.success('Cloudflare Tunnel installed.');
        } else if (fromPoll && prev === 'removing' && !d.busy && !d.installed && !d.error) {
            Promise.resolve(callbacks.current.onRemoved?.(d)).catch(() => {});
            message.success('Cloudflare Tunnel removed.');
        }
    }, [message]);

    const load = useCallback((fromPoll = false) => fetch('/api/system/cloudflared')
        .then(async (r) => {
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d.error || `${r.status}`);
            return d;
        })
        .then((d) => apply(d, {fromPoll}))
        .catch(() => {
            if (mounted.current && !fromPoll) setLoadErr(NO_ANSWER);
        }), [apply]);

    useEffect(() => {
        load(false);
    }, [load]);

    const busy = info?.busy || null;
    useEffect(() => {
        if (!busy) return undefined;
        const t = setInterval(() => load(true), 1000);
        return () => clearInterval(t);
    }, [busy, load]);

    const checkAndConfirm = useCallback(async () => {
        setActionErr(null);
        setChecking(true);
        try {
            const d = await post('/api/system/cloudflared/check', {});
            apply(d);
            if (mounted.current && d.latest && !d.error) setConfirmOpen(true);
        } catch (e) {
            if (mounted.current) setActionErr(e.message || NO_ANSWER);
        } finally {
            if (mounted.current) setChecking(false);
        }
    }, [apply]);

    const cancelConfirm = useCallback(() => setConfirmOpen(false), []);

    const install = useCallback(async () => {
        const version = info?.latest?.version;
        if (!version) return;
        setConfirmOpen(false);
        setActionErr(null);
        setStartingInstall(true);
        try {
            const d = await post('/api/system/cloudflared/install', {version});
            apply(d);
            if (mounted.current && !d.busy && d.installed && !d.error) {
                await callbacks.current.onInstalled?.(d);
                if (mounted.current) message.success('Cloudflare Tunnel installed.');
            }
        } catch (e) {
            if (mounted.current) setActionErr(e.message || NO_ANSWER);
        } finally {
            if (mounted.current) setStartingInstall(false);
        }
    }, [apply, info?.latest?.version, message]);

    const remove = useCallback(async () => {
        setActionErr(null);
        setRemoving(true);
        try {
            const d = await post('/api/system/cloudflared/remove', {});
            apply(d);
            if (mounted.current && !d.busy && !d.installed && !d.error) {
                await callbacks.current.onRemoved?.(d);
                if (mounted.current) message.success('Cloudflare Tunnel removed.');
            }
        } catch (e) {
            if (mounted.current) setActionErr(e.message || NO_ANSWER);
        } finally {
            if (mounted.current) setRemoving(false);
        }
    }, [apply, message]);

    const confirmRemove = useCallback(() => modal.confirm({
        title: 'Remove Cloudflare Tunnel?',
        content: 'This stops the tunnel and deletes the installed cloudflared program.',
        okText: 'Remove',
        okButtonProps: {danger: true},
        cancelText: 'Cancel',
        cancelButtonProps: {type: 'text'},
        centered: true,
        onOk: remove,
    }), [modal, remove]);

    const error = busy ? null : (actionErr || info?.error || null);

    return {
        info,
        loadErr,
        error,
        checking,
        confirmOpen,
        startingInstall,
        removing,
        reload: () => load(false),
        checkAndConfirm,
        cancelConfirm,
        install,
        confirmRemove,
    };
}

export function CloudflaredInstallButton({cf, primary = false, label = 'Install Cloudflare Tunnel'}) {
    if (!cf?.info?.supported) return null;
    const busy = !!cf.info.busy;
    const loading = cf.checking || cf.startingInstall || cf.info.busy === 'checking';
    return (
        <Button type={primary ? 'primary' : 'default'} icon={<Tabler name="download" size={14}/>}
                loading={loading} disabled={busy || cf.checking || cf.startingInstall}
                onClick={cf.checkAndConfirm}>
            {label}
        </Button>
    );
}

export function CloudflaredProgress({progress}) {
    const pct = typeof progress === 'number' ? Math.max(0, Math.min(100, Math.round(progress * 100))) : null;
    return (
        <Flex vertical gap={4} style={{minWidth: 220, width: '100%'}}>
            <Typography.Text type="secondary">
                Downloading Cloudflare Tunnel{pct != null ? <span className="num"> ({pct}%)</span> : ''}
            </Typography.Text>
            <Progress percent={pct ?? 0} showInfo={false} strokeColor={C.text2} trailColor={C.border}
                      size={{height: 8}} aria-label="Downloading Cloudflare Tunnel"/>
        </Flex>
    );
}

export function CloudflaredConfirmModal({cf}) {
    const latest = cf?.info?.latest;
    const source = cf?.info?.source || 'https://github.com/cloudflare/cloudflared';
    return (
        <Modal open={!!cf?.confirmOpen && !!latest} title="Install Cloudflare Tunnel?" onCancel={cf?.cancelConfirm}
               footer={null} centered width={460} destroyOnHidden>
            {latest ? (
                <>
                    <Typography.Paragraph type="secondary" style={{marginBottom: 16}}>
                        Satiscope checks the file size, checksum and Cloudflare signature before keeping it.
                    </Typography.Paragraph>
                    <Flex vertical gap={8}>
                        <Flex justify="space-between" gap={16}>
                            <Typography.Text type="secondary">Version</Typography.Text>
                            <span className="num">{latest.version}</span>
                        </Flex>
                        <Flex justify="space-between" gap={16}>
                            <Typography.Text type="secondary">Size</Typography.Text>
                            <span className="num">{formatSize(latest.size)}</span>
                        </Flex>
                        <Flex justify="space-between" gap={16}>
                            <Typography.Text type="secondary">Source</Typography.Text>
                            <Typography.Link href={source} target="_blank" rel="noopener noreferrer">
                                {sourceHost(source)}
                            </Typography.Link>
                        </Flex>
                    </Flex>
                    <Flex justify="flex-end" gap={8} style={{marginTop: 20}}>
                        <Button type="text" onClick={cf.cancelConfirm}>Cancel</Button>
                        <Button type="primary" loading={cf.startingInstall} onClick={cf.install}>Install</Button>
                    </Flex>
                </>
            ) : null}
        </Modal>
    );
}
