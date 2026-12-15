# 在「关于」中更新 MatHPC Workbench

[English](#english) · [安装、手动校验与升级](使用手册.md#upgrade)

## 先看改动，再决定是否安装

1. 在 Windows 桌面版打开「设置 → 关于 → 软件更新」，检查当前版本，点「检查更新」。也可开启启动时检查，每天最多一次。检查只获取发布信息，不下载程序包，也不会替你安装。检查过久时可点「取消等待」；这只停止等待本次结果，不保证网络请求已结束。
2. 有新版时，阅读「更新内容」下方对应标签的说明。这里显示发布者撰写的原文，不自动翻译，正文中的网址和命令不能点击执行。说明缺失或末尾显示省略号时，点「查看发布页」核对完整内容。打开发布页不等于同意更新。
3. 确认要更新后，保存编辑、等传输结束、关闭独立窗口和终端，再点「下载并安装」。**这就是更新确认，不会再弹出一次让你决定。** 软件按当前版本类型匹配便携版 ZIP 或安装版 Setup，下载并校验后原位更新。仅当界面提供「取消更新」时才可请求取消。完成后按提示重启，回「关于」核对版本。

**为什么看不到说明或安装按钮？** 说明和程序包分别判断。没有正文时，仍可能有匹配且可校验的包；不清楚改动时可先不装。反过来，只有版本号或说明，并不代表包可用。若发布服务限流、无法识别安装类型、缺少对应附件或校验信息，请查看官方发布页或稍后重试。SHA-256 用于比对下载内容与发布的摘要，不能单独证明发布者身份或软件安全。

## 维护者：让首页、说明和程序包对应同一版

1. 以同一提交和正式版本号准备发布。用 `vX.Y.Z` 标记该提交；`VERSION`、运行版本及包名用 `X.Y.Z`。仅推送到主分支不会创建正式 Release，草稿和预发布也不会触发正式版更新。
2. 每次推送正式改动时，同步源码、[更新日志](../CHANGELOG.md)和 Release。把本版双语说明写在日志顶部，以版本和日期为标题，不另建按版本拆分的说明页。将该标题下、上一版标题前的正文用于 **Release 正文**。按 README 的顺序先写「新增功能」，再写「问题修复」，每节两个分类，中英同序。下面演示 README 的标题层级；日志按语言分节，在每节下将分类编号。只改 README、提交说明或标题不会填充更新预览。
3. 从该提交构建并测试 `MatHPC-Workbench-X.Y.Z-Windows-x64.zip` 和 `MatHPC-Workbench-X.Y.Z-Windows-x64-Setup.exe`。为每个包附上同名加 `.sha256` 的文件，单行写 64 位十六进制摘要、两个空格和完整文件名。核对附件、版本、校验值和说明后，一并发布为正式版。**在正式版和附件可用之前，不提前改公开首页的版本号或下载链接。** 发布时同步更新首页并核对两个下载入口。

### 双语正文示例

下面仅演示写法，不是发布公告。

```markdown
# 简体中文
## 新增功能
### 结构、轨迹与收敛分析
#### 结构测量
固定一次测量后可继续选点，同时对照多个结果。

### 文件、项目与桌面更新
#### 先看更新内容
在「设置 → 关于」阅读说明，再决定是否下载并安装。

## 问题修复
### 结构文件与计算结果
#### 固定选择集
LAMMPS 原子属性历史无法核对任何组成员时清空编号。请在带显式 ID 的帧重新选择。

### 桌面会话、导出与作业
#### 恢复会话
恢复后旧导出确认失效，请核对当前结构再导出。

# English
## New features
### Structure, trajectories and convergence
#### Structure measurements
Pin one measurement and keep picking points to compare multiple results.

### Files, projects and desktop updates
#### Preview release notes
In Settings → About, read the changes before deciding whether to install.

## Fixes
### Structure files and scientific results
#### Fixed selections
LAMMPS atom history clears the ID field when no group members can be verified. Reselect on a frame with explicit IDs.

### Desktop sessions, exports and jobs
#### Restored sessions
Restoring a session invalidates pending export confirmations. Review the current structure before exporting.
```

## English

[Installation, manual checks and upgrades](user-guide.en.md#upgrade)

### Read the changes before installing

1. In the Windows desktop app, open **Settings → About → Software updates**, check your current version and select **Check for updates**. Optional startup checks run at most once per day. A check fetches release information only. It does not download or install a package. **Stop waiting** dismisses a slow check without guaranteeing that the network request has ended.
2. If a newer version is available, read **Release notes** for that tag. The app shows the original text without translating it. URLs and commands in the notes are not interactive. If notes are missing or end in an ellipsis, select **View release** for the full page. Opening it does not authorize an update.
3. Save edits, finish transfers and close detached windows and terminals. **Download and install is the confirmation. There is no second approval prompt.** The app chooses the portable ZIP or installed Setup for your edition, downloads and checks the package, then updates in place. Request cancellation only while **Cancel update** is available. Restart when prompted and verify the version in **About**.

**Missing notes or install button?** Notes and package eligibility are independent. A matching package with checksum information may still be available without notes. Wait if you are unsure what changed. A version number or release description alone does not establish package availability. If access is rate-limited, the edition cannot be identified, or an asset or checksum is missing, check the official release page or retry later. SHA-256 checks the downloaded bytes against a published digest. It does not by itself authenticate a publisher or prove the software is safe.

### Maintainers: publish one consistent version

1. Use one release commit. Tag it `vX.Y.Z`; use `X.Y.Z` in `VERSION`, the running app and package names. Pushing to the main branch does not create a stable release. Drafts and prereleases are excluded from stable update checks.
2. With each release push, update the code, [changelog](../CHANGELOG.md) and Release together. Add one dated bilingual entry at the top of the changelog, not a separate file per version. Use the text between that version heading and the previous one as the **Release description**. Follow the README order: New features first, then Fixes, each with two categories in the same order in both languages. The example above shows the README heading levels. In the changelog, group by language and number the categories. Editing only a README, commit message or title will not populate the preview.
3. Build and test `MatHPC-Workbench-X.Y.Z-Windows-x64.zip` and `MatHPC-Workbench-X.Y.Z-Windows-x64-Setup.exe` from that commit. For each package, append `.sha256` to its name for the checksum file. Write one line containing the 64-digit hexadecimal digest, two spaces and the full filename. Verify both assets, their versions, checksums and notes, then publish them together as one stable release. **Do not announce a new version or change download links on the public homepage before the release and assets are available.** Update the homepage as part of the release and check both download links.
