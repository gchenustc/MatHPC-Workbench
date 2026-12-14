# MatHPC Workbench 2.4.3 · Source changes / 源码变更

[English guide](user-guide.en.md#view) · [简体中文](#zh) · [2.4.2](source-changes-2.4.2.md)

### English

These changes follow the 2.4.2 source at `0679e03`. This note does not announce a Windows package or a GitHub Release.

1. **[Copies of a selected site](user-guide.en.md#selection).** Dashed cyan rings identify visible periodic images and tracked supercell copies. They do not add atoms to the selection. Use **Select copies of this site** to include them.
2. **[Measurement](user-guide.en.md#bonds-measure).** Switch tools or collapse the sidebar to pause measurement. Ordinary picks no longer add points. Return to **Measure** to continue on the same frame. On narrow screens, enter the atom’s 1-based index in the current structure, not its ID.
3. **[Single-frame export](user-guide.en.md#export).** In the desktop save dialog or remote source folder, choose a filename that matches the export format. Check the full path before confirming. Only the current frame is written; other frames in the destination will be lost. The open remote source, batch exports and multi-file exports remain protected. Your browser handles ordinary downloads.
4. **[Rotation axis](user-guide.en.md#view).** Rotate about a structure axis, a lattice vector or a screen axis through the current rotation center. Positive angles follow the right-hand rule. Only the view changes.
5. **[View direction](user-guide.en.md#view).** Look toward the center from either side of a, b, c or X, Y, Z. In a skew cell, use the separate `a*`, `b*` or `c*` normal to look straight at the corresponding face.

<a name="zh"></a>

### 简体中文

以下是 2.4.2（`0679e03`）之后的源码更新，不代表已发布 Windows 程序包或 GitHub Release。

1. **[同源原子标记](使用手册.md#selection)。** 青色虚线圈标出可见的周期镜像和能追溯到同一位点的超胞副本，不增加选中数量。需一起选中时，点「选中同源原子」。
2. **[测量](使用手册.md#bonds-measure)。** 切换工具或收起侧栏后暂停测量，普通点选不再增加测量点。回到「测量」可在同一帧继续。窄屏下可输入当前结构中从 1 开始的原子序号，不是原子 ID。
3. **[单帧导出](使用手册.md#export)。** 在桌面版保存窗口或远程源目录选择已有文件时，文件名须匹配导出格式。核对完整路径并确认后才会覆盖。只写入当前帧，目标中的其他帧会丢失。仍保护当前打开的远程源文件；批量和多文件导出不覆盖已有文件。普通网页下载由浏览器处理。
4. **[旋转轴](使用手册.md#view)。** 可绕穿过当前旋转中心的结构轴、晶格矢量或屏幕轴旋转。正角遵循右手定则，只改视角，不改原子坐标。
5. **[定向观察](使用手册.md#view)。** 可从 a、b、c 或 X、Y、Z 的正侧或负侧看向中心。要正对斜晶胞的对应晶面，请另选晶面法向 `a*`、`b*` 或 `c*`。
