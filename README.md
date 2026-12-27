# NCM PixelBar Lyrics

把网易云音乐的逐行歌词显示在花再 Halo PixelBar 上。Windows x64 单文件体验版，无需安装 Node.js、npm、.NET 或开发工具。仅限本机验证，暂不公开发布。

## 第一次使用

1. 将 `NcmPixelBarLyrics.exe` 放在固定、可写、仅自己可修改的目录。沿用已验证的路径限制，请选 D 至 Z 盘的本地英文路径，例如 `D:\Apps\NcmPixelBarLyrics`。卸载插件前不要移动目录或删除 `.state`。
2. 从系统托盘完全退出网易云音乐。双击 EXE，阅读提示并确认安装。选择“否”会保留托盘图标，之后可右键选择“插件管理 → 安装插件”。
3. 看到安装成功提示后，直接双击桌面上原有的网易云音乐快捷方式，播放歌曲。无需手动设置环境变量。已打开的旧终端可能没有继承新路径，请避免从旧终端启动播放器。
4. 以后双击 EXE 即可。图标可能在通知区域的隐藏图标中。音箱或媒体会话尚未就绪时会在后台等待。

仅适配网易云音乐 3.1.22.204707 x64、BetterNCM 1.3.3、InfLink-rs 3.4.1 和一台 Halo PixelBar。屏幕初始配置需为白色时钟 04 或粉色时钟 03。

## 托盘操作

- **退出并恢复原屏**。首次播放时才接管屏幕，暂停、停止和关闭网易云均保留当前画面。请在音箱仍连接时从托盘退出。用户主动改屏后，本次运行停止写入，退出时保留用户设置。
- **查看运行日志**。打开 `.state\run.log`。无有效会话时先在网易云播放歌曲。切歌、时间轴未就绪或获取歌词失败时，屏幕可能暂时空白。
- **插件管理**。先从托盘完全退出网易云。修复只补回缺件或路径配置，卸载只移除归属和指纹匹配的组件。发现冲突请保留现场查看日志。
- 若断开 USB，请插回同一接口。异常退出或离线退出后，请在原目录重新启动工具。它会核对 `.state\screen.json`、进程、设备和屏幕状态，符合条件才会恢复原屏。

安装将向网易云目录添加 `msimg32.dll`，配置用户级 `BETTERNCM_PROFILE` 指向 EXE 旁的 `.state\betterncm`，并在其中安装 InfLink-rs。第三方代码在播放器内运行。归属记录位于 `.state\owner.json`。安装、修复及卸载会向 Windows 通知环境变化，不修改快捷方式，不自动重启播放器或资源管理器。

## 构建与诊断

使用官方 Windows x64 Node.js 22.24.0、pnpm 12.29.0、VS 2019 或更高版本的 C++ x64 Build Tools、Windows SDK、Python 3.11，以及系统自带的 curl 和 tar。在仓库根目录执行。

~~~powershell
# 本机 NVM 尚未激活时，仅为当前终端选择版本
$env:Path = "$env:NVM_HOME\nodejs\v22.24.0;$env:Path"
pnpm.cmd install --frozen-lockfile
pnpm.cmd build
~~~

构建会按需下载并校验锁定的头文件、导入库、延迟加载源文件和插件包，编译原生绑定与 TypeScript，运行离线测试、SEA 打包及隔离自检，输出 `dist\NcmPixelBarLyrics.exe`。构建不安装插件。单独运行 `pnpm.cmd test` 需要两个发行包已在 `plugins\` 下。[推送 CI](.github/workflows/build.yml) 执行相同构建。

~~~powershell
pnpm.cmd start help
pnpm.cmd start status
pnpm.cmd start
.\dist\NcmPixelBarLyrics.exe help | Out-Host
.\dist\NcmPixelBarLyrics.exe status | Out-Host
~~~

源码运行时使用仓库根目录的 `.state`，EXE 使用自身目录下的 `.state`。安装与卸载请使用同一目录的入口。保留 `start`、`status`、`recover`、`help` 和 `install|repair|uninstall --consent`。源码模式可输入 q 回车或 Ctrl+C 退出。GUI 版命令行输出可用管道读取，不传参数时进入托盘。

[Phase 5.1 构建与测试](docs/tray-sea.md) · [Phase 5 架构](docs/mvp.md) · [原版联调](docs/mvp-live.md) · [第三方来源与分发限制](THIRD_PARTY.md) · [历史研究](docs/README.md)
