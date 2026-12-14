# MatHPC Workbench 2.4.2 · Source changes / 源码变更

[English guide](user-guide.en.md#modeling-242) · [简体中文](#zh) · [2.4.1](source-changes-2.4.1.md)

### English

This note describes the local source update after 2.4.1. It does not announce an installer, a desktop upgrade or a GitHub Release.

1. **Atom numbers.** Show the overall index or number each element separately. Filter labels by element without changing atom IDs. Hidden atoms leave gaps and periodic images reuse their source numbers.
2. **Modeling recipes.** Check which source properties changed before replay. Keep the original binding or explicitly confirm a new source, then replay and inspect each model. The optional version 1 summaries do not replace the overall source check.
3. **Water and electrolyte.** Compare integer water and NaCl counts against target nominal density and concentration. Review the achievable values and deviations before placing anything. Apply only to the working copy and save a placement report separately.
4. **Cell edges and Fit view.** Atoms hide the portions of cell edges behind them as you rotate the structure. **Fit view** centers the visible model, including atom radii and cell edges, and aims to fill about 90% of the limiting canvas dimension. Resizing the window preserves a manually adjusted camera.

<a name="zh"></a>

### 简体中文

以下是 2.4.1 之后的本地源码更新，不代表已制作安装包、升级桌面版或发布 GitHub Release。[操作手册](使用手册.md#modeling-242)

1. **原子序号。** 可显示总序号或元素内序号，也可只标某种元素。原子 ID 不变，隐藏不重排，周期镜像沿用源原子的序号。
2. **建模配方。** 重放前核对源结构差异。可保留原绑定，或明确确认新来源后再重放，逐个复核构型。配方 v1 新增的可选分项摘要不替代总指纹检查。
3. **显式水层与电解质。** 根据目标名义密度和浓度比较水分子数与 NaCl 对数的整数方案，核对实际值和偏差后再放置。只对工作副本应用修改，放置报告另存。
4. **晶胞线框和适应窗口。** 旋转结构时，原子会遮住位于后方的线段。「适应窗口」计入原子半径与晶胞边线，将可见结构居中放大，宽或高先接近画布对应尺寸的 90% 时停止。手动调整视角后，改变窗口大小不会重置相机。
