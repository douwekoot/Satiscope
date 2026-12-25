# Clicks through the installer the way a person does and takes a picture of every screen. The release workflow runs it
# on a throwaway Windows machine. It really installs, so don't run it on your own PC.
#   powershell -File scripts/try-installer.ps1 -Setup <installer> -Shots <folder>
param([Parameter(Mandatory)] [string]$Setup, [Parameter(Mandatory)] [string]$Shots)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Win {
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, IntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(long point);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out Rect r, int size);
}
'@
[Win]::SetProcessDPIAware() | Out-Null
New-Item -ItemType Directory -Force $Shots | Out-Null
$A = [System.Windows.Automation.AutomationElement]
$Tree = [System.Windows.Automation.TreeScope]
$All = [System.Windows.Automation.Condition]::TrueCondition

function Window {
  foreach ($i in 1..60) {
    foreach ($w in $A::RootElement.FindAll($Tree::Children, $All)) {
      if ($w.Current.Name -eq 'Satiscope Setup' -and $w.Current.BoundingRectangle.Width -gt 400) { return $w }
    }
    Start-Sleep -Milliseconds 500
  }
  Shot 'no-window' $null
  throw 'The installer window did not appear'
}

# The controls a person sees now. Inno's own pages lie hidden under our screens.
function Visible { $script:win.FindAll($Tree::Descendants, $All) | Where-Object { -not $_.Current.IsOffscreen } }

function Shot($name, $w) {
  $r = New-Object Win+Rect
  if ($w) { [Win]::DwmGetWindowAttribute([IntPtr]$w.Current.NativeWindowHandle, 9, [ref]$r, 16) | Out-Null }
  else { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $r.Right = $b.Width; $r.Bottom = $b.Height }
  $bmp = New-Object System.Drawing.Bitmap ($r.Right - $r.Left), ($r.Bottom - $r.Top)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size)
  $bmp.Save("$Shots\$name.png")
  $g.Dispose(); $bmp.Dispose()
}

# What a screen reader finds on this screen.
function List {
  Visible | ForEach-Object { Write-Host "$($_.Current.ControlType.ProgrammaticName -replace '^ControlType.') '$($_.Current.Name)' $($_.Current.ClassName) focus=$($_.Current.IsKeyboardFocusable)" }
}

function WaitText($text, $seconds) {
  foreach ($i in 1..($seconds * 4)) {
    if (Visible | Where-Object { $_.Current.Name -like $text }) { return }
    Start-Sleep -Milliseconds 250
  }
  Shot 'stuck' $null
  List
  throw "'$text' did not appear"
}

# Clicks with the mouse, on what stands under that name on the screen.
function Press($name) {
  $b = Visible | Where-Object { $_.Current.Name -eq $name } | Select-Object -First 1
  if (-not $b) { Shot 'stuck' $null; List; throw "No button '$name'" }
  $r = $b.Current.BoundingRectangle
  [Win]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) | Out-Null
  Start-Sleep -Milliseconds 150
  [Win]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero)
  [Win]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero)
}

# A save with only a header, so the world list has something to show.
function FakeSave($file, $world) {
  $dir = "$env:LOCALAPPDATA\FactoryGame\Saved\SaveGames\1"
  New-Item -ItemType Directory -Force $dir | Out-Null
  $w = New-Object System.IO.BinaryWriter ([System.IO.File]::Create("$dir\$file.sav"))
  foreach ($n in 14, 52, 1) { $w.Write([int]$n) }
  foreach ($s in $file, 'Persistent_Level', '', $world) {
    if ($s -match '[^\x00-\xff]') { $w.Write([int](-$s.Length - 1)); $w.Write([System.Text.Encoding]::Unicode.GetBytes("$s`0")) }
    else { $w.Write([int]($s.Length + 1)); $w.Write([System.Text.Encoding]::GetEncoding(28591).GetBytes("$s`0")) }
  }
  $w.Write((New-Object byte[] 64))
  $w.Close()
}
$omega = [string][char]0x03A9 + ' world'
FakeSave 'one' 'First world'
FakeSave 'two' $omega

# A game folder and a stand-in for Satisfactory Mod Manager: a window with its title that opens through its link.
$game = "${env:ProgramFiles(x86)}\Steam\steamapps\common\Satisfactory"
New-Item -ItemType Directory -Force "$game\FactoryGame" | Out-Null
Set-Content "${env:ProgramFiles(x86)}\Steam\steamapps\appmanifest_526870.acf" '"AppState" { "installdir" "Satisfactory" }'
$fake = "$env:TEMP\fake-mod-manager.ps1"
Set-Content $fake @'
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.Form
$f.Text = 'SatisfactoryModManager'; $f.StartPosition = 'CenterScreen'; $f.Width = 700; $f.Height = 500
$f.Add_Shown({ $f.TopMost = $true; $f.TopMost = $false; $f.Activate() })
$f.ShowDialog()
'@
$key = 'HKCU:\Software\Classes\smmanager'
New-Item "$key\shell\open\command" -Force | Out-Null
Set-ItemProperty $key 'URL Protocol' ''
Set-ItemProperty "$key\shell\open\command" '(default)' "powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$fake`" `"%1`""

$p = Start-Process $Setup -PassThru -ArgumentList '/NORESTART', "/LOG=$Shots\setup.log"
$win = Window
[Win]::SetForegroundWindow([IntPtr]$win.Current.NativeWindowHandle) | Out-Null
WaitText 'Choose how Satiscope opens' 20
Start-Sleep 1
Shot '1-opens' $win
List
Press 'Next'
WaitText 'Connect Satiscope to the game' 10
Start-Sleep 1
Shot '2-game' $win
Press 'Next'
WaitText 'Choose your world' 10
Start-Sleep 1
Shot '3-world' $win
Press 'Start with: Any world'
Start-Sleep 1
Shot '3-world-list' $win
Press $omega
Start-Sleep 1
Shot '3-world-chosen' $win
Press 'Install'
WaitText 'Installing Satiscope' 20
$shot = 0
foreach ($i in 1..600) {
  if (Visible | Where-Object { $_.Current.Name -like 'Satiscope is installed*' }) { break }
  if ($i % 8 -eq 0 -and $shot -lt 12) { $shot++; Shot ('4-installing-{0:00}' -f $shot) $win }
  Start-Sleep -Milliseconds 500
}
WaitText 'Satiscope is installed*' 5
Start-Sleep 1
# The Mod Manager must have opened, behind the installer.
$opened = $false
foreach ($i in 1..60) {
  $opened = [bool]($A::RootElement.FindAll($Tree::Children, $All) | Where-Object { $_.Current.Name -eq 'SatisfactoryModManager' })
  if ($opened) { break }
  Start-Sleep -Milliseconds 500
}
Start-Sleep 2
Shot '5-desktop' $null
Shot '5-done' $win
List
if (-not $opened) { throw 'The Mod Manager stand-in did not open' }
$r = $win.Current.BoundingRectangle
$point = ([long][int]($r.Y + $r.Height / 2) -shl 32) -bor [long][int]($r.X + $r.Width / 2)
if ([Win]::GetAncestor([Win]::WindowFromPoint($point), 2) -ne [IntPtr]$win.Current.NativeWindowHandle) { throw 'The installer is not in front of the Mod Manager' }
WaitText '*FRM*yet' 5
New-Item -ItemType Directory -Force "$game\FactoryGame\Mods\FicsitRemoteMonitoring" | Out-Null
WaitText 'Ficsit Remote Monitoring is installed' 10
Start-Sleep 1
Shot '6-mod-added' $win
Press 'Close'
if (-not $p.WaitForExit(30000)) { Shot 'stuck' $null; throw 'The installer did not close' }
if ($p.ExitCode -ne 0) { throw "Setup stopped with code $($p.ExitCode)" }
if (-not (Test-Path "$env:LOCALAPPDATA\Programs\Satiscope\Satiscope.exe")) { throw 'Satiscope is not installed' }
if (-not (Test-Path "$env:APPDATA\Satiscope\config.json")) { throw 'The settings were not saved' }
$world = (Get-Content "$env:APPDATA\Satiscope\config.json" -Raw -Encoding UTF8 | ConvertFrom-Json).world
if ($world -ne $omega) { throw "The settings hold the world '$world'" }
