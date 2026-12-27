# Phase 5.4 验收与首次发行

2026-12-27。本地构建与离线检查通过。**GitHub Actions、正式发行和本轮实机覆盖升级待验证。**

## 首次操作

1. 审核并提交本次修改，注意纳入两个工作流、[共用工具配置](../.github/actions/setup/action.yml) 和 [Python 测试](../tests/test_build.py)。推送至默认分支。确认仓库允许使用 Actions 及发布任务申请 `contents: write`。使用内置 `GITHUB_TOKEN`，无需 PAT。
2. 在 **Actions → Build** 查看该提交。分支推送只运行 [build.yml](../.github/workflows/build.yml)，安装锁定依赖后执行 `pnpm build`，日志应含 TypeScript 检查、30 项回归、原生编译及内部目录自检。
3. 在 **Actions → Release → Run workflow** 选择该分支。手动入口需要 [release.yml](../.github/workflows/release.yml) 已在[默认分支](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)。确认 `build` 成功、`release` 跳过。在运行页下载 `windows-x64` Artifact，解压后应只有 `ncm-pixelbar-lyrics-v0.0.0-dev-x64.exe` 和对应的 `.exe.sha256`。按 [README](../README.md#下载安装包) 校验，替换为实际文件名。
4. 在本机按 [Phase 5.3 验收记录](installation.md) 复测。检查旧版原目录覆盖安装、Windows 已安装应用版本、托盘“关于”、个人配置和插件、`BETTERNCM_PROFILE` 及目录联接。再用原快捷方式启动网易云，确认歌词同步及退出后恢复原屏。开发包版本应显示 `0.0.0-dev`。如需核对目标版本，可先按下文模拟标签打包。
5. 确认当前提交与已验收的提交相同，选用未发布的标签。下面两条标签命令会触发正式发布，请仅在准备公开发行时执行。

~~~powershell
git log -1 --oneline
git tag v0.1.2
git push origin v0.1.2
~~~

6. 在 **Actions → Release** 核对标签和提交。只读 `build` 任务通过后，独立的 `release` 任务下载同一次运行的两个文件，复查版本和摘要，通过 [GitHub CLI](https://cli.github.com/manual/gh_release_create) 为已有标签生成说明并发布。检查 [Releases](https://github.com/DavidingPlus/ncm-pixelbar-lyrics/releases) 的标题、未签名提示、安装包和校验文件，从发布页重新下载并验算。GitHub 自动提供的源码归档不属于应用发行包。

构建或测试失败时先检查失败步骤。网络故障可重跑同一次工作流。若源码需要修复，应重新验收修复后的提交并使用新标签。不要覆盖已有 Release 或移动已发布标签。

## 本地验收记录

Windows 11 x64，Node.js 22.24.0、pnpm 12.29.0、Python 3.11.15、VS 2019 16.11.53、Inno Setup 6.7.4。使用本机缓存并校验固定摘要，包括 BetterNCM 1.3.3 和 InfLink-rs 3.4.1。云端使用 `windows-2025`，从 [Inno Setup 官方发行页](https://github.com/jrsoftware/issrc/releases/tag/is-6_7_4) 获取指定版本并校验 SHA-256。

| 检查 | 本地结果 |
| --- | --- |
| 分支构建 | 隔离副本用 `pnpm install --offline --frozen-lockfile` 安装，锁文件未变。指定不存在的 ISCC 后 `pnpm build` 仍通过，仅生成内部目录。 |
| 自动化 | TypeScript 检查通过，原有回归 30/30、新增 Python 测试 3/3 通过。隔离副本额外注入一条失败测试后退出码为 1，未继续原生编译或打包。 |
| 版本 | 无标签和模拟 `v0.1.2` 均完成打包。分别回读启动器、内置运行时、安装器的文件与产品版本资源，检查 `gsm.node` 中编译后的“关于”文本。非法标签 `v0.1.2-beta.1` 在构建前被拒绝。 |
| 安装兼容性 | 静态核对 `AppId=NcmPixelBarLyrics`、当前用户模式、默认路径和外层入口。Inno 的 `AppVersion` 取启动器产品版本。启动插件清单自有版本参与既有文件的归属校验，保持不变。 |
| 发布检查 | 本地解析工作流 YAML 和 PowerShell 语法，检查触发条件、权限、任务依赖。两份摘要复算一致，实际执行发布前校验能拒绝改名的开发包和错误摘要。未生成便携版 ZIP。 |

| 本地安装包（改名前的样本） | 产品及“关于”版本 | 文件版本 | 字节 | SHA-256 |
| --- | --- | --- | ---: | --- |
| `NCM-PixelBar-Lyrics-0.0.0-dev-x64.exe` | `0.0.0-dev` | `0.0.0.0` | 26,667,549 | `B65EB4981A87795E9AD462D4F0D71CF2347491B3A29B5EC604FE44865680FDE7` |
| `NCM-PixelBar-Lyrics-0.1.2-x64.exe` | `0.1.2` | `0.1.2.0` | 26,667,922 | `F7716B2F457625DE6E910B1DB1177C4C56F47B8EA1C8F87D3BF3451F34E73D74` |

摘要仅对应本次本地样本。正式安装包使用同一 Release 中的校验文件。下列命令在仓库根目录模拟标签输入，不创建 Git Tag。

~~~powershell
python -B -m unittest discover -s tests
pnpm.cmd run setup
try {
    $env:RELEASE_TAG = 'v0.1.2'
    pnpm.cmd run setup
} finally {
    Remove-Item Env:RELEASE_TAG
}
~~~

本轮未运行安装包、操作网易云或音箱、打开托盘窗口或检查安装后的注册表。云端资源下载、Runner 编译、Artifact 传递、发布权限、自动说明和实际 Release 均须在首次运行时确认。
