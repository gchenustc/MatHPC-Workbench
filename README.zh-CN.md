# MatHPC Workbench

**简体中文** · [English](README.md)

**[在线图鉴](https://gchenustc.github.io/MatHPC-Workbench/#zh/workbench-256)** · [English online guide](https://gchenustc.github.io/MatHPC-Workbench/#en/workbench-256) · [更新日志](CHANGELOG.md#012--2026-12-31) · [GitHub Releases](https://github.com/gchenustc/MatHPC-Workbench/releases)

**[0.1.2 发行](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v0.1.2)** · [Windows x64 下载与校验](#windows-downloads) · [更新操作与发布说明](docs/local-update-notes.md)

**首次安装**　直接下载 0.1.2。使用 0.1.0 或 0.1.1 时，可在「设置 → 关于 → 检查更新」升级。2.x 用户请按[安装类型手动切换](https://gchenustc.github.io/MatHPC-Workbench/#zh/upgrade)。

MatHPC Workbench（材料计算工作台，原名 RemoteDrive-Term）是面向材料模拟的 Windows 桌面工作台。无需 SSH 即可编辑结构与轨迹、准备 CP2K、VASP 或 LAMMPS 输入，并核对已有计算结果。通过「文件」「终端」「作业」和「传输」管理所选远程服务器上的计算。生成输入不会启动求解器。

## 在本机试算通用势

先用同一帧比较受力，再决定要不要做长计算。在「本地 → 结构与轨迹」打开[通用势计算工作台](https://gchenustc.github.io/MatHPC-Workbench/#zh/energy-290)，或按 `Ctrl+K` 搜索名称。

| 想解决的问题 | 第一步 | 看什么结果 |
| --- | --- | --- |
| 建模后哪些原子挤得太近？ | [单点与结构优化](https://gchenustc.github.io/MatHPC-Workbench/#zh/potential-optimization-guide) | 最大力位点、邻居距离和收敛状态 |
| 怎样升温、保温再降温？ | [单段或多阶段动力学](https://gchenustc.github.io/MatHPC-Workbench/#zh/potential-md-guide) | 温压计划、实际轨迹和采样间隔 |
| 哪个模型更适合这批结构？ | [多势对照](https://gchenustc.github.io/MatHPC-Workbench/#zh/potential-comparison-guide) | 比较同一帧的力和各模型内部的能差，再用参考计算抽查 |

**首次使用**　在[势函数中心](https://gchenustc.github.io/MatHPC-Workbench/#zh/model-library-guide)按需下载权重或导入匹配的文件。通过版本、校验和能力检查后可在本机运行。不同模型对元素、应力和边界的支持各有不同。[查看实测范围与误差](https://gchenustc.github.io/MatHPC-Workbench/#zh/potential-checks)

要沿用初速度，在「结构与速度」中点「配对速度 XYZ」，核对原子顺序、步号、时间和单位。扩展 XYZ 需明确标出速度列和单位。若只需要结构，勾选「仅使用坐标」。

需要[扩胞计算](https://gchenustc.github.io/MatHPC-Workbench/#zh/energy-290)时，导入结构后点「超胞」，先核对周期轴和扩胞后的原子数，再选择适用的模型。

## 先设参数，再选结构

在「概览 → 计算输入」或[「本地」](https://gchenustc.github.io/MatHPC-Workbench/#zh/offline)直接选 CP2K、VASP 或 LAMMPS。手头还没有结构时，可以先预览、复制或导出控制文件。已有轨迹时，也可以从「结构工作台 → 导出 → 计算输入」沿用当前帧。[查看运行前要补齐的文件](https://gchenustc.github.io/MatHPC-Workbench/#zh/control-first)。

- **看清单位再跑 LAMMPS。** 选 NPT，输入目标压力 `10000`。用 `metal` 时是 10,000 bar（1 GPa），用 `real` 时是 10,000 atm（1.01325 GPa）。时间步、速度和力也会标明单位。当前窗口分别记住两套参数，切换时不自动换算。完整生成器还支持 `lj` 约化单位。[查看 NPT 预览](#npt-preview)
- **从控制文件接着做完整计算。** 可先导出 CP2K 的 `input.inp`、VASP 的 `INCAR` 与 `KPOINTS`，或 LAMMPS 的 `in.workbench`。添加结构后沿用当前设置，继续[检查 CP2K 输入](https://gchenustc.github.io/MatHPC-Workbench/#zh/cp2k-lab-290)或[组合 LAMMPS 模拟阶段](https://gchenustc.github.io/MatHPC-Workbench/#zh/lammps-workflow-290)。运行前按预览提示补齐外部文件。

[新建结构](https://gchenustc.github.io/MatHPC-Workbench/#zh/new-structure) · [概览 → 工作台工具](https://gchenustc.github.io/MatHPC-Workbench/#zh/workspace-navigation-282) · [30 项输入工具速查](https://gchenustc.github.io/MatHPC-Workbench/#zh/input-tools-280) · 按 `Ctrl+K` 搜索功能

**[下载离线双语手册](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/MatHPC-Workbench-Guide-0.1.2.zip)** · [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/MatHPC-Workbench-Guide-0.1.2.zip.sha256)

完整解压后打开 `中文手册.html`，保留同级 `images` 文件夹。按 `/` 搜索，切换语言可留在当前主题。[第一次计算要输出什么？](https://gchenustc.github.io/MatHPC-Workbench/#zh/choose-run-outputs)

<a name="windows-downloads"></a>

## Windows x64 下载

| 下载 | 适用情况 | 校验文件 |
| --- | --- | --- |
| **[安装版 EXE](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/MatHPC-Workbench-0.1.2-Windows-x64-Setup.exe)** | 希望从开始菜单启动。仅为当前用户安装，自带独立的 Java 21。 | [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/MatHPC-Workbench-0.1.2-Windows-x64-Setup.exe.sha256) |
| **[便携版 ZIP](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/MatHPC-Workbench-0.1.2-Windows-x64.zip)** | 本机已有 Java 11 或更高版本，希望解压即用。 | [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/MatHPC-Workbench-0.1.2-Windows-x64.zip.sha256) |

**保留现有配置**　保存工作，等传输结束，从托盘完全退出并备份个人数据。2.11.0 安装版需先在原目录手动运行 [0.1.0 Setup](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v0.1.0)，再升至 0.1.2。2.x 便携版请保留旧目录，将新版解压到新的空目录，按[数据迁移步骤](https://gchenustc.github.io/MatHPC-Workbench/#zh/portable-262-to-012)复制并核对。

[安装与升级](https://gchenustc.github.io/MatHPC-Workbench/#zh/upgrade) · [发布说明](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v0.1.2) · [更新日志](CHANGELOG.md#012--2026-12-31)

在软件内更新或从官方发布页手动取得附件，请见[软件更新指南](docs/local-update-notes.md)。

**从手头的算例开始。** 打开「本地 → 选择算例目录 → 材料分析」。用弹性张量检查不同方向的刚度，用声子路径追踪振动模态，或用 COHP 曲线对比两组化学键。无需连接超算即可分析已有输出。

两个版本都附带[三组离线练习](docs/examples/README.md)。从程序目录打开 `docs/examples` 下的一个子目录，按手册对照弹性模量、声子分支或跨晶胞的键。

## 不连服务器也能测量曲线

在「本地 → 粘贴数据表」粘贴几列数据，即可在[科研绘图](https://gchenustc.github.io/MatHPC-Workbench/#zh/plot-studio)中把温度和压力分到左右两轴。点击曲线调整线和点的样式或图例，点击画框修改边框和网格。

[沿横轴拖选区间](https://gchenustc.github.io/MatHPC-Workbench/#zh/plot-measure)，可以拟合趋势、查看残差、测量半高宽或选基线积分。核对拟合公式中的 X 轴原点，或比较基线上下的面积与净积分。可将数值导出为 DAT，将标注图保存为 SVG，想继续编辑可保留[可复现图包](https://gchenustc.github.io/MatHPC-Workbench/#zh/plot-package)。

![在科研绘图中框选合成谱线的第一个峰](docs/images/manual-011-band-zh.png)

## 从本机或远程开始

在「设置 → 外观与语言 → 界面语言」切换简体中文和 English。选择「打开本地工作区」即可处理这台电脑上的文件。也可以添加 SSH 连接，浏览远程目录、核对作业或打开终端。在首页点晶体右上角的化学式可轮换 ZnS、NaCl 和 CsCl 示意晶胞。拖动或用方向键旋转，双击或按 Home 复位。在「设置 → 外观与语言」可减少界面动效。

![首次启动的本地、远程入口和交互晶体](docs/images/230-welcome.png)

概览集中显示算例、关注的作业、常用目录和最近记录。收起侧栏可留出更多操作空间。按 **Ctrl+F** 可筛选文件列表，也可在阅读器或编辑器里查找文本。

点击侧栏的「快速前往」或按 **Ctrl+K** 搜索页面与当前可用操作。试试从论文中复制 `HOMO–LUMO` 查找 CP2K 输入工具，或搜索「路径直达」打开远程路径。输入框和终端保留自己的快捷键。文件页点名称、大小或修改时间可切换排序方向，筛选框右侧是算例工具。VASP、CP2K 和 LAMMPS 曲线下方可查看当前记录来源，标记后从算例时间线返回。

作业页会列出未读懂的调度器输出，截断数据的合计仅覆盖可核对的行。终端优先显示远程 shell 上报的目录，用输入的简单 `cd` 命令推断时带「推测路径」标记。手动断开后，返回终端时需要点击连接。

![深色概览中的合成算例和远程文件入口](docs/images/292-dashboard-dark.png)

## 查看一次计算

打开结构后，在三维视图旁选择当前任务，或用 **Ctrl+K** 查找工具。「分析」按结构、轨迹、相互作用和对比分组，返回目录时保留分类和已填写的参数。分析 VASP、CP2K 或 LAMMPS 输出时，点击「加宽图表」可暂时收起侧栏。焦点在图表区时，按 **Esc** 恢复。

![结构工作台中的合成硅氧氮结构和材质样片](docs/images/210-workspace.png)

![CP2K 合成轨迹中的能量曲线与数据来源](docs/images/250-cp2k.png)

## 准备输入与核对输出

核对分子动力学结果时，先查看 LAMMPS 主算或续算日志中的单位制。核对 [CP2K 速度 XYZ](https://gchenustc.github.io/MatHPC-Workbench/#zh/cp2k-velocity-interval-check) 时，选择同一运行段的日志和原始 `.ener` 文件，检查步号、时间、速度单位和程序版本。无法配对时，可单独查看速度并导出 DAT。VASP 变胞计算则用离子与晶格动能之和核对 OSZICAR。

直接打开 [CP2K CUBE 文件](https://gchenustc.github.io/MatHPC-Workbench/#zh/cube)即可查看三维场或导出切片。即使负数紧贴前一列，也请保留文件原有的列宽。

**[查看 30 项进阶输入工具](https://gchenustc.github.io/MatHPC-Workbench/#zh/input-tools-280)。** 在「功能」搜索任务，或从「结构工作台 → 导出 → 计算输入」进入。按体系预览任务建议，固定两份快照对照，检查入包文件，再用本地 JSON 配方复用指定参数。可从 CP2K 分组投影、VASP 极化对照或 LAMMPS 分段动力学入手。运行前核对目标程序版本和依赖。

<a name="npt-preview"></a>

**读懂 NPT 脚本。** 左侧把 `10000 atm` 折算为 `1.01325 GPa` 供核对，右侧脚本仍按 `units real` 写入 `iso 10000 10000 1000`。最后的 `1000` 是压力阻尼时间（fs）。

![未选择结构时，LAMMPS 目标压力、时间步与控制文件的并排预览](docs/images/input-demo-zh.png)

只导出控制文件时，CP2K 需要含完整 `&SUBSYS` 的 `subsystem.inc`，VASP 需要 `POSCAR` 和元素顺序一致的授权 `POTCAR`。LAMMPS 的 LJ 示例读取三维周期、atomic 格式的 `structure.data`，需含质量，不能带键或力场系数。分子动力学还需要初速度。请按所用单位制核对速度和势参数。

打开或新建结构，进入「导出 → 计算输入」。选择 CP2K、VASP 或 LAMMPS，利用参数教学和适用的目标版本或编译依赖提示核对设置。预览控制文件和单独列出的结构文件后保存到本机。VASP ZIP 用 `POTCAR.spec` 列出所需势文件，不含受许可势数据。LAMMPS 输入脚本和结构 data 文件分开保存。生成器不会上传文件或提交作业。

![VASP 输入生成器预览合成硅结构的 ZIP 文件与预期输出](docs/images/readme-270-vasp-input-zh.png)

查看结果时，可选「本地 → 计算结果 → 打开输出」，或者从算例目录打开对应文件。「功能」页和 **Ctrl+K** 可用中英文名称或「主压力」「DOS 实点」「速度采样间隔」等术语查找现有入口。

| 输出核对 | 使用条件与结果 |
| --- | --- |
| LAMMPS 日志 → 「压力核对」 | 维数明确、单位已知且一致，同一行张量完整时，核对带符号的主压力与极差。缺失剪切分量不补零。 |
| VASP DOSCAR → 「DOS 网格核对」 | 区分实采点与插值；在同一来源、同一自旋的实采端点之间，对照 DOS 梯形积分与积分 DOS 的变化量。 |
| CP2K 输出关联速度 XYZ → 「速度采样间隔核验」 | 在所选运行段核对实测步距及已有的 `EACH MD` 计划。段对应不明确时不自动配对；疑缺点不等于已确认丢帧。 |

这些核对可定位原文件行并另存独立 DAT，不用于判断收敛或验证物理结果。具体文件条件见[计算输入与输出核对流程](https://gchenustc.github.io/MatHPC-Workbench/#zh/calculation-input-and-output-checks)。

![LAMMPS 合成日志的带符号主压力与最大极差核对](docs/images/readme-270-lammps-pressure-zh.png)

## 功能入口

| 任务 | 入口 | 常见结果 |
| --- | --- | --- |
| 离线处理算例 | [本地 → 选择本地文件或选择算例目录](https://gchenustc.github.io/MatHPC-Workbench/#zh/offline) | 无需 SSH 即可查看结构、轨迹、OUTCAR、CP2K 输出与 LAMMPS 日志，编辑工作副本后另存 |
| 比较多个算例 | [文件或本地 → 多算例汇总](https://gchenustc.github.io/MatHPC-Workbench/#zh/case-summary) | 扫描所选目录，按物理量和单位分组排序，叠加可比较的曲线，导出已勾选的 DAT 数据 |
| 跟踪计算进度 | [作业 → 详情 / 操作 → 计算进度](https://gchenustc.github.io/MatHPC-Workbench/#zh/job-progress) | 核对 Slurm 或 PBS 作业的输出文件，查看最新步号，有足够计时信息时估算剩余时间 |
| 导出前核对结构 | [结构工作台 → 编辑或导出 → 结构差异报告](https://gchenustc.github.io/MatHPC-Workbench/#zh/structure-changes) | 对照原始帧，核对原子增删、元素、约束、晶胞和位移，导出完整或筛选后的报告 |
| 制作科研图表 | [本地或分析结果 → 科研绘图](https://gchenustc.github.io/MatHPC-Workbench/#zh/plot-studio) | 打开数值表，叠加曲线，自定义坐标和图例，复用本机样式，另存 SVG、PDF 或 PNG |
| 核对计算结果 | VASP、CP2K 或 LAMMPS 分析 → 结果可信度检查 | 查看收敛和结束标记、重复步号、结构帧覆盖及与上一运行段的参数差异 |
| 核对 CP2K 输入 | 生成 CP2K 输入 → 对照原输入 | 筛选修改、新增、删除和恢复默认的参数，左右对照原文 |
| 管理概览条目 | 概览 → 科研算例、最近访问或最近下载 | 各分组默认预览两条。逐条从概览移除时保留文件、算例设置和传输记录。 |
| 管理远程计算 | 文件、终端、作业、传输 | 文件系统容量、重名下载自动编号、文本查看、作业关注、排队与已占用资源区分、按日核时统计 |
| 回溯算例与续算 | 本地或远程目录、作业详情、分析面板 → 算例时间线 | 按运行段从曲线选点回查原文与可匹配的结构，比较输入设置，检查异常和重启候选。悬停查看数值，新书签会在可用时核对文件摘要。时间线保存在本机，记录导出文件名和来源。 |
| 批量计算与收敛 | 结构工作台 → 导出当前帧、替位掺杂、终止层或 CP2K 输入生成器 | 选择候选及 [VASP ENCUT](https://vasp.at/wiki/ENCUT) 或 [CP2K 网格截断能](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/FORCE_EVAL/DFT/MGRID.html)，预览输入和核时。ZIP 在本机保存，远程新建目录和提交作业分别确认。VASP 需按元素顺序提供 [POTCAR](https://www.vasp.at/wiki/POTCAR)。在含 `mathpc-batch.json` 的目录打开「批量结果」，按同一结构核对静态能量、查看未纳入判定的原因并导出 DAT。 CP2K 建议使用 PRINT_LEVEL MEDIUM 或更高。截断能缺失、相互冲突或受打印精度影响无法区分的点不参与推荐。 |
| 大文件暂停与续传 | 传输 → 进行中 | 桌面端用磁盘文件上传、普通文件下载，达到 8 MiB 时自动校验。暂停后可继续，断线或重启后也可核对源文件和已传部分的 SHA-256。恢复时遇到重名会自动编号。取消或清理仅删除临时副本。服务器仅提供 SFTP 时，校验会额外读取数据。 |
| 比较电子密度 | 打开 CHGCAR、CHG、CUBE，或在结构工作台选择 **分析 → 相互作用 → 差分电荷密度**。按相同晶胞、网格、原点计算 A − B 或 A − B − C，查看正负等值面和法向平面平均，导出 DAT、CUBE 和图。 | [VASP CHGCAR](https://vasp.at/wiki/CHGCAR) 只读首个总密度网格。[CUBE](https://h5cube-spec.readthedocs.io/en/latest/cubeformat.html) 请确认密度单位与物理含义。正值表示电子积累。核对片段位置、赝势和电荷。最多 2400 万点，差分 CUBE 最多 64 MiB。 |
| 查找局部环境变化 | 在 **分析 → 结构 → 局部晶型与应变** 选择当前结构、参考帧或轨迹扫描。设置近邻距离，按晶型、Q₄/Q₆、应变或 D²min 着色。定位变化帧并导出逐原子和逐帧 DAT。 | [常规 CNA](https://docs.lammps.org/compute_cna_atom.html) 匹配 FCC、HCP、BCC、ICO。热振动或截断改变也会影响标签，候选变化需另行核实。[局部应变](https://www.ovito.org/docs/current/reference/pipelines/modifiers/atomic_strain.html) 要求可跟踪的原子、三个以上不共面近邻向量。若无原子 ID 须确认顺序。 |
| 添加误差棒并保存可复现图包 | 打开 **科研绘图 → 误差棒**，将同一 X 序列的误差列或上下界关联到目标曲线，或为重复样本计算均值与 SD / SEM。导出格式选 **可复现图包 ZIP**，从本地工作区打开 `.mathpc.zip` 可继续修改。 | 图包保存勾选曲线的全部绘图数据、误差、图形设置、SVG 和 SHA-256 清单，含手动坐标范围以外的点。列改名后仍保持关联。移除来源列或重开图包后保留现有误差值，需手动选择新列才会重算。分享前核对标签和数据。输入文件及登录配置不随包导出。字体差异可能影响显示。 |
| 追踪结构演化 | **结构工作台 → 分析 → 结构 → 结构网络与演化**，或从轨迹分类选**扫描结构演化**。沿用显示的成键截断或输入统一距离，选择当前结构或扫描区间。 | 按[周期平移的秩](https://doi.org/10.1103/PhysRevMaterials.3.034003)区分分子、链、层与三维网。统计 [Franzblau 最短路径环](https://mushroomfire.github.io/mdapy/2.2/user-guide/analysis/rings/)，点选组分、环或事件着色。隐藏与可见镜像只影响画面，几何连接不代表键级。 |
| 查看键变化与同步曲线 | 核对原子 ID 或确认行序，设置持续采样数。可选同目录 OUTCAR、CP2K 主日志或 `.ener`、LAMMPS 日志，核对运行段和步号。匹配缺失留空。 | 最多同时显示 6 条曲线，拖动定位结构。寿命取首次缺失与首次出现之差，两端不完整区间不纳入均值。自身像与多重周期连接保留瞬时计数，不追踪寿命。逐帧、组分、原子、键及事件可导出 DAT。 |
| 检查 MD 统计区间 | 在扫描结果或三种输出分析中打开**MD 平衡性检查**，比较滑动均值、线性漂移、分块标准误和自相关，可返回起始帧或记录。 | 参考[有效样本数思路](https://pymbar.readthedocs.io/en/master/timeseries.html)，另查漂移和前后均值。建议仅供筛选，需用多个物理量复核。短序列、缺失、采样不均或明显漂移时可能没有候选区间。 |
| 比较高压物相 | 文件或本地工作区 → 多算例汇总 → **高压相稳定性** | 读取静态或优化算例，也可粘贴相名、压力、体积和能量。整胞数据的第 5 列填原子数。粘贴制表符分隔的表格时，压力留空会切换至 E–V 拟合。核实每原子或每晶胞单位、组成、能量口径与 [PSTRESS](https://vasp.at/wiki/PSTRESS) 用途。对比 E–V、H–P、ΔH 和体积，拟合三阶 Birch–Murnaghan，点击交点查看附近算例并导出 DAT。只在共用压力范围内找静态焓交点。 |
| 准备 VASP 输入 | 结构工作台 → 导出 → **生成 VASP 输入** | 从当前工作副本预览静态自洽、原子优化、变胞与外压、NVT、NVE、DOS、非自洽能带或 Γ 点声子。检查 [k 点网格和路径](https://vasp.at/wiki/KPOINTS)、约束、磁矩和势顺序，保存本机 ZIP。仅含 INCAR、KPOINTS、POSCAR、POTCAR.spec 与检查清单。请自行提供已获授权的 [POTCAR](https://vasp.at/wiki/POTCAR)，另行核对收敛性与所需 CHGCAR。 |
| 查找虚频与播放振动 | 打开 [Phonopy 输出](https://phonopy.github.io/phonopy/output-files.html) `band.yaml`、`mesh.yaml`、`qpoints.yaml`、`total_dos.dat`、`projected_dos.dat`，或从 VASP 计算分析进入 **声子与动力学稳定性** | 在采样点内定位虚频、查看振动态密度，导出频率或位移 DAT。播放需要本征矢、原胞与相应质量信息。缺少结构时可手动核对并关联同算例原胞。OUTCAR 仅代表所用晶胞 Γ 点，虚频播放是位移示意。 |
| 对比轨道与拟合有效质量 | 打开 [PROCAR](https://vasp.at/wiki/PROCAR)、EIGENVAL 或 DOSCAR → **轨道着色** 或 **方向有效质量** | 按元素、编号、范围和轨道分组。点选能带读取同能量 DOS，反向点击 DOS 查看交点。从 VBM、CBM 或选点进入拟合，使用线模式 KPOINTS 与匹配结构限制在一条路径段。核对方向、带序、曲率和残差。DAT 保留投影权重或拟合明细。 |
| 剖切观察与图片标注 | 结构工作台 → 显示 → **剖切与局部观察** 或 **科研图片标注** | 用米勒指数或笛卡尔法向保留一侧或两平面之间的原子。按原子中心判断每个周期镜像，键的两端都在范围内才显示。剖切不删除实际原子。添加文字、箭头、虚线、角度弧线、比例尺与局部放大图，可固定在画面上或跟随原子。定量出图建议使用正交投影。 |
| 导出结构动画 | 结构工作台 → 导出 → **动画** | 旋转当前结构、播放轨迹或组合两者。设置帧段、间隔、相机旋转、缩放、时间标注、分辨率和帧率。预览后保存本机 [WebM](https://www.webmproject.org/docs/container/) 或支持透明背景的 [APNG](https://www.w3.org/TR/png-3/)。无可靠 ID 时先确认各帧原子顺序。 |
| 排列多图和结构插图 | 科研绘图或结构图片 → **科研组图** | 最多六个子图，统一字体、图例、编号和可比坐标范围。选取数据点后读取匹配的 OUTCAR、CP2K 或 LAMMPS 坐标，也可插入手动快照。相变交点仅关联附近已有算例。插图会优先避开数据，可直接拖动或在调整版式后点击**避开曲线**。SVG 和 PDF 保留矢量曲线，结构插图为 PNG。保存本机草稿可跨窗口组图，恢复草稿后重新打开来源才能继续读取新帧。 |
| 比较和同步目录 | 文件 → **双栏同步** | 左侧选本机或远程目录，右侧选远程目录。先比较名称、大小和时间，再按需递归、核对 SHA-256 或查看文本差异。选择复制方向后预览，覆盖需单独确认。执行会写入指定目标，保留两侧多余文件。停止后已完成的项目保留。 |
| 跟踪作业与准备后续计算 | 作业 → **计算流程**，设置 → 提醒与后台检查 → **Windows 作业通知** | 核对依赖关系、脚本、收敛证据和新产物，再确认提交就绪步骤。跨目录传递 [CONTCAR](https://vasp.at/wiki/CONTCAR) 或 CHGCAR 由算例脚本负责。通知默认关闭，开启后检查当前连接服务器上已关注的 Slurm 或 PBS 作业。最小化后继续检查还需开启后台检查。 |
| 核对远程文本修改 | 文件 → 打开远程文本编辑器 | 支持 VASP、CP2K、LAMMPS 和 Shell 文本高亮。Ctrl+G 跳转行号或参数，Ctrl+F 搜索，Ctrl+S 保存。出现外部修改时并排对照，逐处选择并合并到草稿，再保存到远程。 |
| 查看和编辑结构 | 打开受支持的结构文件 | 轨迹播放、超胞、批量原子操作、工作副本、前后对照和 Ctrl+K 功能搜索。XYZ、LAMMPS 和 VASP 读取提示会说明身份、单位或缺帧问题。遇到中断，展开提示可核对原始原因。 |
| 控制周期镜像 | 结构工作台 → 显示 → 周期镜像 | 边缘阈值、保留原子后自动成键，以及包含可见镜像的等价选择 |
| 查看原子约束 | 结构工作台 → 显示 → 约束圈 | 可调约束圈、自动液面，可选是否给部分固定原子和相连的键着色 |
| 构建掺杂结构 | 结构工作台 → 编辑 → 替位掺杂 | 手动替换、可复现的候选生成、对称和对照排除、高亮预览及结构 ZIP |
| 调整立体感 | [显示 → 材质](https://gchenustc.github.io/MatHPC-Workbench/#zh/appearance) | 十种材质、五种渲染风格，可调高光、接触阴影和原子与键的连续景深 |
| 制作结构图 | [导出 → 结构图片](https://gchenustc.github.io/MatHPC-Workbench/#zh/images) | 指定像素尺寸的 PNG 和 TIFF、可编辑 SVG、桌面 PDF，保存前可预览矢量效果 |
| 分析结构和轨迹 | 结构工作台 → 分析 | 结构对照、位移与扩散、局部相互作用。MSD 会列出实际参与的元素及原子数，RDF 累计配位数按标注半径计算 |
| 查看 VASP 输出 | 打开 OUTCAR 或算例的电子结构入口 | 能量、温度、力、磁矩、能带、态密度、功函数和 DAT |
| 查看 CP2K 输出 | 右键文件 → CP2K 计算分析 | 日志与配套文件对齐、PDB/XYZ 当前步、NEB、振动和自由能 |
| 比较 CP2K 应力 | CP2K 计算分析 → 数据来源 → 关联 .stress 文件 | 分别查看 FORCE_EVAL 和 MOTION 应力。MD 中的 [MOTION 应力](https://lists.cp2k.org/archives/cp2k-user/2022-August/017335.html) 可包含动能和约束贡献。DAT 中 `sxx` 来自主日志，`fileSxx` 来自 .stress，均为 GPa。 |
| 查看 LAMMPS 输出 | 打开 log.lammps，或右键任意输出文件 → LAMMPS 计算分析 | 超过 64 MiB 的日志可增量读取、完整重读和按需查看原文，支持分段曲线、列含义确认、DAT 导出及结构关联 |
| 绘制 LAMMPS 原子属性 | 打开文本 dump → 结构工作台 → 分析 → LAMMPS 原子属性历史 | 有符号分量和自定义列、力的大小和速率、按选中组或类型或分子统计、勾选曲线导出 DAT |
| 制作 CP2K 输入 | 结构工作台 → 导出 | 回填晶胞优化与 MD 输出参数、网格初值、逐 KIND 设置赝势库并核对目标机条目、PBE0／HSE06 与 ADMM 预设、模块化 ZIP、本机模板和续跑核对 |
| [查看电子结构结果](https://gchenustc.github.io/MatHPC-Workbench/#zh/multiwfn) | 结构工作台 → 分析 → 电子结构结果 | 电荷、QTAIM、键级、弱相互作用等值面和散点图 |

完整步骤、界面截图和常见提示见[在线图鉴](https://gchenustc.github.io/MatHPC-Workbench/#zh/workbench-256)。

![CP2K 预检逐个 KIND 核对基组和赝势](docs/images/182-cp2k-kind-library.png)

## 内置材料分析

| 从什么文件开始 | 可以核对什么 | 操作示例 |
| --- | --- | --- |
| OUTCAR 或 ELASTIC_TENSOR.in | 各方向刚度、横向极值、符号和稳定性判据 | [三维弹性方向图](https://gchenustc.github.io/MatHPC-Workbench/#zh/elastic) |
| 含本征矢的 band.yaml 或力常数 | 原子振动、参与率、分支匹配疑点 | [声子与准谐近似](https://gchenustc.github.io/MatHPC-Workbench/#zh/phonons) |
| COHPCAR.lobster 或局域哈密顿量 | 成键和反键贡献、两组共有的键以及按键长分段的差值 | [COHP 组间比较](https://gchenustc.github.io/MatHPC-Workbench/#zh/cohp) |

![在三维弹性方向图上选择加载方向并读取横向范围](docs/images/v230-elastic-space-zh.png)

[算例和批量任务](https://gchenustc.github.io/MatHPC-Workbench/#zh/workflows) · [结构演化与科研出图](https://gchenustc.github.io/MatHPC-Workbench/#zh/figures) · [VASP 输入与能带分析](https://gchenustc.github.io/MatHPC-Workbench/#zh/vasp-project)

在「本地」或「文件」中选择算例目录，点击「材料分析」。也可从「结构工作台 → 分析 → 相互作用 → 成键、能带与热力学」进入。先选原子或键可定位对应投影或周期键。关联结果前请核对参考晶胞和原子顺序。分析标记只改变显示，工作副本与源文件保持原样。

已有曲线选「读取结果」，从原始数据计算选「内置计算」。工作台在本机处理选定的输入，将耗时计算交给后台线程，无需启动外部分析程序。读取远程输入使用当前连接。DAT、图片和 ZIP 保存到用户选择的本机位置。生成输入文件不会自动执行电子结构求解、上传或提交作业。

| 目标 | 输入与操作 | 核对与输出 |
| --- | --- | --- |
| 能带与态密度 | 读取 BAND、PBAND、宽表能带、KLABELS 或态密度表。也可从 EIGENVAL 或 PROCAR 配合 KPOINTS 和能量参考分析，或直接读取 DOSCAR。 | 比较轨道和原子投影，查看采样带边，做区间积分并导出 DAT。高斯态密度需要带权网格。单条路径的带隙只代表已采样范围。 |
| 倒易空间 | 从晶胞和 KPATH.in 或手动输入的分数坐标构建第一布里渊区，预览路径。 | 导出路径，可附静态自洽和能带输入模板。请核对基矢、收敛性与赝势顺序。包内不含赝势。 |
| 体材料弹性 | 选「VASP 计算分析 → 弹性性质」或「电子结构与弹性 → 内置计算 → 弹性张量与方向模量」。读取 OUTCAR、[VASPKIT](https://vaspkit.com/tutorials.html) 的 `ELASTIC_TENSOR.in` 或粘贴六行矩阵。确认单位为 GPa 或 kbar，并核对剪切分量顺序。 | 先核对 [VASP 张量类型](https://vasp.at/wiki/Phonons_from_finite_differences)和正定性，再查看 [Voigt、Reuss 和 Hill 平均值](https://docs.materialsproject.org/methodology/materials-methodology/elasticity)。绘制杨氏模量、剪切模量、泊松比、线压缩率随方向的变化，导出矩阵、汇总和方向数据。稳定性判据适用于零初应力的三维体材料。 |
| 三维弹性方向图 | 刚度正定时打开「三维方向图」。旋转并点选可见表面，或输入笛卡尔加载方向 n，查看杨氏模量 E、线压缩率 β 和[剪切模量 G、泊松比 ν 的横向极值](https://arxiv.org/abs/cond-mat/0606810)。 | G 和 ν 分别给出与 n 垂直的极值方向 m。跨零时固定球面半径，用颜色区分正负。可选 866、3,458 或 9,602 个方向，与较粗网格对照。全局极值可能落在采样点之间。可保存 PNG，或导出球面、当前方向、采样极值和加密对照 DAT。 |
| 化学键 | 可读取 ICOHPLIST.lobster、COHPCAR.lobster 和可选的 lobsterout。自行计算需正交 Wannier 哈密顿量（`*_hr.dat`）、匹配的结构、轨道与原子的映射和费米能。若有配套 `*_wsvec.dat` 请放在同目录。 | 核对轨道中心归属、自旋计数与跨胞平移，选择键或轨道对，切换 COHP 显示符号并导出积分。结果取决于局域基组，工作台没有从 WAVECAR 重建 LOBSTER 的 PAW 投影。 |
| 多键比较 | 在「化学键与 COHP → 批量比较」按原子、元素对或键长筛选总键曲线，选择自旋通道和相对费米能的能窗。 | 对照合并曲线前后的[成键与反键贡献](https://digimatchem.github.io/LobsterPy/fundamentals/index.html)，查看相互抵消的影响。按贡献排名、定位跨胞键，导出整组曲线、能窗积分或逐键排名。平移及谱线一致的反向记录可计一次。缺少平移向量时只能按记录统计。 |
| A/B 分组比较 | 在「化学键与 COHP → A/B 比较」修改示例分组。用同一份数据，按元素对、记录编号、原子组、端点条件和键长分别筛选。两组使用相同的自旋和能窗，共同键可各计一次或两边都排除。 | 比较组内总和、每键均值和 A − B。「分段统计」先逐键积分，可按元素对、键长或两者组合分组，区间含左端、不含右端。某组缺失时不作差，只有一根键时不计算样本标准差。可导出曲线、分组明细、积分、分段及对齐差值 DAT。 |
| 声子与振动 | 可生成有限位移超胞。用 phonopy_disp.yaml 配对每个位移的静态 vasprun.xml、第一类 FORCE_SETS 或文本 FORCE_CONSTANTS。已有网格可读 mesh.yaml。 | 查看受力残差、色散、模态动画、振动态密度、自由能、熵和热容。完整原胞 BORN 张量只用于 Γ 点方向极限修正。解释热力学结果前请核对虚频和被排除的频率范围。 |
| 模态参与率 | 在「声子与动力学稳定性 → 模态参与率」读取包含本征矢的 band.yaml、mesh.yaml、qpoints.yaml 或振动 OUTCAR。内置计算后可选「振动与参与率」。 | 按[质量修正后的位移](https://phonopy.github.io/phonopy/formulation.html)平方或本征矢模平方，比较各原子、元素和 X、Y、Z 分量的贡献。可合并同一 q 点的近简并模态，联动结构高亮，导出贡献与逐模态[参与率](https://alamode.readthedocs.io/en/latest/anphondir/formalism_anphon.html)。所有原子贡献相等时 PR = 1。 |
| 追踪振动分支 | 在「声子与动力学稳定性 → 分支追踪」选择含本征矢的 band.yaml 或内置计算的色散路径。从当前 q 点和模态出发，按[相邻本征矢的相似性](https://phonopy.github.io/phonopy/setting-tags.html#band-connection)在同一连续段内向两侧追踪一个分支。 | 比较最佳与次选重叠度、频率、全胞 PR 和所选元素或原子组的 X、Y、Z 贡献。点选路径联动振动动画。近简并、低重叠或匹配有歧义时需复核，后续点会继承提示。可导出分支与复核标记 DAT。网格、独立 q 点和单 Γ 文件不参与追踪。 |
| 热膨胀 | 可直接读取 thermal_properties.yaml 或 QHA 表。本机拟合需 e-v.dat 和至少五组同编号的 POSCAR 与 thermal_properties.yaml，例如 POSCAR-1 和 thermal_properties.yaml-1。 | 先核对晶胞口径与温度网格。按外压比较 Vinet 和三阶 Birch–Murnaghan 拟合，在使用导数前核对平衡体积是否落在采样范围内。 |

## 运行与构建

安装版可从开始菜单启动。便携版请完整解压并运行 `MatHPC-Workbench.exe`，主程序和配套文件请保留在一起。升级前从托盘完全退出。两个版本默认各自保存连接数据。[查看安装、卸载和数据保留说明](https://gchenustc.github.io/MatHPC-Workbench/#zh/upgrade)

从本仓库打包时，需要 Windows、JDK 11 或更高版本、Node.js 22 或更高版本，以及已解压的 Electron Windows 运行时。将示例路径改为本机路径后，在 PowerShell 中执行。

```powershell
$env:ELRUN = 'C:\tools\electron-runtime'
$env:RDT_PACKAGE_OUT = Join-Path $PWD 'build-desktop-release'
Remove-Item Env:RDT_DATA -ErrorAction SilentlyContinue
node tools/build_desktop.js
node tools/test_package.js
```

若从完整桌面包中取得 Electron 运行时，将 `RDT_ELECTRON_EXE` 设为包内的可执行文件名。新版为 `MatHPC-Workbench.exe`，旧版为 `RemoteDrive-Term.exe`。构建完成后，在 `build-desktop-release` 运行 `MatHPC-Workbench.exe`。

构建安装版时，请在干净、已提交的源码目录中使用上一步验收过的便携版。准备 [NSIS 3.13](https://nsis.sourceforge.io/)，将 [Temurin 21.0.13.1+2](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2) 的 Windows x64 HotSpot JRE 与 `OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz` 放在同一目录。脚本会核验两份文件的 SHA-256，并将对应源码包复制到发行目录。

```powershell
git rev-parse HEAD | Set-Content -Encoding ascii -LiteralPath (Join-Path $env:RDT_PACKAGE_OUT 'RELEASE-COMMIT.txt')
$env:RDT_MAKENSIS = 'C:\tools\nsis-3.13\makensis.exe'
$env:RDT_JRE_ARCHIVE = 'C:\tools\java\OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip'
$env:RDT_INSTALLER_OUT = Join-Path $PWD 'build-install-local'
node tools/build_installer.js
```

在尚未登记安装版的独立 Windows 测试账户中，用 64 位 PowerShell 运行 `tools/test_installer.ps1 -Setup <安装器路径> -Portable <便携版目录>`。测试会安装、升级和卸载程序，核对文件哈希以及合成数据的保留情况。发布时随安装版附上[匹配的 Java 源码](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz)和[校验文件](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.2/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz.sha256)。

日常语法与科学功能回归可直接运行。最后一条使用本机 Edge，所有文件与连接均由回环演示提供。

```powershell
node --test tools/test_cp2k_output.js tools/test_structure_workbench.js tools/test_multiwfn_results.js
node tools/test_structure_live.js 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
```

## 连接数据

本仓库的初始配置是空的。首次运行后，在应用内添加自己的服务器。服务器配置、账号凭据、SSH 私钥、日志、传输记录及个人算例应保存在各自的运行环境里。默认桌面运行数据目录为 `resources/app/runtime/data`。

VASP、CP2K 和 Multiwfn 的安装及许可由使用者分别管理。本项目随附的是结构查看器、文件解析器和工作流界面。第三方组件见 [组件与许可说明](THIRD_PARTY_NOTICES.md)。源码维护入口见 [开发交接](HANDOFF.md)。

## 引用与致谢

### Multiwfn

感谢 Tian Lu、Feiwu Chen 及 Multiwfn 开发团队提供的波函数分析工具、文档和示例。MatHPC Workbench 读取 Multiwfn 导出的原子电荷、QTAIM 拓扑、键级和弱相互作用网格，并将结果与结构关联显示。导入功能使用 Multiwfn 的示例及实际输出进行验证。

「本地 → 计算结果 → Multiwfn 示例」提供[五组内置示例](https://gchenustc.github.io/MatHPC-Workbench/#zh/multiwfn)，含实际计算输出，可直接离线打开，无需另装程序。文件解析、结构匹配和可视化由工作台自行实现。参见[示例来源](THIRD_PARTY_NOTICES.md#example-data)。

Multiwfn 官方网站 [www.umsyar.com/multiwfn/](https://www.umsyar.com/multiwfn/)

使用 Multiwfn 生成科研结果时，请在论文正文引用以下两篇软件论文。具体分析方法的引用见软件包中的 *How to cite Multiwfn.pdf*。[Multiwfn 官方引用说明](https://www.umsyar.com/multiwfn/download.html)

1. Tian Lu and Feiwu Chen. “Multiwfn: A multifunctional wavefunction analyzer.” *Journal of Computational Chemistry*, **33**, 580–592 (2012). [DOI: 10.1002/jcc.22885](https://doi.org/10.1002/jcc.22885)
2. Tian Lu. “A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn.” *The Journal of Chemical Physics*, **161**, 082503 (2024). [DOI: 10.1063/5.0216272](https://doi.org/10.1063/5.0216272)

### VASP

感谢 VASP 开发团队提供 Vienna Ab initio Simulation Package 及其文档。MatHPC Workbench 读取 VASP 结构及计算输出，包括 VASP 5.4.4 的 OUTCAR。VASP 程序另行授权。[VASP 官网](https://vasp.at/) · [官方文档](https://vasp.at/documentation/) · [官方引用指南](https://vasp.at/learn/papers/)

- G. Kresse 和 J. Furthmüller，*Phys. Rev. B* **54**，11169–11186（1996）。[DOI](https://doi.org/10.1103/PhysRevB.54.11169)
- G. Kresse 和 J. Furthmüller，*Comput. Mater. Sci.* **6**，15–50（1996）。[DOI](https://doi.org/10.1016/0927-0256(96)00008-0)
- 使用 PAW 时，G. Kresse 和 D. Joubert，*Phys. Rev. B* **59**，1758–1775（1999）。[DOI](https://doi.org/10.1103/PhysRevB.59.1758)

### 电子结构与化学键

工作台独立实现了相关格式读取和本机计算。发表时请按实际使用的方法及生成数据的软件引用。

- 感谢 [VASPKIT](https://vaspkit.com/) 的[能带与态密度格式示例](https://vaspkit.com/tutorials.html)。V. Wang 等，*Comput. Phys. Commun.* **267**, 108033 (2021)。[论文](https://doi.org/10.1016/j.cpc.2021.108033)
- COHP 方法由 R. Dronskowski 和 P. E. Blöchl 于 1993 年提出。[原始论文](https://doi.org/10.1021/j100135a014)。使用 [LOBSTER](https://schmeling.ac.rwth-aachen.de/cohp/index.php?menuID=6) 结果时请参考 S. Maintz 等 2016 年的[论文](https://doi.org/10.1002/jcc.24300)。
- 感谢 [Wannier90](https://wannier.org/) 的[实空间哈密顿量与平移文件说明](https://wannier90.readthedocs.io/en/latest/user_guide/wannier90/files/)。G. Pizzi 等 2020 年的[论文](https://doi.org/10.1088/1361-648X/ab51ff)。

### Phonopy 与数值分析

感谢 [Phonopy](https://phonopy.github.io/phonopy/) 项目公开输出格式和[振动模态的相位与质量约定](https://phonopy.github.io/phonopy/setting-tags.html)。工作台也使用 Phonopy 生成独立验收数据。研究中使用其计算结果时，请参考[官方引用说明](https://phonopy.github.io/phonopy/citation.html)。 动力学矩阵与热力学的定义见[公式说明](https://phonopy.github.io/phonopy/formulation.html)。

- A. Togo, L. Chaput, T. Tadano, I. Tanaka. *J. Phys. Condens. Matter* **35**, 353001 (2023). [DOI 10.1088/1361-648X/acd831](https://doi.org/10.1088/1361-648X/acd831)
- A. Togo. *J. Phys. Soc. Jpn.* **92**, 012001 (2023). [DOI 10.7566/JPSJ.92.012001](https://doi.org/10.7566/JPSJ.92.012001)

振动表的读取参考 [VASP 有限差分说明](https://vasp.at/wiki/Phonons_from_finite_differences)和[质量修正位移示例](https://vasp.at/wiki/Improved_dimer_method)。方向有效质量参考 [effmass 对抛物线拟合的讨论](https://effmass.readthedocs.io/en/latest/Implementation.html)，工作台的局部二次拟合保留一次项。感谢 [ASE](https://docs.ase-lib.org/_modules/ase/eos.html)、[NumPy](https://numpy.org/) 和 [SciPy](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.minimize_scalar.html) 提供独立核对状态方程的数值工具。桌面端在本机计算，无需安装 Python。

### CP2K 与 Moyo

感谢 CP2K 开发团队。MatHPC Workbench 使用 CP2K 的输入参考构建参数目录，并按 CP2K 9.1 的实际输出验证分析流程。使用 CP2K 开展研究时，请同时查看输出中的 `REFERENCES`，引用实际所用方法的论文。[CP2K 官方网站 www.cp2k.org](https://www.cp2k.org/) · [官方引用指南](https://manual.cp2k.org/trunk/getting-started/foreword-and-faq.html)

1. T. D. Kühne et al. “CP2K: An electronic structure and molecular dynamics software package – Quickstep: Efficient and accurate electronic structure calculations.” *The Journal of Chemical Physics*, **152**, 194103 (2020). [DOI: 10.1063/5.0007045](https://doi.org/10.1063/5.0007045)
2. M. Iannuzzi et al. “The CP2K Program Package Made Simple.” *The Journal of Physical Chemistry B*, **130**, 1237–1310 (2026). [DOI: 10.1021/acs.jpcb.5c05851](https://doi.org/10.1021/acs.jpcb.5c05851)

感谢 Kohei Shinohara 和 Moyo 贡献者。结构工作台使用 Moyo 识别晶体对称性、标准化晶胞，以及取得替位掺杂的母晶胞对称操作。候选生成流程参考维护者的 `dope` 脚本及其中使用的 pymatgen `StructureMatcher`。 [Moyo 官方网站](https://spglib.github.io/moyo/) · [Moyo 官方引用说明](https://github.com/spglib/moyo#how-to-cite-moyo-and-its-interfaces) · [pymatgen 官方文档](https://pymatgen.org/pymatgen.core.html)

1. Kohei Shinohara. *moyo: A fast and robust crystal symmetry finder, written in Rust*. Figshare 软件条目 (2026). [DOI: 10.6084/m9.figshare.31081162.v1](https://doi.org/10.6084/m9.figshare.31081162.v1)

### LAMMPS

感谢 LAMMPS 开发者和贡献者。MatHPC Workbench 参照公开文档中的 thermo、dump 和 data 格式读取计算输出。 [LAMMPS 官方网站](https://www.lammps.org/) · [输出文档](https://docs.lammps.org/Howto_output.html) · [引用指南](https://www.lammps.org/about/citing/)

A. P. Thompson 等，*Computer Physics Communications* **271**, 108171 (2022)。 [DOI 10.1016/j.cpc.2021.108171](https://doi.org/10.1016/j.cpc.2021.108171)

### 其他开源组件与工具

感谢以下项目的维护者和贡献者提供桌面运行时、构建工具、SSH/SFTP、终端和 PDF 阅读功能。随附组件的版本和许可证见 [第三方组件说明](THIRD_PARTY_NOTICES.md)。

| 项目 | 用途 | 官方地址 |
| --- | --- | --- |
| Electron | Windows 桌面运行时 | [www.electronjs.org](https://www.electronjs.org/) |
| OpenJDK | Java 后端的运行与编译环境 | [openjdk.org](https://openjdk.org/) |
| Node.js | 构建和测试脚本 | [nodejs.org](https://nodejs.org/) |
| mwiede JSch | SSH/SFTP 连接 | [github.com/mwiede/jsch](https://github.com/mwiede/jsch) |
| Bouncy Castle | Java 加密算法支持 | [www.bouncycastle.org](https://www.bouncycastle.org/) |
| xterm.js 及 Fit 扩展 | 终端显示和尺寸适配 | [xtermjs.org](https://xtermjs.org/) |
| PDF.js | PDF 预览 | [mozilla.github.io/pdf.js](https://mozilla.github.io/pdf.js/) |
| Argos Translate | 离线生成英文词条初稿，桌面端使用随包词表 | [官方仓库](https://github.com/argosopentech/argos-translate) |

### LAMMPS 成键和元数据

结构工作台的「显示 → 成键」可优先读取文件键，也可切换为按距离推断。LAMMPS 默认显示键长，关闭后会记住偏好。确认的补充信息随后续帧沿用，重开相同文件版本时恢复。只有明确对应的同目录文件才会自动补充元数据，质量只用于提示元素候选。键表损坏时仍可查看几何结构。

### 科研工作流

- **作业诊断**：分开查看调度状态与日志中的实际进度，显示最后一步、时间、数据来源及告警依据。
- **续算预演**：对照日志步数和检查点证据，预览新目录和需重算区间，不会写入远端或提交作业。
- **跨算例可比性**：显示匹配分组和排除原因；证据不足的数据仍可查看，不默认合并。
- **本地 → 结构与轨迹 → 多段轨迹拼接**：预览 LAMMPS 文本轨迹接缝，查看断点和冲突后，将结果另存为新文件。
- **算例时间线 → 科研交接包**：预览匿名报告和校验清单，另存本地 ZIP；默认不复制连接信息或原始文件。

## 结构工作台和 VASP 本地工具

结构工作台支持吸附初始构型、双材料界面匹配和按元素与距离的原子配对。吸附预览是几何候选，不预测吸附能。界面导出前核对固定侧、应变、碰撞和周期边界；原子配对会报告歧义，不能据此认定原子身份。

在本地工具栏或工具搜索可打开 VASP 初始 NEB 路径和热修正。NEB 只导出检查过的线性插值 POSCAR，不设置计算参数或提交作业。热修正区分吸附态和理想气体，并保留虚频、排除频率的提示。不等价缺陷面板只准备空位和替位候选，不自动设置电荷态或计算形成能。

在「设置 → 关于」点「检查更新」可查看 GitHub 正式版信息，也可选择在启动时检查。从 2.x 切换到 0.1.2，请按[安装类型手动迁移](https://gchenustc.github.io/MatHPC-Workbench/#zh/upgrade)。对于支持原位更新的版本，请先保存编辑、等传输完成并关闭终端，再确认更新。软件会先校验对应版本的程序包，再替换程序文件。若没有可校验的程序包，请查看官方发布页。

## 功能目录与结构准备

侧栏顺序为「传输 → 功能 → 设置」。展开条目可以看用途和入口，再点击进入。需要先打开结构、连上服务器或选中算例的工具会说明前置条件。

- **结构工作台 → 编辑 → 建模配方**：在工作副本上按顺序重放切面、扩胞、固定和放置吸附物。切面可居中，也可置于晶胞底部、将真空放在上方；固定范围可选底层或中间，按层数、原子比例（向上取整）或原子个数选取。支持批量改变一个参数、逐个查看候选，以及另存配方或构型包。导入的 JSON 只包含参数，不运行代码。
- **结构工作台 → 编辑 → 显式水层与电解质**：在确认的薄膜上方按种子放置 H₂O，可选加入等量 Na⁺ 和 Cl⁻。检查层厚、留空、近接和名义密度。输出仅为未平衡的几何初态，不含力场或电荷参数。
- **结构工作台 → 导出 → 导出前体检**：按所选导出格式和选项核对当前结构，包括周期边界、近距离接触、晶胞、元素顺序和格式限制。可单独保存报告；体检不替代正式输入检查或试算。

## 新建结构、振型动画与算例衔接

- **本地 → 结构与轨迹 → 新建结构**：从空白晶胞或 Cu FCC、Fe BCC、NaCl 模板开始。可搜索全部 230 个空间群，选择适用的 Hall 设定与原点，再录入独立位点和三维预览。满占位结构可不保存、直接进入结构工作台，也可另存 CIF/POSCAR；部分占位只导出 CIF。
- **声子与动力学稳定性 → 振型动画**：选定含本征矢的 q 点和模态，保存一个示意周期的 GIF 或 WebM。虚频动画只显示位移方向，不代表实际振动周期。
- **多算例汇总 → 吸附能与位点排序**：选取匹配的裸表面、孤立气相分子与吸附态 VASP 算例。只在相同覆盖量的可比组内排序，并可导出每分子吸附能 DAT。
- **作业 → 详情 → 计算进度**：将调度剩余时限与独立日志估时并排显示。检查点候选不代表已证明能续算；不会自动取消或提交作业。
- **本地 → 计算输入与算例 → 算例产物交接**：核对 CONTCAR → 静态 POSCAR，或 SCF CHGCAR → DOS，确认后在本机另存带校验清单的 ZIP。不会改写原文件、复制到远端或提交作业。

## 结构数据库与后续计算

- **新建结构 → 从数据库导入**：按化学式或编号查 [COD 晶体数据库](https://www.crystallography.net/cod/)，先核对来源，再明确导入展开的 P1 编辑副本。遇到无序或位点数超限时可另存原始 CIF。
- **结构工作台 → 分析 → 结构 → 粉末 XRD**：从三维周期晶体模拟粉末谱、叠加本地两列实验数据，查看各峰的 hkl。适合对照峰位和候选相，不能替代精修或定相。
- **编辑 → 建模配方**：在 `[0,1)` 内指定或扫描切面偏移，对比终止层并检查层数、固定原子与真空位置。
- **本地或多算例汇总 → 自定义反应自由能图**：为 2–24 个反应态填写各态 G 或逐步 ΔG，可选 CHE 修正和 CO₂RR 模板，导出 DAT 或 SVG。不会推断缺失能量或动力学。
- **Slurm 作业详情 → 安全续算**：停止状态和原始目录核对通过的 VASP 作业，先核对检查点、文件清单和修改，再新建目录；提交固定脚本还须单独确认。原算例不改，其他调度器或程序仍只预演。
