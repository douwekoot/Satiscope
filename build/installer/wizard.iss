[Files]
; The installer's own screens (docs/installer.md). Inno Setup keeps doing the work: its pages are still there under a
; panel per screen, and the buttons here press Inno's own buttons. A silent install or update builds none of this.
;   Inno page        screen
;   wpSelectDir      how Satiscope opens, shortcuts, install folder
;   wpSelectTasks    FRM, its web server and its port
;   TextPage         world and ports
;   wpInstalling     progress (files, then the steps of scripts/setup.js)
;   wpFinished       done, with what is left to do or missing
;   wpPreparing      Installing, or the reason when Setup can't start
; Sizes are in pixels at 100% and go through Px. Colours are BGR ($BBGGRR) copies of web/src/theme.js.

Source: "installer\img\*.png"; Flags: dontcopy
Source: "installer\fonts\*.ttf"; Flags: dontcopy

[Code]
const
  clGround = $1C1A1A;
  clSurface = $232020;
  clLine = $706B6B;
  clBorder = $343030;
  clText = $F5F5F5;
  clText2 = $D4D4D4;
  clText3 = $A3A3A3;
  clInk = $1D1D1D;
  clOrange = $006FFF;
  clTealLit = $A38E3A;

  FontText = 'Satiscope Text';
  FontMedium = 'Satiscope Medium';
  FontTitle = 'Satiscope Title';

  WindowW = 1000;
  WindowH = 588;
  MarginX = 40;
  ColumnW = 424;
  FooterY = 519;

  { Share of the progress bar for copying the files; the setup steps share the rest. }
  FilesShare = 70;

  { Rows of the open world list that fit above the buttons. }
  WorldRowsMax = 10;

  { The place of the drawing on every screen. }
  ArtX = 484;
  ArtY = 56;
  { Milliseconds. }
  SlideTime = 240;
  MergeTime = 320;
  TurnTime = 1300;
  TickTime = 30;

  ModManagerWindow = 'SatisfactoryModManager';

type
  TTick = record
    Task: String;
    Caption: String;
    Ticked: Boolean;
    Box: TBitmapButton;
    Text: TNewStaticText;
  end;
  TStep = record
    Id: String;
    Icon: TBitmapImage;
    Text: TNewStaticText;
  end;
  TNote = record
    Kind: String;
    Title: String;
    Detail: String;
    { Only for a mod that waits in the Mod Manager: the link that opens it there, and the folders it can land in. }
    Link: String;
    Folders: TArrayOfString;
  end;
  { A moving piece of a drawing: its frames in one picture, and its place in the drawing. }
  TMotion = record
    Frames: TBitmapImage;
    X, Y, W, H, Count: Integer;
  end;

var
  Zoom: Extended;
  Screens: array of TPanel;
  ScreenOpen, ScreenGame, ScreenWorld, ScreenInstall, ScreenDone, ScreenError: TPanel;
  FirstControl: array of TWinControl;
  Ticks: array of TTick;
  Steps: array of TStep;
  Notes: array of TNote;
  OwnWindow, OwnBrowser: TBitmapButton;
  OwnWindowText, OwnBrowserText: TNewStaticText;
  InWindow: Boolean;
  ArtOpen, ArtGame: TBitmapImage;
  FolderEdit, FrmPortEdit, PortEdit: TNewEdit;
  Worlds: TStringList;
  WorldChosen, WorldPage: Integer;
  WorldBox: TBitmapButton;
  WorldMenu: TPanel;
  WorldRows: array of TBitmapButton;
  FrmPortBorder, PortBorder: TPanel;
  FrmPortError, PortError: TNewStaticText;
  FrmPortIcon, PortIcon: TBitmapImage;
  ProgressFill: TPanel;
  ProgressText, ErrorText: TNewStaticText;
  PrepareError: String;
  CancelBox: TBitmapButton;
  CancelText: TNewStaticText;
  InnoNext: TNotifyEvent;
  { All screens stand on this strip. Sliding moves the strip, so the two screens move as one. }
  Strip, Current: TPanel;
  ArtWorld: TBitmapImage;
  Moving: Boolean;
  Merge, Belt, GameView, MapView: TMotion;
  Timer: Longword;
  LastLook, WatchStart, RaisedAt: Integer;

function AddFontResourceExW(Name: String; Flags: Cardinal; Reserved: Integer): Integer;
  external 'AddFontResourceExW@gdi32.dll stdcall setuponly';
function RemoveFontResourceExW(Name: String; Flags: Cardinal; Reserved: Integer): Integer;
  external 'RemoveFontResourceExW@gdi32.dll stdcall setuponly delayload';
function GetSystemMetrics(Index: Integer): Integer;
  external 'GetSystemMetrics@user32.dll stdcall setuponly';
function GetDC(Wnd: HWND): Integer;
  external 'GetDC@user32.dll stdcall setuponly';
function ReleaseDC(Wnd: HWND; DC: Integer): Integer;
  external 'ReleaseDC@user32.dll stdcall setuponly';
function GetDeviceCaps(DC, Index: Integer): Integer;
  external 'GetDeviceCaps@gdi32.dll stdcall setuponly';
procedure CopyWide(Dest: String; const Source: AnsiString; Size: Cardinal);
  external 'RtlMoveMemory@kernel32.dll stdcall setuponly';
function DwmSetWindowAttribute(Wnd: HWND; Attribute: Integer; var Value: Integer; Size: Integer): Integer;
  external 'DwmSetWindowAttribute@dwmapi.dll stdcall setuponly delayload';

function SystemParametersInfoW(Action, Param: Cardinal; var Value: Integer; Flags: Cardinal): Integer;
  external 'SystemParametersInfoW@user32.dll stdcall setuponly';
function RedrawWindow(Wnd: HWND; Rect, Region: Integer; Flags: Cardinal): Integer;
  external 'RedrawWindow@user32.dll stdcall setuponly';
function SetStretchBltMode(DC, Mode: Integer): Integer;
  external 'SetStretchBltMode@gdi32.dll stdcall setuponly';
function StretchBlt(DC, X, Y, W, H, Source, SX, SY, SW, SH: Integer; Mode: Cardinal): Integer;
  external 'StretchBlt@gdi32.dll stdcall setuponly';
function SetTimer(Wnd: HWND; Id, Elapse, Callback: Longword): Longword;
  external 'SetTimer@user32.dll stdcall setuponly';
function KillTimer(Wnd: HWND; Id: Longword): Integer;
  external 'KillTimer@user32.dll stdcall setuponly delayload';
function GetTickCount: Integer;
  external 'GetTickCount@kernel32.dll stdcall setuponly';
function GetWindow(Wnd: HWND; Command: Cardinal): HWND;
  external 'GetWindow@user32.dll stdcall setuponly';
function IsWindowVisible(Wnd: HWND): Integer;
  external 'IsWindowVisible@user32.dll stdcall setuponly';
function SetForegroundWindow(Wnd: HWND): Integer;
  external 'SetForegroundWindow@user32.dll stdcall setuponly';
function GetAsyncKeyState(Key: Integer): SmallInt;
  external 'GetAsyncKeyState@user32.dll stdcall setuponly';
function SetWindowPos(Wnd: HWND; After, X, Y, W, H: Integer; Flags: Cardinal): Integer;
  external 'SetWindowPos@user32.dll stdcall setuponly';

function Px(N: Integer): Integer;
begin
  Result := Round(N * Zoom);
end;

{ The size follows the Windows display scale, and is smaller when the screen can't hold the window at that scale. }
{ In Inno's Pascal a whole number divided by a whole number gives a whole number, hence the 96.0 and 1.0. }
procedure SetZoom;
var
  DC: Integer;
  Fit: Extended;
begin
  DC := GetDC(0);
  Zoom := GetDeviceCaps(DC, 88) / 96.0;
  ReleaseDC(0, DC);
  Fit := (GetSystemMetrics(16) - 16) / (1.0 * WindowW);
  if Fit < Zoom then Zoom := Fit;
  Fit := (GetSystemMetrics(17) - 16) / (1.0 * WindowH);
  if Fit < Zoom then Zoom := Fit;
  if Zoom < 0.5 then Zoom := 0.5;
end;

function Curly(S: String): String;
begin
  StringChangeEx(S, #39, #$2019, True);
  Result := S;
end;

procedure LoadImage(const Image: TBitmapImage; const Name: String);
begin
  Image.PngImage.LoadFromFile(ExpandConstant('{tmp}\') + Name + '.png');
end;

procedure LoadBox(const Box: TBitmapButton; const Name: String);
begin
  Box.PngImage.LoadFromFile(ExpandConstant('{tmp}\') + Name + '.png');
end;

{ ---- building blocks ---- }

function AddPanel(const Parent: TWinControl; X, Y, W, H, Color: Integer): TPanel;
begin
  Result := TPanel.Create(WizardForm);
  Result.Parent := Parent;
  Result.StyleElements := [];
  Result.ParentBackground := False;
  Result.BevelOuter := bvNone;
  Result.Color := Color;
  Result.SetBounds(X, Y, W, H);
end;

function AddText(const Parent: TWinControl; const S, Font: String; X, Y, W, Size, Color: Integer): TNewStaticText;
begin
  Result := TNewStaticText.Create(WizardForm);
  Result.Parent := Parent;
  Result.StyleElements := [];
  Result.ShowAccelChar := False;
  Result.Font.Name := Font;
  Result.Font.Height := -Px(Size);
  Result.Font.Color := Color;
  Result.Color := clGround;
  Result.Left := Px(X);
  Result.Top := Px(Y);
  if W > 0 then
  begin
    Result.AutoSize := False;
    Result.WordWrap := True;
    Result.Width := Px(W);
  end;
  Result.Caption := Curly(S);
  if W > 0 then Result.AdjustHeight;
end;

function AddImage(const Parent: TWinControl; const Name: String; X, Y, W, H: Integer): TBitmapImage;
begin
  Result := TBitmapImage.Create(WizardForm);
  Result.Parent := Parent;
  Result.Stretch := True;
  Result.SetBounds(Px(X), Px(Y), Px(W), Px(H));
  LoadImage(Result, Name);
end;

{ A tick or radio button: TBitmapButton works with the keyboard and keeps 2 px around the picture for the focus mark. }
function AddBox(const Parent: TWinControl; const Name, Caption: String; X, Y: Integer; const OnClick: TNotifyEvent): TBitmapButton;
begin
  Result := TBitmapButton.Create(WizardForm);
  Result.Parent := Parent;
  Result.StyleElements := [];
  Result.Stretch := True;
  Result.SetBounds(Px(X) - 2, Px(Y) - 2, Px(16) + 4, Px(16) + 4);
  Result.Caption := Curly(Caption);
  Result.OnClick := OnClick;
  LoadBox(Result, Name);
end;

procedure SolidBitmap(const Box: TBitmapButton; Color, Border: Integer);
var
  B: TBitmap;
begin
  B := TBitmap.Create;
  try
    B.Width := Box.Width - 4;
    B.Height := Box.Height - 4;
    B.Canvas.Brush.Color := Color;
    B.Canvas.Pen.Color := Border;
    B.Canvas.Rectangle(0, 0, B.Width, B.Height);
    Box.Bitmap := B;
  finally
    B.Free;
  end;
end;

{ A flat button, X is its right edge. The text is a control of its own on top, so it takes the click too. }
function AddButton(const Parent: TWinControl; const Caption: String; Right, Y, W, H: Integer; Primary: Boolean;
  const OnClick: TNotifyEvent; var Text: TNewStaticText): TBitmapButton;
var
  Fill, Border, Ink: Integer;
  Face: String;
begin
  if Primary then
  begin
    Fill := clText;
    Border := clText;
    Ink := clInk;
    Face := FontMedium;
  end
  else
  begin
    Fill := clGround;
    Border := clLine;
    Ink := clText;
    Face := FontText;
  end;
  Result := TBitmapButton.Create(WizardForm);
  Result.Parent := Parent;
  Result.StyleElements := [];
  Result.SetBounds(Px(Right) - Px(W) - 2, Px(Y) - 2, Px(W) + 4, Px(H) + 4);
  Result.Caption := Caption;
  Result.OnClick := OnClick;
  SolidBitmap(Result, Fill, Border);
  Text := AddText(Parent, Caption, Face, 0, 0, 0, 14, Ink);
  Text.Color := Fill;
  Text.Left := Result.Left + (Result.Width - Text.Width) div 2;
  Text.Top := Result.Top + (Result.Height - Text.Height) div 2;
  Text.OnClick := OnClick;
  Text.BringToFront;
end;

function AddEdit(const Parent: TWinControl; const Value: String; X, Y, W, Size: Integer; var Border: TPanel): TNewEdit;
var
  Inner: TPanel;
begin
  Border := AddPanel(Parent, Px(X), Px(Y), Px(W), Px(32), clLine);
  Inner := AddPanel(Border, 1, 1, Px(W) - 2, Px(32) - 2, clGround);
  Result := TNewEdit.Create(WizardForm);
  Result.Parent := Inner;
  Result.StyleElements := [];
  Result.BorderStyle := bsNone;
  Result.AutoSize := False;
  Result.Font.Name := FontText;
  Result.Font.Height := -Px(Size);
  Result.Font.Color := clText;
  Result.Color := clGround;
  Result.SetBounds(Px(10), (Inner.Height - Px(Size + 5)) div 2, Inner.Width - Px(20), Px(Size + 5));
  Result.Text := Value;
end;

function AddScreen(const Title, Art: String): TPanel;
var
  N: Integer;
begin
  Result := AddPanel(Strip, 0, 0, WizardForm.ClientWidth, WizardForm.ClientHeight, clGround);
  Result.Visible := False;
  AddText(Result, Title, FontTitle, MarginX, 28, ColumnW, 25, clText);
  if Art <> '' then AddImage(Result, Art, ArtX, ArtY, 488, 440);
  N := GetArrayLength(Screens);
  SetArrayLength(Screens, N + 1);
  SetArrayLength(FirstControl, N + 1);
  Screens[N] := Result;
end;

{ ---- choices ---- }

function TickOf(const Task: String): Integer;
var
  I: Integer;
begin
  Result := -1;
  for I := 0 to GetArrayLength(Ticks) - 1 do
    if Ticks[I].Task = Task then Result := I;
end;

function Ticked(const Task: String): Boolean;
begin
  Result := Ticks[TickOf(Task)].Ticked;
end;

{ What was ticked in the last install. Inno fills its own task list only on the next page, so read what it saved. }
function WasTicked(const Task: String): Boolean;
var
  S: String;
begin
  Result := True;
  if RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#AppKey}_is1',
    'Inno Setup: Deselected Tasks', S) then
    Result := Pos(',' + Task + ',', ',' + S + ',') = 0;
end;

{ Screen readers read the caption of a box, so the state is in it. }
procedure ShowTick(I: Integer);
begin
  if Ticks[I].Ticked then
  begin
    LoadBox(Ticks[I].Box, 'check-on');
    Ticks[I].Box.Caption := Curly(Ticks[I].Caption) + ', on';
  end
  else
  begin
    LoadBox(Ticks[I].Box, 'check-off');
    Ticks[I].Box.Caption := Curly(Ticks[I].Caption) + ', off';
  end;
end;

procedure ShowOwn;
begin
  if InWindow then
  begin
    LoadBox(OwnWindow, 'radio-on');
    LoadBox(OwnBrowser, 'radio-off');
    LoadImage(ArtOpen, 'open-window');
    OwnWindow.Caption := OwnWindowText.Caption + ', selected';
    OwnBrowser.Caption := OwnBrowserText.Caption + ', not selected';
  end
  else
  begin
    LoadBox(OwnWindow, 'radio-off');
    LoadBox(OwnBrowser, 'radio-on');
    LoadImage(ArtOpen, 'open-browser');
    OwnWindow.Caption := OwnWindowText.Caption + ', not selected';
    OwnBrowser.Caption := OwnBrowserText.Caption + ', selected';
  end;
end;

procedure TickClick(Sender: TObject);
var
  I: Integer;
begin
  for I := 0 to GetArrayLength(Ticks) - 1 do
    if (Sender = Ticks[I].Box) or (Sender = Ticks[I].Text) then
    begin
      Ticks[I].Ticked := not Ticks[I].Ticked;
      ShowTick(I);
      if Ticks[I].Task = 'frm' then
      begin
        if Ticks[I].Ticked then LoadImage(ArtGame, 'game-frm') else LoadImage(ArtGame, 'game');
      end;
    end;
end;

procedure OwnClick(Sender: TObject);
begin
  InWindow := (Sender = OwnWindow) or (Sender = OwnWindowText);
  ShowOwn;
end;

{ Returns the y below it. }
function AddTick(const Parent: TWinControl; const Task, Caption, Detail: String; Y: Integer): Integer;
var
  N: Integer;
  T: TNewStaticText;
begin
  N := GetArrayLength(Ticks);
  SetArrayLength(Ticks, N + 1);
  Ticks[N].Task := Task;
  Ticks[N].Caption := Caption;
  Ticks[N].Ticked := WasTicked(Task);
  Ticks[N].Box := AddBox(Parent, 'check-on', Caption, MarginX, Y + 1, @TickClick);
  Ticks[N].Text := AddText(Parent, Caption, FontMedium, MarginX + 28, Y, 0, 14, clText);
  Ticks[N].Text.OnClick := @TickClick;
  ShowTick(N);
  Result := Y + 34;
  if Detail <> '' then
  begin
    T := AddText(Parent, Detail, FontText, MarginX + 28, Y + 20, ColumnW - 28, 13, clText3);
    Result := Y + 20 + Round(T.Height / Zoom) + 14;
  end;
end;

{ ---- buttons ---- }

procedure SyncToInno;
var
  I: Integer;
  S: String;
begin
  WizardForm.DirEdit.Text := FolderEdit.Text;
  if WorldChosen > 0 then TextPage.Values[0] := Worlds[WorldChosen]
  else TextPage.Values[0] := '';
  TextPage.Values[1] := Trim(FrmPortEdit.Text);
  TextPage.Values[2] := Trim(PortEdit.Text);
  if WizardForm.CurPageID = wpSelectTasks then
  begin
    if InWindow then S := 'app' else S := '!app';
    for I := 0 to GetArrayLength(Ticks) - 1 do
      if Ticks[I].Ticked then S := S + ',' + Ticks[I].Task else S := S + ',!' + Ticks[I].Task;
    WizardSelectTasks(S);
  end;
end;

procedure ShowPortError(const Text: TNewStaticText; const Icon: TBitmapImage; const Border: TPanel; const Error: String);
begin
  Text.Caption := Curly(Error);
  Text.Visible := Error <> '';
  Icon.Visible := Error <> '';
  if Error <> '' then Border.Color := clOrange else Border.Color := clLine;
end;

function PortsFine: Boolean;
var
  Frm, Own: String;
begin
  Frm := '';
  Own := '';
  if not ValidPort(TextPage.Values[1]) then Frm := 'Use a number from 1 to 65535.';
  if not ValidPort(TextPage.Values[2]) then Own := 'Use a number from 1 to 65535.'
  else if StrToInt(TextPage.Values[2]) = StrToIntDef(TextPage.Values[1], 0) then Own := 'FRM already uses this port.';
  ShowPortError(FrmPortError, FrmPortIcon, FrmPortBorder, Frm);
  ShowPortError(PortError, PortIcon, PortBorder, Own);
  Result := (Frm = '') and (Own = '');
end;

procedure CloseWorlds;
begin
  if (WorldMenu = nil) or not WorldMenu.Visible then Exit;
  WizardForm.ActiveControl := WorldBox;
  WorldMenu.Visible := False;
end;

procedure NextClick(Sender: TObject);
begin
  CloseWorlds;
  SyncToInno;
  InnoNext(WizardForm.NextButton);
  FolderEdit.Text := WizardForm.DirEdit.Text;
end;

procedure BackClick(Sender: TObject);
begin
  CloseWorlds;
  WizardForm.BackButton.OnClick(WizardForm.BackButton);
end;

procedure CancelClick(Sender: TObject);
begin
  WizardForm.CancelButton.OnClick(WizardForm.CancelButton);
end;

{ The finished page: Inno opens Satiscope when its own (hidden) tick is on. }
procedure OpenClick(Sender: TObject);
begin
  if WizardForm.RunList.Items.Count > 0 then WizardForm.RunList.Checked[0] := True;
  InnoNext(WizardForm.NextButton);
end;

procedure CloseClick(Sender: TObject);
begin
  if WizardForm.RunList.Items.Count > 0 then WizardForm.RunList.Checked[0] := False;
  InnoNext(WizardForm.NextButton);
end;

{ Enter presses Inno's default button. It must do what the button with the focus says. }
procedure EnterPressed(Sender: TObject);
var
  I: Integer;
  Focus: TWinControl;
begin
  Focus := WizardForm.ActiveControl;
  if (Focus <> nil) and (Focus is TBitmapButton) then
  begin
    for I := 0 to GetArrayLength(Ticks) - 1 do
      if Focus = Ticks[I].Box then Focus := nil;
    if (Focus <> nil) and (Focus <> OwnWindow) and (Focus <> OwnBrowser) then
    begin
      TBitmapButton(Focus).OnClick(Focus);
      Exit;
    end;
  end;
  if WizardForm.CurPageID = wpFinished then OpenClick(Sender) else NextClick(Sender);
end;

procedure BrowseClick(Sender: TObject);
begin
  WizardForm.DirEdit.Text := FolderEdit.Text;
  WizardForm.DirBrowseButton.OnClick(WizardForm.DirBrowseButton);
  FolderEdit.Text := WizardForm.DirEdit.Text;
end;

function AddFooter(const Parent: TWinControl; const Main, Second: String; const OnMain, OnSecond: TNotifyEvent): TBitmapButton;
var
  Text: TNewStaticText;
  W: Integer;
begin
  W := 72;
  if Length(Main) > 10 then W := 138;
  if Second <> '' then AddButton(Parent, Second, WindowW - MarginX - W - 10, FooterY, 74, 34, False, OnSecond, Text);
  Result := AddButton(Parent, Main, WindowW - MarginX, FooterY, W, 34, True, OnMain, Text);
end;

{ ---- screens ---- }

procedure BuildOpen;
var
  Y: Integer;
  Border: TPanel;
  Text: TNewStaticText;
begin
  ScreenOpen := AddScreen('Choose how Satiscope opens', '');
  ArtOpen := AddImage(ScreenOpen, 'open-window', ArtX, ArtY, 488, 440);
  InWindow := WasTicked('app');
  OwnWindow := AddBox(ScreenOpen, 'radio-on', '', MarginX, 91, @OwnClick);
  OwnWindowText := AddText(ScreenOpen, 'In its own window', FontMedium, MarginX + 28, 90, 0, 14, clText);
  OwnWindowText.OnClick := @OwnClick;
  OwnBrowser := AddBox(ScreenOpen, 'radio-off', '', MarginX, 125, @OwnClick);
  OwnBrowserText := AddText(ScreenOpen, 'In your web browser', FontMedium, MarginX + 28, 124, 0, 14, clText);
  OwnBrowserText.OnClick := @OwnClick;
  ShowOwn;
  AddPanel(ScreenOpen, Px(MarginX), Px(157), Px(ColumnW), 1, clBorder);
  Y := AddTick(ScreenOpen, 'autostart', 'Start when you load a world in Satisfactory', '', 171);
  Y := AddTick(ScreenOpen, 'startmenu', 'Start menu shortcut', '', Y);
  Y := AddTick(ScreenOpen, 'desktopicon', 'Desktop shortcut', '', Y);
  AddPanel(ScreenOpen, Px(MarginX), Px(Y), Px(ColumnW), 1, clBorder);
  AddText(ScreenOpen, 'Install folder', FontMedium, MarginX, Y + 15, 0, 14, clText);
  FolderEdit := AddEdit(ScreenOpen, WizardForm.DirEdit.Text, MarginX, Y + 39, ColumnW - 90, 13, Border);
  AddButton(ScreenOpen, 'Browse' + #$2026, MarginX + ColumnW, Y + 39, 82, 32, False, @BrowseClick, Text);
  FirstControl[0] := AddFooter(ScreenOpen, 'Next', '', @NextClick, nil);
end;

procedure BuildGame;
var
  Y: Integer;
begin
  ScreenGame := AddScreen('Connect Satiscope to the game', '');
  ArtGame := AddImage(ScreenGame, 'game-frm', ArtX, ArtY, 488, 440);
  Y := AddTick(ScreenGame, 'frm', 'Install Ficsit Remote Monitoring (FRM)',
    'This mod sends the game''s data to Satiscope. It''s added through Satisfactory Mod Manager.', 90);
  if not Ticked('frm') then LoadImage(ArtGame, 'game');
  Y := AddTick(ScreenGame, 'frmautostart', 'Turn on FRM''s web server when a world loads', '', Y);
  Y := AddTick(ScreenGame, 'firewall', 'Block FRM''s port from your network', 'Windows asks for administrator permission.', Y);
  FirstControl[1] := AddFooter(ScreenGame, 'Next', 'Back', @NextClick, @BackClick);
end;

{ ---- the worlds on this PC ---- }

function NumberAt(const Data: AnsiString; At: Integer): Integer;
begin
  Result := Ord(Data[At]) or (Ord(Data[At + 1]) shl 8) or (Ord(Data[At + 2]) shl 16) or (Ord(Data[At + 3]) shl 24);
end;

{ Reads one text of a save header and moves At past it: a length, then one byte per letter, or two when the length is
  negative. Both end with a zero. }
function TextAt(const Data: AnsiString; var At: Integer): String;
var
  I, N, Size: Integer;
begin
  Result := '';
  if At + 3 > Length(Data) then RaiseException('short');
  N := NumberAt(Data, At);
  At := At + 4;
  Size := 1;
  if N < 0 then
  begin
    N := -N;
    Size := 2;
  end;
  if (N < 0) or (N > Length(Data)) or (At + N * Size - 1 > Length(Data)) then RaiseException('short');
  if (Size = 2) and (N > 1) then
  begin
    SetLength(Result, N - 1);
    CopyWide(Result, Copy(Data, At, (N - 1) * 2), (N - 1) * 2);
  end
  else
    for I := 0 to N - 2 do Result := Result + Chr(Ord(Data[At + I]));
  At := At + N * Size;
end;

{ The world a save belongs to, as src/saveheader.js reads it. Empty when the file can't be read. }
function WorldOf(const FileName: String): String;
var
  F: TFileStream;
  Data: AnsiString;
  At, Size, Kind: Integer;
begin
  Result := '';
  try
    F := TFileStream.Create(FileName, fmOpenRead or fmShareDenyNone);
    try
      Size := F.Size;
      if Size > 65536 then Size := 65536;
      if Size < 16 then Exit;
      SetLength(Data, Size);
      F.ReadBuffer(Data, Size);
    finally
      F.Free;
    end;
    Kind := NumberAt(Data, 1);
    if (Kind < 5) or (Kind > 100) then Exit;
    At := 13;
    if Kind >= 14 then TextAt(Data, At);
    TextAt(Data, At);
    TextAt(Data, At);
    Result := TextAt(Data, At);
  except
    Log('Could not read the world of ' + ExtractFileName(FileName));
    Result := '';
  end;
end;

{ Adds the saves in a folder and the folders in it, each as its time and its path. }
procedure FindSaves(const Dir: String; Deeper: Boolean; const Saves: TStringList);
var
  Found: TFindRec;
begin
  if not FindFirst(Dir + '\*', Found) then Exit;
  try
    repeat
      if (Found.Name = '.') or (Found.Name = '..') then Continue;
      if Found.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then
      begin
        if Deeper then FindSaves(Dir + '\' + Found.Name, False, Saves);
      end
      else if (CompareText(ExtractFileExt(Found.Name), '.sav') = 0) and (Pos('servermanager', Lowercase(Found.Name)) <> 1) then
        Saves.Add(Format('%.8x%.8x', [Found.LastWriteTime.dwHighDateTime, Found.LastWriteTime.dwLowDateTime]) + Dir + '\' + Found.Name);
    until not FindNext(Found);
  finally
    FindClose(Found);
  end;
end;

{ "Any world", then the worlds on this PC, the one played last first. A world chosen earlier stays in the list when its
  saves are gone. }
procedure FillWorlds(const Chosen: String);
var
  Saves: TStringList;
  I, J: Integer;
  World: String;
  Known: Boolean;
begin
  Worlds := TStringList.Create;
  Worlds.Add('Any world');
  Saves := TStringList.Create;
  try
    FindSaves(ExpandConstant('{localappdata}\FactoryGame\Saved\SaveGames'), True, Saves);
    Saves.Sort;
    for I := Saves.Count - 1 downto -1 do
    begin
      if I >= 0 then World := WorldOf(Copy(Saves[I], 17, Length(Saves[I]))) else World := Chosen;
      Known := World = '';
      for J := 1 to Worlds.Count - 1 do
        if Worlds[J] = World then Known := True;
      if not Known then Worlds.Add(World);
    end;
  finally
    Saves.Free;
  end;
  WorldChosen := 0;
  for J := 1 to Worlds.Count - 1 do
    if Worlds[J] = Chosen then WorldChosen := J;
end;

{ A button as wide as the column with its text on the left: the closed list, and each world in the open one. The text is
  part of the picture, because the arrow keys would stop on a text of its own. }
function AddChoice(const Parent: TWinControl; X, Y, W, H: Integer; const OnClick: TNotifyEvent): TBitmapButton;
begin
  Result := TBitmapButton.Create(WizardForm);
  Result.Parent := Parent;
  Result.StyleElements := [];
  Result.SetBounds(X - 2, Y - 2, W + 4, H + 4);
  Result.OnClick := OnClick;
end;

procedure DrawChoice(const Box: TBitmapButton; const Text: String; Fill, Border: Integer);
var
  C: TCanvas;
  S: String;
  I, Room: Integer;
begin
  SolidBitmap(Box, Fill, Border);
  C := Box.Bitmap.Canvas;
  C.Font.Name := FontText;
  { Our font only holds Western letters. }
  for I := 1 to Length(Text) do
    if (Ord(Text[I]) > 255) and (Pos(Text[I], #$2013#$2018#$2019#$201C#$201D#$2026) = 0) then C.Font.Name := 'Segoe UI';
  C.Font.Height := -Px(14);
  C.Font.Color := clText;
  C.Brush.Color := Fill;
  S := Text;
  Room := Box.Bitmap.Width - Px(46);
  while (Length(S) > 1) and (C.TextWidth(S) > Room) do
    S := Copy(Text, 1, Length(S) - 2) + #$2026;
  C.TextOut(Px(10), (Box.Bitmap.Height - C.TextHeight(S)) div 2, S);
end;

procedure ShowWorld;
begin
  DrawChoice(WorldBox, Worlds[WorldChosen], clGround, clLine);
  WorldBox.Caption := 'Start with: ' + Worlds[WorldChosen];
end;

{ Fills the open list. With more worlds than rows, the last row goes to the next ones and then back to the start. }
procedure FillRows;
var
  I, N, Fill: Integer;
  Name: String;
begin
  for I := 0 to GetArrayLength(WorldRows) - 1 do
  begin
    N := WorldPage + I;
    Fill := clSurface;
    Name := '';
    if (I = WorldRowsMax - 1) and (Worlds.Count > WorldRowsMax) then Name := 'More worlds' + #$2026
    else if N < Worlds.Count then
    begin
      Name := Worlds[N];
      if N = WorldChosen then Fill := clBorder;
    end;
    WorldRows[I].Visible := Name <> '';
    WorldRows[I].Caption := Name;
    DrawChoice(WorldRows[I], Name, Fill, Fill);
  end;
end;

procedure WorldBoxClick(Sender: TObject);
begin
  if WorldMenu.Visible then
  begin
    CloseWorlds;
    Exit;
  end;
  WorldPage := 0;
  if Worlds.Count > WorldRowsMax then WorldPage := (WorldChosen div (WorldRowsMax - 1)) * (WorldRowsMax - 1);
  FillRows;
  WorldMenu.Visible := True;
  WorldMenu.BringToFront;
  WizardForm.ActiveControl := WorldRows[WorldChosen - WorldPage];
end;

procedure WorldRowClick(Sender: TObject);
var
  I: Integer;
begin
  for I := 0 to GetArrayLength(WorldRows) - 1 do
    if Sender = WorldRows[I] then
    begin
      if (I = WorldRowsMax - 1) and (Worlds.Count > WorldRowsMax) then
      begin
        WorldPage := WorldPage + WorldRowsMax - 1;
        if WorldPage >= Worlds.Count then WorldPage := 0;
        FillRows;
        WizardForm.ActiveControl := WorldRows[0];
        Exit;
      end;
      WorldChosen := WorldPage + I;
      ShowWorld;
      CloseWorlds;
      Exit;
    end;
end;

procedure OutsideClick(Sender: TObject);
begin
  CloseWorlds;
end;

procedure BuildWorldMenu;
var
  I, N, RowH: Integer;
  Inner: TPanel;
begin
  N := Worlds.Count;
  if N > WorldRowsMax then N := WorldRowsMax;
  RowH := Px(32);
  WorldMenu := AddPanel(ScreenWorld, Px(MarginX), Px(150), Px(ColumnW), N * RowH + 2, clLine);
  WorldMenu.Visible := False;
  Inner := AddPanel(WorldMenu, 1, 1, WorldMenu.Width - 2, WorldMenu.Height - 2, clSurface);
  SetArrayLength(WorldRows, N);
  for I := 0 to N - 1 do
    WorldRows[I] := AddChoice(Inner, 2, 2 + I * RowH, Inner.Width - 4, RowH - 4, @WorldRowClick);
end;

procedure BuildWorld;
var
  Arrow: TBitmapButton;
begin
  FillWorlds(TextPage.Values[0]);
  ScreenWorld := AddScreen('Choose your world', '');
  ScreenWorld.OnClick := @OutsideClick;
  ArtWorld := AddImage(ScreenWorld, 'world', ArtX, ArtY, 488, 440);
  ArtWorld.OnClick := @OutsideClick;
  AddText(ScreenWorld, 'Start with', FontMedium, MarginX, 90, 0, 14, clText);
  WorldBox := AddChoice(ScreenWorld, Px(MarginX), Px(114), Px(ColumnW), Px(32), @WorldBoxClick);
  Arrow := AddBox(ScreenWorld, 'chevron', '', MarginX + ColumnW - 26, 122, @WorldBoxClick);
  Arrow.TabStop := False;
  Arrow.BringToFront;
  ShowWorld;
  AddPanel(ScreenWorld, Px(MarginX), Px(162), Px(ColumnW), 1, clBorder);
  AddText(ScreenWorld, 'FRM port', FontMedium, MarginX, 178, 0, 14, clText);
  FrmPortEdit := AddEdit(ScreenWorld, TextPage.Values[1], MarginX, 202, 206, 14, FrmPortBorder);
  AddText(ScreenWorld, 'Satiscope port', FontMedium, MarginX + 218, 178, 0, 14, clText);
  PortEdit := AddEdit(ScreenWorld, TextPage.Values[2], MarginX + 218, 202, 206, 14, PortBorder);
  FrmPortIcon := AddImage(ScreenWorld, 'state-warn', MarginX, 240, 14, 14);
  FrmPortError := AddText(ScreenWorld, '', FontText, MarginX + 20, 239, 186, 13, clText);
  FrmPortError.Height := Px(18);
  PortIcon := AddImage(ScreenWorld, 'state-warn', MarginX + 218, 240, 14, 14);
  PortError := AddText(ScreenWorld, '', FontText, MarginX + 238, 239, 186, 13, clText);
  PortError.Height := Px(18);
  ShowPortError(FrmPortError, FrmPortIcon, FrmPortBorder, '');
  ShowPortError(PortError, PortIcon, PortBorder, '');
  BuildWorldMenu;
  FirstControl[2] := AddFooter(ScreenWorld, 'Install', 'Back', @NextClick, @BackClick);
end;

procedure AddStep(const Id, Caption: String);
var
  N, Y: Integer;
begin
  N := GetArrayLength(Steps);
  SetArrayLength(Steps, N + 1);
  Y := 126 + N * 31;
  Steps[N].Id := Id;
  Steps[N].Icon := AddImage(ScreenInstall, 'state-wait', MarginX, Y + 1, 16, 16);
  Steps[N].Text := AddText(ScreenInstall, Caption, FontText, MarginX + 28, Y, 0, 14, clText3);
end;

procedure SetProgress(Percent: Integer);
begin
  ProgressFill.Width := (Px(ColumnW - 48) * Percent) div 100;
  ProgressText.Caption := IntToStr(Percent) + '%';
end;

procedure MarkStep(I: Integer; const State: String);
begin
  LoadImage(Steps[I].Icon, 'state-' + State);
  if State = 'now' then
  begin
    Steps[I].Text.Font.Name := FontMedium;
    Steps[I].Text.Font.Color := clText;
  end
  else
  begin
    Steps[I].Text.Font.Name := FontText;
    Steps[I].Text.Font.Color := clText2;
  end;
end;

{ Built when the installation starts, from the choices. }
procedure BuildInstall;
begin
  SetArrayLength(Steps, 0);
  ScreenInstall := AddScreen('Installing Satiscope', 'installing');
  ProgressFill := AddPanel(ScreenInstall, Px(MarginX), Px(94), Px(ColumnW - 48), Px(8), clBorder);
  ProgressFill := AddPanel(ProgressFill, 0, 0, 0, Px(8), clTealLit);
  ProgressText := AddText(ScreenInstall, '0%', FontText, MarginX + ColumnW - 36, 89, 0, 14, clText2);
  AddStep('files', 'Copy files');
  if not SkipSetup then
  begin
    AddStep('settings', 'Save your choices');
    if Ticked('frm') then AddStep('frm', 'Install Ficsit Remote Monitoring');
    if Ticked('frmautostart') then AddStep('web', 'Turn on FRM''s web server');
    AddStep('map', 'Download the world map and icons');
    if Ticked('firewall') then AddStep('firewall', 'Block FRM''s port');
  end;
  MarkStep(0, 'now');
  SetProgress(0);
  CancelBox := AddButton(ScreenInstall, 'Cancel', WindowW - MarginX, FooterY, 84, 34, False, @CancelClick, CancelText);
  FirstControl[GetArrayLength(Screens) - 1] := CancelBox;
end;

function CountWord(N: Integer): String;
begin
  case N of
    1: Result := 'one part is';
    2: Result := 'two parts are';
    3: Result := 'three parts are';
    4: Result := 'four parts are';
  else
    Result := IntToStr(N) + ' parts are';
  end;
end;

procedure ModManagerClick(Sender: TObject);
var
  I, ErrorCode: Integer;
begin
  for I := 0 to GetArrayLength(Notes) - 1 do
    if Notes[I].Link <> '' then ShellExec('open', Notes[I].Link, '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode);
end;

{ How to add FRM in the Mod Manager. Returns the height in the box. }
function AddGuide(const Box: TPanel; Y: Integer): Integer;
var
  Lines: TArrayOfString;
  I: Integer;
  T: TNewStaticText;
begin
  Lines := ['Go to Satisfactory Mod Manager.', 'Click Install in its "Install mod" window.', 'Wait until it''s done, then load your world in the game.'];
  StringChangeEx(Lines[1], ' "', ' ' + #$201C, True);
  StringChangeEx(Lines[1], '" ', #$201D + ' ', True);
  for I := 0 to 2 do
  begin
    AddText(Box, IntToStr(I + 1), FontMedium, 42, Y, 0, 14, clText);
    T := AddText(Box, Lines[I], FontText, 60, Y, ColumnW - 76, 14, clText2);
    Y := Y + Round(T.Height / Zoom) + 7;
  end;
  AddButton(Box, 'Open Mod Manager', 42 + 154, Y + 5, 154, 32, False, @ModManagerClick, T);
  Result := Px(Y + 5 + 32 + 14);
end;

procedure BuildDone;
var
  I, Missing, Y, H: Integer;
  Title, Lead, Icon: String;
  Border, Inner: TPanel;
  T: TNewStaticText;
  Guide: Boolean;
begin
  Missing := 0;
  Guide := False;
  for I := 0 to GetArrayLength(Notes) - 1 do
  begin
    if Notes[I].Link <> '' then Guide := True;
    if (Notes[I].Kind = 'warn') or (Notes[I].Link <> '') then Missing := Missing + 1;
  end;
  Title := 'Satiscope is installed';
  if Guide and (Missing = 1) then Title := 'Satiscope is installed,'#13#10'but FRM isn''t yet'
  else if Missing > 0 then Title := 'Satiscope is installed,'#13#10'but ' + CountWord(Missing) + ' missing';
  ScreenDone := AddScreen(Curly(Title), 'done');
  Y := 82;
  if Missing > 0 then Y := 118;
  { The guide ends with loading the world. }
  if not Guide then
  begin
    if Ticked('autostart') then Lead := 'Load your world in the game, and Satiscope opens with it.'
    else Lead := 'Load your world in the game, then open Satiscope.';
    AddText(ScreenDone, Lead, FontText, MarginX, Y, ColumnW, 14, clText2);
    Y := Y + 32;
  end;
  for I := 0 to GetArrayLength(Notes) - 1 do
  begin
    Border := AddPanel(ScreenDone, Px(MarginX), Px(Y), Px(ColumnW), Px(60), clLine);
    Inner := AddPanel(Border, 1, 1, Border.Width - 2, Border.Height - 2, clGround);
    Icon := Notes[I].Kind;
    if Notes[I].Link <> '' then Icon := 'warn';
    AddImage(Inner, 'state-' + Icon, 14, 13, 16, 16);
    if Notes[I].Link <> '' then
    begin
      AddText(Inner, 'Ficsit Remote Monitoring (FRM) isn''t installed yet', FontMedium, 42, 11, 0, 14, clText);
      H := AddGuide(Inner, 39);
    end
    else
    begin
      AddText(Inner, Notes[I].Title, FontMedium, 42, 11, 0, 14, clText);
      T := AddText(Inner, Notes[I].Detail, FontText, 42, 31, ColumnW - 58, 13, clText2);
      H := T.Top + T.Height + Px(11);
    end;
    Inner.Height := H;
    Border.Height := H + 2;
    Y := Y + Round(Border.Height / Zoom) + 10;
  end;
  FirstControl[GetArrayLength(Screens) - 1] := AddFooter(ScreenDone, 'Open Satiscope', 'Close', @OpenClick, @CloseClick);
end;

procedure NoRestartClick(Sender: TObject);
begin
  WizardForm.PreparingNoRadio.Checked := True;
  InnoNext(WizardForm.NextButton);
end;

{ Setup stopped before it changed anything. It is Inno's own check when Windows still has to restart after an earlier
  installation, else the text from PrepareToInstall. }
procedure BuildError;
var
  Message: String;
begin
  Message := PrepareError;
  if WizardForm.PreparingYesRadio.Visible then
    Message := 'Windows has to restart to finish an earlier installation. Restart the PC, then run this installer again.';
  if ScreenError = nil then
  begin
    ScreenError := AddScreen('Satiscope can''t be installed yet', 'open-window');
    ErrorText := AddText(ScreenError, '', FontText, MarginX, 82, ColumnW, 14, clText2);
    FirstControl[GetArrayLength(Screens) - 1] := AddFooter(ScreenError, 'Back', '', @BackClick, nil);
    if WizardForm.PreparingYesRadio.Visible then
      FirstControl[GetArrayLength(Screens) - 1] := AddFooter(ScreenError, 'Close', '', @NoRestartClick, nil);
  end;
  ErrorText.Caption := Curly(Message);
  ErrorText.AdjustHeight;
end;

{ ---- movement ---- }

procedure StopTimer;
begin
  if Timer <> 0 then KillTimer(0, Timer);
  Timer := 0;
end;

{ The frames are drawn straight on the screen over the drawing, so nothing flickers. If Windows repaints the screen, the
  drawing without movement shows until the next frame. scripts/installer-art.js makes the frames, six in a row and at
  twice their size. }
procedure LoadMotion(var Motion: TMotion; const Name: String; X, Y, W, H, Count: Integer);
begin
  Motion.Frames := TBitmapImage.Create(WizardForm);
  LoadImage(Motion.Frames, Name);
  Motion.X := X;
  Motion.Y := Y;
  Motion.W := W;
  Motion.H := H;
  Motion.Count := Count;
end;

procedure DrawFrame(const Screen: TPanel; const Motion: TMotion; Frame: Integer);
var
  DC, X, Y: Integer;
begin
  X := Px(ArtX + Motion.X);
  Y := Px(ArtY + Motion.Y);
  DC := GetDC(Screen.Handle);
  SetStretchBltMode(DC, 4);
  StretchBlt(DC, X, Y, Px(ArtX + Motion.X + Motion.W) - X, Px(ArtY + Motion.Y + Motion.H) - Y, Motion.Frames.Bitmap.Canvas.Handle,
    (Frame mod 6) * Motion.W * 2, (Frame div 6) * Motion.H * 2, Motion.W * 2, Motion.H * 2, $00CC0020);
  ReleaseDC(Screen.Handle, DC);
end;

{ The map layers become one. }
procedure MergeLayers;
var
  Start, Past, Frame, Last: Integer;
begin
  { Paint first what Inno's page change left to paint, or it would come through the movement. }
  RedrawWindow(WizardForm.Handle, 0, 0, $0180);
  Start := GetTickCount;
  Last := -1;
  repeat
    Past := GetTickCount - Start;
    Frame := (Past * Merge.Count) div MergeTime;
    if Frame >= Merge.Count then Frame := Merge.Count - 1;
    if Frame <> Last then DrawFrame(ScreenWorld, Merge, Frame);
    Last := Frame;
    Sleep(5);
  until Past >= MergeTime + 80;
  LoadImage(ArtWorld, 'world-one');
  RedrawWindow(WizardForm.Handle, 0, 0, $0180);
end;

{ Puts the new screen beside the old one and moves the strip. Quick at first and slow at the end. }
procedure Slide(const Old, New: TPanel; Way: Integer);
var
  Start, Past, W: Integer;
  Rest: Extended;
begin
  W := WizardForm.ClientWidth;
  New.Left := Old.Left + Way * W;
  New.Visible := True;
  RedrawWindow(WizardForm.Handle, 0, 0, $0180);
  Start := GetTickCount;
  repeat
    Past := GetTickCount - Start;
    if Past > SlideTime then Past := SlideTime;
    Rest := 1.0 - (1.0 * Past) / SlideTime;
    Strip.Left := Way * Round(W * Rest * Rest * Rest) - New.Left;
    RedrawWindow(WizardForm.Handle, 0, 0, $0180);
    Sleep(5);
  until Past >= SlideTime;
end;

function ScreenNumber(const Screen: TPanel): Integer;
var
  I: Integer;
begin
  Result := -1;
  for I := 0 to GetArrayLength(Screens) - 1 do
    if Screens[I] = Screen then Result := I;
end;

procedure ShowScreen(const Screen: TPanel);
var
  I: Integer;
  Old: TPanel;
begin
  Old := Current;
  if Old <> Screen then
  begin
    Current := Screen;
    if Old = nil then Screen.Visible := True
    else if Moving and not ((Old = ScreenDone) or (WizardForm.CurPageID = wpFinished) and (Old <> ScreenInstall)) then
    begin
      if (Old = ScreenWorld) and (Screen = ScreenInstall) then MergeLayers;
      if ScreenNumber(Screen) > ScreenNumber(Old) then Slide(Old, Screen, 1) else Slide(Old, Screen, -1);
    end
    else
    begin
      Screen.Left := Old.Left;
      Screen.Visible := True;
      Screen.BringToFront;
    end;
    for I := 0 to GetArrayLength(Screens) - 1 do
      if Screens[I] <> Screen then Screens[I].Visible := False;
    if Old = ScreenWorld then LoadImage(ArtWorld, 'world');
  end;
  I := ScreenNumber(Screen);
  if (FirstControl[I] <> nil) and FirstControl[I].Visible then WizardForm.ActiveControl := FirstControl[I];
end;

{ Whether a window lies over the installer, with or without the focus. }
function IsAbove(Wnd: HWND): Boolean;
var
  Next: HWND;
  I: Integer;
begin
  Result := False;
  Next := WizardForm.Handle;
  for I := 1 to 1000 do
  begin
    Next := GetWindow(Next, 3);
    if Next = 0 then Exit;
    if Next = Wnd then
    begin
      Result := True;
      Exit;
    end;
  end;
end;

{ The Mod Manager opens a few seconds after it is asked to, on top of the installer. The installer comes back to the
  front, also when the Mod Manager pushes itself forward again while it loads. After a click, Tab or eight seconds the
  Mod Manager is free to be in front. }
procedure WatchModManager(Now: Integer);
var
  Wnd: HWND;
begin
  if WatchStart = 0 then Exit;
  { Asked on every look: the answer covers the time since the last one. }
  if (GetAsyncKeyState(1) <> 0) or (GetAsyncKeyState(9) <> 0) then
    if RaisedAt <> 0 then WatchStart := 0;
  if (Now - WatchStart > 120000) or ((RaisedAt <> 0) and (Now - RaisedAt > 8000)) then WatchStart := 0;
  if WatchStart = 0 then Exit;
  Wnd := FindWindowByWindowName(ModManagerWindow);
  if (Wnd = 0) or (IsWindowVisible(Wnd) = 0) or not IsAbove(Wnd) then Exit;
  { Topmost for a moment: Windows lets a program in the background do that, but it may refuse the focus. }
  SetWindowPos(WizardForm.Handle, -1, 0, 0, 0, 0, $0013);
  SetWindowPos(WizardForm.Handle, -2, 0, 0, 0, 0, $0013);
  if RaisedAt <> 0 then Exit;
  RaisedAt := Now;
  SetForegroundWindow(WizardForm.Handle);
  Log('Satisfactory Mod Manager opened; the installer goes back to the front.');
end;

{ The last screen changes when the Mod Manager has added the mod. }
procedure LookForMod;
var
  I, J: Integer;
begin
  for I := 0 to GetArrayLength(Notes) - 1 do
    if Notes[I].Link <> '' then
      for J := 0 to GetArrayLength(Notes[I].Folders) - 1 do
        if DirExists(Notes[I].Folders[J]) then
        begin
          Notes[I].Kind := 'ok';
          Notes[I].Link := '';
          Notes[I].Title := 'Ficsit Remote Monitoring is installed';
          Notes[I].Detail := 'Satisfactory Mod Manager added it to the game.';
          BuildDone;
          ShowScreen(ScreenDone);
          Exit;
        end;
end;

procedure Tick(Wnd, Msg, Id, Time: Longword);
var
  Now, Frame: Integer;
begin
  try
    Now := GetTickCount;
    if Moving then
    begin
      Frame := ((Now and $FFFFFFF) mod TurnTime) * Belt.Count div TurnTime;
      if (Current <> nil) and (Current = ScreenInstall) then DrawFrame(Current, Belt, Frame);
      if (Current <> nil) and (Current = ScreenDone) then
      begin
        DrawFrame(Current, GameView, Frame);
        DrawFrame(Current, MapView, Frame);
      end;
    end;
    if Now - LastLook > 250 then
    begin
      LastLook := Now;
      WatchModManager(Now);
      if (Current <> nil) and (Current = ScreenDone) then LookForMod;
    end;
  except
    Log(GetExceptionMessage);
    StopTimer;
  end;
end;

{ Nothing moves when animations are off in Windows. The numbers are those in scripts/installer-art.js. }
procedure StartMovement;
var
  Animations: Integer;
begin
  Animations := 1;
  SystemParametersInfoW($1042, 0, Animations, 0);
  Moving := Animations <> 0;
  LoadMotion(Merge, 'move-merge', 36, 8, 416, 424, 12);
  LoadMotion(Belt, 'move-belt', 240, 244, 172, 132, 24);
  LoadMotion(GameView, 'move-game', 120, 68, 136, 88, 24);
  LoadMotion(MapView, 'move-map', 300, 164, 72, 44, 24);
  Timer := SetTimer(0, 0, TickTime, CreateCallback(@Tick));
end;

procedure ColourTitleBar;
var
  Colour: Integer;
begin
  { Windows 11; Windows 10 keeps its own dark title bar. }
  Colour := clSurface;
  try
    DwmSetWindowAttribute(WizardForm.Handle, 35, Colour, 4);
  except
  end;
end;

procedure LoadFonts(Load: Boolean);
var
  Names: TArrayOfString;
  I: Integer;
begin
  Names := ['text.ttf', 'medium.ttf', 'title.ttf'];
  for I := 0 to GetArrayLength(Names) - 1 do
    if Load then AddFontResourceExW(ExpandConstant('{tmp}\') + Names[I], 16, 0)
    else RemoveFontResourceExW(ExpandConstant('{tmp}\') + Names[I], 16, 0);
end;

{ Inno's own controls lie under the screens. Tab must not stop on them. }
procedure SkipInnoControls;
var
  I: Integer;
begin
  WizardForm.NextButton.TabStop := False;
  WizardForm.BackButton.TabStop := False;
  WizardForm.CancelButton.TabStop := False;
  WizardForm.DirEdit.TabStop := False;
  WizardForm.DirBrowseButton.TabStop := False;
  WizardForm.TasksList.TabStop := False;
  WizardForm.RunList.TabStop := False;
  for I := 0 to 2 do TextPage.Edits[I].TabStop := False;
end;

procedure BuildScreens;
begin
  ExtractTemporaryFiles('*.png');
  ExtractTemporaryFiles('*.ttf');
  LoadFonts(True);
  SetZoom;
  WizardForm.Caption := 'Satiscope Setup';
  WizardForm.Color := clGround;
  WizardForm.ClientWidth := Px(WindowW);
  WizardForm.ClientHeight := Px(WindowH);
  WizardForm.Position := poScreenCenter;
  SkipInnoControls;
  InnoNext := WizardForm.NextButton.OnClick;
  WizardForm.NextButton.OnClick := @EnterPressed;
  Strip := AddPanel(WizardForm, 0, 0, WizardForm.ClientWidth * 10, WizardForm.ClientHeight, clGround);
  BuildOpen;
  BuildGame;
  BuildWorld;
  ColourTitleBar;
  StartMovement;
end;

procedure ShowScreenFor(PageID: Integer);
begin
  case PageID of
    wpSelectDir: ShowScreen(ScreenOpen);
    wpSelectTasks: ShowScreen(ScreenGame);
    wpInstalling:
      begin
        CancelBox.Visible := True;
        CancelText.Visible := True;
        ShowScreen(ScreenInstall);
      end;
    wpFinished:
      begin
        BuildDone;
        ShowScreen(ScreenDone);
      end;
    wpPreparing:
      begin
        { Inno shows this page twice: while PrepareToInstall runs, and again when it can't go on. }
        if WizardForm.PreparingLabel.Visible then
        begin
          BuildError;
          ShowScreen(ScreenError);
        end
        else
        begin
          BuildInstall;
          CancelBox.Visible := False;
          CancelText.Visible := False;
          ShowScreen(ScreenInstall);
        end;
      end;
  else
    if PageID = TextPage.ID then ShowScreen(ScreenWorld);
  end;
end;

{ ---- the steps of scripts/setup.js ---- }

procedure StartSetupSteps;
begin
  MarkStep(0, 'ok');
  SetProgress(FilesShare);
  CancelBox.Visible := False;
  CancelText.Visible := False;
end;

{ One line of setup.js: "@begin|<step>" or "@<ok, todo or warn>|<step>|<title>|<detail>"; the rest is log text. }
procedure SetupLine(const S: String; const Error, FirstLine: Boolean);
var
  Parts: TArrayOfString;
  I, N: Integer;
begin
  Log(S);
  if Error or WizardSilent or (Copy(S, 1, 1) <> '@') then Exit;
  Parts := StringSplit(Copy(S, 2, Length(S)), ['|'], stAll);
  if GetArrayLength(Parts) < 2 then Exit;
  for I := 1 to GetArrayLength(Steps) - 1 do
    if Steps[I].Id = Parts[1] then
    begin
      if Parts[0] = 'begin' then MarkStep(I, 'now')
      else
      begin
        MarkStep(I, Parts[0]);
        SetProgress(FilesShare + ((100 - FilesShare) * I) div (GetArrayLength(Steps) - 1));
      end;
    end;
  if ((Parts[0] = 'todo') or (Parts[0] = 'warn')) and (GetArrayLength(Parts) > 3) then
  begin
    N := GetArrayLength(Notes);
    SetArrayLength(Notes, N + 1);
    Notes[N].Kind := Parts[0];
    Notes[N].Title := Parts[2];
    Notes[N].Detail := Parts[3];
    if GetArrayLength(Parts) > 5 then
    begin
      Notes[N].Link := Parts[4];
      SetArrayLength(Notes[N].Folders, GetArrayLength(Parts) - 5);
      for I := 5 to GetArrayLength(Parts) - 1 do Notes[N].Folders[I - 5] := Parts[I];
      WatchStart := GetTickCount;
    end;
  end;
end;
