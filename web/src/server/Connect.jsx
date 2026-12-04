// First connection (or connecting again): address, token, then trusting the server's own certificate.
import {useState} from 'react';
import {App as AntApp, Button, Card, Flex, Form, Input, InputNumber, Steps, Typography} from 'antd';
import {postServer} from './shared.jsx';

const pairs = (f) => String(f).replace(/:/g, '').match(/../g)?.join(':') ?? '';

export default function Connect({current, onDone, onCancel}) {
    const {message} = AntApp.useApp();
    const [step, setStep] = useState(0);
    const [address, setAddress] = useState(current ?? {host: '', port: 7777});
    const [token, setToken] = useState('');
    const [fingerprint, setFingerprint] = useState('');
    const [busy, setBusy] = useState(false);
    const run = async (fn) => {
        setBusy(true);
        try {
            await fn();
        } catch (e) {
            message.error(`${String(e.message).replace(/\.$/, '')}.`);
        } finally {
            setBusy(false);
        }
    };
    return (
        <Card size="small" className="sv-connect" title="Connect your dedicated server"
              extra={onCancel ? <Button size="small" type="text" onClick={onCancel}>Cancel</Button> : null}>
            <Steps size="small" current={step} items={[{title: 'Address'}, {title: 'Token'}, {title: 'Certificate'}]}/>
            <div className="sv-gap">
                {step === 0 ? (
                    <Form layout="vertical" initialValues={address} onFinish={(v) => run(async () => {
                        const found = await postServer('probe', v);
                        setAddress({host: found.host, port: found.port});
                        setFingerprint(found.fingerprint);
                        setStep(1);
                    })}>
                        <Flex gap={12} wrap>
                            <Form.Item label="Server address" name="host" rules={[{required: true, message: 'Enter the address'}]} style={{flex: 1, minWidth: 200}}>
                                <Input placeholder="192.168.1.20"/>
                            </Form.Item>
                            <Form.Item label="Port" name="port"><InputNumber min={1} max={65535}/></Form.Item>
                        </Flex>
                        <Button type="primary" htmlType="submit" loading={busy}>Next</Button>
                    </Form>
                ) : step === 1 ? (
                    <Form layout="vertical" initialValues={{token}} onFinish={(v) => {
                        setToken(v.token);
                        setStep(2);
                    }}>
                        <ol className="sv-howto">
                            <li>In Satisfactory, open Server Manager and pick your server.</li>
                            <li>Open Console and run <Typography.Text code copyable>server.GenerateAPIToken</Typography.Text></li>
                            <li>Copy the token it prints.</li>
                        </ol>
                        <Form.Item label="Token" name="token" rules={[{required: true, message: 'Paste the token'}]}>
                            <Input.Password placeholder="Paste the token" autoComplete="off"/>
                        </Form.Item>
                        <Flex gap={8}>
                            <Button type="text" onClick={() => setStep(0)}>Back</Button>
                            <Button type="primary" htmlType="submit">Next</Button>
                        </Flex>
                    </Form>
                ) : (
                    <>
                        <p>The server at {address.host} uses its own certificate. Satiscope cannot check who made it, so trust it only on your own network. After this it talks only to a server that shows this one.</p>
                        <div className="num sv-fp">{pairs(fingerprint)}</div>
                        <Flex gap={8} className="sv-gap">
                            <Button type="text" onClick={() => setStep(1)}>Back</Button>
                            <Button type="primary" loading={busy} onClick={() => run(async () => {
                                await postServer('connect', {...address, fingerprint, token});
                                setToken('');
                                message.success('Server connected');
                                onDone();
                            })}>Trust and connect</Button>
                        </Flex>
                    </>
                )}
            </div>
        </Card>
    );
}
