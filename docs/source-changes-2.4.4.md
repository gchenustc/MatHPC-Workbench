# MatHPC Workbench 2.4.4 · Source changes / 源码变更

[English guide](user-guide.en.md#view) · [简体中文](#zh) · [2.4.3](source-changes-2.4.3.md)

### English

These changes follow the 2.4.3 source at `40dd41c`. They describe the local build, not a new GitHub Release.

1. **[Restore a local structure](user-guide.en.md#export).** Before a confirmed single-frame overwrite, the desktop app keeps one encrypted previous version per path in the app profile. If the backup fails, the file stays unchanged. Choose **Restore previous local version**, select the unchanged file at its original path and confirm. The current version then becomes the one you can restore. Remote saves and batch exports are excluded.
2. **[Selection history](user-guide.en.md#edit).** If a filter or display range hides a selected atom, periodic image or bond, undoing that change restores the selection too. Manually widening a filter does not reselect anything.
3. **[Six views](user-guide.en.md#view).** Choose cell vectors, face normals or Cartesian axes, then click Front, Back, Left, Right, Top or Bottom. The view fits the window and can be undone without changing atomic coordinates.
4. **[Basic style](user-guide.en.md#appearance).** New presets include global and element-pair bond cutoffs. Cutoffs apply only when length units are verified to match. Older basic presets and unknown units leave the current cutoffs unchanged.

<a name="zh"></a>

### 简体中文

以下是 2.4.3（`40dd41c`）之后的本地版本变更，不代表已发布新的 GitHub Release。

1. **[恢复本机结构文件](使用手册.md#export)。** 在桌面版确认单帧覆盖后，应用会先在本机配置中为该路径加密保留上一版。备份失败则不覆盖。点「恢复本机上一版」，选择原路径下未另行修改的目标文件并确认。恢复后，当前版本成为可找回的上一版。远程保存和批量导出不生成此备份。
2. **[选区历史](使用手册.md#edit)。** 筛选或缩小显示范围使选中的原子、周期镜像或键消失时，撤销该操作会同时恢复选区。手动放宽筛选不会自动重选。
3. **[六面观察](使用手册.md#view)。** 先选晶胞矢量、晶面法向或笛卡尔轴，再点前、后、左、右、上或下。视图自动适应窗口，可以撤销，不改变原子坐标。
4. **[基础样式](使用手册.md#appearance)。** 新保存的基础样式包含统一和元素对成键截断。只有能确认长度单位相同时才应用这些截断。旧基础预设或单位不明确时，不改动当前截断。
