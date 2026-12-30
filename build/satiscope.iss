; Satiscope installer (Inno Setup 6.7 or later). Build with `npm run app:installer` (scripts/build-installer.js passes
; AppVersion, AppVersionNumeric and SourceDir). The source is the unpacked Electron app in dist/win-unpacked.
; - Per user: no administrator rights, installs to %LOCALAPPDATA%\Programs\Satiscope.
; - The screens are our own (build/installer/wizard.iss, docs/installer.md): desktop app or browser, start with the game,
;   shortcuts and folder; the FRM mod (with Satisfactory Mod Manager if needed), FRM's web server autostart and the
;   firewall rule; the world name and the two ports. Inno remembers the choices for the next install or update. The world
;   map is always downloaded.
; - After the files are copied, scripts/setup.js runs through Satiscope.exe as Node and applies the choices.
; - Silent install or update (/VERYSILENT): no pages; the remembered choices apply. /World=, /FrmPort= and /Port=
;   override the remembered text fields.
; - Start with the game = a Startup shortcut to "Satiscope.exe --watch" (the autostart watcher), also started at once.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppVersionNumeric
  #define AppVersionNumeric "0.0.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\dist\win-unpacked"
#endif
#ifndef OutputDir
  #define OutputDir "..\dist"
#endif

#ifndef AppGuid
  #define AppGuid "B3C1E2A4-7D5F-4E0B-9A6C-5A71C0F3D2E8"
#endif
#define AppKey "{" + AppGuid + "}"
#ifndef OutputBase
  #define OutputBase "Satiscope-Setup-" + AppVersion
#endif

[Setup]
AppId={{{#AppGuid}}
AppName=Satiscope
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersionNumeric}
; SignPath checks that every signed file carries the same product name and version.
VersionInfoProductName=Satiscope
VersionInfoProductVersion={#AppVersionNumeric}
VersionInfoProductTextVersion={#AppVersionNumeric}
; Signed release builds only: Inno puts the uninstaller in SignDir for signing and takes the signed copy from there.
#ifdef SignDir
SignedUninstaller=yes
SignedUninstallerDir={#SignDir}
#endif
AppPublisher=Satiscope
DefaultDirName={autopf}\Satiscope
DefaultGroupName=Satiscope
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
UninstallDisplayIcon={app}\Satiscope.exe
; Tells Explorer at the end of setup to refresh its icon cache, so an update shows the new icon on the exe, shortcuts and taskbar.
ChangesAssociations=yes
SetupIconFile=..\electron\icon.ico
OutputDir={#OutputDir}
OutputBaseFilename={#OutputBase}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern dark hidebevels
; The uninstaller's corner picture; the installer covers it.
WizardSmallImageFile=installer\img\logo.png
; The first screen always shows the folder, also for an update.
DisableDirPage=no
DisableReadyPage=yes
; Setup stops Satiscope itself (StopSatiscope below). Restart Manager's forced close failed on hidden Electron processes in a
; silent update ("Some applications could not be shut down"), which cancelled the install and left no app running.
CloseApplications=no
RestartApplications=no
ArchitecturesInstallIn64BitMode=x64compatible
ArchitecturesAllowed=x64compatible

[Tasks]
Name: "app"; Description: "Desktop app (untick to open the map in your web browser)"
Name: "autostart"; Description: "Start automatically when you load a world in Satisfactory"
Name: "startmenu"; Description: "Start menu shortcut"
Name: "desktopicon"; Description: "Desktop shortcut"
Name: "frm"; Description: "Install the Ficsit Remote Monitoring mod if it's missing (via Satisfactory Mod Manager)"; GroupDescription: "Game setup:"
Name: "frmautostart"; Description: "Turn on FRM's web server when a world loads (FRM autostart)"; GroupDescription: "Game setup:"
Name: "firewall"; Description: "Block FRM's port from your network (asks for administrator permission)"; GroupDescription: "Game setup:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[InstallDelete]
; A shortcut you switched off this time goes away. Not in an update from inside the app, which asks nothing.
Type: files; Name: "{userprograms}\Satiscope.lnk"; Tasks: not startmenu; Check: not Relaunch
Type: files; Name: "{userdesktop}\Satiscope.lnk"; Tasks: not desktopicon; Check: not Relaunch
Type: files; Name: "{userstartup}\Satiscope.lnk"; Tasks: not autostart; Check: not Relaunch

[Icons]
Name: "{userprograms}\Satiscope"; Filename: "{app}\Satiscope.exe"; Tasks: startmenu; IconFilename: "{app}\Satiscope.exe"; AppUserModelID: "local.satiscope"
Name: "{userdesktop}\Satiscope"; Filename: "{app}\Satiscope.exe"; Tasks: desktopicon; IconFilename: "{app}\Satiscope.exe"; AppUserModelID: "local.satiscope"
Name: "{userstartup}\Satiscope"; Filename: "{app}\Satiscope.exe"; Parameters: "--watch"; Tasks: autostart; IconFilename: "{app}\Satiscope.exe"; AppUserModelID: "local.satiscope"

[Registry]
; The taskbar button and its jump list take their name and icon from the app's AppUserModelID (set in electron/main.cjs).
; IconUri must be an image file (png or ico), not the exe: Windows shows a blank icon for an exe there.
Root: HKCU; Subkey: "Software\Classes\AppUserModelId\local.satiscope"; ValueType: string; ValueName: "DisplayName"; ValueData: "Satiscope"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\AppUserModelId\local.satiscope"; ValueType: string; ValueName: "IconUri"; ValueData: "{app}\resources\app\electron\icon.png"; Flags: uninsdeletekey
; "Open in app" on a friend's page: satiscope:// links start the app with the link as its only argument. The "--" keeps
; a made-up link from being read as an option. electron/friendlink.cjs checks what arrives.
Root: HKCU; Subkey: "Software\Classes\satiscope"; ValueType: string; ValueName: ""; ValueData: "URL:Satiscope"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\satiscope"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\satiscope\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\Satiscope.exe"" -- ""%1"""; Flags: uninsdeletekey

[Run]
Filename: "{app}\Satiscope.exe"; Parameters: "--watch"; Tasks: autostart; Flags: nowait runhidden
Filename: "{app}\Satiscope.exe"; Description: "Open Satiscope"; Flags: nowait postinstall skipifsilent
; Update from inside the app (src/updater.js runs the setup silently with /relaunch=1): start the app again.
Filename: "{app}\Satiscope.exe"; Parameters: "--updated"; Flags: nowait; Check: Relaunch

[Code]
const
  KeyWorld = 'World';
  KeyFrmPort = 'FrmPort';
  KeyPort = 'Port';

var
  TextPage: TInputQueryWizardPage;

function SetEnvironmentVariableW(Name, Value: String): Boolean;
  external 'SetEnvironmentVariableW@kernel32.dll stdcall';

function Relaunch: Boolean;
begin
  Result := ExpandConstant('{param:relaunch|0}') = '1';
end;

function SkipSetup: Boolean;
begin
  { An update keeps the settings file as it is; /nosetup=1 is for tests. }
  Result := Relaunch or (ExpandConstant('{param:nosetup|0}') = '1');
end;

function RememberedOr(const Key, Default: String): String;
begin
  Result := GetPreviousData(Key, Default);
end;

function ParamOr(const Name, Fallback: String): String;
begin
  Result := ExpandConstant('{param:' + Name + '|' + Fallback + '}');
end;

{ Silent update from inside the app: the running app, its companion and the autostart watcher are console-less or
  hidden Electron processes that Restart Manager cannot shut down ("Setup was unable to close all applications",
  exit code 5). Stop the Satiscope.exe processes that run from the installed folder (and only those; no /T, which
  would also kill this Setup, a child of the companion). A manual (wizard) run asks the user instead. }
function InstalledAppDir: String;
var
  S: String;
begin
  Result := '';
  if RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#AppKey}_is1',
    'Inno Setup: App Path', S) then
    Result := RemoveBackslashUnlessRoot(S);
end;

{ A killed process can hold its exe a moment longer (and so can a virus scan): wait until Satiscope.exe can be renamed,
  up to 15 s, so replacing it does not fail with "DeleteFile failed; code 5". }
procedure WaitForExeUnlocked(const Exe: String);
var
  I: Integer;
  Tmp: String;
begin
  if not FileExists(Exe) then Exit;
  Tmp := Exe + '.chk';
  for I := 1 to 30 do
  begin
    if RenameFile(Exe, Tmp) then
    begin
      RenameFile(Tmp, Exe);
      Exit;
    end;
    Sleep(500);
  end;
end;

{ A folder as a single-quoted PowerShell string. PowerShell also ends one at the typographic quotes. }
function PsQuoted(const S: String): String;
var
  I: Integer;
begin
  Result := '';
  for I := 1 to Length(S) do
  begin
    Result := Result + S[I];
    if (S[I] = #39) or (S[I] = #$2018) or (S[I] = #$2019) or (S[I] = #$201A) or (S[I] = #$201B) then
      Result := Result + S[I];
  end;
  Result := #39 + Result + #39;
end;

{ Stops every Satiscope.exe that runs from the given folder: the app window, the companion, the autostart watcher
  and Electron's helper processes. Ending the app from the taskbar leaves the watcher and companion running, and an
  update over running files then keeps the old version alive. It repeats until none is left (something may start
  another one), and does not use /T, which would also kill this Setup when the companion started it. A tunnel the
  companion started goes too, since a stopped companion cannot close it. The folder is compared as plain text and the
  names are fixed, so nothing else can match, least of all the game. }
procedure StopSatiscopeIn(const Dir: String);
var
  ResultCode, I: Integer;
begin
  if Dir = '' then Exit;
  for I := 1 to 10 do
  begin
    { Setup is a 32-bit program: the plain system folder gives the 32-bit PowerShell, which cannot read the path of a 64-bit
      process (Get-Process .Path comes back empty), so nothing matched and nothing was stopped. The sysnative folder
      is the 64-bit one. }
    Exec(ExpandConstant('{sysnative}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -NonInteractive -Command "$dir = ' + PsQuoted(AddBackslash(Dir)) + '; $all = @(Get-CimInstance Win32_Process); ' +
      '$mine = @($all | Where-Object { ($_.Name -eq ''Satiscope.exe'' -or $_.Name -eq ''BuildingExport.exe'') -and $_.ExecutablePath -and ' +
      '$_.ExecutablePath.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) }); ' +
      '$ids = @($mine | ForEach-Object { $_.ProcessId }); ' +
      '$tunnels = @($all | Where-Object { $_.Name -eq ''cloudflared.exe'' -and $ids -contains $_.ParentProcessId }); ' +
      '@($mine) + @($tunnels) | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; exit $mine.Count"',
      '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    if ResultCode = 0 then Break;
    Sleep(400);
  end;
  WaitForExeUnlocked(AddBackslash(Dir) + 'Satiscope.exe');
end;

procedure StopSatiscope;
begin
  StopSatiscopeIn(InstalledAppDir);
end;

{ Without Satiscope nothing takes its mod out after a game update, and the game would then not start. }
procedure RemoveGameMod;
var
  ResultCode: Integer;
  Done: Boolean;
begin
  SetEnvironmentVariableW('ELECTRON_RUN_AS_NODE', '1');
  Done := Exec(ExpandConstant('{app}\Satiscope.exe'), '"' + ExpandConstant('{app}\resources\app\src\modinstall.js') + '" --remove',
    ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
  SetEnvironmentVariableW('ELECTRON_RUN_AS_NODE', '');
  if not Done then
    SuppressibleMsgBox('Satiscope couldn''t remove its mod from the game. Delete the SatiscopeLink folder in Satisfactory''s FactoryGame\Mods folder.',
      mbError, MB_OK, IDOK);
end;

{ Uninstalling: a running app or watcher would keep its files in place and start again. After the confirmation. }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep <> usUninstall then Exit;
  StopSatiscopeIn(ExpandConstant('{app}'));
  RemoveGameMod;
end;

function InitializeSetup: Boolean;
begin
  Result := True;
  if WizardSilent then StopSatiscope;
end;

var
  InstallDone: Boolean;

function ValidPort(const S: String): Boolean;
var
  N: Integer;
begin
  N := StrToIntDef(S, 0);
  Result := (N >= 1) and (N <= 65535);
end;

#include "installer\wizard.iss"

[Code]
{ Another folder than last time: take the old copy away first, or its files would stay behind for good. Your settings
  and history live elsewhere, so they stay. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Old, Uninstaller: String;
  I, ResultCode: Integer;
begin
  Result := '';
  Old := InstalledAppDir;
  if (Old = '') or (CompareText(Old, ExpandConstant('{app}')) = 0) then Exit;
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#AppKey}_is1',
    'UninstallString', Uninstaller) then Exit;
  Uninstaller := RemoveQuotes(Uninstaller);
  if not FileExists(Uninstaller) then Exit;
  StopSatiscope;
  Exec(Uninstaller, '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  { It goes on from a copy of itself, and removes its own file last. }
  for I := 1 to 120 do
  begin
    if not FileExists(Uninstaller) then Exit;
    Sleep(500);
  end;
  PrepareError := 'The Satiscope in ' + Old + ' couldn''t be removed. Uninstall it in Windows Settings, or install in the same folder.';
  Result := PrepareError;
end;

{ An update that could not finish (cancelled, rolled back) must not leave you without the app: start what is installed. }
procedure DeinitializeSetup;
var
  ResultCode: Integer;
begin
  if not WizardSilent then
  begin
    StopTimer;
    LoadFonts(False);
  end;
  if Relaunch and (not InstallDone) and FileExists(ExpandConstant('{app}\Satiscope.exe')) then
    Exec(ExpandConstant('{app}\Satiscope.exe'), '--updated', '', SW_SHOWNORMAL, ewNoWait, ResultCode);
end;

procedure InitializeWizard;
begin
  TextPage := CreateInputQueryPage(wpSelectTasks, 'Satiscope settings',
    'Which world, and which ports?',
    'Leave the world empty to start for any world. You can run this installer again to change these.');
  TextPage.Add('Only start for world (empty = any):', False);
  TextPage.Add('FRM port:', False);
  TextPage.Add('Map port:', False);
  TextPage.Values[0] := ParamOr('World', RememberedOr(KeyWorld, ''));
  TextPage.Values[1] := ParamOr('FrmPort', RememberedOr(KeyFrmPort, '8080'));
  TextPage.Values[2] := ParamOr('Port', RememberedOr(KeyPort, '8091'));
  if not WizardSilent then BuildScreens;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if not WizardSilent then ShowScreenFor(CurPageID);
end;

{ Nothing has happened before the files are copied, so leaving needs no question. }
procedure CancelButtonClick(CurPageID: Integer; var Cancel, Confirm: Boolean);
begin
  if CurPageID <> wpInstalling then Confirm := False;
  { Escape closes the open world list first. }
  if (WorldMenu <> nil) and WorldMenu.Visible then
  begin
    CloseWorlds;
    Cancel := False;
  end;
end;

procedure CurInstallProgressChanged(CurProgress, MaxProgress: Integer);
begin
  if (not WizardSilent) and (MaxProgress > 0) then SetProgress(Round(FilesShare * (1.0 * CurProgress / MaxProgress)));
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = TextPage.ID) and not WizardSilent then Result := PortsFine;
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, KeyWorld, TextPage.Values[0]);
  SetPreviousData(PreviousDataKey, KeyFrmPort, TextPage.Values[1]);
  SetPreviousData(PreviousDataKey, KeyPort, TextPage.Values[2]);
end;

function SetupArgs: String;
begin
  if WizardIsTaskSelected('app') then Result := '--app 1' else Result := '--app 0';
  Result := Result + ' --frm-port ' + TextPage.Values[1] + ' --port ' + TextPage.Values[2] + ' --map --progress';
  { An empty environment variable doesn't reach the script, so say here that the world was left empty. }
  if TextPage.Values[0] = '' then Result := Result + ' --world ""';
  if WizardIsTaskSelected('frm') then Result := Result + ' --frm';
  if WizardIsTaskSelected('frmautostart') then Result := Result + ' --frm-autostart';
  if WizardIsTaskSelected('firewall') then Result := Result + ' --firewall';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
begin
  if CurStep = ssInstall then StopSatiscope;
  if CurStep = ssDone then InstallDone := True;
  if (CurStep = ssPostInstall) and (not SkipSetup) then
  begin
    if not WizardSilent then StartSetupSteps;
    { Satiscope.exe runs scripts/setup.js as plain Node; the world name goes through the environment, so quotes in
      it can't break the command line. The step reports its own failures and never fails the install. }
    SetEnvironmentVariableW('ELECTRON_RUN_AS_NODE', '1');
    SetEnvironmentVariableW('SATISCOPE_SETUP_WORLD', TextPage.Values[0]);
    try
      ExecAndLogOutput(ExpandConstant('{app}\Satiscope.exe'),
        '"' + ExpandConstant('{app}\resources\app\scripts\setup.js') + '" ' + SetupArgs,
        ExpandConstant('{app}'), SW_SHOWNORMAL, ewWaitUntilTerminated, ResultCode, @SetupLine);
    except
      Log(GetExceptionMessage);
    end;
    SetEnvironmentVariableW('ELECTRON_RUN_AS_NODE', '');
    SetEnvironmentVariableW('SATISCOPE_SETUP_WORLD', '');
  end;
end;
