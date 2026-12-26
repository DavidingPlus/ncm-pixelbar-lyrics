# ncm-pixelbar-lyrics

网易云音乐与花再 Halo PixelBar 音箱的轻量级实时歌词同步工具。

当前提供 Windows x64 **Node.js 源码运行版**，支持逐行显示歌词。独立 EXE 打包待讨论。插件发行文件放在项目 `plugins/` 内，构建和启动均不会安装插件。

仅适配本机网易云音乐 3.1.22.204707 x64、BetterNCM 1.3.3、InfLink-rs 3.4.1 和一台花再 Halo PixelBar。未经确认请勿执行部署命令。

## 构建

使用官方 Windows x64 Node.js 22.24.0、pnpm 12.29.0、VS 2019 或更高版本的 C++ x64 Build Tools、Windows SDK、Python 3.11，以及 Windows 自带的 curl 和 tar。在项目根目录执行。

~~~powershell
# 本机 NVM 尚未激活时，仅为当前终端选择版本
$env:Path = "$env:NVM_HOME\nodejs\v22.24.0;$env:Path"
node -v
pnpm.cmd --version
pnpm.cmd install --frozen-lockfile
pnpm.cmd run build
~~~

pnpm 按锁文件安装依赖，跳过 `node-hid` 的安装脚本。构建脚本校验其 Windows x64 预编译模块，按需下载并校验 Node 头文件、`node.lib`、node-gyp 延迟加载源文件和两个插件包。已有资源哈希不符时停止。

`pnpm.cmd run build` 会编译 `.build/gsm.node` 和 TypeScript，并运行离线回归测试。单独运行 `pnpm.cmd test` 需本地已有两个插件包。无需历史研究目录或上游源码仓库。

每次推送到 GitHub 时，[CI](.github/workflows/ci.yml) 会在 Windows 上执行 `pnpm install --frozen-lockfile` 和 `pnpm build`。

## 使用

~~~powershell
pnpm.cmd start help
pnpm.cmd start status
pnpm.cmd start
~~~

- `help`、`--help` 和 `-h` 均可查看命令用法，无需连接音箱或启动网易云。
- `status` 检查本机版本、插件记录、GSMTC 会话和屏幕配置。`absent` 表示尚未安装，原版播放器通常不会提供所需的曲号。`installed` 表示文件与用户配置匹配，实际工作还需要有效的媒体会话。
- 启动后可最小化终端。首次播放接管屏幕，仅接受白色时钟 04 和粉色时钟 03。暂停、停播或关闭网易云都保留最后一帧。切歌、尚无有效位置或未取得歌词时可能短暂空白。
- 输入 `q` 并回车或按 `Ctrl+C` 安全退出。工具确认仍占用屏幕后恢复原屏。外部改屏会停止写入并保留新设置。
- 异常退出后，连接同一设备并在同一目录执行 `pnpm.cmd start recover`，核对遗留快照。不要手工清除 `.state/`，也不要在接管期间移动项目。

## 插件管理

插件部署已通过[原版客户端实机联调](docs/mvp-live.md)，验收结束后已卸载。仅当明确同意下列变更并已从系统托盘完全退出网易云时，单独选择需要的命令。

| 命令 | 作用 |
| --- | --- |
| `pnpm.cmd start install --consent` | 新增加载器、配置用户插件路径，重复安装时检查已有文件 |
| `pnpm.cmd start repair --consent` | 仅补回本项目缺失的组件或配置 |
| `pnpm.cmd start uninstall --consent` | 移除归属及指纹匹配的组件和本项目设置的用户变量，保留无关文件 |

原始发行文件保留在 `plugins/`。安装会在现有网易云目录新增 `msimg32.dll`，将用户级 `BETTERNCM_PROFILE` 设为本项目的 `.state\betterncm`，并把 InfLink-rs 放入其 `plugins` 子目录。使用插件默认的 SMTC 开关，不修改客户端程序、VC 库、快捷方式和播放器偏好。归属记录在 `.state\owner.json`，卸载前不要移动项目。

[BetterNCM 1.3.3](https://github.com/std-microblock/chromatic/blob/1.3.3/src/dllmain.cpp) 在启动时读取环境变量。**启动进程没有继承变量时，插件会回落到 `C:\betterncm`。** 安装后可以在项目根目录用下列 PowerShell 命令从原桌面快捷方式启动，无需注销 Windows。

~~~powershell
$expected = (Resolve-Path -LiteralPath '.state\betterncm' -ErrorAction Stop).Path
$configured = [Environment]::GetEnvironmentVariable('BETTERNCM_PROFILE', 'User')
if ($configured -ne $expected) { throw '插件目录不匹配，请先检查安装状态' }
$env:BETTERNCM_PROFILE = $configured
Start-Process -FilePath (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) '网易云音乐.lnk')
~~~

这只刷新当前终端的环境。若要直接双击原快捷方式，重新登录 Windows 可确保资源管理器继承新变量。卸载后关闭曾手动设置变量的终端即可。不要在安装期间移动项目或删除 `.state/`。

[架构与测试记录](docs/mvp.md) · [实机联调](docs/mvp-live.md) · [第三方来源与分发限制](THIRD_PARTY.md) · [历史研究索引](docs/README.md)
