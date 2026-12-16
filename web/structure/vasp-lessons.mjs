// Add detail to the shared VASP course without writing to the active project.
// Defaults are engine behavior, not convergence claims. Examples are trial settings.
const bi=(zh,en)=>({zh,en});
const card=(id,title,meaning,system,example,check,defaults,version,unit='',more=[])=>({
    id,title,meaning,system,example,check,defaults,version,unit,
    sources:[id,...more].map(key=>key.startsWith('https://')?key:'https://vasp.at/wiki/'+key)
});
const base=bi('VASP 5.4.4 和所列 6.x 目标','VASP 5.4.4 and the listed 6.x targets');
export const vaspExtraLessons=[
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
        bi('检查 OUTCAR 是否回退到从头计算，核对 LMAXMIX。只恢复电子初态，不保证轨迹连续。固定密度路径使用独立的能带任务。',
            'Check OUTCAR for fallback to a fresh start. Verify LMAXMIX. Electronic seeds do not restore a trajectory. Use Bands for a fixed-density path.'),
        bi('有 WAVECAR 时通常 1，否则 0。','Normally 1 with WAVECAR, otherwise 0.'),base,'',['ICHARG','WAVECAR','CHGCAR','LMAXMIX']),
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
        bi('块体晶体 · 变胞优化','Bulk crystal · cell relaxation'),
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
        bi('控制电荷密度输出。传统格式下，CHGCAR 可用于后续固定电荷计算。',
            'Controls density output. A legacy CHGCAR can supply a subsequent fixed-density run.'),
        bi('静态自洽后接能带','Static SCF followed by bands'),
        bi('先在自洽任务打开 LCHARG，使用传统格式。再把已收敛的 CHGCAR 放入能带任务目录。',
            'Enable LCHARG with legacy output for SCF. Then supply the converged CHGCAR in the bands folder.'),
        bi('核对结构、势、LMAXMIX 及存储格式。在能带任务打开输出开关不能补齐输入文件。',
            'Check structure, potentials, LMAXMIX and format. Enabling output on the band path cannot supply the missing input.'),
        bi('通常 .TRUE.；6.0–6.4.2 为 .NOT. LH5','Usually .TRUE.; .NOT. LH5 in 6.0–6.4.2'),base,'',['CHGCAR','ICHARG','LH5','LCHARGH5']),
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
        bi('5.4.4 中省略 LH5。要为后续任务保留传统 CHGCAR，启用 LCHARG 并检查输出。',
            'Omit LH5 on 5.4.4. For a legacy CHGCAR, enable LCHARG and verify the resulting file.'),
        bi('检查实际可执行文件及下游读取方式，不要只看版本号。','Verify both the executable and the downstream reader, not only the version number.'),
        bi('受支持版本默认 .FALSE.','.FALSE. on supported versions'),
        bi('LH5 要求 ≥ 6.0 和 HDF5 支持。自 6.2 起可查 -DVASP_HDF5。','LH5 requires ≥ 6.0 and HDF5 support. Check -DVASP_HDF5 from 6.2.'),'',['Precompiler_flags']),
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
export function vaspOutputGuide({incar,files,pot,dosGrid,response},tr){
    const tags=Object.fromEntries(Array.from(incar.matchAll(/^(\w+)\s*=\s*(.+)$/gm),m=>[m[1],m[2].trim()]));
    const on=key=>/^(?:T|TRUE|\.T(?:RUE)?\.)$/i.test(tags[key]);
    const bands=tags.ICHARG==='11',fixed=tags.NSW==='0'&&!bands;
    const needs=[pot.checked?
        tr('POTCAR · 已核对元素顺序，仍需自备授权文件。','POTCAR · Element order checked. Supply the licensed file.'):
        tr('POTCAR · 仅有元素清单。请自备授权文件，核对顺序、势版本和 ENMAX。','POTCAR · Element list only. Supply the licensed file and check order, variants and ENMAX.')];
    if(bands)needs.push(tr('CHGCAR · ICHARG = 11 需要匹配的自洽密度。核对结构、势和 LMAXMIX；本步输出不能替代输入。',
        'CHGCAR · ICHARG = 11 needs a matching SCF density. Check structure, potentials and LMAXMIX. Output cannot replace input.'));
    if(tags.ICHARG==='1')needs.push(tr('CHGCAR · 核对结构、原子顺序、势、自旋和 LMAXMIX。ICHARG = 1 会更新密度。',
        'CHGCAR · Match geometry, atom order, potentials, spin and LMAXMIX. ICHARG = 1 updates the density.'));
    if(tags.ICHARG==='1'&&tags.METAGGA&&!/^NONE$/i.test(tags.METAGGA))needs.push(tr('按实际版本核对 TAUCAR 的读取与初始化。','Check TAUCAR support and initialization in your version.'));
    if(response?.kind==='parchg')needs.push(tr(
        'WAVECAR · 自备源固定几何自洽的收敛副本，核对结构、势、ENCUT、对称性、k 点、自旋及带数。用独立目录保护源结果，工作台未读取文件。',
        'WAVECAR · Supply a converged copy from the matching fixed-geometry SCF. Verify structure, potentials, ENCUT, symmetry, k points, spin and bands. Protect the original run in a separate directory. File not read.'));
    else if([1,2,3].includes(Number(tags.ISTART)))needs.push(tr('ISTART 续算 · 需匹配的 WAVECAR 等重启数据，未核验。','ISTART restart · Supply matching restart data such as WAVECAR. Not verified.'));
    if(response?.kind==='dfpt')needs.push(tr(
        '请先核实实际泛函下有带隙、占据合理及固定几何；不需单独提供波函数。确认势适用，使用干净目录。',
        'Verify a gap, valid occupations and fixed geometry for the actual functional. No separate wavefunctions are required. Check the potentials and use a fresh directory.'));
    if(on('LKPOINTS_OPT')&&!tags.KSPACING_OPT)needs.push(tr('KPOINTS_OPT · 请另备可选网格文件。','KPOINTS_OPT · Supply the optional mesh file separately.'));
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
        if(tags[override]!=null)return key+' = '+tags[key]+' · '+override+' = '+tags[override]+' · '+
            tr('请按版本与编译配置核对传统文件和 vaspwave.h5。','Check legacy files and vaspwave.h5 against the VASP version and build.');
        if(!on(key))return key+' = .FALSE. · '+tr('未请求输出。','Output not requested.');
        return key+' = .TRUE. · '+(on('LH5')?
            tr('LH5 将数据改写至 vaspwave.h5，不生成此传统文件。请核对 HDF5 支持。',
                'LH5 redirects data to vaspwave.h5 instead of this legacy file. Verify HDF5 support.'):use);
    };
    const outputs=response?.kind==='parchg'?[[response.split?'PARCHG.<band>.ALLK':'PARCHG',response.split?
        tr('每带一个文件，保留所有 k 点；例如 ','One file per selected band, with all k points; e.g. ')+
            'PARCHG.'+String(response.bands[0]).padStart(4,'0')+'.ALLK.':
        tr('所选能带在所有 k 点的合并分波密度，不是完整基态电荷。','Combined partial density for the selected bands across all k points, not the full ground-state charge.')]]:[
        ['DOSCAR',dos+(fixed&&projected?tr(' LORBIT = 11 还提供投影态密度。',' LORBIT = 11 also requests projected DOS.'):'')],
        ['PROCAR',pro],
        ['CHGCAR',output('LCHARG','LCHARGH5',tr('可供后续能带计算。「差分电荷密度」读取首个总密度网格，差分前需对齐晶胞与网格。',
            'For subsequent bands. Charge density difference reads the first total-density grid. Align cells and grids before subtraction.'))],
        ['WAVECAR',output('LWAVE','LWAVEH5',tr('供兼容的波函数续算。核对磁盘空间；工作台不解析波函数。',
            'For compatible restarts. Check disk space. Workbench does not parse wavefunctions.'))]
    ];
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
    return {exported:files.map(f=>f.name),needs,outputs,grid};
}
