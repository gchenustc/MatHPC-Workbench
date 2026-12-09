# RemoteDrive-Term 2.1.0 核对记录 / Release audit

## 缺陷修复 / Defect fixes

| 项目 | 修复及复现条件 | Fix and reproduction condition |
| --- | --- | --- |
| 01 | 文件菜单在打开时绑定服务器，之后点击预览、编辑或下载沿用该服务器。 | File preview, editing and download use the server that owned the menu when opened. |
| 02 | 批量收藏等待期间离开目录，完成后不会清空新目录的勾选。 | Completing a bulk favorite request after navigation preserves selections in the new directory. |
| 03 | 查找无匹配时恢复正文中的 ERROR、WARNING 等高亮。 | A failed search restores diagnostic highlights. |
| 04 | 清空查找词后移除上一处命中标记。 | Clearing a search removes the previous match. |
| 05 | Slurm 作业名含竖线时，从右侧读取数值列，避免核时错位。 | Slurm core-hour columns stay aligned when a job name contains a pipe. |
| 06 | 作业运行少于一分钟时，详情显示实际秒数。 | Job details retain seconds for sub-minute runtimes. |
| 07 | PBS 的工作目录包含空格时，完整提取路径。 | PBS working-directory paths retain spaces. |
| 08 | 无效的批量导出目标在发起写入前报错。 | An invalid batch destination is rejected before writing. |
| 09 | 浏览器批量导出读取最后一帧期间取消，停止保存。 | A browser batch canceled while reading its final frame stops before saving. |
| 10 | CP2K 片段部分写入失败时显示实际错误。 | A partly written CP2K export reports the actual failure. |
| 11 | 自动迁移路径从非周期帧进入周期帧时，要求解缠数据。 | Automatic paths require unwrapped data when later frames become periodic. |
| 12 | OSZICAR 支持 CR、LF、CRLF 换行。 | OSZICAR accepts CR, LF and CRLF separators. |
| 13 | OSZICAR 与 OUTCAR 运行段不再匹配时，清除上次补充值和来源。 | A run-count mismatch clears stale OSZICAR values and provenance. |
| 14 | CP2K PDOS 拒绝会使高斯归一化溢出的展宽。 | CP2K PDOS rejects Gaussian widths that overflow normalization. |
| 15 | CP2K PDOS 拒绝非有限或小到无法生成不同能量点的步长。 | CP2K PDOS rejects nonfinite steps and steps below grid resolution. |
| 16 | CP2K 的 k 点扫描在解析阶段拒绝超出支持范围的网格。 | CP2K convergence scanning rejects an unsupported k-point mesh during parsing. |
| 17 | 结构预览中框选拖动保持相机角度，点选和框选按钮可返回编辑后的正常选择状态。 | A box drag during geometry preview preserves the camera. Pick or Box select exits the preview. |
| 18 | 删除原子后，原子表原位保留供恢复的行。 | Deleted atoms keep their table position for restoration. |
| 19 | 景深按表面位置变化，倾斜键和球形原子内部可呈现深度差。 | Depth of field varies across inclined bonds and spherical atoms. |

## 工作流与界面优化 / Workflow and interface improvements

| 项目 | 中文 | English |
| --- | --- | --- |
| 01 | 文件路径直达自动聚焦并支持回车。 | Quick path opens with focus and supports Enter. |
| 02 | 文本查找支持回车。 | Enter advances reader search. |
| 03 | 文件比较并发读取左右文件。 | File comparison reads both inputs concurrently. |
| 04 | 作业节点卡片显示平均每节点核数和实际总数。 | Job details show mean cores per node and the allocated total. |
| 05 | CP2K 可在笛卡尔与分数坐标之间选择。 | CP2K fragments support Cartesian and fractional coordinates. |
| 06 | CP2K 坐标、固定原子、KIND 片段支持同一自定义文件前缀。 | CP2K fragment files can share a custom prefix. |
| 07 | CP2K 固定约束与 KIND 元素映射可独立选出，预览列明将写出的文件。 | Fixed constraints and KIND mapping are optional, with a file review. |
| 08 | CP2K 生成器提供参数用途、单位与试算值。 | The CP2K builder explains parameter roles, units, and trial settings. |
| 09 | CP2K 项目树按具体区块显示数值说明和官方默认值。 | The CP2K project tree shows section-specific guidance and official defaults. |
| 10 | 运用变胞轨迹说明准备数据，可从副本直接切回原始轨迹。 | Variable-cell paths have preparation instructions and a return to the original trajectory. |
| 11 | 点选状态栏显示笛卡尔和可用的分数坐标。 | Picked atoms show Cartesian and available fractional coordinates. |
| 12 | 画布工具可独立收起和恢复。 | Canvas controls collapse and expand independently. |
| 13 | 沿屏幕轴旋转可直接输入带符号的小数角度。 | Screen-axis rotation takes typed signed angles. |
| 14 | 按原子来源选中可见的超胞副本和镜像。 | Select visible supercell copies and images of one source site. |
| 15 | 按已确认容差选中同元素的对称等价原子。 | Select same-element symmetry equivalents at the identified tolerance. |
| 16 | 景深强度和相机深度斜率在同一卡片内。 | Blur amount and depth slope share a panel. |
| 17 | 周期回卷在晶胞编辑处说明变换与导出行为。 | Cell editing explains the transform and export effects of periodic wrapping. |
| 18 | 元素图例在空间较小时换到下一行。 | The element legend moves to the next line when space is tight. |

工作台发布还整合了自定义超胞范围、边缘阈值、独立线框样式、结构历史、会话携带工作副本及固定像素出图等已完成改动。见 [更新日志](../CHANGELOG.md)。

The release also integrates custom supercell ranges, boundary thresholds, independent cell outlines, operation history, saved working copies and exact-size image export. See the [changelog](../CHANGELOG.md).
