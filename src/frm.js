// Minimal read-only client for Ficsit Remote Monitoring (FRM).
// Read endpoints need no auth token, so this client never touches the token.

export const DEFAULT_HOST = 'http://127.0.0.1:8080';

export class FrmError extends Error {
    constructor(message, {endpoint, kind, cause} = {}) {
        super(message, {cause});
        this.endpoint = endpoint;
        // 'offline' = connection refused/reset (game or FRM server not running)
        // 'timeout' | 'http' | 'parse'
        this.kind = kind;
    }
}

export async function fetchEndpoint(endpoint, {host = DEFAULT_HOST, timeoutMs = 15000} = {}) {
    const url = `${host}/${endpoint}`;
    let res;
    try {
        res = await fetch(url, {signal: AbortSignal.timeout(timeoutMs), redirect: 'error'});
    } catch (err) {
        const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
        throw new FrmError(
            timedOut ? `${endpoint}: timed out after ${timeoutMs} ms` : `${endpoint}: ${err.cause?.code || err.message}`,
            {endpoint, kind: timedOut ? 'timeout' : 'offline', cause: err},
        );
    }
    if (!res.ok) {
        throw new FrmError(`${endpoint}: HTTP ${res.status}`, {endpoint, kind: 'http'});
    }
    try {
        return await res.json();
    } catch (err) {
        throw new FrmError(`${endpoint}: invalid JSON`, {endpoint, kind: 'parse', cause: err});
    }
}
