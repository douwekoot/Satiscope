// Adds/removes "Factory Map" shortcuts on the Desktop and in the Start menu (so Start search finds it), for the
// current user. They open the built app in dist/win-unpacked (starts at once; the portable exe unpacks ~20 s first).
// npm run app:shortcuts            (after npm run app:build)
// npm run app:shortcuts -- remove
import { existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.join(ROOT, 'dist', 'win-unpacked', 'Factory Map.exe');
const NAME = 'Factory Map.lnk';

// Ask Windows for the folders (Desktop may be redirected, e.g. to OneDrive).
const ps = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();
const desktop = ps("[Environment]::GetFolderPath('Desktop')");
const programs = ps("[Environment]::GetFolderPath('Programs')"); // Start menu > Programs, indexed by Start search
const targets = [path.join(desktop, NAME), path.join(programs, NAME)];

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`; // PowerShell single-quoted literal

if (process.argv[2] === 'remove') {
  for (const t of targets) {
    rmSync(t, { force: true });
    console.log(`Removed: ${t}`);
  }
} else {
  if (!existsSync(exe)) {
    console.error(`Not built yet: ${exe}\nRun npm run app:build first.`);
    process.exit(1);
  }
  const script = [
    '$sh = New-Object -ComObject WScript.Shell',
    ...targets.map((t) => [
      `$l = $sh.CreateShortcut(${lit(t)})`,
      `$l.TargetPath = ${lit(exe)}`,
      `$l.WorkingDirectory = ${lit(path.dirname(exe))}`,
      `$l.IconLocation = ${lit(`${exe},0`)}`,
      "$l.Description = 'Satisfactory factory map and companion'",
      '$l.Save()',
    ].join('; ')),
  ].join('; ');
  ps(script);
  for (const t of targets) console.log(`Created: ${t}`);
}
