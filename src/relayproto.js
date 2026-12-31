// What the companion, the relay (services/relay) and the viewer say to each other when a factory is shared through
// satiscope.app (docs/relay-plan.md). WebCrypto only: it runs in Node, in a Worker and in the browser.
//
// Rules, don't weaken:
//  - The token in a link never reaches the relay. It gives three secrets: `auth` proves the link to the relay, `wrap`
//    opens that link's copy of the keys, `edit` encrypts its changes. The relay gets `auth` only.
//  - Data is encrypted with the key of its set (guest, friend, inventories) and signed by the host. The signed header is
//    sent as it was signed and is never written out again.
// The relay for sharing through satiscope.app (services/relay). null until it is deployed: sharing is then by tunnel only
// and the app takes no such link.
export const RELAY = null; // 'https://view.satiscope.app'

export const PROTOCOL = 1;

// Which set every part belongs to. A link gets the parts of its sets only.
export const PARTS = {
    head: 'guest', live: 'guest', static: 'guest', history: 'guest', board: 'guest',
    extra: 'friend', history31: 'friend',
    inv: 'inv',
};
export const SETS = ['guest', 'friend', 'inv'];

export const MAX_FRAME = 2 * 1024 * 1024; // one message to the relay
export const MAX_SHARE_BYTES = 8 * 1024 * 1024; // what one share keeps on the relay
export const MAX_PLAIN = 48 * 1024 * 1024; // one part, unpacked
export const MAX_LINKS = 20;
export const MAX_DEVICES = 3;
export const MAX_WATCHERS = 20;
export const MAX_EDIT = 512 * 1024; // one change to the Work list, encrypted

// Why the relay closes a viewer.
export const CLOSE = {gone: 4001, off: 4002, refused: 4003, busy: 4008, full: 4009, refresh: 4010};

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;
const ECDSA = {name: 'ECDSA', namedCurve: 'P-256'};
const SIGN = {name: 'ECDSA', hash: 'SHA-256'};

export function b64u(bytes) {
    const b = new Uint8Array(bytes);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(text) {
    if (typeof text !== 'string' || !/^[\w-]*$/.test(text)) throw new Error('base64');
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
}

export const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export function concat(...parts) {
    const list = parts.map((p) => (typeof p === 'string' ? enc.encode(p) : new Uint8Array(p)));
    const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of list) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}

export const sha256 = async (data) => new Uint8Array(await subtle().digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));

// --- the host's key ---
/** A new host key as {pub, secret} (base64url), safe to store once `secret` is encrypted. */
export async function newHostKey() {
    const pair = await subtle().generateKey(ECDSA, true, ['sign', 'verify']);
    return {
        pub: b64u(await subtle().exportKey('raw', pair.publicKey)),
        secret: b64u(await subtle().exportKey('pkcs8', pair.privateKey)),
    };
}

export const importPrivate = (secret) => subtle().importKey('pkcs8', unb64u(secret), ECDSA, false, ['sign']);
const importPublic = (pub) => subtle().importKey('raw', unb64u(pub), ECDSA, false, ['verify']);

/** The share's name on the relay: the fingerprint of the host's public key, so nobody else can take it. */
export const shareIdOf = async (pub) => b64u(await sha256(unb64u(pub))).slice(0, 22);
export const SHARE_ID = /^[\w-]{22}$/;

export const sign = async (privateKey, data) => b64u(await subtle().sign(SIGN, privateKey, data));

export async function verify(pub, signature, data) {
    try {
        return await subtle().verify(SIGN, await importPublic(pub), unb64u(signature), data);
    } catch {
        return false;
    }
}

/** What the host signs to prove who it is. The relay's own name is in it, so one relay cannot use it on another. */
export const hostProof = (relayHost, shareId, nonce) => concat(`satiscope-relay-host-v${PROTOCOL}|${relayHost}|${shareId}|${nonce}`);

// --- a link's secrets ---
export async function linkSecrets(token, shareId) {
    const ikm = await subtle().importKey('raw', unb64u(token), 'HKDF', false, ['deriveBits']);
    const derive = async (use) => b64u(await subtle().deriveBits({
        name: 'HKDF', hash: 'SHA-256', salt: enc.encode(shareId), info: enc.encode(`satiscope-relay-v${PROTOCOL}|${use}`),
    }, ikm, 256));
    const [auth, wrap, edit] = await Promise.all(['auth', 'wrap', 'edit'].map(derive));
    return {auth, wrap, edit};
}

/** What the relay keeps to check a link: never `auth` itself. */
export const authHash = async (auth) => b64u(await sha256(unb64u(auth)));

// --- encryption ---
export const newKey = () => b64u(random(32));
const aes = (key, use) => subtle().importKey('raw', unb64u(key), 'AES-GCM', false, [use]);

export async function seal(key, plain, aad) {
    const iv = random(12); // fresh every time
    const ct = await subtle().encrypt({name: 'AES-GCM', iv, additionalData: concat(aad)}, await aes(key, 'encrypt'), plain);
    return {iv: b64u(iv), ct: new Uint8Array(ct)};
}

/** Throws when the key, the data or `aad` is not what was sealed. */
export async function unseal(key, iv, ct, aad) {
    return new Uint8Array(await subtle().decrypt({name: 'AES-GCM', iv: unb64u(iv), additionalData: concat(aad)}, await aes(key, 'decrypt'), ct));
}

async function through(bytes, stream, max) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > max) {
            await reader.cancel().catch(() => {});
            throw new Error('too big');
        }
        chunks.push(value);
    }
    return concat(...chunks);
}

export const pack = (value) => through(enc.encode(JSON.stringify(value)), new CompressionStream('gzip'), Infinity);
/** A packed value again. Whoever sent it may mean harm, so its unpacked size is limited. */
export const unpack = async (bytes, max = MAX_PLAIN) => JSON.parse(dec.decode(await through(bytes, new DecompressionStream('gzip'), max)));

// --- messages ---
/** A binary message: the length of `meta`, `meta` as JSON, then `body`. */
export function frame(meta, body) {
    const head = enc.encode(JSON.stringify(meta));
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, head.length);
    return concat(len, head, body);
}

export function unframe(data) {
    const b = new Uint8Array(data);
    if (b.length < 4) throw new Error('frame');
    const n = new DataView(b.buffer, b.byteOffset).getUint32(0);
    if (n > 4096 || 4 + n > b.length) throw new Error('frame');
    return {meta: JSON.parse(dec.decode(b.subarray(4, 4 + n))), body: b.subarray(4 + n)};
}

/** The header of a part as it was signed, checked, or null. */
export function readHeader(text, shareId) {
    try {
        if (typeof text !== 'string' || text.length > 512) return null;
        const h = JSON.parse(text);
        if (h.p !== PROTOCOL || h.s !== shareId || !Object.hasOwn(PARTS, h.part) || h.set !== PARTS[h.part]) return null;
        return [h.v, h.seq, h.time].every((n) => Number.isSafeInteger(n) && n >= 0) ? h : null;
    } catch {
        return null;
    }
}

const signed = (h, iv, ct) => concat(`satiscope-relay-part-v${PROTOCOL}\n${h}\n${iv}\n`, ct);

/** One part, packed, encrypted with its set's key and signed: the message the host sends. */
export async function sealPart({privateKey, key, shareId, part, v, seq, time, packed, save = false}) {
    // `kept` is signed: it tells a reader that the relay holds this one, so nothing older may follow it.
    const h = JSON.stringify({p: PROTOCOL, s: shareId, part, set: PARTS[part], v, seq, time, ...(save ? {kept: true} : null)});
    const {iv, ct} = await seal(key, packed, h);
    return frame({type: 'put', h, iv, sig: await sign(privateKey, signed(h, iv, ct)), save}, ct);
}

/**
 * A part as a viewer got it: {header, value}. Throws unless the host `shareId` made it. `pub` is checked against the
 * share's name by the caller, once.
 */
export async function openPart({pub, keys, shareId, data}) {
    const {meta, body} = unframe(data);
    const header = readHeader(meta.h, shareId);
    if (!header || !await verify(pub, meta.sig, signed(meta.h, meta.iv, body))) throw new Error('signature');
    const key = keys[header.set];
    if (!key) throw new Error('set');
    return {header, value: await unpack(await unseal(key, meta.iv, body, meta.h))};
}

/** Is (v, seq) of `a` older than that of `b`? Newer keys always win over a higher number. */
export const older = (a, b) => a.v < b.v || (a.v === b.v && a.seq < b.seq);

const blobAad = (shareId, l, v) => `satiscope-relay-blob-v${PROTOCOL}|${shareId}|${l.id}|${l.rev}|${v}|${l.sets.join(',')}`;

/** A link's copy of the keys of its sets. */
export async function sealKeys(wrap, shareId, link, v, keys) {
    const mine = Object.fromEntries(link.sets.map((s) => [s, keys[s]]));
    const {iv, ct} = await seal(wrap, concat(JSON.stringify(mine)), blobAad(shareId, link, v));
    return {iv, ct: b64u(ct)};
}

export async function openKeys(wrap, shareId, link, v) {
    return JSON.parse(dec.decode(await unseal(wrap, link.blob.iv, unb64u(link.blob.ct), blobAad(shareId, link, v))));
}

// --- changes to the Work list ---
const editAad = (way, shareId, link, extra = '') => `satiscope-relay-edit-v${PROTOCOL}|${way}|${shareId}|${link.id}|${link.rev}|${extra}`;

export async function sealEdit(edit, shareId, link, change) {
    const {iv, ct} = await seal(edit, await pack(change), editAad('ask', shareId, link));
    return {iv, ct: b64u(ct)};
}

export async function openEdit(edit, shareId, link, msg) {
    return unpack(await unseal(edit, msg.iv, unb64u(msg.ct), editAad('ask', shareId, link)), 2 * 1024 * 1024);
}

/** The host's answer is bound to the request it answers. */
export async function sealAnswer(edit, shareId, link, nonce, answer) {
    const {iv, ct} = await seal(edit, await pack(answer), editAad('answer', shareId, link, nonce));
    return {iv, ct: b64u(ct)};
}

export async function openAnswer(edit, shareId, link, nonce, msg) {
    return unpack(await unseal(edit, msg.iv, unb64u(msg.ct), editAad('answer', shareId, link, nonce)));
}
