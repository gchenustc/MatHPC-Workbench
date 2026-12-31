# 在「关于」中更新 MatHPC Workbench

[English](#english) · [安装、手动校验与升级](https://gchenustc.github.io/MatHPC-Workbench/#zh/upgrade)

## 先看改动，再决定是否安装

**首次安装**　直接下载 0.1.2。使用 0.1.0 或 0.1.1 时，可在「设置 → 关于 → 检查更新」升级。2.x 用户请按[安装类型手动切换](https://gchenustc.github.io/MatHPC-Workbench/#zh/upgrade)。

安装版 2.11.0 需先手动运行 [0.1.0 Setup](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v0.1.0)，沿用原安装位置，再升级到 0.1.2。便携版保留原目录并[手动迁移](https://gchenustc.github.io/MatHPC-Workbench/#zh/portable-262-to-012)。切换前请先备份并完全退出程序。下列步骤适用于后续的 0.x 更新。

1. 在 Windows 桌面版打开「设置 → 关于 → 软件更新」，检查当前版本，点「检查更新」。也可开启启动时检查，每天最多一次。检查只获取发布信息，不下载程序包，也不会替你安装。检查过久时可点「取消等待」；这只停止等待本次结果，不保证网络请求已结束。
2. 有新版时，阅读「更新内容」下方对应标签的说明。这里显示发布者撰写的原文，不自动翻译，正文中的网址和命令不能点击执行。说明缺失或末尾显示省略号时，点「查看发布页」核对完整内容。打开发布页不等于同意更新。
3. 对受支持的软件内升级，先保存编辑、等传输结束、关闭独立窗口和终端。在「设置 → 关于 → 软件更新」检查更新。软件取得足以校验当前安装类型的官方附件信息后，可点「下载并自动核验」；程序先下载、核验，核验通过才继续更新。若已下载匹配的官方包，可用「选择本地包并核验…」。文件名、格式、大小和 SHA-256 仍须通过检查。点击按钮会开始更新流程；只在显示「取消更新」时可以请求停止，按提示重启后在「关于」核对版本。
4. 如果只找到版本标签，或未取得可校验的附件信息，请点「查看发布页」或「查看官方发布列表」。发布页的说明和下载附件分开列出。「Assets」里，安装版选 **Windows x64 Setup EXE**，便携版选 **Windows x64 ZIP**，并下载对应的同名 `.sha256` 文件。打开页面不会开始更新。手动下载后先核对文件名和摘要。仅缺少更新说明，不影响符合条件的程序包。

**为什么看不到说明或安装按钮？** 说明和程序包分别判断。没有正文时，仍可能有匹配且可校验的包；不清楚改动时可先不装。反过来，只有版本号或说明，并不代表包可用。若发布服务限流、无法识别安装类型、缺少对应附件或校验信息，请查看官方发布页或稍后重试。SHA-256 用于比对下载内容与发布的摘要，不能单独证明发布者身份或软件安全。

## 维护者：让首页、说明和程序包对应同一版

1. 以同一提交和正式版本号准备发布。用 `vX.Y.Z` 标记该提交；`VERSION`、运行版本及包名用 `X.Y.Z`。仅推送到主分支不会创建正式 Release，草稿和预发布也不会触发正式版更新。
2. 每次推送正式改动时，同步源码、[更新日志](../CHANGELOG.md)和 Release。把本版双语说明写在日志顶部，以版本和日期为标题，不另建按版本拆分的说明页。将该标题下、上一版标题前的正文用于 **Release 正文**。日志按语言分节，先写「新增功能」，再写「问题修复」，每节两个分类、中英同序。README 只链接更新日志，不重复列改动。只改 README、提交说明或标题不会填充更新预览。
3. 从该提交构建并测试 `MatHPC-Workbench-X.Y.Z-Windows-x64.zip` 和 `MatHPC-Workbench-X.Y.Z-Windows-x64-Setup.exe`。为每个包附上同名加 `.sha256` 的文件，单行写 64 位十六进制摘要、两个空格和完整文件名。核对附件、版本、校验值和说明后，一并发布为正式版。**在正式版和附件可用之前，不提前改公开首页的版本号或下载链接。** 发布时同步更新首页并核对两个程序包的下载入口。独立手册包 `MatHPC-Workbench-Guide-X.Y.Z.zip` 另附校验文件，解压后打开 HTML，不用于程序更新。

### 双语正文示例

下面仅演示写法，不是发布公告。

```markdown
## X.Y.Z · YYYY-MM-DD

### English

#### New features

1. Structure, trajectories and convergence
   - Describe a concrete change and when to use it.
2. Files, projects and desktop updates
   - Describe a concrete change and when to use it.

#### Fixes

1. Structure files and scientific results
   - Describe what was wrong and how it now behaves.
2. Desktop sessions, exports and jobs
   - Describe what was wrong and how it now behaves.

### 简体中文

#### 新增功能

1. 结构、轨迹与收敛分析
   - 写明具体改动和适用情形。
2. 文件、项目与桌面更新
   - 写明具体改动和适用情形。

#### 问题修复

1. 结构文件与计算结果
   - 写明原有问题和修复后的行为。
2. 桌面会话、导出与作业
   - 写明原有问题和修复后的行为。
```

## English

[Installation, manual checks and upgrades](https://gchenustc.github.io/MatHPC-Workbench/#en/upgrade)

### Read the changes before installing

**New installation?** Download 0.1.2 directly. On 0.1.0 or 0.1.1, use **Settings → About → Check for updates**. If you use 2.x, [switch manually by edition](https://gchenustc.github.io/MatHPC-Workbench/#en/upgrade).

For an installed 2.11.0 copy, manually run [0.1.0 Setup](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v0.1.0) in the same location first. Then update to 0.1.2. For a portable copy, keep the original folder and [migrate manually](https://gchenustc.github.io/MatHPC-Workbench/#en/portable-262-to-012). Back up your data and quit first. The steps below apply to subsequent 0.x updates.

1. In the Windows desktop app, open **Settings → About → Software updates**, check your current version and select **Check for updates**. Optional startup checks run at most once per day. A check fetches release information only. It does not download or install a package. **Stop waiting** dismisses a slow check without guaranteeing that the network request has ended.
2. If a newer version is available, read **Release notes** for that tag. The app shows the original text without translating it. URLs and commands in the notes are not interactive. If notes are missing or end in an ellipsis, select **View release** for the full page. Opening it does not authorize an update.
3. For a supported in-app upgrade, save edits, finish transfers and close detached windows and terminals. For an in-app update, open **Settings → About → Software updates**. When Workbench has enough official information to verify a package for your installation, **Download and verify automatically** downloads the matching package and checks it before continuing the update. **Select and verify a local package…** is for a matching official package you already downloaded. Workbench still checks its name, format, size and SHA-256 before updating. The button starts the update workflow; request cancellation only while **Cancel update** is available. Restart when prompted and check the version in **About**.
4. If Workbench finds only a version tag or cannot retrieve package details, choose **View release** or **View official releases**. The official page lists the release notes and downloads separately. In **Assets**, choose **Windows x64 Setup EXE** for an installed copy or **Windows x64 ZIP** for a portable copy, together with the matching `.sha256` file. Opening the page does not start an update. If you download manually, check the filename and checksum before using the package. Missing release notes alone do not block a verifiable package.

**Missing notes or install button?** Notes and package eligibility are independent. A matching package with checksum information may still be available without notes. Wait if you are unsure what changed. A version number or release description alone does not establish package availability. If access is rate-limited, the edition cannot be identified, or an asset or checksum is missing, check the official release page or retry later. SHA-256 checks the downloaded bytes against a published digest. It does not by itself authenticate a publisher or prove the software is safe.

### Maintainers: publish one consistent version

1. Use one release commit. Tag it `vX.Y.Z`; use `X.Y.Z` in `VERSION`, the running app and package names. Pushing to the main branch does not create a stable release. Drafts and prereleases are excluded from stable update checks.
2. With each release push, update the code, [changelog](../CHANGELOG.md) and Release together. Add one dated bilingual entry at the top of the changelog, not a separate file per version. Use the text between that version heading and the previous one as the **Release description**. Within the changelog, group by language and list New features before Fixes, with two numbered categories in the same order in both languages. The README links to the changelog rather than repeating the changes. Editing only a README, commit message or title will not populate the preview.
3. Build and test `MatHPC-Workbench-X.Y.Z-Windows-x64.zip` and `MatHPC-Workbench-X.Y.Z-Windows-x64-Setup.exe` from that commit. For each package, append `.sha256` to its name for the checksum file. Write one line containing the 64-digit hexadecimal digest, two spaces and the full filename. Verify both assets, their versions, checksums and notes, then publish them together as one stable release. **Do not announce a new version or change download links on the public homepage before the release and assets are available.** Update the homepage as part of the release and check both program links. The separate `MatHPC-Workbench-Guide-X.Y.Z.zip` includes the HTML guide and has its own checksum file. Extract it for reading and keep it separate from program updates.
