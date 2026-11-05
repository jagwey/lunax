#ifndef AppVersion
  #define AppVersion "1.2.4"
#endif
#ifndef SourceDir
  #define SourceDir "..\dist\REI"
#endif

[Setup]
AppId={{0E4E1317-F369-4C43-8652-0595FD614613}
AppName=REI
AppVersion={#AppVersion}
AppPublisher=Jagwey
AppPublisherURL=https://github.com/jagwey/rei
AppSupportURL=https://github.com/jagwey/rei/issues
AppUpdatesURL=https://github.com/jagwey/rei/releases
DefaultDirName={localappdata}\Programs\REI
DefaultGroupName=REI
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
OutputDir=..\release
OutputBaseFilename=REI-Setup-{#AppVersion}
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\REI.exe
CloseApplications=yes
RestartApplications=no
LicenseFile=..\LICENSE
VersionInfoVersion={#AppVersion}

[Languages]
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"

[Tasks]
Name: "desktopicon"; Description: "Masaüstü kısayolu oluştur"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[INI]
Filename: "{app}\rei-install.ini"; Section: "Install"; Key: "Version"; String: "{#AppVersion}"

[Icons]
Name: "{group}\REI"; Filename: "{app}\REI.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\REI"; Filename: "{app}\REI.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\REI.exe"; Description: "REI'yi başlat"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\rei-install.ini"
