// What the desktop app asks and says about a friend's factory (electron/main.cjs, pushShared): a question before one is
// added from a link, and a message when one cannot be opened. The open factory itself is a view over the app below the
// title bar (main.jsx). The state only comes in; answers go out as /__window/ navigations, which the app catches.
import {useEffect, useState, useSyncExternalStore} from 'react';
import {App as AntApp, Button, Flex, Modal, Typography} from 'antd';
import {OPENING} from './friendfactories.jsx';

const subscribe = (f) => {
    window.addEventListener('satiscope-shared', f);
    return () => window.removeEventListener('satiscope-shared', f);
};
const answer = (a) => window.location.assign(`/__window/${a}`);

export default function SharedView() {
    const {message} = AntApp.useApp();
    const state = useSyncExternalStore(subscribe, () => window.satiscopeShared);
    const [adding, setAdding] = useState(null); // the factory being added
    const ask = state?.ask;
    const notice = ask ? null : state?.notice;
    useEffect(() => {
        if (!state) return;
        message.destroy(OPENING);
        if (!state.ask) setAdding(null);
    }, [state, message]);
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
