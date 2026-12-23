// Multiplayer page: checks whether cloudflared is available (either via the built-in system plugin or already on
// this PC). When missing, offers the one-click install; when ready, shows the sharing controls and plugin status.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Button, Card, Empty, Flex, Skeleton, Tag, Typography} from 'antd';
import {CheckCircleFilled} from '@ant-design/icons';
import {
    CloudflaredConfirmModal,
    CloudflaredInstallButton,
    CloudflaredProgress,
    formatSize,
    SHARE_GUIDE,
    useCloudflared,
} from '../cloudflared.jsx';
import SharingCard from './SharingCard.jsx';
import PlayersCard from './PlayersCard.jsx';

const NO_ANSWER = 'No answer from the companion. Check that it is running.';

const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
}).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `${r.status}`);
    return d;
});

export default function Multiplayer({go}) {
    return (
        <div className="stack">
            <PlayersCard go={go}/>
            <Sharing/>
        </div>
    );
}

function Sharing() {
    const [share, setShare] = useState(null);
    const [shareErr, setShareErr] = useState(null);
    const [shareTick, setShareTick] = useState(0);
    const [tunnelChecked, setTunnelChecked] = useState(false);
    const checkingTunnel = useRef(false);

    const loadShare = useCallback(() => fetch('/api/share')
        .then((r) => {
            if (!r.ok) throw new Error(`${r.status}`);
            return r.json();
        })
        .then((d) => {
            setShare(d);
            setShareErr(null);
            return d;
        })
        .catch(() => {
            setShareErr(NO_ANSWER);
            return null;
        }), []);

    const checkTunnel = useCallback(() => post('/api/share/tunnel', {action: 'check'})
        .then((d) => {
            setShare(d);
            setShareErr(null);
            return d;
        })
        .catch(() => null), []);

    const cf = useCloudflared({
        onInstalled: async () => {
            await checkTunnel();
            setShareTick((n) => n + 1);
        },
        onRemoved: async () => {
            await loadShare();
            setShareTick((n) => n + 1);
        },
    });

    useEffect(() => {
        loadShare();
    }, [loadShare]);

    /* On a fresh companion start, tunnel.found is null until detected; check once so a self-installed cloudflared counts. */
    useEffect(() => {
        if (!share?.tunnel) return;
        if (share.tunnel.found !== null) {
            setTunnelChecked(true);
            return;
        }
        if (checkingTunnel.current) return;
        checkingTunnel.current = true;
        checkTunnel().finally(() => {
            checkingTunnel.current = false;
            setTunnelChecked(true);
        });
    }, [share?.tunnel, checkTunnel]);

    const reload = () => {
        setTunnelChecked(false);
        checkingTunnel.current = false;
        loadShare();
        cf.reload();
    };

    const waitingInitialCheck = !!share?.tunnel && share.tunnel.found === null && !cf.info?.installed && !tunnelChecked;
    const loading = (!share && !shareErr) || (!cf.info && !cf.loadErr) || waitingInitialCheck;

    if (loading) {
        return <Card><Skeleton active/></Card>;
    }

    if ((!share && shareErr) || (!cf.info && cf.loadErr)) {
        return (
            <Card>
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<span role="alert">{shareErr || cf.loadErr}</span>}>
                    <Button size="small" onClick={reload}>Try again</Button>
                </Empty>
            </Card>
        );
    }

    const ready = Boolean(share?.tunnel?.found === true || cf.info?.installed);

    if (!ready) {
        return (
            <div className="stack">
                <Card>
                    <Flex vertical gap={12} align="flex-start">
                        <Typography.Text strong style={{fontSize: 16}}>
                            Multiplayer plugin hasn't been installed
                        </Typography.Text>
                        {cf.info.busy === 'downloading' ? (
                            <div style={{width: '100%', maxWidth: 420}}>
                                <CloudflaredProgress progress={cf.info.progress}/>
                            </div>
                        ) : cf.info.busy === 'removing' ? (
                            <Typography.Text type="secondary">Removing Cloudflare Tunnel.</Typography.Text>
                        ) : (
                            <>
                                <Typography.Text type="secondary">
                                    {cf.info.supported
                                        ? (cf.info.description || 'Gives friends an address for your shared factory, using Cloudflare’s cloudflared program.')
                                        : 'Automatic install is only available on Windows.'}
                                </Typography.Text>
                                {cf.error ? <Typography.Text type="danger" role="alert">{cf.error}</Typography.Text> : null}
                                <Flex gap={8} wrap>
                                    <CloudflaredInstallButton cf={cf} primary/>
                                    {!cf.info.supported ? (
                                        <Button href={SHARE_GUIDE} target="_blank" rel="noopener noreferrer">Open setup guide</Button>
                                    ) : null}
                                </Flex>
                            </>
                        )}
                    </Flex>
                </Card>
                <CloudflaredConfirmModal cf={cf}/>
            </div>
        );
    }

    return (
        <div className="stack">
            <SharingCard cf={cf} initialInfo={share} onShareChange={setShare} shareTick={shareTick} hidePluginRemove/>
            <Card title="Cloudflare Tunnel">
                <div className="setrow" style={{borderBottom: 0, flexWrap: 'wrap'}}>
                    <div style={{flex: '1 1 260px', minWidth: 0}}>
                        <Flex align="center" gap={8} wrap>
                            <span>Cloudflare Tunnel</span>
                            <Tag icon={<CheckCircleFilled/>}>Installed</Tag>
                        </Flex>
                        <Typography.Text type="secondary">
                            {cf.info?.installed ? (
                                <>Version <span className="num">{cf.info.installed.version}</span>, <span className="num">{formatSize(cf.info.installed.size)}</span>.</>
                            ) : (
                                'Using cloudflared installed on this PC.'
                            )}
                        </Typography.Text>
                        {cf.error ? <div><Typography.Text type="danger" role="alert">{cf.error}</Typography.Text></div> : null}
                    </div>
                    {cf.info?.installed ? (
                        <Flex align="center" gap={8}>
                            <Button loading={cf.removing || cf.info.busy === 'removing'}
                                    disabled={!!cf.info.busy || cf.removing}
                                    onClick={cf.confirmRemove}>Remove</Button>
                        </Flex>
                    ) : null}
                </div>
            </Card>
            <CloudflaredConfirmModal cf={cf}/>
        </div>
    );
}
