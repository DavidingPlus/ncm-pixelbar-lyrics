# 02　现有网易云客户端的部署与运行

[总览](README.md) · [播放数据](01-source-and-api.md) · [验收清单](05-risks-and-plan.md)

## 安装位置

歌词工具负责为用户已安装的网易云接入和维护 BetterNCM、InfLink-rs。用户继续从原快捷方式启动网易云。关闭同步程序时，网易云保持原有窗口和播放状态。

|位置|组件与职责|
|---|---|
|现有 `cloudmusic.exe` 所在目录|安装 BetterNCM 加载器 `msimg32.dll`。安装前识别已有加载器和同名文件|
|该客户端实际使用的 BetterNCM 配置目录|将 `InfLink-rs.plugin` 放入 `plugins` 子目录。以用户正常启动时生效的配置路径为准|
|独立的歌词同步程序|使用 TypeScript 和 Node.js，通过 GSMTC 读取播放信息，获取 LRC，通过 node-hid 驱动 PixelBar|

同步程序计划以 Windows x64 单个可执行文件交付。Node.js SEA 打包需包含 GSMTC 和 node-hid 两个原生绑定，并处理运行时解包、加载与清理。BetterNCM 和 InfLink-rs 由网易云进程加载，安装位置与歌词程序相互独立。

## 兼容性

当前参考组合为 Windows 11 x64、网易云 3.1.22.204707、BetterNCM 1.3.3、[InfLink-rs 3.4.1](https://github.com/apoint123/inflink-rs/releases/tag/v3.4.1)、Node.js 22.24.0 和 node-hid 3.5.0。在这组版本下，现有网易云可加载 BetterNCM 和 InfLink-rs，并保留应用目录中的 `MSVCP140.dll` 14.34。

[BetterNCM 1.3.4](https://github.com/std-microblock/chromatic/releases/tag/1.3.4) 与同一版本的应用内运行库组合曾出现启动失败。即使系统已安装 14.52，也应检查进程实际加载的版本。遇到冲突时，保留原文件并报告具体路径和版本，禁止自动移走或覆盖客户端自带的运行库。可参考 [DLL 搜索顺序](https://learn.microsoft.com/en-us/windows/win32/dlls/dynamic-link-library-search-order)和 [MSVC 运行库兼容性说明](https://learn.microsoft.com/en-us/cpp/porting/binary-compat-2015-2017?view=msvc-170)。

## 安装、升级与卸载

1. **检查环境。** 确认客户端路径、版本、架构、权限、占用状态和插件配置。存在多个安装位置、同名文件来源不明或版本冲突时，停止写入并给出原因。
2. **按需安装。** 复用兼容组件，保留已有插件、配置和禁用选择。记录由工具新增或变更的文件，以便重复运行、修复和撤销。
3. **验证启动。** 从原入口启动网易云，确认两个组件加载成功。播放时应能识别[唯一的网易云会话](01-source-and-api.md)，读到曲号和持续更新的时间轴。
4. **处理失败与升级。** 部署中断或启动失败时，按记录回滚本次改动并复查原入口。网易云或插件升级后重新检查加载情况和会话字段。
5. **卸载。** 先归还正在接管的屏幕，再撤销工具管理的改动。保留用户原有和后来修改的文件，确认网易云仍能从原入口启动。
