// CP2K 9.1, Quickstep/GPW. These examples are for reading only: no lesson
// has a setter, and the views never send values back to the input writer.
import {mountInputGuide,bindCompatibilityTip} from './input-guide.mjs';

const manual=path=>'https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/'+path+'.html';
const dft='FORCE_EVAL/DFT/',scf=dft+'SCF',grid=dft+'MGRID';
const md='MOTION/MD',barostat=md+'/BAROSTAT',opt=['MOTION/GEO_OPT','MOTION/CELL_OPT'];
const convergence='https://manual.cp2k.org/trunk/methods/dft/cutoff.html';
const bi=(zh,en)=>({zh,en});
const si=bi('周期性晶硅 · GPW','Periodic silicon · GPW');
const geometry=bi('分子或晶体优化','Molecular or bulk relaxation');
const water=bi('液态水 · 从头算分子动力学','Liquid water · ab initio MD');
const metal=bi('金属体相 · 对角化','Bulk metal · diagonalization');
const fermi=bi('本生成器需对角化、SMEAR ON、FERMI_DIRAC 和足量空轨道。','This builder requires diagonalization, SMEAR ON, FERMI_DIRAC and enough empty orbitals.');
const optCheck=bi('同时核对最大值、均方根、力和位移。收紧阈值后比较键长；变胞还要检查应力。','Check both maximum and RMS forces and displacements. Compare bond lengths after tightening; for a variable cell, check stress too.');
const vibrate=bi('含氢分子 · 频率计算','Hydrogen-containing molecule · frequencies');

const gamma=bi('孤立水分子 · Γ 点','Isolated water molecule · Γ point');
const moCubes=dft+'PRINT/MO_CUBES',elfCube=dft+'PRINT/ELF_CUBE';
const moScope=bi('Quickstep/GPW、Γ 点、无展宽、对角化单点；无需额外插件。',
  'Quickstep/GPW, Γ point, diagonalization without smearing, single point; no extra plugin.');
const elfScope=bi('Quickstep/GPW、Γ 点无展宽单点，可用对角化或 OT；不适用 GAPW 或本表单的 k 点网格。',
  'Quickstep/GPW Γ-point single point without smearing, using diagonalization or OT; not GAPW or this form’s k-point mesh.');
const otScope=bi('本表单只对无展宽的 Γ 点 OT 启用。','This form restricts OT to Γ without smearing.');
const labels={
  dispersionModel:bi('色散阻尼模型','Dispersion damping model'),
  bfgsTrustRadius:bi('优化信赖半径','Optimization trust radius'),
  lbfgsHistory:bi('有限内存历史','Limited-memory history'),
  ngrids:bi('网格层数','Grid levels'),epsDefault:bi('积分精度起点','Integral precision target'),
  otMinimizer:bi('轨道最小化','Orbital minimization'),otPreconditioner:bi('轨道预条件器','OT preconditioner'),
  otEnergyGap:bi('预条件能隙','Preconditioner gap'),outerEpsScf:bi('外层自洽','Outer convergence'),
  mixingMethod:bi('对角化密度混合','Density mixing'),noseLength:bi('热浴链长度','Thermostat chain length'),
  cutoff:bi('网格截断能','Grid cutoff'),relativeCutoff:bi('相对截断能','Relative cutoff'),
  epsScf:bi('电子收敛','SCF convergence'),maxScf:bi('迭代上限','Iteration limit'),
  kpoints:bi('k 点网格','k-point mesh'),electronicTemperature:bi('电子温度','Electronic temperature'),
  addedMos:bi('额外轨道','Extra orbitals'),maxForce:bi('最大梯度','Maximum gradient'),
  rmsForce:bi('均方根梯度','RMS gradient'),maxDr:bi('最大位移','Maximum displacement'),
  rmsDr:bi('均方根位移','RMS displacement'),timestep:bi('时间步长','Time step'),
  steps:bi('步数','Step count'),temperature:bi('离子温度','Ionic temperature'),
  thermostatTime:bi('恒温时间','Thermostat time'),barostatTime:bi('恒压时间','Barostat time'),
  pressure:bi('NPT 外压','NPT pressure'),externalPressure:bi('晶胞优化外压','Cell relaxation pressure'),
  trajectoryFormat:bi('位置轨迹格式','Position trajectory format'),
  printVelocity:bi('速度轨迹间隔','Velocity interval'),
  moHomo:bi('最高占据轨道数','Highest occupied orbital count'),
  moLumo:bi('最低未占据轨道数','Lowest unoccupied orbital count'),
  moStrideX:bi('轨道网格取样','Orbital grid sampling'),
  elfStrideX:bi('ELF 网格取样','ELF grid sampling'),
  elfDensityCutoff:bi('ELF 低密度截断','ELF low-density cutoff'),
  gapw:bi('GAPW 全电子','All-electron GAPW'),
  slabAxis:bi('薄膜法向','Slab normal'),
  dimerDr:bi('Dimer 间距','Dimer separation'),
  tddfptStates:bi('TDDFPT 激发根数','TDDFPT excitation roots'),
  ldosGroups:bi('按原子分组的局域态密度','Local DOS by atom group'),
  bsseA:bi('BSSE 片段编号','BSSE fragment indices'),
  dosDeltaE:bi('总 DOS 能量分箱','Total DOS energy bin width'),
  sccsPermittivity:bi('SCCS 相对介电常数','SCCS relative permittivity'),
  momentOrder:bi('分子电多极阶数','Molecular electric moment order'),
  momentReference:bi('分子电多极参考点','Reference for molecular electric moments'),
  moldenDigits:bi('电子 Molden 有效数字','Electronic Molden significant digits'),
  u:bi('有效 U','Effective U')
};

function lesson(id,paths,key,unit,defaults,system,meaning,example,check,requirement,extra=[]) {
  const sections=[].concat(paths);
  const context=sections.map(p=>p.split('/').at(-1)).join(' / ');
  const version='CP2K 9.1 · '+context;
  return {id,key,sections,unit,defaults,system,meaning,example,check,
    aliases:[key,...sections],
    title:bi(key+' · '+labels[id].zh,key+' · '+labels[id].en),
    version:requirement ? bi(version+' · '+requirement.zh,version+' · '+requirement.en) : version,
    sources:[...sections.map(manual),...extra]};
}

// "defaults" is the engine default, not the generated input, the active
// draft, or the convergence result. Keep overloaded keywords path-specific.
export const cp2kLessons=[
  lesson('dispersionModel',dft+'XC/VDW_POTENTIAL/PAIR_POTENTIAL','TYPE','','DFTD3',
    bi('孤立水分子二聚体 · PBE','Isolated water dimer · PBE'),
    bi('DFTD3（零阻尼）与 DFTD3(BJ) 在短距离采用不同阻尼。两者都用与所选泛函对应的参数。',
      'DFTD3 (zero damping) and DFTD3(BJ) damp short-range corrections differently. Both use parameters for the chosen functional.'),
    bi('勾选色散先用本表单默认的 BJ；保持几何、基组和截断不变，再用 D3 零阻尼试算，检查 dftd3.dat 在目标端可读。',
      'Enabling dispersion starts with the form’s BJ preset. Keep the geometry, basis and cutoffs fixed, try zero damping, and verify dftd3.dat on the target.'),
    bi('比较各模型下二聚体与两个单体的一致能量差和力。不要在同一输入内叠加两套色散。',
      'Compare consistently computed dimer-minus-monomer energies and forces for each model. Do not stack the two corrections.'),
    bi('Quickstep，表单支持 PBE / BLYP；匹配的参数文件使用无引号、无空格路径。','Quickstep, PBE / BLYP in this form; matching parameter file with an unquoted, space-free path.')),
  lesson('bfgsTrustRadius',opt.map(path=>path+'/BFGS'),'TRUST_RADIUS','angstrom','0.25 Å',geometry,
    bi('限制 BFGS 更新步长，单位为 Å。它不是最终几何收敛的 MAX_DR。',
      'Limits BFGS update steps in Å. It is not the final geometry threshold MAX_DR.'),
    bi('分子优化遇到振荡时可比较 0.10、0.15 与默认 0.25 Å。留空使用引擎默认值。',
      'If molecular optimization oscillates, try 0.10 or 0.15 Å against the 0.25 Å default. Blank uses the engine default.'),
    bi('记录被限制的步长、能量变化和最终力；变胞还应对照应力和晶格常数。',
      'Inspect capped steps, energy changes and final forces; for cell optimization also inspect stresses and lattice parameters.'),
    bi('BFGS，GEO_OPT 或直接 CELL_OPT；不用在 CG 或 L-BFGS 中。','BFGS, GEO_OPT or direct CELL_OPT; not for CG or L-BFGS.')),
  lesson('lbfgsHistory',opt.map(path=>path+'/LBFGS'),'MAX_H_RANK','','5',si,
    bi('限制 L-BFGS 保存的梯度与位移历史，用有限内存近似逆 Hessian。它不是优化步数上限。',
      'Limits stored gradient and displacement history for the limited-memory inverse Hessian. It is not the iteration cap.'),
    bi('较大的周期晶胞可先用 5 项，再试 8 项；以相同起始结构、力和应力条件对比。',
      'For a larger periodic cell, try 5 and then 8 pairs, using identical initial structures, force and stress criteria.'),
    bi('比较迭代数、峰值内存和最终晶格。加长历史不代替充分的电子收敛。',
      'Compare iteration count, peak memory and final lattice. More history does not replace adequate SCF convergence.'),
    bi('L-BFGS，GEO_OPT 或直接 CELL_OPT。','L-BFGS, GEO_OPT or direct CELL_OPT.')),
  lesson('cutoff',grid,'CUTOFF','Ry','280 Ry (GPW)',si,
    bi('最细实空间网格的截断能。增大时网格更密，通常也更耗内存。','Energy cutoff of the finest real-space grid. A higher cutoff means a finer grid and usually more memory.'),
    bi('新建表单预填 350 Ry。固定 REL_CUTOFF 为 60 Ry，依次试 300、400、500 Ry。','A new form starts at 350 Ry. Keep REL_CUTOFF at 60 Ry; try 300, 400 and 500 Ry.'),
    bi('保持结构、基组、赝势和 k 点不变。比较每原子能量、力和应力的变化是否小于目标误差；再测试 REL_CUTOFF。','Hold the geometry, basis, pseudopotentials and k mesh fixed. Compare energy per atom, forces and stress against your tolerance; then test REL_CUTOFF.'),
    bi('按 GPW 标示，不能套用到 DFTB。','GPW values do not apply to DFTB.'),[convergence]),
  lesson('relativeCutoff',grid,'REL_CUTOFF','Ry','40 Ry',si,
    bi('决定高斯函数乘积被分配到哪层网格。单独增加 CUTOFF 不保证收敛。','Controls the grid level used for Gaussian products. Raising CUTOFF alone does not ensure convergence.'),
    bi('新建表单预填 50 Ry。固定已测试的 CUTOFF，比较 40、60、80 Ry。','A new form starts at 50 Ry. Fix the tested CUTOFF and compare 40, 60 and 80 Ry.'),
    bi('检查各层网格的分配、能量差及力。选定后回测 CUTOFF；更换基组或赝势应重测。','Compare grid populations, energy differences and forces. Recheck CUTOFF at the selected value. Repeat after a basis or potential change.'),
    undefined,[convergence]),
  lesson('ngrids',grid,'NGRIDS','','4',si,
    bi('网格从最细到最粗分层。PROGRESSION_FACTOR 控制相邻层的截断比，不改变最细层 CUTOFF。',
      'The grid hierarchy runs from fine to coarse. PROGRESSION_FACTOR sets adjacent cutoff ratios, not the finest CUTOFF.'),
    bi('固定已验证的两个截断能。用层间比 3 比较 4 层和 5 层；再固定层数测试比值。',
      'Hold both converged cutoffs fixed. Compare 4 and 5 levels at ratio 3, then vary the ratio at fixed depth.'),
    bi('查看各层高斯乘积分布和运行时间，复核总能与力。只有一层时没有相邻比值。',
      'Inspect Gaussian product counts and timing by level, then verify energies and forces. A single level has no adjacent ratio.'),
    undefined,[convergence]),
  lesson('epsDefault',dft+'QS','EPS_DEFAULT','','1e-10',gamma,
    bi('设置多种积分筛选的基础精度。未覆盖时，EPS_PGF_ORB 和 EPS_GVG_RSPACE 取其平方根，分别影响重叠和实空间 KS 积分。',
      'Base precision for several screens. EPS_PGF_ORB (overlap) and EPS_GVG_RSPACE (real-space KS integrals) default to its square root.'),
    bi('先留空两项覆盖，将基础值从 1e-10 改为 1e-12，两项相应从 1e-5 变为 1e-6。',
      'Leave both overrides blank. Changing the base from 1e-10 to 1e-12 changes both thresholds from 1e-5 to 1e-6.'),
    bi('固定基组、网格和 SCF 阈值。比较力与耗时；需要定位误差时一次只改一个覆盖值。',
      'Fix the basis, grid and SCF threshold. Compare forces and cost; vary one override at a time to isolate errors.')),
  lesson('otMinimizer',scf+'/OT','MINIMIZER','','CG',gamma,
    bi('选择轨道优化方向。CG 使用共轭梯度，DIIS 利用迭代历史。LINESEARCH 控制 CG 的试探步长。',
      'CG uses conjugate gradients; DIIS uses iteration history. LINESEARCH controls the trial step for CG.'),
    bi('表单预填 DIIS。若能量振荡，可改用 CG，比较 2PNT 与代价更高的 3PNT 或 GOLD。',
      'The form starts at DIIS. If energies oscillate, try CG and compare 2PNT with the more costly 3PNT or GOLD.'),
    bi('用相同初猜比较残差和总耗时，而不只看步数。金属展宽改用对角化。',
      'Use the same initial guess and compare residuals and wall time, not just steps. Use diagonalization for metallic smearing.'),otScope),
  lesson('otPreconditioner',scf+'/OT','PRECONDITIONER','','FULL_KINETIC',gamma,
    bi('改变轨道优化中的梯度尺度。FULL_ALL 按轨道处理；FULL_SINGLE_INVERSE 共享一个逆矩阵。',
      'Rescales the orbital gradient. FULL_ALL is state selective; FULL_SINGLE_INVERSE shares one inverse.'),
    bi('用表单的 FULL_SINGLE_INVERSE 作基线，再对比 FULL_ALL。FULL_KINETIC 不需要本表单的能隙输入。',
      'Benchmark the preset FULL_SINGLE_INVERSE against FULL_ALL. This form omits gap input for FULL_KINETIC.'),
    bi('记录构建时间、内存峰值与迭代耗时。改变预条件器后重新检查 ENERGY_GAP。',
      'Record setup time, peak memory and iteration time. Recheck ENERGY_GAP after changing preconditioner.'),otScope),
  lesson('otEnergyGap',scf+'/OT','ENERGY_GAP','',bi('-1（自动）','-1 (automatic)'),gamma,
    bi('预条件器的能隙估计，不是计算得到的带隙。输入可选 eV 或 Ha，导出为无单位标记的原子单位数值。',
      'A preconditioning estimate, not a computed band gap. Enter eV or Ha; export uses a bare number in atomic units.'),
    bi('对明确有隙的分子，用 FULL_ALL 可试低于实际能隙的 0.002 Ha，约 0.0544 eV。留空不写。',
      'For a gapped molecule, try 0.002 Ha (about 0.0544 eV) with FULL_ALL only if below the true gap. Blank omits the keyword.'),
    bi('FULL_SINGLE_INVERSE 下低于 0.05 Ha 可能不稳定。检查残差是否持续下降，不能照搬 FULL_ALL 示例。',
      'Below 0.05 Ha may destabilize FULL_SINGLE_INVERSE. Check whether residuals fall; do not reuse the FULL_ALL example blindly.'),otScope),
  lesson('outerEpsScf',scf+'/OUTER_SCF','EPS_SCF','','1e-5',gamma,
    bi('外层 SCF 有单独的阈值与 MAX_SCF，不会覆盖内层上限。仅打开外层后生效。',
      'Outer SCF has its own threshold and MAX_SCF. These do not replace the inner limits and require the outer loop.'),
    bi('内层 1e-6 时试外层 1e-7，最多 10 轮。表单要求外层阈值不大于内层。',
      'For an inner threshold of 1e-6 try 1e-7 outside, at most 10 cycles. The form disallows a looser outer threshold.'),
    bi('分别核对内外循环收敛信息和最终力。若频繁达到上限，先检查初猜、占据和预条件器。',
      'Inspect both convergence reports and final forces. If limits are hit repeatedly, check guess, occupations and preconditioner.')),
  lesson('mixingMethod',scf+'/MIXING','METHOD','','DIRECT_P_MIXING',si,
    bi('对角化时在迭代间更新密度。BROYDEN_MIXING 与 PULAY_MIXING 都保留历史，但外推方式不同。',
      'Updates density between diagonalizations. BROYDEN_MIXING and PULAY_MIXING use different extrapolations from history.'),
    bi('固定 2×2×2 k 点试算条件，先用表单的 Broyden，再试 Pulay：NPULAY 4、PULAY_ALPHA 0、PULAY_BETA 1。',
      'For a fixed trial 2×2×2 mesh, compare the Broyden preset with Pulay: NPULAY 4, PULAY_ALPHA 0, PULAY_BETA 1.'),
    bi('检查密度振荡与迭代次数；ALPHA 不是 PULAY_ALPHA。保留更多历史会增加内存。',
      'Check density oscillations and step counts. ALPHA differs from PULAY_ALPHA. Longer histories use more memory.'),
    bi('仅用于对角化，不与 OT 同写。','Diagonalization only, never written with OT.')),
  lesson('noseLength',md+'/THERMOSTAT/NOSE','LENGTH','','3',water,
    bi('Nosé–Hoover 链中恒温器的数量。MTS 决定热浴子步数，TIMECON 决定耦合时间。',
      'Number of thermostats in a Nosé–Hoover chain. MTS sets bath substeps; TIMECON sets the coupling time.'),
    bi('新建 NVT 可从链长 3、MTS 2、TIMECON 1000 fs 开始；固定 MD 步长，再对比链长 5 的结果。',
      'Start a fresh NVT run at length 3, MTS 2 and TIMECON 1000 fs. Keep the MD step fixed, then compare length 5.'),
    bi('平衡后分块比较温度分布和守恒量漂移。更换热浴时不要继承旧恒温器状态。',
      'After equilibration compare temperature distributions and conserved-quantity drift by block. Do not transfer states between bath types.'),
    bi('本预设只支持新建 NVT 热浴。','This preset requires a fresh NVT bath.')),
  lesson('epsScf',scf,'EPS_SCF','','1e-5',vibrate,
    bi('控制电子自洽的停止条件，不是指定能量误差。','Electronic self-consistency stopping criterion, not a requested energy error.'),
    bi('常规新建表单用 1e-6。计算有限差分频率时可比较 1e-7 和 1e-8。','A new standard form uses 1e-6. Compare 1e-7 and 1e-8 for finite-difference frequencies.'),
    bi('对同一组位移逐个确认 SCF 收敛，再比力和低频模。若仍变化，检查网格和位移大小。','Confirm SCF convergence at every identical displacement, then compare forces and low modes. If they still shift, test grid and displacement size.')),
  lesson('maxScf',scf,'MAX_SCF','','50',si,
    bi('每轮电子自洽迭代次数上限。达到上限并不表示已收敛。','Iteration cap per SCF cycle. Reaching the cap does not establish convergence.'),
    bi('新建表单预填 100。若第 50 次残差仍持续下降，可增加到 100。','A new form starts at 100. If the residual still decreases at step 50, try 100.'),
    bi('核对日志中的收敛标志。若振荡，先检查占据、求解器和混合，而非只加步数。','Verify the convergence flag in the log. For oscillations, inspect occupations, solver and mixing before raising the limit.')),
  lesson('kpoints',dft+'KPOINTS','SCHEME','',bi('未指定通用网格','No universal mesh'),si,
    bi('布里渊区采样。相同的网格数在不同晶胞中代表不同的采样密度。','Brillouin-zone sampling. The same mesh counts imply different densities for different cells.'),
    bi('新建表单为 Γ 点。晶硅小胞试 MONKHORST-PACK 2 2 2、4 4 4、6 6 6。','A new form starts at Γ. Try MONKHORST-PACK 2 2 2, 4 4 4 and 6 6 6 for a small silicon cell.'),
    bi('固定网格截断和展宽，比较能量差、力和应力。薄膜真空方向只取 1 点。','Fix the cutoffs and smearing; compare energy differences, forces and stress. Use one point along slab vacuum.'),
    bi('本生成器的多 k 点计算使用对角化。','Use diagonalization for multiple k points in this builder.')),
  lesson('electronicTemperature',scf+'/SMEAR','ELECTRONIC_TEMPERATURE','K',bi('300 K（FERMI_DIRAC）；默认不开启展宽','300 K for FERMI_DIRAC; smearing is off by default'),metal,
    bi('调节费米能级附近的轨道占据，与离子温度不同。','Controls occupations near the Fermi level, separately from ionic temperature.'),
    bi('在相同 k 网格下，试 300、600 和 1000 K。不直接把展宽当作实际样品温度。','At a fixed k mesh try 300, 600 and 1000 K. Do not equate smearing with the sample temperature.'),
    bi('核对最高轨道占据，并同时检查 k 点收敛。比较相同定义的自由能或能量差。','Check highest-orbital occupations and k-mesh convergence. Compare like-for-like free energies or energy differences.'),
    fermi,[manual(scf+'/OT')]),
  lesson('addedMos',scf,'ADDED_MOS','','0',metal,
    bi('增加空轨道，为部分占据预留空间。不是能带路径的额外轨道数。','Adds empty orbitals to accommodate partial occupations. This is separate from extra orbitals for band paths.'),
    bi('新建表单在展宽时预填 20。可比较 20 和 40；需要的数目随体系与展宽变化。','The builder starts at 20 for smearing. Compare 20 and 40; the required count depends on system size and smearing.'),
    bi('增加轨道直到最高轨道占据可忽略，且关心的能量差、力稳定。','Increase the count until top-state occupations are negligible and energy differences and forces are stable.'),
    fermi,[manual(scf+'/SMEAR')]),
  lesson('maxForce',opt,'MAX_FORCE','Ha/bohr','4.5e-4 Ha/bohr',geometry,
    bi('单个最大几何梯度分量的收敛判据，能发现局部残余力。','Threshold on the largest gradient component, sensitive to localized residual forces.'),
    bi('先用 4.5e-4，再试 1e-4 Ha/bohr。','Start at 4.5e-4, then try 1e-4 Ha/bohr.'),optCheck),
  lesson('rmsForce',opt,'RMS_FORCE','Ha/bohr','3e-4 Ha/bohr',geometry,
    bi('衡量梯度分量的均方根。大体系中个别大力可能被平均掉。','Root mean square of gradient components. Outliers can be hidden in a large system.'),
    bi('比较 3e-4 与 1e-4 Ha/bohr，同时收紧 MAX_FORCE。','Compare 3e-4 and 1e-4 Ha/bohr while tightening MAX_FORCE.'),optCheck),
  lesson('maxDr',opt,'MAX_DR','bohr','3e-3 bohr',geometry,
    bi('相邻几何优化步之间的最大位移判据，不是限制优化步长。','Largest displacement criterion between optimization steps, not a step-size limit.'),
    bi('可比较 3e-3 和 1e-3 bohr。','Compare 3e-3 and 1e-3 bohr.'),optCheck),
  lesson('rmsDr',opt,'RMS_DR','bohr','1.5e-3 bohr',geometry,
    bi('相邻几何优化步之间的均方根位移判据。','Root-mean-square displacement criterion between optimization steps.'),
    bi('可比较 1.5e-3 和 5e-4 bohr。','Compare 1.5e-3 and 5e-4 bohr.'),optCheck),
  lesson('timestep',md,'TIMESTEP','fs','0.5 fs',water,
    bi('每次积分推进的物理时间。含氢体系的快振动对时间步很敏感。','Physical duration per integration step. Fast hydrogen vibrations are sensitive to this choice.'),
    bi('相同初态分别用 0.5 fs × 2000 步和 0.25 fs × 4000 步，各 1 ps。','From identical initial conditions compare 0.5 fs × 2000 steps and 0.25 fs × 4000 steps, both 1 ps.'),
    bi('比较等时长 NVE 总能漂移，并检查每步 SCF。正式采样前需另行确定平衡和生产时长。','Compare equal-duration NVE energy drift and check SCF at every step. Determine equilibration and production lengths separately.')),
  lesson('steps',md,'STEPS','','3',water,
    bi('从 STEP_START_VAL 计的积分步数，不等于输出帧数。','Steps from STEP_START_VAL, not the number of output frames.'),
    bi('新建表单预填 1000 步。0.5 fs × 1000 步 = 0.5 ps，仅作短测。','A new form starts at 1000 steps. 0.5 fs × 1000 steps = 0.5 ps, just a short test.'),
    bi('去掉平衡段，比较分块平均和统计误差。采样长度应覆盖目标性质的相关时间。','Discard equilibration and compare block averages and uncertainties. Cover the correlation times of the observables.')),
  lesson('trajectoryFormat','MOTION/PRINT/TRAJECTORY','FORMAT','','XMOL',water,
    bi('位置轨迹记录坐标。XMOL 即 XYZ，默认单位为 Å；继承模式保留导入格式。','The trajectory stores coordinates. XMOL is XYZ; the default unit is Å. Inherit keeps the imported format.'),
    bi('手算示例：步长 0.5 fs、每 10 步输出，常规帧相隔 5 fs。也可选 PDB。','Hand example: at 0.5 fs per step, printing every 10 steps spaces regular frames 5 fs apart. PDB is also available.'),
    bi('在 CP2K 分析中关联 XYZ 或 PDB。变胞时核对同一步号和时间的 .cell，不能把日志末步当作末帧。','Link XYZ or PDB in CP2K analysis. For variable cells, match .cell by step and time. The last log step need not have a frame.'),
    bi('用于 MD 或优化的位置输出。','For position output in MD or relaxation.')),
  lesson('printVelocity','MOTION/PRINT/VELOCITIES/EACH','MD','','1',water,
    bi('控制常规速度输出的步数间隔，默认速度单位为 bohr*au_t^-1。这不是位置轨迹，也不控制续算时是否读取速度。','Sets the regular velocity interval in steps. The default unit is bohr*au_t^-1. This is neither a position trajectory nor a switch to read restart velocities.'),
    bi('生成器默认不输出速度。手算示例：启用后填 5，步长 0.5 fs 时常规记录相隔 2.5 fs；留空采用全局间隔。','The builder starts with velocities off. Hand example: enable and enter 5 at 0.5 fs per step for a 2.5 fs interval. Blank uses the global interval.'),
    bi('核对文件、单位及实际步号。导入 MD 0 时常规输出关闭，ADD_LAST NUMERIC 或 SYMBOLIC 只尝试追加末步，不保证成功。','Check the file, units and actual steps. Imported MD 0 disables regular output. ADD_LAST NUMERIC or SYMBOLIC only attempts a final write; it is not guaranteed.'),
    bi('仅用于 MD 的 VELOCITIES 输出。','Only for MD VELOCITIES output.'),[manual('MOTION/PRINT/VELOCITIES')]),
  lesson('temperature',md,'TEMPERATURE','K','300 K',water,
    bi('用于初始速度分布，也用于 NVT/NPT 控温。NVE 不维持目标温度。','Sets initial velocity statistics and NVT/NPT target temperature. NVE does not regulate temperature.'),
    bi('室温示例为 300 K；续算时还应检查是否读取了已有速度。','Try 300 K for an ambient case. Check whether velocities are restored on restart.'),
    bi('观察平衡后的温度分布与均值，不要求每一步都恰好 300 K。','Inspect the equilibrated temperature distribution and mean, not equality to 300 K at each step.')),
  lesson('thermostatTime',md+'/THERMOSTAT/CSVR','TIMECON','fs','1000 fs',water,
    bi('CSVR 热浴耦合时间。越短表示控温越强，与压浴时间常数不同。','CSVR thermostat coupling time. Shorter means stronger coupling; not the barostat time.'),
    bi('新建 NVT 表单用 100 fs。平衡段可比较 50、100、200 fs。','A new NVT form uses 100 fs. Compare 50, 100 and 200 fs during equilibration.'),
    bi('比较温度涨落、弛豫速度和目标动力学性质，过强耦合可影响动力学。','Compare temperature fluctuations, relaxation and target dynamics. Strong coupling can perturb dynamics.'),
    bi('适用于启用 CSVR 热浴时。','Requires the CSVR thermostat.')),
  lesson('barostatTime',barostat,'TIMECON','fs','1000 fs',water,
    bi('NPT 压浴响应时间。它不是 THERMOSTAT/CSVR 下的同名关键词。','NPT barostat response time, distinct from TIMECON under THERMOSTAT/CSVR.'),
    bi('用 1000 fs 起步，比较 2000 fs；试算要覆盖多个响应周期。','Start at 1000 fs; compare 2000 fs. Sample over many response times.'),
    bi('检查体积振荡和压力分块平均；不要按瞬时压力调节。','Check volume oscillations and block-averaged pressure, not instantaneous pressure.'),
    bi('生成器要求三维周期 NPT。','The builder requires 3D periodic NPT.')),
  lesson('pressure',barostat,'PRESSURE','bar','0 bar',water,
    bi('NPT 的目标外压，不是晶胞优化压力容差。','NPT target pressure, not the cell-optimization pressure tolerance.'),
    bi('近常压新建算例为 1 bar。','The near-ambient example in a new form uses 1 bar.'),
    bi('舍弃平衡段，比较压力分块平均、体积与密度。对液体尤其要检查采样长度。','Discard equilibration; compare pressure block means, volume and density. Check sampling length, especially for liquids.'),
    bi('生成器要求三维周期 NPT。','The builder requires 3D periodic NPT.')),
  lesson('externalPressure','MOTION/CELL_OPT','EXTERNAL_PRESSURE','bar',bi('各向同性 100 bar','Isotropic 100 bar'),si,
    bi('晶胞优化的目标外压，与优化停止容差 PRESSURE_TOLERANCE 分开。','Cell-relaxation target pressure, separate from PRESSURE_TOLERANCE.'),
    bi('近常压示例为 1 bar。外压和允许偏差不能混用。','Try 1 bar for a near-ambient cell. Do not confuse the target and tolerance.'),
    bi('网格和 k 点收敛后，比较剩余应力与晶格常数，并核对约束条件。','Converge the grids and k mesh first. Check residual stress, cell parameters and constraints.')),
  lesson('moHomo',moCubes,'NHOMO','','1',gamma,
    bi('请求最靠近占据边缘的轨道数。文件存带符号的轨道振幅，正负不代表正负电荷；整体符号可翻转。',
      'Requests the occupied orbitals nearest the frontier. The field is signed orbital amplitude, not charge, and its overall sign is arbitrary.'),
    bi('孤立水分子先取 HOMO 1、LUMO 1，确认输出后可加到 HOMO 2。0 表示不写占据轨道。',
      'For isolated water, start with HOMO 1 and LUMO 1. Once verified, try HOMO 2. Zero suppresses occupied orbitals.'),
    bi('按轨道编号和自旋通道核对头部；临近简并态不要只对照单个轨道形状。',
      'Check orbital index and spin in the header. Near degeneracy, do not compare the shape of one orbital in isolation.'),moScope),
  lesson('moLumo',moCubes,'NLUMO','','0',gamma,
    bi('请求最低的空轨道数，不是 SCF 空轨道池的大小。表单预填 1，不自动增加 ADDED_MOS。',
      'Requests the lowest virtual orbitals, not the size of the SCF orbital pool. The form starts at 1 and never auto-increases ADDED_MOS.'),
    bi('先用 1。ADDED_MOS 留空时 9.1 可在 SCF 后求空轨道；如果显式给非零的 ADDED_MOS，至少应覆盖 NLUMO。',
      'Start at 1. With ADDED_MOS left unset, 9.1 can solve virtuals after SCF. A nonzero ADDED_MOS must cover NLUMO.'),
    bi('核对基组容量、实际文件数及日志。分子轨道能量差不等于实验激发能。',
      'Verify the basis size, actual file count and output log. An orbital energy difference is not an experimental excitation energy.'),
    moScope,[manual(scf)]),
  lesson('moStrideX',moCubes,'STRIDE','','2 2 2',gamma,
    bi('三个数字分别为 X/Y/Z 每隔多少个网格点输出。不会改变 SCF 网格，也不是 Å。',
      'The three values select every Nth output point along X/Y/Z. They do not change the SCF grid and are not lengths.'),
    bi('水分子轨道先用 2 / 2 / 2；在同一设置下用 1 / 1 / 1 对照节点和等值面。',
      'Start with 2 / 2 / 2 for water; compare nodes and isosurfaces with 1 / 1 / 1 without changing other settings.'),
    bi('比较时保持轨道编号、自旋和等值面阈值一致，报告输出取样。',
      'Keep orbital index, spin and isovalue consistent and report the output sampling.'),moScope),
  lesson('elfStrideX',elfCube,'STRIDE','','2 2 2',gamma,
    bi('分别抽样 ELF 的三个方向，不会改变其他 CUBE 的网格。ELF 是 0–1 的无量纲场，不是电子密度或键级。',
      'Samples the three ELF grid directions without changing other CUBEs. ELF is dimensionless, between 0 and 1, not electron density or bond order.'),
    bi('用孤立水分子试 2 / 2 / 2，再比较 1 / 1 / 1 下孤对电子高局域区的位置。',
      'Try 2 / 2 / 2 for isolated water, then compare the locations of localized lone-pair regions at 1 / 1 / 1.'),
    bi('独立核对自旋通道、网格尺寸和等值面阈值；高 ELF 不直接量化键强。',
      'Verify spin channel, grid dimensions and isovalue separately. High ELF does not directly quantify bond strength.'),elfScope),
  lesson('elfDensityCutoff',elfCube,'DENSITY_CUTOFF','','1e-10',gamma,
    bi('低密度阈值，用于控制真空等稀薄区域的 ELF 评价，并不是 ELF 等值面阈值。',
      'Low-density threshold for evaluating ELF in dilute regions such as vacuum, not the ELF visualization isovalue.'),
    bi('水分子先用 1e-10，再试 1e-8 看远离分子处有无变化；固定基组、截断能和取样。',
      'Start with 1e-10 for water; compare 1e-8 far from the molecule while holding basis, cutoff energy and output sampling fixed.'),
    bi('不要把真空噪声当作局域化。比较同一自旋通道，关注有足够电子密度的区域。',
      'Do not interpret vacuum noise as localization. Compare the same spin channel and focus on regions with sufficient density.'),elfScope),
  lesson('sccsPermittivity',dft+'SCCS','RELATIVE_PERMITTIVITY','','80',gamma,
    bi('介电连续体的相对介电常数，非显式溶剂浓度。此表单用官方水参考空腔。','Relative permittivity of the dielectric continuum, not explicit solvent concentration. This form uses the official water reference cavity.'),
    bi('水参考 78.36。周期水演示用 240/40 Ry、DIRECT_P_MIXING (ALPHA 0.2)、电子 EPS_SCF 1e-3；在同一盒与几何对照无 SCCS。ε=1 不是另一种已标定溶剂。','Water reference ε=78.36. For the periodic-water demonstration, use 240/40 Ry, DIRECT_P_MIXING (ALPHA 0.2), and electronic EPS_SCF 1e-3. Compare the same box and geometry without SCCS; ε=1 is not another calibrated solvent.'),
    bi('核对 SCCS 迭代收敛和盒尺寸，不把一个周期小盒的结果视为孤立分子溶剂自由能。','Check SCCS convergence and cell size; a small periodic cell is not an isolated-molecule solvation free energy.'),
    bi('CP2K 9.1 PBE/GPW 三周期中性闭壳层 Γ 能量单点；无额外插件。','CP2K 9.1 PBE/GPW, neutral closed-shell 3D-periodic Γ energy single point; no extra plugin.'),
    ['https://github.com/cp2k/cp2k/blob/v9.1.0/tests/QS/regtest-sccs-1/H2O_sccs_td_fft.inp']),
  lesson('dosDeltaE',dft+'PRINT/DOS','DELTA_E','','1e-3',si,
    bi('能量分箱步长（Ha）。态权重和占据都由原生 k 权重聚合，与电子展宽不同。','Energy bin width in Ha. Both state weights and occupations are summed with native k weights; this is not electronic smearing.'),
    bi('周期硅可从 0.001 Ha 开始，并独立细化 k 网格。若 SCF 没有计算空态，输出不能补出空带。','Start at 0.001 Ha for periodic silicon and refine the k mesh independently. Output cannot invent states absent from SCF.'),
    bi('检查原生文件表头和单位，不把它认成 Γ-PDOS、逐 k 能带或自行构造的 k 权重。','Inspect the native header and units. This is not Γ-PDOS, a k-resolved band table or constructed k weights.'),
    bi('CP2K 9.1 PBE/GPW 三周期 k 网格对角化单点；不更改占据或计算设置。','CP2K 9.1 PBE/GPW 3D-periodic k-mesh diagonalization single point; does not change occupations or calculation settings.'),
    ['https://github.com/cp2k/cp2k/blob/v9.1.0/src/qs_dos.F#L188-L306']),
  lesson('ldosGroups',dft+'PRINT/PDOS/LDOS','LIST','','',gamma,
    bi('编号按 COORD 顺序从 1 开始。每组写一个 LDOS 块，得到所选原子的轨道投影权重。COMPONENTS 可分辨角动量分量。',
      'Indices start at 1 in COORD order. Each LDOS block projects orbital weights onto one atom group. COMPONENTS resolves angular components.'),
    bi('水分子按 O H H 排列时，第一行输入 1，第二行输入 2 3。可加第三行 1 2 3 作为整体对照。',
      'For water in O H H order enter 1 on line one, 2 3 on line two and optionally 1 2 3 as a whole-molecule control.'),
    bi('逐轨道核对能量单位和编号。前两组的投影权重之和应在输出精度内接近第三组，避免重复计入重叠原子。',
      'Check energy units and orbital indices. Within print precision, the first two projections should sum to the third. Avoid double-counting overlapping atoms.'),
    bi('9.1 用 PRINT/PDOS，2026.2 改用 PRINT/DOS 并增加总 DOS 文件。仅限 Γ 点中性闭壳层 PBE/GPW 单点对角化。',
      '9.1 uses PRINT/PDOS. 2026.2 uses PRINT/DOS and also writes total DOS. Use a neutral closed-shell Γ-point PBE/GPW single point with diagonalization.'),
    ['https://manual.cp2k.org/trunk/methods/electronic_structure/dos.html']),
  lesson('bsseA','FORCE_EVAL/BSSE/FRAGMENT','LIST','','',
    bi('水二聚体 · 固定几何','Water dimer · fixed geometry'),
    bi('编号按 COORD 行顺序。用两单体、两个鬼基组单体与整体计算比较。','Indices follow COORD order. Compares two monomers, two ghost-basis monomers and the full dimer.'),
    bi('水二聚体 OHH OHH 可取 1 2 3 / 4 5 6，固定基组、泛函、盒与结构。','For OHH OHH water dimer use 1 2 3 / 4 5 6, keeping basis, functional, cell and geometry fixed.'),
    bi('核对五组能量、电荷与单重条件；不是结合自由能或几何松弛能。','Check the five terms, charges and singlet assumptions. This is not binding free energy or relaxation energy.'),
    bi('CP2K 9.1 孤立 PBE/GPW 中性闭壳层 Γ；恰好覆盖，不能重复。','CP2K 9.1 isolated neutral closed-shell Γ PBE/GPW; both fragments must cover every atom exactly once.'),
    ['https://github.com/cp2k/cp2k/blob/v9.1.0/tests/QS/regtest-gpw-3/OH-H2O-bsse.inp']),
  lesson('tddfptStates','FORCE_EVAL/PROPERTIES/TDDFPT','NSTATES','','1',gamma,
    bi('请求最低单重电子激发根，不是基态 SCF 的额外空轨道数。','Requests the lowest singlet electronic roots, not extra virtual orbitals in the ground-state SCF.'),
    bi('从 3 根起测，核对基组和空子空间。与带隙或普通 DOS 不同，不能将激发能直接当带隙。','Start with three roots; check the basis and virtual response space. Excitation energies are not ordinary DOS features or a band gap.'),
    bi('核对 PBE 基态与响应及能量收敛，试增大真空和基组。此功能不构造实验谱或激发态结构。','Verify PBE ground state and response convergence, and test the cell and basis. This feature does not construct an experimental spectrum or excited-state geometry.'),
    bi('9.1 GPW 孤立 Γ 对角化 ENERGY，仅中性闭壳层单重态。','CP2K 9.1 GPW isolated Γ ENERGY diagonalization; neutral closed-shell singlets only.'),
    ['https://github.com/cp2k/cp2k/blob/v9.1.0/tests/QS/regtest-tddfpt/H2O_tddfpt-s-1.inp']),
  lesson('dimerDr','MOTION/GEO_OPT/TRANSITION_STATE/DIMER','DR','angstrom','0.01',
    bi('分子候选过渡态','Candidate molecular transition state'),
    bi('Dimer 两图像近邻间距，不是反应物和产物的距离。显式方向决定初始旋转。平移与旋转均用 CG 和 2PNT 线搜索。','Separation of neighboring dimer images, not the reactant–product distance. The supplied vector starts the rotation. Translation and rotation both use CG with a 2PNT line search.'),
    bi('从 0.01 Å 起步。方向用靠近候选鞍点的反应位移或频率模，按坐标原子顺序给全。','Start at 0.01 Å. Use a reaction displacement or normal mode from near a candidate saddle, in full coordinate order.'),
    bi('最终独立算振动，核对一个有意义的虚频与模式方向；仅几何残力小不能证明鞍点。','Independently calculate frequencies and verify one meaningful imaginary mode and its direction. Small residual forces alone do not prove a saddle.'),
    bi('本表单是孤立中性 Γ PBE/GPW CG 搜索，不是 NEB。','This form runs an isolated neutral Γ PBE/GPW CG search, not NEB.')),
  lesson('slabAxis','FORCE_EVAL/DFT','SURF_DIP_DIR','','Z',
    bi('不对称周期薄膜 · 轴对齐晶胞','Asymmetric periodic slab · axis-aligned cell'),
    bi('校正周期重复薄膜的表面偶极，方向必须与真空法向一致。不替代二维开边界。','Corrects the surface dipole for a repeated slab along the chosen vacuum normal. It does not replace a 2D open boundary.'),
    bi('若表面法向确为 Z，选 Z；分别对照无修正、加厚真空，并检查平面平均势。','Choose Z only if it is the actual normal. Compare with correction disabled and increased vacuum, and inspect the planar-averaged potential.'),
    bi('本表单的几何间隙只用于筛查；不能从间隙推断电荷已充分衰减。','The geometric vacuum screen does not establish density decay or convergence.'),
    bi('三维周期正交、中性闭壳层 PBE/GPW Γ 单点；需人工确认真空轴。','3D-periodic orthogonal, neutral closed-shell PBE/GPW Γ single point; requires manual vacuum-axis confirmation.'),
    ['https://github.com/cp2k/cp2k/blob/v9.1.0/tests/QS/regtest-slab/hbn3_1h2o_dipcor_ff.inp']),
  lesson('gapw',dft+'QS','METHOD','','GPW',gamma,
    bi('GAPW 补充核区密度。全电子分支的基组、电子数、与赝势分支的适用目的不同。','GAPW augments the core-region density. The all-electron basis, electron count and purpose differ from the pseudopotential workflow.'),
    bi('对孤立水先试本表单的 H/O → DZVP-ALL-PADE，对照无赝势的 POTENTIAL ALL 与收敛；不要把两种方法总能量直接相减。','Start with H/O → DZVP-ALL-PADE for isolated water; verify POTENTIAL ALL and convergence. Do not directly subtract total energies from the two methods.'),
    bi('目标必有 CP2K 9.1 ALL_BASIS_SETS；GTH 文件不可充当全电子库。','The target needs CP2K 9.1 ALL_BASIS_SETS; a GTH data file is not an all-electron library.'),
    bi('初版限 H/C/N/O 中性闭壳层、NONE / MT、Γ 对角化单点。','Initial scope: H/C/N/O, neutral closed-shell, NONE / MT, Γ diagonalization single point.'),
    ['https://github.com/cp2k/cp2k/blob/v9.1.0/data/ALL_BASIS_SETS','https://github.com/cp2k/cp2k/blob/v9.1.0/tests/QS/regtest-gapw/H2O-gapw-all_noortho.inp']),
  lesson('momentOrder',dft+'PRINT/MOMENTS','MAX_MOMENT','','1',gamma,
    bi('1 输出偶极，2 另输出四极。四极张量不是主日志的三维偶极模。','1 writes the dipole; 2 also writes the quadrupole tensor, not a dipole magnitude.'),
    bi('在同一个中性水分子中先选 1，再选 2；保持计算和参考点一致。','Start at 1 for neutral water; then try 2 without changing the calculation or reference.'),
    bi('核对主日志的参考点、约定与单位，不拿不同参考点的四极分量直接比较。','Verify the reference, convention and units in the main log before comparing quadrupole components.'),
    bi('本表单限 CP2K 9.1 GPW、NONE / MT、中性闭壳层 Γ 单点、无展宽。','CP2K 9.1 GPW, NONE / MT, neutral closed-shell Γ single point, no smearing.')),
  lesson('momentReference',dft+'PRINT/MOMENTS','REFERENCE','','ZERO',gamma,
    bi('ZERO 指实际导出坐标原点。COM 是质心。非零偶极的中性体系，其四极仍可能随参考点改变。','ZERO is the origin of the exported coordinates; COM is the center of mass. A neutral molecule with a nonzero dipole can have an origin-dependent quadrupole.'),
    bi('对同一水分子分别选 ZERO 与 COM，对比偶极、四极及日志中的参考坐标。','Compare the dipole, quadrupole and printed reference coordinates for the same water molecule at ZERO and COM.'),
    bi('比较四极前固定参考点；软件不会平移分子或为带电体系选择原点。','Keep the reference fixed when comparing quadrupoles. The app neither translates the molecule nor chooses an origin for charged systems.'),
    bi('只使用 PERIODIC FALSE；此功能不涉及振动红外强度。','Only PERIODIC FALSE is used; this is not vibrational IR intensity.')),
  lesson('moldenDigits',dft+'PRINT/MO_MOLDEN','NDIGITS','','3',gamma,
    bi('控制电子波函数文件的有效数字，而非 SCF 收敛阈值。使用球谐高斯表示。','Controls electronic-wavefunction file precision, not SCF convergence. Uses spherical Gaussian functions.'),
    bi('水分子用 9 起步；只查看轨道时可试原生默认 3。预计输出 *-MOS-*.molden。','Start at 9 for water. Try the native default of 3 for viewing only. Expected output: *-MOS-*.molden.'),
    bi('核对真实文件的 [Atoms]、[GTO] 与 [MO]；做赝势分析时校验有效核电荷 [Nval]。周期分析还需正确的 [Cell]。','Inspect the actual [Atoms], [GTO] and [MO] blocks. Verify effective nuclear charges [Nval] for pseudopotential analysis, and the correct [Cell] for periodic analysis.'),
    bi('本预设无展宽、无额外空带、已有对角化，仅用于孤立体系的 Γ 点计算。','This isolated Γ-point preset requires existing diagonalization without smearing or extra virtual orbitals.'),
    ['https://www.umsyar.com/651']),
  lesson('u','FORCE_EVAL/SUBSYS/KIND/DFT_PLUS_U','U_MINUS_J','Ha / eV','0 Ha',
    bi('过渡金属氧化物 · 指定 KIND','Transition-metal oxide · selected KIND'),
    bi('作用于所选轨道的有效 U−J。原文省略单位时为 hartree；生成器显式写 [eV]。','Effective U−J on the selected shell. The raw keyword defaults to hartree; the builder explicitly writes [eV].'),
    bi('以不加 U 作为对照。按同一泛函、赝势和投影方法标定，无通用推荐 U。','Use a no-U calculation as a control. Calibrate for the same functional, potential and projector; no universal U applies.'),
    bi('报告标定来源，对比磁矩、带隙和目标能量差对 U 的敏感性。','Cite the calibration and compare the sensitivity of moments, gaps and energy differences to U.'),
    bi('须指定 KIND 和角动量 L。','Specify a KIND and angular momentum L.'))
];

const sections=new Map(cp2kLessons.flatMap(item=>item.sections.map(path=>[path+'|'+item.key,item])));
const fields=new Map(cp2kLessons.map(item=>[item.id,item]));
export const cp2kLessonForSpec=spec=>spec && sections.get(spec.path+'|'+spec.name);

export function mountCp2kLessons({dialog,pane,tabs,link,onLocate}) {
  const doc=dialog.ownerDocument, win=doc.defaultView;
  const controller=new win.AbortController(), {signal}=controller;
  const tr=(zh,en)=>(win.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en') ? en : zh;
  const tab=tabs.tablist.querySelector('[aria-controls="'+pane.id+'"]');
  pane.dataset.cp2kLessons='';
  // Hidden fields belong to a different calculation. Never change RUN_TYPE,
  // smearing or the ensemble simply to expose a field.
  const hint=doc.createElement('p');
  hint.className='cp2k-builder-subtle';
  hint.setAttribute('role','status');
  function clearHint() {hint.hidden=true;hint.textContent='';}
  const locate=onLocate && (id=>{
    clearHint();
    if (onLocate(id)) return;
    hint.hidden=false;
    hint.textContent=tr('当前任务或选项未启用此参数，输入未改动。',
      'This field is inactive for the current calculation or options. No changes made.');
    hint.scrollIntoView({block:'nearest'});
  });
  const guide=mountInputGuide({doc,root:pane,engine:'cp2k',lessons:cp2kLessons,tr,signal,onLocate:locate});
  if (onLocate) {
    pane.append(hint);
    guide.panel.addEventListener('input',clearHint,{signal});
    guide.panel.addEventListener('change',clearHint,{signal});
  }
  function translate() {
    clearHint();
    tab.textContent=tr('参数教学','Parameter lessons');
    if (link) link.textContent=tr('查看案例','View lesson');
  }
  translate();
  win.addEventListener('rdt-language-change',translate,{signal});
  dialog.addEventListener('close',()=>controller.abort(),{once:true});
  return {
    show(item) {
      if (!item) return;
      tabs.reveal(pane);
      guide.select(item.id);
      pane.scrollTop=0;
      tab.focus();
    },
    tip(node,getLesson) {
      node.removeAttribute('title');
      return bindCompatibilityTip(node,()=>{
        const item=getLesson(), lesson=typeof item==='string' ? fields.get(item) : item;
        const version=lesson?.version;
        return typeof version==='string' ? version : version ? tr(version.zh,version.en) :
          tr('CP2K 9.1 参数索引；请核对本机编译选项。','CP2K 9.1 schema; check the target build.');
      },{signal});
    }
  };
}
