// The link directory: where a host publishes its current tunnel address, so a friend link keeps working when the
// address changes (docs/sharing.md). It stores only addresses, each encrypted with a key that only the friend's link
// gives, and signed by the host. No factory data ever goes there. The service is
// services/link-directory; handleDirectory() is its logic. Nothing is published while JOIN_PAGE in src/share.js is null.
import {createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify} from 'node:crypto';

export const DIRECTORY = 'https://satiscope-links-j4wzfm7m3a-ez.a.run.app'; // site/join/join.js holds the same address

// The only hosts a friend link may lead to. site/join/join.js holds the same rule.
export const TUNNEL_HOST = /^(?:[a-z0-9-]+\.trycloudflare\.com|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(?::(?:8443|10000))?)$/;

export const MAX_ENTRIES = 20;
export const MAX_RECORD_BYTES = 12 * 1024;
const PADDED = 128; // every address is padded to this, so the ciphertext does not give its length away

const hash = (s) => createHash('sha256').update(s).digest('base64url');
export const hostIdOf = (pub) => hash(Buffer.from(pub, 'base64url')).slice(0, 22);
// Both come from the invite's token: the link needs nothing extra, and a new token means a new slot and key.
export const slotOf = (token) => hash(`satiscope-link-v1|slot|${token}`).slice(0, 16);
export const keyOf = (token) => hash(`satiscope-link-v1|key|${token}`);

/** A new host key, or the one saved as {pub, secret}. */
export function hostKeys(saved = null) {
    const jwk = saved ? {kty: 'OKP', crv: 'Ed25519', x: saved.pub, d: saved.secret}
        : generateKeyPairSync('ed25519').privateKey.export({format: 'jwk'});
    return {pub: jwk.x, secret: jwk.d, id: hostIdOf(jwk.x), private: createPrivateKey({key: jwk, format: 'jwk'})};
}

const entryText = (id, slot, seq, e) => Buffer.from(`satiscope-link-v1|${id}|${slot}|${seq}|${e.iv}|${e.ct}`);
const recordText = (id, seq, entries) => Buffer.from(`satiscope-record-v1|${id}|${seq}|${Object.keys(entries).sort().map((s) => `${s}:${entries[s].sig}`).join(',')}`);

/** The whole record of one host: the same address for every live invite. A slot left out is revoked. */
export function buildRecord(keys, seq, invites, to) {
    const entries = {};
    for (const {slot, key} of invites) {
        const iv = randomBytes(12); // fresh every time: the key is used again on each publish
        const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv).setAAD(Buffer.from(`${keys.id}|${slot}|${seq}`));
        const ct = Buffer.concat([cipher.update(JSON.stringify({to}).padEnd(PADDED)), cipher.final(), cipher.getAuthTag()]);
        const e = {iv: iv.toString('base64url'), ct: ct.toString('base64url')};
        e.sig = sign(null, entryText(keys.id, slot, seq, e), keys.private).toString('base64url');
        entries[slot] = e;
    }
    return {pub: keys.pub, seq, entries, sig: sign(null, recordText(keys.id, seq, entries), keys.private).toString('base64url')};
}

/** Is this a record that the owner of `id` made? */
export function verifyRecord(id, r) {
    try {
        if (typeof r.pub !== 'string' || hostIdOf(r.pub) !== id || !Number.isSafeInteger(r.seq) || r.seq < 1) return false;
        const slots = Object.entries(r.entries);
        if (slots.length > MAX_ENTRIES) return false;
        const key = createPublicKey({key: {kty: 'OKP', crv: 'Ed25519', x: r.pub}, format: 'jwk'});
        const ok = (text, sig) => verify(null, text, key, Buffer.from(String(sig), 'base64url'));
        return slots.every(([s, e]) => /^[\w-]{16}$/.test(s) && /^[\w-]{16}$/.test(e.iv) && /^[\w-]{1,200}$/.test(e.ct)
            && ok(entryText(id, s, r.seq, e), e.sig)) && ok(recordText(id, r.seq, r.entries), r.sig);
    } catch {
        return false;
    }
}

/** One friend's entry, as the service returned it: {to, seq}. Throws unless the host `id` made it for this token. */
export function readEntry(id, token, e) {
    const slot = slotOf(token);
    if (hostIdOf(e.pub) !== id || !Number.isSafeInteger(e.seq)) throw new Error('host');
    const key = createPublicKey({key: {kty: 'OKP', crv: 'Ed25519', x: e.pub}, format: 'jwk'});
    if (!verify(null, entryText(id, slot, e.seq, e), key, Buffer.from(e.sig, 'base64url'))) throw new Error('signature');
    const ct = Buffer.from(e.ct, 'base64url');
    const plain = createDecipheriv('aes-256-gcm', Buffer.from(keyOf(token), 'base64url'), Buffer.from(e.iv, 'base64url'), {authTagLength: 16})
        .setAAD(Buffer.from(`${id}|${slot}|${e.seq}`)).setAuthTag(ct.subarray(-16));
    const {to} = JSON.parse(Buffer.concat([plain.update(ct.subarray(0, -16)), plain.final()]).toString('utf8'));
    if (!TUNNEL_HOST.test(to)) throw new Error('address');
    return {to, seq: e.seq};
}

/**
 * The service: PUT /v1/<hostId> stores a signed record, GET /v1/<hostId>/<slot> returns one friend's entry.
 * `store` is {get(id), put(id, record)}; expiry (30 days without a PUT) and rate limits are the store's and the
 * service's own.
 */
export async function handleDirectory(method, path, body, store) {
    const m = /^\/v1\/([\w-]{22})(?:\/([\w-]{16}))?$/.exec(path);
    if (!m) return {status: 404};
    const [, id, slot] = m;
    if (method === 'GET' && slot) {
        const r = await store.get(id);
        const e = r && Object.hasOwn(r.entries, slot) ? r.entries[slot] : null;
        return e ? {status: 200, body: {pub: r.pub, seq: r.seq, iv: e.iv, ct: e.ct, sig: e.sig}}
            : {status: 404, body: {gone: !!r}}; // gone: the host removed this link. No record: a host who has not shared for 30 days
    }
    if (method === 'PUT' && !slot) {
        if (typeof body !== 'string' || body.length > MAX_RECORD_BYTES) return {status: 413};
        let r;
        try {
            r = JSON.parse(body);
        } catch {
            return {status: 400};
        }
        if (!verifyRecord(id, r)) return {status: 403};
        const old = await store.get(id);
        if (old && r.seq <= old.seq) return {status: 409, body: {seq: old.seq}}; // an older record is never put back
        await store.put(id, {pub: r.pub, seq: r.seq, entries: r.entries});
        return {status: 204};
    }
    return {status: 405};
}
