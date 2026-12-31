// What Satiscope needs outside itself, for the installer's setup step (scripts/setup.js): the game, the
// Ficsit Remote Monitoring mod (installed through Satisfactory Mod Manager) and FRM's web server autostart.
// Read-only helpers plus one pure ini edit; scripts/setup.js does the downloads and writes.
import {readFileSync, existsSync, readdirSync, realpathSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';

export const STEAM_APP_ID = '526870';
export const FRM_REF = 'FicsitRemoteMonitoring';
export const FRM_INSTALL_URI = `smmanager://install?modID=${FRM_REF}`;
export const SMM_RELEASE_API = 'https://api.github.com/repos/satisfactorymodding/SatisfactoryModManager/releases/latest';
export const SMM_SETUP_ASSET = 'SatisfactoryModManager-Setup.exe';
export const SMM_SIGNER = /SignPath Foundation/i; // Windows builds are signed through SignPath (see the SMM README)
export const AUTOSTART_KEY = 'FicsitRemoteMonitoring.uWS.Autostart';
// FRM's WebSocket sends every subscribed endpoint once per cycle (its default is 5 s); the companion asks for 1 s.
export const PUSH_CYCLE_KEY = 'FicsitRemoteMonitoring.uWS.PushCycle';
export const PUSH_CYCLE_S = 1;

/** Library folders listed in Steam's libraryfolders.vdf text. */
export function steamLibraries(vdfText) {
    return [...String(vdfText).matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\'));
}

/** The folder in `reg.exe query` output, or null. Steam writes SteamPath with forward slashes. */
export const regFolder = (out) => String(out).match(/^\s+\S+\s+REG_SZ\s+(\S.*?)\s*$/m)?.[1].replace(/\//g, '\\') ?? null;

let steamDir; // read once
function steamFolder() {
    if (steamDir !== undefined) return steamDir;
    steamDir = null;
    if (process.platform !== 'win32') return steamDir;
    for (const [key, name] of [['HKCU\\Software\\Valve\\Steam', 'SteamPath'], ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath']]) {
        try {
            steamDir = regFolder(execFileSync('reg.exe', ['query', key, '/v', name], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true}));
            if (steamDir) break;
        } catch { /* not under this key */
        }
    }
    return steamDir;
}

// Where Steam itself lives on Linux and Steam Deck: the usual install, its links, and the Flatpak.
const LINUX_STEAM = ['.local/share/Steam', '.steam/steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam'];

const linkTarget = (dir) => {
    try {
        return realpathSync(dir);
    } catch {
        return dir;
    }
};

/** Steam's library folders that may hold the game: each Steam install and what its libraryfolders.vdf lists. */
export function steamLibraryDirs(env = process.env, steam = env === process.env ? steamFolder() : null, platform = process.platform) {
    const steamRoots = [env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Steam'), env.ProgramFiles && path.join(env.ProgramFiles, 'Steam')].filter(Boolean);
    if (platform === 'linux' && env.HOME) steamRoots.push(...LINUX_STEAM.map((r) => path.join(env.HOME, r)));
    if (steam && !steamRoots.some((r) => r.toLowerCase() === steam.toLowerCase())) steamRoots.push(steam);
    const libs = steamRoots.flatMap((root) => {
        try {
            return [root, ...steamLibraries(readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8'))];
        } catch {
            return [root]; // no list: at most Steam's own folder
        }
    });
    // ~/.steam/steam is a link to the install: the same library must not count twice.
    return [...new Set(platform === 'linux' ? libs.map(linkTarget) : libs)];
}

/** Folders that hold a Satisfactory install (Steam and Epic). `steam`: where Steam itself is, which can be any folder. */
export function findGameDirs(env = process.env, steam = env === process.env ? steamFolder() : null, platform = process.platform) {
    const dirs = new Set();
    for (const lib of steamLibraryDirs(env, steam, platform)) {
        try {
            const acf = readFileSync(path.join(lib, 'steamapps', `appmanifest_${STEAM_APP_ID}.acf`), 'utf8');
            const dir = acf.match(/"installdir"\s+"([^"]+)"/)?.[1];
            if (dir) dirs.add(path.join(lib, 'steamapps', 'common', dir));
        } catch { /* not in this library */
        }
    }
    const epic = env.ProgramData && path.join(env.ProgramData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    try {
        for (const f of readdirSync(epic).filter((n) => n.endsWith('.item'))) {
            try {
                const m = JSON.parse(readFileSync(path.join(epic, f), 'utf8'));
                if (/satisfactory/i.test(m.DisplayName || '') && m.InstallLocation) dirs.add(m.InstallLocation);
            } catch { /* unreadable manifest */
            }
        }
    } catch { /* no Epic here */
    }
    return [...dirs].filter((d) => existsSync(path.join(d, 'FactoryGame')));
}

export const frmFolder = (gameDir) => path.join(gameDir, 'FactoryGame', 'Mods', FRM_REF);
export const frmInstalledIn = (gameDir) => existsSync(frmFolder(gameDir));

/** True when Satisfactory Mod Manager has registered its smmanager:// links. */
export function smmInstalled() {
    for (const key of ['HKCU\\Software\\Classes\\smmanager', 'HKLM\\Software\\Classes\\smmanager']) {
        try {
            execFileSync('reg.exe', ['query', key], {stdio: 'ignore', windowsHide: true});
            return true;
        } catch { /* not under this key */
        }
    }
    return false;
}

/**
 * GameUserSettings.ini text with one game setting set, or null when it already has that value. The game keeps its
 * settings as one line per type: mIntValues=(("key", 1),("key2", 2)), mStringValues=(("key", "text")). `value` is
 * the entry's value as written (1, or "1.0" with its quotes). Only that one entry is matched or changed.
 */
export function withGameSetting(ini, list, key, value) {
    const text = String(ini);
    const entry = `("${key}", ${value})`;
    const keyRe = new RegExp(`\\("${key.replace(/\./g, '\\.')}",\\s*("[^"]*"|-?[\\d.]+)\\)`);
    const found = text.match(keyRe);
    if (found) return found[1] === String(value) ? null : text.replace(keyRe, entry);
    const nl = text.includes('\r\n') ? '\r\n' : '\n';
    const section = '[/Script/FactoryGame.FGGameUserSettings]';
    const lineRe = new RegExp(`^${list}=([^\\r\\n]*)`, 'm'); // [^\r\n]: keep the CRLF line ends
    const line = lineRe.exec(text);
    if (line) {
        const items = line[1].trim();
        const next = items.startsWith('((') ? `${items.slice(0, -1)},${entry})` : `(${entry})`;
        return text.replace(lineRe, `${list}=${next}`);
    }
    if (text.includes(section)) return text.replace(section, `${section}${nl}${list}=(${entry})`);
    return `${text}${text && !text.endsWith(nl) ? nl : ''}${section}${nl}${list}=(${entry})${nl}`;
}

/** GameUserSettings.ini text with FRM's web server autostart switched on, or null when it already is. */
export const withFrmAutostart = (ini) => withGameSetting(ini, 'mIntValues', AUTOSTART_KEY, 1);

/** GameUserSettings.ini text with FRM's WebSocket push cycle (seconds) set, or null when it already is. */
export const withFrmPushCycle = (ini, seconds = PUSH_CYCLE_S) => withGameSetting(ini, 'mStringValues', PUSH_CYCLE_KEY, `"${Number(seconds).toFixed(1)}"`);
