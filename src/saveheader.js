// The uncompressed header at the start of a .sav: enough to say which world a file belongs to without parsing the save.
// Only reads the first 64 KB; never writes.
import {open} from 'node:fs/promises';

const HEAD_BYTES = 65536;

/** The mod list in a header's metadata text (JSON with Mods: [{Reference, Name, Version}]); [] when absent or unreadable. */
export function parseMods(text) {
    try {
        const list = JSON.parse(text)?.Mods;
        if (!Array.isArray(list)) return [];
        return list.filter((m) => m && typeof m === 'object' && (m.Reference || m.Name))
            .map((m) => ({name: String(m.Name || m.Reference).slice(0, 80), reference: String(m.Reference ?? '').slice(0, 80), version: String(m.Version ?? '').slice(0, 40)}));
    } catch {
        return [];
    }
}

/** { sessionName, saveName, saveId, playSeconds, modded, mods } from a header buffer, or null when it cannot be read. */
export function parseSaveHeader(buf) {
    try {
        let o = 0;
        const int = () => {
            const v = buf.readInt32LE(o);
            o += 4;
            return v;
        };
        const str = () => {
            const n = int();
            if (!n) return '';
            const wide = n < 0;
            const bytes = wide ? -n * 2 : n;
            if (bytes > buf.length - o) throw new RangeError('string past the header');
            const s = buf.toString(wide ? 'utf16le' : 'latin1', o, o + bytes - (wide ? 2 : 1));
            o += bytes;
            return s;
        };
        const headerType = int();
        if (headerType < 5 || headerType > 100) return null;
        int(); // save version
        int(); // build version
        const saveName = headerType >= 14 ? str() : '';
        str(); // map name
        str(); // map options
        const sessionName = str();
        const playSeconds = int();
        o += 8; // save time (the file's own mtime is used instead)
        o += 1; // session visibility
        if (headerType >= 7) int(); // editor object version
        let modded = false;
        let mods = [];
        let saveId = '';
        // A header cut short after the session name still names the world.
        try {
            if (headerType >= 8) {
                mods = parseMods(str());
                modded = int() !== 0;
            }
            if (headerType >= 10) saveId = str();
        } catch { /* keep what we have */
        }
        return sessionName ? {sessionName, saveName, saveId, playSeconds: Math.max(0, playSeconds), modded, mods} : null;
    } catch {
        return null;
    }
}

export async function readSaveHeader(file) {
    let fh;
    try {
        fh = await open(file, 'r');
        const buf = Buffer.alloc(HEAD_BYTES);
        const {bytesRead} = await fh.read(buf, 0, HEAD_BYTES, 0);
        return parseSaveHeader(buf.subarray(0, bytesRead));
    } catch {
        return null;
    } finally {
        await fh?.close();
    }
}
