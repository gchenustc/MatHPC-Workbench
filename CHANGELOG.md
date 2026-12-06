# 更新日志 · Changelog

## 1.1.1 — 2026-12-06

### 简体中文

- 远程文件名双击只触发一次打开请求。文件列表多选在原位置更新勾选状态，保留当前焦点。
- 切换语言时，连接名称按用户原来填写的内容显示。结构工作台更正数字输入后会清除该字段的校验提示。
- CP2K 自动关联热力学文件后，保留文件名及关联结果提示，包含英文界面。
- VASP 和 CP2K 图表拖选按绘制帧更新。合并曲线绘制命令的同时保留缺步断点及尖峰，改善长序列的交互。

### English

- Double-clicking a remote filename opens it once. Multi-select updates the checkbox in place and keeps the focused row.
- Connection names keep their original spelling when the interface language changes. Correcting a numeric workbench field clears its own validation message.
- CP2K keeps the linked thermodynamics filename and result message after automatic association, including in English.
- VASP and CP2K update drag previews once per animation frame. Batched curve drawing keeps gaps and narrow extrema in long time series.

## 1.1.0 — 2026-12-06

### 简体中文

- 设置增加简体中文与 English 切换。选择在本机保存，并同步到独立科学窗口和 Windows 托盘菜单。
- 结构、VASP 与 CP2K 等工作区接入英文界面。终端输出、源文件和科研数据保留原始内容。
- 两份 README 增加手册入口。中英文手册覆盖本地工作区、结构与轨迹、VASP、CP2K、Multiwfn 和导出，配套合成算例截图。
- 交接说明记录桌面、GitHub 主分支、手册、更新日志和 Release 的同步发布办法。

### English

- Added Simplified Chinese and English in Settings. The local preference applies to separate scientific windows and the Windows tray menu.
- Added English interface strings for the structure, VASP, CP2K, and other workspaces. Terminal output, source files, and scientific data retain their original contents.
- Added illustrated guides in both languages, linked from both READMEs, with screenshots of synthetic sessions and cases.
- Documented how to synchronize the desktop build, GitHub, guides, changelog, and releases.

## 1.0.0

Windows 桌面版的首个源码快照。

Initial repository snapshot of the Windows desktop application.
