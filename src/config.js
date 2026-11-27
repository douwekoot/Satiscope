// Optional settings file, so the companion fits any world and install without editing code.
// Looked up in this order (first one found wins):
//   1. --config <file>  (or the SATISFACTORY_COMPANION_CONFIG environment variable)
//   2. companion.config.json in the project folder
//   3. %APPDATA%\SatisfactoryCompanion\config.json  (works for the packaged app too)
// Every key is optional; command-line flags override the file. See companion.config.example.json.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULTS = {
  world: null, // autostart: only start for this world (session name); null = any world
  host: 'http://127.0.0.1:8080', // Ficsit Remote Monitoring web server
  port: 8091, // local map server (always bound to 127.0.0.1)
  interval: 30, // seconds between polls
  saveDir: null, // where .sav files live; null = %LOCALAPPDATA%\FactoryGame\Saved\SaveGames
  llm: false, // extra tips through the Claude Code CLI
  areas: {}, // Work layer options, see src/areas.js DEFAULTS
};

export function configPaths(explicit = process.env.SATISFACTORY_COMPANION_CONFIG) {
  if (explicit) return [path.resolve(explicit)];
  const list = [path.join(ROOT, 'companion.config.json')];
  if (process.env.APPDATA) list.push(path.join(process.env.APPDATA, 'SatisfactoryCompanion', 'config.json'));
  return list;
}

/** Settings merged over DEFAULTS, plus `file` (the file used, or null). Throws on unreadable JSON. */
export function loadConfig(explicit) {
  const paths = configPaths(explicit);
  const file = paths.find((p) => existsSync(p)) ?? null;
  if (explicit && !file) throw new Error(`Config file not found: ${paths[0]}`);
  let raw = {};
  if (file) {
    try {
      raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error(`Could not read ${file}: ${e.message}`);
    }
  }
  return { ...DEFAULTS, ...raw, areas: { ...DEFAULTS.areas, ...(raw.areas || {}) }, file };
}
