; ============================================================
; Lunax - Windows installer (Inno Setup 6), builds dist\Lunax-Setup.exe
;
;   iscc /DAppVersion=3.3.0 packaging\windows\lunax-setup.iss
;
; Per-user installer (PrivilegesRequired=lowest) targeting
; {localappdata}\Programs\Lunax and Lunax.exe / open-lunax.vbs.
; Preserves existing user brain data and migrates legacy REI shortcuts cleanly.
; UTF-8 WITH BOM required by Inno Setup 6 for Turkish strings.
; ============================================================

#ifndef AppVersion
  #define AppVersion "3.3.0"
#endif

[Setup]
AppId={{B4E7F190-3A6D-4D2C-8E51-9C2F7A1E6D40}
AppName=Lunax
AppVersion={#AppVersion}
AppVerName=Lunax {#AppVersion}
AppPublisher=Jagwey
AppPublisherURL=https://github.com/jagwey/lunax
AppSupportURL=https://github.com/jagwey/lunax/issues
DefaultDirName={localappdata}\Programs\Lunax
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\..\dist
OutputBaseFilename=Lunax-Setup
SetupIconFile=..\assets\rei.ico
UninstallDisplayIcon={app}\rei.ico
UninstallDisplayName=Lunax
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=no
ShowLanguageDialog=auto
WizardImageFile=..\assets\wizard-100.bmp,..\assets\wizard-125.bmp,..\assets\wizard-150.bmp,..\assets\wizard-175.bmp,..\assets\wizard-200.bmp,..\assets\wizard-225.bmp,..\assets\wizard-250.bmp
WizardSmallImageFile=..\assets\wizard-small-100.bmp,..\assets\wizard-small-125.bmp,..\assets\wizard-small-150.bmp,..\assets\wizard-small-175.bmp,..\assets\wizard-small-200.bmp,..\assets\wizard-small-225.bmp,..\assets\wizard-small-250.bmp
WizardImageStretch=no
VersionInfoCompany=Jagwey
VersionInfoDescription=Lunax Masaüstü Kurulumu
VersionInfoProductName=Lunax
VersionInfoVersion={#AppVersion}
#ifdef Sign
SignTool=lunax
SignedUninstaller=yes
#endif

[Languages]
#if FileExists(AddBackslash(CompilerPath) + "Languages\Turkish.isl")
Name: "tr"; MessagesFile: "compiler:Languages\Turkish.isl"; InfoBeforeFile: "before-install.en.txt"
#endif
Name: "en"; MessagesFile: "compiler:Default.isl"; InfoBeforeFile: "before-install.en.txt"

[CustomMessages]
tr.DesktopIconTask=Masaüstüne Lunax simgesi ekle
tr.AutostartTask=Windows oturum açılışında Lunax'ı otomatik başlat
tr.BrainsTask=Yapay zekâ komut satırı araçlarını kur (Claude Code, Codex, Antigravity)
tr.LaunchNow=Lunax'ı şimdi aç
tr.StopApp=Lunax'ı durdur
tr.Bootstrapping=Bu bilgisayar denetleniyor ve eksik bileşenler kuruluyor. Bu işlem birkaç dakika sürebilir.
tr.StepGit=Adım 1/5: Git denetleniyor
tr.StepClone=Adım 2/5: Lunax hazırlanıyor veya indiriliyor
tr.StepPython=Adım 3/5: Python denetleniyor
tr.StepLibs=Adım 4/5: Python kütüphaneleri kuruluyor (en uzun adım)
tr.StepBrains=Adım 5/5: Yapay zekâ motorları kuruluyor (Claude Code, Codex, Antigravity)
tr.StepFinish=Neredeyse bitti: kurulum tamamlanıyor
tr.BootstrapFailed=Kurulum tamamlanamadı:%n%n%1%n%nSorunu giderip Lunax-Setup.exe dosyasını yeniden çalıştırın; tamamlanan adımlar atlanır.%n%nTam günlük: %2
tr.BootstrapNoDetail=Kurulum adımlarından biri hata bildirdi.
tr.NotFinishedTitle=Lunax henüz tam kurulmadı
tr.NotFinishedText=Bir kurulum adımı tamamlanamadı. Lunax-Setup.exe dosyasını yeniden çalıştırın; tamamlanan adımlar atlanır.%n%nGünlük: %1
tr.DataKept=Lunax bu bilgisayardan kaldırıldı.%n%nVerileriniz (beyin notları, hafıza, ayarlar) şu klasörde korundu:%n%1%n%nHer şeyi kalıcı olarak silmek isterseniz bu klasörü elle silebilirsiniz.
en.DesktopIconTask=Put a Lunax icon on the Desktop
en.AutostartTask=Start Lunax when I sign in to Windows
en.BrainsTask=Install the AI command-line tools from their vendors (Claude Code, Codex, Antigravity)
en.LaunchNow=Open Lunax now
en.StopApp=Stop Lunax
en.Bootstrapping=Checking this computer and installing what is missing. This takes a few minutes.
en.StepGit=Step 1 of 5: checking Git
en.StepClone=Step 2 of 5: preparing or downloading Lunax
en.StepPython=Step 3 of 5: checking Python
en.StepLibs=Step 4 of 5: installing Python libraries (the longest step)
en.StepBrains=Step 5 of 5: installing the AI engines (Claude Code, Codex, Antigravity)
en.StepFinish=Almost done: finishing up
en.BootstrapFailed=Setup did not finish:%n%n%1%n%nFix it, then run Lunax-Setup.exe again: steps already done are skipped.%n%nFull log: %2
en.BootstrapNoDetail=One of the install steps reported an error.
en.NotFinishedTitle=Lunax is not installed yet
en.NotFinishedText=One install step did not finish. Run Lunax-Setup.exe again: steps already done are skipped.%n%nLog: %1
en.DataKept=Lunax was removed from this computer.%n%nYour data (brain notes, memory, settings) is kept in:%n%1%n%nDelete that folder by hand if you want everything gone.

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopIconTask}"
Name: "autostart"; Description: "{cm:AutostartTask}"
Name: "brains"; Description: "{cm:BrainsTask}"

[Files]
Source: "bootstrap.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\assets\rei.ico"; DestDir: "{app}"; Flags: ignoreversion
; Full PyInstaller Lunax.exe bundle staged into packaging\windows\app before ISCC.
Source: "app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist

[Icons]
Name: "{autoprograms}\Lunax"; Filename: "{code:LaunchTarget}"; Parameters: "{code:LaunchParams}"; WorkingDir: "{code:CodeDir}"; IconFilename: "{app}\rei.ico"
Name: "{autodesktop}\Lunax"; Filename: "{code:LaunchTarget}"; Parameters: "{code:LaunchParams}"; WorkingDir: "{code:CodeDir}"; IconFilename: "{app}\rei.ico"; Tasks: desktopicon
Name: "{autoprograms}\{cm:StopApp}"; Filename: "{code:CodeDir}\stop-lunax.bat"; WorkingDir: "{code:CodeDir}"; IconFilename: "{app}\rei.ico"

[Run]
Filename: "{code:LaunchTarget}"; Parameters: "{code:LaunchParams}"; Description: "{cm:LaunchNow}"; Flags: postinstall nowait skipifsilent; Check: BootstrapOk

[InstallDelete]
; Clean up legacy REI shortcuts on upgrade
Type: files; Name: "{autodesktop}\REI.lnk"
Type: files; Name: "{autoprograms}\REI.lnk"
Type: files; Name: "{autoprograms}\Stop REI.lnk"

[UninstallDelete]
Type: files; Name: "{app}\install.log"

[Code]
const
  WM_VSCROLL = $0115;
  SB_BOTTOM = 7;

var
  BootOk: Boolean;
  BootMemo: TNewMemo;
  BootLogFile: String;
  BootLastError: String;

{ Prefer %USERPROFILE%\Lunax; preserve existing legacy %USERPROFILE%\Rei checkout if present. }
function CodeDir(Param: String): String;
var
  LunaxDir, LegacyDir: String;
begin
  LunaxDir := ExpandConstant('{%USERPROFILE}') + '\Lunax';
  LegacyDir := ExpandConstant('{%USERPROFILE}') + '\Rei';
  if DirExists(LunaxDir) then
    Result := LunaxDir
  else if DirExists(LegacyDir) then
    Result := LegacyDir
  else
    Result := LunaxDir;
end;

function LaunchTarget(Param: String): String;
var
  BundledExe, RootExe: String;
begin
  BundledExe := ExpandConstant('{app}\app\Lunax.exe');
  RootExe := CodeDir('') + '\Lunax.exe';
  if FileExists(RootExe) or FileExists(BundledExe) then
    Result := RootExe
  else
    Result := ExpandConstant('{sys}\wscript.exe');
end;

function LaunchParams(Param: String): String;
begin
  if LowerCase(ExtractFileName(LaunchTarget(''))) = 'wscript.exe' then
    Result := '//nologo "' + CodeDir('') + '\open-lunax.vbs"'
  else
    Result := '';
end;

function BootstrapOk: Boolean;
begin
  Result := BootOk;
end;

function PowerShellExe: String;
begin
  Result := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
end;

procedure InitializeWizard;
begin
  BootMemo := TNewMemo.Create(WizardForm);
  BootMemo.Parent := WizardForm.InstallingPage;
  BootMemo.Left := WizardForm.ProgressGauge.Left;
  BootMemo.Top := WizardForm.ProgressGauge.Top + WizardForm.ProgressGauge.Height + ScaleY(12);
  BootMemo.Width := WizardForm.ProgressGauge.Width;
  BootMemo.Height := WizardForm.InnerNotebook.Height - BootMemo.Top;
  BootMemo.Anchors := [akLeft, akTop, akRight, akBottom];
  BootMemo.ScrollBars := ssVertical;
  BootMemo.ReadOnly := True;
  BootMemo.WordWrap := True;
  BootMemo.Font.Name := 'Consolas';
  BootMemo.Visible := False;
end;

function StepCaption(const U: String): String;
begin
  Result := '';
  if Pos('[A]', U) = 1 then Result := CustomMessage('StepGit')
  else if Pos('[B]', U) = 1 then Result := CustomMessage('StepClone')
  else if Pos('[1]', U) = 1 then Result := CustomMessage('StepPython')
  else if Pos('[2]', U) = 1 then Result := CustomMessage('StepLibs')
  else if Pos('[3]', U) = 1 then Result := CustomMessage('StepBrains')
  else if (Pos('[4]', U) = 1) or (Pos('[5]', U) = 1) then Result := CustomMessage('StepFinish');
end;

procedure BootLine(const S: String; const Error, FirstLine: Boolean);
var
  T, U, Cap: String;
  A: TArrayOfString;
begin
  T := TrimRight(S);
  if (Length(T) > 0) and (Ord(T[1]) = $FEFF) then
    Delete(T, 1, 1);
  SetArrayLength(A, 1);
  A[0] := T;
  SaveStringsToUTF8File(BootLogFile, A, True);
  U := Trim(T);
  if U = '' then
    Exit;
  BootMemo.Lines.Add(T);
  SendMessage(BootMemo.Handle, WM_VSCROLL, SB_BOTTOM, 0);
  if Pos('[LOI]', U) = 1 then
    BootLastError := Trim(Copy(U, 6, Length(U)));
  Cap := StepCaption(U);
  if Cap <> '' then
    WizardForm.StatusLabel.Caption := Cap;
  WizardForm.FilenameLabel.Caption := U;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  rc: Integer;
  args, why: String;
  ran: Boolean;
begin
  if CurStep = ssPostInstall then
  begin
    BootLogFile := ExpandConstant('{app}\install.log');
    DeleteFile(BootLogFile);
    BootLastError := '';
    WizardForm.StatusLabel.Caption := CustomMessage('Bootstrapping');
    WizardForm.FilenameLabel.Caption := '';
    WizardForm.ProgressGauge.Style := npbstMarquee;
    BootMemo.Lines.Clear;
    BootMemo.Visible := True;
    args := '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\bootstrap.ps1') +
            '" -Dir "' + CodeDir('') + '" -NoPause';
    if not WizardIsTaskSelected('autostart') then
      args := args + ' -NoAutostart';
    if not WizardIsTaskSelected('brains') then
      args := args + ' -SkipCli';
    rc := -1;
    try
      ran := ExecAndLogOutput(PowerShellExe, args, '', SW_SHOWNORMAL, ewWaitUntilTerminated, rc, @BootLine);
    except
      Log(GetExceptionMessage);
      ran := Exec(PowerShellExe, args + ' -LogFile "' + BootLogFile + '"', '', SW_SHOW, ewWaitUntilTerminated, rc);
    end;
    BootOk := ran and (rc = 0);
    WizardForm.ProgressGauge.Style := npbstNormal;
    WizardForm.FilenameLabel.Caption := '';
    if not BootOk then
    begin
      why := BootLastError;
      if why = '' then
        why := CustomMessage('BootstrapNoDetail');
      SuppressibleMsgBox(FmtMessage(CustomMessage('BootstrapFailed'), [why, BootLogFile]), mbError, MB_OK, IDOK);
    end;
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if (CurPageID = wpFinished) and (not BootOk) then
  begin
    WizardForm.FinishedHeadingLabel.Caption := CustomMessage('NotFinishedTitle');
    WizardForm.FinishedLabel.Caption := FmtMessage(CustomMessage('NotFinishedText'), [BootLogFile]);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  rc: Integer;
  stopScript: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    stopScript := CodeDir('') + '\stop-lunax.ps1';
    if not FileExists(stopScript) then
      stopScript := CodeDir('') + '\stop-rei.ps1';
    if FileExists(stopScript) then
      Exec(PowerShellExe, '-NoProfile -ExecutionPolicy Bypass -File "' + stopScript + '"', '', SW_HIDE, ewWaitUntilTerminated, rc);
    RegDeleteValue(HKEY_CURRENT_USER, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Lunax');
    RegDeleteValue(HKEY_CURRENT_USER, 'Software\Microsoft\Windows\CurrentVersion\Run', 'Rei');
  end;
  if CurUninstallStep = usPostUninstall then
    SuppressibleMsgBox(FmtMessage(CustomMessage('DataKept'), [CodeDir('')]), mbInformation, MB_OK, IDOK);
end;
