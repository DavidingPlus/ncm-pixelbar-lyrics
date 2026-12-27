#define Name "NCM PixelBar Lyrics"
#define Exe Name + ".exe"
#define Launcher Stage + "\" + Exe
#define Version GetStringFileInfo(Launcher, "ProductVersion")

[Setup]
AppId=NcmPixelBarLyrics
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name} {#Version}
VersionInfoVersion={#GetVersionNumbersString(Launcher)}
DefaultDirName={localappdata}\Programs\{#Name}
DisableDirPage=no
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
CloseApplications=no
RestartApplications=no
AllowUNCPath=no
AllowNetworkDrive=no
UninstallDisplayIcon={app}\{#Exe}
OutputBaseFilename=ncm-pixelbar-lyrics-v{#Version}-x64
SetupIconFile=..\.build\icon.ico
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern

[Messages]
SetupWindowTitle=安装 %1
UninstallAppFullTitle=卸载 %1
ButtonBack=上一步(&B)
ButtonNext=下一步(&N)
ButtonWizardBrowse=浏览(&R)…
ButtonNewFolder=新建文件夹(&M)
BrowseDialogTitle=选择目录
BrowseDialogLabel=请选择安装位置，然后点击“确定”。
ButtonOK=确定
ButtonYes=是(&Y)
ButtonNo=否(&N)
DirExists=目录已存在。是否继续使用此目录？%n%n%1
ButtonInstall=安装(&I)
ButtonCancel=取消
ButtonFinish=完成(&F)
WizardSelectDir=选择安装目录
SelectDirDesc=将 [name] 安装到哪个目录？
SelectDirLabel3=请使用当前用户可写的本地目录。升级或修复请保留原安装位置。
SelectDirBrowseLabel=点击“浏览”更改目录，点击“下一步”继续。
DiskSpaceMBLabel=至少需要 [mb] MB 可用空间。
WizardReady=准备安装
ReadyLabel1=请先从系统托盘完全退出网易云音乐。安装程序会安全退出本目录的歌词工具。
ReadyLabel2a=点击“安装”即同意在网易云目录添加 msimg32.dll，部署 BetterNCM 1.3.3、InfLink-rs 3.4.1 和启动插件，设置用户级 BETTERNCM_PROFILE。中文路径将使用目录联接。升级时沿用正常的组件和配置。第三方代码会在播放器内运行。
ReadyMemoDir=安装目录
WizardInstalling=正在安装
WizardPreparing=正在准备安装
PreparingDesc=正在检查网易云音乐和插件环境。
CannotContinue=暂时无法继续，请取消安装后重试。
InstallingLabel=正在安装 [name] 及插件，请稍候。
StatusCreateDirs=正在创建目录…
StatusExtractFiles=正在解压文件…
StatusSavingUninstall=正在保存卸载信息…
StatusRollback=正在回滚更改…
FinishedHeadingLabel=安装完成
FinishedLabelNoIcons=请从原有快捷方式启动网易云音乐。播放歌曲时，歌词工具将自动接管音箱屏幕。
ClickFinish=点击“完成”关闭安装程序。
ConfirmUninstall=请先从系统托盘完全退出网易云音乐。是否安全退出 %1、恢复原屏并移除本工具部署的插件和程序？
WizardUninstalling=正在卸载
UninstallStatusLabel=正在移除 %1，请稍候。
StatusUninstalling=正在卸载 %1…
UninstalledAll=已卸载 %1。

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs

[UninstallDelete]
Type: files; Name: "{app}\.state\run.log"
Type: files; Name: "{app}\.state\stopped"
Type: dirifempty; Name: "{app}\.state"
Type: dirifempty; Name: "{app}"

[Code]
var
  SourceDir: String;
  Fresh, Created, Rollback: Boolean;

function RunManager(Command: String): String;
var
  Code: Integer;
  Output: TExecOutput;
begin
  Result := '';
  if not ExecAndCaptureOutput(SourceDir + '\runtime\{#Exe}',
    '"' + SourceDir + '\app\app\main.js" ' + Command + ' --consent "' + ExpandConstant('{app}') + '"',
    SourceDir, SW_HIDE, ewWaitUntilTerminated, Code, Output) then
    Result := SysErrorMessage(Code)
  else if Code <> 0 then begin
    Result := '操作失败。请完全退出网易云音乐，检查插件归属和音箱连接后重试。';
    if GetArrayLength(Output.StdErr) > 0 then
      Result := Result + #13#10 + Output.StdErr[0];
  end;
  Log(Command + ' ' + Result);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Previous, Target: String;
  Entry: TFindRec;
begin
  Previous := GetPreviousData('Location', '');
  Target := ExpandConstant('{app}');
  Fresh := Previous = '';
  Created := not DirExists(Target);
  if not Fresh then begin
    if CompareText(Previous, Target) <> 0 then
      Result := '请在原目录升级或修复，或先卸载已安装的版本。';
  end else if not Created then begin
    if FindFirst(Target + '\*', Entry) then try
      repeat
        if (Entry.Name <> '.') and (Entry.Name <> '..') then begin
          Result := '首次安装请选择空目录，避免覆盖已有文件。';
          Break;
        end;
      until not FindNext(Entry);
    finally
      FindClose(Entry);
    end;
  end;
  if Result <> '' then Exit;
  if SourceDir = '' then begin
    ExtractTemporaryFiles('{app}\*');
    SourceDir := ExpandConstant('{tmp}\') + '{app}';
  end;
  if Created and not ForceDirectories(Target) then begin
    Result := '无法创建安装目录。';
    Exit;
  end;
  Result := RunManager('setup');
  Rollback := Fresh and (Result = '');
  if Created and (Result <> '') then RemoveDir(Target);
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'Location', ExpandConstant('{app}'));
end;

procedure CurStepChanged(Step: TSetupStep);
begin
  if Step = ssPostInstall then Rollback := False;
end;

procedure DeinitializeSetup;
begin
  if Rollback then begin
    if RunManager('remove') = '' then begin
      RemoveDir(ExpandConstant('{app}\.state'));
      if Created then RemoveDir(ExpandConstant('{app}'));
    end;
  end;
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var
  Error: String;
begin
  if Step = usUninstall then begin
    SourceDir := ExpandConstant('{app}');
    Error := RunManager('remove');
    if Error <> '' then begin
      SuppressibleMsgBox(Error, mbError, MB_OK, IDOK);
      Abort;
    end;
  end;
end;
