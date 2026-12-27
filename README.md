# NCM PixelBar Lyrics

把网易云音乐的逐行歌词显示在花再 Halo PixelBar 上。Windows x64 便携体验版自带运行时，无需安装 Node.js 或配置 PATH。仅限本机验证，暂不公开发布。

## 第一次使用

1. 将 **NCM PixelBar Lyrics.zip** 完整解压到只有自己可修改的本地目录，例如 `D:\应用程序\NCM PixelBar Lyrics`。保留全部子目录。
2. 从系统托盘完全退出网易云音乐。双击解压目录**最外层的 `NCM PixelBar Lyrics.exe`**，阅读提示并确认安装。选择“否”会保留托盘图标，之后可右键选择“插件管理 → 安装插件”。
3. 看到安装成功提示后，直接双击桌面上原有的网易云音乐快捷方式，播放歌曲。无需手动设置环境变量。已打开的旧终端可能没有继承新路径，请避免从旧终端启动播放器。
4. 以后双击 EXE 即可。图标可能在通知区域的隐藏图标中。音箱或媒体会话尚未就绪时会在后台等待。

仅适配网易云音乐 3.1.22.204707 x64、BetterNCM 1.3.3、InfLink-rs 3.4.1 和一台 Halo PixelBar。屏幕初始配置需为白色时钟 04 或粉色时钟 03。

## 使用说明

- **退出并恢复原屏**。首次播放时才接管屏幕，暂停、停止和关闭网易云均保留当前画面。请在音箱仍连接时从托盘退出。用户主动改屏后，本次运行停止写入，退出时保留用户设置。
- **查看运行日志**。打开 `.state\run.log`。无有效会话时先在网易云播放歌曲。切歌、时间轴未就绪或获取歌词失败时，屏幕可能暂时空白。
- **插件管理**。先从托盘完全退出网易云。修复只补回缺件或路径配置，卸载只移除归属和指纹匹配的组件。发现冲突请保留现场查看日志。
- **关于**。查看工具和插件版本。
- 若断开 USB，请插回同一接口。异常退出或离线退出后，请在原目录重新启动工具。它会核对 `.state\screen.json`、进程、设备和屏幕状态，符合条件才会恢复原屏。

安装将向网易云目录添加 `msimg32.dll`，配置用户级 `BETTERNCM_PROFILE` 指向 EXE 旁的 `.state\betterncm`，并在其中安装 InfLink-rs。第三方代码在播放器内运行。归属记录位于 `.state\owner.json`。安装、修复及卸载会向 Windows 通知环境变化，不修改快捷方式，不自动重启播放器或资源管理器。

BetterNCM 1.3.3 在中文路径下无法正常解包插件。发行路径含非 ASCII 字符时，工具会创建目录联接 `%LOCALAPPDATA%\NCM PixelBar Lyrics.profile`，让播放器通过这个英文路径访问原目录。插件和配置仍保存在 `.state` 中。此时要求本机 `%LOCALAPPDATA%` 路径只含 ASCII 字符且支持创建目录联接。若不满足，请选用英文目录。卸载会校验并移除本工具创建的联接。

## 移动与卸载

未安装插件时可直接移动整个目录。已安装插件时，先完全退出网易云，再从本工具托盘选择“退出并恢复原屏”。将整个目录连同 `.state` 一起移动。在新位置启动工具，选择“插件管理 → 修复插件”并确认，成功后再从原快捷方式打开网易云。修复会更新用户级插件路径和归属记录。旧位置仍有 `.state` 时，副本不会接管原有安装。

要移除工具，请先完全退出网易云，在本工具托盘卸载插件，再选择“退出并恢复原屏”。确认没有待恢复的快照或需保留的个人文件后再删除目录。若旧版仍装有插件，先用旧版在原目录卸载。

## 发行目录

| 位置 | 用途 |
| --- | --- |
| `NCM PixelBar Lyrics.exe` | 双击入口，启动成功后立即退出 |
| `runtime\NCM PixelBar Lyrics.exe` | 改名并更换产品信息和图标的 Node.js 22.24.0 副本，唯一常驻应用进程 |
| `app\` | TypeScript 编译出的 CommonJS 文件及校验清单 |
| `native\` | `gsm.node` 包含 GSMTC、Windows 接口和托盘，`hid.node` 负责设备通信 |
| `plugins\` | 安装和修复时使用的两个原始插件包 |
| `licenses\`、[THIRD_PARTY.md](THIRD_PARTY.md) | 第三方许可和来源 |
| `.state\` | 运行时创建，保存插件配置、归属记录、日志和屏幕快照 |

## 构建与诊断

使用官方 Windows x64 Node.js 22.24.0、pnpm 12.29.0、VS 2019 或更高版本的 C++ x64 Build Tools、Windows SDK、Python 3.11，以及系统自带的 curl 和 tar。在仓库根目录执行。

~~~powershell
# 本机 NVM 尚未激活时，仅为当前终端选择版本
$env:Path = "$env:NVM_HOME\nodejs\v22.24.0;$env:Path"
pnpm.cmd install --frozen-lockfile
pnpm.cmd build
~~~

构建会按需下载并校验锁定的头文件、导入库、延迟加载源文件和插件包，编译启动器、原生绑定和 TypeScript，运行离线测试，再在带中文和空格的临时目录中自检。输出 `dist\NCM PixelBar Lyrics\` 及 `dist\NCM PixelBar Lyrics.zip`。ZIP 从干净的临时目录生成，不含运行状态。重建前请退出正在使用此目录的工具。构建不安装插件。单独运行 `pnpm.cmd test` 需要两个插件包已在 `plugins\` 下。[推送 CI](.github/workflows/build.yml) 执行相同构建。

~~~powershell
pnpm.cmd start help
pnpm.cmd start status
pnpm.cmd start
$dir = '.\dist\NCM PixelBar Lyrics'
& "$dir\NCM PixelBar Lyrics.exe" help | Out-Host
& "$dir\runtime\NCM PixelBar Lyrics.exe" "$dir\app\app\main.js" status
~~~

源码运行时使用仓库根目录的 `.state`，便携版使用启动器旁的 `.state`。请勿混用两套状态。保留 `start`、`status`、`recover`、`help` 和 `install|repair|uninstall --consent`。无参数启动便携版进入托盘。启动器的退出码只反映进程创建结果。需要命令最终退出码或交互式 `start` 时，按上例直接运行内置运行时和入口脚本。

[Phase 5.2 验收](docs/portable.md) · [Phase 5.1 基线](docs/tray-sea.md) · [Phase 5 架构](docs/mvp.md) · [原版联调](docs/mvp-live.md) · [历史研究](docs/README.md)
