# Changelog · 更新日志

Each release covers the changes since the previous GitHub Release. Dates use China Standard Time (UTC+8).

每个版本汇总自上一次 GitHub Release 以来的变更，发布日期使用北京时间（UTC+8）。

## 2.3.0 · 2026-12-14

### English

#### Windows packages and guides

1. Added a per-user Windows x64 installer with its own Java 21 runtime, Start menu entry, optional desktop shortcut and uninstaller. The portable ZIP still works with a local Java 11 or newer.
2. Protected existing portable folders during setup. Upgrades and uninstallation preserve runtime data. Each download has a SHA-256 checksum.
3. Updated the illustrated English and Simplified Chinese guides. Added offline examples for elasticity, phonon modes and COHP, and corrected scientific terms in the English interface.

#### SSH, terminal and remote files

1. Added verified pause and resume for large regular downloads and desktop uploads from disk. Rechecks cover the source and partial copy after a restart or disconnection.
2. Added a two-pane folder comparison with recursive listing, text differences, checksum verification and reviewed copy directions. Overwrites require confirmation.
3. Added syntax highlighting, parameter and line navigation, revision comparisons and per-conflict merging to the remote editor. Improved terminal reconnection, directory reporting and file filtering.

#### Cases, jobs and convergence

1. Linked case timelines to input changes, job submissions, restarts, output records and matched structure frames. Reopening a bookmark checks source evidence before jumping.
2. Added candidate batches for dopants, terminations and cutoff tests with resource estimates, local ZIP export and separate confirmation of remote creation and submission.
3. Added dependency review for Slurm and PBS workflows, checks for new outputs and products, and optional Windows notifications for watched jobs. Missing submission receipts pause further action.
4. Added static convergence comparisons by variant. Report changed inputs, missing cutoff evidence, incomplete queue totals and unrecognized scheduler records.

#### Structure workbench and MD

1. Grouped analysis tools by task, separated actions from explanatory text and improved navigation with Quick access and Ctrl+K.
2. Added CHGCAR, CHG and CUBE density differences with signed surfaces, planar profiles, integrals and grid exports.
3. Added local order, Q₄/Q₆, strain and D²min analysis. Periodic networks identify components, rings and changes in bond lifetimes.
4. Linked trajectory events to thermodynamic series. Added MD sampling checks for drift, block errors and autocorrelation, with clearer diagnostics for missing IDs or incomplete frames.

#### VASP and pressure analysis

1. Added a VASP 5.4.4 input generator with eight task presets, structure and constraint review, spin setup, potential order checks and a local project archive. Licensed potentials remain external.
2. Added static enthalpy comparisons and third-order Birch–Murnaghan fits. Check the energy basis, preserve pressure overrides and locate closely spaced crossings within the sampled range.
3. Linked PROCAR weights to band and DOS views. Added fitted directional effective masses with fit-window, path-segment and residual checks.

#### Electronic structure and elasticity

1. Added built-in reading of VASPKIT tables and calculations from EIGENVAL, PROCAR and DOSCAR. Inspect the first Brillouin zone and export reciprocal paths and input templates.
2. Read elastic blocks from OUTCAR or use a stiffness matrix. Validate shear ordering, units and zero-stress bulk stability before calculating Voigt, Reuss and Hill estimates.
3. Added plane sections and interactive 3D maps of E, β, G and ν with transverse extrema, sampling comparisons and PNG or DAT export.

#### Phonopy and vibrations

1. Added phonon spectra, imaginary-mode review and complex displacement playback with mass handling. Inspect site and directional contributions, participation ratios and near-degenerate groups.
2. Track a mode through a continuous segment by eigenvector overlap. Compare alternate matches and reverse checks and export the trace with its review flags.
3. Added displacement generation, force collection, harmonic dispersion, mesh DOS, thermal curves and quasi-harmonic volume fits with validity checks.

#### COHP and periodic contacts

1. Read bonding curves, integrated lists and projection diagnostics. Added an independent localized Hamiltonian workflow with orbital and translation checks.
2. Compare groups across pages with periodic contact deduplication, orbital selections, signed integrals, rankings and structure links.
3. Compare A and B within one snapshot. Review shared contacts, per-bond and summed quantities, energy-resolved differences, and bins by element pair and length. Export all nonempty bins and membership.

#### CP2K and LAMMPS output analysis

1. Strengthened support for CP2K output variants, grid evidence and force and stress sources. Kept optimization steps distinct from molecular dynamics time.
2. Linked LAMMPS thermodynamic samples with indexed trajectory frames for figure insets and structural events. Unmatched steps stay unassigned.

#### Scientific plots and illustrations

1. Added error bars, replicate statistics and checked plot packages that reopen with the plotted data, uncertainties and style.
2. Added view-only slicing, anchored annotations and independent rotation and trajectory rendering to WebM or transparent APNG.
3. Compose up to six panels with linked or manual structure insets, draggable positions, local drafts and SVG, PDF or PNG export.

### 简体中文

#### Windows 发行包与使用手册

1. 新增仅为当前用户安装的 Windows x64 安装包，自带 Java 21、开始菜单入口、可选桌面快捷方式和卸载程序。便携 ZIP 继续使用本机 Java 11 或更高版本。
2. 安装时保护已有便携版目录，升级与卸载保留运行数据。两种下载均提供 SHA-256 校验文件。
3. 更新中英文图文手册，提供弹性、声子模态和 COHP 离线示例，并修正英文界面的专业术语。

#### SSH、终端与远程文件

1. 普通大文件下载和桌面磁盘上传支持暂停与校验续传。断线或重启后重新检查来源与部分文件。
2. 新增双栏目录比较，支持递归列出文件、文本差异、校验和核对与复制方向预览。覆盖须单独确认。
3. 远程编辑器增加语法高亮、参数与行号跳转、版本对照及逐项合并冲突。改进终端重连、目录来源提示和文件筛选。

#### 算例、作业与收敛判定

1. 算例时间线关联输入变化、作业提交、续算、输出记录与匹配的结构帧。重开书签时先核实来源。
2. 掺杂、终止层和截断参数可组批，预估资源并导出本机 ZIP。远程创建目录和提交作业分别确认。
3. Slurm 和 PBS 流程增加依赖审核、新输出及产物核验。已关注作业可开启 Windows 通知。缺失提交回执时暂停后续操作。
4. 按候选结构分别比较静态收敛结果。标出输入变动、截断值证据不足、队列合计不完整和未识别的调度记录。

#### 结构工作台与分子动力学

1. 分析工具按任务分组，区分操作、数值和说明，改进快速访问与 Ctrl+K 导航。
2. 加入 CHGCAR、CHG 和 CUBE 密度差分，支持正负等值面、平面平均、积分和网格导出。
3. 增加局域有序度、Q₄/Q₆、局部应变和 D²min 分析。周期网络可检查连通分量、环、成断键与寿命。
4. 轨迹事件与热力学曲线联动。新增 MD 取样区间的漂移、分块误差和自相关检查，明确缺失 ID 或不完整帧的原因。

#### VASP 与高压相分析

1. 新增面向 VASP 5.4.4 的八类输入任务，核对结构、约束、自旋及势文件顺序，导出本机项目包。势文件由用户自行提供。
2. 支持静态焓比较与三阶 Birch–Murnaghan 拟合，核实能量口径，保留手动压力设置并识别采样范围内相近的交点。
3. PROCAR 权重与能带、态密度联动。增加方向有效质量拟合，核对拟合窗口、路径段和残差。

#### 电子结构与弹性分析

1. 内置 VASPKIT 表格读取与 EIGENVAL、PROCAR、DOSCAR 分析。可查看第一布里渊区，导出倒空间路径和输入模板。
2. 从 OUTCAR 读取弹性数据块或输入刚度矩阵。核对剪切顺序、单位与零初应力体相稳定性后计算 Voigt、Reuss 和 Hill 估计。
3. 增加 E、β、G 和 ν 的平面截面与交互式三维方向图，显示横向极值、方向采样差异并导出 PNG 或 DAT。

#### Phonopy 与振动模态

1. 支持声子频谱、虚频复核及考虑质量的复本征矢振动演示。可查看原子和方向贡献、参与率与近简并组。
2. 按本征矢重叠度在连续段内追踪分支，对照次选与反向匹配，导出分支及复核标志。
3. 支持生成位移、汇总静态力、简谐色散、网格态密度、热力学曲线及准谐体积拟合，并检查适用范围。

#### COHP 与周期键

1. 读取成键曲线、积分列表和投影诊断。增加独立的局域哈密顿量计算流程，核验轨道与晶胞平移。
2. 跨页比较键组，支持周期接触去重、轨道选择、正负分量积分、排名和结构联动。
3. 同一快照内比较 A、B 两组，复核共有键、每键均值与总和、分能量差值和按元素对及长度的分段统计。导出全部非空段与成员明细。

#### CP2K 与 LAMMPS 输出分析

1. 改进 CP2K 不同输出格式、网格参数、力与应力来源的核验，区分优化步和分子动力学时间。
2. LAMMPS 热力学记录通过轨迹索引关联结构事件和组图插图。步号无法匹配时保留缺失。

#### 科研绘图与图片

1. 增加误差棒、重复样本统计和带校验的图包。重开时恢复作图数据、误差和样式。
2. 新增剖切观察、锚定标注与独立的旋转及轨迹动画渲染，可导出 WebM 或透明 APNG。
3. 支持最多六个子图，插入联动结构或手动快照，拖动调整位置，保存本机草稿并导出 SVG、PDF 或 PNG。

## 2.2.0 · 2026-12-12

### English

#### Desktop and local workspace

1. Open selected files or a case folder on this PC without SSH. Inspect structures, trajectories and outputs in independent windows. Local input files stay read-only and exports go to a location you choose.
2. Start from an interactive crystal on Overview or resume work from recent cases, jobs, folders and downloads. Collapse the sidebar for more space and switch languages from Overview.
3. Refresh the icons, navigation, dialogs, light and dark themes, and keyboard focus. Adapt controls to small windows, high DPI and the system preference for reduced motion.

#### Structure workbench

1. Give the 3D canvas more space with a compact toolbar, a timeline and five task tabs. Press Ctrl+K to find a tool. Narrow windows can open the controls over the canvas and return with Esc.
2. Choose from ten surface materials, five rendering styles and six lighting directions. Adjust highlights, rim light and shadows together for atoms and bonds. Depth of field varies across the visible surfaces.
3. Rebalance default display radii for small atoms. Bond detection, coordinates and measurements retain their original values. Older saved views can retain the classic appearance.
4. Export editable SVG and desktop PDF with a vector preview. Use PNG or TIFF for depth of field and contact shadows. Large raster exports render in overlapping tiles.
5. Compare the working copy with its original frame before export. Review cell vectors, constraints, added and deleted atoms and displacements. Save a full or filtered DAT report. Hiding atoms does not count as deletion.
6. Evaluate cumulative coordination at the labeled radius, apply the half-cell limit and correct combined atom and element filters in MSD calculations.

#### Case comparison and scientific plots

1. Scan selected local or remote folders for VASP, CP2K and LAMMPS runs. Compare results by physical quantity and unit, overlay up to 24 compatible curves and export selected rows as DAT.
2. Open numeric tables or send analysis curves to Plot studio. Edit axes, tick spacing, fonts, markers and legends, save reusable styles and export SVG, PDF or PNG.
3. Widen the plot in VASP, electronic structure, CP2K and LAMMPS analysis. Restore the controls with Esc. Improve point selection, axis precision and redraws after a theme or size change.

#### Result checks and incremental reads

1. Inspect termination markers, reported failures, convergence evidence, parameter changes and structure coverage for each run. The checks distinguish missing evidence from a reported failure.
2. Verify the previous file contents before reusing OUTCAR, XDATCAR, CP2K and LAMMPS indexes. Some older indexes rebuild on first use. Refresh manually if the file changed without a change to its size or timestamp.

#### VASP output analysis

1. Separate ionic data when step numbers restart in a joined OUTCAR. Keep the source lines for the first FEXCF and EDDDAV errors in the corresponding run.

#### CP2K input and output

1. Compare generated CP2K input with the source. Preserve supported CELL_OPT pressure, cell constraints, convergence settings, MD print intervals, units and per-KIND potential files. Flag unsupported values for review.
2. Use the same KIND, basis and potential rules for import and preflight. Recognize aliases, inline definitions and external libraries. Discard stale diagnostics after an edit or target change.
3. Jump from the builder to electronic structure, run settings and output. The project editor shows whether edits are staged in the working copy before project export.
4. Keep interrupted starts separate in joined logs. Report SCF messages, completed force evaluations, matched frames and coordinate coverage separately.

#### LAMMPS log analysis

1. Read logs larger than 64 MiB in blocks, inspect source lines and resume at the last complete line. A full reread is available when the file has been rewritten.
2. Handle missing values, interleaved warnings and restarts in mapped step and time columns. Verify saved column and trajectory mappings against the source. Older links may need confirmation.

#### SSH, files, transfers and terminal

1. Group file actions by task. Ctrl+F filters a folder or searches the current text. Navigate comparison groups with both line numbers and jump from a filtered warning to the matching source.
2. Inspect two quantities against the same X axis in the reader, select a record on both plots and save one or two panels together as PNG.
3. Preserve existing local files on download, batch download and retry by assigning a numbered filename. Clear old file-system capacity readings when connections change.
4. Keep the active terminal session when resizing the window, changing navigation width or entering full screen.

#### Slurm and PBS jobs

1. Read progress from a selected output in job details, with optional 30-second refresh. Estimate remaining time when an end step and usable timing data are available.
2. Distinguish requested from allocated Slurm resources, handle job names containing vertical bars and apportion daily core-hours across the selected server time range.

### 简体中文

#### 桌面与本地工作区

1. 无需 SSH 即可打开本机文件或算例目录，在独立窗口中查看结构、轨迹和计算输出。本地输入文件保持只读，导出位置由用户选择。
2. 概览新增可旋转的晶体模型，可从最近算例、作业、目录和下载继续工作。侧栏可收起，首页可直接切换语言。
3. 重新设计图标、导航、弹窗、明暗主题和键盘焦点反馈。控件适配小窗口、高 DPI 和系统减少动态效果设置。

#### 结构工作台

1. 用精简工具栏、轨迹条和五个任务页签为三维画布留出更多空间。按 Ctrl+K 查找功能。窄窗口可打开浮动工具面板，按 Esc 返回画布。
2. 提供十种表面材质、五种渲染风格和六个光照方向。原子与键统一调整高光、轮廓光和阴影。景深随可见表面的深度连续变化。
3. 调整小原子的默认显示半径，保持成键判据、结构坐标和测量值不变。旧会话可沿用原有外观。
4. 增加可编辑 SVG、桌面 PDF 和矢量预览。需要景深和接触阴影时可选 PNG 或 TIFF。大幅位图采用重叠分块渲染。
5. 导出前可对照原始帧，核对晶胞、约束、原子增删和位移，生成完整或筛选后的 DAT 差异报告。仅隐藏的原子不计为删除。
6. 修正累计配位数的采样半径和半胞上限，修复 MSD 计算中原子与元素组合筛选的问题。

#### 多算例汇总与科研绘图

1. 扫描本机或远程选定目录中的 VASP、CP2K 和 LAMMPS 算例。按物理量与单位比较结果，最多叠加 24 条可比曲线，并导出所选行的 DAT 表格。
2. 从数值表或分析曲线进入科研绘图。调整坐标轴、刻度、字体、标记和图例，保存可复用的样式，导出 SVG、PDF 或 PNG。
3. VASP、电子结构、CP2K 和 LAMMPS 分析页可加宽图表，按 Esc 恢复侧栏。改善曲线选点、坐标精度和主题或窗口变化后的重绘。

#### 结果检查与增量读取

1. 按运行段检查结束标志、异常、收敛信息、参数变化及结构帧覆盖情况，区分未报告和明确失败。
2. 复用 OUTCAR、XDATCAR、CP2K 及 LAMMPS 索引前核对已有文件内容。部分旧索引首次使用会重建。文件大小和时间戳均未变的手动改写需主动刷新。

#### VASP 输出分析

1. 拼接 OUTCAR 的步号重新起算时，分开记录各段的离子数据。保留对应运行段中 FEXCF、EDDDAV 等异常首次出现的原文行号。

#### CP2K 输入与输出

1. 生成 CP2K 输入后可与原文比较。保留支持的 CELL_OPT 外压、晶胞约束、收敛设置、MD 输出间隔、单位和各 KIND 的赝势文件，对不支持的值提示核对。
2. 导入与预检共用 KIND、基组及赝势解析规则，识别别名、内联定义和外部库。输入或目标改变后清除过期诊断。
3. 生成器增加电子结构、计算参数和输出的快捷入口。项目编辑器显示原文修改是否已暂存到工作副本，便于导出前核对。
4. 拼接日志中单独保留启动后中止的运行段，分开统计 SCF 消息、完整力评估、轨迹帧匹配及主序列坐标覆盖情况。

#### LAMMPS 日志分析

1. 分块读取超过 64 MiB 的日志，可核对原文并从完整行边界继续增量读取。文件被改写时可完整重读。
2. 处理缺值、穿插警告和手动映射步号或时间后的续跑分段。按原文核验已保存的列映射和轨迹关联，部分旧关联需重新确认。

#### SSH、文件、传输与终端

1. 文件操作按用途分组。Ctrl+F 可筛选目录或查找文字。文本对比支持双行号和差异段跳转，异常定位可按关键词筛选并回到原文。
2. 阅读器可在共用横轴的两幅图中同步读数，支持将单图或双图保存为 PNG。
3. 普通下载、批量下载和重新下载遇到本机重名时自动编号，保留已有文件。连接变更后清除旧的文件系统容量缓存。
4. 窗口缩放、侧栏收起及进入全屏时，终端自动调整行列并保持现有会话。

#### Slurm 与 PBS 作业

1. 在作业详情中选择输出文件读取进度，可选每 30 秒刷新。结束步号和计时信息充分时给出剩余时间估计。
2. 区分 Slurm 排队申请和已占资源，处理名称中含竖线的作业，按所选服务器时间范围分摊跨日核时。

## 2.1.11 · 2026-12-11

### English

#### CP2K input and export

1. Set independent output intervals for positions, cells, forces, stress, thermodynamics, and restart files. Align position and cell output for variable-cell trajectories.
2. Configure periodic boundaries, Poisson solvers, cell constraints, flexible-cell `NPT_F`, band paths, population analysis, and density and electrostatic-potential CUBE output.
3. Review the required files and export modular CP2K inputs as a project ZIP. Save complete input templates locally and review atom references and constraints when applying them to edited geometry.
4. Get suggested `CUTOFF` and `REL_CUTOFF` starting values by element, orbital basis, and pseudopotential.
5. Verify each KIND against the libraries available over SSH or in local WSL. See which file and line matched, recognize aliases, and review missing entries and valence-count inconsistencies.
6. Generate PBE0 and HSE06 inputs for Γ-point single-point calculations in CP2K 9.1. Enable ADMM for closed-shell systems, set per-KIND auxiliary bases, and review whether the target CP2K build reports Libint.

#### Remote files

1. Show used and total capacity for the filesystem that contains the current remote directory. The directory list loads independently of the capacity query.

### 简体中文

#### CP2K 输入与导出

1. 分别设置位置、晶胞、力、应力、热力学和重启文件的输出间隔。变胞计算可对齐位置和晶胞的输出步。
2. 设置周期边界、Poisson 求解器、晶胞约束和柔性晶胞 `NPT_F`，以及能带路径、布居分析、电子密度和静电势 CUBE 输出。
3. 核对所需依赖后，将模块化 CP2K 输入导出为项目 ZIP。完整输入可在本机保存为模板，应用到编辑过的结构时可核对原子引用和约束。
4. 按元素、轨道基组与赝势提供 `CUTOFF` 和 `REL_CUTOFF` 经验初值。
5. 通过 SSH 或本机 WSL 逐个核对 KIND 所用的库条目，显示命中文件、行号和别名匹配，并提示缺失条目或价电子数不一致。
6. 生成适用于 CP2K 9.1 Γ 点单点计算的 PBE0 和 HSE06 输入。闭壳层体系可启用 ADMM 并逐 KIND 设置辅助基组。预检会显示目标 CP2K 是否报告 Libint 支持。

#### 远程文件

1. 在文件窗口显示当前远程目录所在文件系统的已用容量和总容量。容量查询独立于目录列表加载。

## 2.1.10 · 2026-12-10

### English

#### Structure workbench

1. Keep the structure canvas and all five tool tabs visible together at 960 × 700. In single-column layouts, jump between the canvas and the tool tabs while keeping the selected tab.
2. Size the canvas to fit the available space. Start with canvas controls collapsed in short, narrow windows, scroll overflowing toolbar rows, and refresh canvas resolution when the display scale changes.
3. Validate the written box bounds in LAMMPS data exports. If rounding collapses an axis, prompt the user to increase the export precision.

#### Desktop and interface

1. Open the main and detached windows within the available display area. Adapt the main navigation to narrow landscape and portrait windows.
2. Add a 75%–150% interface scale under **Settings → Appearance**. Save the setting and apply it to the main and detached workbench and analysis windows.

#### VASP output analysis

1. Read all three noncollinear magnetization components from a verified OSZICAR step and calculate their magnitude.
2. Discard the unfinished SCF trace after a restart or an invalid ionic summary to keep it out of later steps.

#### CP2K output analysis

1. Apply the well-tempered correction to HILLS free-energy curves, including the first-half comparison. Export the original summed bias in `bias_eV`. Recompute older free-energy plots or DAT files to use the corrected energy scale.
2. Skip incomplete spin pairs within a spin-polarized band sweep and retain complete k-point sets.
3. Clear the COLVAR plot and disable export when the source or parsing settings change. Discard results from a read started under previous settings.
4. Keep the chart above the data-source controls in compact windows.

#### LAMMPS output analysis

1. Exclude repeated thermo steps from verified trajectory times even when one duplicate record lacks a time.
2. Preserve printed precision when a time column is assigned manually, so close but unequal dump timestamps cannot falsely match.
3. Switch between single-column and two-column panels based on the available content width.

#### Overview and transfers

1. Restore two-entry collapsed previews for watched jobs, favorite folders, and recent activity. Keep long names and paths on one line, align cards in each row, and scroll longer lists within their expanded cards.
2. Keep transfer IDs distinct across restarts and handle duplicate IDs in older download history, so removing an Overview entry affects only the intended record.

#### Jobs

1. Make Watch and Unwatch safe to repeat when another window has already changed the watch.

### 简体中文

#### 结构工作台

1. 在 960 × 700 窗口中首屏同时显示结构画布和五个工具标签。单列布局可在画布与工具之间跳转，并保留当前标签。
2. 按可用空间分配画布大小，矮窄窗口默认收起画布控件，过长的控件行可在本行内滚动，显示缩放变化时刷新画布像素。
3. 核对 LAMMPS data 实际写出的晶胞边界，舍入使某方向的边界重合时提示提高导出精度。

#### 桌面与界面

1. 主窗口和独立窗口按所在显示器的可用区域打开，主导航适配窄横屏和竖屏。
2. 「设置 → 外观」新增 75%–150% 界面缩放，自动保存并应用于主窗口及独立工作台和分析窗口。

#### VASP 输出分析

1. 核对 OSZICAR 步号后，读取非共线磁矩的三个分量并计算模长。
2. 电子迭代重启或遇到无效离子步摘要时，丢弃未结束的 SCF 记录，避免归入后续离子步。

#### CP2K 输出分析

1. 为 HILLS 的完整历史和前半段自由能曲线应用良调元动力学换算系数，`bias_eV` 导出高斯偏置的原始合计值。用新版重新计算旧图或 DAT 可采用修正后的能量尺度。
2. 在自旋极化能带扫描中跳过缺失自旋通道的路径，保留其余完整 k 点。
3. 修改 COLVAR 文件或解析设置时清除旧图并禁用导出，丢弃按旧设置启动的读取结果。
4. 紧凑窗口中，图表显示在数据来源控件上方。

#### LAMMPS 输出分析

1. 重复的热力学日志步号不用于核对轨迹时间，即使其中一条记录缺少时间。
2. 手动指定时间列时保留日志实际打印的精度，避免把时间接近但不对应的 dump 帧错配到同一步。
3. 按内容区的可用宽度在单列和双列布局之间切换。

#### 概览与传输

1. 关注的作业、常用目录和最近访问恢复折叠时最多预览两项。长名称和路径保持单行，同排卡片对齐，展开后的长列表在卡片内滚动。
2. 传输 ID 跨重启保持唯一，并兼容旧下载记录中重复的 ID，从概览移除条目只影响对应记录。

#### 作业

1. 在其他窗口已更改关注状态后，仍可安全地重复执行关注或取消关注。

## 2.1.5 · 2026-12-09

### English

#### Branding

1. Renamed RemoteDrive-Term to **MatHPC Workbench** for SSH access, structure editing, job management, and results analysis. In-place upgrades retain existing connections and sessions.

#### Overview

1. Remove individual entries from Research cases, Recent activity, and Recent downloads in Overview. Files, case state, and transfer history are preserved.

#### Structure workbench

1. Customize constraint rings and the immersion appearance of fixed atoms and their bonds.

   Show or hide constraint rings and adjust their color and width. A translucent liquid level automatically rises above the fixed atoms, with four presets and independent colors for the liquid and immersed atoms. Include partly fixed atoms if needed and tint the submerged halves of connected bonds. The appearance carries through to PNG and TIFF exports.

2. Apply boundary thresholds to periodic bond endpoints and update bonding when an atom is kept. Symmetry selection and measurements support visible periodic images.

   Select visible copies of a site without making a supercell. Selection sets mark every visible copy and count each site once. Reconnecting kept atoms respects hidden atoms and bonds. The status bar reports coordinates for source atoms outside their cell, measurements use the exact periodic occurrence picked and clear hidden points, and layer filters use the shifted endpoints of hydrogen bonds and bond-order overlays.

#### Interface and localization

1. Group workbench analysis tools by purpose. Show the required data source, frames, and selection, and let users switch from the working copy to the original trajectory.
2. Support English search in the analysis tool finder and update 190 English interface entries across structure editing, VASP, CP2K, LAMMPS, and Multiwfn. [Audit](docs/analysis-english-audit.md)

### 简体中文

#### 软件名称

1. RemoteDrive-Term 更名为 **MatHPC Workbench（材料计算工作台）**，集成 SSH 连接、结构编辑、作业管理和结果分析。原位升级保留现有连接和会话。

#### 概览

1. 概览的科研算例、最近访问和最近下载支持逐条移除，保留文件、算例状态和传输历史。

#### 结构工作台

1. 可自定义约束圈，并调整固定原子及相连键的浸没外观。

   约束圈可开关并调整颜色和线宽。半透明液面自动抬过固定原子的上缘，提供四套配色，液体与浸没原子可分别调色。可将部分固定原子纳入着色，并同步着色相连键浸没的半段。PNG 和 TIFF 导出沿用画布外观。

2. 边缘阈值适用于跨周期键末端，保留原子后更新成键。等价选择和测量支持可见周期镜像。

   未扩胞时也可选中可见的同源镜像。选择集标记全部可见镜像，同一位点只统计一次。保留原子后重新成键时遵循已有隐藏设置。状态栏可显示源位置已在胞外的原子坐标，测量使用实际点选的镜像位置并清除被隐藏的测量点，晶层筛选使用氢键和键级图层在周期平移后的实际端点。

#### 界面与本地化

1. 结构工作台按用途归类分析工具，提示所需的数据来源、帧和选区，并提供从工作副本切回原始轨迹的入口。
2. 分析工具查找支持英文关键词，修正结构编辑、VASP、CP2K、LAMMPS 和 Multiwfn 的 190 处英文界面用词。 [排错记录](docs/analysis-english-audit.md)

## 2.1.0 · 2026-12-09

### English

#### Structure workbench

1. Periodic images and supercells share a panel. A valid cell range directly updates the working copy, atom table, and export. Boundary aids use fractional or Cartesian thresholds. The original cell and replicas have independent outline styles, with an option to draw only the outer outline.
2. The atom table distinguishes hiding from deletion and keeps deleted rows for restoration. Canvas selection and Delete hide atoms and bonds.
3. Cell editing and periodic wrapping preview the changed geometry in the canvas. Operation history supports jumping between steps and restoring the initial structure and view.
4. The atom table filters by state and subcell and supports bulk Hide, Delete, and Restore. Periodic display retains framing. History stays beside the canvas, export shows the source and image dimensions, and sessions can save the edited copy. Analysis panels identify the source they read.
5. Supercell resizing carries over matched outside-cell settings. History jumps update just the final state. Compare an edited copy directly with its original. Image export supports exact pixel dimensions and a crop guide. Slab candidates show the cut, terminations, and vacuum in the side view. Depth blur has an adjustable slope.
6. Atom-table deletions keep a recoverable row in place. Select a single site to include its visible copies or sites in the same symmetry orbit. Picked atoms show Cartesian and fractional coordinates. Canvas controls collapse independently and rotation accepts a typed angle.
7. Geometry previews explain how to resume picking. Depth blur follows the visible surface of atoms and bonds. The migration path panel explains variable-cell inputs and can switch back to the original trajectory.

#### CP2K input and export

1. CP2K structure export supports fractional coordinates, a shared filename prefix, optional fixed-atom and KIND fragments, and a file review. The input builder and project editor explain parameter units and trial settings.

#### Reader and editor

1. Reader searches preserve warnings.

#### Remote files

1. File actions retain their source server.

#### Jobs and accounting

1. Job details retain sub-minute runtimes and paths containing spaces.

#### VASP output analysis

1. VASP removes stale OSZICAR supplements when run counts disagree.

#### CP2K output analysis

1. CP2K validates PDOS sampling and convergence-scan grids before calculation.

### 简体中文

#### 结构工作台

1. 周期镜像和超胞共用一个面板。有效范围直接更新工作副本、原子表和结构导出。边缘辅助显示可用分数坐标或笛卡尔距离阈值。原胞与子胞可独立设置线框，支持只画超胞外框。
2. 原子表区分隐藏和删除，保留删除行供还原。画布选择后的按钮与 Delete 快捷键用于隐藏原子和键。
3. 晶胞修改和周期回卷可在画布预览。操作历史支持跨步骤跳转，以及恢复初始结构和视图。
4. 原子表支持按状态与子胞筛选以及批量隐藏、删除、还原。周期显示保留取景，操作历史放在画布旁。导出显示来源与图片像素尺寸，会话可保存编辑副本。分析面板标明读取的数据来源。
5. 调整超胞范围时继承能对应的胞外设置。历史跳转只刷新目标状态。可一键对照工作副本和原始结构，按固定像素尺寸配合取景框出图。晶面候选侧视图显示切面、终止层和真空。景深支持调节模糊斜率。
6. 删除原子后原位保留可还原的表格行。选中一个原子可联选可见的同源副本或同一对称轨道的原子。点选状态显示笛卡尔和分数坐标。画布工具可独立收起，旋转角度直接输入。
7. 结构预览提示如何恢复点选和框选。景深沿原子和键的可见表面变化。迁移轨迹面板说明变胞输入的准备方法，并可切回原始轨迹。

#### CP2K 输入与导出

1. CP2K 结构片段支持分数坐标、统一文件名前缀、可选固定原子和 KIND 文件以及导出核对。输入生成器和项目编辑器提供单位、作用和试算取值说明。

#### 阅读器与编辑器

1. 阅读器查找保留警告高亮。

#### 远程文件

1. 文件操作绑定来源服务器。

#### 作业与核时

1. 作业详情保留秒数和含空格的路径。

#### VASP 输出分析

1. VASP 在运行段不匹配时清理旧 OSZICAR 补充数据。

#### CP2K 输出分析

1. CP2K 在计算前检查 PDOS 采样参数和收敛扫描网格。

## 2.0.15 · 2026-12-09

### English

#### Structure workbench

1. Open the Atom table from a dedicated tab beside the viewport or from the workbench header. The table and viewport share selection, and the table still shows each atom’s constraint status.
2. Edit → Atom constraints groups single-atom and batch editing. Batch edits default to selected atoms, with an explicit option to use the atom table filters. Saved workbench sessions restore their original tool tab.

### 简体中文

#### 结构工作台

1. 原子表移到画布旁的独立页签，工作台顶部也可一键打开。列表与画布共用选区，表内可查看每个原子的约束状态。
2. 「编辑 → 原子约束」集中设置单原子和批量约束。批量默认作用于选中原子，也可明确选择原子表筛选结果。恢复旧会话时仍会回到原先的工具页签。

## 2.0.14 · 2026-12-09

### English

#### Remote files

1. Files enforces its 100-item selection limit. Creating folders or deleting items refreshes the originating view if it is still open. Favorite file shortcuts preserve filenames containing commas.

#### Reader and editor

1. The reader highlights the correct text after Unicode characters. The editor retains uniform line endings, and the text diff treats Windows and Unix line endings as equivalent.

#### Transfers

1. Batch downloads honor the configured download folder. Destination names are checked for collisions before queuing the batch.

#### SSH and terminal

1. Opening Terminal from Files opens one shell at the selected directory, including `/`, or changes directory in the already-connected shell. Reconnection orders output reads and keeps the active server selected. Paste follows the terminal's bracketed-paste mode. Terminal output retains the initial prompt, preserves split UTF-8 characters, and reads split working-directory reports, including paths containing literal plus signs.

#### Jobs and accounting

1. Switching server or scheduler clears the old job list and CPU-time summary and invalidates their outstanding queries.

#### Structure workbench

1. RDF coordination includes observations with zero neighbors. Filtered trajectory coordination handles unidentified elements, and CP2K PDB reports supply recorded time to trajectory-event analysis.

#### Structure formats

1. PDB alternative conformations keep connectivity to the retained site. PDB export catches cells that become invalid at the format’s fixed precision. LAMMPS data export omits incomplete type sections while preserving numeric type IDs.

#### CP2K output analysis

1. CP2K PDOS reports damaged or incomplete blocks and plots the remaining usable blocks.

### 简体中文

#### 远程文件

1. 文件多选遵守 100 项上限。新建目录或删除项目完成时，仅刷新仍打开的来源视图。收藏快捷文件时保留文件名中的逗号。

#### 阅读器与编辑器

1. 阅读器搜索正确高亮 Unicode 文本。编辑器保留原文件统一使用的换行格式，文本对比将 Windows 和 Unix 换行视为等价。

#### 文件传输

1. 批量下载使用设置中的保存位置，并在加入队列前检查目标文件名冲突。

#### SSH 与终端

1. 从文件页打开终端时，在所选目录建立一次连接，支持根目录 `/`，也可以在已有会话中切换目录。重连会按顺序读取输出并保持服务器选择。粘贴遵循终端的括号粘贴模式。初始提示符、跨数据块的 UTF-8 字符和工作目录上报可完整读取，目录中的 `+` 会保留。

#### 作业与核时

1. 切换服务器或调度器后，清除旧作业和核时结果，并使未返回的旧查询失效。

#### 结构工作台

1. RDF 配位统计计入零邻居观测。轨迹配位按元素筛选时可处理未知元素，轨迹事件分析可使用 CP2K PDB 帧记录的时间。

#### 结构格式

1. PDB 选定替代构象后保留有效的连接关系，导出会拦截固定精度下退化的晶胞。LAMMPS data 保留数字类型编号，省略不完整的类型节。

#### CP2K 输出分析

1. CP2K PDOS 会提示损坏或不完整的区块，并保留可用数据。

## 2.0.13 · 2026-12-08

### English

#### Remote files

1. Opening a file through its remote path uses the same format detection as the file list. Text still opens at the end if a saved reading position cannot be retrieved.

#### Transfers

1. Active transfers show that cancellation is pending even as progress updates arrive. Clearing history keeps the active page and discards older snapshots.

#### Jobs and accounting

1. The Jobs page keeps the latest current/history query. Core-hour accounting honors explicit zero values and checks date order. Slurm job-detail actions support paths containing spaces.

#### Structure workbench

1. Trajectories display their first complete frame as soon as it is indexed. A repeated slider release reuses the current read, and returning to the displayed frame cancels the pending jump. An invalid link in a new workbench falls back to the first available frame.
2. The session manager restores valid entries alongside damaged records. Structure previews update the element legend and defer session saves until you apply or cancel the preview. Late PNG/TIFF results preserve newer frame-navigation messages.

#### LAMMPS analysis

1. Manually mapped LAMMPS time columns use the time unit of their run in plots and DAT exports.

### 简体中文

#### 远程文件

1. 输入远程文件路径时，使用与文件列表相同的格式识别。无法取回上次阅读位置时，文本仍可从末尾打开。

#### 文件传输

1. 传输进度刷新会保留「正在取消」状态。清空记录后停留在当前页面，旧查询不会恢复已清空的记录。

#### 作业与核时

1. 当前和历史作业查询以最近一次操作为准。核时保留调度器返回的 0，并检查日期顺序。Slurm 作业详情支持含空格的工作目录和输出路径。

#### 结构工作台

1. 首个完整轨迹帧就绪后自动显示。滑条重复提交时复用已有读取，拖回当前帧可取消待处理的跳转。新开工作台遇到失效联动时回到首个可用帧。
2. 会话记录部分损坏时仍可恢复有效条目。结构预览会更新元素图例，确认或取消后方可保存会话。PNG/TIFF 保存结果不会覆盖较新的定位提示。

#### LAMMPS 分析

1. LAMMPS 手动指定时间列后，曲线与 DAT 导出使用该运行段的时间单位。

## 2.0.12 · 2026-12-08

### English

#### Structure workbench

1. Jumping or scrubbing back to the displayed frame keeps hidden objects, selection, and undo history. Image export uses the retained view.
2. A pointer press on one trajectory frame cannot select an object on the next frame.
3. If a link from calculation analysis fails validation, the current working copy stays open.

### 简体中文

#### 结构工作台

1. 用帧序号、原始步号或滑条重新定位到当前帧时，保留隐藏对象、选区和撤销记录。图片导出采用保留后的画面。
2. 鼠标按下与松开之间如果切了帧，会忽略这次点选，避免误选新帧上的对象。
3. 计算分析联动帧校验失败时，保留当前打开的编辑副本。

## 2.0.11 · 2026-12-08

### English

#### Structure workbench

1. Moved the collapsible element legend to the toolbar above the structure canvas. Color, counts, and fixed-atom information remain visible when the side tools are collapsed.

### 简体中文

#### 结构工作台

1. 将可折叠的元素图例移到结构画布上方的工具栏。收起侧栏后仍可查看元素颜色、数量及固定原子说明。

## 2.0.10 · 2026-12-08

### English

#### Structure workbench

1. Quick and named workbench sessions restore panel expansion across languages, including sessions previously saved in English. They also restore the numerical rotation controls and keep user-entered session names verbatim.
2. The style list updates across open workbench windows. Reapplying an unchanged system style preserves the current selection. Quick-session restoration reads the latest save from local storage.

#### Interface and localization

1. Corrected English status text for session restoration, export, and read errors.

### 简体中文

#### 结构工作台

1. 结构工作台的快速保存和命名会话可跨语言恢复面板折叠状态，包括以前在英文界面保存的会话。会话也会恢复定角旋转控件，用户输入的会话名称保持原样。
2. 多个工作台窗口实时更新样式列表。重复应用同一体系样式时，未变化的可见性不会清除当前选择。恢复快速保存时读取本机最新记录。

#### 界面与本地化

1. 修正会话恢复、导出和读取错误等英文提示。

## 2.0.9 · 2026-12-08

### English

#### Structure workbench

1. New workbench windows start with default appearance, view, and controls. Use Style presets or Session manager to restore saved settings on demand.
2. Rotate about horizontal X, vertical Y, or screen-normal Z, including for structures without a cell. The default angle is 5°. The list includes ±5° and ±10° alongside custom angles.
3. The style name accepts input after saving or applying a preset. Replacing an existing name uses an in-panel confirmation.

### 简体中文

#### 结构工作台

1. 每次打开结构工作台都采用默认外观、视角和工具设置。需要时可从「样式预设」或「会话管理」手动恢复。
2. 可绕屏幕水平 X、竖直 Y 或垂直屏幕 Z 轴旋转，无晶胞结构也适用。默认 5°，可选 ±5°、±10° 或自定义角度。
3. 保存或应用样式后可继续输入样式名称。同名替换在面板内确认。

## 2.0.8 · 2026-12-08

### English

#### Structure workbench

1. Fixed-atom rings share their atom's depth in the viewport and exported images. Opaque foreground atoms hide the overlapping portion, and translucent atoms allow rear marks to show through.

### 简体中文

#### 结构工作台

1. 固定原子的黄色标记随原子参与遮挡。前方不透明原子遮住重叠部分，半透明原子仍可透出后方标记。画布和图片导出遵循同样的规则。

## 2.0.7 · 2026-12-08

### English

#### Structure workbench

1. Enter custom positive, negative, or fractional rotation angles around the selected crystal axis.
2. System style presets save rotation, zoom and pan alongside display settings such as the outside-cell atom style. The framing adapts to the target structure's bounds and the current canvas size. Undo and redo restore the camera and display together.
3. Fixed-atom rings stay visible above overlapping atoms in the viewport and image exports.

### 简体中文

#### 结构工作台

1. 可沿所选晶轴输入自定义正负角度和小数。
2. 体系样式同时保存旋转、缩放、平移和晶胞外原子样式等外观设置。应用时按目标结构和画布尺寸换算构图，撤销与重做会一起恢复视角和外观。
3. 固定原子的黄色标记显示在其他原子上方，画布和导出图片均保留标记。

## 2.0.6 · 2026-12-08

### English

#### Structure workbench

1. Drag rotation uses consistent horizontal and vertical screen axes. Select a crystal axis and signed angle for exact rotations.
2. Keep or hide selected outside-cell atoms and bonds in one action. Choose dashed outlines, full spheres or translucent spheres for outside atoms.
3. Undo and redo camera movements, display changes and structure edits in the same order. Save reusable basic styles and system styles in the local workbench.

### 简体中文

#### 结构工作台

1. 鼠标拖动绕屏幕轴旋转，水平和垂直灵敏度一致。可选 a、b、c 晶轴和正负固定角度。
2. 可批量保留或隐藏选中的晶胞外原子与键。晶胞外原子支持虚线、实体和半透明样式。
3. 视角、显示和结构修改按操作顺序撤销和重做。可保存本机基础样式和体系样式，供其他结构复用。

## 2.0.5 · 2026-12-08

### English

#### Remote files

1. **Rename** in the remote file list opens an app dialog with the original name. Submit with Enter or confirm, and correct rejected names in place. After a successful rename, the visible directory refreshes.

#### SSH/SFTP

1. The remote rename resolves literal paths and checks for an existing target name before submitting the SFTP operation.

### 简体中文

#### 远程文件

1. 远程文件列表中的「重命名」会打开软件内输入框，预填原名称。可按回车提交，失败时可在原弹窗修改，成功后刷新当前目录。

#### SSH/SFTP

1. 远程重命名以字面路径处理名称，提交 SFTP 操作前检查目标是否已存在。

## 2.0.4 · 2026-12-08

### English

#### Structure workbench

1. Depth of field blurs atoms and bonds progressively behind the near part of the structure. The same effect appears in image export.
2. The side tools return to their narrower width and scroll within the height of the whole structure panel, including its status area.
3. Undo and Redo on the viewport toolbar cover structure edits, object deletion and restoration in the view, and bond cutoff changes. Windows shortcuts are Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z.

### 简体中文

#### 结构工作台

1. 景深模糊根据相机深度同时模糊远处的原子和键，图片导出沿用同一效果。
2. 恢复较窄的侧边工具栏，工具栏底部与包含状态区的结构面板底部齐平，展开内容在工具栏内滚动。
3. 画布上方的撤销、重做支持结构编辑、画面删除与恢复，以及成键阈值调整。快捷键为 Ctrl+Z、Ctrl+Y 和 Ctrl+Shift+Z。

## 2.0.3 · 2026-12-08

### English

#### Structure workbench

1. The element color panel keeps RGB, HSL, the palette and the color picker in sync.
2. The viewport and side tools use equal-width columns. The tools scroll independently.
3. Doping results distinguish a shortage of distinct variants after an exhaustive search from a limited search that may have missed variants.
4. Slab modeling separates the cut on the original cell from the resulting slab preview. Suggest a cut at the widest gap between atom layers or choose a termination manually. Place the vacuum above, below, or equally on both sides.

### 简体中文

#### 结构工作台

1. 元素颜色面板同步 RGB、HSL、颜色表和颜色选择器。
2. 结构画布一栏与侧边工具栏等宽，工具栏内部独立滚动。
3. 掺杂方案不足时明确区分位点组合已检查完毕和达到搜索上限两种情况。
4. 晶面建模分开预览原晶胞上的切面和生成的薄片。可按最宽原子层间距推荐偏移、手动选终止层，并将真空放在一侧或均分在两侧。

## 2.0.2 · 2026-12-08

### English

#### Structure workbench

1. Atom and bond opacity starts at 100%. The shared appearance menu supports individual and filtered overrides, with a reset to the overall setting.
2. Atoms and bonds share the new satin ceramic material. A separate depth effect softens distant atoms, and element colors can be edited using RGB or HSL.
3. Browse doping variants with a slider and cyan site outlines. Applying another variant in the same batch uses the original template.
4. The side inspector scrolls independently at standard workbench widths.

### 简体中文

#### 结构工作台

1. 原子与键默认不透明度为 100%。「原子与键外观」支持单独设置、筛选批量设置，以及恢复为总体设置。
2. 原子和键共用新增的缎面陶瓷材质。可以独立开启远处原子虚化，元素颜色支持 RGB 和 HSL。
3. 使用滑条和青色位点圈查看掺杂候选。应用同一批的另一候选时沿用原模板。
4. 常规窗口宽度下，侧边工具面板独立滚动。

## 2.0.1 · 2026-12-08

### English

#### Structure workbench

1. Changing the selected doping sites clears their old variants and cancels any calculation tied to that selection.
2. Doping archives are packed in the background with progress and cancellation. Cancelled packing preserves the variants for retry. Closing the workbench stops pending packing.
3. Symmetry deduplication compares distinct host-site mappings. PDB substitutions clear old charge fields while preserving residue and atom identifiers.

### 简体中文

#### 结构工作台

1. 改选掺杂位点后会清除旧候选，并取消使用旧选区的计算，避免迟到结果替换当前预览。
2. 掺杂方案 ZIP 在后台打包，显示进度，支持取消后保留候选并重试。关闭工作台会停止待完成的打包。
3. 对称去重只比较原元素的不同位点映射。替换原子时清除 PDB 的旧电荷字段，并保留残基和位点编号。

## 2.0.0 · 2026-12-08

### English

#### Structure workbench

1. The structure workbench supports substitutional doping by manual selection or seeded variant generation. Preview highlighted sites, apply a variant, and use undo or redo.
2. Merge configurations by parent-cell symmetry and exclude selected local references. Export POSCAR or ExtXYZ variants in a ZIP with a site manifest.
3. Refined preview and panel lifecycle handling and added illustrated doping instructions in both languages.

#### Structure formats

1. Validate PDB model and entry boundaries.

#### CP2K output analysis

1. CP2K recognizes `SCALED .FALSE.` and `ANGLES`, reports unresolved external cells, and retains valid fields in energy rows with overflow.

### 简体中文

#### 结构工作台

1. 在结构工作台加入替位掺杂。可手动选点，也可指定元素、数量和种子生成候选方案。预览高亮替换位置，可应用、撤销和重做。
2. 支持母晶胞对称去重和本机已有结构排除。批量 ZIP 包含 POSCAR 或 ExtXYZ 与原子位点清单。未找到足够方案时区分已穷尽和达到搜索上限。
3. 优化编辑预览与面板生命周期，双语手册增加掺杂操作和截图。

#### 结构格式

1. 普通 PDB 验证模型闭合和条目边界。

#### CP2K 输出分析

1. CP2K 识别 `SCALED .FALSE.` 与 `ANGLES`，提示未载入的 `CELL_FILE_NAME`，能量表保留局部溢出行中的有效值。

## 1.1.9 · 2026-12-07

### English

#### LAMMPS analysis

1. Plot per-atom property histories from native text dumps, including force, velocity, charge, mass, and custom scalar columns. Track atom IDs or group by the selected atoms, type, or molecule.
2. Export selected curves, missing values, and per-frame membership and sample counts in DAT. Use recorded dump time, verified log time, steps, or frame numbers on the X axis.
3. Filter or group LAMMPS MSD by type and molecule. Calculate RDF and coordination for type pairs. Updated both illustrated guides and translations.

### 简体中文

#### LAMMPS 分析

1. 在 LAMMPS dump 的结构工作台绘制原子属性历史。支持速度、力、电荷、质量及自定义数值列，提供按原子 ID、选中组、类型或分子的曲线和 DAT。
2. 显示缺值和覆盖情况，导出逐帧有效原子数与组内原子数。横轴可采用 dump 时间、已核对的日志时间、步号或帧号。
3. LAMMPS MSD 支持按类型、分子分组和筛选，RDF 与配位统计可用类型对。更新双语界面及图文操作手册。

## 1.1.8 · 2026-12-07

### English

#### LAMMPS analysis

1. LAMMPS MSD and diffusion use recorded dump times or uniquely verified log times. Single-origin MSD handles variable timesteps, and reduced LJ time stays in τ.
2. Read quoted thermo column names and known numeric formats. Frame matching accounts for printed precision, and ambiguous header roles can be assigned manually.
3. Map renamed dump coordinates, IDs, and image flags. Keep the validated prefix and report where indexing stopped.
4. Cancel a refresh, retain run associations, and navigate from a structure frame to its matching log record.

### 简体中文

#### LAMMPS 分析

1. LAMMPS 的 MSD 和扩散拟合采用 dump 的真实时间或唯一匹配的日志时间。变步长可按实际时间计算单参考帧 MSD，LJ 约化时间保留 τ。
2. 解析带空格的日志列名和已知浮点打印格式，按实际打印精度核对时间。无法安全拆分的表头可手动确认列角色。
3. 可映射重命名的 dump 坐标、原子 ID 和镜像标志。遇到格式错误的帧会提示位置并保留已验证的前段。
4. 增加可取消的日志刷新和轨迹重读，保存每个运行段的关联，支持从结构帧返回唯一匹配的日志记录。

## 1.1.7 · 2026-12-07

### English

#### LAMMPS analysis

1. Added LAMMPS analysis for single-line, multi-line, and YAML thermodynamic output. Plot by simulation time, step, or record index, assign custom column roles, and export DAT for Origin.
2. Link a native text dump segment, check its step, time, and units, and open the matched frame. View a data reference structure and inspect stored atom velocities, charges, forces, and molecule IDs.
3. Report repeated steps, missing frames, unit or time conflicts, and unfinished records. Updated the bilingual interface, README files, and illustrated guides.

### 简体中文

#### LAMMPS 分析

1. 新增 LAMMPS 计算分析。按段读取单行、多行及 YAML 热力学输出，按模拟时间、原始步号或记录序号绘图，可确认自定义列并导出供 Origin 使用的 DAT。
2. 支持选择文本 dump 轨迹段，核对步号、时间和单位后打开结构帧，也可打开 data 参考结构。选中的原子可查看文件中已有的速度、电荷、力和分子 ID。
3. 提示续算中重复的步号、日志缺帧、单位和时间冲突，以及末尾未写完的记录。更新双语界面、README 和图文手册。

## 1.1.6 · 2026-12-07

### English

#### CP2K input and export

1. Local CP2K preflight in WSL reports problems with the working directory, executable, temporary input, or timeout. CP2K syntax errors keep the original diagnostic output.
2. The Windows launcher sends the input and dependency paths through standard input, preserving spaces and Unicode and supporting longer dependency lists.

### 简体中文

#### CP2K 输入与导出

1. 本机 WSL 的 CP2K 预检分别报告工作目录、可执行程序、临时输入和超时问题。CP2K 自身的语法报错仍显示原始输出。
2. 输入和依赖路径通过标准输入传给 WSL。含空格或中文的依赖路径，以及较长的依赖列表，可按原值核对。

## 1.1.5 · 2026-12-07

### English

#### Transfers

1. Cancel active uploads from Transfers. Files are put in place after the upload finishes, preserving existing targets when the write fails or is canceled. Auto-rename tries another name if a concurrent writer takes the target.

#### Reader and editor

1. The editor requires valid UTF-8 and uses the original bytes for conflict checks. Saves enforce the 512 KB limit and recheck the remote file before replacement.

### 简体中文

#### 文件传输

1. 上传期间可从传输页取消。上传写完后才发布到目标路径，取消或写入失败时保留已有目标文件。自动改名遇到其他进程抢先创建同名文件时会继续尝试新名称。

#### 阅读器与编辑器

1. 编辑器读取有效 UTF-8，按文件原始字节检查变化。保存遵守 512 KB 上限，替换前再次核对原文件，冲突或替换失败时保留远端原件。

## 1.1.4 · 2026-12-07

### English

#### CP2K output analysis

1. Refreshing CP2K analysis rereads the initial cell from the linked input, including a newly added cell or a changed variable-cell setting at the same path.

#### Structure workbench

1. The workbench shows the first available frame while a linked target is still being indexed. Manual navigation, step search, and playback take precedence over the pending jump.

### 简体中文

#### CP2K 输出分析

1. CP2K 分析刷新时重新读取已关联输入中的初始晶胞。输入路径相同也可以读到补齐的晶胞或更新后的变胞设置。

#### 结构工作台

1. 从计算分析跳到尚未索引的轨迹帧时先显示首个可用帧。手动选帧、查找步号或播放后，以当前操作为准。

## 1.1.3 · 2026-12-07

### English

#### Reader and editor

1. Log preview keeps UTF-8 characters intact across page boundaries. Follow mode waits for incomplete characters at the end of a growing file.

#### Structure workbench

1. Structure comparison clears the previous view and displacement table when the frame, source, pairing, or alignment changes. Step and time linking can use a newly indexed B frame as soon as indexing finishes.

### 简体中文

#### 阅读器与编辑器

1. 预览大日志时，分页边界保留完整的 UTF-8 字符。跟随等待末尾尚未写完的字符补齐。

#### 结构工作台

1. 结构对比更换帧、来源或配对与对齐设置后，清空旧图和位移表。按步号或物理时间联动时，B 轨迹索引完成后可立即匹配刚就绪的帧。

## 1.1.2 · 2026-12-07

### English

#### Remote files

1. Leaving a page cancels its pending folder, preview, editor, comparison, and science summary reads. Late replies no longer reopen a page or dialog.

#### Reader and editor

1. Log following respects manual paging. Unchanged chunks keep search highlights and scroll position. A saved offset beyond a truncated file now falls back to its readable tail.

#### SSH and transfers

1. Closing password, upload-conflict, or batch-download dialogs releases the waiting operation. Uploads retain their original server and folder, and overwrite applies to duplicates explicitly approved for replacement.

#### Structure workbench

1. Closing the workbench records an in-progress trajectory analysis as canceled.

### 简体中文

#### 远程文件

1. 切换页面时取消目录、预览、编辑器、文件对比和科研概览的前端读取。迟到的响应不会抢回页面或弹窗。

#### 阅读器与编辑器

1. 日志跟随尊重手动翻页。未变化的日志片段保留查找高亮和滚动位置，重写缩短的文件可回到可读的末尾。

#### SSH 与传输

1. 关闭登录密码、上传重名或批量下载弹窗时会结束等待。上传沿用启动时的服务器和目录，只有明确选择覆盖的同名文件使用覆盖策略。

#### 结构工作台

1. 关闭工作台时，进行中的轨迹分析在结构任务记录中标为已取消。

## 1.1.1 · 2026-12-06

### English

#### Remote files

1. Double-clicking a remote filename opens it once. Multi-select updates the checkbox in place and keeps the focused row.

#### Interface and localization

1. Connection names keep their original spelling when the interface language changes.

#### Structure workbench

1. Correcting a numeric workbench field clears its own validation message.

#### CP2K output analysis

1. CP2K keeps the linked thermodynamics filename and result message after automatic association, including in English.

#### VASP and CP2K plots

1. VASP and CP2K update drag previews once per animation frame. Batched curve drawing keeps gaps and narrow extrema in long time series.

### 简体中文

#### 远程文件

1. 远程文件名双击只触发一次打开请求。文件列表多选在原位置更新勾选状态，保留当前焦点。

#### 界面与本地化

1. 切换语言时，连接名称按用户原来填写的内容显示。

#### 结构工作台

1. 结构工作台更正数字输入后会清除该字段的校验提示。

#### CP2K 输出分析

1. CP2K 自动关联热力学文件后，保留文件名及关联结果提示，包含英文界面。

#### VASP 与 CP2K 图表

1. VASP 和 CP2K 图表拖选按绘制帧更新。合并曲线绘制命令的同时保留缺步断点及尖峰，改善长序列的交互。

## 1.1.0 · 2026-12-06

### English

#### Windows desktop

1. The first GitHub Release built on the original Windows desktop source snapshot.

#### Interface and localization

1. Added Simplified Chinese and English in Settings. The local preference applies to separate scientific windows and the Windows tray menu.
2. Added English interface strings for the structure, VASP, CP2K, and other workspaces. Terminal output, source files, and scientific data retain their original contents.

#### Documentation and release process

1. Added illustrated guides in both languages, linked from both READMEs, with screenshots of synthetic sessions and cases.
2. Documented how to synchronize the desktop build, GitHub, guides, changelog, and releases.

### 简体中文

#### Windows 桌面

1. 首个 GitHub Release 基于 Windows 桌面版的初始源码快照。

#### 界面与本地化

1. 设置增加简体中文与 English 切换。选择在本机保存，并同步到独立科学窗口和 Windows 托盘菜单。
2. 结构、VASP 与 CP2K 等工作区接入英文界面。终端输出、源文件和科研数据保留原始内容。

#### 文档与发布流程

1. 两份 README 增加手册入口。中英文手册覆盖本地工作区、结构与轨迹、VASP、CP2K、Multiwfn 和导出，配套合成算例截图。
2. 交接说明记录桌面、GitHub 主分支、手册、更新日志和 Release 的同步发布办法。
