// Catches a render error so one broken page or widget does not blank the whole app. Laid out as Ant's exception page
// (https://ant.design/docs/spec/research-exception): illustration, what went wrong, the cause in short, suggested actions.
// The error goes to the console too. `resetKey` clears the error when it changes (the page changed).
import {Component} from 'react';
import {Button, Flex, Result, Typography} from 'antd';
import {Tabler} from './tabler.jsx';
import {isLoadError} from './shared.js';
import {isShared, worldScope} from './worldscope.js';
import errorGif from '../error.gif';

const ISSUES = 'https://github.com/douwekoot/Satiscope/issues/new';

// Opens a prefilled GitHub issue: only the message, the page and the browser string, never app data.
function reportUrl(error, label) {
    const message = String(error?.message || error);
    const body = [
        '**What happened**', '', `${label || 'The app'} crashed with:`, '', '```', message, '```', '',
        '**What I was doing**', '', '', '**Details**', '',
        `Page: ${window.location.hash || '#/'}`, `Browser: ${navigator.userAgent}`
    ].join('\n');
    return `${ISSUES}?${new URLSearchParams({title: `Crash: ${message.slice(0, 80)}`, body, labels: 'bug'})}`;
}

// The whole app crashed on a friend's data: without the rail this is the only way back to your own world.
const goBack = () => fetch('/api/worlds/view', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"world":null}'})
    .catch(() => {}).then(() => window.location.reload());

export default class ErrorBoundary extends Component {
    state = {error: null, key: this.props.resetKey};

    static getDerivedStateFromError(error) {
        return {error};
    }

    static getDerivedStateFromProps(props, state) {
        return props.resetKey !== state.key ? {error: null, key: props.resetKey} : null;
    }

    componentDidCatch(error, info) {
        console.error(`[Satiscope] ${this.props.label || 'App'} crashed:`, error, info?.componentStack);
    }

    render() {
        const {error} = this.state;
        if (!error) return this.props.children;
        const {label} = this.props;
        const message = String(error?.message || error);
        return (
            <Flex vertical align="center" style={{padding: '24px 16px'}}>
                <Result
                    style={{paddingBottom: 16}}
                    icon={<img src={errorGif} alt="" style={{maxWidth: 374, width: '100%'}}/>}
                    title={label ? `${label} hit a problem` : 'Something went wrong'}
                    subTitle={label
                        ? 'This page could not be shown. Try again, or report a bug if it keeps happening.'
                        : 'Satiscope ran into an error. Try again, or report a bug if it keeps happening.'}
                    extra={(
                        <Flex align="center" justify="center" wrap gap={8}>
                            <Button type="primary" onClick={() => (isLoadError(error) ? window.location.reload() : this.setState({error: null}))}>Try again</Button>
                            {!label && isShared(worldScope()) ? <Button onClick={goBack}>Back to your own world</Button> : null}
                            <Button onClick={() => window.open(reportUrl(error, label), '_blank', 'noopener')}>
                                <Flex align="center" gap={8}><Tabler name="brand-github" size={16}/>Report Bug</Flex>
                            </Button>
                        </Flex>
                    )}
                />
                <Flex vertical align="center" gap={4} style={{maxWidth: 560}}>
                    <Typography.Text type="secondary">Details:</Typography.Text>
                    <Typography.Text code style={{wordBreak: 'break-word'}}>{message}</Typography.Text>
                </Flex>
            </Flex>
        );
    }
}
