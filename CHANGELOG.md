# Changelog · 更新日志

Each release covers the changes since the previous GitHub Release. Dates use China Standard Time (UTC+8).

每个版本汇总自上一次 GitHub Release 以来的变更，发布日期使用北京时间（UTC+8）。

## 0.1.2 · 2026-12-31

### English

#### New features

1. Find tools with names copied from papers
   - Features and Ctrl+K recognize more punctuation variants and full-width characters. Searching for `HOMO–LUMO` or `HOMO/LUMO` finds the same CP2K tool. To jump to a server folder, search for “Open remote path”.
2. Inspect fits and integrals in Plot studio
   - The fit equation shows the full X origin. On densely sampled curves, the integral preview keeps more of the short peaks and dips above and below the baseline.

#### Fixes

1. Structure editing and initial velocities
   - Restoring atoms deleted in batches keeps their order, visibility and LAMMPS image flags. Replacing an element clears the old velocity at that site.
   - The ML potential workbench no longer treats position columns in an extended XYZ file as velocities. Conflicting steps, times or units block a match. In Calculation input, a failed read clears the old preview and disables export until the input is valid.
2. CP2K results and curve analysis
   - Switching to a CP2K `.ener` table keeps the log’s time, run and version checks. You can still inspect unmatched velocities separately and export them as DAT.
   - Interval means and net areas retain small contributions when large positive and negative values nearly cancel. Reopening an interval DAT export preserves turning points in return sweeps.

### 简体中文

#### 新增功能

1. 直接用论文中的术语查找工具
   - 「功能」和 Ctrl+K 支持更多标点变体和全角字符。搜索 `HOMO–LUMO` 或 `HOMO/LUMO` 都能找到同一项 CP2K 工具。要打开服务器目录，可搜索「路径直达」。
2. 在科研绘图中核对拟合与积分
   - 拟合公式完整显示 X 轴原点。采样点密集时，积分预览能保留更多基线上下的窄峰和窄谷。

#### 问题修复

1. 结构编辑与初速度
   - 分批删除再还原原子时，保留原有顺序、可见性和 LAMMPS 镜像标记。替换元素后，清除该位点原有的速度。
   - 通用势工作台不再把扩展 XYZ 的坐标列当作速度。步号、时间或单位有冲突时停止配对。计算输入窗口读取失败后会清空旧预览，输入有效后才能重新导出。
2. CP2K 结果与曲线分析
   - 切换到 CP2K 的 `.ener` 表后，仍会核对日志中的时间、运行段和版本。未能配对的速度仍可单独查看并导出为 DAT。
   - 较大的正负值接近抵消时，区间均值和净积分能保留微小贡献。重新打开区间分析导出的 DAT 时，回扫曲线的折返点得以保留。

## 0.1.1 · 2026-12-29

### English

#### New features

1. Make a figure from a table or a calculation
   - Paste a table, fix a highlighted cell or open a CP2K, VASP or LAMMPS analysis table. Choose columns, split temperature and pressure across two Y axes and adjust the frame, grid, markers and legend directly on the preview.
2. Measure a range of a curve
   - Read individual samples, compare two points or drag over an X interval. Inspect a linear fit and its residuals, measure a peak or valley at half height, or integrate against a chosen baseline. Export the selected analysis as DAT or SVG.
3. Reuse plots and check their sources
   - Undo changes, reopen an editable plot package and review clipped samples and error bars in a figure layout. Send CP2K projected densities and LAMMPS pressure checks to Plot studio with their units.
4. Expand periodic structures in the ML potential workbench
   - Choose repeats along a, b and c. Review the atom count and cell lengths before applying the same repeats to all input frames. Imported velocities and fixed flags follow their atoms.

#### Fixes

1. Keep separate runs and energy references distinct
   - Time resets in CP2K trajectories now start a new segment even across a missing time. Changes to band records, projections or vacuum potential sources invalidate stale results. Narrow spectral windows and signed areas retain small contributions.
2. Keep figures faithful to the data
   - Returning sweeps, isolated points, repeated column names and missing values remain distinguishable. A change of X column no longer discards temporarily hidden Y selections. Plot units and original sample links survive more editing and export paths.
3. Report what was actually saved
   - Export feedback distinguishes a download request from a confirmed write, cancellation or failure. A delayed response cannot mark a newer draft as saved.
4. Clarify the 2.x migration steps
   - On 0.1.0, open Settings → About → Check for updates. Installed 2.11.0 users must first run the 0.1.0 installer manually. For portable 2.x, keep the old directory and extract the new ZIP into an empty folder. Back up your data and quit before switching.

### 简体中文

#### 新增功能

1. 从数据表或计算结果绘制科研图
   - 可粘贴表格、定位并修正错误单元格，也可直接打开 CP2K、VASP 或 LAMMPS 分析表。选择数据列后，可把温度和压力分别放在左右 Y 轴，点击预览图调整画框、网格、数据点和图例。
2. 在曲线上选区测量
   - 可读取原始采样点、比较两点差值，或沿 X 轴拖选区间。查看线性趋势与残差，测量峰或谷的半高宽，选择基线进行积分，并将当前分析导出为 DAT 或 SVG。
3. 复用图表并核对来源
   - 支持撤销、重做、重开可编辑图包，以及在科研组图中检查被裁掉的点和误差棒。CP2K 投影态密度与 LAMMPS 压力核对结果可带单位进入科研绘图。
4. 在通用势工作台设置结构超胞
   - 沿 a、b、c 轴设置重复倍数，确认原子数和晶胞边长后统一应用到所有输入帧。导入的速度与固定标记随原子复制。

#### 问题修复

1. 区分不同运行段和能量参考
   - CP2K 轨迹即使中间缺少时间，也能识别后续时间回退。更改能带记录、投影或真空势来源会使旧结果失效。改进窄能窗和正负面积的数值计算，保留微弱贡献。
2. 保留图中的数据关系
   - 区分回扫、孤立点、重名列和缺测值。更换 X 列后保留暂时隐藏的 Y 列选择，修复部分编辑与导出操作中丢失单位或原始采样点关联的问题。
3. 准确反馈导出结果
   - 分别提示已请求下载、已确认写入、取消或失败。较早操作的迟到回执不会把新修改的草稿标为已保存。
4. 澄清 2.x 旧版的迁移步骤
   - 0.1.0 用户可在「设置 → 关于 → 检查更新」升级。2.11.0 安装版需先手动运行 0.1.0 安装程序。2.x 便携版保留原目录，将新版 ZIP 解压到新的空目录。切换前请备份数据并完全退出。

## 0.1.0 · 2026-12-28

### English

#### New features

1. Run local calculations with machine-learned potentials
   - Choose a structure, a model and a task. Download weights on demand or import verified local files. Check elements, calculation capabilities and limits before running. Compare several models in separate result folders.
2. Set up molecular dynamics
   - Use one run for a constant temperature or a ramp. Combine stages for annealing, quenching or pressure changes. Review initial velocities, constraints, output intervals and the stage plan together.
3. Prepare inputs and inspect trajectories
   - CP2K, VASP and LAMMPS group settings by task. Build a multi-stage LAMMPS calculation, inspect each input and export a project. Analyze periodic paths, multi-origin MSD, reference-frame displacement and per-atom coordination. Save the underlying values as tables.
4. Work across files and views
   - Copy paths, use multiple terminal tabs, orient a view with a chosen up direction, and draw several section planes while keeping the atoms visible. Find worked examples in the searchable bilingual guide.

#### Fixes

1. More reliable analysis
   - Frame identity checks and run boundaries keep unrelated samples apart. Canceled reads no longer replace a newer result. Selected trajectory calculations use local Rust kernels with checked fallback paths for unsupported cases.
2. Moving from 2.x
   - Version numbering restarts at **0.1.0**. Download it directly from this release. Back up your data and quit the app first. For an installed 2.11.0 copy, run Setup in the existing location. For a portable copy, extract the ZIP into a new empty folder and keep the original intact.

### 简体中文

#### 新增功能

1. 在本机使用通用势计算
   - 选择结构、模型和任务，按需下载权重或导入已核验的本地文件。运行前查看元素、计算能力和适用范围。可选多个模型做同一任务，结果分目录保存。
2. 编排分子动力学
   - 一段即可恒温、升温或降温。退火、淬火和变压可按阶段组合，统一核对初速度、约束、输出间隔与各段计划。
3. 准备输入与分析轨迹
   - CP2K、VASP 和 LAMMPS 按任务组织设置。可组合多段 LAMMPS 计算，逐文件预览并导出项目。支持周期轨迹追踪、多起点均方位移、相对参考帧的位移和逐原子配位，可导出明细表。
4. 文件与视图操作
   - 一键复制路径，在多个终端标签间切换。定向观察可指定画面上方，多个剖切面可保留原子显示。双语手册可搜索操作步骤和算例。

#### 问题修复

1. 轨迹分析
   - 核对帧内原子身份和运行段边界，避免混用不同样本。取消读取后，旧结果不会覆盖新选择。部分轨迹计算使用本地 Rust 内核加速，超出支持范围时回到原计算路径。
2. 从 2.x 升级
   - 本版从 **0.1.0** 重新编号，可直接从本页下载。已有用户请先备份数据并完全退出程序。2.11.0 安装版用 Setup 安装到原位置，便携版保留原目录，将 ZIP 解压到新的空目录。

## 2.11.0 · 2026-12-21

### English

#### New features

1. Offline illustrated guide
   - Extract the separate guide ZIP and open `English.html` or `中文手册.html`. Search the chapters with `/`, switch languages at the same topic, enlarge screenshots and print a section without connecting to a server.
2. Calculation walkthroughs
   - Start from the result you want. Find the CP2K, VASP or LAMMPS settings and files to check, convert pressure between GPa and the LAMMPS units used in an input, and compare the measured errors of both bundled potentials.

#### Fixes

1. Input and output instructions
   - The guide distinguishes files exported by Workbench, files you supply and outputs written by the solver. Each workflow points to a check on the actual output.
2. Benchmark interpretation
   - The guide separates errors on identical snapshots from changes caused by relaxing the structure. A high-pressure example shows why a band gap needs a fresh electronic calculation.

### 简体中文

#### 新增功能

1. 离线图文手册
   - 解压独立手册 ZIP，打开 `中文手册.html` 或 `English.html`。按 `/` 搜索章节，切换中英文可保留当前主题，放大截图和打印本节均可离线使用。
2. 计算操作指引
   - 从想看的结果反查 CP2K、VASP、LAMMPS 的设置和文件。可在手册里把 GPa 与 LAMMPS 输入所用的压力单位双向换算，切换图表比较两款内置势的实测误差。

#### 问题修复

1. 输入与输出说明
   - 手册分开列出工作台导出的文件、需自行提供的文件和求解器运行后写出的结果，并给出回查实际输出的方法。
2. 误差解读
   - 分开说明相同构型上的模型误差与结构松弛造成的差异。用一个高压算例说明为什么判断带隙需要重新计算电子结构。

## 2.10.0 · 2026-12-20

### English

#### New features

1. Calculation inputs
   - Start with a task in Overview, Local, Features or Ctrl+K. Preview, copy or save CP2K, VASP and LAMMPS controls before selecting a structure. Each preview lists the files needed for a run.
   - Add a structure later, choose a trajectory frame or create a new cell. Continue in the full generator with your settings, or export the prepared files together as a local ZIP.
2. LAMMPS and offline calculations
   - Check time, pressure, velocity and force units beside the inputs. A target of 10000 means 1 GPa in metal and 1.01325 GPa in real. Each style keeps its own settings in the open panel.
   - Compare NEP89 and MatterSim 1M on the selected frame from the input panel, a full generator or Structure Workbench. The offline check leaves the solver inputs unchanged.

#### Fixes

1. File selection and export
   - A failed structure change clears the previous preview and blocks export until the source is replaced or removed.
2. VASP analysis
   - Dragging on electronic spectra and vacuum potential plots keeps the selection on the graph instead of starting a browser image drag.

### 简体中文

#### 新增功能

1. 计算输入
   - 从概览、本地、功能页或 Ctrl+K 先选任务。还没有结构时，也能预览、复制或保存 CP2K、VASP 和 LAMMPS 控制文件，并查看运行前要补齐的文件。
   - 随时添加结构、选择轨迹帧或新建晶胞。可以沿用已填参数进入完整生成器，也可以把已准备好的文件一起导出到本机 ZIP。
2. LAMMPS 与离线试算
   - 输入时即可核对时间、压力、速度和力的单位。目标压力填 10000，在 metal 下是 1 GPa，在 real 下是 1.01325 GPa。当前面板分别保留各单位制的参数。
   - 在计算输入面板、完整生成器或结构工作台中，都能用 NEP89 和 MatterSim 1M 对同一帧做离线比较。试算不改写求解器输入。

#### 问题修复

1. 文件选择与导出
   - 更换结构失败时清空旧预览并暂停导出，更换或移除结构后即可继续，避免保存上一份结构的输入。
2. VASP 分析
   - 在电子谱和真空势图上按住鼠标拖选时，选区保持在图内，浏览器拖图不再打断操作。

## 2.9.0 · 2026-12-20

### English

#### New features

1. Structure tools and offline calculations
   - Open the Energy & force calculator on a structure or trajectory frame. NEP89 and MatterSim 1M ship with their weights and six presets. Compare forces by atom, inspect stress and pressure, or scan volumes and static enthalpy. Export DAT, extended XYZ and reusable settings. Inference runs locally without a model service or Python.
   - Use the 100 and 500 GPa presets for exploratory compression scans. External pressure enters the static enthalpy. The actual internal pressure is a model prediction at the sampled geometry. Inspect intervals where pressure rises with increasing volume, locate the largest difference between models and verify those samples with a reference calculation.
2. CP2K inputs and LAMMPS workflows
   - The CP2K input lab brings together 55 tools. Trace a parameter to its source, review a proposed edit, compare target versions and design convergence tests. Inspect AIMD, free energy and reaction paths, then select structures, validate labels and split a DeepMD dataset.
   - Start a LAMMPS workflow from 15 presets, arrange up to 12 stages and check combinations against the target build. Preview and undo repairs. Export the structure, scripts, restart entry points and checklist together.

#### Fixes

1. Input checks and restarts
   - CP2K distinguishes omitted dispersion settings from explicit selections. Recovery checks the wavefunction source and accounts for steps already completed when continuing dynamics. Localized WSL startup errors are reported from either output stream.
   - LAMMPS recognizes older style headings in `lmp -help` and checks sampling against the stages that drive the system.
2. Results and navigation
   - Keep the VASP graph visible in short windows. Compare LAMMPS diffusion estimates with trajectory analysis under matching conditions.
   - Search for tools by their CP2K operation or model name. Opening an entry leaves edits and calculations under your control.

### 简体中文

#### 新增功能

1. 结构工具与离线计算
   - 在结构或轨迹帧中打开「能量与力计算器」。内置 NEP89、MatterSim 1M 的模型权重和六套预设，可逐原子比较受力、查看应力与内压、扫描体积与静态焓，并导出 DAT、扩展 XYZ 和可复用的计算参数。推理在本机完成，无需模型服务或 Python。
   - 可用 100 和 500 GPa 预设做压缩初筛。外压用于计算静态焓，内压由模型根据各采样点的几何结构预测。可定位体积增大时内压反而升高的区间和双模型压差最大的采样点，再用参考计算复核。
2. CP2K 输入与 LAMMPS 组合模拟
   - CP2K「输入实验室」提供 55 个工具，可追溯参数来源、预览修改、对照目标版本、设计收敛试算，检查 AIMD、自由能与反应路径，并筛选构型、验证标注和划分 DeepMD 数据集。
   - LAMMPS「组合模拟」提供 15 套预设，最多编排 12 个阶段。可结合目标程序检查模块搭配，预览和撤销修正，打包导出结构、脚本、续算入口与检查清单。

#### 问题修复

1. 输入检查与续算
   - CP2K 区分省略的色散参数和显式选择。恢复计算时核对波函数来源，动力学续算计入此前完成的步数。可从两路输出识别本地化的 WSL 启动错误。
   - LAMMPS 可识别旧版 `lmp -help` 中的样式标题，并结合各阶段的外部驱动检查采样条件。
2. 结果分析与导航
   - 修复低高度窗口中 VASP 图形显示不全的问题。可在条件一致时对照 LAMMPS 扩散估计与轨迹分析结果。
   - 支持按 CP2K 操作或势模型名称搜索工具。打开入口后，由用户确认修改或启动计算。

## 2.8.2 · 2026-12-18

### English

#### New features

1. LAMMPS logs and trajectories
   - For targets dated 30Sep2026 or later, generated initial and restart scripts record the unit style and dimension in the log. Text dumps include the unit style in the first frame.
2. CP2K and VASP result checks
   - Confirm CP2K 2026.2 as the source of an original velocity XYZ and .ener pair from one segment. CP2K 9.1 remains available.
   - Inspect the lattice kinetic energy of variable-cell VASP runs in the energy table and DAT export.

#### Fixes

1. Simulation units and periodic coordinates
   - LAMMPS analysis reads complete system information blocks. For the new output profile, wrapped dumps map atoms into the cell at write time and unwrapped dumps retain boundary crossings.
   - CP2K pairing accounts for the precision of the original printed time and potential energy after version and unit checks. Changing the paired files clears the previous confirmation.
   - When a velocity step has no matching .ener row, the analysis flags the missing record and retains the original velocity.
2. Variable-cell molecular dynamics
   - VASP analysis checks OSZICAR EK against the sum of OUTCAR EKIN and EKIN_LAT. This avoids spurious discrepancies from cell motion and keeps an incomplete split from being read as ionic energy.
3. CP2K volumetric data
   - CUBE files with adjacent negative values in fixed-width fields now open correctly for isosurfaces, slices and density comparisons.

### 简体中文

#### 新增功能

1. LAMMPS 日志与轨迹
   - 目标版本为 30Sep2026 或更新时，主算和续算脚本在日志中记录单位制与维数。文本轨迹首帧也会标明单位制。
2. CP2K 与 VASP 结果核对
   - 同段原始速度 XYZ 和 .ener 文件可确认来自 CP2K 2026.2，保留 CP2K 9.1 选项。
   - VASP 变胞计算的能量表和 DAT 导出可单独查看晶格动能。

#### 问题修复

1. 模拟单位与周期坐标
   - LAMMPS 分析可读取完整的系统信息块。新输出设置在写出时将盒内坐标映回周期盒，展开坐标保留跨界位移。
   - CP2K 配对在核对版本与单位后，按原文件的时间和势能打印精度比对。更换配对文件时清除原有确认。
   - 速度帧在 .ener 文件中缺少同一步记录时，分析面板会指出缺失原因并保留原始速度。
2. 变胞分子动力学
   - VASP 分析用 OUTCAR 的 EKIN 与 EKIN_LAT 之和核对 OSZICAR 的 EK，避免晶胞运动造成误报。分项不全时避免将总动能当作离子动能。
3. CP2K 三维场
   - 修复 CUBE 定宽列中负数紧邻前一数值时的读取错误，等值面、切片和密度比较可直接读取原文件。

## 2.8.1 · 2026-12-18

### English

#### New features

1. Navigation and Windows updates
   - Start from six task tabs in **Overview → Workbench tools**, or choose **All features** for the full 128-entry catalog. **Features** offers categories and subgroups, including grouping calculation inputs by task or engine. The common builders and [30-tool advanced input reference](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.1/docs/user-guide.en.md#input-tools-280) remain separate, and Local and Ctrl+K remain available.
   - In **About**, review local program identity and copy a summary without local paths. When official package details are sufficient, **Download and verify automatically** checks the package before continuing the update. **Select and verify a local package…** also checks a matching official package already downloaded; locating or choosing a file does not mark it as verified.
2. Calculation workflows and result checks
   - Save a separate input run receipt, review actual output against it, compare compatible results across directories and preview recipe migration field by field. A receipt does not by itself prove which input produced an output.
   - Review CP2K velocity pairing and grouped LDOS; inspect VASP noncollinear projection evidence and matched zero/negative/positive strain outputs; check logged LAMMPS NVT-to-NVE transitions and heat-flux sampling. These checks do not establish general convergence, a complete elastic tensor or thermal conductivity.
   - Follow five Multiwfn offline example checks. In Plot studio and the main LAMMPS DAT export, optionally save a separate provenance JSON. The option is off by default and does not change ordinary export bytes or the existing example ZIPs.

#### Fixes

1. Navigation and update recovery
   - Keep keyboard focus on a visible entry when returning from a tool, restore the active Overview category, and wrap the task controls on narrow windows. An unavailable local picker or delayed import no longer masquerades as a completed action.
   - Separate release notes from package availability, and distinguish update checks, download failures, verification failures and update handoff failures. If Workbench finds only a tag or cannot retrieve package details, open the official release page: select the Windows x64 Setup EXE for an installed copy or the Windows x64 ZIP for a portable copy, with the matching `.sha256`. For [portable migration from 2.6.2](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.1/docs/user-guide.en.md#portable-262-to-281), verify the ZIP and use a new, empty folder; use Setup for the installed edition.
2. Input and output validation
   - Reject an invalid CP2K LDOS selection as a whole rather than exporting a partial or stale group. Respect the frame, step, time and units where those values are required for pairing.
   - Leave unreported values unknown; avoid treating incomplete VASP projections as ordinary spin channels or inferring a LAMMPS transition from ambiguous output. For energy drift, use only the verified NVE production segment.

### 简体中文

#### 新增功能

1. 功能导航与 Windows 更新
   - 从「概览 → 工作台工具」的六个任务标签开始，或点「全部功能」打开 128 项完整目录。「功能」页支持主、子分类，计算输入可按任务或引擎分组。普通生成器与 [30 项进阶输入工具速查](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.1/docs/使用手册.md#input-tools-280)分开，「本地」和 Ctrl+K 入口保留。
   - 在「关于」核对本机程序身份，并复制不含本机路径的摘要。取得足够的官方附件信息后，可用「下载并自动核验」，通过才继续更新。「选择本地包并核验…」也会核对已下载且匹配的官方包；找到或选择文件不等于已通过校验。
2. 计算流程与结果核对
   - 单独保存输入运行清单，按清单审阅实际输出、跨目录对照相容量，并逐字段预览参数配方迁移。清单本身不能证明输出由哪套输入生成。
   - 核对 CP2K 速度配对与分组 LDOS，查看 VASP 非共线投影证据及零、负、正匹配应变输出，检查 LAMMPS 日志中的 NVT 到 NVE 切换和热流采样。上述检查不证明普遍收敛，不给出完整弹性张量或确定热导率。
   - 为五个 Multiwfn 离线示例提供读数核对。在绘图工作室和 LAMMPS 分析主 DAT 导出中可选另存来源 JSON，默认关闭，不改普通导出的字节或原示例 ZIP。

#### 问题修复

1. 导航与更新恢复
   - 工具返回时将键盘焦点放回可见入口，保留概览当前任务分类，窄窗口下任务控件可换行。缺少本地选文件能力或导入尚未返回时，不把动作当成已完成。
   - 分别提示更新说明和程序包的获取状态，区分检查更新、下载失败、校验失败及更新移交失败。如果只找到标签或未取得附件信息，请查看官方发布页：安装版选 Windows x64 Setup EXE，便携版选 Windows x64 ZIP，并取得对应的同名 `.sha256`。[从 2.6.2 便携版迁移](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.1/docs/使用手册.md#portable-262-to-281)须核对 ZIP 并在新的空目录中解压；安装版使用 Setup。
2. 输入与输出校验
   - CP2K LDOS 选区含无效项时整组拒绝，不再导出部分或过期分组；配对需要帧、步、时间和单位时按实际证据核对。
   - 未报告的值保持未知，不把不完整的 VASP 投影当成普通自旋通道，也不从含糊的 LAMMPS 输出推断分段切换。能量漂移只使用已核对的 NVE 生产段。

## 2.8.0 · 2026-12-17

### English

#### New features

1. Calculation inputs
   - Open **Structure Workbench → Export → Calculation input**. The [30-tool guide](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.0/docs/user-guide.en.md#input-tools-280) covers three shared tools and 27 engine options. Review a task suggestion, check the ZIP contents and external requirements, or preview and apply a small JSON parameter recipe.
   - **CP2K** adds molecular multipoles, Molden, GAPW, SCCS, slab dipole correction, Dimer searches, TDDFPT, counterpoise calculations, grouped local DOS and k-mesh total DOS. Choose the grouped-projection syntax for 9.1 or 2026.2. Also available are SCF and optimizer controls, D3 damping, frontier orbitals and ELF.
   - **VASP** adds mesh shifts, fixed total spin, native KSPACING, weighted k points, noncollinear spin and SOC, HSE06, Berry-phase pairs, variable-cell Langevin NPT and strain series. Other options include DFT+U, optical response, finite differences, partial charges and static dielectric response. Supply licensed data separately.
   - **LAMMPS** adds box relaxation, axial density profiles, SHAKE, neutral slab PPPM, staged NVT to NVE, per-atom virial stress, heat flux correlations and adaptive-step preparation. You can also configure unlike LJ pairs, scaled coordinates, MSD and VACF.
2. Finding tools and reviewing results
   - Find tools through Overview, Local, Features and Ctrl+K. Favorite entries, save a filter view and compare two or three features. Freeze A/B input previews, find changes and inspect surrounding lines.
   - Open **Local → Calculation results → Multiwfn examples** for five offline data sets. Inspect charges, topology, bond orders and interaction surfaces, or save a sample ZIP. Electronic structure results are read and displayed locally.

#### Fixes

1. Input validation and output files
   - Corrected CP2K vibration and IR round trips, smearing flags and Dimer line searches. Improved VASP restart and cutoff checks, spin-mode selection and k-point validation.
   - Kept LAMMPS continuation logs separate, clarified incomplete RDF sampling and strengthened checks for boundary conditions, constraints and incompatible output intervals.
2. Navigation and preview
   - Corrected focus, localization and paging in comparisons. Improved narrow layouts and the visibility of entry requirements. Invalid forms clear outdated previews and block export.
   - **Portable 2.6.2 users** must [migrate to a new folder](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.0/docs/user-guide.en.md#portable-262-to-280). The old updater rejects a required file. Verify the ZIP, quit completely, back up the data and keep the old copy for rollback.

### 简体中文

#### 新增功能

1. 计算输入
   - 从「结构工作台 → 导出 → 计算输入」进入。[30 项工具速查](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.0/docs/使用手册.md#input-tools-280)包括三项通用工具和 27 项引擎选项。可预览体系与任务建议，核对 ZIP 文件清单及自备依赖，或对照后应用精简的 JSON 参数配方。
   - **CP2K** 新增分子电多极矩、Molden、GAPW、SCCS、薄膜偶极修正、Dimer、TDDFPT、两片段反平衡、分组局域态密度和 k 网格总态密度。分组投影可选 9.1 或 2026.2 语法。也可调整 SCF、优化器和 D3 阻尼，输出前线轨道与 ELF。
   - **VASP** 新增网格偏移、固定总自旋、原生 KSPACING、带权 k 点、非共线与 SOC、HSE06、Berry 相对照、Langevin 变胞 NPT 和应变序列。另支持 DFT+U、光学响应、有限差分、分波电荷和静态介电响应。受许可的数据须自行准备。
   - **LAMMPS** 新增变胞弛豫、沿轴密度、SHAKE、中性薄膜 PPPM、NVT 转 NVE、逐原子维里应力、热流相关和自适应时步预处理。另可设置异类 LJ、分数坐标、MSD 和 VACF。
2. 功能查找与结果查看
   - 从概览、本地、功能和 Ctrl+K 查找工具。可收藏入口、保存筛选视图、并排比较两至三项功能。固定 A、B 两份输入快照后，可查找差异和查看相邻原文。
   - 从「本地 → 计算结果 → Multiwfn 示例」打开五组离线数据，查看电荷、拓扑、键级和相互作用等值面，或保存示例 ZIP。电子结构结果在本机解析与显示。

#### 问题修复

1. 输入校验与输出文件
   - 修正 CP2K 振动与红外设置回读、展宽开关和 Dimer 线搜索。改进 VASP 重启、截断能、自旋模式与 k 点校验。
   - 分开保存 LAMMPS 主算与续算日志，提示 RDF 采样块不足，补充周期边界、约束和输出间隔的冲突检查。
2. 导航与预览
   - 修正参数对照的焦点、翻译和分页问题，改进窄屏布局和入口条件提示。输入无效时清空旧预览并禁止导出。
   - **从 2.6.2 便携版升级**请[迁移到新目录](https://github.com/gchenustc/MatHPC-Workbench/blob/v2.8.0/docs/使用手册.md#portable-262-to-280)。旧更新器会拒绝新版必需文件。请核对 ZIP 校验值，完全退出，备份数据并保留旧目录以便回退。

## 2.7.0 · 2026-12-16

### English

**Portable 2.6.2 → 2.7.0: upgrade manually.** The 2.6.2 updater rejects a required file in the new ZIP even when the checksum matches. Do not bypass the check. If you installed with Setup, use Setup instead.

Verify the official ZIP against its `.sha256` file. Quit Workbench completely, including the tray app, and wait for its Java backend to stop. Keep the old folder intact and back up your data separately. Extract the full ZIP into a new, empty folder. With both copies closed, copy only verified user files from the backup into the new, empty `resources/app/runtime/data` folder. Start the new copy and check the version and your data. To roll back, save any new work separately, quit the new copy completely and start the original. Do not copy newer data back over the old files.

#### New features

1. Calculation inputs and lessons
   - Open or create a structure and choose **Export → Calculation input** (also available under **Current frame**). Review generated files individually and use the bilingual lessons and on-demand version or build-dependency hints. Saving a local input archive does not upload files or start a solver.
   - **LAMMPS:** Prepare minimization, NVE, NVT, NPT or `run 0` from the current frame. Preview the input script and separate `structure.data`, configure trajectory and thermo columns, and optionally export a continuation script. Restart binaries and external potential files must be supplied where required.
   - **VASP:** Prepare static, ionic or cell relaxation, NVT, NVE, DOS, band or finite-displacement phonon inputs. Preview INCAR, KPOINTS, POSCAR and POTCAR.spec, check selected tags against the target version (default 5.4.4), and set the DOS energy window and NEDOS. The archive does not contain POTCAR data.
   - **CP2K:** Use parameter lessons when generating an INP or editing a project. Review planned outputs, select a supported position-trajectory format, and configure separate MD velocity output with its own interval.
2. Output checks and discovery
   - Find the three input generators and output checks through **Overview**, **Local**, **Features** and **Ctrl+K**. Start output review from **Local → Calculation results**.
   - **LAMMPS:** In **Pressure check**, review signed principal pressures and their span. The calculation requires known dimensionality, compatible pressure units and a complete tensor on the same row. Locate the source row or save a separate principal-pressure DAT.
   - **VASP:** In **DOS grid check**, inspect actual DOSCAR samples and compare the trapezoidal total DOS integral with the change in integrated DOS (ΔIDOS) between two actual endpoints from the same source and spin. Locate source rows or save a separate comparison DAT. This is not a convergence test.
   - **CP2K:** Inspect a velocity XYZ separately or link a matching run segment in the timeline. Compare its observed stride with the available `EACH MD` plan, locate gap endpoints or save a separate cadence DAT. Suspected missing samples are not confirmed lost frames.

#### Fixes

1. Input validation and local export
   - **LAMMPS:** Check image flags before and after periodic remapping. Warn when the selected structure needs a BIGBIG build and reject values outside its range. Main and continuation scripts honor the same output choices.
   - **VASP:** Reject incomplete, non-finite or reversed manual DOS windows. Check selected versioned options, including requiring 6.4.3 or newer for `LVACPOTAV`. Keep species order and site-specific values aligned with the exported POSCAR.
   - **CP2K:** Preserve an imported `EACH MD 0` rather than inventing periodic writes. Treat `ADD_LAST` as an output request, not proof that a final frame exists. Do not add MD velocity output to a static task.
   - Canceling a local input archive export leaves the working structure and unsaved-change warning intact. Expected solver outputs are listed for review, not placed in the input ZIP.
2. Scientific output reading and pairing
   - **LAMMPS:** A short opening record in multi-line thermo output no longer makes later complete records appear invalid when the layout can be verified. Keep their original line numbers and flag the incomplete record without filling missing values.
   - **VASP:** Use the same endpoint rounding rule for grid and integral coverage. Report real points separately from interpolation; an interval with no real points is not evidence for a ΔIDOS comparison. Do not extrapolate outside the sampled energy range.
   - **CP2K:** A missing time no longer hides a later return to an earlier simulation time in velocity XYZ. Use the explicitly selected segment’s unit evidence rather than units from other segments. Keep ambiguous segments unpaired; do not invent units or merge incompatible units.

### 简体中文

**便携版 2.6.2 无法一键升级到 2.7.0，请手动迁移。** 即使校验值一致，旧更新器也会拒绝新 ZIP 中的必需文件。请勿绕过检查。安装版请使用 Setup。

下载官方 ZIP 和同名 `.sha256` 文件，核对校验值。完全退出软件（包括托盘），等待对应的 Java 后端停止。保留原目录，另行备份数据。将 ZIP 完整解压到新建的空目录。确认两个版本都已关闭，只从备份复制核实过的个人文件到新版空的 `resources/app/runtime/data` 目录。启动新版，核对版本和数据。如需回退，先另存新增工作，完全退出新版，再从原目录启动旧版。不要用新版数据覆盖旧文件。

#### 新增功能

1. 计算输入与教学
   - 打开或新建结构，选择「导出 → 计算输入」（「当前帧」也保留快捷入口）。逐份预览生成文件，查看双语教学及按需显示的版本和编译依赖提示。将输入归档保存到本地不会上传文件或启动求解器。
   - **LAMMPS：** 从当前帧准备能量最小化、NVE、NVT、NPT 或 `run 0`。分开预览输入脚本与 `structure.data`，设置轨迹和热力学输出列，可选导出续算脚本。需要时另行提供重启二进制和外部势文件。
   - **VASP：** 准备静态、离子或晶胞弛豫、NVT、NVE、DOS、能带或有限位移声子输入。预览 INCAR、KPOINTS、POSCAR 和 POTCAR.spec，按目标版本核对所选参数（默认 5.4.4），设置 DOS 能窗和 NEDOS。归档不含 POTCAR 势数据。
   - **CP2K：** 生成 INP 或编辑项目时可参考参数教学。核对计划输出，选择支持的位置轨迹格式，并为 MD 单独配置速度输出及间隔。
2. 输出核对与入口
   - 在「概览」「本地」「功能」和 Ctrl+K 查找三个输入生成器与输出核对工具。可从「本地 → 计算结果」开始核对输出。
   - **LAMMPS：** 在「压力核对」中查看带符号的主压力及极差。仅在维数明确、压力单位相容且同一行张量完整时计算。可定位原文行或单独保存主压力 DAT。
   - **VASP：** 在「DOS 网格核对」中查看 DOSCAR 实采点，在同一来源、同一自旋的两个真实端点之间，对照总 DOS 梯形积分与积分态密度变化（ΔIDOS）。可定位原文行或单独保存积分核对 DAT。这不能证明收敛。
   - **CP2K：** 可单独检查速度 XYZ，也可在时间线关联明确对应的运行段。对照实测步距与可用的 `EACH MD` 计划，定位间隔两端或单独保存间隔核验 DAT。疑缺采样点不等于确认丢帧。

#### 问题修复

1. 输入校验与本地导出
   - **LAMMPS：** 在周期重映前后检查镜像标记。结构需要 BIGBIG 构建时提示，超出其范围时拒绝生成。主算和续算脚本使用同一套输出选择。
   - **VASP：** 拒绝不完整、非有限或上下限反向的手动 DOS 能窗。核对受版本限制的选项，例如 `LVACPOTAV` 要求 6.4.3 或更新版本。保持元素次序和逐原子设置与导出的 POSCAR 一致。
   - **CP2K：** 保留导入的 `EACH MD 0`，不凭空加入周期输出。`ADD_LAST` 只是输出请求，不代表一定有末帧。静态任务不会添加 MD 速度输出。
   - 取消本地输入归档导出时保留工作结构和未保存提醒。预计的求解器输出只列供核对，不放进输入 ZIP。
2. 科研输出读取与配对
   - **LAMMPS：** 多行热力学输出的首条记录残缺时，只要能核实列布局，就不再把后续完整记录误判为无效。保留后续原行号，标出残缺记录，不补值。
   - **VASP：** 网格和积分的覆盖判断采用一致的端点舍入规则。实采点与插值分开报告；没有实采点的区间不能用于 ΔIDOS 对照。不会外推至采样能量范围之外。
   - **CP2K：** 速度 XYZ 中间帧时间缺失不再掩盖后续时间回退。明确选择运行段后采用该段的单位证据，不借用其他段的单位。段对应不明时仍不配对，不推定单位，不合并不相容单位。

## 2.6.2 · 2026-12-16

### English

#### New features

1. Local workspace
   - Start from four cards with two shortcuts each. Create or open a structure, inspect output, compare cases, edit a CP2K input, open a case folder, import a table or reopen a plot package.
   - Select a card heading for the full tool list. The same four categories stay above the file list, including trajectory stitching, NEB paths, thermal corrections, handoff tools and reaction free-energy diagrams.
2. Overview and Features
   - Start a new structure from Overview with or without a configured server. Quick start and Features use the same four categories as Local.
   - Search for tools in Local with Ctrl+K. Features also provides a direct shortcut to verify handoff ZIPs.

#### Fixes

1. File selection and opening
   - Open a single matching file in the requested tool. Keep multiple selections, incomplete listings and mismatches available for review. A table selection no longer determines how a later log opens.
   - Preserve the current folder and filters when a picker is canceled. Return keyboard focus to the launching control and reject stale shortcuts.
2. Layout and language
   - Keep all eight navigation entries accessible in compact windows. Align task buttons and file names, and wrap the four categories above the file list on narrow screens.
   - Update English tooltips, restart labels and navigation instructions. Switching languages preserves the active folder and filter.

### 简体中文

#### 新增功能

1. 本地工作区
   - 四张卡片各保留两个常用操作，可直接新建或打开结构、打开输出、汇总算例、编辑 CP2K 输入、打开算例目录、导入数据表或打开图包。
   - 点卡片标题查看完整工具列表。打开文件后，列表上方保留四个分类，能继续使用轨迹拼接、NEB 初始路径、热修正、交接工具和反应自由能图。
2. 概览与功能
   - 无论是否已配置服务器，都能从概览直接新建结构。首次使用的「快速开始」和「功能」页沿用本地工作区的四个分类。
   - 在本地页按 Ctrl+K 可搜索工具。「功能」页新增验收交接 ZIP 的直接入口。

#### 问题修复

1. 选取与打开文件
   - 单选匹配文件时进入对应工具。多选、读取不完整或类型不匹配时，保留列表供核对。按数据表打开文件后，再选日志不会沿用绘图方式。
   - 取消选择时保留目录和筛选条件，键盘焦点返回入口。已失效的快捷搜索结果不会继续执行。
2. 布局与语言
   - 窄窗口保留八个导航入口。卡片按钮和文件名对齐，文件列表上方的四个分类会随窗口宽度换行。
   - 补全英文提示、续算记录和功能路径。切换语言时保留当前目录与筛选条件。

## 2.6.0 · 2026-12-16

### English

#### New features

1. Structure and analysis
   - Compare surface terminations and 12 appearance presets. Inspect persistent contacts, align frames by physical time, compare segmented RDF and manual MSD windows, or compare charge tables and up to six powder XRD traces.
2. Cases and figures
   - Review case comparability and restart evidence, preview the tail of large remote logs and retry only failed items. Align panel legends and review clipping before exporting. Analysis receipts and portable recipes record settings without private paths.

#### Fixes

1. Input handling
   - Preserve the last valid result when reads fail or are canceled; label stale results, review input roles and distinguish preflight blockers from advice.
   - Keep surface termination labels and plane counts consistent with the constructed slab near periodic boundaries. Correct floating-point edges in physical-time matching and diffraction peak windows; reject mislabeled angle axes and non-finite MSD fits.
   - Preserve weighted scatter points, reference lines, path ticks and distinct scientific legend labels in figure exports. Reject definite restart conflicts in calculation settings, reported atom counts or explicit time columns.
2. Progress and navigation
   - Separate scheduler state, log progress and estimates. Distinguish edit and undo/redo history, and keep analysis controls accessible on narrow screens.
   - Keep a saved reading position when a large log grows, and use the latest transfer state when retrying failed batch items.
   - Public references check geometry and line positions; synthetic fixtures do not validate real cluster behavior, experimental fitting, chemical bonding or phase identity.

### 简体中文

#### 新增功能

1. 结构与分析
   - 对照表面终止与 12 种显示材质；查看持续接触事件，按物理时间对齐轨迹，对比分段 RDF、手动 MSD 拟合区间、电荷表及最多六条粉末 XRD 曲线。
2. 算例与组图
   - 检查算例可比性及续算证据，预览大型远程日志末尾，仅重试失败项；统一组图图例顺序并在导出前检查裁切。分析回执和参数配方不含私有路径。

#### 问题修复

1. 输入处理
   - 读取失败或取消时保留有效结果，标注过时结果，支持确认输入角色，并区分预检阻断项与建议。
   - 周期边界附近的表面终止元素和层数与实际构建结果一致；修正轨迹时间与衍射选峰窗口的浮点边界，拒绝错误角度轴和非有限的 MSD 拟合。
   - 组图导出保留加权散点、参考线、路径刻度与不同的科学图例标记；续算拼接遇到明确的计算设置、原子数或显式时间列冲突时不放行。
2. 作业进度与导航
   - 分开显示调度状态、日志进度和估计；区分编辑与撤销、重做，窄窗仍可访问分析控制项。
   - 大日志增长时保留已保存的阅读位置，批次重试以较新的传输状态为准。
   - 公开参考核对几何和峰位；合成夹具不代表真实集群、实验拟合、成键或物相验证。

## 2.5.8 · 2026-12-15

### English

#### New features

1. Workbench workflow refinements
   - Switching the display language while structure-tool search is open keeps Enter aligned with the highlighted item.
2. Validation references
   - The user guides link to independently calculated NIST SRM 640g line positions and separate hand-checkable fixtures.

#### Fixes

1. Scientific inputs and results
   - Explicit θ, q and d columns and unsupported angular units no longer slip through misleading XRD headers.
   - Periodic translations no longer drop boundary neighbors from RDF and coordination at the exact cutoff.
   - Standard cells, defect enumeration, doping and water layers no longer silently turn unknown or partial occupancy into full occupancy.
2. Job and desktop state
   - Suppress stale LAMMPS segment estimates at the target and expose failures before a later segment's first record without discarding historical rows.
   - Obsolete clipboard results no longer overwrite the current local version check in About.

### 简体中文

#### 新增功能

1. 工作台操作完善
   - 结构工具搜索打开时切换中英文，回车仍作用于当前高亮项。
2. 验证案例
   - 双语手册提供 NIST SRM 640g 硅峰位独立复算，另列可手算的合成夹具。

#### 问题修复

1. 科学输入与结果
   - 修复实测 XRD 将明确的 θ、q、d 列或不支持的单位误作 2θ（度）读取的问题。
   - 修复周期平移舍入造成 RDF 与配位在恰好等于截断值时漏计的问题。
   - 标准胞、缺陷枚举、掺杂和水层不再默默将未知或部分占位当作满占位。
2. 作业与桌面状态
   - 到达目标步后不再显示过期的 LAMMPS 分段估时，后续段首条记录前报错会明确显示并保留历史数据。
   - 过期的复制请求不再覆盖「关于」里的当前本机版本核对结果。

## 2.5.7 · 2026-12-15

### English

#### New features

1. Grouped workspace and quick access
   - Local separates file actions from Models and trajectories, Calculation analysis, and File handoff. Features shows search matches by category. The structure workbench groups tools by task, and narrow RDF and XRD drawers keep the keyboard route usable.
2. Guided scientific tools
   - Surface building identifies vacuum placement, phonons separate the data source, views and thermal analysis, and powder XRD separates simulation, measured overlay and results. The bilingual guides include examples and limitations.

#### Fixes

1. Navigation, recovery and preserved choices
   - Language changes keep searches and selections, including an open Ctrl+K menu. Folder retry keeps its visible target; when a selected file disappears, choose a surviving file manually. Phonon source selection and model-recipe inputs are preserved, and Undo/Redo do not lose keyboard focus at a history endpoint.
2. Scientific input and numerical boundaries
   - Powder XRD checks explicitly labeled coordinates, accepts degree-based 2θ and an exact one-degree interval, and will not mislabel other units. MSD includes fit endpoints affected only by roundoff; RDF and coordination preserve boundary counts under the tested translations. CIF flags coincident P1 sites and does not treat unknown occupancy as full. Public and hand-calculable cases check geometry, peak positions and numerical boundaries, not measured intensities, phase refinement, physical diffusivity or live cluster operation.

### 简体中文

#### 新增功能

1. 工作区分组与快速入口。
   - 本地页分开文件操作、「模型与轨迹」「计算分析」和「文件交接」；功能目录按分类显示搜索命中数。结构工作台按任务分组，窄屏 RDF 和 XRD 抽屉保留可用的键盘导航。
2. 科研工具引导。
   - 表面构建标清真空位置，声子工具分开来源、视图与热分析，粉末 XRD 分开模拟、实测叠图及结果。双语手册补充了算例与适用边界。

#### 问题修复

1. 导航、恢复和状态保留。
   - 切换语言保留搜索和选中项，包括已打开的 Ctrl+K 菜单。重试读取屏幕显示的目录；多选中有文件失效时，由用户确认打开剩余文件。保留手选声子来源和建模配方输入，撤销与重做到历史末端时不丢失键盘焦点。
2. 科研输入与数值边界。
   - 粉末 XRD 核对明确标注的坐标单位，接受以度为单位的 2θ 与恰好 1° 的区间，不再把其他单位误标为度。MSD 拟合包含仅受舍入影响的端点；RDF 与配位在测试平移下保留边界计数。CIF 提示 P1 重合位点，不把未知占有率当成满占位。公开算例和手算夹具核对几何、峰位和数值边界，不验证实测峰强、物相精修、物理扩散系数或真实集群。

## 2.5.5 · 2026-12-15

### English

#### New features

1. Section outlines
   - In **Display → Slice and inspect**, turn on **Show planes**. Choose solid, dashed or dotted outlines and set their width.
2. Section color and fill
   - Enable **Custom section color** to set both the outline and the fill. Set **Section fill opacity** to 0% to keep only the outline. These options apply to Miller, Cartesian normal and coordinate-range sections.

#### Fixes

1. Older workbench sessions
   - Sessions without section styling retain the original dashed, theme-colored guide. Invalid stored style values fall back without resetting the cut.
2. Figure and structure separation
   - The Canvas and exported figures share the same guide appearance. The style does not change the clipping bounds, the cell wires, or the structure export.

### 简体中文

#### 新增功能

1. 剖切线型
   - 在「显示 → 剖切与局部观察」勾选「显示参考面」后，可选择实线、虚线或点线，并设置线宽。
2. 剖切颜色与填充
   - 勾选「自定义剖切面颜色」可同时调整轮廓和填充颜色；「剖切面不透明度」设为 0% 时只显示轮廓。米勒指数、笛卡尔法向和坐标区间三种剖切方式均可使用。

#### 问题修复

1. 旧会话兼容
   - 未保存样式的旧会话仍沿用原来的虚线和主题配色；无效的样式值回退时不会重置原剖切范围。
2. 出图与结构独立
   - 画布和导出图沿用同一套参考面样式；不会改变裁切边界、晶胞线框或结构导出。

## 2.5.4 · 2026-12-15

### English

#### New features

1. Coordinate-range slicing
   - Under **Display → Section and local view → Coordinate range**, choose X, Y or Z and enter absolute Cartesian bounds in Å. For example, Z = 1–5 Å keeps atoms whose centers lie in that inclusive interval.
2. Figure output
   - Cell edges stop at the section boundaries; bonds appear only when both endpoints pass the filter. Turn off slicing to restore the full view. The underlying structure and coordinate exports are unchanged.

#### Fixes

1. CP2K restart imports
   - Join valid backslash-continued lines before parsing `FIXED_ATOMS LIST`. Inclusive ranges such as `25..28` and constraints on subsequent lines are retained.
2. Input diagnostics
   - Report dangling continuations and invalid atom indices rather than silently dropping constraints.

### 简体中文

#### 新增功能

1. 按坐标区间裁切
   - 在「显示 → 剖切与局部观察 → 坐标区间」选择 X、Y 或 Z，输入以 Å 为单位的绝对笛卡尔坐标上下限。例如 Z = 1–5 Å 会保留原子中心落在该区间（含边界）的原子。
2. 局部出图
   - 晶胞线框在边界截断，只有两端都符合条件的键才会显示。关闭剖切即可恢复完整视图；实际结构和坐标导出不变。

#### 问题修复

1. CP2K restart 导入
   - 先合并合法的反斜杠续行，再读取 `FIXED_ATOMS LIST`；保留 `25..28` 这样的闭区间及后续行中的固定约束。
2. 输入诊断
   - 未完成的续行和无效的原子编号会明确报错，不会静默丢弃约束。

## 2.5.3 · 2026-12-15

### English

#### New features

1. Unified atom selection
   - The viewport and atom table now use one current selection. In the atom table, apply conditions or drag a histogram range, then refine the same selection by clicking atoms. Clear and undo are still available.
   - Apply a manual color to the selected atoms from **Display → Manual coloring**. Clearing the selection keeps the colors. Saved fixed sets and per-frame rules are not overwritten by manual picks.
2. Vacuum compression for figures
   - Under **Display → Vacuum compression**, enter a positive display thickness smaller than the detected vacuum. 5 Å and 10 Å are shortcuts, not limits; 7.5 Å is valid for a 20 Å gap.
   - Dashed cell edges and the figure annotation identify the compressed region. Measurement values, the actual cell, atomic coordinates, and structure exports remain unchanged. Ambiguous gaps stay uncompressed.

#### Fixes

1. Selection history and updates
   - Editing conditions or calculating properties no longer replaces the current selection by itself. A late property result cannot reclaim a selection that was manually edited or cleared.
   - Periodic images count once per site. Undoing or redoing manual colors preserves the active selection rule.
2. View and export safeguards
   - Static figures retain the compression annotation; the display scale bar is hidden while compressed. Turn off compression before making a multi-frame animation.

### 简体中文

#### 新增功能

1. 统一原子选择
   - 画布与原子表共用当前选择。可以在原子表应用条件或拖选直方图，再用画布点击或表格勾选增减；保留清空和撤销。
   - 「显示 → 手动着色」直接给当前选中的原子上色；清空选择不会清除颜色，手动改选不会改写已保存的固定选择集或随帧规则。
2. 真空层压缩显示
   - 「显示 → 真空压缩」可输入小于实际真空厚度的正值。5 Å 和 10 Å 只是快捷值，例如 20 Å 可显示为 7.5 Å。
   - 晶胞虚线和图中标注说明压缩位置；测量值、实际晶胞、原子坐标和结构导出保持原样。不能可靠识别真空层时保留原图。

#### 问题修复

1. 选区历史与更新
   - 编辑条件或计算属性本身不会替换当前选择。手动改选或清空后，迟到的计算结果不再覆盖选择。
   - 周期镜像按位点去重；撤销或重做手动着色不会作废正在使用的选择规则。
2. 显示及导出保护
   - 静态出图保留压缩说明；压缩期间不显示统一比例尺。制作多帧动画前请先关闭压缩。

## 2.5.2 · 2026-12-15

### English

#### New features

1. Structure, trajectories and convergence
   - Find tools with Ctrl+K. Compare modeling recipes against their source structure and calculate feasible water and salt counts before placing a layer.
   - Show global or per-element atom numbers, identify copies of a selected site and undo selection changes. Use six view directions or rotate about a chosen axis without editing coordinates.
   - Pin up to 32 measurements. Define a local plane with three points to check signed adsorption height, or move a selection as a rigid group on a working copy.
   - Track solvent-shell entries, exits and exchanges with separate distance thresholds and a minimum dwell. Complete visits are distinguished from those cut short by the observation window.
   - Compare VASP energy per atom, force and available pressure across ENCUT and k-mesh combinations. Missing or unverified results block a convergence recommendation.
2. Files, projects and desktop updates
   - Compare the previous local structure before restoring it or saving it separately. Audit batch exports by SHA-256 and fill verified gaps without overwriting existing files.
   - Freeze results in a local project across servers. Reread the sources to check for changes, and review duplicate VASP inputs before submitting a batch or workflow.
   - Inspect supported handoff ZIPs offline without extracting or running them. Check the running desktop, page, backend and shortcut targets in About.
   - Select Settings → About → Check for updates to preview the newer release. Checking does not download a package. View release opens the official page if notes are missing or incomplete. Download and install requires a matching package with verification data and starts the update only when selected.

#### Fixes

1. Structure files and scientific results
   - Preserve molecular handedness and explicit PDB connections when exporting or building supercells. Reject conflicting CP2K KIND labels for different elements and flag formats that lose partial occupancy.
   - Reject undefined dihedrals. Respect periodic axes and inclusive cutoff distances without losing a neighbor to floating-point rounding.
   - Separate known trajectory restarts even on a frame axis. Do not mix explicit atom IDs and temporary row numbers. LAMMPS property history clears the ID field if no fixed-group members can be verified.
   - Check VASP input and output structures before comparing convergence. Reject a vacuum window on the wrong side of the slab or spanning both sides when computing a work function.
   - Treat missing CP2K SCF evidence as unverified. Changing a frequency log or Molden source invalidates stale spectra and exports. Narrow PDOS peaks are sampled more finely or flagged if the grid would be too large.
2. Desktop sessions, exports and jobs
   - A second launch with the same profile returns to the existing desktop window. Canceling a discard prompt keeps unsaved structures. A failed recipe preview can be retried in the same window.
   - Discard late replies after switching recovery points, frames or servers. Retrying a canceled trajectory analysis no longer waits for an abandoned read to finish.
   - Restoring a session invalidates pending export reviews. A batch that writes nothing preserves the last local audit or remote checkpoint.
   - Project checks reuse the recorded parser and detect changed results even when size and modification time match. Recheck workflow prerequisites before submission and do not retry uncertain submissions automatically.

### 简体中文

#### 新增功能

1. 结构、轨迹与收敛分析
   - 用 Ctrl+K 查找工具。重放建模配方前可核对源结构，生成水层前可按目标密度和浓度反算可行的水分子数与盐对数。
   - 显示总序号或各元素序号，标出选中位点的同源副本，撤销选择操作。六面观察和绕指定轴旋转只改变视角，不改原子坐标。
   - 最多固定 32 条测量。用三点定局部平面，核对吸附位点的有向高度；也可在工作副本上整体平移或旋转选区。
   - 用进出距离和最短停留时间追踪溶剂壳层进出与交换，区分完整驻留和观测区间两端截断的记录。
   - 联合比较 VASP 不同 ENCUT 和 k 网格下的每原子能量、力与可用压力。数据缺失或未经核实时不给出收敛推荐。
2. 文件、项目与桌面更新
   - 覆盖本机结构后，先比较再恢复或另存上一版。批量导出可按 SHA-256 验收，只补齐已核实的缺失文件，不覆盖已有文件。
   - 将跨服务器的算例结果冻结到本机项目，重读时核对变化。批量或工作流提交前可检查 VASP 输入是否重复。
   - 离线验收支持的交接 ZIP，不解压、不执行。在「关于」核对桌面端、页面、后端和快捷方式目标。
   - 进入「设置 → 关于 → 检查更新」预览新版内容。检查不下载程序包；说明缺失或截断时可点「查看发布页」。只有匹配且可校验的包才提供「下载并安装」，点击后才开始更新。

#### 问题修复

1. 结构文件与计算结果
   - 导出或扩胞时保留分子手性与 PDB 显式连接。不同元素的 CP2K KIND 标签重名时阻止导出，转换时提示部分占位信息丢失风险。
   - 不再报告无定义的二面角。核对周期轴变化，避免浮点舍入导致恰在截断半径上的邻居漏计。
   - 按帧序号分析时也识别已知的运行段边界。显式原子 ID 不与临时行号混用。LAMMPS 原子属性历史无法核对任何固定组成员时清空编号。
   - 比较收敛性前核对 VASP 输入、输出结构。计算功函数时，手选真空区位于错误一侧或跨越两侧均不采用。
   - CP2K 缺少 SCF 结论时标为未核实。切换频率日志或 Molden 来源后，旧频谱与导出失效。PDOS 窄峰改用更密网格，超过采样上限时给出提示。
2. 桌面会话、导出与作业
   - 用同一配置重复启动时返回已有桌面窗口。取消丢弃操作可保留未保存的结构，配方预览读取失败后可在原窗口重试。
   - 切换恢复点、帧或服务器后，迟到的旧结果不再覆盖新操作。取消轨迹分析后可重新计算，不必等待旧读取结束。
   - 恢复会话后作废未确认的导出预览。新批次未写出文件时，保留上一份本机验收记录或远程断点。
   - 项目复核沿用快照记录的解析器，即使文件大小和修改时间不变也能区分结果变化。提交前重新检查工作流依赖，回执不明时不自动重投。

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

---

## Historical source notes · 历史源码记录

These notes describe local source revisions, not separate GitHub Releases. The original version and release-status statements are preserved.

以下是历次本地源码变更，不代表单独发布过 GitHub Release。各条保留当时的版本和发布状态说明。

<a name="source-250-en"></a>

### MatHPC Workbench 2.5.0 · Source changes / 源码变更

[English guide](https://gchenustc.github.io/MatHPC-Workbench/#en/workbench-256) · [简体中文](#source-250-zh) · [2.4.4](#source-244-en)

#### English

These changes follow the local 2.4.4 source. This page describes the code through `e59f6c4`, not an installation or a GitHub Release.

##### Structure and trajectory

1. **[Pin measurements](https://gchenustc.github.io/MatHPC-Workbench/#en/bonds-measure).** Keep up to 32 completed measurements, hide or copy individual readings, and export the list before closing. Labels disappear when the frame or sites no longer match and stay out of clean image exports.
2. **[Measure a signed height](https://gchenustc.github.io/MatHPC-Workbench/#en/bonds-measure).** Pick A, B and C to orient the plane, then D to see its height and projection. Swapping B and C reverses the sign. The minimum-image calculation uses A as the common anchor and rejects ambiguous images or degenerate planes.
3. **[Move a selection as a rigid group](https://gchenustc.github.io/MatHPC-Workbench/#en/edit).** Preview translation or rotation on a working copy. Check constraints and close contacts before applying. Stored coordinates are not automatically unwrapped or folded into the cell. Undo the whole edit in one step.
4. **[Track solvent-shell exchange](https://gchenustc.github.io/MatHPC-Workbench/#en/events).** Set entry and exit thresholds and a minimum stay. Distinguish complete visits from intervals cut off by sampling. A change in geometric membership is not proof of a reaction.

##### Local files and handoff

1. **[Audit a batch](https://gchenustc.github.io/MatHPC-Workbench/#en/export).** Pick the original output folder. Compare file sizes and SHA-256 digests, then confirm filling only missing files with verified first-write records and unchanged source and regenerated content. Existing files are never replaced.
2. **[Compare the previous version](https://gchenustc.github.io/MatHPC-Workbench/#en/export).** Review both versions of a locally overwritten single-frame structure. Save the previous version to a new file in the same format without changing the current file or the encrypted recovery record. The exported copy is not encrypted.
3. **[Check a handoff ZIP](https://gchenustc.github.io/MatHPC-Workbench/#en/handoff-240).** Choose or drop an original calculation or research handoff ZIP, up to 64 MiB and 128 entries. The local check reports missing, changed, extra and unverified files without extracting, running or uploading them. Matching digests do not prove who created the package.

##### Calculation review and desktop

1. **[Joint VASP convergence](https://gchenustc.github.io/MatHPC-Workbench/#en/vasp-compare).** Compare an ENCUT × k-mesh grid against a reference using energy per atom, force and available pressure. Missing, incompatible, unverified or unconverged results block recommendations. A candidate applies only to the sampled grid and chosen tolerances.
2. **[Project case library](https://gchenustc.github.io/MatHPC-Workbench/#en/cases).** Add cases explicitly and freeze reviewed evidence. A later manual comparison distinguishes changed results from unavailable sources and leaves the snapshot intact.
3. **[Duplicate VASP inputs](https://gchenustc.github.io/MatHPC-Workbench/#en/batch).** Review digest-backed matches before submission. An optional prior directory is read-only. Missing evidence does not establish uniqueness, and a match never skips or submits a job automatically.
4. **[Check the running version](https://gchenustc.github.io/MatHPC-Workbench/#en/desktop).** In About, compare available desktop, page, backend and standard shortcut evidence. Missing evidence differs from a mismatch. Copied diagnostics omit local paths and do not establish an online release.

<a name="source-250-zh"></a>

#### 简体中文

以下是本地 2.4.4 之后、截至 `e59f6c4` 的功能变更。版本说明不代表已完成安装或已发布 GitHub Release。

##### 结构与轨迹

1. **[固定测量](https://gchenustc.github.io/MatHPC-Workbench/#zh/bonds-measure)。** 可保留最多 32 条已完成的测量，逐条显隐或复制，关闭工作台前可导出列表。帧或位点不再对应时不画标注，干净出图也不含这些标注。
2. **[测量点到局部平面的有向高度](https://gchenustc.github.io/MatHPC-Workbench/#zh/bonds-measure)。** 依次选 A、B、C 定面，再选 D 看高度与垂足。交换 B、C 会反号。最小镜像模式以 A 为共同锚点，遇到等距镜像或退化平面时不给出猜测值。
3. **[选区刚体变换](https://gchenustc.github.io/MatHPC-Workbench/#zh/edit)。** 在工作副本上预览平移或旋转，核对约束和近接风险后再应用。按存储坐标变换，不自动跨周期边界展开或回卷。整次修改可一步撤销。
4. **[溶剂壳层交换与驻留](https://gchenustc.github.io/MatHPC-Workbench/#zh/events)。** 指定进出阈值和最短停留时间，区分完整驻留和采样首尾截断。几何壳层成员变化不等于发生化学反应。

##### 本地文件与交接

1. **[验收上次本机批次](https://gchenustc.github.io/MatHPC-Workbench/#zh/export)。** 选择原输出目录，核对字节数和 SHA-256。只有首次写入记录可核实、来源与重新生成内容仍匹配的缺失文件，才可确认补齐。已有文件不覆盖。
2. **[比较本机上一版](https://gchenustc.github.io/MatHPC-Workbench/#zh/export)。** 本机单帧覆盖后可先查看两版信息，再将上一版另存为同格式的新文件。当前文件和加密恢复记录均不变，另存副本不加密。
3. **[验收交接 ZIP](https://gchenustc.github.io/MatHPC-Workbench/#zh/handoff-240)。** 选择或拖入本应用生成的原始算例产物或科研交接包，最多 64 MiB、128 项。在本机检查缺失、改变、额外和未核实项，不解压、不执行、不上传。摘要一致不能证明作者身份。

##### 计算复核与桌面

1. **[VASP 联合收敛](https://gchenustc.github.io/MatHPC-Workbench/#zh/vasp-compare)。** 以选定结果为基准，在 ENCUT × k 网格上比较每原子能量、力和可用的压力。缺格、不相容、未核实或未收敛时不给推荐。候选只适用于当前采样矩阵和所选阈值。
2. **[项目算例库](https://gchenustc.github.io/MatHPC-Workbench/#zh/cases)。** 手动加入算例，核对后冻结证据。主动重读时区分结果变化与来源不可用，不替换原快照。
3. **[VASP 输入查重](https://gchenustc.github.io/MatHPC-Workbench/#zh/batch)。** 提交前查看有摘要依据的重复提示。选填的旧目录只读。缺少证据不能证明算例唯一，发现重复也不会自动跳过或提交作业。
4. **[核对运行版本](https://gchenustc.github.io/MatHPC-Workbench/#zh/desktop)。** 在「关于」比较桌面端、页面、后端和标准快捷方式的可用证据。缺少依据和版本不一致分开显示。复制的诊断不含本机路径，也不能据此认定已在线发布。

<a name="source-244-en"></a>

### MatHPC Workbench 2.4.4 · Source changes / 源码变更

[English guide](https://gchenustc.github.io/MatHPC-Workbench/#en/view) · [简体中文](#source-244-zh) · [2.4.3](#source-243-en)

#### English

These changes follow the 2.4.3 source at `40dd41c`. They describe the local build, not a new GitHub Release.

1. **[Restore a local structure](https://gchenustc.github.io/MatHPC-Workbench/#en/export).** Before a confirmed single-frame overwrite, the desktop app keeps one encrypted previous version per path in the app profile. If the backup fails, the file stays unchanged. Choose **Restore previous local version**, select the unchanged file at its original path and confirm. The current version then becomes the one you can restore. Remote saves and batch exports are excluded.
2. **[Selection history](https://gchenustc.github.io/MatHPC-Workbench/#en/edit).** If a filter or display range hides a selected atom, periodic image or bond, undoing that change restores the selection too. Manually widening a filter does not reselect anything.
3. **[Six views](https://gchenustc.github.io/MatHPC-Workbench/#en/view).** Choose cell vectors, face normals or Cartesian axes, then click Front, Back, Left, Right, Top or Bottom. The view fits the window and can be undone without changing atomic coordinates.
4. **[Basic style](https://gchenustc.github.io/MatHPC-Workbench/#en/appearance).** New presets include global and element-pair bond cutoffs. Cutoffs apply only when length units are verified to match. Older basic presets and unknown units leave the current cutoffs unchanged.

<a name="source-244-zh"></a>

#### 简体中文

以下是 2.4.3（`40dd41c`）之后的本地版本变更，不代表已发布新的 GitHub Release。

1. **[恢复本机结构文件](https://gchenustc.github.io/MatHPC-Workbench/#zh/export)。** 在桌面版确认单帧覆盖后，应用会先在本机配置中为该路径加密保留上一版。备份失败则不覆盖。点「恢复本机上一版」，选择原路径下未另行修改的目标文件并确认。恢复后，当前版本成为可找回的上一版。远程保存和批量导出不生成此备份。
2. **[选区历史](https://gchenustc.github.io/MatHPC-Workbench/#zh/edit)。** 筛选或缩小显示范围使选中的原子、周期镜像或键消失时，撤销该操作会同时恢复选区。手动放宽筛选不会自动重选。
3. **[六面观察](https://gchenustc.github.io/MatHPC-Workbench/#zh/view)。** 先选晶胞矢量、晶面法向或笛卡尔轴，再点前、后、左、右、上或下。视图自动适应窗口，可以撤销，不改变原子坐标。
4. **[基础样式](https://gchenustc.github.io/MatHPC-Workbench/#zh/appearance)。** 新保存的基础样式包含统一和元素对成键截断。只有能确认长度单位相同时才应用这些截断。旧基础预设或单位不明确时，不改动当前截断。

<a name="source-243-en"></a>

### MatHPC Workbench 2.4.3 · Source changes / 源码变更

[English guide](https://gchenustc.github.io/MatHPC-Workbench/#en/view) · [简体中文](#source-243-zh) · [2.4.2](#source-242-en)

#### English

These changes follow the 2.4.2 source at `0679e03`. This note does not announce a Windows package or a GitHub Release.

1. **[Copies of a selected site](https://gchenustc.github.io/MatHPC-Workbench/#en/selection).** Dashed cyan rings identify visible periodic images and tracked supercell copies. They do not add atoms to the selection. Use **Select copies of this site** to include them.
2. **[Measurement](https://gchenustc.github.io/MatHPC-Workbench/#en/bonds-measure).** Switch tools or collapse the sidebar to pause measurement. Ordinary picks no longer add points. Return to **Measure** to continue on the same frame. On narrow screens, enter the atom’s 1-based index in the current structure, not its ID.
3. **[Single-frame export](https://gchenustc.github.io/MatHPC-Workbench/#en/export).** In the desktop save dialog or remote source folder, choose a filename that matches the export format. Check the full path before confirming. Only the current frame is written; other frames in the destination will be lost. The open remote source, batch exports and multi-file exports remain protected. Your browser handles ordinary downloads.
4. **[Rotation axis](https://gchenustc.github.io/MatHPC-Workbench/#en/view).** Rotate about a structure axis, a lattice vector or a screen axis through the current rotation center. Positive angles follow the right-hand rule. Only the view changes.
5. **[View direction](https://gchenustc.github.io/MatHPC-Workbench/#en/view).** Look toward the center from either side of a, b, c or X, Y, Z. In a skew cell, use the separate `a*`, `b*` or `c*` normal to look straight at the corresponding face.

<a name="source-243-zh"></a>

#### 简体中文

以下是 2.4.2（`0679e03`）之后的源码更新，不代表已发布 Windows 程序包或 GitHub Release。

1. **[同源原子标记](https://gchenustc.github.io/MatHPC-Workbench/#zh/selection)。** 青色虚线圈标出可见的周期镜像和能追溯到同一位点的超胞副本，不增加选中数量。需一起选中时，点「选中同源原子」。
2. **[测量](https://gchenustc.github.io/MatHPC-Workbench/#zh/bonds-measure)。** 切换工具或收起侧栏后暂停测量，普通点选不再增加测量点。回到「测量」可在同一帧继续。窄屏下可输入当前结构中从 1 开始的原子序号，不是原子 ID。
3. **[单帧导出](https://gchenustc.github.io/MatHPC-Workbench/#zh/export)。** 在桌面版保存窗口或远程源目录选择已有文件时，文件名须匹配导出格式。核对完整路径并确认后才会覆盖。只写入当前帧，目标中的其他帧会丢失。仍保护当前打开的远程源文件；批量和多文件导出不覆盖已有文件。普通网页下载由浏览器处理。
4. **[旋转轴](https://gchenustc.github.io/MatHPC-Workbench/#zh/view)。** 可绕穿过当前旋转中心的结构轴、晶格矢量或屏幕轴旋转。正角遵循右手定则，只改视角，不改原子坐标。
5. **[定向观察](https://gchenustc.github.io/MatHPC-Workbench/#zh/view)。** 可从 a、b、c 或 X、Y、Z 的正侧或负侧看向中心。要正对斜晶胞的对应晶面，请另选晶面法向 `a*`、`b*` 或 `c*`。

<a name="source-242-en"></a>

### MatHPC Workbench 2.4.2 · Source changes / 源码变更

[English guide](https://gchenustc.github.io/MatHPC-Workbench/#en/modeling-242) · [简体中文](#source-242-zh) · [2.4.1](#source-241-en)

#### English

This note describes the local source update after 2.4.1. It does not announce an installer, a desktop upgrade or a GitHub Release.

1. **Atom numbers.** Show the overall index or number each element separately. Filter labels by element without changing atom IDs. Hidden atoms leave gaps and periodic images reuse their source numbers.
2. **Modeling recipes.** Check which source properties changed before replay. Keep the original binding or explicitly confirm a new source, then replay and inspect each model. The optional version 1 summaries do not replace the overall source check.
3. **Water and electrolyte.** Compare integer water and NaCl counts against target nominal density and concentration. Review the achievable values and deviations before placing anything. Apply only to the working copy and save a placement report separately.
4. **Cell edges and Fit view.** Atoms hide the portions of cell edges behind them as you rotate the structure. **Fit view** centers the visible model, including atom radii and cell edges, and aims to fill about 90% of the limiting canvas dimension. Resizing the window preserves a manually adjusted camera.

<a name="source-242-zh"></a>

#### 简体中文

以下是 2.4.1 之后的本地源码更新，不代表已制作安装包、升级桌面版或发布 GitHub Release。[操作手册](https://gchenustc.github.io/MatHPC-Workbench/#zh/modeling-242)

1. **原子序号。** 可显示总序号或元素内序号，也可只标某种元素。原子 ID 不变，隐藏不重排，周期镜像沿用源原子的序号。
2. **建模配方。** 重放前核对源结构差异。可保留原绑定，或明确确认新来源后再重放，逐个复核构型。配方 v1 新增的可选分项摘要不替代总指纹检查。
3. **显式水层与电解质。** 根据目标名义密度和浓度比较水分子数与 NaCl 对数的整数方案，核对实际值和偏差后再放置。只对工作副本应用修改，放置报告另存。
4. **晶胞线框和适应窗口。** 旋转结构时，原子会遮住位于后方的线段。「适应窗口」计入原子半径与晶胞边线，将可见结构居中放大，宽或高先接近画布对应尺寸的 90% 时停止。手动调整视角后，改变窗口大小不会重置相机。

<a name="source-241-en"></a>

### MatHPC Workbench 2.4.1 · Source changes / 源码变更

[English guide](https://gchenustc.github.io/MatHPC-Workbench/#en/workflows-240) · [简体中文](#source-241-zh)

This is a source update relative to the published 2.3.0 packages, not a new installer or a GitHub Release. The in-app updater looks for verified release assets, not a source branch.

#### English

##### Structures and analysis

1. Find a tool from Features or Ctrl+K, then choose the required input. Build crystals, import COD structures, compare slab recipes and retry individual variants. Transfer a selected CO/CHO adsorption configuration with its supporting sites intact.
2. Recover a custom reaction path from a local draft, verify energy references and inspect partial occupations. Review XRD peaks, COHP bin members, crystal directions and alternate phonon modes.
3. Locate events in restarted trajectories by source frame, fit MSD curves separately and inspect the first mismatch before stitching. Review NEB paths, thermal corrections and handoff files before export.

##### Files and jobs

1. Restore file selections, search beyond a partial listing and read log chunks without loading a whole file. Review uncompleted transfer and sync items before retrying.
2. Check scheduler freshness, terminal Slurm records, restart lineage and uncertain submissions. Recheck repaired outputs before proceeding. Recovery does not submit a job.

<a name="source-241-zh"></a>

#### 简体中文

以下为相对已发布的 2.3.0 程序包的源码变更，不是新安装包或 GitHub Release。软件内更新只识别可验证的发布资产，不从源码分支安装。[操作手册](https://gchenustc.github.io/MatHPC-Workbench/#zh/workflows-240)

##### 结构与分析

1. 从「功能」或 Ctrl+K 查找工具再选择所需输入。支持新建晶体、从 COD 导入、对比切面配方并单独重试。选中的 CO/CHO 吸附构型可连同支撑位点带入配方。
2. 从本机草稿恢复自定义反应路径，核对能量参考并定位部分占据态。复查 XRD 峰、COHP 分段成员、晶向与声子次选振型。
3. 续跑轨迹按原始帧定位事件，MSD 逐条拟合，拼接前核对首个冲突。导出前检查 NEB 路径、热修正与交接文件。

##### 文件与作业

1. 恢复目录勾选，扩大部分列表的搜索范围，分段读取大日志。复查传输与同步未完成项后再重试。
2. 核对调度记录时效、Slurm 历史终态、续算来源和提交结果。修复输出后重新检查，恢复操作不会提交作业。
