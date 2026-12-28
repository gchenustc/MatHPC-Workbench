// Add detail to the shared VASP course without writing to the active project.
import {vaspDensityPlan} from './vasp-project-inventory.mjs';
// Defaults are engine behavior, not convergence claims. Examples are trial settings.
const bi=(zh,en)=>({zh,en});
const card=(id,title,meaning,system,example,check,defaults,version,unit='',more=[])=>({
    id,title,meaning,system,example,check,defaults,version,unit,
    sources:[...(['KPOINTS_SHIFT','KPOINTS_WEIGHTED','SMALL_STRAIN'].includes(id)?[]:[id]),...more].map(key=>key.startsWith('https://')?key:'https://vasp.at/wiki/'+key)
});
const base=bi('VASP 5.4.4 和所列 6.x 目标','VASP 5.4.4 and the listed 6.x targets');
export const vaspExtraLessons=[
    card('TEBEG',bi('初速度 · 温度或当前帧','Initial velocities · temperature or frame'),
        bi('省略 POSCAR 速度时，VASP 依 TEBEG 随机生成初速度。有速度时，NVE 初始动能取决于输入速度。',
            'Without POSCAR velocities VASP draws initial velocities at TEBEG. In NVE, supplied velocities set the initial kinetic energy.'),
        bi('同一结构的两种起点','Two starting points for the same structure'),
        bi('1 Å/ps 转为 0.001 Å/fs。Direct 速度要先乘源晶胞，再除以源 POTIM。新时间步长只用于后续积分。',
            '1 Å/ps converts to 0.001 Å/fs. Multiply Direct velocities by the original cell and divide by the original POTIM. The new step is for integration.'),
        bi('核对元素重排、固定晶格方向、总动量与首步温度。只传坐标和离子速度，控温器和晶格运动需重新初始化。',
            'Check species order, fixed lattice directions, total momentum and first-step temperature. Reset thermostat and cell motion when transferring positions and ion velocities.'),
        bi('VASP 默认 0 K。工作台预设 300 K，按温度起算。','VASP defaults to 0 K. Workbench initializes from 300 K.'),base,'K',['POSCAR','CONTCAR','MDALGO']),
    card('SMASS',bi('速度缩放 · 升温或降温','Velocity rescaling · heating or cooling'),
        bi('固定胞下 −1 在指定步缩放动能。0 用 Nosé 控温做 NVT，−3 做 NVE。升降温阶段不能代替平衡系综采样。',
            'At fixed cell, −1 rescales kinetic energy at selected steps. 0 selects Nosé NVT and −3 selects NVE. Equilibrate separately before production sampling.'),
        bi('4 步升温，首步开始每 2 步缩放','Four heating steps, rescale every other step from step 1'),
        bi('TEBEG = 300 K，TEEND = 600 K，NBLOCK = 2。第 1、3 步目标分别为 375、525 K，第 4 步不缩放。',
            'With TEBEG = 300 K, TEEND = 600 K and NBLOCK = 2, steps 1 and 3 target 375 and 525 K. Step 4 runs without rescaling.'),
        bi('NBLOCK 也控制 XDATCAR 写出。核对 OUTCAR 实际温度。切换系综时，去掉 CONTCAR 的预测校正块，并保留末帧坐标和速度。',
            'NBLOCK also controls XDATCAR output. Check temperatures in OUTCAR. On ensemble changes remove predictor-corrector data from CONTCAR and keep final positions and velocities.'),
        bi('VASP 默认 −3。工作台控温任务默认 0，分段默认关闭。','VASP defaults to −3. The temperature-control preset uses 0 with additional stages off.'),base,'',['TEBEG','TEEND','NBLOCK','CONTCAR']),
    card('LCALCPOL',bi('Berry 相极化 · 双结构','Berry-phase polarization · two structures'),
        bi('写参考相和目标相两组 LCALCPOL 输入，不直接计算材料绝对极化。','Writes reference and target LCALCPOL inputs, not an absolute polarization.'),
        bi('同晶格、同采样、同原子对应的三维绝缘体','Periodic 3D insulator with a shared lattice, sampling and site mapping'),
        bi('在同一晶格内，从参考构型沿保持绝缘的路径移动到目标。端点差须按极化量子选支。','Within one lattice, follow an insulating path from reference to target. The endpoint difference needs a polarization-quantum branch choice.'),
        bi('用 Gaussian（ISMEAR = 0），不手动覆盖占据。OUTCAR 的离子/电子偶极需沿绝缘路径跟踪；5.4.4 尤须核对位置跨周期时的分支跳跃。',
            'Use Gaussian smearing (ISMEAR = 0) without manual occupations. Track ionic/electronic dipoles along a gapped path; in 5.4.4 check branch jumps when positions wrap across the cell.'),
        bi('默认关闭；参考结构需明确粘贴并确认对应。','Off by default. Paste the reference and confirm the mapping.'),base,'',['Berry_phases_and_finite_electric_fields','ISMEAR','Known_issues#KnownIssue83']),
    card('MDALGO',bi('Langevin NpT · 可变晶胞','Langevin NpT · variable cell'),
        bi('MDALGO=3 加 ISIF=3，Langevin 离子与 Parrinello–Rahman 晶格；不得把 NpT 当 Nose NVT。','MDALGO=3 and ISIF=3 use Langevin ions and a Parrinello–Rahman cell, not Nosé NVT.'),
        bi('无真空及固定站点的三维周期体相','3D periodic bulk, without artificial vacuum or fixed sites'),
        bi('离子阻尼逐物种；试值晶格阻尼 1 ps⁻¹、虚质量 1000 amu，验证目标温压和空间尺度。','Set damping per species. Trial lattice values: 1 ps⁻¹ and 1000 amu; validate scale, temperature and pressure.'),
        bi('确认 -Dtbdyn。PSTRESS 最终为 kbar（1 GPa = 10 kbar），采样体积、温压变化与平衡。','Confirm -Dtbdyn. PSTRESS is written in kbar (1 GPa = 10 kbar); monitor equilibration and volume/temperature/pressure.'),
        bi('默认不切换现有 NVT。','Existing NVT is unchanged by default.'),base,'',['NpT_ensemble','LANGEVIN_GAMMA','LANGEVIN_GAMMA_L','PMASS','PSTRESS']),
    card('SMALL_STRAIN',bi('零、负、正小应变输入','Zero, negative and positive small-strain inputs'),
        bi('对晶胞和笛卡尔坐标施同一变形，固定分数坐标及 Γ 网格；只生成静态应力输入。','Applies one deformation to cell and Cartesian coordinates at fixed fractions and Γ mesh, producing static stress inputs only.'),
        bi('参考三维晶胞的小应变线性检验','Small-strain linearity check for a reference 3D crystal'),
        bi('可从 ±0.5% 与 ±0.25% 对照；工程剪切的两个非对角变形分量各为 γ/2。','Compare trial amplitudes ±0.5% and ±0.25%. The two off-diagonal engineering-shear terms are each γ/2.'),
        bi('从 OUTCAR 读取同一应力分量，单位 kbar、正压缩。还需收敛测试和选用正确符号约定。','Read the same OUTCAR stress component in kbar, with positive compression. Converge the inputs and use a consistent stress sign convention.'),
        bi('默认关闭，不拟合弹性常数或推断稳定性。','Off by default; no elastic fit or stability claim.'),base,'%', ['ISIF','PSTRESS','Phonons_from_finite_differences']),
    card('NUPDOWN',bi('固定共线总自旋','Constrain collinear total spin'),
        bi('固定上、下自旋电子数量的差，不是设置每个原子的最终磁矩。','Fixes the spin-up minus spin-down electron count, not the final site moments.'),
        bi('需要初始共线磁序已知的 SCF 或 DOS','SCF or DOS with a known collinear initial order'),
        bi('反向等值的初始磁矩总和为 0；固定 0 不等于非磁性或关闭约束。','Equal opposite starting moments sum to zero; constraining zero is neither nonmagnetic nor unconstrained.'),
        bi('从原子电荷密度开始，核对 MAGMOM 总和、实际电子数及自旋分辨费米能。','Start from atomic densities. Check the MAGMOM sum, actual electron count and spin-resolved Fermi energies.'),
        bi('默认不写。VASP 的 −1 或缺省表示自由弛豫。','Omitted by default. VASP’s −1 or absent tag allows spin relaxation.'),base,'μB',['MAGMOM','https://vasp.at/forum/viewtopic.php?t=18543']),
    card('KPOINTS_WEIGHTED',bi('显式带正权倒格点','Explicit reciprocal points with positive weights'),
        bi('导出正数点数和逐行倒格分数坐标与权重，不使用 Line-mode。','Writes a positive point count and reciprocal coordinates with one weight per row, not Line-mode.'),
        bi('复用已核对同晶胞采样的代表点和重数','Reuse representative points and multiplicities from a verified mesh in the same cell'),
        bi('格式例：0 0 0 1 和 0.5 0 0 3；不要从示例猜测材料的 k 点重数。','Syntax only: 0 0 0 1 and 0.5 0 0 3. Do not infer material-specific multiplicities from the example.'),
        bi('核对最终 POSCAR 的倒格基、点及权重。首版不接收零权能带点、周期重复或四面体数据。','Verify points, weights and the final POSCAR reciprocal basis. This template rejects zero-weight bands, periodic duplicate points and tetrahedra.'),
        bi('默认仍生成原规则网格。','Original regular mesh remains the default.'),base,'',['https://vasp.at/wiki/KPOINTS#Explicit_k-point_mesh']),
    card('LNONCOLLINEAR',bi('非共线磁矩和 SOC','Noncollinear moments and SOC'),
        bi('非共线使用三分量 MAGMOM；LSORBIT 把自旋与晶格耦合。都需要 vasp_ncl；此配方要求相容 PAW。','Noncollinear runs use three MAGMOM components. LSORBIT couples spin and the lattice. Both use vasp_ncl; this preset needs compatible PAW.'),
        bi('固定结构、半局域参考的磁性体相','Magnetic solid at fixed geometry with a semilocal reference'),
        bi('例如两亚晶格：0 0 2 与 0 0 −2 是格式试例。以源原子顺序输入，自动重排到 POSCAR。','For syntax try 0 0 2 and 0 0 −2 on two sublattices. Enter source atom order; export reorders to POSCAR.'),
        bi('核对实际轴和对称性；SOC 可与单独的 ISYM=−1 对照。非共线不写 ISPIN。6.6 起，另配动能密度泛函光谱或杂化计算前核查已知问题 100、116。','Check axes and symmetry. Compare SOC with a separate ISYM=−1 run. Spinor mode omits ISPIN. For 6.6+, check known issues 100 and 116 before separate kinetic-density optical or hybrid runs.'),
        bi('默认关闭。官方自 VASP 4.5 有此功能；本工具目标为 5.4.4 和所列 6.x。','Off by default. Available in VASP since 4.5; this tool targets 5.4.4 and the listed 6.x.'),base,'',['LSORBIT','SAXIS','MAGMOM','Known_issues']),
    card('HFSCREEN',bi('HSE06 基态静态自洽','HSE06 ground-state static SCF'),
        bi('PBE 半局域基底上加入 25% 短程精确交换；HFSCREEN=0.2 Å⁻¹。','Adds 25% short-range exact exchange to PBE; HFSCREEN=0.2 Å⁻¹.'),
        bi('完整周期网格的固定结构基态 SCF','Fixed-geometry ground-state SCF on a regular mesh'),
        bi('从相同结构的 PBE PAW 设置核对 ENCUT、k 密度和 Damped 的电子收敛，不直接套用普通 DFT 的空带设定。','Start with compatible PBE PAW on the same structure. Check cutoff, mesh and Damped convergence.'),
        bi('不与 SOC、D3(BJ) 等叠加；5.4.4 该组合会误用色散参数。不是固定电荷的杂化能带。','Not combined with SOC or D3(BJ); the latter can silently use wrong parameters on 5.4.4. Not a fixed-charge hybrid band calculation.'),
        bi('默认不发 HSE06 标签。','HSE06 tags are off by default.'),base,'Å⁻¹',['LHFCALC','AEXX','https://vasp.at/forum/viewtopic.php?p=25741']),
    card('KPOINTS_SHIFT',bi('手动规则网格 · 额外偏移','Manual regular mesh · extra shift'),
        bi('KPOINTS 第五行的 sᵢ 按 bᵢ/Nᵢ 附加平移；偶数 Monkhorst–Pack 的固有半步不是这个值。',
            'KPOINTS line 5 adds sᵢ times bᵢ/Nᵢ. The intrinsic half-step of an even Monkhorst–Pack grid is separate.'),
        bi('体相或含真空方向的周期层状晶胞','Bulk or a periodic slab cell with a vacuum direction'),
        bi('试验 4 × 4 × 1 网格上的 0.25 0 0；第三轴真空或只分一格时保持 0。其他方向从 0 开始，与零偏移参考对照。',
            'Try 0.25 0 0 on a 4 × 4 × 1 mesh. Keep the vacuum or one-point axis at 0 and compare with the zero-shift reference.'),
        bi('核对是否保持倒格对称性、IBZKPT 和收敛；不改 ISYM。不与本工作台的非零偏移四面体、PARCHG 或 DFPT 组合。',
            'Verify reciprocal symmetry, IBZKPT and convergence. ISYM is unchanged. The template does not combine nonzero shifts with tetrahedra, PARCHG or DFPT.'),
        bi('默认不启用；原文件仍写 0 0 0。','Off by default; original file still reads 0 0 0.'),base,
        bi('各轴网格步长的比例','Fraction of each mesh step'),
        ['https://vasp.at/wiki/KPOINTS#Regular_k-point_mesh','https://vasp.at/wiki/KPOINTS#Symmetry_reduction_of_the_mesh']),
    card('KSPACING',bi('原生间距 · 不生成 KPOINTS','Native spacing · no KPOINTS'),
        bi('VASP 用 max(1, ceil(2π|bᵢ|/KSPACING)) 生成网格；bᵢ 不含 2π。已有 KPOINTS 时忽略 KSPACING 和 KGAMMA。',
            'VASP uses max(1, ceil(2π|bᵢ|/KSPACING)), with bᵢ defined without 2π. KPOINTS in the run directory overrides both KSPACING and KGAMMA.'),
        bi('已知三维周期体相（无真空），静态、固定晶胞原子优化或 DOS','Known periodic 3D bulk without vacuum; static, fixed-cell ionic relaxation or DOS'),
        bi('试算体相先比较 0.23 与 0.18 Å⁻¹；较小值更密。不要作为体系无关的参考。',
            'As a bulk trial compare 0.23 with 0.18 Å⁻¹; smaller makes the mesh denser. Neither is a universal reference.'),
        bi('预览只估对称性约化前的等分数，不是 VASP 实际点。用干净目录、检查 IBZKPT/OUTCAR 和收敛。',
            'Preview estimates full-grid subdivisions, not actual VASP points. Use a clean run directory and verify IBZKPT/OUTCAR and convergence.'),
        bi('VASP 缺 KPOINTS 时的默认值为 0.5；工作台不默认切换到原生模式。','VASP defaults to 0.5 if KPOINTS is absent; Workbench does not select native mode by default.'),base,'Å⁻¹',['KGAMMA','KPOINTS']),
    card('KGAMMA',bi('原生网格的 Γ 中心','Γ centering for native sampling'),
        bi('勾选写 .TRUE.，包含 Γ 点；取消写 .FALSE.，采用 Monkhorst–Pack 型中心。偶数分割与 Γ 网格不同。',
            'Checked writes .TRUE. and includes Γ; unchecked writes .FALSE. for Monkhorst–Pack centering. Even divisions differ from a Γ grid.'),
        bi('已知三维体相的原生间距预设','Native-spacing preset on known 3D bulk'),
        bi('试算可从 Γ 中心开始。在同一网格密度和同一结构上比较，而非把切中心当作增密。',
            'Start from Γ-centered sampling for a trial. Compare at the same density and geometry; a different center does not refine the mesh.'),
        bi('核对 IBZKPT；工作台原生预设中的四面体积分要求 Γ 中心。已有 KPOINTS 时此项不生效。',
            'Check IBZKPT. This native preset requires Γ-centered sampling for tetrahedra. An existing KPOINTS overrides this setting.'),
        bi('VASP 原生默认 .TRUE.；启用原生模式时工作台明确写入。','VASP native default is .TRUE.; Workbench writes the selected value explicitly in that mode.'),base,'',['KSPACING','ISMEAR']),
    card('ISYM',bi('ISYM · 选择电子计算的对称策略','ISYM · Choose a spatial-symmetry policy'),
        bi('−1 完全关闭对称操作；0 仍利用 k 与 −k 的对应关系。1、2、3 启用对称性，2 节省内存，3 从对称操作后的轨道构造密度。',
            '−1 disables symmetry completely; 0 retains the k ↔ −k reduction. 1, 2 and 3 use spatial symmetry. 2 saves memory; 3 forms density from symmetry-related orbitals.'),
        bi('位置优化 · 畸变候选与高对称参考','Position relaxation · candidate distortion vs symmetric reference'),
        bi('用同一结构的完整精度和一致的 k 网格做参考；若对称性压住了某个畸变，可比较 ISYM = 0 或 −1，不要把默认 2 当作一般推荐。',
            'Start from the full-precision structure and a consistent k mesh. If symmetry suppresses a distortion, compare ISYM = 0 or −1. Do not prescribe 2 universally.'),
        bi('在 OUTCAR 核对群、k 点、变形和力，反铁磁初始 MAGMOM 可降低对称性。磁性续算也需核对原有磁矩设定。',
            'Check the group, k points, distortion and forces in OUTCAR. Antiferromagnetic starting MAGMOM may lower symmetry; review it on magnetic restart too.'),
        bi('普通 PAW 通常 2；杂化默认 3。表单留空不写。','Usually 2 for PAW; 3 by default for hybrids. The form omits it by default.'),base,'',['SYMPREC','MAGMOM']),
    card('SYMPREC',bi('SYMPREC · 对称性识别容差','SYMPREC · Symmetry recognition tolerance'),
        bi('较大值更容易把近似等价的位点归为等价；较小值可避免把实际畸变忽略，也可能将舍入误差误作低对称。',
            'Larger tolerances group nearly equivalent sites more readily. A smaller value can preserve a true distortion or mistake rounding for lower symmetry.'),
        bi('微小畸变晶胞 · 核对坐标精度','Slightly distorted cell · check coordinate precision'),
        bi('以 1E−5 作对照，再试 1E−6。先用高精度 POSCAR 并核对 MAGMOM，不用提高容差来修复不正确的晶胞。',
            'Compare 1E−5 and 1E−6 using a high-precision POSCAR and verified MAGMOM. Do not use a looser tolerance to repair a wrong cell.'),
        bi('对照 OUTCAR 中的空间群和不可约 k 网格，并复查能量和力。关闭空间对称性时此预设不写容差。',
            'Compare the reported symmetry and irreducible mesh, then recheck energy and forces. This preset omits the tolerance when spatial symmetry is off.'),
        '1E−5',base,'',['ISYM','POSCAR']),
    card('IBRION',bi('IBRION · Γ 点有限差分方法','IBRION · Γ finite-difference method'),
        bi('5 对自由笛卡尔分量逐一位移，6 只做对称不等价位移。只有 5 支持冻结分量，Direct 坐标后的 T/F 仍表示笛卡尔方向。',
            '5 displaces each free Cartesian component; 6 exploits symmetry-equivalent displacements. Only 5 honors selective components, which are Cartesian even with Direct positions.'),
        bi('体相 Γ 振动与固定部分原子的薄层振动','Bulk Γ vibrations vs slab vibrations with fixed atoms'),
        bi('无冻结的高对称晶体先试 6；固定薄层底部时用 5。对 2 个全自由原子，NFREE = 2 在不约简时有 12 个位移构型，不含参考构型。',
            'Start with 6 for an unconstrained high-symmetry crystal. For a slab with fixed bottom atoms use 5. Two free atoms with NFREE = 2 require 12 displacements before reduction, excluding the reference.'),
        bi('检查约束基底、OUTCAR 位移数与残余力。这里只给当前晶胞 Γ 点，计算量上界不能推断运行时间。',
            'Check constraint axes, actual displacements in OUTCAR and residual forces. This is Γ only; a displacement bound is not a runtime estimate.'),
        bi('工作台沿用 6，NFREE = 2。','Workbench keeps 6 and NFREE = 2 by default.'),base,'',['Phonons_from_finite_differences','POTIM','NFREE']),
    card('NFREE',bi('NFREE · 位移模板与步长','NFREE · Stencil and step size'),
        bi('2 用 ±POTIM，4 加 ±2 × POTIM。1 用单边差分，官方不推荐。POTIM 为本任务位移步长，单位 Å。',
            '2 uses ±POTIM; 4 adds ±2 × POTIM. 1 is one-sided and discouraged. POTIM sets the displacement step in Å.'),
        bi('已弛豫 Si · Γ 点频率对照','Relaxed Si · compare Γ frequencies'),
        bi('先试 NFREE = 2 与 0.015 Å，再比较较小步长或 NFREE = 4，保持相同电子收敛与 k 网格。',
            'Try NFREE = 2 and 0.015 Å first, then compare a smaller step or NFREE = 4 at fixed electronic tolerance and k mesh.'),
        bi('核对 OUTCAR 的实际位移、频率对步长和力噪声的敏感性。VASP 可能把过大的 POTIM 调回 0.015 Å。',
            'Check actual displacements and sensitivity to step size and force noise in OUTCAR. VASP can reset excessive POTIM to 0.015 Å.'),
        '2',base,'',['POTIM','Phonons_from_finite_differences']),
    card('LDAU',bi('DFT+U · Dudarev 有效相互作用','DFT+U · Dudarev effective interaction'),
        bi('按 POSCAR 的物种排 LDAUL。每种元素对应一个角动量通道，−1 关闭。LDAUTYPE = 2 取 U − J，本模板把有效值写进 LDAUU，LDAUJ 置零。',
            'Order LDAUL by POSCAR species. Choose one orbital per element, or −1 to skip. LDAUTYPE = 2 uses U − J. Here LDAUU holds the effective value and LDAUJ is zero.'),
        bi('Fe/O/Fe 交错的合成氧化物','Synthetic oxide with Fe/O/Fe sites'),
        bi('仅演示顺序：若拟合给出的 Fe 3d 有效值为 4 eV，氧不修正，得到 LDAUL = 2 −1、LDAUU = 4 0。不可将 4 当成通用值。',
            'Ordering example only: if a fit gives 4 eV for Fe 3d and no correction for O, expect LDAUL = 2 −1 and LDAUU = 4 0. This is not a universal value.'),
        bi('核对 PAW 投影通道、磁序与依据。固定电荷能带要求源自洽与路径均保留足够的 LMAXMIX，d 取 4、f 取 6。不要跨不同有效 U 比较总能。',
            'Check PAW channels, spin order and provenance. For fixed-density bands keep sufficient LMAXMIX in both the SCF and path steps: 4 for d or 6 for f. Do not compare total energies across different Ueff.'),
        '.FALSE.',base,'eV',['LDAUTYPE','LDAUL','LDAUU','LDAUJ','LMAXMIX']),
    card('LDIPOL',bi('LDIPOL · 中性薄层偶极修正','LDIPOL · Neutral slab dipole correction'),
        bi('IDIPOL 沿指定晶格矢量修正能量，LDIPOL 额外修正势和力。DIPOL 是导出的分数坐标系中的参考中心，不是真空厚度。',
            'IDIPOL selects the lattice vector for the energy correction. LDIPOL also corrects potential and forces. DIPOL is a center in exported direct coordinates, not the vacuum thickness.'),
        bi('单面吸附的中性薄层','Neutral slab with one-sided adsorption'),
        bi('若真空沿垂直的 c 且薄层质心在盒中心，可试 IDIPOL = 3 和 DIPOL = 0.5 0.5 0.5。先关闭修正预收敛电子态。',
            'With perpendicular c along the vacuum and the slab mass centered, try IDIPOL = 3 and DIPOL = 0.5 0.5 0.5. Preconverge electronic states without the correction.'),
        bi('增厚真空后比较势平台和力，确认修正收敛。带电体系受晶胞形状限制，不用本模板。',
            'Increase vacuum, compare potential plateaus and forces, and check convergence. Charged cells have shape restrictions and are outside this preset.'),
        '.FALSE.',base,'',['IDIPOL','DIPOL','Electrostatic_corrections']),
    card('LVHAR',bi('LOCPOT · 选择需要的局域势','LOCPOT · Choose the local potential'),
        bi('LVHAR 写离子与 Hartree 势；LVTOT 还含交换关联项。两者写同一个文件，不会得到两份势。',
            'LVHAR writes ionic plus Hartree potential. LVTOT includes exchange-correlation too. Both target one file, not two independent grids.'),
        bi('表面功函数 · 已收敛薄层','Surface work function · converged slab'),
        bi('先试 LVHAR = .TRUE.。沿表面法向平均，分两侧寻找真空平台，并减去同次计算的费米能。',
            'Try LVHAR = .TRUE. Average along the surface normal, find a vacuum plateau on each side, and subtract the Fermi energy from the same run.'),
        bi('检查真空厚度、偶极和平台平坦度；没有平台时不报告功函数。5.4.4 不能启用 LVACPOTAV。',
            'Check vacuum, dipole and plateau flatness. Do not report a work function without a plateau. LVACPOTAV is not available in 5.4.4.'),
        '.FALSE.',base,'eV',['LVTOT','LOCPOT','Computing_the_work_function']),
    card('LAECHG',bi('LAECHG · 为 Bader 划分准备密度','LAECHG · Prepare densities for Bader partitioning'),
        bi('在 PAW 细网格重构芯密度 AECCAR0、原子价密度叠加 AECCAR1、自洽价密度 AECCAR2。它们不是各原子净电荷。',
            'Reconstruct core (AECCAR0), superposed atomic valence (AECCAR1) and SCF valence (AECCAR2) densities on the fine PAW grid. They are not net atomic charges.'),
        bi('NaCl · 固定几何自洽计算','NaCl · fixed-geometry SCF'),
        bi('同时启用 LAECHG、LCHARG。外部划分价密度 CHGCAR 时，可用同次计算 AECCAR0 + AECCAR2 作为参考，勿加 AECCAR1。',
            'Enable LAECHG and LCHARG together. For external partitioning of CHGCAR, use AECCAR0 + AECCAR2 from that run as reference. Do not add AECCAR1.'),
        bi('核对晶胞和网格一致性；增加 NGXF、NGYF、NGZF 对照积分与原子电荷，另核实势的 ZVAL。',
            'Match cells and grids. Increase NGXF, NGYF and NGZF to compare integrals and charges. Verify ZVAL from your potentials.'),
        '.FALSE.',bi('5.4.4 和 6.x；传统 CHGCAR 模板，Bader 后处理另备。','5.4.4 and 6.x; legacy CHGCAR preset. Bader analysis is separate.'),'',['CHGCAR','NGXF','https://theory.cm.utexas.edu/henkelman/code/bader/']),
    card('LELF',bi('LELF · 电子局域函数','LELF · Electron localization'),
        bi('ELFCAR 写电子局域函数。它不是电荷密度，不能直接积分成电荷。共线双自旋结果按上、下顺序分块。',
            'ELFCAR contains the electron localization function, not a density to integrate for charge. Collinear spin channels are written up then down.'),
        bi('晶体硅 · 比较共价键区域','Bulk Si · compare covalent bond regions'),
        bi('先用 LELF = .TRUE.、KPAR = 1，沿 Si–Si 键比较截面；可对照 PREC = High 检查网格混叠。',
            'Start with LELF = .TRUE. and KPAR = 1. Compare sections along a Si–Si bond and try PREC = High to check grid aliasing.'),
        bi('用同一网格和自旋通道比较。5.4.4 保守起点 NPAR = 1 并非所有版本的硬性要求；不要同时填 NCORE 和 NPAR。',
            'Compare like grids and spin channels. The conservative 5.4.4 starting point NPAR = 1 is not a universal requirement. Do not set both NCORE and NPAR.'),
        '.FALSE.',bi('5.4.4 和 6.x 预设限单 k 点并行组和共线计算。','5.4.4 and 6.x preset: one k-point group and collinear spins.'),'',['ELFCAR','NPAR','KPAR','https://vasp.at/forum/viewtopic.php?t=20756']),
    card('LOPTICS',bi('LOPTICS · 独立粒子介电谱','LOPTICS · Independent-particle dielectric spectrum'),
        bi('电子基态之后计算频率相关介电张量。NBANDS 控制能带总数，NEDOS 控制频率采样，CSHIFT 给出洛伦兹展宽。不是激子计算。',
            'Evaluate the frequency-dependent dielectric tensor after the electronic ground state. NBANDS sets the total bands, NEDOS the frequency sampling and CSHIFT the Lorentzian width. No excitonic effects.'),
        bi('半导体 · 固定结构和致密 k 网格','Semiconductor · fixed geometry and dense mesh'),
        bi('若同体系默认 NBANDS 为 32，可比较 64、96；NEDOS 先试 2000、CSHIFT 试 0.1 eV。仅为收敛试算。',
            'For a default NBANDS of 32, compare 64 and 96. Start with NEDOS = 2000, CSHIFT = 0.1 eV. These are convergence trials.'),
        bi('对照介电谱峰位与静态极限；ISMEAR = 0 还叠加 SIGMA 展宽。独立检查空带、k 点和频率网格。',
            'Compare peak positions and the static limit. ISMEAR = 0 adds Gaussian broadening via SIGMA. Check empty bands, k points and frequency sampling independently.'),
        '.FALSE.',bi('5.4.4 可用。与四面体积分组合要求 ≥ 6.3。','Available in 5.4.4. With tetrahedron integration, requires ≥ 6.3.'),'eV · CSHIFT',['NBANDS','NEDOS','CSHIFT']),
    card('LPARD',bi('LPARD · 能带分波电荷（PARCHG）','LPARD · Band-decomposed charge (PARCHG)'),
        bi('用同条件收敛 WAVECAR 的指定价带或导带波函数，在细 FFT 网格上写出分波密度。IBAND 只按实际能带编号选带，不按能量或单独 k 点选择。',
            'Use selected orbitals from a matching converged WAVECAR to write partial densities on the fine FFT grid. IBAND selects actual band indices, not an energy interval or an individual k point.'),
        bi('示例：已收敛晶体 · 分开观察两个指定带','Example: converged crystal · compare two separate bands'),
        bi('只有当源 EIGENVAL 指出目标正是第 4、5 带时，才试 IBAND = 4 5。LSEPB 开启时分别输出 PARCHG.0004.ALLK 和 PARCHG.0005.ALLK；关闭时合写 PARCHG。',
            'If the source EIGENVAL identifies bands 4 and 5, try IBAND = 4 5. Enable LSEPB for PARCHG.0004.ALLK and PARCHG.0005.ALLK, or leave it off for one PARCHG.'),
        bi('用独立目录和源 WAVECAR 副本，核对源 KPOINTS（含实际不可约 k 点）、ENCUT、ISYM、ISPIN、能带总数和势。不要把分波密度当作完整自洽电荷。共线磁性第二块是磁化密度。',
            'Use a separate directory and a copy of WAVECAR. Match KPOINTS (including actual irreducible points), ENCUT, ISYM, ISPIN, band count and potentials. Partial density is not the full SCF charge; the second block for collinear spin is magnetization density.'),
        bi('关闭；启用后必填编号，默认不分带。','Off; select indices when enabled. By default, bands are combined.'),
        bi('5.4.4 与所列 6.x；传统 PARCHG，无插件，仅共线。','5.4.4 and listed 6.x; legacy PARCHG, no plugin, collinear only.'),'',['IBAND','LSEPB','PARCHG','WAVECAR']),
    card('LEPSILON',bi('LEPSILON · DFPT 静态介电与 Born 有效电荷','LEPSILON · DFPT static dielectric and Born charges'),
        bi('Sternheimer 线性响应提供离子钳制的静态介电张量和 Born 动力学电荷，不做 LOPTICS 的频率谱。LRPA = .FALSE. 含 Hartree 和交换关联局域场项。',
            'Sternheimer linear response gives the ion-clamped static dielectric tensor and dynamical Born charges, not the LOPTICS frequency spectrum. LRPA = .FALSE. includes Hartree and exchange-correlation local fields.'),
        bi('体相 MgO · 非磁性绝缘体','Bulk MgO · nonmagnetic insulator'),
        bi('可用 Gamma 6 × 6 × 6、EDIFF = 1E−8 eV、ISMEAR = 0、SIGMA = 0.05 eV 试算，不为此增加空带。核实占据和带隙，用更密 k 网格、不同截断能复核。',
            'Try Gamma 6 × 6 × 6, EDIFF = 1E−8 eV, ISMEAR = 0 and SIGMA = 0.05 eV without adding extra empty bands. Verify gap and occupations, then compare denser meshes and cutoff values.'),
        bi('在 OUTCAR 核对含 DFT 局域场的静态张量和逐原子 Born 张量；检查预期晶体对称性及有效电荷的声学求和规则。相对介电张量无量纲，Born 电荷以 e 为单位；本流程无离子贡献。',
            'Read the static tensor with DFT local fields and the site-resolved Born tensors in OUTCAR. Check expected symmetry and the Born-charge acoustic sum rule. The dielectric tensor is dimensionless and the Born charges are in e. No ionic contribution is requested.'),
        bi('关闭；启用时固定 LRPA = .FALSE.','Off; when enabled, sets LRPA = .FALSE.'),
        bi('5.4.4 与所列 6.x，无插件；本模板限 PAW LDA/PBE/PBEsol、非磁中性三维有带隙体相。','5.4.4 and listed 6.x, no plugin. This preset limits scope to PAW LDA/PBE/PBEsol and neutral nonmagnetic gapped bulk.'),
        '',['LRPA','Electric_field_response_from_density-functional-perturbation_theory','https://vasp.at/tutorials/latest/phonon/part2/']),
    card('ISTART',bi('ISTART · 电子态续算','ISTART · Seed an electronic restart'),
        bi('ISTART 选择是否读取 WAVECAR 及平面波基组策略，ICHARG 决定初始密度。LCHARG 和 LWAVE 仅控制本步输出。',
            'ISTART controls WAVECAR reuse and the plane-wave basis. ICHARG chooses the initial density. LCHARG and LWAVE only control this run’s output.'),
        bi('已收敛后加密 k 网格','Densify a mesh after SCF'),
        bi('保持结构、势和自旋一致，可用 0 / 1 从 CHGCAR 再自洽。相同 k 点和带数可试 1 / 0 从 WAVECAR 取波函数；续变胞固定基组选 2 / 0。',
            'With matching geometry, potentials and spin, use 0 / 1 for SCF from CHGCAR. For matching k points and bands try 1 / 0 from WAVECAR. To resume a cell relaxation at constant basis use 2 / 0.'),
        bi('ISTART = 1 或 2 时检查 OUTCAR 是否回退到从头计算。ISTART = 3 需要波函数和 TMPCAR。波函数通常来自 WAVECAR（6.5 起启用 LH5 时核对 vaspwave.h5 的 /wave），缺失或不匹配会中止计算。核对 LMAXMIX。电子态续算不保证轨迹连续。固定密度路径使用独立的能带任务。',
            'For ISTART = 1 or 2, check OUTCAR for fallback to a fresh start. ISTART = 3 needs matching wavefunctions and TMPCAR. Check WAVECAR or, from 6.5 with LH5 enabled, /wave in vaspwave.h5. Missing or inconsistent files stop the run. Verify LMAXMIX. Electronic seeds do not restore a trajectory. Use Bands for a fixed-density path.'),
        bi('有 WAVECAR 时通常 1，否则 0。','Normally 1 with WAVECAR, otherwise 0.'),base,'',['ICHARG','WAVECAR','TMPCAR','CHGCAR','LMAXMIX']),
    card('EDIFFG',bi('EDIFFG · 用力判断弛豫','EDIFFG · Relax by force'),
        bi('负值按所有离子的力范数判断停机；正值比较相邻离子步的能量。与电子收敛 EDIFF 不同。',
            'A negative threshold tests the force norm on every ion; a positive one tests the energy change between ionic steps. EDIFF controls electronic convergence instead.'),
        bi('晶体硅 · 定胞原子弛豫','Bulk Si · fixed-cell relaxation'),
        bi('试填 |EDIFFG| = 0.02，预览应为 EDIFFG = −0.02。非分子动力学判据。',
            'Try 0.02 in |EDIFFG|. Expect −0.02 in INCAR. This is not a molecular dynamics criterion.'),
        bi('复查末步最大残余力；收紧到 0.01 后比较键长与能量，确认不是因为达到 NSW 才停止。',
            'Check the largest residual force. Repeat at 0.01 and compare bond lengths and energy. Rule out hitting NSW.'),
        bi('10 × EDIFF（能量判据）','10 × EDIFF (energy criterion)'),base,'eV/Å'),
    card('PSTRESS',bi('PSTRESS · 施加静水压力','PSTRESS · Hydrostatic pressure'),
        bi('正值对应压缩。工作台按 GPa 接受外压，INCAR 使用 kbar。',
            'Positive values compress the cell. Workbench accepts GPa and writes kbar in INCAR.'),
        bi('块体晶体 · 变胞优化或 Langevin NpT','Bulk crystal · cell relaxation or Langevin NpT'),
        bi('ISIF = 3 时，对照 0 和 2 GPa；后者写入 20 kbar。ISIF = 4 固定体积。',
            'With ISIF = 3, compare 0 and 2 GPa. The latter writes 20 kbar. ISIF = 4 fixes the volume.'),
        bi('加大 ENCUT 后复核平衡体积和应力，避免把基组不充分造成的 Pulay 应力当成外压。',
            'Raise ENCUT and recheck volume and stress. Distinguish Pulay stress from external pressure.'),
        '0 kbar',base,'GPa → kbar',['ISIF']),
    card('POTIM',bi('POTIM · 先看任务，再看单位','POTIM · Check the task before the units'),
        bi('IBRION = 0 时是时间步长；IBRION = 5 或 6 时是有限差分位移。两者不可互换。',
            'IBRION = 0 uses a time step; IBRION = 5 or 6 uses a finite-difference displacement. They are not interchangeable.'),
        bi('晶体硅 · NVE 或 Γ 点声子','Bulk Si · NVE or Γ phonons'),
        bi('NVE 可试 1 fs；Γ 点声子可试 0.015 Å。含氢等快振动体系需单独检查。',
            'Try 1 fs for NVE or 0.015 Å for Γ phonons. Recheck the time scale for fast vibrations such as H stretches.'),
        bi('对相同初态和物理时长，将 NVE 步长减半比较能量漂移；声子则改变位移比较频率。',
            'Halve the NVE step for the same initial state and duration, then compare energy drift. For phonons, vary the displacement and compare frequencies.'),
        bi('MD 必填；IBRION = 5 或 6 默认 0.015 Å','Required in MD; 0.015 Å for IBRION = 5 or 6'),base,'fs / Å'),
    card('NEDOS',bi('NEDOS · 分辨窄峰','NEDOS · Resolve narrow peaks'),
        bi('控制态密度的能量网格点数。增加点数不会自动加密 k 网格。',
            'Sets the DOS energy grid size. More points do not refine your k mesh.'),
        bi('过渡金属氧化物 · 投影态密度','Transition-metal oxide · projected DOS'),
        bi('固定能量区间，先试工作台起点 2001，再试 4001。','Fix the energy window. Try the Workbench starting value 2001, then 4001.'),
        bi('检查积分态密度的台阶能否对应到峰；另行收敛 k 网格与展宽。',
            'Match steps in the integrated DOS to resolved peaks. Converge the k mesh and smearing separately.'),
        '301',base,'',['EMIN','EMAX','DOSCAR']),
    card('EMIN',bi('EMIN · 从费米能换算下限','EMIN · Convert the lower bound'),
        bi('DOS 下限采用计算本身的能量标尺（eV），不是相对费米能 E − E_F，也不是真空能级。自动模式不添加边界，附加项除外。',
            'Use the run’s energy scale in eV, not E − E_F or a vacuum reference. Auto adds no bounds of its own. Extra tags still apply.'),
        bi('手算示例 · 静态态密度','Hand example · static DOS'),
        bi('若同一体系可比的自洽计算给出 E_F = 5 eV，要看相对区间 [−2, 3] eV，手动填写 EMIN = 3、EMAX = 8。',
            'For E_F = 5 eV from a matching SCF run, a relative window of [−2, 3] eV gives EMIN = 3 and EMAX = 8 in Manual.'),
        bi('按本次 DOSCAR 的实际费米能复核覆盖范围。未知时先用自动范围，不要把 E_F 设想为零。',
            'Check coverage against the actual Fermi energy in DOSCAR. If unknown, start with Auto rather than assuming E_F = 0.'),
        bi('最低 Kohn–Sham 本征值以下','Below the lowest Kohn–Sham eigenvalue'),base,'eV',['EMAX','NEDOS','DOSCAR']),
    card('EMAX',bi('EMAX · 上限与网格间距','EMAX · Upper bound and spacing'),
        bi('在手动模式下，EMAX 必须大于 EMIN。能窗加宽但点数不变时，能量采样变粗。',
            'Manual requires EMAX above EMIN. A wider window with the same point count coarsens energy sampling.'),
        bi('手算示例 · 含两端点的均匀网格','Hand example · uniform grid including both ends'),
        bi('EMIN = 3、EMAX = 8、NEDOS = 501，估算间距为 (8 − 3) / (501 − 1) = 0.01 eV。',
            'EMIN = 3, EMAX = 8 and NEDOS = 501 give a nominal spacing of (8 − 3) / (501 − 1) = 0.01 eV.'),
        bi('以 DOSCAR 中实际相邻能量差为准。加大上限不会增加空带数；还需核对 NBANDS、k 网格和展宽。',
            'Read actual spacing from adjacent DOSCAR energies. A larger upper bound adds no empty bands. Verify NBANDS, k mesh and smearing.'),
        bi('最高 Kohn–Sham 本征值以上','Above the highest Kohn–Sham eigenvalue'),base,'eV',['EMIN','NEDOS','DOSCAR']),
    card('LORBIT',bi('LORBIT · 轨道投影','LORBIT · Orbital projections'),
        bi('勾选轨道投影写入 LORBIT = 11，使用投影子给出分原子和轨道的权重，无需 RWIGS。',
            'Selecting Orbital projections writes LORBIT = 11 for site and orbital weights using projectors, without RWIGS.'),
        bi('静态 DOS 或非自洽能带','Static DOS or non-SCF bands'),
        bi('在致密网格上读取 DOSCAR 的投影态密度。在路径上用 PROCAR 查看能带权重，另备自洽费米能。',
            'Use DOSCAR for projected DOS on a dense mesh. Use PROCAR for band weights on a path with a separate SCF Fermi reference.'),
        bi('检查投影列、原子顺序和自旋通道。权重用于定性比较，不等同于原子净电荷。',
            'Check orbital columns, site order and spin channels. Weights are qualitative, not atomic net charges.'),
        '0',base,'',['DOSCAR','PROCAR','RWIGS']),
    card('LCHARG',bi('LCHARG · 保留电荷密度','LCHARG · Keep charge density'),
        bi('控制电荷密度输出。做固定密度能带时，先在规则网格上做静态自洽。',
            'Controls charge-density output. For fixed-density bands, first converge a static calculation on a regular mesh.'),
        bi('静态自洽后接能带','Static SCF followed by bands'),
        bi('静态自洽用 LCHARG = T、LH5 = F。依赖动能密度的 meta-GGA 从 6.6.0 起还要保留同次输出的 TAUCAR。',
            'Use LCHARG = T and LH5 = F for static SCF. From 6.6.0, also keep TAUCAR from that run for meta-GGAs that use kinetic-energy density.'),
        bi('核对结构、势和 LMAXMIX。不要把 MD 的外推密度用于固定密度能带。杂化泛函请使用规则网格与附加路径。',
            'Match the structure, potentials and LMAXMIX. Avoid extrapolated MD density for fixed-density bands. Use a regular mesh with an added path for hybrids.'),
        bi('通常 .TRUE.；6.0–6.4.2 为 .NOT. LH5','Usually .TRUE.; .NOT. LH5 in 6.0–6.4.2'),base,'',['CHGCAR','ICHARG','LH5','LCHARGH5','TAUCAR','LTAU','Band-structure_calculation_using_DFT','Band-structure_calculation_using_hybrid_functionals']),
    card('LWAVE',bi('LWAVE · 保留波函数','LWAVE · Keep wavefunctions'),
        bi('控制计算结束时的波函数输出。工作台默认关闭以节省磁盘空间。',
            'Controls wavefunction output at the end of a run. Workbench starts with it off to save space.'),
        bi('波函数续算','Restart from wavefunctions'),
        bi('传统格式下打开 LWAVE 并核对 WAVECAR。续算需另配 ISTART，不能用 WAVECAR 代替 CHGCAR。',
            'Enable LWAVE with legacy output and verify WAVECAR. Configure ISTART separately for a restart. WAVECAR does not replace CHGCAR.'),
        bi('检查 k 点、能带数、自旋、磁盘空间及格式。工作台不读取波函数正文。',
            'Check k points, band count, spin, disk space and format. Workbench does not read wavefunction data.'),
        '.TRUE.',base,'',['WAVECAR','ISTART','LH5']),
    card('ALGO',bi('ALGO · 电子迭代策略','ALGO · Electronic solver'),
        bi('选择电子最小化算法。更快的每步迭代不一定更稳定。','Selects an electronic minimization method. Faster iterations can be less robust.'),
        bi('常规 PBE 晶体静态计算','Static calculation for a PBE crystal'),
        bi('先用 Normal 建立基准，再与 Fast 比较。杂化泛函不要使用 VeryFast。',
            'Use Normal as a reference, then compare Fast. Avoid VeryFast for a hybrid functional.'),
        bi('同一初态比较电子残差、最终能量与力，检查是否达到 NELM 上限。',
            'Use the same initial state. Compare residuals, final energies and forces, and check whether NELM was reached.'),
        'Normal',bi('Fast 和 VeryFast 的实现在 VASP 6 有变化。','Fast and VeryFast changed in VASP 6.')),
    card('LASPH',bi('LASPH · PAW 球内的非球形修正','LASPH · Aspherical PAW corrections'),
        bi('考虑 PAW 球内电子密度梯度的非球形贡献。','Includes non-spherical density-gradient contributions inside PAW spheres.'),
        bi('磁性过渡金属氧化物 · DFT+U','Magnetic transition-metal oxide · DFT+U'),
        bi('勾选 LASPH 写入 .TRUE.；同组能量比较使用相同设置。','Check LASPH to write .TRUE. Use the same setting for all energies being compared.'),
        bi('保持势、U 和初始磁序不变，复核相对能量和磁矩。','At fixed potentials, U and starting spin order, recheck relative energies and magnetic moments.'),
        '.FALSE.',base),
    card('ADDGRID',bi('ADDGRID · 降低力噪声','ADDGRID · Check force noise'),
        bi('为增广电荷的积分增加辅助网格，有时能减少力噪声。','An extra grid for augmentation charges can reduce noise in forces.'),
        bi('块体晶体 · 有限差分振动','Bulk crystal · finite displacements'),
        bi('以相同的正负位移分别测试不指定与 .TRUE. 两组。','Compare omission and .TRUE. for the same pair of positive and negative displacements.'),
        bi('比较力差和模态频率。若结果对网格敏感，单独收敛截断能和网格。','Compare force differences and mode frequencies. Converge cutoff and grids independently if sensitive.'),
        '.FALSE.',base),
    card('METAGGA',bi('METAGGA · 识别 R2SCAN 补丁','METAGGA · Verify the R2SCAN patch'),
        bi('选择 meta-GGA 泛函。5.4.4 有 SCAN 并不意味着有 R2SCAN。','Selects a meta-GGA functional. Support for SCAN in 5.4.4 does not imply support for R2SCAN.'),
        bi('晶体硅 · 泛函对照试算','Bulk Si · comparing functionals'),
        bi('核实补丁后，才在附加项试用 METAGGA = R2SCAN。','Only after verifying support, try METAGGA = R2SCAN in Extra tags.'),
        bi('核对势文件所需动能密度信息、LASPH、实际使用的泛函和网格收敛。','Check kinetic-energy density data in the potentials, LASPH, the reported functional and grid convergence.'),
        bi('未设置 METAGGA、GGA 和 XC 时，按 POTCAR 中的 LEXCH 选取泛函。','Without METAGGA, GGA or XC, the functional follows LEXCH in POTCAR.'),
        bi('R2SCAN：5.4.4 补丁 4 或 ≥ 6.2.0。R2SCANL：≥ 6.4.0。','R2SCAN: 5.4.4 patch 4 or ≥ 6.2.0. R2SCANL: ≥ 6.4.0.'),'',['LASPH']),
    card('IVDW',bi('IVDW · 色散修正','IVDW · Dispersion correction'),
        bi('为选定的交换关联泛函增加色散项。阻尼方案和可用参数取决于泛函。','Adds a dispersion term. Damping and available parameters depend on the functional.'),
        bi('层状材料 · 层间距','Layered materials · interlayer spacing'),
        bi('以 PBE 为例，比较无修正与 12（D3/BJ）的层间距；11 为 D3 零阻尼。','For PBE, compare interlayer distances without a correction and with 12 (D3/BJ). Use 11 for zero damping.'),
        bi('固定基组与采样，核对方法、泛函和层间作用的参考结果。','Keep basis and sampling fixed. Check the functional and compare against a reference for interlayer binding.'),
        '0',bi('11/12 自 5.3.4 起。以下需外部库：13 为 DFT-D4（6.2 起），14 为 libMBD（6.4.3 起），15 为 simple-DFT-D3（6.6 起）。','11/12 start at 5.3.4. External libraries: 13 requires DFT-D4 (6.2+), 14 libMBD (6.4.3+), 15 simple-DFT-D3 (6.6+).'),'',['DFT-D4']),
    card('LH5',bi('LH5 · 输出格式与后续步骤','LH5 · Output format and next steps'),
        bi('启用后电荷和波函数使用 HDF5 容器，原有文件可能不再产生。编译状态选择框本身不会写入标签。',
            'Enabling this tag redirects charge and wavefunction data to HDF5. The build selector does not itself write a tag.'),
        bi('自洽计算后接能带路径','SCF followed by a band path'),
        bi('5.4.4 中省略 LH5。要为后续任务保留传统 CHGCAR，启用 LCHARG 并关闭 LH5。6.5 起，另设 LCHARGH5 = T 可同时保存 /charge，仍需传统文件续算密度。',
            'Omit LH5 on 5.4.4. For a legacy CHGCAR, enable LCHARG and disable LH5. From 6.5, add LCHARGH5 = T to also write /charge. A density restart still needs CHGCAR.'),
        bi('检查实际可执行文件及下游读取方式，不要只看版本号。','Verify both the executable and the downstream reader, not only the version number.'),
        bi('受支持版本默认 .FALSE.','.FALSE. on supported versions'),
        bi('LH5 要求 ≥ 6.0 和 HDF5 支持。自 6.2 起可查 -DVASP_HDF5。','LH5 requires ≥ 6.0 and HDF5 support. Check -DVASP_HDF5 from 6.2.'),'',['Precompiler_flags','Restart_and_output_files_cheat_sheet']),
    card('LWANNIER90',bi('LWANNIER90 · 确认接口','LWANNIER90 · Verify the interface'),
        bi('启用向 Wannier90 传递数据的接口。编译状态与实际 INCAR 开关分开设置。','Enables the Wannier90 interface. Build availability is separate from the INCAR switch.'),
        bi('晶体能带插值','Crystal band interpolation'),
        bi('先确认接口，再在附加项中设置 LWANNIER90 = .TRUE.，并单独准备投影与能窗。',
            'Verify the interface before setting LWANNIER90 = .TRUE. in Extra tags. Prepare projections and energy windows separately.'),
        bi('核对链接的库、k 网格、能带数和生成的接口文件；与直接计算的能带交叉验证。',
            'Check library linkage, k mesh, band count and interface files. Compare interpolated bands against directly calculated bands.'),
        '.FALSE.',bi('5.4.4 和 6.x 均需核对接口是否已编译。','Check compiled interface support for both 5.4.4 and 6.x.'),'',['Precompiler_flags'])
];

// Read only the generated one-tag-per-line INCAR, including validated Extra tags.
// This is guidance, not a result parser or a list of files to add to the ZIP.
export function vaspOutputGuide({incar,files,pot,dosGrid,response,k,workflow,md,manualPartial,compatibility},tr){
    if(workflow?.folders)return {
        exported:files.map(f=>f.name),
        needs:[tr('为每个目录提供同一套许可 POTCAR。不是自动运行。','Use the same licensed POTCAR datasets in each folder. Nothing is run automatically.')],
        outputs:workflow.folders.map(folder=>[folder+'/OUTCAR',workflow.kind==='berry'?
            tr('离子/电子偶极；按极化量子对齐连续绝缘路径上的分支。','Ionic/electronic dipoles; align the polarization-quantum branch along a continuous insulating path.'):
            tr('静态应力，kbar；同分量、同符号约定。','Static stress in kbar; compare the same component and sign convention.')]),
        grid:'',sampling:tr('每组使用同一个显式 Γ 网格。不是结果解析。','Every run uses the same explicit Γ mesh. This is not output analysis.')
    };
    const tags=Object.fromEntries(Array.from(incar.matchAll(/^(\w+)\s*=\s*(.+)$/gm),m=>[m[1],m[2].trim()]));
    const on=key=>/^(?:T|TRUE|\.T(?:RUE)?\.)$/i.test(tags[key]);
    const bands=tags.ICHARG==='11',fixed=tags.NSW==='0'&&!bands;
    const density=vaspDensityPlan(tags,compatibility);
    const needs=[pot.checked?
        tr('POTCAR · 已核对元素顺序，仍需自备授权文件。','POTCAR · Element order checked. Supply the licensed file.'):
        tr('POTCAR · 仅有元素清单。请自备授权文件，核对顺序、势版本和 ENMAX。','POTCAR · Element list only. Supply the licensed file and check order, variants and ENMAX.')];
    if(bands)needs.push(tr('CHGCAR · ICHARG = 11 需要匹配的自洽密度。核对结构、势和 LMAXMIX；本步输出不能替代输入。',
        'CHGCAR · ICHARG = 11 needs a matching SCF density. Check structure, potentials and LMAXMIX. Output cannot replace input.'));
    if(density.tauInput)needs.push(tr('TAUCAR · 动能密度须与 CHGCAR 来自同一次收敛的规则网格自洽。不能只提供 vaspwave.h5。',
        'TAUCAR · Use kinetic-energy density from the same converged regular-mesh SCF run as CHGCAR. A vaspwave.h5 file alone is insufficient.'));
    if(tags.ICHARG==='1')needs.push(tr('CHGCAR · 核对结构、原子顺序、势、自旋和 LMAXMIX。ICHARG = 1 会更新密度。',
        'CHGCAR · Match geometry, atom order, potentials, spin and LMAXMIX. ICHARG = 1 updates the density.'));
    if(density.tauSeed)needs.push(tr('TAUCAR · 可选初值。缺少时从空动能密度开始，在自洽过程中更新。',
        'TAUCAR · Optional seed. Without it, the initially empty kinetic-energy density updates during SCF.'));
    const seed=density.waveSeed==='vaspwave.h5'?'vaspwave.h5 (/wave)':'WAVECAR';
    if(Number(tags.ISTART)===3)needs.push(tr(
        'ISTART = 3 · 自备上一次计算中匹配的 '+seed+' 和 TMPCAR，缺失或不一致会中止计算。工作台未核验这两个文件。电子态续算不恢复离子速度或控温器状态。',
        'ISTART = 3 · Supply matching '+seed+' and TMPCAR from the previous run. Missing or inconsistent files stop the run. Neither file was verified. Electronic restart does not restore ionic velocities or thermostat state.'));
    else if(response?.kind==='parchg'||manualPartial)needs.push(tr(
        'WAVECAR · 自备源固定几何自洽的收敛副本，核对结构、势、ENCUT、对称性、k 点、自旋及带数。用独立目录保护源结果，工作台未读取文件。',
        'WAVECAR · Supply a converged copy from the matching fixed-geometry SCF. Verify structure, potentials, ENCUT, symmetry, k points, spin and bands. Protect the original run in a separate directory. File not read.'));
    else if([1,2].includes(Number(tags.ISTART)))needs.push(md?
        tr('ISTART 仅控制电子初始化。请自备匹配的 '+seed+'。离子速度和控温器状态不能从波函数恢复。',
            'ISTART sets electronic initialization only. Supply a matching '+seed+'. '+seed+' cannot restore ionic velocities or thermostat state.'):
        tr('ISTART 续算 · 需匹配的 '+seed+'，未核验。','ISTART restart · Supply matching '+seed+'. Not verified.'));
    if(response?.kind==='dfpt')needs.push(tr(
        '请先核实实际泛函下有带隙、占据合理及固定几何；不需单独提供波函数。确认势适用，使用干净目录。',
        'Verify a gap, valid occupations and fixed geometry for the actual functional. No separate wavefunctions are required. Check the potentials and use a fresh directory.'));
    if(on('LKPOINTS_OPT')&&!tags.KSPACING_OPT)needs.push(tr('KPOINTS_OPT · 请另备可选网格文件。','KPOINTS_OPT · Supply the optional mesh file separately.'));
    if(manualPartial){
        if(tags.KPUSE)needs.push(tr(
            'KPUSE 将 k 点权重重置为 1。核对两次计算的 k 点和对称性，通常均应设 ISYM = -1。',
            'KPUSE resets k-point weights to 1. Verify the k points and symmetry in both runs, usually with ISYM = -1.'));
        const use=manualPartial==='CHGCAR'?tr(
            'LPARD 后处理只写价电荷，不含增广电荷。此文件不适合作自洽续算的输入。',
            'LPARD postprocessing writes valence density without augmentation charges. Do not use it as an SCF restart.'):tr(
            'LPARD 分波电荷后处理。请核对选带、k 点、输出格式和版本，不会重新自洽。',
            'LPARD charge-density postprocessing. Check bands, k points, output format and version. No new SCF is performed.');
        return {exported:files.map(f=>f.name),needs,outputs:[[manualPartial,use]],grid:'',sampling:''};
    }
    const projected=Number(tags.LORBIT)===11;
    const dos=fixed?tr('静态网格：在「材料分析 → 电子结构与弹性」读态密度，核对费米能和 k 网格收敛。',
        'Static mesh: open Materials analysis → Electrons and elasticity for DOS. Check the Fermi energy and k-mesh convergence.'):
        bands?tr('能带路径不适合算态密度。请另做致密网格自洽计算，使用其费米能。','A band path is unsuitable for DOS. Use the Fermi energy from a separate dense-mesh SCF run.'):
        tr('请另做固定结构的致密网格静态计算，不以多步或位移计算的 DOSCAR 作为最终态密度。',
            'Use a separate static dense mesh at fixed geometry, not a multistep or displaced run, for the final DOS.');
    const pro=projected?tr('LORBIT = 11 · 预计输出轨道权重。在「电子结构与弹性」读投影能带需路径采样与自洽费米能。',
        'LORBIT = 11 · Orbital weights expected. Projected bands in Electrons and elasticity need a path and SCF Fermi reference.'):
        tags.LORBIT!=null||tags.RWIGS!=null?tr('附加投影设置：请核对 LORBIT、RWIGS 与实际列格式。','Custom projections: verify LORBIT, RWIGS and the actual columns.'):
        tr('未请求投影。可在「自旋与输出」开启 LORBIT = 11。','No projections requested. Enable LORBIT = 11 under Spin and output.');
    const output=(key,override,use)=>{
        const mapped=on('LH5');
        if(override&&tags[override]!=null)return key+' = '+tags[key]+' · '+override+' = '+tags[override]+' · '+
            tr('请按版本与编译配置核对传统文件和 vaspwave.h5。','Check legacy files and vaspwave.h5 against the VASP version and build.');
        if(!on(key))return key+' = .FALSE. · '+tr('未请求输出。','Output not requested.');
        if(!mapped)return key+' = .TRUE. · '+use;
        if(override)return tr('LH5 已启用，请按版本核对 vaspwave.h5 和传统文件。','LH5 is enabled. Check vaspwave.h5 and legacy files for this version.');
        return key==='LCHARG'?tr('LH5 已启用，未写出传统 CHGCAR。','LH5 is enabled. No legacy CHGCAR is requested.'):
            tr('LH5 将波函数写至 vaspwave.h5 的 /wave 组。','LH5 writes wavefunctions to /wave in vaspwave.h5.');
    };
    function chargeMeaning(){
        const dynamics=md||tags.IBRION==='0';
        const extrapolated=dynamics?tr('下一步的外推密度，对应 CONTCAR。','Extrapolated density for the next step (CONTCAR). '):'';
        if(on('LHFCALC'))return extrapolated+tr('杂化泛函能带需规则网格配合零权重路径点，或使用支持的 KPOINTS_OPT。不要使用 ICHARG = 11。',
            'For hybrid bands use a regular mesh with zero-weight path points or a supported KPOINTS_OPT workflow. Avoid ICHARG = 11.');
        if(dynamics)return extrapolated+tr('做能带请对选定帧另做规则网格静态自洽。','For bands, run static SCF on a regular mesh for the chosen frame.');
        if(bands)return tr('本步使用固定密度。请保留源自洽文件。','This step uses fixed density. Keep your source SCF files.');
        if(!fixed)return tr('做能带请对目标结构另做规则网格静态自洽。','For bands, run a static regular-mesh SCF calculation on the chosen geometry.');
        if(compatibility?.tauDependent&&!density.tauFile)return tr('此计算没有配套的传统 TAUCAR，不能只靠 CHGCAR 做此泛函的固定密度能带。',
            'Without a matching legacy TAUCAR, CHGCAR alone cannot supply fixed-density bands with this functional.');
        return tr('核对自洽收敛。「差分电荷密度」读取首个总密度网格，差分前需对齐晶胞与网格。',
            'Check SCF convergence. Charge density difference reads the first total-density grid. Align cells and grids before subtraction.');
    }
    const charge=output('LCHARG',!density.modern&&'LCHARGH5',chargeMeaning());
    const outputs=response?.kind==='parchg'?[[response.split?'PARCHG.<band>.ALLK':'PARCHG',response.split?
        tr('每带一个文件，保留所有 k 点；例如 ','One file per selected band, with all k points; e.g. ')+
            'PARCHG.'+String(response.bands[0]).padStart(4,'0')+'.ALLK.':
        tr('所选能带在所有 k 点的合并分波密度，不是完整基态电荷。','Combined partial density for the selected bands across all k points, not the full ground-state charge.')]]:[
        ['DOSCAR',dos+(fixed&&projected?tr(' LORBIT = 11 还提供投影态密度。',' LORBIT = 11 also requests projected DOS.'):'')],
        ['PROCAR',pro],
        ['CHGCAR',charge],
        ['WAVECAR',output('LWAVE',!density.waveRedirect&&'LWAVEH5',tr('供兼容的波函数续算。核对磁盘空间；工作台不解析波函数。',
            'For compatible restarts. Check disk space. Workbench does not parse wavefunctions.'))]
    ];
    if(response?.kind!=='parchg'){
        if(density.tauOutput)outputs.push(['TAUCAR',density.tauFile?
            tr('动能密度。与本次 CHGCAR 一起保留。','Kinetic-energy density. Keep it together with this run’s CHGCAR.'):
            tr('未请求传统文件。需 LCHARG = T、LTAU = T、LH5 = F。','No legacy file requested. Requires LCHARG = T, LTAU = T and LH5 = F.')]);
        if(density.h5Charge||density.h5Wave)outputs.push(['vaspwave.h5',[
            density.h5Charge&&'/charge',density.h5Tau&&'/kinetic_energy_density',density.h5Wave&&'/wave'
        ].filter(Boolean).join(' · ')]);
    }
    if(on('LVHAR')||on('LVTOT'))outputs.push(['LOCPOT',on('LVHAR')?
        tr('静电势 · 离子与 Hartree 项，按表面法向核对真空平台。','Electrostatic · ionic and Hartree terms. Check vacuum plateaus along the surface normal.'):
        tr('总局域势 · 含交换关联。请勿与仅含静电项的势混用。','Total local potential · includes exchange-correlation. Distinguish from electrostatic-only grids.')]);
    if(on('LAECHG'))outputs.push(['AECCAR0 · AECCAR1 · AECCAR2',
        tr('依次为芯、原子价密度叠加、自洽价密度。外部 Bader 准备：核对同次 CHGCAR 和 AECCAR0 + AECCAR2，检查细网格收敛。',
            'Core, superposed atomic valence, and SCF valence. For external Bader analysis check CHGCAR and AECCAR0 + AECCAR2 from the same run. Converge the fine grid.')]);
    if(on('LELF'))outputs.push(['ELFCAR',
        tr('电子局域函数。核对网格与并行参数，双自旋时先上后下。','Electron localization. Check grid and parallelism; spin-up precedes spin-down when polarized.')]);
    if(on('LOPTICS'))outputs.push(['OUTCAR · LOPTICS',
        tr('频率相关介电张量。核对空带、频率网格、展宽和 k 点收敛。','Frequency-dependent dielectric tensor. Check empty bands, frequency sampling, broadening and k-mesh convergence.')]);
    if(response?.kind==='dfpt')outputs.push(['OUTCAR · LEPSILON',
        tr('宏观静态介电张量（含 DFT 局域场，无量纲）、逐原子 Born 有效电荷（e）及适用时的电子压电张量。这里不含离子松弛贡献，也不输出频率谱。',
            'Macroscopic static dielectric tensor (DFT local fields, dimensionless), site-resolved Born effective charges (e), and the electronic piezoelectric tensor where applicable. No ionic relaxation contribution or frequency spectrum.')]);
    if(md?.stages)needs.push(tr('后两段各需上段最终 CONTCAR 中的结构与离子速度。按 MD-PLAN.txt 手工准备下一段 POSCAR。','Each later stage needs the preceding final structure and ion velocities. Prepare its POSCAR from CONTCAR as described in MD-PLAN.txt.'));
    if(workflow?.kind==='npt')outputs.push(['OUTCAR / XDATCAR',tr('运行后核对目标温压、体积振幅与轨迹。','After running, verify target temperature/pressure, volume fluctuations and trajectory.')]);
    else if(md)outputs.push(['OUTCAR / XDATCAR',tr('核对轨迹、温度和能量变化。NBLOCK 影响帧间隔。','Check trajectory, temperature and energy. NBLOCK affects frame spacing.')]);
    if(md)outputs.push(['CONTCAR',tr('核对末帧晶胞、坐标、约束与速度。切换系综时去掉预测校正块。','Verify final lattice, positions, constraints and velocities. Strip predictor-corrector data when changing ensembles.')]);
    const sampling=k?.mode==='native'?tr(
        'KPOINTS 有意省略，并非缺失。目录已有 KPOINTS 时会覆盖该设置；运行后核对实际 IBZKPT / OUTCAR。',
        'KPOINTS is intentionally omitted, not missing. A KPOINTS already in the run directory overrides this setup. Verify the actual IBZKPT / OUTCAR after running.'):'';
    if(sampling)outputs.push(['IBZKPT / OUTCAR',tr('确认实际网格、对称性约化及 VASP 使用的 k 点。','Check the actual mesh, symmetry reduction and k points used by VASP.')]);
    let grid='';
    if(dosGrid){
        const {source,nedos,emin,emax,step,reversed}=dosGrid;
        const origin=source==='additional'?tr('附加项','Extra tags'):source==='manual'?tr('手动','Manual'):tr('自动','Auto');
        const bounds=source==='auto'?'':(' · '+[emin,emax].map(v=>v==null?tr('自动','Auto'):String(v)).join(' … ')+' eV');
        const delta=reversed?tr('反向附加值：按版本核对实际范围','Reversed extra bounds: verify the range for this version'):
            step==null?tr('运行后从 DOSCAR 核对间距','Check spacing in DOSCAR after running'):
            tr('估算 ΔE ≈ ','Nominal ΔE ≈ ')+Number(step.toPrecision(6))+' eV';
        grid=origin+bounds+' · NEDOS = '+nedos+' · '+delta;
    }
    return {exported:files.map(f=>f.name),needs,outputs,grid,sampling};
}
