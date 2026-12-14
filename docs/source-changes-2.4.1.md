# MatHPC Workbench 2.4.1 · Source changes / 源码变更

[English guide](user-guide.en.md#workflows-240) · [简体中文](#zh)

This is a source update relative to the published 2.3.0 packages, not a new installer or a GitHub Release. The in-app updater looks for verified release assets, not a source branch.

### English

#### Structures and analysis

1. Find a tool from Features or Ctrl+K, then choose the required input. Build crystals, import COD structures, compare slab recipes and retry individual variants. Transfer a selected CO/CHO adsorption configuration with its supporting sites intact.
2. Recover a custom reaction path from a local draft, verify energy references and inspect partial occupations. Review XRD peaks, COHP bin members, crystal directions and alternate phonon modes.
3. Locate events in restarted trajectories by source frame, fit MSD curves separately and inspect the first mismatch before stitching. Review NEB paths, thermal corrections and handoff files before export.

#### Files and jobs

1. Restore file selections, search beyond a partial listing and read log chunks without loading a whole file. Review uncompleted transfer and sync items before retrying.
2. Check scheduler freshness, terminal Slurm records, restart lineage and uncertain submissions. Recheck repaired outputs before proceeding. Recovery does not submit a job.

<a name="zh"></a>

### 简体中文

以下为相对已发布的 2.3.0 程序包的源码变更，不是新安装包或 GitHub Release。软件内更新只识别可验证的发布资产，不从源码分支安装。[操作手册](使用手册.md#workflows-240)

#### 结构与分析

1. 从「功能」或 Ctrl+K 查找工具再选择所需输入。支持新建晶体、从 COD 导入、对比切面配方并单独重试。选中的 CO/CHO 吸附构型可连同支撑位点带入配方。
2. 从本机草稿恢复自定义反应路径，核对能量参考并定位部分占据态。复查 XRD 峰、COHP 分段成员、晶向与声子次选振型。
3. 续跑轨迹按原始帧定位事件，MSD 逐条拟合，拼接前核对首个冲突。导出前检查 NEB 路径、热修正与交接文件。

#### 文件与作业

1. 恢复目录勾选，扩大部分列表的搜索范围，分段读取大日志。复查传输与同步未完成项后再重试。
2. 核对调度记录时效、Slurm 历史终态、续算来源和提交结果。修复输出后重新检查，恢复操作不会提交作业。
