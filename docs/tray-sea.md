# NCM PixelBar Lyrics · Phase 5.1 托盘与 SEA 测试记录

2026-12-27，Windows x64，网易云音乐 3.1.22.204707，BetterNCM 1.3.3，InfLink-rs 3.4.1，Halo PixelBar。供个人本机体验，未签名，未对外发布。

## 构建与复用

按[使用说明](../README.md)运行 `pnpm.cmd build`。本次使用已校验的本地缓存，MSVC 2019、Node.js 22.24.0、pnpm 12.29.0 和 Python 3.11。入口在 [main.ts](../src/app/main.ts)，托盘控制在 [tray.ts](../src/app/tray.ts)。

- [node-tray 2.0.5](https://www.npmjs.com/package/node-tray/v/2.0.5) 源包 SHA-256 为 `8487923DA1CE62A3B4C508E0CDFCB9EEB48848481416B9B878337F6B9E54715B`。实测其原生层可在 Node 22 和 SEA 内经校验后加载，均导出 create、update、updateIcon、updateTooltip、exit。发行包的 TrayItem 只提供单层菜单，src/tray.cpp 创建每项时固定清空 submenu，不能直接实现插件管理子菜单。未引入该包及其安装脚本。
- 采用 [zserge/tray](https://github.com/zserge/tray/blob/8dd1358b92562faf7c032cf5362fa97cbc7e13e9/tray.h) 的 [Windows 后端](../native/tray.h)。上游头文件 SHA-256 为 `6EA73DE48562FF9F109779C00EF37DAA891B2CC84D14BB0A6AAEFA976434D661`。随 [Node-API 绑定](../native/win32.cpp)编进 gsm.node。独立线程负责托盘、菜单和对话框，主循环读取已确认的操作。同步、恢复和部署共用系统命名互斥量，status 只读。退出沿用同步循环的 finally 清理。
- [打包脚本](../scripts/pack.py)将 tsc 输出的静态相对引用合并为单个 CommonJS 入口，用 [Node SEA](https://nodejs.org/download/release/v22.24.0/docs/api/single-executable-applications.html) 和 Windows 资源 API 封装。清除副本原签名，设置 GUI 子系统、产品名和图标。内嵌两个原生模块、两个插件包、第三方说明和许可。EXE 按内容摘要在自身目录的 .state 下释放原生模块，检查文件类型、链接与落盘哈希，按绝对路径加载。
- 现有 23 项回归（含 Phase 5 后补充的两项 CLI 测试）和 2 项托盘测试均通过。另在空目录以不同工作目录启动 EXE，验证帮助、无快照 recover、两份原生模块哈希及拒绝损坏的 HID 缓存。未运行远端 CI。

## 桌面与设备

| 检查 | 实测结果 |
|---|---|
| 启动与单实例 | 用 Windows Shell 打开无参数 EXE，窗口枚举只有隐藏的托盘窗口和 IME，无常驻终端或可见主窗口。第二次 start 返回 1，未重复接管。实播采样时无常驻子进程。 |
| 托盘 | 触发右键事件，读取实际菜单和子菜单，按菜单命令操作。首次拒绝不安装，安装后“安装插件”禁用，修复与卸载可用。日志通过本机记事本打开。“关于”对话框未关闭时仍能检测暂停。 |
| 真实部署 | 确认安装，暂存已安装的 InfLink-rs.plugin，再从托盘修复。补回内容与原包完全相同，加载器修改时间未变。日常启动未重复提示或安装。 |
| 环境继承 | 通过用户注册表设置路径，并按 [WM_SETTINGCHANGE](https://learn.microsoft.com/en-us/windows/win32/winmsg/wm-settingchange) 广播 Environment。向桌面列表中的原图标发送双击，确认网易云主进程的父进程为原 Explorer。三个网易云进程均从 dist 下的 .state 加载 InfLink 后端。未设置启动终端的变量，未改快捷方式、注销或重启 Explorer。 |
| 旧环境对照 | 直接从旧终端调用 Shell.Application.ShellExecute 时，父进程并非 Explorer，播放器落到 C:\betterncm。该目录事前不存在。正常退出后逐项核对创建时间、路径及指纹，清除这次产生的 4 个商店文件和空目录。随后从原桌面图标启动未再发生回落。 |
| 实播 | EXE 识别当前会话，暂停待机不接管，继续后仅接管一次，写入非空歌词。曲目变化时显示获取歌词再恢复同步。暂停后独立回读文字布局 `00ffffff00020001ff00ffff`。 |
| 物理 USB | 13:20:31.888 发现设备掉线，进入等待。13:20:47.519 同一进程重新连接并写入非空歌词。两次记录相隔 15.631 秒，含人工拔插时间。未再次设置布局。 |
| 退出还原 | 交付版在播放器退出后回到等待，文字布局和快照仍在。经托盘卸载插件再选择“退出并恢复原屏”，独立回读白色时钟 04 `00ffffff00010004ff00ffff`，快照已清除。 |
| 清场 | 网易云及工具均已退出。加载器、插件目录、owner.json、用户变量和默认目录均不存在。171 个客户端目录文件与 2 个快捷方式的路径集合不变，除 debug.log 和 isc_chat.dat 外的 171 项内容哈希一致。保留播放器运行产生的这两处变化，未回写播放历史或队列。 |

### 客户端文件差异

两个文件均在本次部署前存在，创建时间为 2025-11-07。项目的部署与卸载代码均未将其列为操作对象。

- `debug.log` 当前 122,067 字节。前 121,419 字节的 SHA-256 与本轮启动前的文件完全一致，仅追加 648 字节，与[上轮记录](mvp-live.md)的追加量相同。
- `isc_chat.dat` 当前 1,188 字节，与上轮记录的长度相同。本轮最后写入于 13:12:50，恰逢首次启动播放器，早于 13:16 的成功加载 InfLink-rs 和后续实播。未确定具体写入组件或数据用途，未删除、解码或回滚。

## 体积与资源

交付文件 `dist/NcmPixelBarLyrics.exe` 为 91,100,160 字节（86.88 MiB）。SHA-256 为 `52EBD91A37838EF189D52ED6EB7536FE3E81FCD28C2FB6F5AD9B7A84D4B1601C`。

从调用 Windows Shell 到首次找到托盘隐藏窗口，交付版空目录首次启动约 102 ms，带已安装插件启动约 124 ms。两次均为单次观察，轮询间隔 20 ms，不包含用户确认时间或等待歌词的时间。

| EXE 实播样本 | 时长 | 平均工作集 | 最高采样值 | 累计 CPU 增量 | 句柄数 |
|---|---:|---:|---:|---:|---:|
| USB 联调构建，120 次 | 29.78 s | 79.57 MiB | 80.34 MiB | 171.875 ms | 466–472 |
| 交付版，100 次 | 24.78 s | 65.32 MiB | 66.02 MiB | 62.5 ms | 322–328 |

仅采样歌词 EXE，每 250 ms 一次。两段短测均满足平均工作集低于 100 MiB 的目标。USB 实测后补充第三方说明、无歌词状态命名及遗留快照发现外部改屏时的保护，交付版重新通过构建、实播、退出与恢复，未要求用户再次拔插。双向跳转、异常退出、外部改屏参照[原版实测](mvp-live.md)和本轮自动回归，未逐项重做物理操作。长期驻留、其他机器及歌词可见时机仍待体验。
