// Downloads the in-game world map (5000 x 5000) from the Satisfactory wiki for the map background.
// It is game art (copyright Coffee Stain Studios), so it stays local: public/assets/ is gitignored.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const URL_ = 'https://satisfactory.wiki.gg/images/Map.jpg';
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'world-map.jpg');

const res = await fetch(URL_, { headers: { 'User-Agent': 'satisfactory-companion/0.1' } });
if (!res.ok) {
  console.error(`Download failed: HTTP ${res.status} from ${URL_}`);
  process.exit(1);
}
const buf = Buffer.from(await res.arrayBuffer());
if (buf[0] !== 0xff || buf[1] !== 0xd8) {
  console.error('Download did not return a JPEG; not saved.');
  process.exit(1);
}
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, buf);
console.log(`Saved ${(buf.length / 1e6).toFixed(1)} MB to ${path.relative(process.cwd(), out)}`);
