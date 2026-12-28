// What the desktop app asks and says about a friend's factory (electron/main.cjs, pushShared): a question before one is
// added from a link, and a message when one cannot be opened. The factory itself opens as a world (worlds.jsx).
// The state only comes in; answers go out as /__window/ navigations, which the app catches.
import {useEffect, useState, useSyncExternalStore} from 'react';
import {Button, Flex, Modal, Typography} from 'antd';

const subscribe = (f) => {
    window.addEventListener('satiscope-shared', f);
    return () => window.removeEventListener('satiscope-shared', f);
};
const answer = (a) => window.location.assign(`/__window/${a}`);

export default function SharedView() {
    const state = useSyncExternalStore(subscribe, () => window.satiscopeShared);
    const [adding, setAdding] = useState(null); // the factory being added
    const ask = state?.ask;
    const notice = ask ? null : state?.notice;
    useEffect(() => {
        if (!state?.ask) setAdding(null);
    }, [state]);
    const busy = !!ask && adding === ask.id;
    const cancel = () => busy || answer('dismiss');
    return (
        <>
            <Modal open={!!ask} onCancel={cancel} title="Add this shared factory?" centered width={460} footer={
                <Flex justify="flex-end" gap={8}>
                    <Button type="text" disabled={busy} onClick={cancel}>Cancel</Button>
                    <Button type="primary" loading={busy} onClick={() => {
                        setAdding(ask.id);
                        answer(`addshared/${ask.id}`);
                    }}>Add and open</Button>
                </Flex>
            }>
                <Typography.Paragraph>It is shared from <b style={{overflowWrap: 'anywhere'}}>{ask?.host}</b>.</Typography.Paragraph>
                <Typography.Text type="secondary">Add it only if you know who sent the link.</Typography.Text>
            </Modal>
            <Modal open={!!notice} onCancel={() => answer('dismiss')} title={notice?.message} centered width={460}
                   footer={<Button onClick={() => answer('dismiss')}>Close</Button>}>
                <Typography.Text type="secondary">{notice?.detail}</Typography.Text>
            </Modal>
        </>
    );
}
