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

const labels={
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
