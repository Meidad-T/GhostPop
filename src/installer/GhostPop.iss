; GhostPop installer (Inno Setup 6). Built automatically by .github/workflows/build-windows.yml.
; Installs per-user (no admin prompt) into %LOCALAPPDATA%\Programs\GhostPop.

#ifndef AppDir
  #define AppDir "..\..\build\app"
#endif
#ifndef MyVersion
  #define MyVersion "1.0.0"
#endif

[Setup]
AppId={{9C4E2B71-3D5A-4F86-B1E2-7A0D5C3F8E19}
AppName=GhostPop
AppVersion={#MyVersion}
AppVerName=GhostPop {#MyVersion}
AppPublisher=GhostPop
DefaultDirName={localappdata}\Programs\GhostPop
DefaultGroupName=GhostPop
DisableWelcomePage=no
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
OutputBaseFilename=GhostPop-Setup
SetupIconFile=..\GhostPop\Assets\ghost.ico
UninstallDisplayIcon={app}\GhostPop.exe
UninstallDisplayName=GhostPop
WizardStyle=modern
WizardImageFile=wizard-100.bmp,wizard-200.bmp
WizardSmallImageFile=wizard-small-100.bmp,wizard-small-200.bmp
Compression=lzma2/max
SolidCompression=yes
CloseApplications=no
RestartApplications=no
ShowLanguageDialog=no
VersionInfoVersion={#MyVersion}
VersionInfoProductName=GhostPop
VersionInfoDescription=GhostPop Setup

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel1=Welcome to GhostPop
WelcomeLabel2=GhostPop shows big reminder pop-ups on top of everything, at the exact time you choose.%n%nIt starts by itself with Windows and waits quietly next to the clock, so your reminders work even when its window is closed.%n%nSetup only takes a few seconds.
ClickNext=Click Install to continue, or Cancel to exit Setup.
FinishedHeadingLabel=GhostPop is ready!
FinishedLabelNoIcons=GhostPop is installed.
FinishedLabel=GhostPop is installed. You'll find it on your desktop and in the Start menu.

[Files]
Source: "{#AppDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.pdb,*.xml"

[Icons]
Name: "{autoprograms}\GhostPop"; Filename: "{app}\GhostPop.exe"; Comment: "Reminders that pop up on top of everything"
Name: "{autodesktop}\GhostPop"; Filename: "{app}\GhostPop.exe"; Comment: "Reminders that pop up on top of everything"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "GhostPop"; ValueData: """{app}\GhostPop.exe"" --background"; Flags: uninsdeletevalue

[Run]
; Start the background reminder service right away (also covers upgrades), then offer to open the window.
Filename: "{app}\GhostPop.exe"; Parameters: "--background"; Flags: nowait skipifsilent
Filename: "{app}\GhostPop.exe"; Description: "Open GhostPop now"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\GhostPop"

[Code]
procedure StopGhostPop();
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM GhostPop.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(500);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopGhostPop();
  Result := '';
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  // All pages between Welcome and installing are skipped, so the Welcome button starts the install.
  if CurPageID = wpWelcome then
    WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
end;

function InitializeUninstall(): Boolean;
begin
  StopGhostPop();
  Result := True;
end;
