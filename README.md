# NCM PixelBar Lyrics

在花再 Halo PixelBar 上显示网易云音乐逐行歌词。仅提供 Windows x64 安装包，自带 Node.js。

## 下载安装包

从 [GitHub Releases](https://github.com/DavidingPlus/ncm-pixelbar-lyrics/releases) 的 **Assets** 下载同一版本的 `NCM-PixelBar-Lyrics-<版本>-x64.exe` 和同名 `.exe.sha256` 文件。首次正式发布后才有可下载的发行包。安装包**未签名**。在下载目录用 PowerShell 校验，以 `v0.1.2` 为例。

~~~powershell
$exe = 'NCM-PixelBar-Lyrics-0.1.2-x64.exe'
if ((Get-Content "$exe.sha256" -Raw -ErrorAction Stop).TrimEnd() -ne "$((Get-FileHash $exe -ErrorAction Stop).Hash)  $exe") {
    throw '校验失败，请勿安装'
}
~~~

## 首次安装

1. 确认使用网易云音乐 3.1.22.204707 x64 和一台 Halo PixelBar，音箱设为白色时钟 04 或粉色时钟 03。先从网易云托盘菜单完全退出播放器。
2. 校验通过后运行安装包，选择自己可写的本地空目录，确认插件部署。默认安装到 `%LOCALAPPDATA%\Programs\NCM PixelBar Lyrics`。
3. 从**原桌面快捷方式**打开网易云，播放歌曲。工具会自动启动，图标可能在通知区折叠栏。无需修改快捷方式、开机启动项或 PATH。安装前已打开的终端可能仍使用旧环境。

安装器会向已核验的客户端目录添加 `msimg32.dll`，设置用户级 `BETTERNCM_PROFILE`，在安装目录的 `.state\betterncm` 部署 InfLink-rs 3.4.1 和本项目的启动插件。BetterNCM 1.3.3 和这些插件会在播放器内运行。启动插件仅在主页面加载时调用外层 EXE。

路径包含中文等非 ASCII 字符时，会使用 `%LOCALAPPDATA%\NCM PixelBar Lyrics.profile` 目录联接访问同一配置。联接路径须为 ASCII，且文件系统允许创建联接。若条件不满足，请选用英文安装目录。

如果已有本工具的安装记录，请按下文直接升级。首次安装时，工具会拒绝接管其他来源的加载器、默认配置目录或插件路径。不要手动删除不明文件、归属记录或环境变量。

## 日常使用

- 播放时才接管屏幕。暂停、临时失去会话、最小化、隐藏到托盘均不会触发退出。切歌或时间轴尚未就绪时可能短暂空白。托盘可查看状态、日志和版本。
- **网易云完全退出**后自动恢复原屏并退出。选工具托盘的**退出并恢复原屏**只退出歌词工具。当前网易云进程内不会自动重开，双击安装目录外层 `NCM PixelBar Lyrics.exe` 可手动重开。下次启动网易云重新自动运行。
- 主动改屏后，工具停止写入并保留新设置。USB 断开时请插回原接口。若退出时设备离线，请保留 `.state\screen.json`，接回原音箱后从同一目录重新启动。只有设备、快照、进程和屏幕状态符合条件才会恢复。问题记录在 `.state\run.log`。

## 升级、修复和卸载

先从网易云托盘**完全退出**播放器，保持音箱连接。安装程序会请求本目录的歌词进程安全退出。

- **升级**时直接运行新版安装包，保留自动选中的原目录，无需先卸载。安装器沿用用户配置、环境变量和目录联接，校验正常的 BetterNCM 和 InfLink-rs 不会重新部署。升级后从原快捷方式启动网易云。
- **修复**时在原目录重跑安装包，可补回缺失组件。要更换安装目录，请先卸载。
- **卸载**时在 Windows“设置 → 应用 → 已安装的应用”中选择 NCM PixelBar Lyrics，或运行安装目录的 `unins000.exe`。卸载器核对归属记录、文件摘要和联接目标，处理遗留的屏幕快照，移除本工具部署的组件和用户变量。自行添加的插件和个人配置会留在原目录，卸载后本工具提供的加载器不再运行。

如发现归属冲突、受管文件被修改或原屏无法恢复，请保留现场，根据错误提示处理后再试。

## 安装目录

| 位置 | 用途 |
| --- | --- |
| `NCM PixelBar Lyrics.exe` | 双击入口，启动成功后立即退出 |
| `runtime\NCM PixelBar Lyrics.exe` | 改名并更换产品信息和图标的 Node.js 22.24.0 副本，唯一常驻应用进程 |
| `app\` | TypeScript 编译出的 CommonJS 文件及校验清单 |
| `native\` | `gsm.node` 包含 GSMTC、Windows 接口和托盘，`hid.node` 负责设备通信 |
| `plugins\` | 安装和修复时使用的两个原始插件包，启动插件由部署代码按安装路径生成 |
| `licenses\`、[THIRD_PARTY.md](THIRD_PARTY.md) | 第三方许可和来源 |
| `.state\` | 运行时创建，保存插件配置、归属记录、日志和屏幕快照 |

## 构建与诊断

使用官方 Windows x64 Node.js 22.24.0、pnpm 12.29.0、VS 2019 16.11 或更高版本的 C++ x64 Build Tools、Windows SDK、Python 3.11，以及系统自带的 curl 和 tar。在仓库根目录执行。

~~~powershell
# 本机 NVM 尚未激活时，仅为当前终端选择版本
$env:Path = "$env:NVM_HOME\nodejs\v22.24.0;$env:Path"
pnpm.cmd install --frozen-lockfile
pnpm.cmd build
~~~

构建按需下载并校验锁定的插件和原生编译资源。先执行 `pnpm test`（TypeScript 类型检查、编译和离线回归），再编译启动器与原生模块，在带中文和空格的临时目录中自检。`dist\NCM PixelBar Lyrics\` 仅供内部调试，重建前请退出正在使用此目录的工具。构建不安装插件。单独运行 `pnpm.cmd test` 需要两个插件包已在 `plugins\` 下。

制作安装包需 Inno Setup 6（本机和 CI 选用 6.7.4）。构建脚本会查找 PATH、默认安装位置和 Scoop 的 `innosetup-np` 目录，也可指定 ISCC.exe。`setup` 执行完整构建后从干净的自检目录打包，排除本机调试状态。默认生成 `dist\NCM-PixelBar-Lyrics-0.0.0-dev-x64.exe` 和同名 `.exe.sha256`，不生成便携版 ZIP。

~~~powershell
# 非默认位置时设置
# $env:ISCC = 'D:\Tools\Inno Setup 6\ISCC.exe'
python -B -m unittest discover -s tests
pnpm.cmd run setup
~~~

### 自动构建与版本发布

- [Build](.github/workflows/build.yml) 在分支推送时执行 `pnpm build`，包含 `pnpm test` 和内部目录自检，不打安装包。
- [Release](.github/workflows/release.yml) 通过 `pnpm run setup` 复用同一构建流程。选择 **Actions → Release → Run workflow** 可获取含开发版安装包及校验文件的 `windows-x64` Artifact。手动运行不会发布 Release。

正式版本只取自推送的 Git Tag。构建脚本通过 `RELEASE_TAG` 接收小写 `vX.Y.Z`，每段为 0 至 65535 的十进制整数，不允许多余的前导零。无标签时为 `0.0.0-dev`。发布前无需改版本文件。首次发布请先按[操作指南](docs/release.md)完成手动构建和本机验收，然后在已核对的提交上执行以下命令（以 `v0.1.2` 为例）。

~~~powershell
git tag v0.1.2
git push origin v0.1.2
~~~

只有标签构建及校验全部成功，工作流才会创建同名 Release，附安装包、SHA-256 文件、自动生成的更新说明和未签名提示。

### 诊断命令

~~~powershell
pnpm.cmd start help
pnpm.cmd start status
pnpm.cmd start
$dir = '.\dist\NCM PixelBar Lyrics'
& "$dir\NCM PixelBar Lyrics.exe" help | Out-Host
& "$dir\runtime\NCM PixelBar Lyrics.exe" "$dir\app\app\main.js" status
~~~

源码调试命令只部署 BetterNCM 和 InfLink-rs，手动运行 `pnpm.cmd start`。源码使用仓库根目录的 `.state`，构建产物使用启动器旁的 `.state`。请勿与安装环境混用。启动器的退出码只反映进程创建结果。需要命令最终退出码或交互式 `start` 时，按上例直接运行内置运行时和入口脚本。

[Phase 5.4 验收及发行指南](docs/release.md) · [后续待办](TODO.md) · [Phase 5.3 验收](docs/installation.md) · [Phase 5.1 基线](docs/tray-sea.md) · [Phase 5 架构](docs/mvp.md) · [原版联调](docs/mvp-live.md) · [历史研究](docs/README.md)
