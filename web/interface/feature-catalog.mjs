import {inputCapabilities,inputTaskGroups,inputTaskGroupFor} from './input-capabilities.mjs';
import {buildWorkspaceToolGroups,selectWorkspaceToolGroup} from './workspace-tool-groups.mjs';

// A local index, not a command interpreter. Only the shell owns navigation,
// native file dialogs and workspace state. Search never invokes a callback.
const pair=(zh,en)=>Object.freeze([zh,en]);
// The catalog and the one-shot chooser hint share the same bilingual guidance.
const before=(zh,en)=>pair('准备：'+zh,'Before you start: '+en);
const next=(zh,en)=>pair('下一步：'+zh,'Next: '+en);
const feature=(id,target,zh,en,stepZh,stepEn,aliases='',guide=null)=>Object.freeze({
    id,target,title:pair(zh,en),steps:pair(stepZh,stepEn),aliases,guide
});
const capabilityRows=inputCapabilities.map(item=>Object.freeze({
    ...feature(item.id,item.entryId?'structure':'inputsHub',...item.title,
        (item.entryId?'在计算输入中添加结构，打开完整生成器。':'在本地选择生成器并添加结构。')+item.steps[0],
        (item.entryId?'Add a structure in Calculation input, then open the full generator. ':'Choose a generator in Local and add a structure. ')+item.steps[1],
        item.terms,before(...item.requirements)),capability:item,
    ...(item.entryId?{inputEngine:item.entryId.split('-')[0]}:{})
}));
const group=(id,icon,zh,en,items)=>Object.freeze({id,icon,title:pair(zh,en),items:Object.freeze(items)});

// Keep one destination per engine. Keyword hits reveal controls only;
// no query (including restart/output names) becomes a setting or file path.

const engineAdditions=Object.freeze({
    'cp2k-input':[
        '电子结构 → 自旋与色散可选 D3 零阻尼或 BJ 阻尼（Quickstep PBE/BLYP，目标引擎需能读取 dftd3.dat 或所选参数文件）。GEO_OPT 或直接三维周期 CELL_OPT 的计算参数支持 BFGS 信赖半径及 LBFGS 历史长度。',
        'Electronic structure → Spin and dispersion offers zero or BJ damping for D3 (Quickstep PBE/BLYP; the target engine needs dftd3.dat or the selected parameter file). Calculation parameters for GEO_OPT or direct three-dimensional periodic CELL_OPT include BFGS trust radius and LBFGS history.',
        'DFTD3 DFTD3(BJ) D3 dispersion damping Becke-Johnson dftd3.dat 色散 阻尼 零阻尼 TRUST_RADIUS MAX_H_RANK BFGS LBFGS GEO_OPT CELL_OPT optimizer trust radius 信赖半径 历史长度 变胞'
    ],
    'vasp-input':[
        '电子模型中可设对称性和识别容差；任务中可选 Γ 点有限差分振动。IBRION=5 仅支持精确映射到笛卡尔轴的冻结，IBRION=6 要求全自由。适用 5.4.4 与生成器所列 6.x，无需插件。',
        'Set symmetry and recognition tolerance under Electronic model. Select Γ-point finite-difference vibrations under Task. IBRION=5 permits constraints exactly mappable to Cartesian axes; IBRION=6 requires all atoms free. Supported in 5.4.4 and the selected 6.x versions, with no additional plugin.',
        'ISYM SYMPREC 对称性 识别 容差 AFM IBRION NFREE POTIM Γ 声子 有限差分 冻结 symmetry recognition tolerance phonon finite difference vibration'
    ],
    'lammps-input':[
        '力场可设异类 LJ 对覆盖（至少两个导出类型）；动力学开启 dump 后可用分数坐标轨迹。以 22Jul2025 Update 4 为参考。目标版本为 30Sep2026 或更新时，主算和续算日志记录单位制与维数，轨迹首帧标明单位制。基础文本轨迹不需新插件；PPPM 仍需 KSPACE、三维周期及电中性。',
        'Force field offers unlike-pair LJ overrides (at least two exported types). Dynamics with dump enabled can output fractional coordinates. Reference: 22Jul2025 Update 4. For targets dated 30Sep2026 or later, initial and restart logs record units and dimensions. The first dump frame identifies the unit style. Basic text dumps need no additional plugin; PPPM still needs KSPACE, 3D periodicity and charge neutrality.',
        '异类对 交叉系数 覆盖 pair_coeff I J unlike-pair cross coefficient 分数坐标 盒内坐标 斜盒 xs ys zs fractional coordinates scaled dump 30Sep2026 info system read_restart 单位制'
    ]
});
const wb09Inputs=Object.freeze({
    'cp2k-input':[
        '输出 → 实空间分析 CUBE：可分别生成带符号的最高占据/最低未占据轨道振幅网格及 0–1 电子局域函数 ELF。限 9.1 Quickstep/GPW Γ 点无展宽单点；轨道需要对角化及足够空带，ELF 支持 OT 或对角化。不是电子密度、键级或键强。',
        'Output → Real-space analysis CUBEs: individually request signed occupied/unoccupied frontier orbital amplitudes or the dimensionless 0–1 electron localization function (ELF). Uses a 9.1 Quickstep/GPW Γ-point single point without smearing; orbitals require diagonalization and enough unoccupied bands, ELF supports OT or diagonalization. Not density, bond order or bond strength.',
        '前线轨道 最高占据 最低未占据 电子局域函数 实空间 MO_CUBES ELF_CUBE frontier HOMO LUMO electron localization function real-space CUBE'
    ],
    'vasp-input':[
        '静态自洽 → 电荷与光谱：按能带输出 PARCHG 需自备匹配源结构、k 网格及参数的收敛 WAVECAR，可分能带写出；不读取或打包 WAVECAR。DFPT 静态介电和 Born 有效电荷面向已确认有带隙的非磁性体相半局域体系，结果见 OUTCAR，不是频率谱。适用 5.4.4 及所列 6.x，无需插件。',
        'Static SCF → Charge and spectra: band-decomposed PARCHG can be split by band and requires a converged WAVECAR matching the structure, k mesh and settings; it is not read or bundled. Static dielectric and Born-charge DFPT targets a verified gapped, nonmagnetic bulk semilocal system and reports in OUTCAR, not as a frequency spectrum. Uses 5.4.4 and the listed 6.x targets, without an extra plugin.',
        '能带分波电荷 分能带 电荷分解 静态介电 有效电荷 LPARD PARCHG IBAND LSEPB WAVECAR LEPSILON LRPA DFPT Born band-decomposed partial charge dielectric'
    ],
    'lammps-input':[
        '切换 NVE/NVT/NPT → 计算与输出：新增运行时 MSD（周期镜像展开、单参考点，可去质心漂移）和独立采样 VACF（速度自相关及积分单位，不自动认作扩散系数）。续段有独立文件和新时间原点，不拼接。22Jul2025 Update 4 基础命令，无附加包；与轨迹后处理不同。',
        'Switch to NVE/NVT/NPT → Run & output: runtime MSD uses image unwrapping and one reference with optional center-of-mass drift removal; independently sample VACF and review integral units without treating the integral as a diffusion coefficient. Restarts have separate files and a new time origin. Basic commands in 22Jul2025 Update 4, no extra package; distinct from trajectory postprocessing.',
        '运行时 MSD 均方位移 质心漂移 VACF 速度自相关 mean squared displacement velocity autocorrelation diffusion runtime time origin'
    ]
});
const snapshotInfo=pair(
    '在生成预览中固定 A/B 快照。两份有效快照可直接比较 A → B，不读当前设置；文本差异行可展开查看左右原文行号及前后最多两行。每个文件最多 40,000 行，单行最多 65,536 字符。比较不写文件；关闭生成器即清除。',
    'Pin A/B snapshots in the preview. Compare two valid snapshots directly as A → B without reading current settings. Expand changed lines to show source line numbers and up to two surrounding lines on each side, for files of up to 40,000 lines and 65,536 characters per line. Comparison does not write files; snapshots clear on close.');
const calculationInput=(
    id,zh,en,shortZh,shortEn,stepZh,stepEn,aliases,readyZh,readyEn
)=>Object.freeze({
    ...feature(id,'structure',zh,en,
        '本地 → 计算输入与算例 → '+id.split('-')[0].toUpperCase()+'。先设参数并导出控制文件，或添加结构后用内置通用势核对能量与力。也可从结构工作台的「导出 → 计算输入」打开完整生成器。'+stepZh+' '+engineAdditions[id][0]+' '+wb09Inputs[id][0]+' '+snapshotInfo[0],
        'Local → Calculation inputs & cases → '+id.split('-')[0].toUpperCase()+'. Set parameters and export control files or add a structure to check energy and forces with the built-in potentials. In the structure workbench, use Export → Calculation input for the full generator. '+stepEn+' '+engineAdditions[id][1]+' '+wb09Inputs[id][1]+' '+snapshotInfo[1],
        '计算输入 输入生成 无结构 先设参数 控制文件 通用势 结构预检 energy forces controls without structure 教学 参数 预览快照 输入快照 快照对比 逐行差异 逐文件比较 基准 对照 A/B 差异筛选 查找 行 文件 差异行上下文 核对原文 比较 A → B calculation input generator lessons preview snapshot pin compare diff filter find baseline changed-line context original line number '+aliases+' '+engineAdditions[id][2]+' '+wb09Inputs[id][2],
        before(readyZh,readyEn)),
    inputEngine:id.split('-')[0],
    pickerHint:pair(shortZh,shortEn)
});
export const calculationInputFeatures=Object.freeze([
    calculationInput('cp2k-input','生成与比较 CP2K 输入','Build and compare CP2K inputs',
        '先导出 INP · 结构稍后添加 · MGRID、SCF','Export INP first · Optional structure · MGRID, SCF',
        '以 9.1 为参考，设置基组、赝势、多层网格和 QS 精度。核对 OT 或对角化混合、外层 SCF 和 NVT 恒温链，查看教学与 INP。打开「输入实验室」追踪原文、预检、试算或设计收敛与动力学对照。',
        'For 9.1, set basis sets, potentials, grid levels and QS accuracy. Review OT or diagonalization mixing, outer SCF, the NVT thermostat chain, lessons and INP. Open Input lab for source tracing, preflight, trials and convergence or dynamics studies.',
        '输入实验室 input lab INP KIND ADMM cutoff PBE0 HSE06 截断能 9.1 MGRID NGRIDS PROGRESSION_FACTOR 多重网格 网格层数 进比 multigrid grid levels progression '+
        'QS EPS_DEFAULT EPS_PGF_ORB EPS_GVG_RSPACE 积分筛选 精度 integral screening OT MINIMIZER LINESEARCH CG DIIS 最小化 线搜索 line search '+
        'PRECONDITIONER ENERGY_GAP 预条件器 能隙 preconditioner energy gap OUTER_SCF EPS_SCF MAX_SCF 外层自洽 双层收敛 outer SCF '+
        'DIAGONALIZATION MIXING PULAY_MIXING NPULAY PULAY_ALPHA PULAY_BETA BROYDEN_MIXING NBROYDEN 对角化 混合 NVT NOSE Nosé Hoover MTS TIMECON 恒温链 chain thermostat',
        '无结构时，运行前需补 subsystem.inc。匹配基组与赝势，按体系检查网格收敛；OT 和对角化的设置不同。',
        'With no structure, supply subsystem.inc before running. Match basis sets and potentials and converge the grid. OT and diagonalization use different settings.'),
    calculationInput('vasp-input','生成 VASP 输入','Generate VASP inputs',
        '先导出 INCAR 和 KPOINTS · 结构稍后添加 · DFT+U','Export INCAR and KPOINTS first · Optional structure · DFT+U',
        '默认目标 5.4.4。配置 DFT+U、薄层偶极修正、电子续算或光学输出，核对 INCAR、KPOINTS、POSCAR、POTCAR.spec 和教学。ZIP 不含真实 POTCAR。',
        'Default target: 5.4.4. Configure DFT+U, slab dipole correction, restart or optics. Review INCAR, KPOINTS, POSCAR, POTCAR.spec and lessons. The ZIP excludes licensed POTCAR data.',
        '5.4.4 INCAR KPOINTS POSCAR POTCAR.spec 自洽 优化 弛豫 k点 密度 gamma SCF DOS NVT NVE '+
        'DFT+U DFT U Dudarev Hubbard Ueff LDAU LDAUTYPE LDAUL LDAUU LDAUJ LMAXMIX 元素顺序 在位相互作用 '+
        'LDIPOL IDIPOL DIPOL 真空层 偶极修正 薄层 slab dipole correction LOCPOT LVTOT LVHAR 总势 静电势 total electrostatic potential '+
        'LAECHG AECCAR Bader 全电子密度 all electron density ELF LELF ELFCAR NPAR 电子局域函数 electron localization '+
        'LOPTICS NEDOS CSHIFT NBANDS 光学 光谱 独立粒子 optical spectrum optics ISTART ICHARG WAVECAR CHGCAR 电子续算 restart',
        '无结构时，运行前需补 POSCAR。核对元素顺序、周期或真空，并从自己的授权势库补齐 POTCAR。',
        'With no structure, supply POSCAR before running. Verify species order and periodicity or vacuum spacing, and supply POTCAR from your licensed library.'),
    calculationInput('lammps-input','生成 LAMMPS 输入','Generate LAMMPS input',
        '先导出 LJ 脚本 · 结构稍后添加 · 单位提示与组合模拟','Export an LJ script first · Optional structure · Unit hints and workflows',
        '选择单项计算，或用「组合模拟」从 15 套预设起步。可编排 1–12 段，调整顺序、复制、预览修正并撤销。采样和驱动冲突时，可按建议拆出独立 NVE 段。支持退火、控温控压、扩散、单轴与循环加载、剪切、SLLOD、冷热源、热流与压力自相关、反向输运。可选固定层、分组恒力与弹簧、电场、反射墙、压头、SHAKE、去动量、MC 类型交换、分层统计、局域结构和分块均值。可选 Morse、Buckingham、EAM、MEAM、Tersoff、SW、AIREBO、ReaxFF、DeepMD 或多体势与 LJ 混合。粘贴 lmp -help 检查编译能力。逐文件预览脚本、结构 data、清单和段间续算入口，在本机导出 ZIP 或复用阶段配方。',
        'Use Single job or start a Workflow from 15 presets. Arrange 1–12 stages, duplicate, review corrections and undo. Where appropriate, move conflicting samples into a separate NVE stage. Combine annealing, temperature and pressure control, diffusion, axial or cyclic loading, shear, SLLOD, reservoirs, heat flux and pressure autocorrelations, and reverse transport. Add clamps, group forces, springs, electric fields, walls, indentation, SHAKE, momentum removal, MC swaps, profiles, local structure and block means. Choose Morse, Buckingham, EAM, MEAM, Tersoff, SW, AIREBO, ReaxFF, DeepMD or a many-body/LJ hybrid. Paste lmp -help to check the build. Preview scripts, structure data, checklist and stage resumes. Export a local ZIP or reuse a recipe.',
        '组合模拟 多阶段 多模块 流程 预设 配方 纠错 修复 冲突 检查 冲突修正 拆分 独立采样 NVE 分组 固定层 拉伸 循环 应力应变 剪切 压入 退火 热导率 黏度 粘度 反向输运 混合势 电场 压头 重启点 分块均值 配位数 中心对称 '+
        'workflow multi-stage recipe conflict corrections repair anneal hybrid EAM MEAM Morse Buckingham Tersoff Stillinger Weber AIREBO ReaxFF QEq DeepMD plugin lmp -help restart checkpoint '+
        'SLLOD shear deformation tension cyclic thermal/conductivity viscosity RNEMD reverse transport Green Kubo atom/swap MC indent spring addforce wall/reflect efield shake centro/atom coord/atom NPH nve/limit '+
        'in.lammps in.workbench structure.data read_data read_restart pair_style 势函数 分子动力学 force field package '+
        '单位制 量纲 约化单位 压力 时间步 单位换算 单位提示 通用势试算 metal real lj bar atm GPa eV kcal/mol Å/ps Å/fs units reduced pressure timestep '+
        '22Jul2025 LJ Lennard Jones epsilon sigma pair_modify mix 类型混合 混合规则 mixing rules PPPM KSPACE kspace_style lj/cut/coul/long 长程库仑 电荷 long range Coulomb charge '+
        'neighbor neigh_modify skin every delay 邻居表 重建 邻居列表 rebuild min_style min_modify dmax 限步 最小化 弛豫 minimization '+
        'NVE fix Langevin 热浴 thermostat NPT 压力坡道 各向异性 pressure ramp anisotropic compute RDF 径向分布函数 采样 radial distribution sampling ave/time rdf.dat',
        '无结构时，运行前需补 structure.data。metal 使用 ps 和 bar，real 使用 fs 和 atm。压力栏显示 GPa 参考值，切换单位制不自动换算。核对类型、边界与势参数，自备所需势文件。生成器不启动计算。',
        'With no structure, supply structure.data before running. Use ps and bar for metal, fs and atm for real. Pressure fields show a GPa equivalent. Switching does not convert values. Check types, boundaries and parameters. Supply any required potential files. This does not run LAMMPS.')
]);

export const featureGroups=Object.freeze([
    group('start','home','常用入口','Essentials',[
        feature('overview','home','概览与最近访问','Overview and recent items',
            '关注的作业显示上次核实时间；失联、无权限或未找到时，旧记录不代表已完成。可调整收藏、算例与下载的顺序。',
            'Watched jobs show the last verification time. A stale entry after a disconnect, denied access or a missing record does not mean completion. Reorder favorites, cases and downloads.','首页 dashboard 收藏 历史'),
        feature('local','local','本地工作区','Local workspace',
            '四类卡片下方是常用操作。点标题打开全部工具。打开文件后，分类按钮仍在列表上方。按 Ctrl+K 可搜索工具。',
            'Use the shortcuts on each card or select a heading for all tools. The same categories stay above the file list. Search with Ctrl+K.','离线 快速前往 offline search'),
        feature('new-structure','newStructure','新建结构','New structure',
            '在概览或本地点击「新建结构」。可搜索全部 230 个空间群，选择 530 种 Hall 设定中的适用项，录入独立位点并预览，再另存 CIF 或 POSCAR。',
            'Select New structure in Overview or Local. Search all 230 space groups, set the intended Hall choice, enter independent sites and preview before saving CIF or POSCAR.','VESTA Hall 230 530 设置 原点 新建 晶体 晶胞 crystal cell fraction site template',
            next('满占位结构可点「在工作台打开」继续编辑；部分或混合占位只能另存 CIF。',
                'Choose Open in workbench for fully occupied structures. For partial or mixed sites, save a CIF instead.')),
        feature('cod-import','cod','从 COD 导入结构','Import structures from COD',
            '新建结构 → 从数据库导入：按化学式或 COD 编号搜索，核对来源与晶胞后导入可编辑副本。',
            'New structure → Import from database: search by formula or COD ID and review the cell and source before creating an editable copy.','Crystallography Open Database CIF database 晶体 数据库 搜索 导入',
            before('用区分大小写的化学式（如 TiO2）或 7 位 COD 编号。导入的是展开到 P1 的满占位副本。',
                'Use a case-sensitive formula such as TiO2 or a seven-digit COD ID. Import creates a fully occupied P1 copy.')),
        feature('structure','structureHub','结构与轨迹','Structures and trajectories',
            '本地 → 结构与轨迹。新建或打开结构，也可拼接轨迹、生成 NEB 初始路径。',
            'Local → Structures and trajectories. Create or open a structure, stitch trajectories or build an initial NEB path.','工作台 三维 3D 可视化 POSCAR CIF 打开 新建'),
        feature('wb11-result-audit','wb11ResultAudit','从输入核对结果','Check results against input',
            '本地 → 计算结果。先选预览另存的运行清单，再选择本地输出。识别格式不等于证实同源。','Local → Calculation results. Choose the separate run receipt, then select local outputs. Recognized format does not establish provenance.','运行清单 结果核对 result receipt manifest'),
        feature('wb11-case-batch','wb11CaseBatch','跨目录批量对照结果','Compare output across directories',
            '本地 → 计算结果。逐个添加本地目录，只对照证据、设置和单位一致的报告量。','Local → Calculation results. Add local directories one at a time. Compare only compatible settings, units and reported measurements.','批量 多目录 能量 力 耗时 batch compare wall time'),
        feature('results-tools','resultsHub','计算结果','Calculation results',
            '本地 → 计算结果 → 打开输出。打开 VASP、CP2K 或 LAMMPS 输出，查看结果并定位原文。也可汇总多个算例，或从振动频率计算 VASP 热修正。',
            'Local → Calculation results → Open output. Open VASP, CP2K or LAMMPS outputs to review results and locate source lines. Also compare cases or calculate VASP thermal corrections from frequencies.','结果工具 打开输出 results tools output'),
        feature('inputs-tools','inputsHub','计算输入与算例','Calculation inputs & cases',
            '本地 → 计算输入与算例。生成 CP2K、VASP 或 LAMMPS 输入，按需比较 A → B 快照和差异上下文；也可编辑 CP2K 输入、查看算例目录或验收交接 ZIP。',
            'Local → Calculation inputs & cases. Generate CP2K, VASP or LAMMPS inputs and compare A → B snapshots or changed-line context. Edit CP2K inputs, browse a case folder or verify a handoff ZIP.','输入工具 输入与配套文件 编辑 输入文件 input tools inputs and supporting files'),
        feature('plots-tools','plotsHub','科研绘图','Plot studio',
            '本地 → 科研绘图。导入数据表、打开图包或绘制自定义反应自由能图。',
            'Local → Plot studio. Import a table, reopen a plot package or draw a custom reaction free-energy diagram.','绘图工具 导入数据表 打开图包 plot tools'),
        feature('feature-favorites','catalogFavorites','功能收藏','Feature favorites',
            '功能 → 收藏。用卡片旁的星标添加或移除功能，再从收藏定位原入口。收藏与远程连接收藏分开。',
            'Features → Favorites. Use the star beside a card to add or remove it, then find its original entry in Favorites. Separate from remote favorites.','星标 常用 功能收藏 favorite bookmark pin'),
        feature('feature-filters','catalogFilters','按入口和使用条件筛选','Filter by route and access',
            '功能 → 入口和当前条件：按结构、文件、算例目录、分析工具或服务器筛选。展开可核对真实入口；无匹配时可复位。',
            'Features → Route and access: filter by structure, files, folders, analysis tools or servers. Expand to review the actual entry; reset if nothing matches.','入口 使用条件 无匹配 前置 Navigator route access availability'),
        feature('feature-comparison','catalogCompare','功能并排对照','Compare feature entries',
            '功能 → 功能并排对照：选 2–3 项，可跨分类、搜索保留。对照用途、条件和路径；选中不会执行，只有点实际入口才进入。',
            'Features → Compare feature entries. Select 2–3 entries across categories and searches. Compare their purpose, requirements and routes. Selection never runs a tool; use the explicit entry button.','工具区别 功能并排 比较 选项 parallel comparison compare features'),
        feature('feature-views','catalogViews','命名筛选视图','Named filter views',
            '功能 → 筛选视图：按名称保存、应用或删除类别、入口方式、使用条件和仅收藏组合。不会保存搜索词或文件；本地存储不可用时仅本次打开有效。',
            'Features → Filter views. Name, apply or delete combinations of category, route, access and favorites-only. Search text and files are never saved. When local storage is unavailable, views last only while this page stays open.','存储 预设 常用筛选 记住筛选 local named saved preset view filters'),
        feature('folder','folder','算例目录与配套文件','Case folder and related files',
            '打开整个算例目录，让输入文件、输出日志和轨迹能一起使用。可在列表右侧切换打开方式。',
            'Open a folder to use inputs, output logs and trajectories together. Change how each file opens in the list.','目录 文件夹 多选 case folder',
            next('想比较多个任务时，选它们共同的父目录，再打开「多算例汇总」。',
                'To compare runs, select their common parent folder, then open Case summary.')),
        feature('add-server','addServer','添加 SSH 服务器','Add an SSH server',
            '在「设置 → 添加服务器」填写地址、端口和用户名，选择密码或密钥登录。需要校园网络时先连接 VPN。',
            'In Settings → Add server, enter host, port and username. Choose password or key authentication. Connect to campus VPN if required.','超算 登录 连接 配置 ssh key password'),
        feature('remote','files','远程文件与收藏','Remote files and favorites',
            '选择服务器和目录。用 Ctrl+F 筛选，收藏常用目录。同一会话返回时恢复位置和未变项目的勾选；点「只看已选」核对筛选外的项目。超过 20,000 项只筛选已加载部分。输入名称后点「扩大名称搜索」重扫本目录（上限 100,000 项，显示 200 个匹配）。',
            'Choose a server and folder. Filter with Ctrl+F or add a favorite. Return in the same session to restore your position and unchanged selections. Use Show selected only to review hidden selections. Above 20,000 entries the filter covers only loaded names. Enter a name and choose Search more names to rescan this folder (up to 100,000 entries and 200 results).','SFTP SSH 查找 目录 传输 server'),
        feature('queue','jobs','作业队列与历史','Queue and job history',
            '在「作业」选择服务器和 Slurm 或 PBS，查询当前与历史作业，查看排队原因和资源分配。当前 Slurm 记录过期时，只显示同账号唯一匹配的已结束历史记录；历史详情不可取消或重启。',
            'In Jobs, select a server and Slurm or PBS. Query current or past jobs and inspect pending reasons and resource allocations. If live Slurm data expire, only a unique completed accounting record for the same user is shown. History is read-only.','超算 排队 状态 查询 运行 scheduler'),
        feature('terminal','terminal','SSH 终端','SSH terminal',
            '打开终端可能连接到当前服务器或恢复已有会话。先核对服务器和目录，再输入命令。',
            'Opening Terminal may connect to the selected server or resume a session. Check the server and path before entering commands.','远程 命令行 shell')
    ]),
    group('model','cube','结构建模','Modeling',[
        feature('recipes','structure','建模配方','Modeling recipes',
            '编辑 → 建模配方：组合切面、真空、扩胞、固定和吸附。点「核对源结构」检查差异，确认无误后才选「确认改用当前结构」。可扫描切面偏移、对比体检、单独重试。ZIP 含 recipe.json 与各组记录。',
            'Edit → Modeling recipes: combine cuts, vacuum, replication, constraints and adsorption. Use Check source before choosing Confirm current source. Sweep cut offsets, compare preflight results and retry individual variants. The ZIP includes recipe.json and per-variant results.','脚本 批量建模 切面偏移 终止层 底部 中间 固定 比例 原子数 slab matrix CO CHO placement middle percent termination cut offset 核对源结构 换源 指纹 差异 source mismatch fingerprint rebind',
            before('先复制到工作副本。复用之前的步骤时，展开「导入或编辑配方 JSON」。',
                'Create a working copy. To reuse previous steps, expand Import or edit recipe JSON.')),
        feature('water','structure','显式水层与电解质','Explicit water and electrolyte',
            '编辑 → 显式水层与电解质：确认平面 slab 中性后，手填数量或展开「按目标反算」输入名义密度和 NaCl 浓度。「采用此方案」只回填数量，须手动生成并预览。+c 侧初态未赋电荷或平衡。',
            'Edit → Explicit water and electrolyte: verify a neutral, planar slab. Enter counts or use Find counts from targets with nominal density and NaCl concentration. Choose “Use counts” to fill in the form, then generate and preview the initial geometry. No charges or equilibration are applied.','溶剂 盐 水分子 界面 液层 H2O solvation electrolyte 反算 目标名义密度 浓度 NaCl mol/L target density concentration estimate'),
        feature('preflight','structure','导出前体检','Export preflight',
            '导出 → 导出前体检：定位短接触，核对晶胞、周期边界、约束与 POSCAR / POTCAR.spec 元素顺序。',
            'Export → Export preflight: locate close contacts and check cell, periodicity, constraints and POSCAR / POTCAR.spec element order.','检查 结构健康 体检 检测 原子重叠 真空 validation',
            next('点检测结果中的原子编号定位原子。这里使用当前结构行号，不是导出后重排的序号。',
                'Select an atom number to locate it. Numbers refer to the current structure, not the reordered export.')),
        feature('surface','structure','晶面建模与矩阵超胞','Surfaces and matrix supercells',
            '编辑 → 晶面建模：输入米勒指数，选择终止层并添加真空；也可用矩阵建立非对角超胞。',
            'Edit → Surface modeling: enter Miller indices, choose a termination and add vacuum, or use a matrix for a non-diagonal supercell.','切面 切割 晶面 slab hkl 扩胞'),
        feature('adsorption','structure','吸附构型生成','Adsorption configurations',
            '编辑 → 吸附构型：在表面结构上选择候选位点，调整分子取向和高度，检查构型再导出。无冲突的 CO/CHO 候选可「带入建模配方」；先重放核对支撑原子，再导出。',
            'Edit → Adsorption: choose candidate sites on a surface, adjust molecular orientation and height, then inspect the structures before export. Send the current conflict-free CO/CHO candidate to a modeling recipe. Replay to verify its supporting sites before exporting.','位点 顶位 桥位 空位 atop bridge hollow CO CHO slab'),
        feature('interface','structure','双材料界面匹配','Interface matching',
            '编辑 → 界面匹配：导入第二个表面，对比候选面内超胞的失配、应变与原子数。',
            'Edit → Interface matching: load a second surface and compare mismatch, strain and atom counts for in-plane supercells.','异质结 外延 epitaxy heterostructure',
            before('用工作副本作为下层 A，再为上层 B 选择本机的 POSCAR 或 CONTCAR。',
                'Use the editable copy as the lower slab A. Select a local POSCAR or CONTCAR for the upper slab B.')),
        feature('defects','structure','对称不等价缺陷','Symmetry-distinct defects',
            '编辑 → 缺陷枚举：用周期晶体识别不等价位点，逐类检查空位或替位构型。',
            'Edit → Defect enumeration: find inequivalent sites in a periodic crystal and inspect a vacancy or substitution for each class.','缺陷枚举 vacancy substitution'),
        feature('doping','structure','替位掺杂','Substitutional doping',
            '编辑 → 替位掺杂：手动替换选中的原子，或生成多种掺杂分布并批量导出。',
            'Edit → Doping: replace selected atoms or generate and export multiple substitution patterns.','掺杂 置换 dopant'),
        feature('atoms','structure','原子表、选择与约束','Atoms, selection and constraints',
            '原子表和画布共用当前选择。展开「原子选择集与属性着色」按条件选择原子、保存选择集或按属性着色。进入「编辑」调整坐标、类型或固定方向。原始轨迹须先复制为工作副本；选择原子后可用「选区刚体」整体平移，或绕两点定义的轴转动。',
            'The atom table and viewport share a selection. Expand Atom sets and property coloring to select by condition, save a set or color by property. Use Edit for coordinates, types and constraints. Copy an original trajectory frame first; select atoms and use Rigid selection to translate them as a unit or rotate around an axis defined by two points.','刚体 平移 绕轴 旋转 rigid translate rotate 固定原子 选择集 条件筛选 属性着色 坐标 直接坐标 笛卡尔 分数 selective dynamics selection criteria property coloring'),
        feature('symmetry','structure','空间群与标准晶胞','Space groups and standard cells',
            '在结构工作台按 Ctrl+K 搜索「空间群」，识别晶体对称性，预览原胞或常规胞。',
            'Press Ctrl+K in the workbench and search for “space group”. Inspect symmetry and preview primitive or conventional cells.','对称 识别 primitive conventional symmetry',
            before('使用三维周期晶胞。若结构略有畸变，可改变容差，比较识别结果。',
                'Use a 3D periodic cell. For slight distortions, compare results at different tolerances.')),
        feature('measure','structure','距离、夹角与二面角','Distances, angles and dihedrals',
            '用 Ctrl+K 查找「距离」，按顺序选取原子。需要邻居列表或配位多面体时查找「配位分析」。',
            'Search for “distance” with Ctrl+K and select atoms in order. Use coordination analysis to inspect neighbors and polyhedra.','测量 键长 键角 配位 近邻 measurement'),
        feature('appearance','structure','原子序号、材质、成键与周期镜像','Atom indices, materials, bonds and periodic images',
            '显示 → 原子 → 显示原子序号：选「总序号」或「元素内序号」，后者可指定编号元素。每幅最多显示 300 个序号，不改原子 ID。「手动着色」为选中原子指定颜色；「真空压缩」只改变视图和静态出图；在「样式预设」保存或应用基础或体系样式。',
            'Display → Atom → Atom numbers: choose Overall index or Index within element. For the latter, pick an element to label. Up to 300 labels appear without changing atom IDs. Use Manual colors for selected atoms. Vacuum compression affects only the view and static images. Save or apply base and system styles under Style presets.','样式预设 style presets LAMMPS 渲染 键外观 颜色 手动着色 真空压缩 真空层 成键截断 约束圈 阴影 单胞 boundaries lighting manual colors vacuum compression slab bond cutoffs 原子序号 总序号 元素内序号 原子编号 按元素 标签 atom indices atom numbers atom numbering global index overall index index within element element labels'),
        feature('energy-calculator','structure','能量与力计算器','Energy & force calculator',
            '分析 → 结构 → 能量与力计算器。也可在计算输入中添加结构后点「通用势试算」。核对元素和周期方向，使用内置势计算单点能、原子力或扫描体积，比较内压与静态焓。',
            'Analysis → Structure → Energy & force calculator. Or add a structure in Calculation input and choose Check potential. Check elements and periodic axes. Run a single point or scan volumes to compare pressure and static enthalpy.',
            '离线 单点 高压 焓 体积 应力 通用势 小模型 能量和力 NEP89 MatterSim calculator pressure stress potential enthalpy volume scan offline'),
        feature('recovery','structure','编辑恢复与结构差异','Recover edits and compare changes',
            '用 Ctrl+K 查找「会话与编辑恢复」，选择恢复点。导出前打开「结构差异报告」核对原子、约束与晶胞。',
            'Press Ctrl+K for sessions and recovery. Choose a restore point, then review Structure changes for atoms, constraints and the cell.','工作副本 自动保存 会话 差异报告 session restore'),
        feature('export','structure','结构转换与多帧导出','Structure conversion and frame export',
            '导出 → 当前帧：选择结构格式并核对属性和精度。轨迹可按帧或步号范围批量导出；在「任务进度」查看本结构的分析和导出进度。',
            'Export → Current frame: select a structure format and check properties and precision. Export trajectory ranges by frame or step. See Task progress for analysis and export jobs for this structure.','任务进度 task progress 格式转换 导出 POSCAR XYZ CIF PDB LAMMPS')
    ]),
    group('trajectory','pulse','轨迹与动力学','Trajectories and MD',[
        feature('stitch','stitch','多段轨迹拼接','Stitch trajectories',
            '本地 → 结构与轨迹 → 多段轨迹拼接。按顺序添加 LAMMPS 文本 dump，检查交界处的步号和重复帧，确认后另存。冲突时定位两段、核对原始行与差异，可另存 JSON 报告但不能保存轨迹。',
            'Local → Structures and trajectories → Stitch trajectories. Add LAMMPS text dumps in order. Review step numbers and duplicate frames at each seam before saving a copy. On conflict, inspect both source segments and rows. Save a JSON report instead of a trajectory.','合并 拼接 续跑 merge join',
            before('每段都要有唯一的正整数原子 ID，且各段的原子列名和列顺序相同。',
                'Use unique positive integer atom IDs in each segment and keep column names and order identical.')),
        feature('compare','trajectory','结构与轨迹对比','Compare structures or trajectories',
            '在结构工作台用 Ctrl+K 查找「结构对比」，加载另一份结构。核对原子配对后并排或叠加查看位移。',
            'Search for “compare” with Ctrl+K in the workbench. Load a second structure, check atom correspondence and compare side by side or overlaid.','原子映射 位移 RMS mapping reordered'),
        feature('events','trajectory','轨迹事件与迁移路径','Trajectory events and migration paths',
            '分析 → 轨迹事件与局部几何：跟踪距离、键角和配位。时间重复时先选重启段，再点曲线定位原始帧。当前段可导出 DAT；迁移路径按原子 ID 追踪。',
            'In Analysis, track distances, angles and coordination. For repeated times, select a restart segment and click the plot to locate the original frame. Export that segment as DAT. Migration paths follow atom IDs.','质子转移 断键 迁移 路径 motion proton trajectory XDATCAR'),
        feature('network','trajectory','结构网络与演化','Structure networks and evolution',
            '分析 → 结构网络与演化：设置截断距离后检查分子、团簇和环。扫描轨迹查看成断键及寿命。',
            'Analysis → Structure networks and evolution: set bond cutoffs, inspect molecules, clusters and rings, or scan frames for bond changes and lifetimes.','分子识别 拓扑 成键 断键 团簇 环 ring bond lifetime'),
        feature('rdf','trajectory','RDF、配位与氢键','RDF, coordination and hydrogen bonds',
            '分析 → 相互作用：按元素对计算径向分布与配位数，或设置距离和角度阈值统计氢键。',
            'Analysis → Interactions: compute radial distribution and coordination by element pair, or set distance and angle cutoffs for hydrogen bonds.','径向分布函数 H-bond 氢键分析'),
        feature('solvent-shell','trajectory','溶剂壳层交换与驻留','Solvent shell exchange and residence',
            '结构工作台 → 分析 → 溶剂壳层交换与驻留：选择中心和邻居，设置内外距离及帧范围，比较进入、离开与驻留。只判断几何交换，不判定化学反应。',
            'Workbench → Analysis → Solvent shell exchange and residence: choose centers and neighbors, set inner and outer distances and a frame range, then review entries, exits and residence. This measures geometric exchange, not reactions.',
            '溶剂 水合壳 交换 驻留 停留时间 内外阈值 solvent shell hydration exchange residence',
            before('使用已索引且至少两帧的原始轨迹，核对邻居映射和时间单位。',
                'Use an indexed source trajectory with at least two frames. Check neighbor mapping and time units.')),
        feature('msd','trajectory','MSD 与扩散系数','MSD and diffusion',
            '分析 → MSD：核对原子、帧范围和时间步长。点「逐条推荐并拟合」，核对每条曲线的区间、斜率和不适合拟合的原因。',
            'Analysis → MSD: check atoms, frame range and time step. Request a fit for each curve, then review the interval, slope and reasons for any skipped fits.','均方位移 diffusion coefficient',
            before('至少选两帧。没有原子 ID 时，先核对各帧的原子顺序；多时间起点平均需要等间隔轨迹。',
                'Select at least two frames. If IDs are absent, verify atom order. Multiple time origins require equal spacing.')),
        feature('strain','trajectory','局部晶型与应变','Local order and strain',
            '分析 → 结构 → 局部晶型与应变：设置近邻截断，选择参考帧，用颜色定位局部结构变化。',
            'Analysis → Structure → Local order and strain: set neighbor cutoffs, select a reference frame and color atoms by local changes.','CNA Q4 Q6 D2min 晶型 相变 shear'),
        feature('per-atom','trajectory','LAMMPS 原子属性历史','LAMMPS per-atom history',
            '打开文本 dump，在「分析」按原子、类型或分子查看力、速度、电荷及自定义列的变化。',
            'Open a text dump. In Analysis, inspect forces, velocities, charges and custom columns by atom, type or molecule.','LAMMPS dump lammpstrj 属性统计'),
        feature('md-checks','file','MD 平衡性检查','MD equilibration checks',
            '打开 VASP、CP2K 或 LAMMPS 输出，在「MD 平衡性检查」查看漂移、自相关、分块误差和候选区间。',
            'Open VASP, CP2K or LAMMPS output. Use MD equilibration checks to review drift, autocorrelation, block uncertainty and candidate intervals.','采样 动力学 分子动力学 平衡时间 SEM sampling')
    ]),
    group('runs','fileCode','计算与算例','Calculations',[
        ...calculationInputFeatures,
        ...capabilityRows,
        feature('neb','neb','VASP NEB 初始路径','VASP initial NEB path',
            '本地 → 结构与轨迹 → VASP NEB 初始路径。选择初态和末态 POSCAR，核对原子配对，检查线性插值像后另存。',
            'Local → Structures and trajectories → VASP initial NEB path. Choose initial and final POSCAR files. Verify atom pairs and inspect interpolated images before saving.','VASPKIT 反应路径 扩散 插值 过渡态 interpolation',
            before('两端的晶胞、元素数量和固定约束要一致。导出的 ZIP 是初始路径，不是反应势垒。',
                'Match the cell, species counts and constraints at both ends. The ZIP contains a starting path, not a barrier.')),
        feature('thermal','thermal','VASP 分子热修正','VASP molecular thermal corrections',
            '本地 → 计算结果 → VASP 热修正。读取一组 OUTCAR 频率或粘贴波数，核对振型和气相或吸附态模型，再查看零点能、焓和熵修正。',
            'Local → Calculation results → VASP thermal corrections. Load OUTCAR frequencies or paste wavenumbers. Check modes and the gas or adsorbate model before reviewing ZPE, enthalpy and entropy.','VASPKIT 自由能 热力学 ZPE Gibbs',
            before('粘贴波数时用 cm⁻¹ 数值列表，或从第 1 个模式开始粘贴完整的 f =、f/i = 行。',
                'Paste a numeric list in cm⁻¹ or complete f = and f/i = lines starting at mode 1.')),
        feature('batch','structure','批量计算与收敛测试','Batch calculations and convergence',
            '导出 → 批量计算与收敛测试：设置候选结构和 VASP ENCUT 或 CP2K 截断值，先核对目录与参数。',
            'Export → Batch calculations and convergence: set variants and VASP ENCUT or CP2K grid cutoffs. Check folders and settings first.','扫描 收敛性 批处理 campaign'),
        feature('batch-results','folder','批量结果与收敛判据','Batch results and convergence checks',
            '选择含 mathpc-batch.json 的目录，打开「批量结果」，对照同组扫描点及未纳入推荐的原因。',
            'Choose a folder with mathpc-batch.json. Open Batch results and compare verified points and reasons for exclusions.','批量计算 ENCUT CUTOFF convergence'),
        feature('summary','folder','多算例汇总与可比性','Case summary and comparability',
            '在父目录打开「多算例汇总」，核对物理量、单位和可比组，再叠加曲线或导出选中的数据。',
            'Open Case summary in the parent folder. Check quantities, units and comparable groups before overlaying curves or exporting data.','对比 统计 数据汇总 扫描 compare cases DAT'),
        feature('phase','folder','高压相稳定性与状态方程','Phase stability and equations of state',
            '多算例汇总 → 高压相稳定性：读取或粘贴相名、压力、体积和能量，核对归一化后比较 E–V 与 H–P。',
            'Case summary → Phase stability: load or paste phase, pressure, volume and energy. Check normalization before comparing E–V and H–P.','相变 焓 EOS Birch Murnaghan 压力'),
        feature('timeline','folder','算例时间线与异常检查','Case timeline and diagnostics',
            '打开「算例时间线」，从输入和作业追踪到日志、结构帧和导出记录。用「检查异常与续算」定位疑点。',
            'Open Case timeline to trace inputs and jobs to log records, frames and exports. Use Check run and restart to investigate issues.','追溯 异常 证据 溯源 diagnostics'),
        feature('restart','folder','续算预演','Restart preview',
            '算例时间线 → 续算预演：选择相关输出，核对续算候选和缺失文件。预演不会提交作业。',
            'Case timeline → Restart preview: select the output and review candidates and missing files. A preview does not submit a job.','中断 恢复 续跑 重新提交 resubmit'),
        feature('reaction-free-energy','reaction','自定义反应自由能图','Custom reaction free-energy diagram',
            '本地 → 科研绘图 → 自定义反应自由能图，也可从多算例汇总进入。按状态 G 或逐步 ΔG 绘图。支持 CHE、CO₂RR 模板和 DAT/SVG。自动保存一份本机草稿，可导入导出 JSON；恢复后须重新核对。',
            'Local → Plot studio → Custom reaction free-energy diagram, also available from Case summary. Use state G or step ΔG, optional CHE, CO₂RR and DAT/SVG. One local draft autosaves. Import or export JSON and recheck restored inputs.','CHE CO2RR Gibbs RHE SHE ZPE 催化 反应 自由能 电位',
            before('自定义路径需统一能量基准，手工计入气相、溶剂等参考；已是目标电位的 ΔG 不要重复修正。',
                'Use consistent energy references, including the reservoirs. Do not apply CHE to ΔG values already corrected to the target potential.')),
        feature('adsorption-energy','folder','吸附能与位点排序','Adsorption energies and site ranking',
            '多算例汇总 → 吸附能与位点排序：勾选裸表面、气相分子和吸附态 OUTCAR，核对收敛和设置后按覆盖量分组比较。',
            'Case summary → Adsorption energies: select clean-slab, gas and adsorbed OUTCARs. Check settings and convergence, then compare within coverage groups.','VASP CO CHO adsorption site 能量 覆盖量',
            before('三类算例统一选择 E(σ→0)、无熵能量或 TOTEN 中的一种，避免混用。',
                'Use one energy convention for all three cases: E(σ→0), energy without entropy, or TOTEN.')),
        feature('handoff','folder','科研交接包','Research handoff',
            '算例时间线 → 科研交接包：预览已查看的摘要与目录分类，核对需要分享的内容后保存到本地。',
            'Case timeline → Research handoff: preview summaries and file categories. Review what to share before saving locally.','交接 报告 归档 导出 ZIP archive',
            next('要包含日志末步表，先读取运行段。交接包不含原始文件；移交计算文件请用「算例产物交接」。',
                'Read runs first to include final records. For calculation files rather than summaries, use Calculation file handoff.'))
    ]),
    group('results','chart','结果与材料分析','Results and materials',[
        feature('vasp-output','folder','VASP 计算分析','VASP output',
            '打开 OUTCAR，检查收敛、能量、温度、受力和磁矩。关联轨迹后可定位对应的结构帧。变胞 MD 分列离子与晶格动能，按合计核对 OSZICAR。',
            'Open OUTCAR to inspect convergence, energy, temperature, forces and moments. Link a trajectory to locate matching frames. For variable-cell MD, compare the sum of the separate ionic and lattice kinetic energies with OSZICAR.','VASP 输出 日志 SCF 结果检查 force OSZICAR EKIN_LAT NpT 晶格动能 lattice kinetic energy'),
        feature('cp2k-ldos-review','file','CP2K 原子组 LDOS 核对','Check CP2K atom-group LDOS',
            '本地 → 计算结果 → 打开输出：选择组投影 PDOS。核对数据来源、各组曲线、参考零点和组重叠。','Local → Calculation results → Open output: choose a group-projected PDOS. Inspect source, group traces, energy reference and overlap.','CP2K LDOS DOS atom group 组投影'),
        feature('vasp-spin-output-check','file','VASP 自旋输出核对','Check VASP spin output',
            '打开 VASP 电子结构文件，在自旋核对面板比较输出模式和分量。','Open a VASP electronic-structure file and compare reported modes and components in the spin check.','SOC 非共线 自旋 noncollinear spin projection'),
        feature('vasp-strain-results','file','VASP 对称应变结果拟合','Fit VASP paired strain results',
            '打开 OUTCAR，从应变核对面板选择零和正负应变结果。','Open OUTCAR, then choose the zero and opposite-strain results in the strain panel.','VASP 应变 正负 应力 strain stress'),
        feature('lammps-stage-audit','file','LAMMPS NVT → NVE 核对','LAMMPS NVT → NVE checks',
            '打开 LAMMPS 日志，在 NVT → NVE 核对面板检查切换及生产段能量。','Open a LAMMPS log, then check stage boundaries and production energy in NVT → NVE checks.','LAMMPS staged NVT NVE drift'),
        feature('lammps-heat-audit','file','LAMMPS 热流采样诊断','LAMMPS heat-flux sampling checks',
            '打开 LAMMPS 日志，在热流采样诊断中核对分块、有效样本和积分窗口。','Open a LAMMPS log, then use Heat-flux sampling checks to review blocks, effective samples and integration windows.','LAMMPS Green Kubo 热流 heat flux'),
        feature('cp2k-output','folder','CP2K 计算分析','CP2K output',
            '在输出日志右侧选择「CP2K 计算分析」，核对能量、应力和结构帧，或查看 NEB、振动与自由能。',
            'Choose CP2K analysis beside the output log. Review energy, stress and matching frames, or inspect NEB, vibrations and free energy.',
            'ener stress CP2K 输出 结果检查 metadynamics 速度采样间隔 速度轨迹 步距 疑缺帧 跨段配对 velocity sampling interval cadence stride missing frames gaps 2026.2 9.1',
            next('关联速度 XYZ 后，在所选段核对 EACH MD 计划与实测步距。用同段原始 .ener 配对时，请核对速度单位并确认 CP2K 9.1 或 2026.2。没有计划时只以实测为依据；段对应不明确时不自动配对。疑缺点不等于丢帧；可定位原文并另存间隔核验 DAT。',
                'Link a velocity XYZ and compare its selected segment’s observed stride with the EACH MD plan. To pair original files from the same segment, check the velocity unit and confirm CP2K 9.1 or 2026.2 for the velocity XYZ and .ener. Without a plan, use observed spacing only. Ambiguous segments are not paired automatically. Suspected gaps are not confirmed lost frames. Jump to source lines and save a separate cadence DAT.')),
        feature('lammps-output','folder','LAMMPS 计算分析','LAMMPS output',
            '打开 log.lammps 或为文本日志选择 LAMMPS 分析，核对列映射、热力学曲线与对应轨迹。从完整的 info system 输出识别单位制与维数。',
            'Open log.lammps or choose LAMMPS analysis for a text log. Check column mapping, thermo series and linked trajectories. Read units and dimensions from complete info system output.',
            'LAMMPS 输出 日志 结果检查 thermo 主压力 极差 压力张量 剪切 principal pressure span tensor shear eigenvalues anisotropy info system units dimensions 单位制 维数',
            next('在「压力核对」中，只有维数明确、压力单位已知且一致、同一行张量完整时才计算主压力与极差，不把缺失剪切分量当零。可定位原文并另存主压力 DAT。',
                'In Pressure check, principal pressures and their span require a known dimension, consistent known pressure units, and a complete tensor on the same row. Missing shear is not zero. Jump to source lines and save a separate principal pressure DAT.')),
        feature('bands','folder','能带、态密度与有效质量','Bands, DOS and effective mass',
            '打开 EIGENVAL、DOSCAR 或 PROCAR。拟合有效质量前核对 KPOINTS 和晶胞。各算例独立对齐时可单独重试；读取失败的旧参考须确认后才入图。部分占据态可逐条定位到 k 点、能带和自旋；不据此判定带隙。',
            'Open EIGENVAL, DOSCAR or PROCAR. Check KPOINTS and the cell for effective mass. When aligning each case independently, retry individual references and explicitly confirm stale values before plotting. Locate individual partially occupied states by k point, band and spin. No gap is inferred from them.',
            'VASP 电子结构 带隙 DOS PDOS BAND projections 实点 实采点 采样点 插值 积分核对 积分态密度 栅格 网格 actual samples sampling sampled points DOS integral integration integrated IDOS trapezoidal grid interpolation',
            next('在「DOS 网格核对」中区分实点与插值。同一来源、同一自旋至少有两个实采点及对应的总 DOS、积分 DOS 列，才对照梯形积分与积分态密度变化（ΔIDOS）。可定位原文件行并另存积分核对 DAT；不据此判定收敛。',
                'In DOS grid check, distinguish actual samples from interpolation. Compare the trapezoidal total DOS integral with the change in integrated DOS (ΔIDOS) only with at least two samples and both columns from the same source and spin. Locate the original file lines and save a separate comparison DAT. This does not establish convergence.')),
        feature('kpath','folder','布里渊区与 k 点路径','Brillouin zone and k paths',
            '材料分析 → 电子结构与弹性：选择晶胞和 KPATH.in，或输入分数坐标路径，核对第一布里渊区后导出。',
            'Materials analysis → Electrons and elasticity: select a cell and KPATH.in or enter fractional waypoints. Check the first Brillouin zone before export.','VASPKIT KPOINTS 高对称点 倒空间 reciprocal space'),
        feature('vaspkit','folder','VASPKIT 能带与态密度数据','VASPKIT band and DOS data',
            '在「材料分析」读取 BAND、PBAND、KLABELS 或 DOS 表，核对能量参考并比较轨道或位点贡献。',
            'Use Materials analysis with BAND, PBAND, KLABELS or DOS tables. Check the energy reference before comparing orbitals and sites.','VASPKIT 投影能带 导入 费米能级',
            before('若文件已将费米能设为零，选「文件已减 EF」，避免重复平移。',
                'If the file already sets the Fermi level to zero, choose File already relative to EF to avoid shifting twice.')),
        feature('density','file','差分电荷密度','Charge density difference',
            '打开 CHGCAR、CHG 或 CUBE，核对网格、晶胞和原点后比较 A − B 或 A − B − C，查看等值面和积分。',
            'Open CHGCAR, CHG or CUBE. Check grids, cells and origins before comparing A − B or A − B − C as isosurfaces and integrals.','电荷密度差 分布 charge density CHGCAR 电子',
            before('各项要使用不同文件，并确认都是可比的总电子密度。逐一指定 CUBE 的密度单位。CP2K 定宽 CUBE 可直接读取，无需手动分隔负数。',
                'Use distinct files with comparable total electron densities. Specify the density unit for each CUBE file. Open fixed-width CP2K CUBE files directly, even when negative values touch the previous column.')),
        feature('multiwfn-offline-practice','multiwfnExamples','Multiwfn 离线练习与自检','Multiwfn offline exercise and self-check',
            '从 Multiwfn 示例打开任意一例，在结果面板查看练习和预期读数。','Open a Multiwfn example, then use the exercise and expected readings in its results panel.','Multiwfn practice exercise self check 离线 练习'),
        feature('multiwfn','structure','电子结构结果','Electronic structure results',
            '分析 → 相互作用 → 电子结构结果：在对应结构中导入原子电荷、临界点、键级或弱相互作用网格。',
            'Analysis → Interactions → Electronic structure results: import charges, critical points, bond orders or weak-interaction grids for the matching structure.','Multiwfn QTAIM IGMH RDG NCI 示例 examples demo offline'),
        feature('elastic','folder','弹性张量与三维响应','Elastic tensor and 3D response',
            '材料分析 → 电子结构与弹性：读取 OUTCAR 或 ELASTIC_TENSOR.in，检查稳定性，比较不同方向的弹性模量。指定晶向 [uvw] 前，核对晶胞与张量使用同一坐标系。',
            'Materials analysis → Electrons and elasticity: load OUTCAR or ELASTIC_TENSOR.in. Check stability and compare directional moduli. Verify that the reference cell and tensor use the same axes before entering a crystal direction [uvw].','VASPKIT 杨氏模量 剪切 泊松比 刚度 Young modulus elasticity'),
        feature('work-function','folder','平面平均势与功函数','Planar potential and work function',
            '在 VASP 电子结构中展开「平面平均势与功函数」，核对同一计算的 LOCPOT、OUTCAR 和结构，再检查真空平台。',
            'Open Planar potential and work function in VASP electronic analysis. Match LOCPOT, OUTCAR and the structure from one run before checking the vacuum plateau.','VASPKIT 表面 真空能级 vacuum Fermi',
            next('缺费米能时仍可查看真空平台。要算功函数，在「功函数的 OUTCAR」选择同次静态计算的输出。',
                'Without a Fermi level, inspect the vacuum plateau. For the work function, select the OUTCAR from the same static run.')),
        feature('cohp','folder','COHP 成键分析与分组','COHP bond groups',
            '材料分析 → 化学键与 COHP：读取 LOBSTER 文件，按键长或位点分组，统一能窗和自旋后对比。点分段统计柱或「明细」查看逐键来源和积分，点行核对单键谱。',
            'Materials analysis → Bonds and COHP: load LOBSTER files. Group bonds by length or site and compare at the same spin and energy window. Select a bin or Details to review bond sources and integrals. Select a row to inspect the original bond spectrum.','COHPCAR ICOHPLIST ICOHP Wannier 成键 反键',
            before('仅有 ICOHPLIST 可筛选并导出键表；比较分组能谱还需 COHPCAR 曲线。',
                'With ICOHPLIST alone, filter or export bonds. For group spectra, include COHPCAR curves.')),
        feature('powder-xrd','structure','粉末 XRD 对比','Powder XRD comparison',
            '打开三维周期的晶体 → 分析 → 结构 → 粉末 XRD。模拟峰形，叠加本地实验谱，并查看峰对应的 hkl。',
            'Open a 3D-periodic crystal → Analysis → Structure → Powder XRD. Simulate peaks, overlay a local measured trace and inspect hkl.','XRD diffraction 高角 衍射 物相 Bragg 峰表 实验谱',
            before('叠加实验谱时，按角度顺序提供两列：2θ (°) 和强度。峰表和曲线均可导出 TSV。',
                'For overlays, supply two columns in angle order: 2θ (°) and intensity. Export peaks or traces as TSV.')),
        feature('phonon-movie','folder','声子振型动画导出','Export phonon mode animations',
            '声子与动力学稳定性 → 振型动画：选定含本征矢的 q 点和模态，再渲染并另存 GIF 或 WebM。',
            'Phonons and dynamical stability → Mode animation: pick a q point and mode with eigenvectors, then render and save GIF or WebM.','phonon vibration movie GIF WebM Phonopy 振型 虚频 动画',
            before('先看所选模态是否含本征矢。仅有频率不能生成动画；虚频动画只演示位移方向。',
                'Frequencies alone cannot animate a mode. Check for eigenvectors. Imaginary modes show displacement directions only.')),
        feature('phonon','folder','声子与动力学稳定性','Phonons and dynamical stability',
            '打开 band.yaml、mesh.yaml 或 qpoints.yaml 定位虚频。有本征矢时查看参与率；在连续能带路径追踪分支，可预览次选振型，不改动主分支或 DAT。',
            'Open band.yaml, mesh.yaml or qpoints.yaml to locate imaginary modes. With eigenvectors, review participation. On a continuous band path, preview a runner-up mode without changing the tracked branch or DAT.','Phonopy 声子谱 频率 振动 模式 eigenvector',
            next('缺少原胞或质量时，在「数据来源」关联同次计算的 phonopy.yaml，核对原子顺序与质量。',
                'If cell or mass data are missing, link phonopy.yaml from the same run under Sources. Verify site order and masses.')),
        feature('qha','folder','力常数与热膨胀','Force constants and thermal expansion',
            '材料分析 → 声子与热力学：读取 FORCE_SETS、FORCE_CONSTANTS 或热力学表，核对不同体积的对应关系后做 QHA。',
            'Materials analysis → Phonons and thermal properties: load FORCE_SETS, FORCE_CONSTANTS or thermal tables. Verify volume mapping before QHA.','Phonopy 热力学 热容 QHA thermal_properties.yaml')
    ]),
    group('publish','image','绘图与导出','Figures and export',[
        feature('plots','file','科研绘图与误差棒','Plot studio and error bars',
            '选择 DAT、CSV、TSV 或 .mathpc.zip，在右侧选择「科研绘图」。叠加曲线、设置误差棒，可另存可复现图包。',
            'Choose DAT, CSV, TSV or .mathpc.zip and select Plot studio. Overlay curves, set error bars and save a reproducible plot package.','作图 画图 折线图 数据表 图例 plot SD SEM',
            next('重新编辑图包时，直接打开工作台导出的 .mathpc.zip，不用解压。',
                'To edit a saved plot again, open the original .mathpc.zip from the workbench without extracting it.')),
        feature('panels','file','多图排版与结构插图','Figure layout and insets',
            '科研绘图 → 科研组图：排列多个面板，统一字体与坐标范围，插入结构快照。',
            'Plot studio → Figure layout: arrange panels, align fonts and axes and add structure snapshots.','组合拼图 排版 布局 inset figure'),
        feature('slice','structure','剖切与科研图片标注','Slices and figure annotations',
            '显示 → 剖切与局部观察：只显示目标薄层。用「科研图片标注」添加角度、箭头、比例尺或局部放大图。',
            'Display → Slice and inspect: isolate a slab visually. Add angles, arrows, scale bars or a magnified inset under Figure annotations.','切片 标注 hkl 比例尺'),
        feature('image','structure','结构图片与矢量图','Structure images and vectors',
            '导出 → 结构图片：设置尺寸后另存 PNG、TIFF 或 SVG；桌面版也可导出 PDF。',
            'Export → Image: set dimensions and save PNG, TIFF or SVG. Desktop also supports PDF.','截图 高清 图片 图片导出 渲染 矢量 SVG PDF'),
        feature('movie','trajectory','结构动画','Structure movies',
            '导出 → 结构动画：旋转当前视角或播放轨迹，设置帧段和帧率，预览后另存 WebM 或 APNG。',
            'Export → Movie: rotate the view or play a trajectory. Set the frame range and rate, then preview and save WebM or APNG.','动画 视频 film video')
    ]),
    group('remote-tools','server','文件与作业','Files and jobs',[
        feature('transfer','transfers','传输队列与断点续传','Transfers and verified resume',
            '上传或下载后查看「传输 → 进行中 → 批次清单」。可只重试未完成项，重新核对冲突；暂停项另走校验续传，结果未知时先人工核实。',
            'After uploading or downloading, open Transfers → Active → Batch reports. Retry unfinished only and review conflicts again. Resume paused items separately and verify unknown outcomes manually.','传输管理 校验 SHA256 SFTP',
            next('在「可续传与待清理」找到暂停的文件，点「校验并续传」。普通下载不支持暂停。',
                'Find the file under Paused and awaiting cleanup and choose Verify and resume. Regular downloads cannot pause.')),
        feature('sync','files','双栏同步与目录比较','Two-pane folder comparison',
            '文件 → 双栏文件与同步：选择两侧目录并核对复制方向。「上次同步清单 → 重选未完成项」会重新扫描，执行前仍须预览并确认覆盖。',
            'Files → Two panes: choose both folders and verify direction. Last sync report → Reselect unfinished scans again. Preview the changes and confirm replacements before copying.','同步 diff 校验 SFTP SHA256 sync'),
        feature('editor','files','远程文本编辑与对比','Remote text editor and diff',
            '在「文件」选择远程文本，打开「编辑文本」。用 Ctrl+F 查找、Ctrl+G 跳转；保存会写入远端。远程阅读器可跟随末尾或只看新增行。文件变化异常时停止，重新核对末尾。',
            'Select a remote file and choose Edit text. Use Ctrl+F to find and Ctrl+G to jump. Saving writes to the server. In the remote reader follow the tail or just new lines. Recheck the tail if monitoring stops after an unexpected change.','语法高亮 VASP CP2K LAMMPS shell 脚本 合并'),
        feature('progress','job','计算进度与异常诊断','Calculation progress and diagnostics',
            '作业 → 详情 / 操作 → 计算进度：先选定作业和输出，核对最近步号、时间估计和异常证据。',
            'Jobs → Details / Actions → Calculation progress: select a job and its output. Review the latest step, estimated time and diagnostic evidence.','Slurm PBS 作业状态 续算 失败 排错'),
        feature('safe-restart','job','安全续算到新目录','Restart safely in a new directory',
            '作业 → Slurm 已结束的 VASP 作业 → 详情 → 安全续算。先核对 CONTCAR 和输入再创建不重名目录，提交仍需单独确认；原算例不改。「续算记录」可核对新目录和子作业，回执不明时核对归属再关联，不重投。',
            'Jobs → stopped VASP job in Slurm → Details → Safe restart. Verify CONTCAR and inputs, create a fresh directory, then confirm submission separately. The source is untouched. Restart records link new folders and child jobs. Check ownership before linking an uncertain receipt. This does not resubmit the job.','restart continue checkpoint CONTCAR VASP Slurm 新目录 检查点',
            before('仅支持 IBRION 为 1、2 或 3 的离子弛豫，不适用于分子动力学。先核对副本的 NSW。',
                'Only ionic relaxations with IBRION 1, 2 or 3 are supported, not molecular dynamics. Review NSW in the copy.')),
        feature('walltime-risk','job','作业时限预警','Job wall-time risk',
            '作业 → 详情 → 计算进度：比较调度剩余时限和日志估时；有可靠证据时显示超时风险和检查点候选。',
            'Jobs → Details → Calculation progress: compare scheduler time left with the log estimate. Review overrun risk and checkpoint candidates.','Slurm PBS walltime ETA checkpoint 超时 时限'),
        feature('handoff-audit','handoffAudit','验收交接 ZIP','Check handoff ZIP',
            '本地 → 计算输入与算例 → 验收交接 ZIP。在本机核对清单、文件大小及校验值。',
            'Local → Calculation inputs & cases → Check handoff ZIP. Verify the manifest, file sizes and checksums locally.','audit verify SHA-256 校验 交接包'),
        feature('artifact-handoff','artifactHandoff','算例产物交接','Calculation file handoff',
            '本地 → 计算输入与算例 → 算例产物交接。核对 CONTCAR → 静态 POSCAR 或 SCF CHGCAR → DOS 的元素顺序、大小和 SHA-256，确认后另存本机 ZIP。不改原件、不提交。',
            'Local → Calculation inputs & cases → Calculation file handoff. Check species order, size and SHA-256 for CONTCAR → static POSCAR or SCF CHGCAR → DOS. Confirm to save a local ZIP without editing originals or submitting jobs.','VASP 工作流 交接 CONTCAR POSCAR CHGCAR DOS',
            before('SCF → DOS 要提供目标 POSCAR；弛豫 → 静态时可选优化前 POSCAR 对照元素顺序。',
                'For SCF → DOS, provide the target POSCAR. For relaxation → static, the original POSCAR is an optional species reference.')),
        feature('workflow','jobs','计算流程与依赖作业','Calculation workflows',
            '作业 → 计算流程：设置脚本、依赖和收敛要求。提交结果不明时先「核对归属」，确认后关联；补齐输出后点「修复后复核」。不会自动重投或放行下游。',
            'Jobs → Calculation workflows: set scripts, dependencies and convergence checks. For an uncertain submission verify ownership before linking. Recheck repaired outputs; downstream steps stay gated and jobs are not resubmitted automatically.','Slurm PBS 依赖 任务链 作业提交 批量'),
        feature('usage','jobs','核时统计','Core-hour usage',
            '在「作业」选择服务器和调度系统，设置统计日期范围，查阅可核对的 CPUTime 记录。',
            'In Jobs, choose the server, scheduler and date range to review reported CPUTime records.','Slurm PBS 资源用量 CPU hours accounting')
    ]),
    group('preferences','settings','设置与帮助','Settings and help',[
        feature('program-identity','about','程序身份与诊断摘要','Program identity and diagnostic summary',
            '设置 → 关于 → 程序身份。查看程序版本、安装类型、本机路径和提交；复制的诊断摘要不带本机路径。','Settings → About → Program identity. Inspect the version, edition, local path and commit. The copied diagnostic summary omits local paths.','程序身份 诊断 版本 实际 portable installed program identity'),
        feature('about','about','关于与检查更新','About and updates',
            '设置 → 关于：查看版本、主作者、开源仓库、赞助与反馈入口。检查 GitHub 更新后一键更新当前绿色版或安装版，按提示重启。',
            'Settings → About: view the version, author, repository, support and feedback. Check GitHub for updates, apply the matching portable or installed edition in place, then restart when prompted.','升级 下载 版本 GitHub release 绿色版 安装版 一键更新 portable installed 意见反馈 Guo Chen'),
        feature('language','settings','语言、主题与界面缩放','Language, theme and scale',
            '设置 → 外观与语言：切换中英文、浅色或深色，调整缩放比例或减少界面动效。',
            'Settings → Appearance and language: switch between English and Chinese, change theme or scale, or reduce motion.','DPI English 中文 夜间模式 字体 大小 dark'),
        feature('alerts','settings','密钥到期与作业提醒','Key and job reminders',
            '设置 → 提醒与后台检查：查看密钥到期提醒，按需开启已关注作业的后台检查和 Windows 通知。',
            'Settings → Reminders and background checks: review key expiry and configure background checks and Windows alerts for watched jobs.','通知 托盘 后台 SSH 密钥 过期 alerts'),
        feature('backup','settings','连接备份、恢复与导出','Connection backup and restore',
            '设置 → 备份与导出：保存连接和收藏，或导出 SSH config。普通备份不含凭据；含凭据的备份需要加密。',
            'Settings → Backup and export: back up connections and favorites or export SSH config. Credentials are only included in encrypted backups.','迁移 导入 导出 备份 密码 密钥 SSH config',
            next('恢复会新增连接和收藏，不覆盖原配置。恢复普通备份后，按需重新提供凭据。',
                'Restoring adds connections and favorites without replacing existing settings. A standard backup omits credentials.'))
    ])
]);

const normalize=text=>String(text).normalize('NFKC').toLowerCase().replace(/[\s_./–—-]+/g,' ').trim();
const index=new Map(featureGroups.flatMap(group=>group.items.map(item=>[
    item, normalize([...group.title,...item.title,...item.steps,item.aliases,...(item.guide || [])].join(' '))
])));

export function searchFeatures(query='',category='all'){
    const terms=normalize(query).split(' ').filter(Boolean);
    return featureGroups.filter(group=>category==='all' || category===group.id)
        .map(group=>({...group,items:group.items.filter(item=>terms.every(term=>index.get(item).includes(term)))}))
        .filter(group=>group.items.length);
}


// The target is resolved from a catalog row, never from the query or DOM.
// A missing native action always falls back to a real page, with its own label.
const destinations={
    home:       ['home',null,'打开概览','Open Overview'],
    features:   ['features',null,'前往功能','Go to Features'],
    catalogFavorites:['features','catalogFavorites','查看功能收藏','Show feature favorites'],
    catalogFilters:['features','catalogFilters','定位入口筛选','Focus route filters'],
    catalogCompare:['features','catalogCompare','查看功能对照','Go to comparison'],
    catalogViews:['features','catalogViews','管理筛选视图','Manage filter views'],
    local:      ['local',null,'打开本地工作区','Open Local'],
    files:      ['files',null,'前往远程文件','Go to Files','选服务器','Server'],
    transfers:  ['transfers',null,'打开传输','Open Transfers'],
    terminal:   ['terminal',null,'打开 SSH 终端','Open Terminal','需服务器','Server'],
    jobs:       ['jobs',null,'前往作业','Go to Jobs','选服务器','Server'],
    job:        ['jobs',null,'前往作业','Go to Jobs','选作业','Job'],
    settings:   ['settings',null,'前往设置','Go to Settings','去设置','Settings'],
    about:      ['settings','about','打开关于','Open About'],
    addServer:  ['settings','addServer','添加服务器','Add server'],
    structureHub:['local','structureHub','打开结构与轨迹','Open structures and trajectories'],
    wb11ResultAudit:['local','wb11ResultAudit','打开输入结果核对','Open result receipt check'],
    wb11CaseBatch:['local','wb11CaseBatch','打开跨目录批量对照','Open batch case comparison'],
    resultsHub: ['local','resultsHub','打开结果工具','Open results tools'],
    inputsHub:  ['local','inputsHub','打开输入工具','Open input tools'],
    plotsHub:   ['local','plotsHub','打开绘图工具','Open plot tools'],
    handoffAudit:['local','handoffAudit','验收交接 ZIP','Check handoff ZIP'],
    multiwfnExamples:['local','multiwfnExamples','打开 Multiwfn 示例','Open Multiwfn examples'],
    newStructure:['local','newStructure','新建结构','New structure'],
    artifactHandoff:['local','artifactHandoff','打开产物交接','Open calculation file handoff'],
    cod:        ['local','cod','打开数据库导入','Open database import','需联网','Connection required'],
    reaction:   ['local','reaction','打开反应自由能图','Open free-energy diagram'],
    neb:        ['local','neb','打开 NEB 工具','Open NEB builder'],
    thermal:    ['local','thermal','打开热修正','Open thermal corrections'],
    stitch:     ['local','stitch','打开轨迹拼接','Open trajectory stitcher'],
    inputGenerator:['local','inputGenerator','打开生成器','Open generator'],
    structure:  ['local','localFiles','选择结构文件','Choose structure','选结构','Structure'],
    trajectory: ['local','localFiles','选择结构或轨迹','Choose structure or trajectory','选文件','File'],
    file:       ['local','localFiles','选择本地文件','Choose files','选文件','File'],
    folder:     ['local','localFolder','选择算例目录','Choose case folder','选目录','Folder']
};


const knownFeatures=new Map(featureGroups.flatMap(g=>g.items.map(row=>[row.id,row])));
const workspaceRows=Object.freeze([...knownFeatures.values()]);
const workspaceFullGroups={task:buildWorkspaceToolGroups(workspaceRows),engine:buildWorkspaceToolGroups(workspaceRows,{inputAxis:'engine'})};
export function featureEntryId(row){
    const known=knownFeatures.get(row?.id);
    return known===row && known ? known.capability?.entryId || known.id : null;
}
export const FEATURE_FAVORITES_KEY='rdt.feature-favorites.v1';
const favoriteLimit=96, favoriteTextLimit=4096;
export function sanitizeFeatureFavorites(value){
    if(!Array.isArray(value))return [];
    const unique=new Set();
    for(const id of value.slice(0,favoriteLimit)){
        if(typeof id==='string' && knownFeatures.has(id))unique.add(id);
    }
    return [...unique];
}
function favoriteSnapshot(storage){
    try{
        const text=storage.getItem(FEATURE_FAVORITES_KEY);
        return text && text.length<=favoriteTextLimit ? sanitizeFeatureFavorites(JSON.parse(text)) : [];
    }catch{return null;}
}

// This describes the actual first step, not what the tool may do after entry.
const routeKinds=Object.freeze({
    structure:'structure',trajectory:'structure',file:'file',folder:'folder',
    thermal:'analysis',reaction:'analysis',files:'remote',terminal:'remote',jobs:'remote',job:'remote'
});
export const featureRouteChoices=Object.freeze([
    ['all',['所有入口','All routes']],['page',['页面与工具','Pages and tools']],
    ['structure',['选择结构或轨迹','Structure or trajectory']],['file',['选择本地文件','Local files']],
    ['folder',['选择算例目录','Case folders']],['analysis',['分析工具直达','Direct analysis tools']],
    ['remote',['服务器与作业','Servers and jobs']]
]);
const accessChoices=Object.freeze([
    ['all',['所有条件','All access conditions']],['ready',['当前可开始','Ready to start']],
    ['setup',['需要满足条件','Needs a requirement']]
]);
const viewCategories=new Set(['all',...featureGroups.map(group=>group.id)]);
const viewRoutes=new Set(featureRouteChoices.map(([id])=>id));
const viewAccess=new Set(accessChoices.map(([id])=>id));
export const FEATURE_VIEWS_KEY='rdt.feature-views.v1';
const featureViewLimit=12, viewTextLimit=8192;
function viewName(text) {
    if(typeof text!=='string' || text.length>160 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return '';
    const value=text.normalize('NFKC').trim();
    return [...value].length<=40?value:'';
}
const nameKey=name=>name.toLowerCase();
export function sanitizeFeatureViews(value) {
    if(!Array.isArray(value))return [];
    const rows=[],seen=new Set();
    for(const row of value.slice(0,featureViewLimit)){
        if(!row || typeof row!=='object' || Array.isArray(row))continue;
        const name=viewName(row.name),key=nameKey(name);
        const {category,route,access,favoritesOnly}=row;
        if(!name || seen.has(key) || !viewCategories.has(category) || !viewRoutes.has(route) ||
            !viewAccess.has(access) || typeof favoritesOnly!=='boolean')continue;
        rows.push({name,category,route,access,favoritesOnly});
        seen.add(key);
    }
    return rows;
}
function featureViewSnapshot(storage){
    try{
        const text=storage.getItem(FEATURE_VIEWS_KEY);
        if(text==null)return [];
        if(typeof text!=='string' || text.length>viewTextLimit)return null;
        const value=JSON.parse(text);
        if(!Array.isArray(value))return null;
        return sanitizeFeatureViews(value);
    }catch{return null;}
}
export function changeFeatureComparison(items,id){
    if(!knownFeatures.has(id))return items;
    if(items.includes(id))return items.filter(existing=>existing!==id);
    return items.length<3?[...items,id]:items;
}
export function featureContext(win=globalThis){
    let base;
    try{base=win.rdtDesk?.featureContext?.();}catch{}
    return {
        nativePicker:typeof win.rdtNative?.pickLocal==='function',
        nativeCod:typeof win.rdtNative?.codRequest==='function',
        remoteConfigured:base?.remoteConfigured===true,
        remoteSelected:base?.remoteSelected===true
    };
}
export function featureAccess(row,context={},entryAvailable=true){
    const route=row.inputEngine?'page':Object.hasOwn(routeKinds,row.target)?routeKinds[row.target]:'page';
    const picker=['structure','file','folder'].includes(route);
    let ready=true, condition=['打开对应页面或工具。','Opens the corresponding page or tool.'];
    if(row.inputEngine){
        ready=entryAvailable;
        condition=row.capability?['先打开生成器。添加结构后进入完整生成器设置此项。','Open the generator first. Add a structure to access this option in the full generator.']:
            ['可直接设置参数和导出控制文件。生成结构文件或用通用势试算时再选结构。',
            'Set parameters and export controls immediately. Add a structure for geometry files or a potential calculation.'];
    }else if(picker){
        ready=context.nativePicker===true && entryAvailable;
        if(!ready)condition=['当前不能选择本地文件或目录。请在桌面程序中继续；可先查看用法。',
            'Local file and folder pickers are unavailable here. Continue in the desktop app; the instructions are still available.'];
        else if(row.target==='structure')condition=['选择支持的结构或轨迹；打开结构后定位功能。','Choose a supported structure or trajectory, then locate the tool in the workbench.'];
        else if(row.target==='trajectory')condition=['选择支持的轨迹或结构。跨帧分析需包含有效的多个帧。','Choose a supported trajectory or structure. Across-frame analysis needs multiple valid frames.'];
        else if(route==='folder')condition=['选择含所需配套文件的算例目录，然后按步骤打开对应工具。','Choose a case folder with the required files, then follow the steps to the matching tool.'];
        else condition=['先选择所需文件，再按说明打开。搜索或展开不会读取文件。','Choose the required files, then follow the instructions to open them. Searching and expanding never reads files.'];
    }else if(route==='remote'){
        if(!context.remoteConfigured){
            ready=false;condition=['尚未添加 SSH 服务器；先在设置中添加。','No SSH server is configured. Add one in Settings first.'];
        }else if(row.target==='job'){
            ready=false;condition=['先在作业页查到匹配的作业，再打开详情。','Find the matching job on Jobs before opening its details.'];
        }else if(row.target==='files' && !context.remoteSelected){
            ready=false;condition=['先选择已配置的服务器。','Choose a configured server first.'];
        }else condition=['需要有权访问目标服务器；实际连接或查询由所选页面处理。','Requires access to the server. The destination page handles the connection or query.'];
    }else if(row.target==='cod'){
        ready=false;
        condition=context.nativeCod ? ['查询 COD 需联网；打开入口本身不发送查询。','COD lookup needs internet access. Opening the entry does not send a query.'] :
            ['COD 查询需有数据库访问能力的桌面程序。','COD lookup requires a desktop build with database access.'];
    }else if(row.capability && row.target==='inputsHub'){
        condition=['先打开本地输入工具；再按说明选择生成器并添加结构，不自动选择结构或改设置。',
            'Open Local input tools first. Then choose a generator and add a structure. No structure is selected and no settings are changed automatically.'];
    }else if(row.target==='thermal'){
        condition=['直接打开热修正工具；随后选择 OUTCAR 或粘贴振动波数。','Opens thermal corrections directly. Then choose an OUTCAR or paste vibrational wavenumbers.'];
    }else if(row.target==='reaction'){
        condition=['直接打开反应自由能图；随后录入或导入数据。','Opens the free-energy diagram directly. Enter or import data next.'];
    }else if(['neb','stitch','artifactHandoff','handoffAudit'].includes(row.target)){
        condition=['先打开工具；在其中逐项核对所需输入或文件。','Opens the tool first. Review the required inputs or files there.'];
    }
    return {route,ready,condition,picker};
}

let requestedView;
export function requestFeatureView(view){
    requestedView=['favorites','filters','catalog-compare','catalog-views','input-workflows'].includes(view) || knownFeatures.has(view)?view:undefined;
}

// Navigation consumes this one-shot in the next mounted catalog. The shell
// decides whether the initiating intent is still current before requesting it.
export function requestFeatureWorkspaceView(view){
    requestedView=undefined;
    if(!view || typeof view!=='object' || Array.isArray(view))return false;
    const {group='all',subgroup='all',inputAxis='task'}=view;
    if(!['task','engine'].includes(inputAxis) || typeof group!=='string' || typeof subgroup!=='string')return false;
    const selected=selectWorkspaceToolGroup(workspaceFullGroups[inputAxis],{group,subgroup});
    requestedView={kind:'workspace',group:selected.group,subgroup:selected.subgroup,inputAxis};
    return true;
}
function resolve(row,options,en,context){
    const [page,action,zhButton,enButton,zhTag,enTag]=destinations[row.inputEngine?'inputGenerator':row.target];
    const capable=action && Object.hasOwn(options.actions || {},action) && typeof options.actions[action]==='function';
    const access=featureAccess(row,context,capable);
    const useAction=capable && (!access.picker || access.ready) && (row.target!=='cod' || context.nativeCod);
    const [, ,zhFallback,enFallback]=destinations[page];
    const fallback=action && !useAction;
    const tag=fallback ? en?'Via page':'从页面进入' : en?enTag || 'Direct':zhTag || '直接打开';
    const label=fallback ? en?enFallback:zhFallback : en?enButton:zhButton;
    let note='';
    if(useAction && !row.inputEngine && (row.target==='structure' || row.target==='trajectory')){
        note=en ? 'Choose one matching file to reveal the tool. If you choose several, open the intended structure from the list.' : '选一个匹配的文件即可定位工具。若选择多个，请从列表打开目标结构。';
    }else if(action==='localFiles'){
        note=en ? 'In Local, choose files, then click a file name in the list to open it.' : '在「本地」选好文件后，点击列表中的文件名打开。';
    }else if(fallback && action==='localFolder'){
        note=en ? 'In Local, choose the case folder first.' : '先在「本地」点击「选择算例目录」。';
    }
    return {...access,tag,label,note,id:useAction ? action : page,
        run:useAction ? ()=>['localFiles','localFolder','inputGenerator'].includes(action) ? options.actions[action](row) : options.actions[action]() :
            typeof options.navigate==='function' ? ()=>options.navigate(page) : null};
}

const styles=`
.rdt-features {container:features / inline-size;min-width:0;overflow-wrap:anywhere;padding-bottom:24px}
.rdt-features .fc-head {display:flex;gap:18px;align-items:center;justify-content:space-between}
.rdt-features h1 {margin:0}
.rdt-features .fc-head p {margin:6px 0 0;color:var(--muted);font-size:13px}
.rdt-features .fc-search {display:flex;align-items:center;position:relative;min-width:0;flex:0 1 380px}
.rdt-features .fc-search .rdt-symbol {position:absolute;left:13px;color:var(--muted);pointer-events:none}
.rdt-features .fc-search input[type=search] {padding-left:38px;min-width:0;width:100%;min-height:42px}
.rdt-features .fc-filters {display:flex;flex-wrap:wrap;gap:6px;margin:18px 0 10px}
.rdt-features .fc-filters button {display:inline-flex;align-items:center;justify-content:center;gap:6px;max-width:100%;background:var(--card);font-size:13px;min-height:34px;border-radius:20px;padding:6px 10px}
.rdt-features .fc-filters button::after {content:attr(data-matches);font-size:12px;font-variant-numeric:tabular-nums;background:color-mix(in srgb,currentColor 9%,transparent);border-radius:10px;min-width:2em;padding:2px}
.rdt-features .fc-filters button[aria-pressed=true] {background:var(--green);border-color:var(--green);color:var(--rdt-primary-text,#fff)}
.rdt-features .fc-count {color:var(--muted);font-size:13px}
.rdt-features h2 {display:flex;align-items:center;gap:8px;font-size:16px;margin:22px 0 10px}
.rdt-features h2 .rdt-symbol {color:var(--green)}
.rdt-features h2 small {font-weight:500;font-variant-numeric:tabular-nums}
.rdt-features .fc-grid {display:grid;align-items:start;gap:8px;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))}
.rdt-features details {background:var(--card);border:1px solid var(--line);border-radius:10px;box-shadow:var(--rdt-shadow);min-width:0}
.rdt-features details[open] {border-color:var(--green)}
.rdt-features summary {display:flex;align-items:center;gap:10px;padding:12px;min-height:52px;list-style:none;cursor:pointer;border-radius:9px}
.rdt-features summary::-webkit-details-marker {display:none}
.rdt-features summary:hover,.rdt-features details[open] summary {background:var(--rdt-hover,var(--soft))}
.rdt-features summary strong {flex:1;line-height:1.45;font-weight:600}
.rdt-features summary small {font-size:12px;color:var(--muted)}
.rdt-features summary::after {content:"";flex:0 0 6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:-3px 3px 0 1px;color:var(--muted)}
.rdt-features details[open] summary::after {transform:rotate(225deg);margin-top:4px}
.rdt-features details p {margin:12px;line-height:1.6}
.rdt-features details .fc-guide {border-inline-start:2px solid var(--green);padding-inline-start:9px;font-size:13px}
.rdt-features details .fc-note {font-size:13px;color:var(--muted)}
.rdt-features details button {margin:0 12px 12px;max-width:calc(100% - 24px);display:inline-flex;align-items:center;gap:6px}
.rdt-features details [role=alert] {color:var(--warn);display:block;padding:0 12px 12px}
.rdt-features .fc-empty {text-align:center;padding:24px 10px}
.rdt-features .fc-options {display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin:12px 0 2px}
.rdt-features .fc-options label {display:grid;gap:4px;font-size:12px;min-width:0;max-width:100%}
.rdt-features .fc-options select {min-height:36px;max-width:100%}
.rdt-features .fc-options button {display:inline-flex;align-items:center;gap:5px;min-height:36px}
.rdt-features .fc-options [hidden] {display:none}
.rdt-features .fc-favorite-view[aria-pressed=true],.rdt-features .fc-star[aria-pressed=true] {color:var(--green);background:var(--rdt-hover,var(--soft))}
.rdt-features .fc-storage,.rdt-features details .fc-condition {font-size:13px;color:var(--muted)}
.rdt-features .fc-card {min-width:0;position:relative}
.rdt-features .fc-card summary {padding-inline-end:94px}
.rdt-features :is(.fc-star,.fc-compare-toggle) {position:absolute;inset-inline-end:7px;top:7px;width:37px;min-width:37px;height:37px;min-height:37px;padding:0;
    display:inline-grid;place-items:center;border-radius:8px}
.rdt-features .fc-compare-toggle {inset-inline-end:47px}
.rdt-features .fc-compare-toggle[aria-pressed=true] {color:var(--green);background:var(--rdt-hover,var(--soft))}
.rdt-features .fc-tool-strip {display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
.rdt-features .fc-tool-strip button {display:inline-flex;align-items:center;gap:6px;white-space:normal;max-width:100%}
.rdt-features .fc-tool-strip button[aria-expanded=true] {border-color:var(--green)}
.rdt-features :is(.fc-comparison,.fc-views) {border:1px solid var(--line);border-radius:10px;padding:12px;margin:8px 0;background:var(--card);min-width:0}
.rdt-features :is(.fc-comparison,.fc-views) > :first-child {margin-top:0}
.rdt-features .fc-selection {display:flex;flex-wrap:wrap;gap:5px;padding:0;list-style:none}
.rdt-features .fc-selection button {max-width:100%;white-space:normal;text-align:start}
.rdt-features .fc-compare-grid {display:grid;grid-auto-columns:minmax(0,1fr);grid-auto-flow:column;gap:8px}
.rdt-features .fc-compare-grid article {border:1px solid var(--line);border-radius:9px;padding:10px;min-width:0}
.rdt-features .fc-compare-grid h3 {font-size:14px;margin:0 0 8px}
.rdt-features .fc-compare-grid dt {font-weight:650;font-size:12px;color:var(--muted)}
.rdt-features .fc-compare-grid dd {margin:2px 0 10px}
.rdt-features .fc-compare-grid button {max-width:100%;white-space:normal;text-align:start}
.rdt-features .fc-view-controls {display:flex;flex-wrap:wrap;align-items:end;gap:6px;margin:8px 0}
.rdt-features .fc-view-controls label {display:grid;gap:3px;font-size:12px;min-width:0;max-width:100%}
.rdt-features .fc-view-controls :is(input,select) {width:min(210px,100%);min-width:0;min-height:36px}
.rdt-features .fc-view-controls button {min-height:36px;white-space:normal}
.rdt-features .fc-feature-message {font-size:13px;color:var(--muted)}
.rdt-features [data-feature-comparison][hidden],.rdt-features [data-feature-views][hidden] {display:none}
@container features (max-width: 600px) {
    .rdt-features .fc-compare-grid {grid-auto-flow:row;grid-template-columns:minmax(0,1fr)}
}
@container features (max-width: 420px) {
    .rdt-features .fc-view-controls label {flex-basis:100%}
    .rdt-features .fc-view-controls :is(input,select) {width:100%}
    .rdt-features .fc-card summary {gap:5px;padding-inline-start:8px;padding-inline-end:83px}
    .rdt-features :is(.fc-star,.fc-compare-toggle) {min-width:32px;width:32px}
    .rdt-features .fc-compare-toggle {inset-inline-end:42px}
}
.rdt-features .fc-card [data-access=setup] summary small {color:var(--warn,var(--muted))}
@container features (max-width: 480px) {
    .rdt-features .fc-options {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    .rdt-features .fc-options :is(select,button) {width:100%;min-width:0}
}

.rdt-features :is(summary,button,input,select):focus-visible {outline:2px solid var(--rdt-focus,var(--green));outline-offset:2px}
@container features (max-width: 680px) {
    .rdt-features .fc-head {display:block}
    .rdt-features .fc-search {margin-top:12px}
    .rdt-features .fc-filters button {min-height:40px}
}
@container features (max-width: 480px) {
    .rdt-features .fc-filters {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;margin:10px 0 6px}
    .rdt-features .fc-filters button {justify-content:space-between;gap:4px;min-height:36px;padding:4px 8px;border-radius:9px;text-align:left;line-height:1.25;white-space:normal}
    .rdt-features .fc-filters button::after {text-align:center;flex-shrink:0}
    .rdt-features .fc-filters button:first-child {grid-column:1/-1}
    .rdt-features h2 {margin:12px 0 8px}
}
`;

export function mountFeatureCatalog(container,options={}){
    const doc=container.ownerDocument,win=doc.defaultView;
    const locale=typeof options.language==='function' ? options.language() : options.language;
    let en=String(locale || doc.documentElement.lang).startsWith('en');
    const tr=(zh,eng)=>en?eng:zh;
    function node(tag,cls,text){
        const el=doc.createElement(tag);
        if(cls)el.className=cls;
        if(text!=null)el.textContent=text;
        return el;
    }
    function glyph(id){
        const icon=node('i','rdt-symbol');
        icon.dataset.glyph=id;
        icon.setAttribute('aria-hidden','true');
        return icon;
    }
    function button(label,fn,cls){
        const el=node('button',cls,label);
        el.type='button';
        el.onclick=fn;
        return el;
    }

    let storage;
    try{storage=win?.localStorage;}catch{}
    let favorites=new Set(favoriteSnapshot(storage)||[]),storageIssue=false;
    const savedViews=featureViewSnapshot(storage);
    let views=savedViews || [],viewsStorageIssue=savedViews===null,viewIssue='',viewSelection='';
    let comparison=[],compareOpen=false,compareLimit=false;
    const root=node('section','rdt-features workspace-tools');
    root.dataset.rdtVerbatim='';
    const header=node('header','fc-head'),title=node('div'),name=node('h1'),intro=node('p');
    title.append(name,intro);
    const field=node('label','fc-search'),input=node('input');
    input.type='search';input.id='featureSearch';input.autocomplete='off';input.spellcheck=false;input.maxLength=160;
    field.append(glyph('search'),input);header.append(title,field);
    const filters=node('div','fc-filters'),count=node('div','fc-count workspace-tools-summary'),results=node('div','fc-results workspace-tools-list');
    const advanced=node('div','fc-options'),status=node('p','fc-storage');
    status.hidden=true;status.setAttribute('role','status');
    filters.setAttribute('role','group');count.setAttribute('role','status');
    const initial=requestedView;
    const workspaceRequest=initial?.kind==='workspace'?initial:null;
    requestedView=undefined;
    let category='all',route='all',access='all',favoritesOnly=initial==='favorites';
    let reference=knownFeatures.has(initial)?initial:null, inputWorkflowsOnly=initial==='input-workflows';
    const pending=new Set();
    const groups=[{id:'all',title:['全部','All']},...featureGroups];
    const buttons=groups.map(group=>{
        const filter=button('',()=>{
            if(category===group.id && !reference)return;
            category=group.id;reference=null;render();
        });
        filter.dataset.category=group.id;
        return filter;
    });
    filters.append(...buttons);
    // The new task navigation is a projection of the existing directory. Its
    // state stays in this mounted view; saved filters still use the original
    // categories/routes and opening a group never resolves an action.
    const workspace=node('nav','workspace-tools-nav');
    workspace.dataset.workspaceCatalog='';
    const workspacePrimary=node('div','workspace-tools-group'),workspaceSecondary=node('div','workspace-tools-group');
    const axisRow=node('div','workspace-tools-group');axisRow.dataset.workspaceAxisGroup='';
    for(const group of [workspacePrimary,axisRow,workspaceSecondary])group.setAttribute('role','group');
    const indexFor=()=>workspaceFullGroups[workspaceAxis];
    const initialGroup=workspaceRequest?.group||'all';
    let workspaceAxis=workspaceRequest?.inputAxis||'task', workspaceGroup=initialGroup, workspaceSub=workspaceRequest?.subgroup||'all';
    const taskButtons=new Map(indexFor().groups.map(group=>{
        const control=button('',()=>{
            if(workspaceGroup===group.id && workspaceSub==='all' && !reference)return;
            workspaceGroup=group.id;workspaceSub='all';reference=null;render();
        });
        control.dataset.workspaceGroup=group.id;
        control.setAttribute('aria-controls','featureResults');
        workspacePrimary.append(control);
        return [group.id,{control,title:group.title}];
    }));
    const axisButtons=new Map([['task',pair('按任务','By task')],['engine',pair('按引擎','By engine')]].map(([axis,title])=>{
        const control=button('',()=>{
            if(workspaceAxis===axis)return;
            workspaceAxis=axis;workspaceSub='all';reference=null;render();
        });
        control.dataset.workspaceAxis=axis;control.setAttribute('aria-controls','featureResults');
        axisRow.append(control);
        return [axis,{control,title}];
    }));
    let subButtons=new Map(),childKey;
    const clearWorkspace=button('',reset,'plain workspace-tools-reset');
    clearWorkspace.dataset.workspaceCatalogReset='';
    workspace.append(workspacePrimary,axisRow,workspaceSecondary,clearWorkspace);
    function updateWorkspaceControls(model){
        const parent=indexFor().groups.find(group=>group.id===workspaceGroup);
        const measured=model.groups.find(group=>group.id===workspaceGroup);
        const key=workspaceGroup+'/'+(workspaceGroup==='inputs'?workspaceAxis:'');
        if(childKey!==key){
            childKey=key;
            subButtons=new Map(parent.subgroups.map(sub=>{
                const control=button('',()=>{
                    if(workspaceSub===sub.id && !reference)return;
                    workspaceSub=sub.id;reference=null;render();
                });
                control.dataset.workspaceSubgroup=sub.id;
                control.setAttribute('aria-controls','featureResults');
                return [sub.id,{control,title:sub.title}];
            }));
            workspaceSecondary.replaceChildren(...[...subButtons.values()].map(row=>row.control));
        }
        axisRow.hidden=workspaceGroup!=='inputs';
        workspaceSecondary.hidden=parent.subgroups.length<2;
        for(const group of model.groups){
            const {control}=taskButtons.get(group.id);
            control.dataset.matches=String(group.count);
            control.setAttribute('aria-pressed',String(group.id===workspaceGroup));
        }
        for(const sub of measured.subgroups){
            const {control}=subButtons.get(sub.id);
            control.dataset.matches=String(sub.count);
            control.setAttribute('aria-pressed',String(sub.id===workspaceSub));
        }
        for(const [axis,{control}] of axisButtons)control.setAttribute('aria-pressed',String(axis===workspaceAxis));
    }
    function localizeWorkspace(){
        workspace.setAttribute('aria-label',tr('按任务浏览功能','Browse features by task'));
        workspacePrimary.setAttribute('aria-label',tr('任务类别','Task categories'));
        workspaceSecondary.setAttribute('aria-label',tr('当前任务的子栏目','Subgroups for the current task'));
        axisRow.setAttribute('aria-label',tr('计算输入分组方式','Group calculation inputs by'));
        clearWorkspace.textContent=tr('查看全部功能','Show all features');
        const label=(controls,counts)=>{
            for(const {control,title} of controls.values()){
                const name=tr(...title);
                control.textContent=name;
                if(counts){
                    const num=Number(control.dataset.matches||0);
                    const badge=node('small','workspace-tools-count',num);
                    badge.setAttribute('aria-hidden','true');
                    control.append(badge);
                    control.setAttribute('aria-label',name+' · '+tr(num+' 项功能',num+(num===1?' feature':' features')));
                }
            }
        };
        label(taskButtons,true);label(axisButtons,false);label(subButtons,true);
    }
    results.id='featureResults';


    function choice(id,records){
        const label=node('label'),copy=node('span'),select=node('select');
        select.id=id;label.append(copy,select);
        for(const [value] of records){
            const option=node('option');option.value=value;select.append(option);
        }
        return {label,copy,select,localize(zh,eng){
            copy.textContent=tr(zh,eng);
            Array.from(select.options).forEach((el,i)=>{el.textContent=tr(...records[i][1]);});
        }};
    }
    const routeChoice=choice('featureRoute',featureRouteChoices);
    const accessChoice=choice('featureAccess',accessChoices);
    routeChoice.select.onchange=()=>{
        route=routeChoice.select.value;reference=null;render();
    };
    accessChoice.select.onchange=()=>{
        access=accessChoice.select.value;reference=null;render();
    };
    const favoriteView=button('',()=>{
        favoritesOnly=!favoritesOnly;reference=null;render();
    },'plain fc-favorite-view');
    favoriteView.dataset.featureFavorites='';
    const favoriteTitle=node('span'),favoriteCount=node('small');
    favoriteView.append(glyph('star'),favoriteTitle,favoriteCount);
    const clearView=button('',reset,'plain fc-reset');
    clearView.dataset.featureReset='';
    advanced.append(favoriteView,routeChoice.label,accessChoice.label,clearView);
    const toolStrip=node('div','fc-tool-strip');
    const compareRegion=node('section','fc-comparison'),compareHead=node('h2'),compareHint=node('p','fc-feature-message');
    const comparePicks=node('ul','fc-selection'),compareGrid=node('div','fc-compare-grid'),compareLive=node('p','fc-feature-message');
    compareLive.setAttribute('role','status');
    compareRegion.id='featureComparison';compareRegion.dataset.featureComparison='';
    compareHead.id='featureComparisonHeading';compareRegion.setAttribute('aria-labelledby',compareHead.id);
    const compareTitle=node('span');
    const compareButton=button('',()=>showCompare(!compareOpen),'plain');
    compareButton.dataset.featureCompareOpen='';compareButton.setAttribute('aria-controls',compareRegion.id);
    compareButton.append(glyph('compare'),compareTitle);
    const compareClear=button('',()=>{comparison=[];compareLimit=false;refreshComparison();compareButton.focus();},'plain');
    compareClear.dataset.featureCompareClear='';
    compareRegion.append(compareHead,compareHint,comparePicks,compareClear,compareGrid);
    let compareLabels=[],markChoices=[];
    function showCompare(open=true,focus=false){
        compareOpen=open;compareLimit=false;updateComparison();
        if(focus){compareButton.focus();compareButton.scrollIntoView({block:'nearest'});}
    }

    const viewsRegion=node('section','fc-views'),viewsHead=node('h2'),viewsHint=node('p','fc-feature-message');
    const viewsTitle=node('span'),viewsMessage=node('p','fc-feature-message'),viewsWarning=node('p','fc-feature-message');
    viewsRegion.id='featureNamedViews';viewsRegion.dataset.featureViews='';
    viewsHead.id='featureNamedViewsHeading';viewsRegion.setAttribute('aria-labelledby',viewsHead.id);
    viewsMessage.setAttribute('role','status');viewsMessage.dataset.featureViewStatus='';
    viewsWarning.setAttribute('role','status');viewsWarning.dataset.featureViewStorage='';
    const viewButton=button('',()=>showViews(viewsRegion.hidden),'plain');
    viewButton.dataset.featureViewsOpen='';viewButton.setAttribute('aria-controls',viewsRegion.id);
    viewButton.append(glyph('sliders'),viewsTitle);
    const saveRow=node('div','fc-view-controls'),restoreRow=node('div','fc-view-controls');
    const nameField=node('label'),nameLabel=node('span'),viewNameInput=node('input');
    viewNameInput.type='text';viewNameInput.id='featureViewName';viewNameInput.maxLength=80;
    viewNameInput.autocomplete='off';nameField.append(nameLabel,viewNameInput);
    const saveView=button('',saveNamedView,'plain');saveView.dataset.featureViewSave='';
    viewNameInput.onkeydown=event=>{
        if(event.key==='Enter' && !event.isComposing){event.preventDefault();saveNamedView();}
    };
    const viewField=node('label'),viewLabel=node('span'),viewSelect=node('select');
    viewSelect.id='featureViewSelect';viewField.append(viewLabel,viewSelect);
    viewSelect.onchange=()=>{viewSelection=viewSelect.value;viewIssue='';localizeViews();};
    const applyView=button('',applyNamedView,'plain');applyView.dataset.featureViewApply='';
    const deleteView=button('',deleteNamedView,'plain');deleteView.dataset.featureViewDelete='';
    saveRow.append(nameField,saveView);restoreRow.append(viewField,applyView,deleteView);
    viewsRegion.append(viewsHead,viewsHint,saveRow,restoreRow,viewsMessage,viewsWarning);
    function showViews(open=true,focus=false){
        viewsRegion.hidden=!open;
        viewButton.setAttribute('aria-expanded',String(open));
        if(focus){viewButton.focus();viewButton.scrollIntoView({block:'nearest'});}
    }
    showViews(false);
    toolStrip.append(compareButton,viewButton);
    root.append(node('style','',styles),header,advanced,toolStrip,viewsRegion,compareLive,compareRegion,workspace,filters,count,status,results);

    function readLatestViews(){
        const current=featureViewSnapshot(storage);
        if(current && !viewsStorageIssue)views=current;
    }
    function persistViews(){
        try{
            storage.setItem(FEATURE_VIEWS_KEY,JSON.stringify(views));
            viewsStorageIssue=false;
        }catch{viewsStorageIssue=true;}
    }
    function saveNamedView(){
        readLatestViews();
        const label=viewName(viewNameInput.value);
        if(!label){viewIssue='invalid';renderViewChoices();return;}
        if(views.some(row=>nameKey(row.name)===nameKey(label))){viewIssue='duplicate';renderViewChoices();return;}
        if(views.length>=featureViewLimit){viewIssue='full';renderViewChoices();return;}
        views=[...views,{name:label,category,route,access,favoritesOnly}];
        viewSelection=label;viewNameInput.value='';viewIssue='saved';
        persistViews();renderViewChoices();viewSelect.focus({preventScroll:true});
    }
    function applyNamedView(){
        readLatestViews();
        const row=views.find(view=>view.name===viewSelection);
        if(!row){viewIssue='missing';renderViewChoices();viewSelect.focus();return;}
        ({category,route,access,favoritesOnly}=row);
        reference=null;inputWorkflowsOnly=false;input.value='';workspaceGroup=workspaceSub='all';workspaceAxis='task';
        viewIssue='applied';renderViewChoices();render();
    }
    function deleteNamedView(){
        readLatestViews();
        if(!views.some(row=>row.name===viewSelection)){viewIssue='missing';renderViewChoices();viewSelect.focus();return;}
        views=views.filter(row=>row.name!==viewSelection);
        viewSelection='';viewIssue='deleted';
        persistViews();renderViewChoices();viewSelect.focus({preventScroll:true});
    }
    function renderViewChoices(){
        if(!views.some(row=>row.name===viewSelection))viewSelection='';
        const blank=node('option');blank.value='';
        viewSelect.replaceChildren(blank,...views.map(row=>{
            const opt=node('option','',row.name);opt.value=row.name;return opt;
        }));
        viewSelect.value=viewSelection;localizeViews();
    }
    function localizeViews(){
        viewsTitle.textContent=tr('筛选视图','Filter views');
        viewsHead.textContent=tr('命名筛选视图','Named filter views');
        viewsHint.textContent=tr('保存类别、入口、使用条件和仅收藏开关。应用视图会清除搜索词；搜索词和文件不会保存。',
            'Save category, route, access and favorites-only. Applying a view clears the search; search text and files are never saved.');
        nameLabel.textContent=tr('新视图名称','New view name');
        viewNameInput.placeholder=tr('例如：可用的计算入口','Example: Ready calculations');
        saveView.textContent=tr('保存当前筛选','Save current filters');
        viewLabel.textContent=tr('已保存视图','Saved views');
        viewSelect.options[0].textContent=views.length?tr('选择视图','Choose a view'):tr('无保存视图','No saved views');
        applyView.textContent=tr('应用','Apply');
        deleteView.textContent=tr('删除该视图','Delete view');
        applyView.disabled=deleteView.disabled=!viewSelection;
        const messages={
            invalid:['请输入 1–40 个字符的名称，不要使用控制字符。','Use a name with 1–40 characters and no control characters.'],
            duplicate:['该名称已存在；请输入新名称，不会覆盖旧视图。','That name exists. Enter a different name; the existing view is unchanged.'],
            full:['最多可保存 12 个视图，请先删除一个。','Save up to 12 views. Delete one before adding another.'],
            saved:['已添加视图。','View added.'],applied:['已应用视图。','View applied.'],
            deleted:['已移除视图。','View removed.'],missing:['该视图不再可用。','This view is no longer available.']
        };
        viewsMessage.hidden=!viewIssue;
        viewsMessage.textContent=viewIssue?tr(...messages[viewIssue]):'';
        viewsWarning.hidden=!viewsStorageIssue;
        viewsWarning.textContent=tr('不能读写本地筛选视图；当前操作仅本次打开有效。','Unable to read or save local filter views. Changes last only while this page is open.');
    }
    renderViewChoices();

    const custom={
        ...options,
        actions:{
            ...options.actions,
            catalogFavorites:()=>{
                reset(false);favoritesOnly=true;render();favoriteView.focus();
            },
            catalogFilters:()=>{routeChoice.select.focus();routeChoice.select.scrollIntoView({block:'nearest'});},
            catalogCompare:()=>showCompare(true,true),
            catalogViews:()=>showViews(true,true)
        }
    };
    const getContext=()=>typeof options.context==='function' ? options.context() : options.context || featureContext(win);

    // Relabel mounted controls in place; don't change filters, focus or disclosure.
    const resultLabels=[];
    function localize(){
        root.lang=en?'en':'zh-CN';
        name.textContent=tr('功能','Features');
        intro.textContent=tr('查看全部功能、使用条件及真实入口。搜索或展开不会读取文件。',
            'Browse all features, requirements and actual entry points. Searching and expanding never reads files.');
        input.placeholder=tr('搜功能或文件名，如 NEB、LOCPOT','Find a feature or file type: NEB, LOCPOT…');
        input.setAttribute('aria-label',tr('搜索功能','Search features'));
        advanced.setAttribute('aria-label',tr('按入口和条件筛选','Filter by route and access'));
        filters.setAttribute('aria-label',tr('功能分类','Categories'));
        routeChoice.localize('入口方式','Route');
        accessChoice.localize('当前使用条件','Current access');
        favoriteTitle.textContent=tr('收藏','Favorites');
        clearView.textContent=tr('清除筛选','Clear filters');
        buttons.forEach((filter,i)=>{filter.textContent=tr(...groups[i].title);});
        localizeWorkspace();
        localizeViews();
        for(const label of resultLabels)label();
        updateComparison();
    }
    root.addEventListener('catalog-language',()=>{
        en=doc.documentElement.lang.startsWith('en');localize();
    });
    localize();

    function toggleFavorite(id){
        const latest=favoriteSnapshot(storage);
        if(latest && !storageIssue)favorites=new Set(latest);
        if(favorites.has(id))favorites.delete(id);
        else if(favorites.size<favoriteLimit)favorites.add(id);
        try{
            storage.setItem(FEATURE_FAVORITES_KEY,JSON.stringify([...favorites]));
            storageIssue=false;
        }catch{storageIssue=true;}
        render(id);
    }
    function compareLabel(item,control){
        const selected=comparison.includes(item.id);
        control.title=selected?tr('移出对照','Remove from comparison'):tr('加入对照','Add to comparison');
        control.setAttribute('aria-label',control.title+' · '+tr(...item.title));
        control.setAttribute('aria-pressed',String(selected));
    }
    function toggleComparison(id,fromList=false){
        const next=changeFeatureComparison(comparison,id);
        compareLimit=next===comparison;
        if(compareLimit){updateComparison();return;}
        comparison=next;compareOpen=true;refreshComparison();
        if(fromList)(comparePicks.querySelector('button') || compareButton).focus({preventScroll:true});
    }
    function updateComparison(){
        compareTitle.textContent=tr('功能并排对照','Compare feature entries')+' ('+comparison.length+'/3)';
        compareButton.setAttribute('aria-expanded',String(compareOpen));
        compareRegion.hidden=!compareOpen;
        compareHead.textContent=tr('并排核对功能','Compare features side by side');
        compareHint.textContent=tr('用卡片上的对照按钮任选 2–3 项。分类、筛选和搜索不影响已选；只有点击入口才会打开工具。',
            'Use the compare control on each card to choose 2–3 entries. Categories, filters and searches keep your choices. Only an entry button opens a tool.');
        compareLive.hidden=!compareOpen && !compareLimit;
        compareLive.textContent=compareLimit?
            tr('已达 3 项上限，请先移除一项。','Three features maximum. Remove one first.'):
            tr('已选 '+comparison.length+' 项，最多 3 项。',comparison.length+' of 3 features selected.');
        compareClear.textContent=tr('清空对照','Clear comparison');
        compareClear.hidden=!comparison.length;
        for(const label of [...compareLabels,...markChoices])label();
    }
    function refreshComparison(){
        compareLabels=[];
        comparePicks.replaceChildren(...comparison.map(id=>{
            const item=knownFeatures.get(id),li=node('li');
            const remove=button('',()=>toggleComparison(id,true),'plain');
            remove.dataset.removeComparison=id;li.append(remove);
            compareLabels.push(()=>{
                const title=tr(...item.title);remove.textContent=title+' ×';
                remove.setAttribute('aria-label',tr('移出对照','Remove from comparison')+' · '+title);
            });
            return li;
        }));
        compareGrid.replaceChildren(...(comparison.length<2?[]:comparison.map(id=>{
            const item=knownFeatures.get(id),article=node('article'),heading=node('h3'),facts=node('dl');
            article.dataset.comparisonEntry=id;
            const descKey=node('dt'),desc=node('dd'),accessKey=node('dt'),accessDetail=node('dd'),routeKey=node('dt'),routeDetail=node('dd');
            facts.append(descKey,desc,accessKey,accessDetail,routeKey,routeDetail);
            const error=node('p','fc-feature-message');error.setAttribute('role','alert');error.hidden=true;
            let displayed,working=false;
            const go=button('',async()=>{
                if(!article.isConnected || !compareOpen || go.disabled || working || pending.has(id))return;
                const entry=resolve(item,custom,en,getContext());
                if(!entry.run || entry.id!==displayed.id || entry.ready!==displayed.ready){label();return;}
                // An unready picker only exposes the same page fallback as the card.
                pending.add(id);working=true;go.disabled=true;error.hidden=true;
                try{await entry.run();}catch{error.hidden=false;}
                finally{pending.delete(id);working=false;refreshEntryButtons(id);}
            },'primary');
            go.dataset.comparisonGo=id;
            function label(){
                displayed=resolve(item,custom,en,getContext());
                heading.textContent=tr(...item.title);
                descKey.textContent=tr('用途与操作','Purpose and steps');desc.textContent=tr(...item.steps);
                accessKey.textContent=tr('使用条件','Requirements');
                accessDetail.textContent=[tr(...displayed.condition),item.guide?tr(...item.guide):''].filter(Boolean).join(' ');
                routeKey.textContent=tr('实际入口','Actual entry');
                const routeLabel=featureRouteChoices.find(([key])=>key===displayed.route)?.[1];
                routeDetail.textContent=[routeLabel?tr(...routeLabel):'',displayed.tag,displayed.note].filter(Boolean).join(' · ');
                go.textContent=displayed.label;go.dataset.target=displayed.id;
                go.disabled=working || !displayed.run || pending.has(id);
                go.setAttribute('aria-label',displayed.label+' · '+heading.textContent);
                error.textContent=tr('暂时无法打开，请按上方路径进入。','Unable to open. Follow the steps above instead.');
            }
            compareLabels.push(label);article.append(heading,facts,go,error);return article;
        })));
        updateComparison();
    }
    function refreshEntryButtons(id){
        const canRun=Boolean(resolve(knownFeatures.get(id),custom,en,getContext()).run);
        for(const go of root.querySelectorAll('[data-feature="'+id+'"] button.primary,[data-comparison-go="'+id+'"]'))go.disabled=!canRun;
    }
    function disclosure(item,open=false){
        const card=node('div','fc-card'),detail=node('details'),summary=node('summary');
        const title=node('strong'),tag=node('small'),steps=node('p');
        const guide=item.guide && node('p','fc-guide'),note=node('p','fc-note'),condition=node('p','fc-condition');
        detail.dataset.feature=item.id;card.dataset.featureCard=item.id;
        if(item.capability)detail.dataset.inputCapability=String(item.capability.number);
        const star=button('',()=>toggleFavorite(item.id),'plain fc-star');
        star.append(glyph('star'));star.dataset.favoriteFeature=item.id;
        const compare=button('',()=>toggleComparison(item.id),'plain fc-compare-toggle');
        compare.append(glyph('compare'));compare.dataset.compareFeature=item.id;
        markChoices.push(()=>compareLabel(item,compare));
        compareLabel(item,compare);
        detail.open=open;
        summary.append(title,tag);detail.append(summary,steps,condition);
        if(guide)detail.append(guide);
        detail.append(note);
        let issue,renderedEntry;
        const failure=()=>tr('暂时无法打开，请按上方路径进入。','Unable to open. Follow the steps above instead.');
        const go=button('',async()=>{
            const entry=resolve(item,custom,en,getContext());
            if(!detail.open || !detail.isConnected || go.disabled || !entry.run || pending.has(item.id))return;
            if(entry.id!==renderedEntry.id || entry.ready!==renderedEntry.ready){
                label(entry);return; // condition changed: show the new next step first
            }
            pending.add(item.id);go.disabled=true;issue?.remove();
            try {await entry.run();}
            catch {
                issue=node('span','',failure());issue.setAttribute('role','alert');detail.append(issue);
            } finally {
                pending.delete(item.id);
                refreshEntryButtons(item.id);
            }
        },'primary');
        function label(copy=resolve(item,custom,en,getContext())){
            renderedEntry=copy;
            title.textContent=tr(...item.title);
            steps.textContent=tr(...item.steps);
            summary.title=(item.pickerHint && copy.ready ? tr(...item.pickerHint)+' · ' : '')+tr(...copy.condition);
            tag.textContent=copy.tag;
            detail.dataset.route=copy.route;detail.dataset.access=copy.ready?'ready':'setup';
            condition.textContent=tr(copy.ready?'入口：':'条件：',copy.ready?'Entry: ':'Requirement: ')+tr(...copy.condition);
            if(guide)guide.textContent=tr(...item.guide);
            note.hidden=!copy.note;note.textContent=copy.note;
            if(issue)issue.textContent=failure();
            go.disabled=!copy.run||pending.has(item.id);go.dataset.target=copy.id;
            go.textContent=copy.label;
            go.setAttribute('aria-label',copy.label+' · '+title.textContent);
            go.append(glyph('right'));
            const selected=favorites.has(item.id);
            const starLabel=selected?tr('移除功能收藏','Remove feature favorite'):tr('添加功能收藏','Add feature favorite');
            star.title=starLabel;
            star.setAttribute('aria-label',starLabel+' · '+title.textContent);
            star.setAttribute('aria-pressed',String(selected));
        }
        label();
        resultLabels.push(()=>label());
        detail.append(go);
        if(item.id==='multiwfn' && custom.actions.multiwfnExamples){
            const demo=button('',()=>custom.actions.multiwfnExamples(),'plain');
            demo.dataset.multiwfnExamples='';
            const rename=()=>{demo.textContent=tr('Multiwfn 示例','Multiwfn examples');};
            rename();resultLabels.push(rename);
            detail.append(demo);
        }
        card.append(detail,star,compare);
        return card;
    }

    function reset(focus=true){
        input.value='';category=route=access='all';favoritesOnly=false;reference=null;inputWorkflowsOnly=false;
        workspaceGroup=workspaceSub='all';workspaceAxis='task';
        routeChoice.select.value=accessChoice.select.value='all';
        render();if(focus)input.focus();
    }
    function render(favoriteFocus){
        const opened=new Set([...results.querySelectorAll('details[open]')].map(detail=>detail.dataset.feature));
        resultLabels.length=0;markChoices=[];
        routeChoice.select.value=route;accessChoice.select.value=access;
        const context=getContext();
        const all=searchFeatures(input.value).map(group=>({...group,items:group.items.filter(row=>{
            if((reference && reference!==row.id) || (inputWorkflowsOnly && !row.capability) || (favoritesOnly && !favorites.has(row.id)))return false;
            const resolved=resolve(row,custom,en,context);
            return (route==='all'||route===resolved.route) &&
                (access==='all'||(access==='ready')===resolved.ready);
        })})).filter(group=>group.items.length);
        const sizes=new Map(all.map(group=>[group.id,group.items.length]));
        sizes.set('all',all.reduce((n,group)=>n+group.items.length,0));
        const legacyMatches=category==='all'?all:all.filter(group=>group.id===category);
        const workspaceModel=buildWorkspaceToolGroups(legacyMatches.flatMap(g=>g.items),{inputAxis:workspaceAxis});
        const chosen=selectWorkspaceToolGroup(workspaceModel,{group:workspaceGroup,subgroup:workspaceSub});
        const shown=new Set(chosen.rows);
        const matches=legacyMatches.map(group=>({...group,items:group.items.filter(row=>shown.has(row))})).filter(group=>group.items.length);
        const total=chosen.count;
        const filtered=Boolean(input.value || reference || inputWorkflowsOnly || favoritesOnly || category!=='all' || route!=='all' || access!=='all' || workspaceGroup!=='all');
        clearView.hidden=clearWorkspace.hidden=!filtered;
        updateWorkspaceControls(workspaceModel);
        localizeWorkspace();
        favoriteView.setAttribute('aria-pressed',String(favoritesOnly));
        favoriteCount.textContent=String(favorites.size);
        for(const filter of buttons){
            filter.setAttribute('aria-pressed',String(filter.dataset.category===category));
            filter.dataset.matches=String(sizes.get(filter.dataset.category) || 0);
        }
        const amount=n=>tr(n+' 项功能',n+(n===1?' feature':' features'));
        function updateCounts(){
            count.dataset.inputWorkflows=String(inputWorkflowsOnly);
            const activeTask=workspaceModel.groups.find(group=>group.id===chosen.group);
            const activeSub=activeTask.subgroups.find(sub=>sub.id===chosen.subgroup);
            const prefix=chosen.group==='all'?'':tr(...activeTask.title)+(chosen.subgroup==='all'?'':' / '+tr(...activeSub.title))+' · ';
            count.dataset.workspaceGroup=chosen.group;
            count.dataset.workspaceSubgroup=chosen.subgroup;
            count.dataset.matches=String(total);
            count.textContent=(inputWorkflowsOnly ? tr('输入生成进阶功能：','Advanced input workflows: ') : '')+prefix+amount(total);
            for(const filter of buttons)filter.setAttribute('aria-label',filter.textContent+' · '+amount(Number(filter.dataset.matches)));
            const favoriteState=tr('功能收藏','Feature favorites');
            favoriteView.setAttribute('aria-label',favoriteState+' · '+amount(favorites.size));
            favoriteView.title=tr('仅收藏功能入口，与远程位置收藏分开。','Saves feature entries only, separately from remote locations.');
            status.hidden=!storageIssue;
            status.textContent=tr('未能保存收藏，本次打开期间仍可使用。','Favorites could not be saved. They remain available in this view.');
        }
        updateCounts();resultLabels.push(updateCounts);
        results.replaceChildren();
        const visibleGroups=inputWorkflowsOnly?inputTaskGroups.map(group=>({...group,icon:'fileCode',
            items:matches.flatMap(g=>g.items).filter(row=>inputTaskGroupFor(row.capability?.number)===group.id)}))
            .filter(g=>g.items.length):matches;
        for(const group of visibleGroups){
            const section=node('section'),heading=node('h2'),grid=node('div','fc-grid');
            const label=node('span','',tr(...group.title));
            resultLabels.push(()=>{label.textContent=tr(...group.title);});
            heading.id='fc-group-'+group.id;
            section.setAttribute('aria-labelledby',heading.id);
            heading.append(glyph(group.icon),label,node('small','',group.items.length));
            grid.append(...group.items.map(row=>disclosure(row,row.id===reference || opened.has(row.id))));
            section.append(heading,grid);results.append(section);
        }
        if(!visibleGroups.length){
            const empty=node('div','fc-empty'),message=node('p'),clear=button('',reset);
            function label(){
                message.textContent=favoritesOnly && !favorites.size ?
                    tr('尚未收藏功能。可在全部功能中使用卡片旁的收藏按钮。','No feature favorites yet. Use the star beside a card in All features.') :
                    all.length ? tr('当前分类或子栏目没有匹配项。可切换分类或查看全部功能。','No matches in this category or subgroup. Choose a different group or show all features.') :
                    tr('没有匹配的功能，请更换关键词或清除筛选。','No matches. Try another keyword or clear the filters.');
                clear.textContent=tr('查看全部功能','Show all features');
            }
            label();resultLabels.push(label);empty.append(message,clear);results.append(empty);
        }
        if(favoriteFocus)(results.querySelector('[data-favorite-feature="'+favoriteFocus+'"]')||favoriteView).focus({preventScroll:true});
    }
    input.oninput=()=>{reference=null;render();};
    input.onkeydown=event=>{
        if(event.key==='Escape' && !event.isComposing && !clearView.hidden){
            event.preventDefault();reset();
        }
    };
    render();
    container.replaceChildren(root);
    if(reference)results.querySelector('[data-feature="'+reference+'"] summary')?.focus();
    else if(workspaceRequest)(workspaceSub!=='all'?subButtons.get(workspaceSub):taskButtons.get(workspaceGroup))?.control.focus();
    else if(initial==='favorites')favoriteView.focus();
    else if(initial==='filters')routeChoice.select.focus();
    else if(initial==='catalog-compare')showCompare(true,true);
    else if(initial==='catalog-views')showViews(true,true);
    else if(inputWorkflowsOnly)input.focus();
    return root;
}
