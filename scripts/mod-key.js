// Makes the key that signs mod downloads (src/modfetch.js). Run once, on the owner's PC: npm run mod:key
// The private key stays in %APPDATA%\Satiscope and is never committed. The printed public key goes into
// MOD_PUBLIC_KEY in src/modfetch.js.
import {createPrivateKey, createPublicKey, generateKeyPairSync} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {USER_DIR} from '../src/config.js';

if (!USER_DIR) throw new Error('No per-user folder (APPDATA is not set)');
const file = path.join(USER_DIR, 'mod-signing.key');
if (!existsSync(file)) {
    mkdirSync(USER_DIR, {recursive: true});
    writeFileSync(file, generateKeyPairSync('ed25519').privateKey.export({type: 'pkcs8', format: 'pem'}), {flag: 'wx', mode: 0o600});
    console.log(`Private key written to ${file}. Back it up: without it no new mod reaches installed copies.`);
}
console.log(createPublicKey(createPrivateKey(readFileSync(file))).export({type: 'spki', format: 'pem'}));
