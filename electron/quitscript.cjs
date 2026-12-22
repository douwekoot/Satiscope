// The PowerShell command behind "Quit Satiscope completely": stops this install's processes and nothing else.
// Paths are compared as plain text (no wildcards), so a folder name with [ ] or a missing separator cannot widen the match.
const path = require('node:path').win32;

const SOURCES = ['src\\index.js', 'src\\autostart.js', 'src\\plugins\\child.js'];

// A single-quoted PowerShell string. PowerShell also ends one at the typographic quotes.
const quote = (v) => `'${String(v).replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;
const withSlash = (dir) => (dir.endsWith('\\') ? dir : `${dir}\\`);

/** @param exe this app's program; @param root the folder that holds src\ */
function quitCommand({exe, root}) {
    const dir = withSlash(path.dirname(exe));
    const files = SOURCES.map((f) => quote(withSlash(root) + f)).join(', ');
    return [
        'Start-Sleep -Milliseconds 300',
        `$dir = ${quote(dir)}`,
        `$files = @(${files})`,
        '$ci = [StringComparison]::OrdinalIgnoreCase',
        '$all = @(Get-CimInstance Win32_Process)',
        // Everything started from the app's own folder, and node or electron running one of this folder's entry files.
        '$mine = @($all | Where-Object { $p = $_; $p.ProcessId -ne $PID -and (' +
            '($p.ExecutablePath -and $p.ExecutablePath.StartsWith($dir, $ci)) -or ' +
            "($p.CommandLine -and $p.Name -match '^(node|electron|Satiscope)\\.exe$' -and " +
            '@($files | Where-Object { $p.CommandLine.IndexOf($_, $ci) -ge 0 }).Count -gt 0)) })',
        '$ids = @($mine | ForEach-Object { $_.ProcessId })',
        // A stopped companion cannot close its own tunnel, so that goes too.
        "$tunnels = @($all | Where-Object { $_.Name -eq 'cloudflared.exe' -and $ids -contains $_.ParentProcessId })",
        '@($mine) + @($tunnels) | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
    ].join('; ');
}

module.exports = {quitCommand};
