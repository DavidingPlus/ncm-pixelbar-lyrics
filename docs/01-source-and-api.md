# 01　播放数据与歌词接口

[总览](README.md) · [部署条件](02-runtime.md) · [同步设计](04-design.md)

## 一首歌怎样变成一行歌词

1. 网易云在原有客户端内加载 BetterNCM 和 InfLink-rs。InfLink-rs 读取曲目信息、播放状态和进度，通过 Windows 系统媒体传输控件（SMTC）发布。
2. 同步程序通过 C++/WinRT 和 Node-API 调用 [GSMTC 会话管理器](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssessionmanager)，枚举全局媒体会话，只接受唯一可识别的网易云会话。系统当前播放器可以是别的应用。
3. Node.js 用歌曲 ID 请求带时间标签的 LRC，按播放位置找到当前行。仅向[设备输出](03-hid.md)传递本次应显示的文字和布局。
4. 会话变化、跳转或曲目切换后重新判断。没有可信位置时停止推进，不能把未知时间当作曲首。

## 会话选择与字段

InfLink-rs 在[写入媒体元数据](https://github.com/apoint123/inflink-rs/blob/3ec61301be63f2fb5b93bf078f89fe7489f1a9c9/packages/backend/src/smtc_core.rs#L414-L455)时，把正整数曲号以 `NCM-<ID>` 的形式写入 `Genres`。同步程序同时检查来源和标签，以免其他播放器抢占系统当前会话时显示错歌。

|输入|读取规则与限制|
|---|---|
|`SourceAppUserModelId`|为 `cloudmusic.exe` 或以该文件名结尾的路径，忽略大小写。不可直接取列表首项或 `CurrentSession`|
|`Genres`|恰有一个标签匹配 `^NCM-[1-9]\d*$`，取数字部分为字符串。多个候选会话或读取出错时，本轮不选。无 ID 时不按标题猜歌|
|`token`、曲号、曲长|token 仅在当前同步进程中标识会话对象，重建时可变。曲号用于取词，曲长用于判断切歌过渡和进度边界|
|`PlaybackStatus`、`PlaybackRate`|仅 `Playing` 且倍率为正时推进，倍率缺省按 1 处理|
|`Position`、`EndTime`、`LastUpdatedTime`|位置和时长统一为毫秒，时间戳为 UTC。位置对应上次更新时间。暂停后仍可能收到位置更正|

正整数标签也可能来自播客或映射的本地曲目，接口未必返回歌词。

## 锚点与切歌顺序

InfLink-rs 对进度事件设置了[一秒的节流窗口](https://github.com/apoint123/inflink-rs/blob/3ec61301be63f2fb5b93bf078f89fe7489f1a9c9/packages/frontend/src/adapters/baseAdapter.ts#L50-L60)。在两次更新之间，直接使用 `Position` 会让歌词成批跳动。将位置和[时间轴更新时间](https://learn.microsoft.com/en-us/uwp/api/windows.media.control.globalsystemmediatransportcontrolssessiontimelineproperties)作为一个锚点，首次读取时计算 UTC 差值，之后用单调时钟计算经过的时间。以下时间量均以毫秒计。

```text
锚点年龄 = 首次读取的 UTC 时间 − LastUpdatedTime + 此后的单调时差
播放位置 = min(曲长, round(Position + max(0, 锚点年龄) × 播放倍率))
```

位置越界、锚点年龄小于 −50 ms 或大于 3,000 ms 时，将播放位置标为未知。跳转后采用新位置，允许回退。暂停时使用会话报告的位置。如果恢复播放后仍收到暂停前的同一锚点，最多冻结位置 1.5 秒，等待新锚点。屏幕归还的时机由[播放状态](04-design.md)单独决定。

InfLink-rs [切歌时](https://github.com/apoint123/inflink-rs/blob/3ec61301be63f2fb5b93bf078f89fe7489f1a9c9/packages/frontend/src/adapters/baseAdapter.ts#L125-L176)可能先发布新时长或零位置，稍后才更新曲号。遇到旧曲号配新时长时暂停选行。首次接入、曲号变化或位置明显回零后，等待更新的时间戳再定位。相邻曲目时长相同或首次接入恰逢切歌时，仍可能出现字段错配。

## 取词与选行

- 使用 Node.js 原生 `fetch` 请求 `https://music.163.com/api/song/lyric?id=<正整数ID>&lv=-1`。只读取 `lrc.lyric`。请求超时设为 6 秒，拒绝重定向，不携带登录凭据。检查 HTTP 状态和业务码 200。
- 曲号变化时取消旧请求、丢弃旧行，并为每次切换分配新的请求序号。即使 A → B → A，也要丢弃第一次 A 的迟到响应。解析每个时间标签，将小数部分补到毫秒，按时间升序排列。
- 取最后一个不晚于当前位置的标签。前奏尚未到首行、无有效标签、接口失败时不沿用上一首歌词。跳转按新位置重新选行，同曲循环可以复用已解析的行表。
- 连续播放时按曲目和行号去重。重新接管屏幕后，即使仍在原行也需要重发。屏幕归还时机见[生命周期](04-design.md)。
