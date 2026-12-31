# Controls Satisfactory for test routines. Never kills the game.
# Usage: powershell -File scripts\game.ps1 <status|launch|pause|resume|close> [-DryRun] [-Save <name>] [-Solo] [-Port 8091]
#   status  prints closed | menu-or-loading | running | paused (reads Satiscope /api/status, never FRM)
#   launch  starts the game via Steam and auto-loads the newest save (refuses if the game runs)
#           -Solo starts it without hosting a session, so the menu really pauses the game
#   pause / resume  presses Esc in the game window, only if the state needs it
#   close   asks the game window to close (like clicking X); refuses to do anything else
param(
  [Parameter(Mandatory = $true, Position = 0)][ValidateSet('status', 'launch', 'pause', 'resume', 'close')][string]$Action,
  [switch]$DryRun,
  [string]$Save,
  [switch]$Solo,
  [int]$Port = 8091
)
$ErrorActionPreference = 'Stop'
$proc = Get-Process -Name 'FactoryGameSteam-Win64-Shipping', 'FactoryGameEGS-Win64-Shipping' -ErrorAction SilentlyContinue | Select-Object -First 1

function Get-State {
  if (-not $proc) { return 'closed' }
  try {
    $s = Invoke-RestMethod "http://127.0.0.1:$Port/api/status" -TimeoutSec 5
    if ($s.online -and $s.health) { if ($s.health.paused) { return 'paused' } else { return 'running' } }
  } catch { }
  return 'menu-or-loading'
}

function Say($m) { if ($DryRun) { Write-Output "[dry run] $m" } else { Write-Output $m } }

function Send-Esc {
  Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);'
  # A background process may not take the foreground until it has sent a key: tap Alt first.
  [W.U]::keybd_event(0x12, 0, 0, [System.UIntPtr]::Zero)
  [W.U]::keybd_event(0x12, 0, 2, [System.UIntPtr]::Zero)
  [void][W.U]::SetForegroundWindow($proc.MainWindowHandle)
  Start-Sleep -Milliseconds 400
  if ([W.U]::GetForegroundWindow() -ne $proc.MainWindowHandle) { throw 'Could not bring the game to the front: no key sent.' }
  [W.U]::keybd_event(0x1B, 1, 0, [System.UIntPtr]::Zero)
  Start-Sleep -Milliseconds 150
  [W.U]::keybd_event(0x1B, 1, 2, [System.UIntPtr]::Zero)
}

$state = Get-State
switch ($Action) {
  'status' { Write-Output $state }
  'launch' {
    if ($state -ne 'closed') { throw "Game is already running ($state). Not launching." }
    if (-not $Save) {
      $dir = Join-Path $env:LOCALAPPDATA 'FactoryGame\Saved\SaveGames'
      $f = Get-ChildItem $dir -Recurse -Filter *.sav | Where-Object { $_.Name -notlike 'ServerManager*' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
      if (-not $f) { throw "No .sav found in $dir" }
      $Save = $f.BaseName
    }
    $map = '/Game/FactoryGame/Map/GameLevel01/Persistent_Level.Persistent_Level'
    $ini = "-ini:Engine:[/Script/EngineSettings.GameMapsSettings]:GameDefaultMap=$map,[/Script/EngineSettings.GameMapsSettings]:LocalMapOptions=?skipOnboarding$(if (-not $Solo) { '?listen' })?loadgame=$Save"
    $steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam').SteamExe
    Say "Launching with save '$Save'"
    if (-not $DryRun) { Start-Process $steam -ArgumentList '-applaunch', '526870', $ini }
  }
  'pause' {
    if ($state -ne 'running') { Write-Output "Not pausing: state is $state"; break }
    Say 'Sending Esc to pause'
    if (-not $DryRun) { Send-Esc }
  }
  'resume' {
    if ($state -ne 'paused') { Write-Output "Not resuming: state is $state"; break }
    Say 'Sending Esc to resume'
    if (-not $DryRun) { Send-Esc }
  }
  'close' {
    if (-not $proc) { Write-Output 'Already closed'; break }
    Say 'Asking the game window to close'
    if (-not $DryRun) { [void]$proc.CloseMainWindow() }
  }
}
