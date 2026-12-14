# MatHPC Workbench 2.5.0 · Source changes / 源码变更

[English guide](user-guide.en.md) · [简体中文](#zh) · [2.4.4](source-changes-2.4.4.md)

### English

These changes follow the local 2.4.4 source. This page describes the code through `e59f6c4`, not an installation or a GitHub Release.

#### Structure and trajectory

1. **[Pin measurements](user-guide.en.md#bonds-measure).** Keep up to 32 completed measurements, hide or copy individual readings, and export the list before closing. Labels disappear when the frame or sites no longer match and stay out of clean image exports.
2. **[Measure a signed height](user-guide.en.md#bonds-measure).** Pick A, B and C to orient the plane, then D to see its height and projection. Swapping B and C reverses the sign. The minimum-image calculation uses A as the common anchor and rejects ambiguous images or degenerate planes.
3. **[Move a selection as a rigid group](user-guide.en.md#edit).** Preview translation or rotation on a working copy. Check constraints and close contacts before applying. Stored coordinates are not automatically unwrapped or folded into the cell. Undo the whole edit in one step.
4. **[Track solvent-shell exchange](user-guide.en.md#events).** Set entry and exit thresholds and a minimum stay. Distinguish complete visits from intervals cut off by sampling. A change in geometric membership is not proof of a reaction.

#### Local files and handoff

1. **[Audit a batch](user-guide.en.md#export).** Pick the original output folder. Compare file sizes and SHA-256 digests, then confirm filling only missing files with verified first-write records and unchanged source and regenerated content. Existing files are never replaced.
2. **[Compare the previous version](user-guide.en.md#export).** Review both versions of a locally overwritten single-frame structure. Save the previous version to a new file in the same format without changing the current file or the encrypted recovery record. The exported copy is not encrypted.
3. **[Check a handoff ZIP](user-guide.en.md#handoff-240).** Choose or drop an original calculation or research handoff ZIP, up to 64 MiB and 128 entries. The local check reports missing, changed, extra and unverified files without extracting, running or uploading them. Matching digests do not prove who created the package.

#### Calculation review and desktop

1. **[Joint VASP convergence](user-guide.en.md#vasp-compare).** Compare an ENCUT × k-mesh grid against a reference using energy per atom, force and available pressure. Missing, incompatible, unverified or unconverged results block recommendations. A candidate applies only to the sampled grid and chosen tolerances.
2. **[Project case library](user-guide.en.md#cases).** Add cases explicitly and freeze reviewed evidence. A later manual comparison distinguishes changed results from unavailable sources and leaves the snapshot intact.
3. **[Duplicate VASP inputs](user-guide.en.md#batch).** Review digest-backed matches before submission. An optional prior directory is read-only. Missing evidence does not establish uniqueness, and a match never skips or submits a job automatically.
4. **[Check the running version](user-guide.en.md#desktop).** In About, compare available desktop, page, backend and standard shortcut evidence. Missing evidence differs from a mismatch. Copied diagnostics omit local paths and do not establish an online release.

<a name="zh"></a>

### 简体中文

以下是本地 2.4.4 之后、截至 `e59f6c4` 的功能变更。版本说明不代表已完成安装或已发布 GitHub Release。

#### 结构与轨迹

1. **[固定测量](使用手册.md#bonds-measure)。** 可保留最多 32 条已完成的测量，逐条显隐或复制，关闭工作台前可导出列表。帧或位点不再对应时不画标注，干净出图也不含这些标注。
2. **[测量点到局部平面的有向高度](使用手册.md#bonds-measure)。** 依次选 A、B、C 定面，再选 D 看高度与垂足。交换 B、C 会反号。最小镜像模式以 A 为共同锚点，遇到等距镜像或退化平面时不给出猜测值。
3. **[选区刚体变换](使用手册.md#edit)。** 在工作副本上预览平移或旋转，核对约束和近接风险后再应用。按存储坐标变换，不自动跨周期边界展开或回卷。整次修改可一步撤销。
4. **[溶剂壳层交换与驻留](使用手册.md#events)。** 指定进出阈值和最短停留时间，区分完整驻留和采样首尾截断。几何壳层成员变化不等于发生化学反应。

#### 本地文件与交接

1. **[验收上次本机批次](使用手册.md#export)。** 选择原输出目录，核对字节数和 SHA-256。只有首次写入记录可核实、来源与重新生成内容仍匹配的缺失文件，才可确认补齐。已有文件不覆盖。
2. **[比较本机上一版](使用手册.md#export)。** 本机单帧覆盖后可先查看两版信息，再将上一版另存为同格式的新文件。当前文件和加密恢复记录均不变，另存副本不加密。
3. **[验收交接 ZIP](使用手册.md#handoff-240)。** 选择或拖入本应用生成的原始算例产物或科研交接包，最多 64 MiB、128 项。在本机检查缺失、改变、额外和未核实项，不解压、不执行、不上传。摘要一致不能证明作者身份。

#### 计算复核与桌面

1. **[VASP 联合收敛](使用手册.md#vasp-compare)。** 以选定结果为基准，在 ENCUT × k 网格上比较每原子能量、力和可用的压力。缺格、不相容、未核实或未收敛时不给推荐。候选只适用于当前采样矩阵和所选阈值。
2. **[项目算例库](使用手册.md#cases)。** 手动加入算例，核对后冻结证据。主动重读时区分结果变化与来源不可用，不替换原快照。
3. **[VASP 输入查重](使用手册.md#batch)。** 提交前查看有摘要依据的重复提示。选填的旧目录只读。缺少证据不能证明算例唯一，发现重复也不会自动跳过或提交作业。
4. **[核对运行版本](使用手册.md#desktop)。** 在「关于」比较桌面端、页面、后端和标准快捷方式的可用证据。缺少依据和版本不一致分开显示。复制的诊断不含本机路径，也不能据此认定已在线发布。
