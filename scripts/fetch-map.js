// Downloads the in-game world map (5000 x 5000) from the Satisfactory wiki for the map background.
// It is game art (copyright Coffee Stain Studios), so it stays local: public/assets/ is gitignored, and the
// installer saves it to %APPDATA%\Satiscope\assets instead of shipping it (see scripts/setup.js).
// npm run map:fetch
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const URL_ = 'https://satisfactory.wiki.gg/images/Map.jpg';
export const PUBLIC_MAP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'world-map.jpg');

/** Downloads the map to `out`; returns its size in bytes. Throws on a failed or non-JPEG download. */
export async function fetchWorldMap(out = PUBLIC_MAP) {
  const res = await fetch(URL_, { headers: { 'User-Agent': 'satiscope/0.1' } });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} from ${URL_}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('Download did not return a JPEG; not saved.');
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, buf);
  return buf.length;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const size = await fetchWorldMap();
    console.log(`Saved ${(size / 1e6).toFixed(1)} MB to ${path.relative(process.cwd(), PUBLIC_MAP)}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
