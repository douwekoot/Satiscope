// Windows heads a notification with the name of the Start menu shortcut that carries the app's id. Electron writes that
// shortcut itself and names it after electron.exe's ProductName, so a run from source says "Electron". This renames
// the downloaded electron.exe (an `npm install` of Electron puts the original back; the next run renames it again).
// Not plain "Satiscope": Electron would then write Satiscope.lnk, over the installed app's own shortcut.
import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const DEV_NAME = 'Satiscope (dev)';

export async function nameExe(exe, name = DEV_NAME) {
    const {NtExecutable, NtExecutableResource, Resource} = await import('resedit');
    const image = NtExecutable.from(fs.readFileSync(exe), {ignoreCert: true});
    const res = NtExecutableResource.from(image);
    const [info] = Resource.VersionInfo.fromEntries(res.entries);
    const [language] = info.getAllLanguagesForStringValues();
    if (info.getStringValues(language).ProductName === name) return false;
    info.setStringValues(language, {ProductName: name, FileDescription: name});
    info.outputToResourceEntries(res.entries);
    res.outputResource(image);
    // Written beside it first: a half-written electron.exe wouldn't start.
    fs.writeFileSync(`${exe}.new`, Buffer.from(image.generate()));
    try {
        fs.renameSync(`${exe}.new`, exe);
    } finally {
        fs.rmSync(`${exe}.new`, {force: true});
    }
    return true;
}

// The shortcut an earlier run left under the old name moves along: two with one id, and the old name could still win.
export function moveShortcut(exe, programs, name = DEV_NAME) {
    const old = path.join(programs, 'Electron.lnk');
    if (!fs.existsSync(old)) return false;
    const bytes = fs.readFileSync(old);
    // Only the one that starts this checkout's Electron; another project's stays.
    if (!['latin1', 'utf16le'].some((as) => bytes.includes(Buffer.from(exe, as)))) return false;
    fs.renameSync(old, path.join(programs, `${name}.lnk`));
    return true;
}

if (process.platform === 'win32' && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const exe = createRequire(import.meta.url)('electron');
        await nameExe(exe);
        moveShortcut(exe, path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
    } catch (e) {
        // A running app holds the file; its notifications keep the old name until a start with no other one open.
        console.warn(`Notification name not set: ${e.message}`);
    }
}
