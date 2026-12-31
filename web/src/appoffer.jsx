// Offers a friend to open the shared factory in the Satiscope app. The website's join page asks for it once per host
// (site/join/join.js, app=1), and the page behind the link (src/share.js) leaves the link in this tab for one read. The
// viewer of satiscope.app sharing asks the same way (web/view/shim.js).
import {useState} from 'react';
import {Button, Flex, Modal, Typography} from 'antd';

const DOWNLOAD = 'https://github.com/douwekoot/Satiscope/releases/latest/download/Satiscope-Setup.exe';

function readOffer() {
    try {
        const {h, t, relay} = JSON.parse(sessionStorage.getItem('satiscope.offer')) ?? {};
        sessionStorage.removeItem('satiscope.offer');
        const share = /^[\w-]{22}$/.test(h) ? `h=${h}&` : '';
        // A link through satiscope.app names no host: the app asks the relay.
        if (!/^[\w-]{20,64}$/.test(t) || (relay && !share)) return null;
        return `satiscope://join#${share}${relay ? '' : `to=${window.location.host}&`}t=${t}`;
    } catch {
        return null;
    }
}

const offer = readOffer();

export default function AppOffer() {
    const [open, setOpen] = useState(!!offer);
    const [tried, setTried] = useState(false);
    if (!offer) return null;
    return (
        <Modal open={open} onCancel={() => setOpen(false)} title="Open this factory in the Satiscope app?" centered width={460} footer={
            <Flex justify="space-between" align="center" gap={8} wrap>
                <Button type="link" href={DOWNLOAD} style={{paddingInline: 0}}>Download Satiscope</Button>
                <Flex gap={8}>
                    <Button type="text" onClick={() => setOpen(false)}>Stay in browser</Button>
                    <Button type="primary" href={offer} onClick={() => setTried(true)}>Open in app</Button>
                </Flex>
            </Flex>
        }>
            <Typography.Text type="secondary" role={tried ? 'status' : undefined}>
                {tried ? 'If nothing opened, download Satiscope first. Then open the link again and choose Open in app.'
                    : 'The app keeps it in the world switcher, so you can open it again without the link.'}
            </Typography.Text>
        </Modal>
    );
}
