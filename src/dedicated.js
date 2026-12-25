// Client for the Satisfactory dedicated server's HTTPS API (https://<address>:7777/api/v1) and the store for its token.
// https://satisfactory.wiki.gg/wiki/Dedicated_servers/HTTPS_API
//
// The server uses its own self-signed certificate, so certificate authorities cannot vouch for it. Instead the
// fingerprint seen at first connection is pinned: every request opens its own TLS connection, compares the fingerprint
// and only then writes anything, so the token never reaches a server with another certificate.
//
// The token is kept encrypted with Windows' own protection (DPAPI, current user) in USER_DIR/server-token.dat, together
// with the address and fingerprint it belongs to. It is never logged and never returned by the companion's API.
import {createWriteStream, createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {rename, stat} from 'node:fs/promises';
import http from 'node:http';
import {isIP} from 'node:net';
import path from 'node:path';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import tls from 'node:tls';
import {randomBytes} from 'node:crypto';
import {USER_DIR} from './config.js';
import {dpapiProtect, dpapiUnprotect} from './updater.js';

export const SAVE_CAP = 500 * 1024 * 1024; // a download larger than this is not a save
const JSON_CAP = 4 * 1024 * 1024;
const TIMEOUT_MS = 8000;

export class ServerError extends Error {
    constructor(code, message, status = 0) {
        super(message);
        this.code = code; // unreachable | cert_changed | unauthorized | a server errorCode | bad_answer
        this.status = status;
    }
}

export const normFingerprint = (f) => String(f ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase();

/** A host name or IP address and a port, nothing else (no scheme, path or user). Throws on bad input. */
export function cleanAddress(input) {
    const host = String(input?.host ?? '').trim().replace(/^\[|\]$/g, '').toLowerCase();
    const port = Number(input?.port ?? 7777);
    if (!host || host.length > 253 || !(isIP(host) || /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host))) throw new Error('Enter a host name or IP address');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be 1 to 65535');
    return {host, port};
}

/** A token as the console prints it: printable, no spaces. */
export function cleanToken(token) {
    const t = String(token ?? '').trim();
    if (!t || t.length > 2048 || !/^[\x21-\x7e]+$/.test(t)) throw new Error('That does not look like a token');
    return t;
}

function openSocket({host, port}, timeoutMs) {
    return new Promise((resolve, reject) => {
        const socket = tls.connect({host, port, rejectUnauthorized: false, ...(isIP(host) ? {} : {servername: host})});
        const fail = (e) => {
            socket.destroy();
            reject(e instanceof ServerError ? e : new ServerError('unreachable', `No answer from ${host}:${port}`));
        };
        socket.setTimeout(timeoutMs, () => fail());
        socket.once('error', fail);
        socket.once('secureConnect', () => {
            socket.setTimeout(0);
            socket.off('error', fail);
            const fingerprint = socket.getPeerCertificate()?.fingerprint256;
            if (!fingerprint) return fail(new ServerError('bad_answer', 'The server showed no certificate'));
            resolve({socket, fingerprint});
        });
    });
}

/** Only a TLS handshake: which certificate answers at this address. Nothing is sent. */
export async function probeCertificate(address, timeoutMs = TIMEOUT_MS) {
    const {socket, fingerprint} = await openSocket(address, timeoutMs);
    socket.destroy();
    return fingerprint;
}

// The wiki writes response keys in PascalCase, the OpenAPI description in camelCase: read either.
export const field = (o, name) => o?.[name] ?? o?.[name[0].toUpperCase() + name.slice(1)];

export class DedicatedApi {
    constructor({host, port, fingerprint, token}, {timeoutMs = TIMEOUT_MS} = {}) {
        Object.assign(this, {host, port, timeoutMs});
        this.fingerprint = normFingerprint(fingerprint);
        Object.defineProperty(this, 'token', {value: token}); // not enumerable: never ends up in a dump or a log
    }

    async #request(headers, write, timeoutMs) {
        const {socket, fingerprint} = await openSocket(this, this.timeoutMs);
        if (normFingerprint(fingerprint) !== this.fingerprint) {
            socket.destroy();
            throw new ServerError('cert_changed', 'The server now shows another certificate');
        }
        socket.on('error', () => {
        }); // reported through the request
        return new Promise((resolve, reject) => {
            const gone = () => reject(new ServerError('unreachable', 'The server stopped answering'));
            const req = http.request({
                createConnection: () => socket,
                method: 'POST',
                path: '/api/v1',
                headers: {Host: `${isIP(this.host) === 6 ? `[${this.host}]` : this.host}:${this.port}`, Connection: 'close', Authorization: `Bearer ${this.token}`, ...headers},
            }, resolve);
            req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
            req.once('error', gone);
            Promise.resolve(write(req)).catch((e) => {
                req.destroy();
                reject(e);
            });
        });
    }

    async #body(res) {
        const chunks = [];
        let size = 0;
        try {
            for await (const c of res) {
                size += c.length;
                if (size > JSON_CAP) throw new ServerError('bad_answer', 'The answer is too large');
                chunks.push(c);
            }
        } catch (e) {
            throw e instanceof ServerError ? e : new ServerError('unreachable', 'The server stopped answering');
        }
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        if (text.trim()) {
            try {
                data = JSON.parse(text);
            } catch {
                throw new ServerError('bad_answer', 'The answer is not from a Satisfactory server', res.statusCode);
            }
        }
        const code = field(data, 'errorCode');
        if (res.statusCode === 401 || res.statusCode === 403 || code === 'insufficient_scope') {
            throw new ServerError('unauthorized', 'The server does not accept the token', res.statusCode);
        }
        if (code || res.statusCode >= 400) throw new ServerError(code ?? 'bad_answer', field(data, 'errorMessage') || code || `The server answered ${res.statusCode}`, res.statusCode);
        return data?.data ?? null;
    }

    /** One API function. Returns its `data` (null for functions that answer nothing). */
    async call(fn, data, {timeoutMs = this.timeoutMs} = {}) {
        const body = Buffer.from(JSON.stringify(data ? {function: fn, data} : {function: fn}));
        const res = await this.#request({'Content-Type': 'application/json', 'Content-Length': body.length}, (req) => req.end(body), timeoutMs);
        return this.#body(res);
    }

    /** Download one save into `file` (written beside it first). Stops at `cap` bytes. Returns the size. */
    async download(saveName, file, {cap = SAVE_CAP} = {}) {
        const body = Buffer.from(JSON.stringify({function: 'DownloadSaveGame', data: {saveName}}));
        const res = await this.#request({'Content-Type': 'application/json', 'Content-Length': body.length}, (req) => req.end(body), 60000);
        if (res.statusCode !== 200 || /json/i.test(res.headers['content-type'] ?? '')) {
            await this.#body(res);
            throw new ServerError('bad_answer', 'The server sent no save file');
        }
        mkdirSync(path.dirname(file), {recursive: true});
        const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
        let size = 0;
        const limit = new Transform({
            transform(chunk, _, done) {
                size += chunk.length;
                done(size > cap ? new ServerError('bad_answer', 'The save is larger than 500 MB') : null, chunk);
            },
        });
        try {
            await pipeline(res, limit, createWriteStream(tmp));
            const want = Number(res.headers['content-length']);
            if (!size || (want && size !== want)) throw new ServerError('bad_answer', 'The download broke off');
            await rename(tmp, file);
        } catch (e) {
            rmSync(tmp, {force: true});
            throw e instanceof ServerError ? e : new ServerError('unreachable', 'The download broke off');
        }
        return size;
    }

    /** Upload a save file under `saveName`. Never asks the server to load it: loading is its own, confirmed step. */
    async upload(saveName, file) {
        const {size} = await stat(file);
        const boundary = `satiscope-${randomBytes(12).toString('hex')}`;
        const json = JSON.stringify({function: 'UploadSaveGame', data: {saveName, loadSaveGame: false, enableAdvancedGameSettings: false}});
        const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="data"\r\nContent-Type: application/json\r\n\r\n${json}\r\n`
            + `--${boundary}\r\nContent-Disposition: form-data; name="saveGameFile"; filename="save.sav"\r\nContent-Type: application/octet-stream\r\n\r\n`);
        const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
        const res = await this.#request({'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': head.length + size + tail.length}, async (req) => {
            req.write(head);
            await pipeline(createReadStream(file), req, {end: false});
            req.end(tail);
        }, 120000);
        return this.#body(res);
    }
}

const TOKEN_RETRY_MS = 10 * 60000;

/**
 * The stored connection: { host, port, fingerprint, token }, DPAPI-protected. Decrypted once and kept in memory.
 * Methods: get() -> object|null, set(object|null), has().
 */
export function dpapiServerStore(file = USER_DIR && path.join(USER_DIR, 'server-token.dat')) {
    let cached;
    let failedAt = null; // decrypting blocks the companion, so after a failure it waits TOKEN_RETRY_MS
    return {
        has: () => !!file && existsSync(file),
        get() {
            if (cached !== undefined) return cached;
            if (!file || !existsSync(file) || process.platform !== 'win32') return (cached = null);
            try {
                if (failedAt !== null && Date.now() - failedAt < TOKEN_RETRY_MS) throw new Error('failed before');
                failedAt = null;
                return (cached = JSON.parse(dpapiUnprotect(readFileSync(file, 'utf8'))));
            } catch {
                failedAt ??= Date.now();
                throw new Error('The stored server token cannot be read; connect again');
            }
        },
        set(value) {
            if (!file) throw new Error('No per-user folder (APPDATA is not set)');
            if (!value) {
                rmSync(file, {force: true});
                cached = null;
                return;
            }
            if (process.platform !== 'win32') throw new Error('Storing the token needs Windows');
            let blob;
            try {
                blob = dpapiProtect(JSON.stringify(value));
            } catch {
                throw new Error('Windows could not encrypt the token, so it was not stored');
            }
            mkdirSync(path.dirname(file), {recursive: true});
            writeFileSync(file, blob);
            cached = value;
        },
    };
}

/** In memory only (--demo, tests). */
export function memoryServerStore(initial = null) {
    let value = initial;
    return {has: () => !!value, get: () => value, set: (v) => (value = v)};
}
