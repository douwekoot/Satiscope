// `npm run view:site`: the viewer of sharing through satiscope.app as static files in dist/view, which the relay
// (services/relay) serves at view.satiscope.app. It is the app built with web/view/shim.js. The game art (copyright
// Coffee Stain Studios) is added to the built files only, as for the demo. --no-art leaves it out (tests).
import {cp, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {fetchResourceIcons, fetchWorldMap} from './fetch-map.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join(ROOT, 'dist', 'view');

// One viewer serves every share, so a hole in it would expose every link saved in that browser: no script but its own,
// nothing from anywhere else, never in a frame. Ant Design writes its styles into the page.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; "
    + "connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const HEADERS = `/*
  Content-Security-Policy: ${CSP}
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`;

await build({
    configFile: path.join(ROOT, 'web', 'vite.config.js'),
    base: '/',
    build: {outDir: OUT, emptyOutDir: true},
    plugins: [{
        name: 'view-shim',
        enforce: 'pre',
        // The error screen's picture is a frame from another game: a public site shows the logo there instead.
        resolveId(source) {
            if (source === 'node:zlib') return '\0no-zlib'; // src/sftplan.js, which the viewer never calls
            return source === '../error.gif' ? path.join(ROOT, 'web', 'logo.svg') : null;
        },
        load(id) {
            return id === '\0no-zlib' ? 'export const inflateSync = null;' : null;
        },
        transform(code, id) {
            const file = id.replace(/\\/g, '/');
            return file.endsWith('/web/src/main.jsx') ? {code: `import '../view/shim.js';\n${code}`, map: null} : null;
        },
    }],
});

await writeFile(path.join(OUT, '_headers'), HEADERS);
await cp(path.join(ROOT, 'public', 'ink.js'), path.join(OUT, 'ink.js'));
if (!process.argv.includes('--no-art')) {
    await fetchWorldMap(path.join(OUT, 'assets', 'world-map.jpg'));
    await fetchResourceIcons(path.join(OUT, 'assets', 'res'));
}

// Nothing of this machine may be in what gets published.
const local = [ROOT, /[A-Z]:\\\\Users\\\\/, /\/(home|Users)\/[a-z]/i, /ghp_|github_pat_/];
for (const file of await readdir(OUT, {recursive: true, withFileTypes: true})) {
    if (!file.isFile() || !/\.(js|json|css|html|svg)$/.test(file.name)) continue;
    const body = await readFile(path.join(file.parentPath, file.name), 'utf8');
    for (const b of local) if (typeof b === 'string' ? body.includes(b) : b.test(body)) throw new Error(`Viewer not safe to publish: ${file.name} contains ${b}`);
}
console.log(`Viewer in ${path.relative(ROOT, OUT)}.`);
process.exit(0);
