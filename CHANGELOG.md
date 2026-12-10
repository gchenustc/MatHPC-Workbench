# Changelog · 更新日志

Dates of published versions follow GitHub Releases in China Standard Time (UTC+8). Local builds are labeled separately. Each module starts its numbered list at 1.

公开版本日期以 GitHub Releases 的北京时间为准，本机版本另行标注。每个模块的改动从 1 开始编号。

## 2.1.10 · 2026-12-10 · Local build / 本机版本

### English

#### Structure workbench

1. Keep the structure canvas and all five tool tabs visible together at 960 × 700.
2. In the stacked layout, add shortcuts to jump to **Structure tools** and back to the structure view while retaining the selected tab.

### 简体中文

#### 结构工作台

1. 在 960 × 700 窗口中，画布和右侧五个工具标签可在首屏同时查看。
2. 单列布局新增「查看结构工具」与「返回结构视图」，跳转时保留当前工具标签。

## 2.1.9 · 2026-12-10 · Local build / 本机版本

### English

#### Structure workbench

1. Size the canvas using the actual space below the header and controls. Short, narrow windows start with canvas tools collapsed, with an option to expand them.
2. Keep overflowing toolbar controls inside scrollable rows, and refresh canvas resolution when the display scale changes.

#### Desktop and analysis layouts

1. Open the main and detached windows within the available area on their display. The main navigation adjusts to narrow landscape and portrait windows.
2. Add a saved 75%–150% interface scale setting for the main window and detached workbench and analysis windows.
3. Keep the CP2K chart above its data-source controls in compact layouts. Stack LAMMPS analysis panels based on the available content width.

### 简体中文

#### 结构工作台

1. 按标题与控件下方的实际剩余空间分配画布高度。矮窄窗口默认收起画布工具，可随时展开。
2. 容不下的工具栏控件在本行内滚动，显示缩放变化时刷新画布像素。

#### 桌面与分析布局

1. 主窗口和独立窗口按所在显示器的可用区域打开。主导航适配窄横屏和竖屏。
2. 新增 75%–150% 界面缩放，自动保存并同步到主窗口和独立工作台、分析窗口。
3. CP2K 在紧凑布局中优先显示图表，LAMMPS 按内容区宽度切换单列和双列。

## 2.1.8 · 2026-12-10 · Local build / 本机版本

### English

#### VASP output analysis

1. Read all three noncollinear magnetization components from a verified OSZICAR step and calculate their magnitude.
2. Drop the previous electronic iteration trace after a restart or an invalid ionic summary, so it cannot be attributed to a later step.

#### CP2K output analysis

1. Skip incomplete spin pairs within a spin-polarized band sweep and retain its complete k-point sets.
2. Clear the previous COLVAR plot and disable export when the source or parsing settings change. Discard results from an earlier read if the settings change while it is in progress.

#### LAMMPS output analysis

1. Preserve precision from the printed time values when a time column is assigned manually, so close but unequal dump timestamps cannot falsely match.

### 简体中文

#### VASP 输出分析

1. 核对 OSZICAR 后，读取非共线磁矩的三个分量并计算模长。
2. 电子迭代序号重启或遇到无效离子步摘要时，丢弃前一段未结束的 SCF 记录，避免将它归到后续离子步。

#### CP2K 输出分析

1. 自旋极化能带中，跳过缺失自旋通道的路径块，保留其余完整路径。
2. 修改 COLVAR 文件或解析设置时清除旧图并禁用导出，读取中的过时结果也不再进入当前视图。

#### LAMMPS 输出分析

1. 手动指定时间列时保留日志实际打印的小数精度，避免把时间接近但不对应的 dump 帧错配到同一步。

## 2.1.7 · 2026-12-10 · Local build / 本机版本

### English

#### CP2K output analysis

1. Apply the well-tempered correction to HILLS free-energy curves, including the first-half comparison. Export the original summed bias in `bias_eV`.

#### LAMMPS output analysis

1. Exclude ambiguous thermo steps from verified trajectory times even when one duplicate record lacks a time.

#### Structure workbench

1. Validate the box bounds as written in LAMMPS data exports. Report when rounding collapses a box axis and ask for a higher precision.

#### Overview and transfers

1. Assign transfer IDs that remain distinct across restarts. Keep hidden legacy download entries separate when their old transfer IDs match.

#### Jobs

1. Make Watch and Unwatch safe to repeat when job details were opened before another window changed the watch.

### 简体中文

#### CP2K 输出分析

1. 为 HILLS 的完整历史和前半段自由能曲线应用良调元动力学换算系数，`bias_eV` 导出高斯偏置的原始合计值。

#### LAMMPS 输出分析

1. 重复的日志步号不用于核对轨迹时间，即使某条重复记录缺少时间。

#### 结构工作台

1. 核对 LAMMPS data 实际写出的盒边界，舍入使某个方向的边界重合时提示提高导出精度。

#### 概览与传输

1. 使用跨重启不重复的传输 ID，并兼容旧 ID 重复的下载历史，确保移除概览条目只影响对应记录。

#### 作业

1. 作业详情中的关注与取消关注按按钮含义执行，支持在其他窗口已经做过同样操作时安全重复点击。

## 2.1.6 · 2026-12-09 · Local build / 本机版本

### English

#### Overview

1. Restore the two-entry collapsed previews for watched jobs, favorite folders, and recent activity.
2. Keep long names and paths on one line and align the cards on each row.
3. Scroll inside a card when the expanded list exceeds the available height.

### 简体中文

#### 概览

1. 恢复关注的作业、常用目录和最近访问在折叠时最多预览两条的布局。
2. 长名称和路径保持单行，同排卡片上下对齐。
3. 展开后的列表超出可用高度时，可在卡片内滚动。

## 2.1.5 · 2026-12-09

### English

#### Branding

1. Renamed RemoteDrive-Term to **MatHPC Workbench** for SSH access, structure editing, job management, and results analysis. In-place upgrades retain existing connections and sessions.

#### Overview

1. Remove individual entries from Research cases, Recent activity, and Recent downloads in Overview. Files, case state, and transfer history are preserved.

#### Structure workbench

1. Customize constraint rings and the immersion of fixed atoms and their bonds.
2. Apply boundary thresholds to periodic bond endpoints and reconnect kept atoms to visible neighbors.
3. Use visible periodic images in symmetry selection and measurements.

#### Interface and localization

1. Organize workbench analysis tools by purpose and correct English terminology across the workbench, VASP, CP2K, LAMMPS, and Multiwfn.

### 简体中文

#### 软件名称

1. RemoteDrive-Term 更名为 **MatHPC Workbench（材料计算工作台）**，集成 SSH 连接、结构编辑、作业管理和结果分析。原位升级保留现有连接和会话。

#### 概览

1. 概览的科研算例、最近访问和最近下载支持逐条移除，保留文件、算例状态和传输历史。

#### 结构工作台

1. 可自定义约束圈，并调整固定原子及相连键的浸没外观。
2. 边缘阈值适用于跨周期键末端，保留原子后更新它与可见原子之间的键。
3. 等价选择和测量支持可见周期镜像。

#### 界面与本地化

1. 结构工作台按用途归类分析工具，修正工作台、VASP、CP2K、LAMMPS 和 Multiwfn 的英文术语。

## 2.1.4 · 2026-12-09 · Local build / 本机版本

### English

#### Structure workbench

1. Added **Tint immersed bonds** to fixed-layer appearance. The submerged half next to an eligible atom follows its cell-relative liquid level and tint in the viewport and image exports.
2. Measurements use the picked periodic occurrence and drop points hidden by display changes. Layer filtering checks the actual positions of shifted hydrogen-bond and bond-order endpoints.

### 简体中文

#### 结构工作台

1. 固定原子浸没新增「键同步浸没」。键靠近参与浸没原子的半段按该端所在晶胞的液面与颜色着色，画布和图片导出同步。
2. 测量使用点选的周期镜像位置，显示条件变化后移除被隐藏的测量点。晶层筛选按周期平移后的实际位置判断氢键与键级图层端点。

## 2.1.3 · 2026-12-09 · Local build / 本机版本

### English

#### Structure workbench

1. Boundary thresholds also govern atoms and bonds drawn by automatic periodic bond completion. Manually kept atoms reconnect to visible endpoints, honoring hidden atoms and bonds.
2. Symmetry selection includes visible periodic images. The status bar reports coordinates for source atoms whose positions are already outside the cell.

### 简体中文

#### 结构工作台

1. 边缘阈值同时控制跨周期键自动带出的胞外原子及其键。手动保留原子后与可见端点重新成键，已有隐藏设置仍生效。
2. 对称等价选择包含可见周期镜像。状态栏可显示源坐标已在晶胞外的原子坐标。

## 2.1.2 · 2026-12-09 · Local build / 本机版本

### English

#### Structure workbench

1. **Atom constraint appearance.** Constraint rings have their own controls for visibility, color, and width. An optional translucent liquid rises above the top of the fixed atoms. Four presets and independent colors for the liquid and immersed atoms are available. Partly fixed atoms can be included. The appearance follows PNG and TIFF export.
2. **Periodic selection.** Find visible copies of a site without building a supercell, including atoms added at the ends of periodic bonds. Adding a site to a selection set marks all visible images and counts each virtual site once.

### 简体中文

#### 结构工作台

1. **原子约束外观。** 约束圈可独立开关并调整颜色和线宽。半透明液面自动抬过固定原子的上缘，提供四套配色，并可分别调整液体和浸没原子的颜色。部分固定原子可选是否着色。外观随 PNG 和 TIFF 导出。
2. **同源原子选择。** 未扩胞时也可选中可见的同源镜像，包括跨周期键补出的端点。加入选择集后会标记所有可见镜像，虚拟镜像按同一位点统计。

## 2.1.1 · 2026-12-09 · Local build / 本机版本

### English

#### Structure workbench

1. **Fixed-layer immersion.** Display a translucent guide plane in a periodic cell and tint the part of each fully fixed atom below it. Choose a lattice axis and an automatic or manual height. Partially fixed atoms retain their constraint rings. The guide and tint follow image export.
2. **Analysis navigation.** Group tools by the question they answer. Show the input source, frame and selection requirements, and a shortcut from a working copy to the original trajectory. The tool finder searches English terms in the English interface.

#### Interface and localization

1. **English terminology.** Corrected 190 interface entries across structure editing, VASP, CP2K, LAMMPS and Multiwfn. [Audit](docs/analysis-english-audit.md)

### 简体中文

#### 结构工作台

1. **固定层浸没。** 在周期晶胞内绘制半透明参考面，只着色液面以下的全固定原子表面。可选晶轴与自动或手动高度。部分固定原子继续用约束圈标记，参考面和着色随图片导出。
2. **分析导航。** 按用途归类工具，提示数据来源、帧数和选区要求，并可从副本切回原始轨迹。英文界面的功能查找支持英文词。

#### 界面与本地化

1. **英文术语。** 修正结构编辑、VASP、CP2K、LAMMPS 和 Multiwfn 的 190 处界面文案。[排错记录](docs/analysis-english-audit.md)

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

#### Interface and localization

1. Added Simplified Chinese and English in Settings. The local preference applies to separate scientific windows and the Windows tray menu.
2. Added English interface strings for the structure, VASP, CP2K, and other workspaces. Terminal output, source files, and scientific data retain their original contents.

#### Documentation and release process

1. Added illustrated guides in both languages, linked from both READMEs, with screenshots of synthetic sessions and cases.
2. Documented how to synchronize the desktop build, GitHub, guides, changelog, and releases.

### 简体中文

#### 界面与本地化

1. 设置增加简体中文与 English 切换。选择在本机保存，并同步到独立科学窗口和 Windows 托盘菜单。
2. 结构、VASP 与 CP2K 等工作区接入英文界面。终端输出、源文件和科研数据保留原始内容。

#### 文档与发布流程

1. 两份 README 增加手册入口。中英文手册覆盖本地工作区、结构与轨迹、VASP、CP2K、Multiwfn 和导出，配套合成算例截图。
2. 交接说明记录桌面、GitHub 主分支、手册、更新日志和 Release 的同步发布办法。

## 1.0.0 · 2026-12-06 · Source snapshot / 源码快照

### English

#### Windows desktop

1. Initial repository snapshot of the Windows desktop application.

### 简体中文

#### Windows 桌面

1. Windows 桌面版的首个源码快照。
