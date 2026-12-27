# 第三方组件与来源

NCM PixelBar Lyrics 仅用于本机验证。便携目录随附本清单和 licenses 下的许可文本，尚未完成公开分发审查。

构建先核对官方 Node.js x64 文件摘要，再将副本命名为 `runtime\NCM PixelBar Lyrics.exe`，替换文件版本、产品名称、描述、图标和 PerMonitorV2 清单。副本移除了变更后失效的原签名，未重新编译 Node.js。启动器和运行时副本均未签名。

| 组件 | 使用位置及来源 | 许可或声明 |
| --- | --- | --- |
| [Node.js 22.24.0](https://nodejs.org/dist/v22.24.0/) x64 | 运行时、Node-API 头文件和 node.lib | [官方 LICENSE 和所含第三方声明](licenses/Node-22.24.0.txt) |
| [node-gyp 11.5.0](https://github.com/nodejs/node-gyp/tree/v11.5.0) | 构建时下载并校验 [win_delay_load_hook.cc](https://github.com/nodejs/node-gyp/blob/v11.5.0/src/win_delay_load_hook.cc)，用于编译绑定 | [MIT](licenses/node-gyp.txt) |
| [node-hid 3.5.0](https://www.npmjs.com/package/node-hid/v/3.5.0) | 仅加载 HID-win32-x64/node-napi-v4.node | 元数据列出 MIT OR X11，保留随包 [BSD 风格文本](licenses/node-hid.txt)，发布前核对差异 |
| [HIDAPI 0.15.0](https://github.com/libusb/hidapi/tree/hidapi-0.15.0) | node-hid 包内的 HIDAPI | 选用随包 [BSD 条款](licenses/HIDAPI-BSD.txt) |
| [node-addon-api 8.9.2](https://github.com/nodejs/node-addon-api) | node-hid 依赖 | [MIT](licenses/node-addon-api.md) |
| [zserge/tray 8dd1358](https://github.com/zserge/tray/blob/8dd1358b92562faf7c032cf5362fa97cbc7e13e9/tray.h) | Windows 后端适配 UTF-16、C++17、提示文字、菜单项绘制、任务栏重建及资源释放，编入 gsm.node | [MIT](licenses/tray.txt) |
| [HaloPixelToolBox e26a991](https://github.com/XFEstudio/HaloPixelToolBox/blob/e26a99110eda865e8ed7fefa9001d4dcbc1c68ee/Core/HaloPixelToolBox.Core/Utilities/HidPacketBuilder.cs) | XFEstudio 文字报告构造参考，增加字素边界和固定帧长保护 | [MIT](licenses/HaloPixelToolBox.txt) |
| [BetterNCM 1.3.3](https://github.com/std-microblock/chromatic/releases/tag/1.3.3) | 原始 x64 BetterNCMII.dll，项目内加版本号保存 | [上游许可](https://github.com/std-microblock/chromatic/blob/1.3.3/LICENSE)，[GPLv3 全文](licenses/GPL-3.0.txt) |
| [InfLink-rs 3.4.1](https://github.com/apoint123/inflink-rs/tree/3ec61301be63f2fb5b93bf078f89fe7489f1a9c9) | [原始发行包](https://github.com/apoint123/inflink-rs/releases/tag/v3.4.1) | [上游许可](https://github.com/apoint123/inflink-rs/blob/v3.4.1/LICENSE)，[GPLv3 全文](licenses/GPL-3.0.txt) |

两个插件版本的许可证原文经本地比对，SHA-256 均为 `3972DC9744F6499F0F9B2DBF76696F2AE7AD8AF9B23DDE66D6AF86C9DFB36986`。插件及已知运行缓存指纹见便携目录的 `app/dependencies/pins.json`，对应仓库的 `src/dependencies/pins.json`。Node、node-hid、SDK 和延迟加载源文件指纹见仓库的 `scripts/build.py`。

构建依赖包括 TypeScript 5.9.3（Apache-2.0）、@types/node 22.19.1、undici-types 6.21.0 和 pkg-prebuilds 1.1.0（MIT），版本及完整性记录在仓库的 `pnpm-lock.yaml`。安装包基于 [Inno Setup 6](https://jrsoftware.org/isinfo.php) 构建。Windows SDK、Visual Studio、Python、pnpm 和网易云客户端均由本机提供。未捆绑客户端、歌曲或歌词。

## 公开发布前的核对项

- 按实际交付文件核对上游版权声明、许可证、原生组件和可再分发运行库。单独核对 BetterNCM 内含的 PluginMarket 和其他依赖的版本、源码与许可。
- 对拟分发的 GPL 组件，按所选分发方式核对[第 6 节](https://www.gnu.org/licenses/gpl-3.0.html#section6)，准备与二进制对应的源代码、子模块和构建脚本，验证获取渠道。尚未完成对应源材料归集或组合边界审查。
- 锁定摘要用于识别已验证文件，无法保证插件后续更新行为。安装前需接受上游加载器及插件在播放器内运行的风险。客户端条款、接口和歌词使用范围需单独确认。
