import {inputEnergy} from './input-energy.mjs';
import {inputSaveError,inputSaveMessage} from './save-receipt.mjs';
import {revealSetting} from './input-settings.mjs';
import {bindTaskPicker,taskOptions} from './calculation-task-picker.mjs';
import {lammpsTaskSections,lammpsTaskVariants} from './lammps-input-picker.mjs';
import {parseBuildHelp} from './lammps-build-profile.mjs';
import {drawFields,drawHelp,initializesVelocity,requiresOptIn,velocityOrigin} from './lammps-velocity.mjs';
import {hasFrameVelocities,velocityClockConflict} from './potential-velocity.mjs';
import {mountWorkflow,resumeNotes} from './lammps-workflow-view.mjs';
import {workflowFromSingle} from './lammps-workflow-import.mjs';
import {exchanges,isDynamics,kinds} from './lammps-workflow.mjs';
import {workflowLessons} from './lammps-workflow-lessons.mjs';
import {analyticPairs,interfacePairs,solidStyles,usesPPPM,pairPackage} from './lammps-potentials.mjs';
import {researchUI,setNote} from './research-ui.mjs';
import {mountPaneTabs} from './analysis-layout.mjs';
import {bindCompatibilityTip,inputLessons,mountInputGuide} from './input-guide.mjs';
import * as guide from './input-guide.mjs';
import * as lammps from './lammps-project.mjs';
import {classifyInputTaskSystem,mountInputTaskWizard} from './input-task-wizard.mjs';
import {mountInputPackageSummary} from './input-package-summary.mjs';
import {mountParameterPolicy} from './input-parameter-policy.mjs';
import {mountInputParameterRecipe} from './input-parameter-recipe.mjs';

// LAMMPS units and fix n(h): damping times are times, not step counts.
// https://docs.lammps.org/units.html · https://docs.lammps.org/fix_nh.html
import {lammpsInputUnits as scales,unitSummary,unitGuide,withUnitEquivalent} from './lammps-input-units.mjs';
const perUnit=['pair','pairTable','solidStyle','hybridTypes','hybridPairs','library','libraryOrder','aireboCut','qeqTolerance','qeqCutoff','epsilon','sigma','cutoff','potential','elements','masses','bond','bondK','bondR0',
    'temperature','endTemperature','pressure','dt','tdamp','pdamp','ftol',
    'ljMode','mix','epsilonByType','sigmaByType','ljCross','neighborSkin','minDmax','minDt','langevinDamp',
    'endPressure','pressureY','pressureZ','endPressureY','endPressureZ','boxTarget','boxTargetY','boxTargetZ','equilTemp','equilDamp','adaptMaxDt','adaptDisplacement'];

// Examples are teaching material, not presets. The editor only changes values
// when a parameter is edited or an explicit fill/reset button is pressed.
function editorLessons(){
    const t=(zh,en)=>({zh,en});
    const docs=(...pages)=>pages.map(page=>'https://docs.lammps.org/'+page+'.html');
    const core=t('标准命令，无需额外编译包。','Standard command; no extra package required.');
    const standard=t('参考 22Jul2025 Update 4 · 内置命令；旧版请查目标程序手册。',
        'Reference: 22Jul2025 Update 4 · built in. Check the target manual for older releases.');
    return [...inputLessons('lammps'),
        {id:'boundary',title:t('boundary · 周期与非周期边界','boundary · Periodicity'),
            meaning:t('p 使粒子跨面相互作用；f 固定盒面，s 随粒子伸缩，m 限制向内收缩。','p connects opposite faces. f fixes a face, s follows the atoms, and m limits inward shrinkage.'),
            system:t('面内周期、法向有真空的薄膜','Slab with in-plane periodicity and vacuum along Z'),
            example:t('法向不重复时，可从 p p f 和足够大的真空区开始，先用 run 0 检查。','For a non-repeating Z direction, try p p f with ample vacuum and inspect a run 0 first.'),
            check:t('f 不是反射墙；越界可能丢原子。不要对这一方向控压。','f is not a reflecting wall. Atoms can be lost outside the box. Avoid barostating this axis.'),
            version:core,sources:docs('boundary','fix_nh')},
        {id:'mass',title:t('mass · 类型质量','mass · Type masses'),
            meaning:t('本模板将每个类型的质量写入结构文件的 Masses 段，顺序是类型编号，不是原子行号。','The data file lists a mass per type under Masses, in type ID order rather than atom row order.'),
            system:t('两个类型的约化 Lennard-Jones 流体','Two-type reduced Lennard-Jones fluid'),
            example:t('若类型 2 的粒子质量是类型 1 的两倍，选 lj，按编号填 1 2。','For type 2 particles twice as heavy as type 1, choose lj and enter 1 2 in type order.'),
            check:t('核对势文件、同位素与约化基准；不要把 g/mol 数值直接当作约化质量。','Verify the potential, isotopes and reference mass. Do not transfer g/mol directly to reduced units.'),
            version:core,sources:docs('mass','units')},
        {id:'lj/cut',aliases:['epsilon','sigma','cutoff','ε','σ'],title:t('lj/cut · 势阱与截断','lj/cut · Well depth and cutoff'),
            meaning:t('ε 是势阱深度，σ 是势能过零距离，不是最低点距离；截断半径按长度输入。','ε is the well depth. σ is the zero crossing, not the distance at minimum energy. Enter the cutoff as a length.'),
            system:t('单组分约化 LJ 液体','Single-component reduced LJ liquid'),
            example:t('可从 lj 下 ε = 1、σ = 1、截断 2.5 起步。最低点在约 1.122 σ。','In lj units, try ε = 1, σ = 1 and cutoff = 2.5. The minimum is near 1.122 σ.'),
            check:t('再以截断 3 复查压力与能量。混合物请切换到分类型系数并核实混合规则。','Recheck pressure and energy at cutoff 3. For mixtures select per-type coefficients and verify mixing.'),
            version:t('基础样式。lj/cut/coul/cut 另需电荷列，单个截断值同时用于两项。','Core style. lj/cut/coul/cut additionally requires charges and uses the single cutoff for both terms.'),
            sources:docs('pair_lj','pair_lj_cut_coul')},
        {id:'pair_modify mix',aliases:['pair_coeff','LJ','geometric','arithmetic','sixthpower'],title:t('pair_modify mix · 分类型混合','pair_modify mix · Mixing by type'),
            meaning:t('按类型编号输入同类对参数。geometric 对 ε、σ 均取几何均值；arithmetic 只对 σ 改用算术均值。sixthpower 按六次幂规则同时调整两者。',
                'Enter self terms by type ID. Geometric mixes both ε and σ geometrically. Arithmetic changes only σ to its arithmetic mean. Sixthpower adjusts both using the sixth-power rule.'),
            system:t('二元约化 LJ 液体','Binary reduced LJ fluid'),
            example:t('ε 填 1 0.25，σ 填 1 1.2，选 arithmetic，则 ε₁₂ = 0.5，σ₁₂ = 1.1。','Set ε to 1 0.25 and σ to 1 1.2. Arithmetic gives ε₁₂ = 0.5 and σ₁₂ = 1.1.'),
            check:t('核对类型编号而不是原子行序。若模型需要独立的交叉参数，不要用混合规则代替。','Check type IDs, not atom row order. Mixing is not a substitute for independently fitted unlike terms.'),
            version:standard,sources:docs('pair_modify','pair_lj','pair_lj_cut_coul')},
        {id:'ljCross',aliases:['pair_coeff I J','异类对','cross coefficient','unlike pair'],
            title:t('pair_coeff I J · 显式异类对','pair_coeff I J · Explicit unlike pairs'),
            meaning:t('显式 ε、σ 只替代指定异类对的混合结果。未指定的异类对仍按混合规则生成。','Explicit ε and σ replace mixing for the selected pair only. Other unlike pairs still use the chosen rule.'),
            system:t('独立拟合交叉作用的三组分 LJ 模型','Three-type LJ model with a separately fitted cross interaction'),
            example:t('约化单位下可用 1 2 0.4 0.95 做合成验证；第 3 类相关异类对仍混合。这不是材料参数。','For a synthetic reduced-unit check, enter 1 2 0.4 0.95. The unlike pairs involving type 3 still mix. These are not material parameters.'),
            check:t('编号按导出类型，或用唯一类型标签。1 2 与 2 1 是同一对；ε 为零关闭该对 LJ 项但不关闭库仑。用原主段生成的同一重启文件。','Use exported IDs or unique type labels. 1 2 and 2 1 are one pair. Zero ε turns off only the LJ contribution, not Coulomb. Continue from the original first segment’s binary restart.'),
            version:standard,sources:docs('pair_coeff','pair_modify','pair_lj','pair_lj_cut_coul','read_restart')},
        {id:'kspace_style',aliases:['pppm','KSPACE','lj/cut/coul/long','charge'],title:t('PPPM · 长程静电','PPPM · Long-range electrostatics'),
            meaning:t('实空间计算近邻，倒空间网格计算长程项。accuracy 是相对力误差目标，不是能量阈值。','A real-space sum handles near neighbors and a reciprocal mesh handles long range. Accuracy targets relative force error, not an energy threshold.'),
            system:t('三维周期且电中性的离子晶体','Charge-neutral ionic crystal with 3D periodicity'),
            example:t('核实电荷单位后，以 accuracy = 1e-4 试算，同一构型再试 1e-5。','Verify charge units first. Try 1e-4, then 1e-5 on the same configuration.'),
            check:t('比较最大力差和压力，联动检查实空间截断。此模板不处理带净电荷或二维薄层体系。','Compare the largest force difference and pressure while varying the real-space cutoff. This template excludes net charge and 2D slabs.'),
            version:t('22Jul2025 Update 4 · 必须编译 KSPACE；full 另需 MOLECULE。','22Jul2025 Update 4 · KSPACE required; full also needs MOLECULE.'),
            rule:{packages:['KSPACE']},sources:docs('kspace_style','pair_lj_cut_coul','read_restart')},
        {id:'neighbor',aliases:['neigh_modify','skin','neighborDelay','neighborEvery'],title:t('neighbor · 邻居表重建','neighbor · Rebuild policy'),
            meaning:t('邻居表比力截断多保留 skin。check yes 只在允许的检查步且有原子移动超过半个 skin 时触发常规重建。','Skin extends the force cutoff. With check yes, scheduled checks normally rebuild only if an atom has moved more than half the skin.'),
            system:t('位移较大的周期 LJ 流体','Periodic LJ fluid with mobile atoms'),
            example:t('lj 下从 skin 0.3、bin、every 1、delay 0、check yes 起步；小体系可比较 nsq。','In lj units try skin 0.3, bin, every 1, delay 0 and check yes. Compare nsq for small systems.'),
            check:t('核对危险重建次数和能量漂移。delay 是 every 的整数倍，最小化固定用 1、0。','Review dangerous builds and energy drift. Delay is a multiple of every. For minimization use 1 and 0.'),
            version:standard,sources:docs('neighbor','neigh_modify','minimize')},
        {id:'min_style',aliases:['min_modify','dmax','fire','quickmin','sd'],title:t('min_style · 算法与最大位移','min_style · Algorithm and displacement'),
            meaning:t('CG 和最速下降 SD 按线搜索限制单轴位移；FIRE 和 quickmin 按迭代步限位，并依赖时间步长。','CG and steepest descent limit displacement per component in a line search. FIRE and quickmin use a per-step limit and depend on the timestep.'),
            system:t('有局部应变的金属晶体','Metal crystal with local strain'),
            example:t('metal 下先用 SD、dmax 0.05 Å 解除局部应变；再比较 FIRE、步长 0.001 ps。','In metal units try SD with dmax 0.05 Å, then compare FIRE at 0.001 ps.'),
            check:t('查看终止原因及残余力，不以迭代次数判断收敛；重叠原子应先修正结构。','Check the stop reason and residual forces, not just the iteration count. Resolve overlaps first.'),
            version:standard,sources:docs('min_style','min_modify','minimize')},
        {id:'fix langevin',aliases:['langevinDamp','langevinSeed','NVE'],title:t('fix langevin · 随机热浴','fix langevin · Stochastic bath'),
            meaning:t('Langevin 施加阻尼和随机力，仍需 NVE 积分；此时不是微正则系综。damp 越小耦合越强。','Langevin supplies drag and random forces; NVE still integrates. This is no longer microcanonical. Smaller damp means stronger coupling.'),
            system:t('约化模型液体的随机热浴试算','Stochastic bath for a reduced model fluid'),
            example:t('dt = 0.005 τ、T = 1，可比较 damp = 0.5 和 1 τ。','For dt = 0.005 τ and T = 1 compare damp = 0.5 and 1 τ.'),
            check:t('检查温度分布、质心漂移和输运对阻尼的敏感性。重启不保存随机状态，请换种子并做统计对照。','Check the temperature distribution, center-of-mass drift and transport sensitivity. Restart loses RNG state; use another seed and compare statistics.'),
            version:standard,sources:docs('fix_langevin','fix_nve','read_restart')},
        {id:'pressureMode',aliases:['NPT','aniso','pressureRamp','Pstart','Pstop'],title:t('NPT · 压力坡道与分轴控压','NPT · Pressure ramps and axis control'),
            meaning:t('iso 耦合三轴，aniso 让三个盒长独立响应同一目标值，分轴模式允许 x、y、z 使用不同法向压强。','Iso couples all axes; aniso lets each length respond independently to one target. Axis mode sets separate normal pressures.'),
            system:t('三维周期体相晶体，无真空层','Three-dimensionally periodic bulk crystal without vacuum'),
            example:t('metal 下从 0 到 1000 bar 逐渐加压；dt = 0.001 ps 时可从 Pdamp = 1 ps 试起。','In metal units ramp from 0 to 1,000 bar. At dt = 0.001 ps try Pdamp = 1 ps.'),
            check:t('比较不同加压时长下的体积和压力张量。续算保持终点目标，本模板不施加剪切。','Compare volumes and stress tensors for different ramp times. Continuation holds the final targets. This template does not apply shear.'),
            version:standard,sources:docs('fix_nh','units')},
        ...[
            ['fix shake',['SHAKE','键约束'],'SHAKE 分子键约束','SHAKE bond constraints',
                '仅约束真实类型 1 键长，不猜角或固定原子。','Constrain actual type-1 bonds without inferring angles or freezing atoms.',
                '已知有键二原子分子或单中心与两、三个末端','A bonded dimer or one center with two or three terminals',
                '可从容差 0.0001、20 次迭代起步。','Start with tolerance 0.0001 and 20 iterations.',
                '核对键长漂移与收敛；不把 SHAKE 当速度约束。','Check bond lengths and convergence. SHAKE is not a velocity constraint.',
                '22Jul2025 Update 4 · 依赖 RIGID，分子样式还需 MOLECULE。','22Jul2025 Update 4 · RIGID; molecular styles also need MOLECULE.',['fix_shake','bond_harmonic']],
            ['kspace_modify slab',['薄膜','PPPM slab'],'中性薄膜 PPPM 修正','Neutral PPPM slab correction',
                '在扩展网格上求解 X/Y 周期、Z 固定的中性薄膜。','Solve a neutral X/Y-periodic slab with fixed Z on an extended mesh.',
                '两侧留真空的正交离子薄膜','An orthogonal neutral ionic slab with vacuum on both faces',
                '倍率 3 作为初值，先运行 run 0。','Start with a factor of 3 and try run 0 first.',
                '核对真空和倍率收敛；反射墙只是约束，不是物理表面。','Check vacuum and factor convergence; reflective walls are confinement, not a physical surface.',
                '22Jul2025 Update 4 · KSPACE。','22Jul2025 Update 4 · KSPACE.',['kspace_modify','fix_wall_reflect']],
            ['staged dynamics',['NVT→NVE','分段动力学'],'NVT→NVE 分段动力学','NVT to NVE staged dynamics',
                '恒温预段之后卸掉积分器，保留速度和步数，进入 NVE。','Remove the NVT integrator before NVE; retain velocities and the absolute step clock.',
                '需要先恒温平衡的定胞样品','A fixed-cell sample requiring thermal equilibration',
                '如步长 0.001 ps，可从 Tdamp 0.1 ps 起试。','At dt 0.001 ps, try Tdamp 0.1 ps as a starting point.',
                '检查温度及能量，不从短恒温段推断平衡。','Inspect temperature and energy. A short thermostatted leg does not prove equilibrium.',null,null,['fix_nh','fix_nve','run']],
            ['compute stress/atom',['应力','virial stress'],'逐原子维里应力轨迹','Per-atom virial stress trajectory',
                '写出六个压力×体积分量，不含动能。','Write six pressure × volume components without the kinetic term.',
                '定胞无键原子 LJ 小例','A fixed-cell atomic LJ sample without bonds',
                '把同一帧分量按粒子求和后除以 −V，与全局维里压力比较。','Sum each component over atoms and divide by −V to compare with global virial pressure.',
                '不能报告为局部压力，不要与包含动能的压力直接比。','Do not call it local pressure or compare directly to pressure including kinetic terms.',null,null,['compute_stress_atom','compute_pressure','dump']],
            ['compute heat/flux',['热流','heat correlation'],'热流与自相关','Heat flux and autocorrelation',
                '采样三分量热流并求自相关；只除一次实际盒体积。','Sample three heat-flux components and their autocorrelations; divide by actual volume only once.',
                '已平衡的无键、全周期 LJ 体相','Equilibrated periodic atomic LJ bulk',
                '每 5 步采样、20 个滞后点、每 100 步输出，只用于验证文件。','Every 5 steps, 20 lags and output every 100 steps is a file-check example only.',
                '观察有效相关样本数；不积分或输出热导率。','Inspect correlation counts; no integration or thermal conductivity is produced.',null,null,['compute_heat_flux','fix_ave_correlate','Howto_kappa']],
            ['fix dt/reset',['自适应','adaptive timestep'],'自适应时步预处理','Adaptive-timestep preprocessing',
                '预段按力和速度重算时间步并记录实际时间，正式段恢复固定步。','Estimate dt from forces and velocities and record actual time; restore fixed dt for production.',
                '初始位移可能偏大的合成小例','A synthetic sample with potentially large initial displacement',
                '可先用每步重估、上限 0.01 Å 或 0.01 σ。','Try recalculation every step and a 0.01 Å or 0.01 σ displacement cap.',
                '不能修复重合导致的未定义力，也不作为固定步输运样本。','Does not repair undefined forces at overlaps or produce fixed-step transport samples.',null,null,['fix_dt_reset','timestep','fix_ave_time']]
        ].map(([id,aliases,zh,en,mz,me,sz,se,ez,ee,cz,ce,vz,ve,source])=>({id,aliases,title:t(zh,en),meaning:t(mz,me),
            system:t(sz,se),example:t(ez,ee),check:t(cz,ce),version:vz?t(vz,ve):standard,sources:docs(...source)})),
        {id:'fix box/relax',aliases:['boxRelax','vmax','变胞','晶胞松弛','cell relaxation'],
            title:t('box/relax · 变胞能量最小化','box/relax · Variable-cell minimization'),
            meaning:t('最小化时迭代盒长与原子位置，压力目标用当前单位制；只看维里压力，不用动态温度。','Minimize by adjusting the box lengths and positions. Targets use the selected pressure units, and diagnostics report virial pressure without a temperature contribution.'),
            system:t('已知全周期的正交晶体体相','A known fully periodic orthogonal bulk crystal'),
            example:t('无外压参考可以从 iso 0、vmax 0.0001 起试；等比模式限制体积分数步，分轴限制每条盒长的分数步。','As a zero-pressure trial, start with iso 0 and vmax 0.0001. Coupled mode caps the fractional volume step; independent axes cap each fractional length step.'),
            check:t('核对盒长、残余应力与停止原因，必要时以新晶胞重新最小化。不能替代 NPT；末态 data 不是重启文件。','Check lengths, residual stress and the exit criterion; repeat from the updated cell if needed. Not a substitute for NPT. Final data is not a restart.'),
            version:standard,sources:docs('fix_box_relax','min_style','thermo_modify','write_data','units')},
        {id:'fix ave/chunk',aliases:['densityEnabled','densityAxis','数密度','质量密度','density profile','chunk/atom'],
            title:t('ave/chunk · 沿轴密度剖面','ave/chunk · Axial density profile'),
            meaning:t('沿一轴分成等体积条带，分别对每个时间块内的样本取平均；中心位置为相对盒下边界的无量纲分数。','Partition the fixed box into equal-volume slices along an axis. Average samples for each independent block. Centers are fractions measured from the lower box face.'),
            system:t('定胞薄膜或液体，法向比较稠密区与真空','Fixed-cell slab or liquid; compare material and vacuum along its normal'),
            example:t('先试 Z 轴 16 箱，每 10 步取一次、平均 10 次、每 100 步写一块；稀疏或振荡过大的体系应试更粗的箱或更长采样。','Try 16 Z slices, sample every 10 steps, use 10 samples and write every 100 steps. For sparse or noisy data, try wider slices or longer sampling.'),
            check:t('Ncount 是平均每箱粒子数；数密度乘箱体积后求和应接近总粒子数。质量密度请按单位制换算。不要用单个块判断收敛。','Ncount is the mean population per slice. Sum number density multiplied by slice volume and compare with the total population. Use the selected units for mass density. A single block does not establish convergence.'),
            version:standard,sources:docs('compute_chunk_atom','fix_ave_chunk','units')},
        {id:'compute rdf',aliases:['rdfBins','Nfreq','Nrepeat','Nevery','fix ave/time'],title:t('RDF · 径向分布与配位数','RDF · Pair distribution and coordination'),
            meaning:t('到最大力截断为止分箱。可统计所有原子，或指定中心类型 I 到邻居类型 J 的 g(r) 和累积配位数。','Histogram distances up to the maximum force cutoff. Count all atoms or specify center type I and neighbor type J for g(r) and cumulative coordination.'),
            system:t('三维均匀混合液体','Homogeneous 3D liquid mixture'),
            example:t('100 箱，10 10 100 表示每 10 步取样，每 100 步写出 10 次采样的平均。','With 100 bins, 10 10 100 samples every 10 steps and writes a 10-sample average every 100 steps.'),
            check:t('改变分箱数和取样窗口复查峰位。薄层密度归一化及 special_bonds 排除会影响解读。','Vary bins and sampling windows to check peak positions. Slab normalization and special_bonds exclusions can affect interpretation.'),
            version:standard,sources:docs('compute_rdf','fix_ave_time')},
        {id:'compute msd',aliases:['msdEvery','msdCom','均方位移','mean squared displacement'],
            title:t('MSD · 位移分量、镜像与质心','MSD · Displacement, images & COM'),
            meaning:t('对所有原子计算从本段参考构型到当前构型的展开位移平方，分别输出 x、y、z 和三者之和。可减去质心漂移；参考构型固定，不做多起点平均。',
                'Average the squared unwrapped displacement from the segment’s reference positions over all atoms. Output x, y, z and their sum. COM drift removal is optional; the reference is fixed, not averaged over time origins.'),
            system:t('已平衡的三维周期 LJ 流体，做定胞试算','Equilibrated 3D periodic LJ fluid in a fixed cell'),
            example:t('若 Δt = 0.005 τ，可从每 100 步（0.5 τ）开始，并与每 50 步对照。先核对跨周期面的镜像。','At Δt = 0.005 τ, try a sample every 100 steps (0.5 τ) and compare with 50. Verify images for periodic crossings.'),
            check:t('质心修正不减掉剪切流。变胞位移含整体形变；单一起点和短程弹道段不能证明扩散。续段另起参考构型，勿拼接并拟合。',
                'COM subtraction does not remove shear flow. Changing cells add deformation; a single origin or a short ballistic segment cannot establish diffusion. Do not fit a joined curve across the new continuation reference.'),
            version:standard,sources:docs('compute_msd','fix_ave_time','read_restart','units','Howto_diffusion')},
        {id:'compute vacf',aliases:['vacfEvery','速度自相关','velocity autocorrelation','Green–Kubo'],
            title:t('VACF · 时间原点与积分单位','VACF · Time origin & integral units'),
            meaning:t('输出所有原子的 vₓ(t)vₓ(0)、vᵧ(t)vᵧ(0)、v𝓏(t)v𝓏(0) 的平均值及总和；未归一化、未去质心速度。可为短时相关独立设步数间隔。',
                'Average vₓ(t)vₓ(0), vᵧ(t)vᵧ(0), and v𝓏(t)v𝓏(0) over all atoms and output their sum. No normalization or COM velocity subtraction. Set an independent interval to resolve short-time correlations.'),
            system:t('已平衡的简单液体，做定胞 NVE 对照','Equilibrated simple liquid with fixed-cell NVE for comparison'),
            example:t('real 下若 Δt = 1 fs，可比较每 1 和 5 步采样。VACF 单位为 (Å/fs)²，要按实际时间积分；积分单位为 Å²/fs。',
                'At Δt = 1 fs in real units, compare sampling every one and five steps. VACF is in (Å/fs)². Integrate over physical time for Å²/fs.'),
            check:t('仅在三维各向同性的扩散体系，检查相关衰减与积分平台后，才可将总相关积分除以 3 估算自扩散。遇到缺零滞后行、变胞、热浴或独立续段，不能直接套用。本工具不积分。',
                'Only for isotropic 3D diffusion, check the correlation decay and integral plateau before dividing the total integral by 3 to estimate self-diffusion. Do not directly apply this across a missing zero-lag row, changing cell, thermostat, or separate continuation. This tool does not integrate.'),
            version:standard,sources:docs('compute_vacf','fix_ave_time','read_restart','units','Howto_diffusion')},
        {id:'bond_style harmonic',aliases:['bond_coeff','bondK','bondR0'],title:t('harmonic · 简谐键','harmonic · Bond stiffness'),
            meaning:t('势能为 K(r − r₀)²；K 已含常见的 1/2 因子。r₀ 是平衡键长。','The bond energy is K(r − r₀)². K absorbs the usual factor 1/2. r₀ is the equilibrium length.'),
            system:t('只有一种键类型的双原子模型','Diatomic model with a single bond type'),
            example:t('若参考式为 ½k(r − 1 Å)²，k = 200 kcal/(mol·Å²)，使用 real，填 K = 100、r₀ = 1。','Given ½k(r − 1 Å)² with k = 200 kcal/(mol·Å²), use real with K = 100 and r₀ = 1.'),
            check:t('伸长 0.01 Å 应使该键能增加 0.01 kcal/mol。核对键表与时间步长。','A 0.01 Å stretch should raise this bond energy by 0.01 kcal/mol. Verify connectivity and step size.'),
            version:t('需要 MOLECULE。本模板不自动猜键。','Requires MOLECULE. This template never infers bonds.'),
            rule:{packages:['MOLECULE']},sources:docs('bond_harmonic','bond_coeff')},
        {id:'minimize',aliases:['etol','ftol','maxiter','maxeval'],title:t('minimize · 收敛与停止','minimize · Convergence and stopping'),
            meaning:t('当前 CG 模板中，etol 检查相对能量变化，ftol 检查全体系力向量的二范数。达到任一停止条件即退出。','In the CG template, etol checks relative energy change; ftol checks the global force 2-norm. Any stopping condition ends the run.'),
            system:t('采用 metal 单位的定胞晶体预弛豫','Fixed-cell crystal pre-relaxation in metal units'),
            example:t('只按力判断时，可试 etol = 0、ftol = 1e-4 eV/Å，迭代上限 1000，力计算上限 10000。','For a force-only target try etol = 0 and ftol = 1e-4 eV/Å, limiting iterations to 1,000 and evaluations to 10,000.'),
            check:t('达到迭代或力计算上限不等于收敛。核对终止原因与最终力范数，再收紧阈值复算。','Hitting an iteration or evaluation limit is not convergence. Check the stopping reason and force norm, then repeat with tighter tolerances.'),
            version:core,sources:docs('minimize','min_style')},
        {id:'velocity',aliases:['seed','create'],title:t('velocity · 初始速度与种子','velocity · Initialization and seed'),
            meaning:t('新起算可按设定温度生成速度。保留已有速度时，热浴起点不等于重设瞬时动能。','A fresh run can generate velocities at a chosen temperature. With existing velocities a thermostat setpoint does not reset kinetic energy.'),
            system:t('从无速度的周期金属晶体开始 NVT','Starting NVT from a periodic metal crystal without velocities'),
            example:t('例如以 300 K 起步，种子取 4928459。此模板采用高斯分布并移除总线动量。','For example, start at 300 K with seed 4928459. This template uses Gaussian draws and removes total linear momentum.'),
            check:t('检查初温与质心漂移，用多个种子重复抽样。续算不要覆盖保存的速度。','Check the initial temperature and center-of-mass drift. Repeat with different seeds; do not overwrite velocities on restart.'),
            version:core,sources:docs('velocity','read_restart')},
        {id:'thermo',title:t('thermo · 热力学输出频率','thermo · Thermodynamic sampling'),
            meaning:t('指定常规热力学信息的输出间隔，不改变积分步长或温控强度。','Sets the thermodynamic reporting interval, not the integration step or thermostat strength.'),
            system:t('步长 0.001 ps 的金属 NVE 试算','Metal NVE trial with a 0.001 ps step'),
            example:t('间隔 100 对应每 0.1 ps 一次输出；排查起步异常可先缩短为 10。','An interval of 100 samples every 0.1 ps. Try 10 when investigating startup transients.'),
            check:t('观察总能随时间的漂移，而非只比较首尾两点；确认归一化方式。','Inspect total energy drift over time rather than just the endpoints. Check normalization.'),
            version:core,sources:docs('thermo','thermo_style')},
        {id:'dump',title:t('dump · 轨迹与存储量','dump · Trajectory size'),
            meaning:t('按步数间隔写出每个原子的数据。这里的 0 表示不生成 dump 命令。','Writes per-atom data at a step interval. In this editor 0 omits the dump command.'),
            system:t('步长 1 fs 的液体短时扩散试算','Short liquid diffusion trial at 1 fs per step'),
            example:t('每 100 步保存一帧，对应 0.1 ps。10 万步大约产生 1000 个采样间隔。','Saving every 100 steps gives 0.1 ps spacing, or about 1,000 sampling intervals over 100,000 steps.'),
            check:t('核对原子 ID 和镜像标记，估算磁盘占用；若快速运动采样不足，再缩短间隔。','Verify IDs and image flags. Estimate disk use and reduce the interval if fast motion is undersampled.'),
            version:t('使用基础 custom 文本格式，不依赖压缩插件。','Uses the built-in custom text format without compression plugins.'),
            sources:docs('dump','dump_modify')},
        {id:'dumpCoords',aliases:['xs','ys','zs','scaled','分数坐标','fractional coordinates'],
            title:t('xs/ys/zs · 盒内分数坐标','xs/ys/zs · Fractional box coordinates'),
            meaning:t('沿盒矢量而非笛卡尔轴缩放：r = 原点 + xs·a + ys·b + zs·c。镜像 ix/iy/iz 用于恢复展开坐标。','Fractions follow cell vectors, not Cartesian axes: r = origin + xs·a + ys·b + zs·c. Image flags ix/iy/iz recover unwrapped positions.'),
            system:t('具有周期跨面的斜盒轨迹','Tilted-box trajectory with periodic boundary crossings'),
            example:t('xs = 0.25 表示沿 a 矢量四分之一；ix = −1 则展开后再减去一个 a 矢量。','xs = 0.25 is one quarter of vector a; ix = −1 subtracts one a vector in the unwrapped position.'),
            check:t('分数无量纲，不是 Å 或 LJ 约化长度。使用逐帧盒矢量、原点及单位头；已有展开分量不可再按镜像重复展开。','Fractions are dimensionless, not Å or LJ lengths. Use the cell, origin and units header. Do not apply images again to already-unwrapped components.'),
            version:t('参考 22Jul2025 Update 4 · 内置 custom 文本，无额外插件。','Reference: 22Jul2025 Update 4 · built-in custom text, no extra package.'),
            sources:docs('dump','dump_modify','Howto_triclinic')},
        ...workflowLessons(t,docs)
    ];
}

// Respond to language and tab changes in place. No writer ever receives DOM nodes,
// translated labels, paths from the source, or the contents of potential files.
export function showLammpsProject({doc,frame,api,source='',writer=lammps,selectedIndices=[],initialInput,analysisSave}){
    const ui=researchUI(doc),{win,tr,dialog,el,btn,ref,row,input,select,field}=ui;
    const name=String(source).split(/[\\/]/).pop();
    const initialUnits=initialInput?.units??(Object.hasOwn(scales,frame.sourceUnits)?frame.sourceUnits:'metal');
    const anyVelocities=hasFrameVelocities(frame),velocitySource=velocityOrigin(frame);
    const defaults={...writer.lammpsDefaults(initialInput?.job??'minimize',initialUnits),...initialInput};
    const {panel,main,actions,signal}=dialog('sc-lammps','','');
    const form=el('section','rs-card sc-box sc-form'),preview=el('section','rs-card sc-box sc-code');
    const labels=[],controls={},fields={},unitProfiles=new Map(),pairProfiles=new Map();
    let activePair=defaults.pair,restoreUnits=null;
    const equivalents=[];
    const pairFields=['potential','pairTable'];
    let hints,project,invalid,saving=false,timer,selectedFile='',units=initialUnits;
    const selected=Array.from(selectedIndices);
    let workflowMode=false,flowIssue,composer,flowSchedule;
    const copy=(zh,en)=>()=>tr(zh,en);
    function label(node,value){
        const refresh=()=>{node.textContent=typeof value==='function'?value():value;};
        labels.push(refresh);refresh();return node;
    }
    const marked=(node,key)=>ref(node,'lg-'+key);
    const button=(key,title,action,cls='plain')=>label(btn('','lg-'+key,action,cls),title);
    const note=title=>label(el('p','rs-sub'),title);
    const section=(...items)=>{const root=el('div','sc-box');root.append(...items);return root;};
    const fold=(key,title,...items)=>{
        const root=el('details','sc-box ig-task-fold');root.dataset.taskFold=key;
        root.append(label(el('summary'),title),...items);return root;
    };
    const val=k=>controls[k].value;
    const measure=(title,unit)=>()=>title()+' ('+unit(scales[units])+')';
    function version(){
        const target=tr('目标版本：','Target release: ')+(val('version').trim()||tr('未指定','unspecified'));
        return project?.minimumVersion?target+tr(' · 数据格式要求 ≥ ',' · Data layout ≥ ')+project.minimumVersion:target;
    }
    const withTip=(node,details)=>{
        bindCompatibilityTip(node,()=>version()+' · '+details(),{signal});return node;
    };
    const heading=(title,details)=>withTip(label(el('h3'),title),details);
    function entry(key,title,node){
        const f=field('',node);
        label(f.querySelector('span'),title);
        controls[key]=node;fields[key]=f;
        return f;
    }
    function menu(key,title,items,value=defaults[key]){
        const node=select('lg-'+key,items.map(i=>[i[0],i[0]]),value);
        items.forEach(([,title],i)=>label(node.options[i],title));
        return entry(key,title,node);
    }
    function literal(key,title,placeholder='',limit=120){
        const node=input('text','lg-'+key,{value:defaults[key]??'',maxLength:limit,spellcheck:false});
        if(placeholder)labels.push(()=>{node.placeholder=tr('例：','e.g. ')+placeholder;});
        return entry(key,title,node);
    }
    function number(key,title,whole=false){
        const wrapper=entry(key,title,input('number','lg-'+key,{value:defaults[key],step:whole?1:'any'}));
        if(/^(?:boxTarget|pressure|endPressure)[YZ]?$/.test(key)||['dt','minDt','adaptMaxDt','tdamp','pdamp','equilDamp','langevinDamp'].includes(key))
            equivalents.push(withUnitEquivalent(wrapper,controls[key],()=>units,/^(?:boxTarget|pressure|endPressure)/.test(key)?'pressure':'time'));
        return wrapper;
    }
    function toggle(key,title){
        return entry(key,title,input('checkbox','lg-'+key,{checked:defaults[key]}));
    }
    const jobNames=new Map(taskOptions(lammpsTaskSections,lammpsTaskVariants).map(([id,zh,en])=>[id,copy(zh,en)]));
    const job=menu('job',copy('计算任务','Calculation'),writer.lammpsJobs.map(k=>[k,jobNames.get(k)||k]));
    controls.job.autofocus=true;
    const jobPicker=bindTaskPicker(ui,controls.job,{prefix:'lammps',title:['LAMMPS 计算任务','LAMMPS calculations'],
        sections:lammpsTaskSections,variants:lammpsTaskVariants});
    const unitField=menu('units',copy('单位制','Units'),[
        ['metal','metal · ps, bar'],['real','real · fs, atm'],['lj',copy('lj · 约化','lj · reduced')]
    ],initialUnits);
    const unitBox=marked(el('div','lammps-unit-note'),'unit-guide');
    unitBox.setAttribute('role','status');
    labels.push(()=>{
        unitBox.replaceChildren(el('strong','',unitSummary(units,tr)),el('p','',unitGuide(units,tr)));
        if(restoreUnits!==null)unitBox.append(el('p','',(restoreUnits?
            tr('已恢复该单位制的参数。','Restored settings for this style. '):
            tr('已载入该单位制的起始参数。','Loaded starting values for this style. '))+
            tr('质量和势参数不换算。','Masses and potential parameters are not rescaled.')));
        if(frame.unreadVelocity||frame.velocityUnitSource==='conflict'||velocityClockConflict(frame))
            unitBox.append(el('p','is-error',tr('源速度不完整或单位冲突，请核对文件。','Incomplete or conflicting source velocities. Check the file.')));
        else if(anyVelocities)unitBox.append(velocityNote);
    });
    const velocityNote=el('p','');
    function updateVelocityNote(md,mode){
        const origin=frame.cp2kVelocityUnit||frame.velocityUnit||frame.sourceUnits||tr('未知','unknown');
        const unit=({'angstrom/fs':'Å/fs','angstrom/ps':'Å/ps','direct/step':'Direct/step'})[origin]||origin;
        const action=!md?'':initializesVelocity(mode,anyVelocities,velocitySource)?
            tr('重新赋速','Reinitialize'):units==='lj'?tr('请核对约化标度','Check reduced units'):
            mode==='convert'?tr('换算并沿用','Convert and use'):tr('保留原速度','Keep input velocities');
        const source=requiresOptIn(velocitySource)?velocitySource.toUpperCase()+' ':'';
        velocityNote.textContent=[tr('源速度','Source velocity')+' · '+source+unit,
            tr('目标','Target')+' · '+scales[units].velocity,action].filter(Boolean).join('  /  ');
    }
    const axes=['x','y','z'];
    const boundaries=axes.map((axis,i)=>menu(axis,axis.toUpperCase(),[
        ['p',copy('p · 周期','p · Periodic')],['f',copy('f · 固定','f · Fixed')],
        ['s',copy('s · 收缩','s · Shrink-wrap')],['m',copy('m · 限制收缩','m · Shrink-wrap, min')]
    ],frame.pbc?.[i]===false?'f':'p'));
    const typeList=marked(el('p','rs-sub'),'types');
    const massHint=button('use-masses',copy('填入参考质量','Use mass hints'),()=>useHint('masses'));
    const elementHint=button('use-elements',copy('按类型填元素','Use type order'),()=>useHint('elements'));
    let buildProfile=null,profileError=false;
    const buildBox=marked(el('details','lw-fold'),'build-box');
    const help=marked(el('textarea'),'build-help');
    help.rows=5;help.maxLength=524289;help.spellcheck=false;
    labels.push(()=>help.setAttribute('aria-label',tr('目标程序 lmp -help 输出','Target lmp -help output')));
    const profileStatus=marked(el('p','rs-sub'),'build-status');
    profileStatus.setAttribute('role','status');
    function describeProfile(){
        const status=profileError?tr('未应用。请粘贴完整的 lmp -help，包含编译包和样式清单。原设置保持不变。',
            'Not applied. Paste a complete lmp -help listing with packages and styles. Previous settings remain active.'):
            buildProfile?buildProfile.version+' · '+buildProfile.styles.get('Pair').size+tr(' 种对势，',' pair styles, ')+
            buildProfile.styles.get('Fix').size+tr(' 种 fix。手动修改日期或包名将解除样式检查。',' fix styles. Editing the date or packages clears this profile.'):
            tr('尚未导入目标样式表。','No target style listing imported.');
        setNote(profileStatus,status,profileError);
    }
    labels.push(describeProfile);
    const readBuild=button('build-apply',copy('读取并核对','Read & check'),()=>{
        try{
            buildProfile=parseBuildHelp(help.value);
            controls.version.value=buildProfile.version;
            controls.packages.value=buildProfile.packages;
            controls.modelReady.checked=false;
            profileError=false;help.value='';describeProfile();edit();
        }catch(e){
            if(e.code!=='buildHelp')throw e;
            profileError=true;describeProfile();help.focus();
        }
    });
    const clearBuild=button('build-clear',copy('清除目标信息','Clear target'),()=>{
        buildProfile=null;profileError=false;controls.version.value=controls.packages.value=help.value='';
        controls.modelReady.checked=false;describeProfile();edit();
    });
    buildBox.append(label(el('summary'),copy('按 lmp -help 核对模块','Check modules against lmp -help')),
        section(note(copy('粘贴目标程序的完整帮助文本。仅读取版本、包名、样式和镜像位数，原文不会写入配方或 ZIP。',
            'Paste the complete target help. Only version, packages, styles and image width are used. The text stays out of recipes and ZIPs.')),
            help,row(readBuild,clearBuild),profileStatus));
    const structure=section(
        heading(copy('结构与边界','Structure & boundaries'),copy('atom_style 与结构文件一致；分子拓扑需要 MOLECULE。','atom_style follows the data file. Molecular topology requires MOLECULE.')),
        note(copy('控制脚本通过 read_data 读取独立结构。切换单位制会恢复该单位下的参数，不换算原始坐标。','The script reads a separate structure with read_data. Switching units restores a separate set of values, without rescaling coordinates.')),
        row(...boundaries),typeList,
        literal('masses',measure(copy('按类型填质量','Masses by type'),u=>u.mass),'',100000),row(massHint),
        note(copy('留空时使用结构已有的质量。若缺少质量，请按类型编号顺序空格分隔填写；采用参考值前须核对同位素和力场。','Leave blank to use existing masses. Supply missing values in type order, separated by spaces. Check isotopes and force-field masses before using hints.')),
        fold('version',copy('版本与模块','Build settings'),
        row(literal('version',copy('发行日期','Release date'),'22Jul2025',32),literal('packages',copy('可用编译包','Installed packages'),'MANYBODY MOLECULE',4096)),
        note(copy('按目标程序 lmp -help 填日期和包名。留空代表未核实，确认无编译包才填 none。目标为 30Sep2026 或更新时，主算和续算日志会记录单位制与维数，轨迹首帧会标注单位制。',
            'Use the date and packages from lmp -help. Leave unverified fields blank. Enter none only for a known empty package list. For targets from 30Sep2026, both logs record units and dimensions and the first dump frame identifies the unit system.')),buildBox));
    const pairs=lammps.lammpsPairs;
    const standard=copy('参考 22Jul2025 Update 4 · 内置命令，请对照目标构建。','Reference: 22Jul2025 Update 4 · built-in commands. Check the target build.');
    const pairTip=()=>val('pair')+' · '+(usesPPPM(val('pair'))?
        tr('22Jul2025 Update 4 · PPPM 需要 KSPACE 和原子电荷。','22Jul2025 Update 4 · PPPM needs KSPACE and atomic charges.'):val('pair').startsWith('lj/')?
        tr('基础样式。截断库仑项需要含电荷的原子样式。','Core style. Truncated Coulomb needs an atom style with charge.'):
        analyticPairs.includes(val('pair'))?tr('请逐对给出参数。','Specify all pair coefficients.'):
        val('pair')==='deepmd'?tr('请预先核对模型与插件。','Check the model and plugin first.'):
        pairPackage(val('pair'))+' · '+(val('pair')==='reaxff'?'real':'metal')+' · '+tr('需另备势文件','Supply potential files separately'));
    const pair=menu('pair',copy('相互作用','Interaction'),pairs.map(v=>[v,v==='hybrid'?
        copy('hybrid · 多体势与 LJ 界面','hybrid · Solid + LJ interface'):v]));
    const sharedLJ=section(row(number('epsilon',measure(()=> 'ε',u=>u.energy)),number('sigma',measure(()=> 'σ',u=>u.length))),
        note(copy('所有类型共用一组 LJ 系数。示例仅供试算，不代表真实材料。','One LJ set for all types. Examples are not fitted material parameters.')));
    const typeOrder=marked(el('p','rs-sub'),'lj-order');
    const cross=marked(el('textarea','sc-paste'),'ljCross');
    cross.maxLength=16384;cross.spellcheck=false;
    labels.push(()=>{cross.placeholder=tr('例：','e.g. ')+'1 2 0.4 0.95';});
    const typeLJ=section(typeOrder,
        literal('epsilonByType',measure(copy('各类型 ε','ε by type'),u=>u.energy),'1 0.25',100000),
        literal('sigmaByType',measure(copy('各类型 σ','σ by type'),u=>u.length),'1 1.2',100000),
        menu('mix',copy('异类混合规则','Unlike-pair mixing'),[
            ['geometric',copy('geometric · 几何平均','geometric · geometric mean')],
            ['arithmetic',copy('arithmetic · σ 算术平均','arithmetic · arithmetic σ')],
            ['sixthpower',copy('sixthpower · 六次幂','sixthpower · sixth power')]]),
        note(copy('每栏按上方编号填每种类型的同类对参数，空格分隔。截断半径仍然共用。','In each field enter self terms in the order above, separated by spaces. The cutoff is shared.')),
        heading(copy('交叉系数覆盖','Unlike-pair overrides'),standard),
        entry('ljCross',()=>tr('可选：I J ε σ','Optional: I J ε σ')+' ('+scales[units].energy+' · '+scales[units].length+')',cross),
        note(copy('每行一个异类对，用空格分隔。使用上方编号或区分大小写的唯一类型标签。留空不覆盖；没列出的对仍按所选规则混合。',
            'One unlike pair per line, separated by spaces. Use IDs above or unique case-sensitive type labels. Leave blank for mixing only. Unlisted pairs still mix.')));
    const lj=section(menu('ljMode',copy('LJ 系数','LJ coefficients'),[
        ['shared',copy('全类型共用','Shared across types')],['byType',copy('按类型指定并混合','Per type with mixing')]]),
        sharedLJ,typeLJ);
    const cutoff=number('cutoff',measure(copy('截断半径','Cutoff'),u=>u.length));
    const table=marked(el('textarea','sc-paste'),'pairTable');
    table.maxLength=65536;table.spellcheck=false;
    const tableTitle=()=>{
        const {energy:e,length:l}=scales[units];
        return val('pair')==='morse'?'I J D₀ α r₀ ('+e+' · 1/'+l+' · '+l+')':
            'I J A ρ C ('+e+' · '+l+' · '+e+'·'+l+'⁶)';
    };
    // Suggest only type pairs, never numerical coefficients. Retain all
    // typed rows for review, including any malformed rows or duplicates.
    function pairRows(hybrid){
        const n=hints?.groups?.length;
        if(!n||n>64)return [];
        if(hybrid){
            try{return interfacePairs(n,val('hybridTypes')).pairs;}catch{return [];}
        }
        const result=[];
        for(let i=1;i<=n;i++)for(let j=i;j<=n;j++)result.push(i+' '+j);
        return result;
    }
    function missingRows(node,pairs){
        const present=new Set();
        for(const line of node.value.split('\n')){
            const [i,j]=line.trim().split(/\s+/).map(Number);
            present.add(Math.min(i,j)+' '+Math.max(i,j));
        }
        return pairs.filter(key=>!present.has(key));
    }
    function addPairs(node,hybrid){
        const missing=missingRows(node,pairRows(hybrid));
        if(!missing.length)return;
        const start=node.value.length;
        const suffix=(start&&!node.value.endsWith('\n')?'\n':'')+missing.join('\n');
        if(start+suffix.length>node.maxLength)return;
        node.setRangeText(suffix,start,start,'end');
        node.focus();edit();
    }
    const fillTable=button('list-pairs',copy('列出缺少的类型对','List missing type pairs'),()=>addPairs(table,false));
    const analytic=section(entry('pairTable',tableTitle,table),row(fillTable),
        note(()=>val('pair')==='morse'?
            tr('每对一行，含同类对。D₀ 为能量，α 为长度倒数，r₀ 为平衡距离。','One row per pair, including self pairs. D₀ is energy, α inverse length and r₀ equilibrium distance.'):
            tr('每对一行，含同类对。A 为能量，ρ 为长度，C 为能量乘长度六次方。请检查近距离坍缩风险。','One row per pair including self pairs. A is energy, ρ length, C energy times length⁶. Check for short-range collapse.')));
    const interfaceInput=marked(el('textarea','sc-paste'),'hybridPairs');
    interfaceInput.maxLength=65536;interfaceInput.spellcheck=false;
    const coverage=marked(el('p','rs-sub'),'hybrid-coverage');
    const fillInterface=button('list-interface',copy('列出缺少的 LJ 对','List missing LJ pairs'),()=>addPairs(interfaceInput,true));
    const hybrid=section(menu('solidStyle',copy('固体相多体势','Solid potential'),solidStyles.map(s=>[s,s])),
        literal('hybridTypes',copy('多体势覆盖的类型编号','Type IDs assigned to the solid'),'1 2',256),
        coverage,entry('hybridPairs',copy('逐对 LJ · I J ε (eV) σ (Å)','LJ by pair · I J ε (eV) σ (Å)'),interfaceInput),row(fillInterface),
        note(copy('仅用于相互独立的两个物体。给固体内的所有类型指定同一个多体势，其余各对逐一填写 LJ。下方填写全部类型的元素，映射中的 NULL 由程序生成。请另备势文件。',
            'For two distinct objects. Use one many-body potential throughout the solid and specify LJ for every remaining pair. Enter all elements below. NULL entries are generated. Supply the potential file separately.')),
        toggle('hybridReady',copy('已确认两相分区和各对参数适用','I checked the two phases and their interactions')));
    function pairCoverage(){
        if(analytic.hidden&&hybrid.hidden)return;
        const mixed=!hybrid.hidden,node=mixed?interfaceInput:table;
        const pairs=pairRows(mixed),missing=missingRows(node,pairs);
        const button=mixed?fillInterface:fillTable;
        button.disabled=!missing.length||node.value.length+1+missing.join('\n').length>node.maxLength;
        if(!mixed)return;
        const names=(hints?.groups||[]).slice(0,12).map(g=>g.id+' '+(g.symbol||'?')).join(' · ');
        coverage.textContent=names+(pairs.length?tr(' ｜共需 '+pairs.length+' 对 LJ，未列出 '+missing.length+' 对',
            ' | '+pairs.length+' LJ pairs required, '+missing.length+' unlisted'):tr(' ｜请先划分两组类型',' | Assign the solid types first'));
    }
    const meam=section(literal('library',copy('MEAM 库文件名','MEAM library filename')),
        literal('libraryOrder',copy('参数文件中的库元素索引顺序','Library order in the parameter file'),'Si C',256),
        note(copy('以下势文件名填写 MEAM 参数文件。库元素顺序与原子类型顺序分开指定。','Use the MEAM parameter file below. Its library indices and the atom type map are independent.')));
    const airebo=section(number('aireboCut',copy('LJ 截断倍数（σ）','LJ cutoff multiplier (σ)')),
        row(toggle('aireboLJ',copy('长程 LJ 项','LJ term')),toggle('aireboTorsion',copy('扭转项','Torsion term'))));
    const reax=section(toggle('zeroCharge',copy('无电荷列时用全零初值启动 QEq','Initialize QEq at zero when charges are absent')),
        row(number('qeqCutoff',copy('QEq 截断 (Å)','QEq cutoff (Å)')),number('qeqTolerance',copy('电荷收敛阈值','QEq tolerance'))),
        note(copy('每步重新平衡电荷，须使用 real 单位和电中性体系。请检查反应时间尺度及周期盒高。','QEq runs every step. Use real units and a neutral system. Check time scales and periodic heights.')));
    const model=section(toggle('modelReady',copy('已确认 deepmd 样式可用，模型含匹配的 type_map','I verified the deepmd style and a matching model type_map')),
        note(copy('支持一个外部模型。请先在目标环境配置 DeePMD-kit。软件不会自动载入插件或模型。','One external model. Configure DeePMD-kit on the target first. This editor does not load plugins or models.')));
    const coul=note(copy('库仑项与 LJ 项使用相同截断半径，不含长程求和，不能代替长程静电模型。','Both terms use the same cutoff. This truncated model does not include long-range electrostatics.'));
    const slabSettings=section(
        number('slabFactor',copy('扩展体积倍率','Extended volume factor')),
        toggle('slabReflect',copy('动力学显式使用 Z 面反射墙','Explicitly use reflective Z walls in dynamics')),
        note(copy('自行设置 p p f；两侧真空至少一个实空间截断距离，不会自动扩盒。','Set p p f yourself. Leave at least one cutoff of vacuum on each Z face. The box is not enlarged.')));
    const pppm=section(number('pppmAccuracy',copy('PPPM 相对力误差目标','PPPM relative force accuracy')),
        note(copy('需 KSPACE、电中性且有非零电荷；默认全周期，薄膜需显式启用。','Requires KSPACE, neutrality and nonzero charges. Default is periodic; slab correction is opt-in.')),
        marked(heading(copy('中性薄膜 PPPM 修正','Neutral PPPM slab correction'),
            copy('22Jul2025 Update 4 · KSPACE。','22Jul2025 Update 4 · KSPACE.')),'slab-heading'),
        toggle('slabEnabled',copy('启用中性薄膜修正','Enable neutral slab correction')),slabSettings);
    const many=section(
        literal('potential',copy('外部势文件名（不含路径）','External potential filename (no path)')),
        literal('elements',copy('按类型编号填写元素','Elements by type ID'),'',100000),row(elementHint),
        note(copy('按类型顺序填写，以空格分隔。ZIP 不含势文件，请自行将单位匹配的势文件放在运行目录。','Separate symbols with spaces in type order. Supply the potential in the run directory with matching units. It is not in the ZIP.')));
    const pairTitle=heading(()=> 'pair_style · '+val('pair'),pairTip);
    const neighborOptions=section(
        row(number('neighborSkin',measure(copy('邻居表余量','Skin'),u=>u.length)),
            menu('neighborStyle',copy('搜索方法','Search method'),[['bin','bin'],['nsq','nsq']])),
        row(number('neighborEvery',copy('检查间隔 every','Check every'),true),number('neighborDelay',copy('等待步数 delay','Delay (steps)'),true)),
        toggle('neighborCheck',copy('仅在位移超过半个余量时常规重建','Check for half-skin motion before scheduled rebuilds')),
        note(copy('delay 须是 every 的整数倍。最小化时用 every 1、delay 0。','Delay must be a multiple of every. Use every 1, delay 0 for minimization.')));
    const force=section(pairTitle,pair,lj,analytic,hybrid,cutoff,coul,pppm,meam,airebo,reax,model,many,
        heading(()=> 'bond_style',copy('harmonic 需要 MOLECULE 和一种键类型。','harmonic requires MOLECULE and one bond type.')),
        menu('bond',copy('键相互作用','Bond model'),[['none',copy('无','None')],['harmonic','harmonic']]),
        row(number('bondK',measure(()=> 'K',u=>u.energy+'/'+u.length+'²')),number('bondR0',measure(()=> 'r₀',u=>u.length))),
        heading(copy('邻居表','Neighbor lists'),standard),
        toggle('neighborEnabled',copy('自定义邻居表重建','Customize neighbor rebuilds')),neighborOptions);
    const boxSettings=section(
        menu('boxMode',copy('松弛模式','Cell relaxation mode'),[
            ['iso',copy('iso · 三轴等比','iso · coupled axes')],['axes',copy('分轴 · 独立盒长','Separate axes · independent lengths')]]),
        number('boxTarget',measure(()=> (val('boxMode')==='axes'?'X · ':'')+tr('目标压力','Target pressure'),u=>u.pressure)),
        row(number('boxTargetY',measure(copy('Y · 目标压力','Y · Target pressure'),u=>u.pressure)),
            number('boxTargetZ',measure(copy('Z · 目标压力','Z · Target pressure'),u=>u.pressure))),
        number('boxVmax',()=>val('boxMode')==='iso'?
            tr('vmax · 体积分数步限','vmax · fractional volume step cap'):
            tr('vmax · 每条盒长的分数步限','vmax · fractional step cap per length')),
        toggle('boxWriteData',copy('运行后保存末态盒与结构（无力场系数）','Write final cell and structure at runtime (no force-field coefficients)')),
        note(copy('正压力通常使盒收缩，0 表示零外压目标。核对末态压力、盒长及停止原因；此设置不是控温控压动力学。',
            'Positive pressure typically compresses the box; 0 targets zero external pressure. Inspect final pressure, box lengths and the exit criterion. This is not isothermal–isobaric dynamics.')));
    const box=section(marked(heading(copy('晶胞松弛 · 变胞能量最小化','Cell relaxation · Variable-cell minimization'),standard),'box-heading'),
        toggle('boxRelax',copy('按目标压力松弛盒长','Relax box lengths toward target pressure')),
        note(copy('仅用于已知三维全周期轴对齐正交盒与 cg / sd。关闭时保留定胞最小化。','Only for a known fully periodic, axis-aligned orthogonal 3D box with cg or sd. Off preserves fixed-cell minimization.')),boxSettings);
    const minimize=section(
        heading(copy('最小化算法与停止条件','Minimizer and stopping criteria'),standard),
        row(menu('minStyle',copy('最小化算法','Minimizer'),[
            ['cg',copy('cg · 共轭梯度','cg · conjugate gradient')],['sd',copy('sd · 最速下降','sd · steepest descent')],
            ['fire','FIRE'],['quickmin','quickmin']]),number('minDt',measure(copy('最小化步长','Minimizer timestep'),u=>u.time))),
        row(number('etol',copy('相对能量容差','Relative energy tolerance')),number('ftol',measure(copy('力容差','Force tolerance'),u=>u.force))),
        row(number('maxiter',copy('最大迭代数','Iteration limit'),true),number('maxeval',copy('最大力计算次数','Force evaluation limit'),true)),
        fold('box',copy('优化细节','Minimizer settings'),
            row(toggle('limitMove',copy('限制最大位移','Limit displacement')),number('minDmax',measure(()=> 'dmax',u=>u.length))),box));
    const langevinSettings=section(
        number('langevinDamp',measure(copy('热浴阻尼时间','Bath damping time'),u=>u.time)),
        row(number('langevinSeed',copy('热浴种子','Bath seed'),true),
            number('langevinContinueSeed',copy('续算热浴种子','Next bath seed'),true)),
        note(copy('NVE 在此只负责积分，体系与热浴交换能量。随机状态不保存在重启文件中。','NVE integrates; energy is exchanged with the bath. RNG state is not saved in a restart.')));
    const pressureControl=section(
        menu('pressureMode',copy('法向控压','Normal pressure control'),[
            ['iso',copy('iso · 三轴耦合','iso · coupled axes')],
            ['aniso',copy('aniso · 独立盒长，同一目标','aniso · independent lengths, one target')],
            ['xyz',copy('x / y / z · 分轴目标','x / y / z · separate targets')]]),
        toggle('pressureRamp',copy('线性改变目标压力','Ramp the target pressure')),
        number('pdamp',measure(()=> 'Pdamp',u=>u.time)));
    const pressureSettings=section(
        row(number('pressure',measure(()=> (val('pressureMode')==='xyz'?'X · ':'')+(controls.pressureRamp.checked?tr('起始压力','Start pressure'):tr('目标压力','Target pressure')),u=>u.pressure)),
            number('endPressure',measure(()=> (val('pressureMode')==='xyz'?'X · ':'')+tr('终点压力','End pressure'),u=>u.pressure))),
        ...['Y','Z'].map(axis=>row(number('pressure'+axis,measure(()=>axis+' · '+(controls.pressureRamp.checked?tr('起始压力','Start pressure'):tr('目标压力','Target pressure')),u=>u.pressure)),
            number('endPressure'+axis,measure(()=>axis+' · '+tr('终点压力','End pressure'),u=>u.pressure)))));
    const shakeSettings=section(
        row(number('shakeTolerance',copy('键约束容差','Bond constraint tolerance')),
            number('shakeIterations',copy('约束最大迭代数','Constraint iteration limit'),true)),
        number('shakeStats',copy('约束统计间隔（0 关闭）','Statistics interval (0 disables)'),true),
        note(copy('仅支持真实类型 1 简谐键的两原子或单中心簇；不猜角。','Requires actual type-1 harmonic bonds in dimers or single-center clusters. No inferred angles.')));
    const shake=section(marked(heading(copy('SHAKE 分子键约束','SHAKE molecular bond constraints'),
        copy('22Jul2025 Update 4 · RIGID 和 MOLECULE。','22Jul2025 Update 4 · RIGID and MOLECULE.')),'shake-heading'),
        toggle('shakeEnabled',copy('约束实际的类型 1 键','Constrain the existing type-1 bonds')),shakeSettings);
    const equilSettings=section(
        row(number('equilSteps',copy('恒温预段步数','Equilibration steps'),true),
            number('equilTemp',measure(copy('预段目标温度','Equilibration temperature'),u=>u.temp))),
        number('equilDamp',measure(copy('预段温控阻尼','Equilibration damping'),u=>u.time)),
        note(copy('保留速度与步号，不二次赋速。与自适应预段互斥。','Keep velocities and steps. No reseeding. Cannot be combined with adaptive preprocessing.')));
    const equil=section(marked(heading(copy('NVT→NVE 分段动力学','NVT to NVE staged dynamics'),standard),'equil-heading'),
        toggle('equilibrateEnabled',copy('先恒温平衡，再用 NVE','Equilibrate in NVT, then run NVE')),equilSettings);
    const adaptSettings=section(
        row(number('adaptSteps',copy('自适应预段步数','Adaptive preprocessing steps'),true),
            number('adaptEvery',copy('重新估计时间步的间隔','Recalculate dt every'),true)),
        row(number('adaptMaxDt',measure(copy('最大预段时步','Maximum preprocessing dt'),u=>u.time)),
            number('adaptDisplacement',measure(copy('位移上限 Xmax','Displacement cap Xmax'),u=>u.length))),
        note(copy('输出预段累计时间和当前 dt；随后恢复固定时步。与 NVT 预段互斥。','Record elapsed time and dt, then restore fixed dt. Cannot be combined with NVT equilibration.')));
    const adapt=section(marked(heading(copy('自适应时步预处理','Adaptive-timestep preprocessing'),standard),'adaptive-heading'),
        toggle('adaptiveEnabled',copy('在固定步生产前运行自适应预段','Use an adaptive stage before fixed-step production')),adaptSettings);
    const drawFieldsPanel=fold('draw',copy('分布与动量','Distribution & momentum'),
        ...drawFields.map(([key,name,items])=>items?
            menu(key,copy(...name),items.map(([id,pair])=>[id,copy(...pair)])):toggle(key,copy(...name))),
        note(copy(...drawHelp)));
    const initialMotion=fold('initial',copy('初始速度','Initial velocities'),
        menu('velocity',copy('初始速度','Initial velocities'),[['auto',requiresOptIn(velocitySource)?copy('自动 · 重新赋速','Auto · reinitialize'):copy('自动：无速度时生成，已有时保留','Auto: create if absent, otherwise keep')],['keep',copy('保留已有速度','Keep existing')],
            ...(anyVelocities?[['convert',copy('换算并沿用','Convert and use')]]:[]),['create',copy('重新生成速度','Create new')]]),
        number('seed',copy('随机种子','Random seed'),true),drawFieldsPanel);
    const bathControl=fold('bath',()=>val('job')==='npt'?tr('温压控制','Thermostat and barostat'):tr('温度控制','Thermostat'),
        toggle('langevin',copy('NVE 积分叠加 Langevin 热浴','Add a Langevin bath to NVE integration')),
        number('tdamp',measure(()=> 'Tdamp',u=>u.time)),langevinSettings,pressureControl);
    const constraints=fold('constraints',copy('约束','Constraints'),shake);
    const preparation=fold('prepare',copy('预处理','Preparation'),equil,adapt);
    const dynamics=section(
        row(number('dt',measure(copy('时间步长','Time step'),u=>u.time)),number('steps',copy('积分步数','Steps'),true)),
        row(number('temperature',measure(()=>val('job')==='nve'&&!controls.langevin.checked?tr('初速温度','Velocity temperature'):tr('起始温度','Start temperature'),u=>u.temp)),
            number('endTemperature',measure(copy('终止温度','End temperature'),u=>u.temp))),
        pressureSettings,initialMotion,bathControl,constraints,preparation);
    const damping=marked(el('p','rs-sub'),'damping');
    const retime=button('retime',copy('应用阻尼起点','Use damping estimates'),()=>{
        const dt=controls.dt.valueAsNumber;
        if(!(dt>0&&Number.isFinite(dt*1000)))return;
        if(policy.write('tdamp',nice(100*dt),'damping'))controls.tdamp.value=nice(100*dt);
        if(val('job')==='npt'&&policy.write('pdamp',nice(1000*dt),'damping'))controls.pdamp.value=nice(1000*dt);
        edit();
    });
    bathControl.append(damping,row(retime));
    const single=note(copy('run 0 计算当前构型的能量与力，不推进时间。','run 0 evaluates the current configuration without advancing time.'));
    const checkpoints=note(copy('轨迹间隔设为正整数后可选坐标、速度和力。轨迹或重启间隔为 0 时关闭对应输出。启用重启后，ZIP 另含续算脚本。','Set a positive trajectory interval to choose coordinates, velocities and forces. Set trajectory or restart to 0 to disable it. Enabling restart adds a continuation script to the ZIP.'));
    const thermoOptions=el('div','ig-output-group');
    thermoOptions.append(label(el('strong','ig-output-title'),copy('热力学附加列','Additional thermo columns')),
        row(toggle('thermoCell',copy('盒长与倾斜量','Box lengths and tilts')),
            toggle('thermoPressureTensor',copy('压力张量','Pressure tensor'))));
    const dumpOptions=marked(el('div','ig-output-group'),'dump-options');
    dumpOptions.append(menu('dumpCoords',copy('轨迹坐标','Trajectory coordinates'),[
        ['wrapped',copy('折回坐标与镜像标记 (x y z + ix iy iz)','Wrapped + images (x y z + ix iy iz)')],
        ['unwrapped',copy('展开坐标 (xu yu zu)','Unwrapped (xu yu zu)')],
        ['scaled',copy('分数坐标与镜像标记 (xs ys zs + ix iy iz)','Fractional + images (xs ys zs + ix iy iz)')]]),
        row(toggle('dumpVelocity',copy('速度 (vx vy vz)','Velocity (vx vy vz)')),
            toggle('dumpForce',copy('力 (fx fy fz)','Force (fx fy fz)'))),
        marked(heading(copy('逐原子维里应力轨迹','Per-atom virial stress trajectory'),standard),'stress-heading'),
        toggle('dumpStress',copy('附加六个维里分量（压力 × 体积）','Include six virial components (pressure × volume)')));
    const heatSettings=section(
        row(number('heatEvery',copy('采样间隔 Nevery','Sample every (Nevery)'),true),
            number('heatLagCount',copy('滞后点（含 0）','Lag points (including zero)'),true)),
        number('heatFrequency',copy('输出间隔 Nfreq','Block interval (Nfreq)'),true),
        note(copy('仅无键全周期原子 LJ 定胞 NVE。不积分，也不输出热导率。','Periodic atomic LJ fixed-cell NVE only. No integration or conductivity output.')));
    const heat=section(marked(heading(copy('热流与自相关','Heat flux and autocorrelation'),standard),'heat-heading'),
        toggle('heatEnabled',copy('输出热流与分量自相关','Write heat flux and autocorrelations')),heatSettings);
    const densitySettings=section(
        row(menu('densityAxis',copy('分箱轴','Binning axis'),axes.map(axis=>[axis,axis.toUpperCase()])),
            menu('densityKind',copy('统计量','Measure'),[
                ['number',copy('数密度','Number density')],['mass',copy('质量密度','Mass density')]])),
        menu('densityBins',copy('等体积条带数','Equal-volume slices'),lammps.lammpsDensityBins.map(n=>[n,String(n)])),
        row(number('densityEvery',copy('采样间隔 Nevery','Sample every (Nevery)'),true),
            number('densityRepeat',copy('每块采样次数 Nrepeat','Samples per block (Nrepeat)'),true)),
        number('densityFrequency',copy('输出间隔 Nfreq','Output interval (Nfreq)'),true),
        note(copy('Nfreq 须是 Nevery 的整数倍且至少为 Nevery × Nrepeat；运行至少要覆盖一个正步完整块。分箱中心从盒下边界起按分数报告。',
            'Nfreq must be a multiple of Nevery and at least Nevery × Nrepeat. Run through a complete block at a positive step. Bin centers are fractions measured from the lower box face.')));
    const density=section(marked(heading(copy('沿轴密度剖面','Axial density profile'),standard),'density-heading'),
        toggle('densityEnabled',copy('输出分块平均密度','Write block-averaged density')),
        note(copy('仅定胞 NVE / NVT，盒面只用 p 或 f，且不启用重启续算。各块独立平均。',
            'Fixed-cell NVE / NVT only, with p or f faces and no restart continuation. Blocks are averaged independently.')),densitySettings);
    const rdfSettings=section(
        number('rdfBins',copy('径向分箱数','Radial bins'),true),
        row(number('rdfTypeI',copy('中心类型 I','Center type I'),true),number('rdfTypeJ',copy('邻居类型 J','Neighbor type J'),true)),
        note(copy('两栏留空统计所有原子，或同时填写两个类型编号。','Leave both empty for all atoms, or enter both type IDs.')),
        row(number('rdfEvery',copy('采样间隔 Nevery','Sample every'),true),number('rdfRepeat',copy('平均次数 Nrepeat','Samples per average'),true)),
        number('rdfFrequency',copy('输出间隔 Nfreq','Output interval (Nfreq)'),true),
        note(copy('Nfreq 须为 Nevery 的整数倍且不小于 Nevery × Nrepeat。','Nfreq must be a multiple of Nevery and at least Nevery × Nrepeat.')));
    const rdf=section(heading(copy('径向分布与配位数','Radial distribution and coordination'),standard),
        toggle('rdfEnabled',copy('输出分段平均 RDF','Write block-averaged RDF')),rdfSettings);
    const msdHeading=marked(heading(copy('MSD · 均方位移','MSD · Mean squared displacement'),standard),'msd-heading');
    const vacfHeading=marked(heading(copy('VACF · 速度自相关','VACF · Velocity autocorrelation'),standard),'vacf-heading');
    const msdSettings=section(
        number('msdEvery',copy('MSD 采样间隔（步）','MSD sample interval (steps)'),true),
        toggle('msdCom',copy('去除整个原子组的质心漂移','Remove center-of-mass drift')),
        note(copy('按周期镜像展开坐标。相对本段初始构型，输出 x、y、z 分量及总均方位移；不拟合扩散系数。',
            'Unwrap using periodic images. Write x, y, z and total MSD from the segment’s initial positions; no diffusion fit.')));
    const msd=section(msdHeading,toggle('msdEnabled',copy('输出运行时 MSD','Write runtime MSD')),msdSettings);
    const vacfSettings=section(
        number('vacfEvery',copy('VACF 采样间隔（步）','VACF sample interval (steps)'),true),
        note(copy('相对本段初始速度，输出 x、y、z 分量及总相关。各行未归一化；不去质心速度、不积分。',
            'Write x, y, z and total correlation with the segment’s initial velocities. Values are unnormalized, without COM subtraction or integration.')));
    const vacf=section(vacfHeading,toggle('vacfEnabled',copy('输出运行时 VACF','Write runtime VACF')),vacfSettings);
    for(const key of ['boxRelax','densityEnabled','msdEnabled','vacfEnabled'])controls[key].setAttribute('data-lmp-field',key);
    const advancedRun=fold('analysis',copy('分析输出','Analysis outputs'),density,heat,rdf,msd,vacf);
    const simpleRun=section(single,minimize,dynamics,
        heading(copy('输出间隔（步）','Output intervals (steps)'),copy('使用基础 thermo、dump 与 restart 命令。','Uses built-in thermo, dump and restart commands.')),
        row(number('thermo',copy('热力学','Thermo'),true),number('dump',copy('轨迹','Trajectory'),true),number('restart',copy('重启','Restart'),true)),
        fold('columns',copy('输出内容','Output fields'),checkpoints,thermoOptions,dumpOptions),advancedRun);
    const run=section(simpleRun);
    const learn=section();
    const pages=[
        ['structure',copy('结构与版本','Structure & version'),structure],
        ['force',copy('力场','Force field'),force],
        ['run',()=>workflowMode?tr('阶段与输出','Stages & output'):tr('计算与输出','Run & output'),run],
        ['learn',copy('其他','More'),learn]
    ];
    const profile={
        engine:'lammps',
        get version(){return val('version');},
        get packages(){return val('packages').split(/[,\s]+/).filter(Boolean);},
        get complete(){return {packages:!!val('packages').trim()};}
    };
    const learnPanel=mountInputGuide({doc,root:learn,engine:'lammps',lessons:editorLessons(),tr,signal,profile,onLocate:(id,lesson)=>{
        if(lesson?.target){
            if(!lesson.forStages){locate(lesson.target);return;}
            if(!workflowMode){flowMode.focus();flowMode.scrollIntoView({block:'nearest'});return;}
            const {index,value}=composer;
            const matches=({kind})=>!lesson.forStages.length||lesson.forStages.includes(kind)||
                (lesson.forStages.includes('md')&&isDynamics(kind));
            const i=matches(value.stages[index])?index:value.stages.findIndex(matches);
            composer.go({stage:i<0?index:i,key:i<0?'kind':lesson.target});return;
        }
        const k=({atom_style:'masses',read_data:'masses',pair_style:'pair',timestep:'dt',
            'fix nvt':'tdamp','fix npt':'pdamp',read_restart:'restart',boundary:'x',mass:'masses',
            'lj/cut':lj.hidden?'pair':sharedLJ.hidden?'epsilonByType':'epsilon',
            ljCross:lj.hidden?'pair':typeLJ.hidden?'ljMode':'ljCross',dumpCoords:dumpOptions.hidden?'dump':'dumpCoords',
            'pair_modify mix':lj.hidden?'pair':'ljMode',kspace_style:pppm.hidden?'pair':'pppmAccuracy',
            neighbor:'neighborEnabled','fix langevin':'langevin','compute rdf':'rdfEnabled',
            'compute msd':'msdEnabled','compute vacf':'vacfEnabled',
            'fix box/relax':'boxRelax','fix ave/chunk':'densityEnabled','fix shake':'shakeEnabled',
            'kspace_modify slab':'slabEnabled','staged dynamics':'equilibrateEnabled','compute stress/atom':'dumpStress',
            'compute heat/flux':'heatEnabled','fix dt/reset':'adaptiveEnabled',
            'bond_style harmonic':val('bond')==='harmonic'?'bondK':'bond',minimize:'etol'})[id]||id;
        if(controls[k])locate(k);
    }});
    const tabs=mountPaneTabs(form,'',pages.map(([,title,pane])=>({name:title(),pane})),{
        onSelect:index=>{
            pages.forEach(([,,pane],i)=>pane.hidden=i!==index);
            form.scrollTop=0;
            if(!learn.hidden)learnPanel.refresh();
        }
    });
    pages.forEach(([id,title],i)=>label(marked(tabs.tablist.children[i],'tab-'+id),title));
    signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    const status=marked(el('p','rs-note'),'notice'),goto=button('locate',copy('定位问题','Locate issue'),()=>flowIssue?composer.go(flowIssue):locate(invalid));
    status.id=tabs.tablist.firstElementChild.id+'-notice';status.setAttribute('role','status');
    const diagnostic=row(status,goto);
    const file=select('lg-file',[]),output=marked(el('textarea','sc-preview'),'preview');
    output.readOnly=true;output.spellcheck=false;output.wrap='off';
    const fileField=field('',file);label(fileField.firstElementChild,copy('预览文件','Preview file'));
    const meta=marked(el('span','rs-sub'),'meta'),warnings=marked(el('ul','sc-tips'),'warnings');
    const plan=marked(el('section','ig-output-summary'),'output-plan');
    let resumeExpanded=false;
    const delivery=marked(el('p','rs-note'),'delivery');delivery.setAttribute('role','status');
    const save=button('save',copy('保存项目 ZIP','Save project ZIP'),send,'primary');
    actions.prepend(inputEnergy({doc,owner:panel,getFrame:()=>frame,save:analysisSave,getUnitStyle:()=>units}),save);
    const reset=button('reset',()=>workflowMode?tr('重置流程','Reset workflow'):tr('重置参数','Reset settings'),()=>{
        // The two editors share the source frame, force field and boundaries.
        // Resetting a workflow must not replace the hidden single-job draft.
        if(workflowMode){composer.reset();edit();return;}
        restoreUnits=null;
        controls.velocityPotim.value='';
        const start=writer.lammpsDefaults(val('job'),units);
        for(const [key,value] of Object.entries(start)){
            const node=controls[key];
            if(node&&!['units','job','version','packages'].includes(key)&&!policy.locked(key)){
                policy.mark(key,value,'default');
                if(node.type==='checkbox')node.checked=value;
                else node.value=value;
            }
        }
        axes.forEach((a,i)=>controls[a].value=frame.pbc?.[i]===false?'f':'p');
        for(const pair of pairs)pairProfiles.delete(units+'|'+pair);
        activePair=start.pair;
        refreshLabels();
        edit();
    });
    const jump=button('show',copy('查看预览','Go to preview'),()=>file.focus());
    const wizardSlot=el('section','sc-box');
    const recipeSlot=el('section','sc-box');
    const singleMode=button('single',copy('单项计算','Single job'),()=>switchMode(false));
    const flowMode=button('workflow',copy('组合模拟','Workflow'),()=>switchMode(true));
    const modes=el('div','lw-modes');
    modes.append(singleMode,flowMode);
    const modeRow=el('div','lw-mode-row');
    modeRow.append(modes,unitField);
    composer=mountWorkflow({ui,anyVelocities,velocitySource,units:()=>units,scales:()=>scales[units],selectedCount:selected.length,onEdit:edit,
        onReveal:()=>tabs.select(2),onPreview:previewStage});
    const transfer=button('to-workflow',copy('用本项创建组合','Start workflow from this job'),previewTransfer);
    const review=marked(el('div','lw-stack lw-transfer'),'transfer');
    review.hidden=true;review.tabIndex=-1;review.id=status.id+'-workflow';
    transfer.setAttribute('aria-controls',review.id);
    transfer.setAttribute('aria-expanded','false');
    review.setAttribute('role','group');
    review.addEventListener('keydown',event=>{
        if(event.key==='Escape'){
            event.stopPropagation();event.preventDefault();closeTransfer(true);
        }
    });
    simpleRun.prepend(row(transfer),review);
    run.append(composer.root);
    // A VASP source clock belongs to this frame, never to a reusable recipe.
    const sourceClock=entry('velocityPotim',copy('原始 POTIM (fs)','Source POTIM (fs)'),
        input('number','lg-velocityPotim',{value:'',min:0,step:'any'}));
    labels.push(()=>{controls.velocityPotim.placeholder=tr('源文件步长','Original time step');});
    const taskRow=el('div','calc-task-row');taskRow.append(job,jobPicker.detail);
    form.prepend(modeRow,unitBox,taskRow);
    learn.prepend(wizardSlot,recipeSlot);
    function switchMode(on){
        if(on===workflowMode)return;
        workflowMode=on;selectedFile='in.workbench';
        if(on)composer.draw();
        refreshLabels();edit();tabs.select(2);form.scrollTop=0;
        if(main.scrollTop)main.scrollTop=0;
    }
    function closeTransfer(refocus=false){
        review.hidden=true;review.replaceChildren();
        transfer.setAttribute('aria-expanded','false');
        if(refocus)transfer.focus();
    }
    function previewTransfer(){
        if(!review.hidden)return closeTransfer(true);
        if(workflowMode||!project)return;
        const source=project;
        const actions=el('div','lw-actions');
        const caption=el('strong');
        caption.id=review.id+'-title';review.setAttribute('aria-labelledby',caption.id);
        review.append(caption);
        try{
            const {workflow,notices}=workflowFromSingle(settings(),frame);
            const [s]=workflow.stages;
            const before=composer.value.stages.length;
            caption.textContent=tr('第 1 段','Stage 1')+' · '+tr(...kinds[s.kind])+
                (isDynamics(s.kind)?' · '+s.steps+tr(' 步',' steps')+' · '+nice(s.steps*s.dt)+' '+scales[units].time:'');
            review.append(el('p','lw-note',tr('将替换 '+units+' 的 '+before+' 段组合草稿，可撤销。单项参数保留，力场与边界共用。',
                'Replaces the '+units+' workflow ('+before+' stages). You can undo this. The single job stays intact. Both modes share the force field and boundaries.')));
            if(notices.length){
                const list=el('ul','lw-note');
                for(const note of notices)list.append(el('li','',tr(note.zh,note.en)));
                review.append(list);
            }
            actions.append(btn(tr('确认创建','Create workflow'),'lg-confirm-transfer',()=>{
                if(project!==source||review.hidden||workflowMode)return;
                composer.replaceWorkflow(workflow);
                switchMode(true);
                composer.root.querySelector('[data-rs="lw-stage-0"]')?.focus();
            },'primary'));
        }catch(error){
            caption.textContent=tr('暂不能转为组合','Cannot start this workflow');
            review.append(el('p','lw-note',display(error)));
            const key=error.field;
            if(Object.hasOwn(controls,key))actions.append(btn(tr('前往设置','Go to setting'),'lg-transfer-locate',()=>{
                closeTransfer();locate(key);
            },'plain'));
        }
        actions.append(btn(tr('取消','Cancel'),'lg-cancel-transfer',()=>closeTransfer(true),'plain'));
        review.append(actions);review.hidden=false;transfer.setAttribute('aria-expanded','true');
        review.focus();review.scrollIntoView({block:'nearest'});
    }
    function previewStage(index,focus,resume=false){
        const s=flowSchedule?.stages[index];if(!s||!project)return;
        if(resume){
            if(!s.resume)return;
            file.value=s.resume;showFile();
            if(focus){output.focus();output.setSelectionRange(0,0);}
            return;
        }
        file.value='in.workbench';showFile();
        const start=output.value.indexOf('# '+s.prefix+'\n');
        if(start<0)return;
        const end=output.value.indexOf('\n# s',start+2);
        const height=parseFloat(win.getComputedStyle(output).lineHeight)||18;
        output.scrollTop=Math.max(0,s.line-2)*height;
        if(focus){
            output.focus();output.setSelectionRange(start,end<0?output.value.length:end);
            output.scrollTop=Math.max(0,s.line-2)*height;
        }
    }
    form.append(...pages.map(p=>p[2]),row(reset,jump));
    const fileRow=row(fileField,meta),remedy=marked(el('div','lw-problems'),'remedy');
    preview.append(fileRow,composer.problemList,remedy,output,plan,warnings,delivery);
    const saveScope=copy('仅保存到本机。ZIP 包含分开的控制脚本与结构数据，不会修改原结构或提交作业。','Local ZIP only. Control scripts and structure data stay separate. No structure edits or job submission.');
    if(win.rdtReading)win.rdtReading.bind(save,saveScope);
    else preview.append(note(saveScope));
    main.append(form,preview);
    const snapshot=guide.mountInputSnapshot?.({parent:preview,engine:'lammps',signal,english:()=>ui.english});
    const inventory=mountInputPackageSummary({parent:preview,engine:'lammps',signal,english:()=>ui.english});
    const systems=['0d','slab','3d','unknown'];
    const taskLabels={
        run0:{zh:'单点检查 · run 0',en:'Single point · run 0'},
        minimize:{zh:'能量最小化',en:'Energy minimization'},
        nve:{zh:'分子动力学 · NVE',en:'Dynamics · NVE'},
        nvt:{zh:'恒温 · NVT',en:'Thermostat · NVT'},
        npt:{zh:'等温等压 · NPT',en:'Isothermal–isobaric · NPT'}
    };
    const candidates=['run0','minimize','nve','nvt','npt'].map(id=>({id,label:taskLabels[id],
        systems:id==='npt'?['3d']:systems,
        patch:[{key:'task',value:id,label:{zh:'计算任务',en:'Calculation task'}}]}));
    const wizard=mountInputTaskWizard({parent:wizardSlot,engine:'lammps',signal,english:()=>ui.english,
        read:()=>({system:classifyInputTaskSystem(frame),fields:{task:val('job')},tasks:candidates,scope:frame}),
        onApply:patch=>{
            if(patch?.length!==1||patch[0].key!=='task'||!writer.lammpsJobs.includes(patch[0].value))return false;
            const next=patch[0].value;
            try{writer.buildLammpsProject(frame,settings(next));}catch{return false;}
            controls.job.value=next;
            controls.job.dispatchEvent(new win.Event('change',{bubbles:true}));
            return true;
        }
    });
    const recipeKeys=['thermo','thermoCell','thermoPressureTensor'];
    const recipe=mountInputParameterRecipe({parent:recipeSlot,engine:'lammps',signal,english:()=>ui.english,
        read:()=>({target:val('version'),scope:val('job')+':'+val('units'),values:{
            thermo:val('thermo'),thermoCell:controls.thermoCell.checked,thermoPressureTensor:controls.thermoPressureTensor.checked
        }}),
        onApply:changes=>{
            const entries=Object.entries(changes||{});
            if(!entries.length||entries.some(([key,value])=>!recipeKeys.includes(key)||
                (key==='thermo'?!(Number.isSafeInteger(value)&&value>0):typeof value!=='boolean')))return false;
            if(!policy.guard(changes))return false;
            try{writer.buildLammpsProject(frame,{...settings(),...changes});}catch{return false;}
            for(const [key,value] of entries){
                if(policy.locked(key))continue;
                policy.mark(key,value,'recipe');
                if(key==='thermo')controls.thermo.value=String(value);
                else controls[key].checked=value;
            }
            edit();
            return true;
        }
    });
    const measureName=(zh,en,key)=>()=>tr(zh,en)+' ('+scales[units][key]+')';
    const pressureName=(axis,end=false)=>()=>{
        const dir=val('pressureMode')==='xyz'?axis+' · ':'';
        const desc=end?tr('末压','End P'):controls.pressureRamp.checked?tr('初压','Start P'):tr('压力','Pressure');
        return dir+desc+' ('+scales[units].pressure+')';
    };
    const policy=mountParameterPolicy({parent:preview,engine:'lammps',english:()=>ui.english,signal,controls,
        fields:{dt:measureName('时间步长','Time step','time'),steps:['积分步数','Steps'],
            temperature:measureName('初温','Start T','temp'),endTemperature:measureName('末温','End T','temp'),
            tdamp:measureName('温浴','Tdamp','time'),pdamp:measureName('压浴','Pdamp','time'),
            seed:['赋速种子','Velocity seed'],langevinDamp:measureName('热浴阻尼','Bath time','time'),
            langevinSeed:['热浴种子','Bath seed'],langevinContinueSeed:['续算热浴种子','Restart bath seed'],
            pressure:pressureName('X'),pressureY:pressureName('Y'),pressureZ:pressureName('Z'),
            endPressure:pressureName('X',true),endPressureY:pressureName('Y',true),endPressureZ:pressureName('Z',true),
            ftol:measureName('力容差','Force tolerance','force'),
            thermo:['热力学间隔','Thermo stride'],dump:['轨迹间隔','Dump stride'],restart:['重启间隔','Restart stride']},
        scope:key=>perUnit.includes(key)?units:'',
        initial:key=>Object.hasOwn(initialInput??{},key)&&(!perUnit.includes(key)||units===initialUnits),
        visible:key=>{
            if(workflowMode||fields[key].hidden)return false;
            if(key==='thermo')return true;
            if(key==='ftol')return val('job')==='minimize';
            if(key==='pdamp'||/^(?:pressure|endPressure)[YZ]?$/.test(key))return val('job')==='npt';
            if(key.startsWith('langevin'))return !langevinSettings.hidden;
            return ['nvt','nve','npt'].includes(val('job'));
        }});
    output.after(policy.panel);
    signal.addEventListener('abort',()=>snapshot?.dispose(),{once:true});
    const title=panel.querySelector('h2');
    title.parentElement.append(diagnostic);
    withTip(title,()=>pairTip()+((val('bond')==='harmonic'||project?.requiredPackages?.includes('MOLECULE'))?' · MOLECULE':''));
    function refreshLabels(){
        labels.forEach(refresh=>refresh());
        title.textContent=tr('生成 LAMMPS 输入','LAMMPS input generator');
        title.nextElementSibling.textContent=(name?name+' · ':'')+frame.atoms.length+tr(' 个原子',' atoms');
        panel.setAttribute('aria-label',title.textContent);
        actions.querySelector('[data-rs=close]').textContent=tr('关闭','Close');
        tabs.tablist.setAttribute('aria-label',tr('输入参数','Input settings'));
        output.setAttribute('aria-label',tr('文件内容预览','File preview'));
        if(hints)describeTypes(hints.groups);
    }
    function locate(key){
        if(workflowMode&&(simpleRun.contains(controls[key])||key==='job'||key==='velocity')){
            const focusKey=({job:'kind',temperature:'t0',endTemperature:'t1',restart:'checkpoint',langevin:'kind',
                msdEnabled:'msd',rdfEnabled:'rdf',vacfEnabled:'vacf',densityEnabled:'profile',heatEnabled:'heat',
                shakeEnabled:'shake',dumpCoords:'coords',equilibrateEnabled:'kind',adaptiveEnabled:'kind'})[key]||key;
            composer.go({stage:composer.index,key:focusKey});return;
        }
        const target=key==='job'||fields[key]?.hidden?jobPicker.button:controls[key];
        if(!target)return;
        tabs.reveal(target);
        revealSetting(target);
        const visible=target.closest('[hidden]')?jobPicker.button:target;
        visible.focus();visible.scrollIntoView({block:'nearest'});
    }
    function describeTypes(groups){
        const summary=groups.slice(0,12).map(g=>g.id+': '+(g.symbol||'?')).join(' · ');
        const pairs=groups.slice(0,12).map(g=>g.id+': '+(g.symbol||'?')+
            (g.label&&g.label!==g.symbol?' ['+String(g.label).slice(0,64)+']':'')).join(' · ');
        typeOrder.textContent=tr('类型顺序','Type order')+' ('+groups.length+') · '+pairs+(groups.length>12?' …':'');
        typeList.textContent=hints?'atom_style '+(project?.style||hints.style)+' · '+summary+(groups.length>12?' …':''):'';
    }
    function refreshTypes(){
        hints=null;
        try{hints=writer.lammpsTypeHints(frame,units);}catch{/* The writer reports validation failures. */}
        describeTypes(hints?.groups||[]);
        massHint.disabled=!hints?.masses;elementHint.disabled=!hints?.elements;
        controls.masses.placeholder=hints?.masses?.slice(0,128)||'';
        controls.elements.placeholder=hints?.elements?.slice(0,128)||'';
    }
    function useHint(key){
        if(!hints?.[key])return;
        if(key==='elements')controls.hybridReady.checked=controls.modelReady.checked=false;
        controls[key].value=hints[key];edit();controls[key].focus();
    }
    function changePair(){
        if(activePair===val('pair'))return;
        // Identical-looking coefficient triples have different physical meanings.
        pairProfiles.set(units+'|'+activePair,Object.fromEntries(pairFields.map(k=>[k,val(k)])));
        activePair=val('pair');
        const settings=pairProfiles.get(units+'|'+activePair)||defaults;
        for(const k of pairFields)controls[k].value=settings[k];
        controls.zeroCharge.checked=false;
    }
    function changeUnits(){
        if(val('units')===units)return;
        unitProfiles.set(units,Object.fromEntries(perUnit.map(key=>[key,val(key)])));
        units=val('units');
        restoreUnits=unitProfiles.has(units);
        const settings=unitProfiles.get(units)||writer.lammpsDefaults(val('job'),units);
        for(const key of perUnit)controls[key].value=settings[key];
        activePair=val('pair');
        controls.modelReady.checked=controls.zeroCharge.checked=false;
        refreshTypes();
        if(workflowMode)composer.draw();
    }
    function nice(x){return String(Number(x.toPrecision(8)));}
    function layout(){
        jobPicker.sync();
        panel.classList.toggle('lw-active',workflowMode);
        const job=val('job'),pair=val('pair'),isLJ=pair.startsWith('lj/'),md=['nve','nvt','npt'].includes(job);
        const npt=job==='npt',thermostat=npt||job==='nvt',harmonic=val('bond')==='harmonic';
        const bath=job==='nve'&&controls.langevin.checked,xyz=val('pressureMode')==='xyz',ramp=controls.pressureRamp.checked;
        const create=initializesVelocity(val('velocity'),anyVelocities,velocitySource);
        const dynamic=workflowMode?composer.value.stages.some(s=>isDynamics(s.kind)):md;
        const velocity=workflowMode?composer.value.velocity:val('velocity');
        if(anyVelocities)updateVelocityNote(dynamic,velocity);
        sourceClock.hidden=frame.velocityUnit!=='direct/step'||!dynamic||velocity!=='convert';
        if(!sourceClock.hidden){
            // The original step belongs to the frame. Move the same control
            // with the active mode, without replacing it while the user types.
            const anchor=workflowMode?composer.velocityField:fields.velocity;
            if(anchor&&anchor.nextElementSibling!==sourceClock)anchor.after(sourceClock);
        }
        drawFieldsPanel.hidden=!create;
        for(const [key,visible] of Object.entries({
            bondK:harmonic,bondR0:harmonic,endTemperature:thermostat||bath,tdamp:thermostat,
            dump:md,restart:md,seed:create,temperature:thermostat||bath||create,
            minDt:['fire','quickmin'].includes(val('minStyle')),minDmax:controls.limitMove.checked,
            langevin:job==='nve',langevinContinueSeed:bath&&controls.restart.valueAsNumber>0,
            endPressure:ramp,pressureY:xyz,pressureZ:xyz,endPressureY:xyz&&ramp,endPressureZ:xyz&&ramp
        }))fields[key].hidden=!visible;
        sharedLJ.hidden=val('ljMode')!=='shared';typeLJ.hidden=!sharedLJ.hidden;
        singleMode.setAttribute('aria-pressed',String(!workflowMode));
        flowMode.setAttribute('aria-pressed',String(workflowMode));
        taskRow.hidden=fields.job.hidden=wizardSlot.hidden=recipeSlot.hidden=simpleRun.hidden=workflowMode;
        composer.root.hidden=!workflowMode;
        analytic.hidden=!analyticPairs.includes(pair);
        hybrid.hidden=pair!=='hybrid';
        cutoff.hidden=!isLJ&&analytic.hidden&&hybrid.hidden;
        pairCoverage();
        meam.hidden=pair!=='meam';airebo.hidden=pair!=='airebo';reax.hidden=pair!=='reaxff';model.hidden=pair!=='deepmd';
        table.placeholder=tableTitle();fields.pairTable.firstElementChild.textContent=tableTitle();
        pppm.hidden=!usesPPPM(pair);neighborOptions.hidden=!controls.neighborEnabled.checked;
        fields.slabEnabled.hidden=workflowMode||pair!=='lj/cut/coul/long'||!['run0','nve','nvt'].includes(job);
        slabSettings.hidden=fields.slabEnabled.hidden||!controls.slabEnabled.checked;
        fields.slabReflect.hidden=!md;
        shake.hidden=job!=='nve'&&job!=='nvt';shakeSettings.hidden=!controls.shakeEnabled.checked;
        equil.hidden=adapt.hidden=heat.hidden=job!=='nve';
        equilSettings.hidden=!controls.equilibrateEnabled.checked;
        adaptSettings.hidden=!controls.adaptiveEnabled.checked;heatSettings.hidden=!controls.heatEnabled.checked;
        fields.dumpStress.hidden=job!=='nve'&&job!=='nvt';
        advancedRun.hidden=!md;
        constraints.hidden=shake.hidden;
        preparation.hidden=equil.hidden && adapt.hidden;
        pressureControl.hidden=pressureSettings.hidden=!npt;langevinSettings.hidden=!bath;
        density.hidden=job!=='nve'&&job!=='nvt';densitySettings.hidden=!controls.densityEnabled.checked;
        boxSettings.hidden=!controls.boxRelax.checked;
        fields.boxTargetY.hidden=fields.boxTargetZ.hidden=val('boxMode')!=='axes';
        rdf.hidden=!md;rdfSettings.hidden=!controls.rdfEnabled.checked;
        msd.hidden=vacf.hidden=!md;
        msdSettings.hidden=!controls.msdEnabled.checked;vacfSettings.hidden=!controls.vacfEnabled.checked;
        lj.hidden=!isLJ;coul.hidden=pair!=='lj/cut/coul/cut';many.hidden=isLJ||!analytic.hidden;
        single.hidden=job!=='run0';minimize.hidden=job!=='minimize';dynamics.hidden=checkpoints.hidden=!md;
        dumpOptions.hidden=!md||!(controls.dump.valueAsNumber>0);
        damping.hidden=retime.hidden=!thermostat;
        const dt=controls.dt.valueAsNumber;
        retime.disabled=!(dt>0&&Number.isFinite(dt*1000));
        damping.textContent=retime.disabled?'':tr('试算起点（时间，不是步数）：','Trial damping times, not step counts: ')+
            'Tdamp ≈ 100 Δt = '+nice(dt*100)+' '+scales[units].time+(npt?' · Pdamp ≈ 1000 Δt = '+nice(dt*1000)+' '+scales[units].time:'');
        pairTitle.textContent='pair_style · '+pair;
    }
    function settings(task=val('job')){
        const v=Object.fromEntries(Object.entries(controls).filter(([k])=>!axes.includes(k))
            .map(([k,node])=>[k,node.type==='checkbox'?node.checked:node.value]));
        v.boundary=axes.map(val).join(' ');
        v.job=task;
        if(buildProfile)v.buildProfile=buildProfile;
        if(workflowMode){
            v.workflow=composer.outputValue();
            v.selectedIndices=selected;
            for(const key of lammps.singleJobModules)v[key]=false;
            return v;
        }
        if(!['nve','nvt','npt'].includes(task))v.dump=v.restart=0;
        if(task!=='minimize')v.boxRelax=false;
        if(!['nve','nvt'].includes(task))v.densityEnabled=v.shakeEnabled=v.dumpStress=false;
        if(task!=='nve')v.heatEnabled=v.equilibrateEnabled=v.adaptiveEnabled=false;
        if(v.pair!=='lj/cut/coul/long'||!['run0','nve','nvt'].includes(task))v.slabEnabled=false;
        if(!Number(v.dump))v.dumpStress=false;
        return v;
    }
    function showFile(){
        const value=project?.files.find(f=>f.name===file.value);
        if(value)selectedFile=value.name;
        output.value=value?.text||'';
        output.scrollTop=output.scrollLeft=0;
        meta.textContent=value?project.style+' · '+project.files.length+tr(' 个文件',' files'):'';
    }
    // Use the validated plan, not the controls: inactive settings are retained
    // for editing but must not promise files or fields that won't be written.
    function showPlan({files,external,logFiles,outputSchedule:s}){
        const code=t=>el('code','ig-output-code',t);
        const hint=(zh,en)=>el('p','ig-output-note',tr(zh,en));
        function group(id,zh,en,...items){
            const block=marked(el('section','ig-output-group'),'output-'+id);
            block.append(el('h3','ig-output-title',tr(zh,en)),...items);
            return block;
        }
        const inputs=el('div','ig-output-grid');
        inputs.append(group('zip','将导出到 ZIP','Included in ZIP',code(files.map(f=>f.name).join(' · '))),
            group('external','需自备 · 不打包','Supply separately',external.length?
                code(external.join(' · ')):hint('无需外部势文件','No external potential file needed.')));
        if(s.workflow){
            const a=s.workflow;
            const runtime=group('runtime','各段运行输出 · 不打包','Stage outputs · not bundled',
                code(a.steps+tr(' 步',' steps')+' · '+nice(a.duration)+' '+scales[units].time+' · '+a.mobile+'/'+frame.atoms.length+tr(' 可动',' mobile')),
                hint('仅预览，未执行。各段写入同一日志。采样按绝对步号对齐。','Preview only. All stages share one log. Samples align to absolute steps.'),
                code('thermo_style custom '+s.thermoColumns.join(' ')));
            if(a.stages.some(x=>x.pull||x.restrain))
                runtime.append(code(tr('加载组原子数 ','Load group size ')+a.loadSize));
            for(const item of a.stages){
                const span=item.end>item.start?' · '+item.start+' → '+item.end+' · '+nice(item.steps*item.dt)+' '+scales[units].time:'';
                runtime.append(el('strong','',item.prefix+' · '+tr(...kinds[item.kind])+span),code(item.outputs.join(' · ')||'log.lammps'));
                if(exchanges(item.kind))runtime.append(hint(
                    'transfer 列为步号、累计'+(item.kind==='viscosity'?'动量（'+item.velocityAxis+'）':'能量')+'、截面积。按时间求斜率后除以两倍面积，再与 '+item.profileAxis+' 轴稳态剖面比较。',
                    'Transfer columns are step, cumulative '+(item.kind==='viscosity'?'momentum ('+item.velocityAxis+')':'energy')+' and cross section. Divide the time slope by twice the area and compare with the steady '+item.profileAxis+' profile.'));
                if(item.kind==='cycle')runtime.append(code(tr('周期 ','Period ')+nice(item.steps*item.dt/item.cycles)+' '+scales[units].time+' · '+item.cycles+tr(' 周期',' cycles')));
                if(item.pull)runtime.append(hint('曲线列为步号、加载组展开质心和叠加外力前的组总力（沿加载轴）。',
                    'Columns are step, unwrapped center of mass and total group force before addforce along the loading axis.'));
                if(item.indent)runtime.append(hint('压头曲线记录步号、向内行程、沿正轴的压头受力和相互作用能。','The tool curve lists step, inward travel, signed tool force along the positive axis and interaction energy.'));
                if(item.stressCorrelation)runtime.append(code('Pxy / Pxz / Pyz · '+item.stressCorrelation.unit+' · '+
                    tr('最大滞后 ','max lag ')+nice(item.stressCorrelation.lag)+' '+scales[units].time));
                if(item.correlation)runtime.append(code(tr('热流密度','Heat flux')+' · '+item.correlation.unit+' · '+
                    tr('最大滞后 ','max lag ')+nice(item.correlation.lag)+' '+scales[units].time));
                if(item.resume)runtime.append(code('lmp -log log.after-'+item.prefix.split('-')[0]+' -in '+item.resume));
                if(item.dumpColumns)runtime.append(code('ITEM: ATOMS '+item.dumpColumns.join(' ')));
            }
            plan.replaceChildren(inputs,runtime);plan.hidden=false;return;
        }
        const interval=n=>tr('每 '+n+' 步',n===1?'every step':'every '+n+' steps');
        const sampling=val('job')==='run0'?tr('单点，不推进时间','single point, no time evolution'):
            val('job')==='minimize'?tr('每 '+s.thermo+' 次迭代',s.thermo===1?'every iteration':'every '+s.thermo+' iterations'):interval(s.thermo);
        const aliases={pe:'PotEng',ke:'KinEng',etotal:'TotEng',vol:'Volume'};
        const header=s.thermoColumns.map(k=>aliases[k]||k[0].toUpperCase()+k.slice(1)).join(' ');
        const runtime=group('runtime','预计运行输出 · 不打包','Expected after running · not bundled',
            hint('未实际运行。','No simulation was run.'),
            code((logFiles?.[0]||'log.lammps')+' · '+sampling),code('thermo_style custom '+s.thermoColumns.join(' ')),
            win.rdtReading?.hint(tr('表头示例','Sample header'),
                tr('实际列名可能不同。可用多步日志绘制热力学曲线。','Column names may vary. Use multi-step logs to plot thermodynamic curves.'))
                ?? hint('日志表头示例，实际列名可能不同。','Sample log header. Labels may vary.'),code(header));
        if(s.thermoColumns.includes('xy'))runtime.append(
            hint('斜盒的 lx、ly、lz 不一定等于晶格矢量的模长，需结合倾斜量。','For tilted boxes, use tilt factors with lx, ly and lz to determine lattice lengths.'));
        if(s.dump){
            runtime.append(code(s.dumpFiles.join(' · ')+' · '+interval(s.dump)),
                code('ITEM: ATOMS '+s.dumpColumns.join(' ')),
                hint('轨迹可用于 RDF、MSD。核对类型映射、原子 ID、单位、帧间隔和周期边界；最后一帧不一定是末步。',
                    'For RDF and MSD, check type mapping, IDs, units, frame spacing and periodicity. The last frame may precede the final step.'),
                s.dumpColumns.includes('xu')?
                    hint('坐标已展开，勿再次展开。变胞时检查晶胞形变对位移的影响。',
                        'Coordinates are already unwrapped. With changing cells, check deformation effects on displacements.'):
                    s.dumpColumns.includes('xs')?
                    hint('xs/ys/zs 无量纲；ITEM: UNITS '+s.dumpFrameUnits+' 仅标明盒矢量、速度和力的单位制。读回时用逐帧晶胞、原点和镜像标记。',
                        'xs/ys/zs are dimensionless. ITEM: UNITS '+s.dumpFrameUnits+' describes the box, velocities and forces. Use each frame’s cell, origin and images to reconstruct positions.'):
                    hint('位移分析需核对镜像标记和逐帧晶胞；斜盒不可按正交盒展开。',
                        'Check image flags and per-frame cells for displacement analysis. Do not unwrap a tilted box as orthogonal.'));
            if(s.dumpFrameUnits&&!s.dumpColumns.includes('xs'))runtime.append(hint(
                '首帧 ITEM: UNITS '+s.dumpFrameUnits+' 标明笛卡尔坐标、盒矢量、速度和力的单位制。',
                'The first frame uses ITEM: UNITS '+s.dumpFrameUnits+' for Cartesian coordinates, box vectors, velocities and forces.'));
        }else if(!dynamics.hidden)runtime.append(hint('轨迹已关闭，不生成 dump。','Trajectory disabled. No dump will be written.'));
        if(s.restart){
            const {title,notes}=resumeNotes(tr,s,units),time=scales[units].time;
            const checks=marked(el('details','lw-fold'),'resume-checks'),body=el('div','lw-stack');
            checks.open=resumeExpanded;
            checks.append(el('summary','',title),body);
            body.append(code('restart.final · '+tr('第 '+s.resumeStep+' 步','Step '+s.resumeStep)+' · '+
                nice(s.resumeTime)+' '+time+' · Δt '+nice(s.resumeDt)+' '+time),
                ...notes.map(note=>el('p','ig-output-note',note)));
            if(s.resumeFileProbe)body.append(code(s.resumeFiles.join(' · ')));
            body.append(hint('周期重启文件按间隔写出，不逐个查重。重启文件不能用作轨迹。',
                'Periodic restart files follow the interval and are not individually checked. Use a dump for trajectories.'));
            runtime.append(code(s.restartFiles[0]+' · '+interval(s.restart)),
                code(s.restartFiles.slice(1).join(' · ')),
                hint('主算完成后从 restart.final 续算。日志先于检查打开，每次请换新日志名。',
                    'Resume from restart.final after the main run. Logs open before checks. Use a new log name each time.'),
                code('lmp -log '+(logFiles?.[1]||'log.continue.lammps')+' -in in.continue'),checks);
        }
        if(s.shake)runtime.append(code('SHAKE · '+s.shake.clusters+tr(' 组',' clusters')+' · '+s.shake.length+' '+s.shake.lengthUnit));
        if(s.slab)runtime.append(code('PPPM slab '+s.slab.factor),
            hint('两侧初始间隔：'+s.slab.margins.map(nice).join(' / ')+' '+s.slab.lengthUnit+'。必须验证真空与网格收敛。',
                 'Initial face gaps: '+s.slab.margins.map(nice).join(' / ')+' '+s.slab.lengthUnit+'. Verify vacuum and mesh convergence.'));
        if(s.equilibrate)runtime.append(code('NVT ('+s.equilibrate.steps+') → NVE'),
            hint('整段共用步号；第二段不重新赋速。','Absolute steps continue without velocity reinitialization.'));
        if(s.adaptive)runtime.append(code(s.adaptive.file+' · Step ElapsedTime CurrentDt ('+s.adaptive.timeUnit+')'),
            hint('仅预处理；随后恢复固定步长。','Preprocessing only; fixed timestep is restored afterward.'));
        if(s.atomStress)runtime.append(hint('轨迹末六列是 xx、yy、zz、xy、xz、yz（'+s.atomStress.valueUnit+'）；非局部压力。',
            'Last six trajectory columns: xx, yy, zz, xy, xz, yz ('+s.atomStress.valueUnit+'); not local pressure.'));
        if(s.heat)runtime.append(code(s.heat.files.join(' · ')),hint('单位：'+s.heat.fluxUnit+'；自相关取其平方，不生成热导率。',
            'Flux units '+s.heat.fluxUnit+'; correlations use their square. No thermal conductivity.'));
        if(s.boxRelax){
            const cell=s.boxRelax,targets=cell.targets.join(' / ')+' '+cell.pressureUnit;
            runtime.append(code('box/relax · '+targets+' · vmax '+cell.vmax),
                hint('日志压力只用维里项，查看盒长与残余压力张量。最小化迭代不是物理时间。',
                    'Log pressure uses only the virial. Compare box lengths and residual pressure components. Minimizer iterations are not physical time.'));
            if(cell.file)runtime.append(code(cell.file),hint('仅在求解后写出末态结构，不含力场系数，不能作为重启文件。',
                'Final structure at runtime only, without force-field coefficients. Not a restart.'));
        }
        if(s.density){
            const profile=s.density;
            runtime.append(code(profile.file+' · '+profile.axis.toUpperCase()+' · '+profile.bins+tr(' 箱',' bins')+' · '+profile.densityUnit),
                code(profile.columns.join(' ')),
                hint('预计 '+profile.blockCount+' 个块，首块第 '+profile.firstCompleteStep+' 步；每块头为绝对步、分箱数和平均总粒子数。Ncount 是箱内平均粒子数。',
                    'Expected '+profile.blockCount+' blocks, first at step '+profile.firstCompleteStep+'. Each block starts with absolute step, slice count and mean total population. Ncount is the average population in that slice.'));
        }
        if(s.rdf){
            const {files,bins,types,every,repeat,frequency}=s.rdf;
            runtime.append(code(files.join(' · ')+' · '+interval(frequency)),
                code('RDF: '+(types.length?types.join(' → '):tr('所有原子','all atoms'))+' · '+bins+tr(' 箱',' bins')+' · '+interval(every)+' × '+repeat),
                hint('列：行号、距离、g(r)、累积配位数。各段独立平均，不接续先前的统计。',
                    'Columns: row, distance, g(r), cumulative coordination. Each segment starts a new average.'));
            if(s.rdf.firstCompleteSteps?.length)runtime.append(
                hint('按完整运行计划，首个可完成平均的绝对步（主段'+(s.restart?' / 续段':'')+'）：'+s.rdf.firstCompleteSteps.join(' / ')+'。',
                    'First step eligible for a complete average (main'+(s.restart?' / continuation':'')+'): '+s.rdf.firstCompleteSteps.join(' / ')+'.'));
        }
        for(const key of ['msd','vacf'])if(s[key]){
            const series=s[key],upper=key.toUpperCase();
            const spacing=nice(series.every*series.dt)+' '+series.timeUnit;
            runtime.append(code(upper+': '+series.files.join(' · ')+' · '+interval(series.every)+' ('+spacing+')'),
                code(series.columnNames.join(' ')),
                hint('各列：绝对步、本段参考步、滞后时间、x、y、z 和总值（'+series.valueUnit+'）。各段独立，不拼接。',
                    'Columns: absolute step, segment reference step, lag time, x, y, z and total ('+series.valueUnit+'). Segments are independent; do not join them.'));
            for(const [i,seg] of series.segments.entries()){
                const {referenceStep,firstSampleStep,sampleCount,hasOrigin}=seg;
                const summary=referenceStep+' / '+(sampleCount?firstSampleStep:'—')+' / '+sampleCount;
                runtime.append(hint(series.files[i]+' 预计（参考步 / 首个采样步 / 数据行）：'+summary,
                    series.files[i]+' expected (reference step / first sample / rows): '+summary));
                if(!hasOrigin)runtime.append(hint('绝对步网格未覆盖续段时间原点，文件缺少零滞后行。',
                    'The absolute step grid skips the continuation origin; there is no zero-lag row.'));
            }
            if(key==='msd')runtime.append(hint(series.com?'已减去整个原子组的质心漂移。':'未减去质心漂移。',
                series.com?'Full group center-of-mass drift is subtracted.':'Center-of-mass drift is not subtracted.'));
            if(series.integralUnit)runtime.append(hint('用实际滞后时间离线积分时，单位为 '+series.integralUnit+'。文件不含积分或扩散系数。',
                'Integrating over actual lag times offline has units of '+series.integralUnit+'. The file contains neither an integral nor a diffusion coefficient.'));
        }
        plan.append(inputs,runtime);plan.hidden=false;
    }
    function updateInventory({files,external,requiredPackages,logFiles,outputSchedule:s}){
        const item=list=>(list||[]).map(name=>({name}));
        const expected=item(logFiles);
        if(s.workflow)expected.push(...item(s.workflow.outputs));
        expected.push(...item(s.dumpFiles),...item(s.restartFiles));
        for(const key of ['rdf','msd','vacf'])expected.push(...item(s[key]?.files));
        if(s.boxRelax?.file)expected.push({name:s.boxRelax.file,detail:{
            zh:'求解末态结构；无力场系数，不是重启文件。',en:'Final structure without force-field coefficients; not a restart.'}});
        if(s.density?.file)expected.push({name:s.density.file,detail:{
            zh:'中心坐标为无量纲分数，密度使用实际分箱体积。',en:'Centers are dimensionless fractions; densities use actual slice volume.'}});
        if(s.adaptive?.file)expected.push({name:s.adaptive.file,detail:{
            zh:'自适应预处理实际累计时间和当前 dt。',en:'Actual elapsed time and current dt during adaptive preprocessing.'}});
        if(s.heat?.files)expected.push(...item(s.heat.files));
        inventory.update({mode:'zip',generated:item(files.map(f=>f.name)),required:[...item(external),
            ...(requiredPackages||[]).map(name=>({name,detail:{zh:'目标程序所需编译包',en:'Required compiled package on the target'}}))],expected});
    }
    function display(error){
        return (ui.english?error?.en:error?.zh)||ui.text(error?.message||error?.code||String(error));
    }
    function invalidate(){
        closeTransfer();transfer.disabled=true;
        snapshot?.update(null);
        inventory.update(null);policy.budget(null);
        flowIssue=flowSchedule=undefined;
        composer.setSchedule(null);composer.showIssues([]);
        if(project?.style!==hints?.style&&hints){project=undefined;describeTypes(hints.groups);}
        project=undefined;save.disabled=file.disabled=jump.disabled=true;
        remedy.replaceChildren();remedy.hidden=true;
        fileRow.hidden=output.hidden=false;
        if(invalid){
            controls[invalid].removeAttribute('aria-invalid');
            controls[invalid].removeAttribute('aria-describedby');
        }
        invalid=undefined;goto.hidden=true;
        resumeExpanded=plan.querySelector('[data-rs="lg-resume-checks"]')?.open??resumeExpanded;
        plan.replaceChildren();plan.hidden=true;
        file.replaceChildren();warnings.replaceChildren();warnings.hidden=true;showFile();
        setNote(status,'');setNote(delivery,'');diagnostic.hidden=true;
    }
    function render(){
        if(signal.aborted)return;
        try{
            const result=writer.buildLammpsProject(frame,settings());
            for(const f of result.files)file.append(new win.Option(f.name,f.name));
            if(result.files.some(f=>f.name===selectedFile))file.value=selectedFile;
            const entries=[...(result.warnings||[]).map(display)];
            if(result.requiredPackages?.length)entries.push(tr('所需编译包：','Required packages: ')+result.requiredPackages.join(', '));
            if(result.checkedStyles)entries.push(tr('当前输入已比对的样式 · ','Compared with supplied styles · ')+result.checkedStyles.join(', '));
            showPlan(result);
            entries.forEach((line,index)=>{
                const item=result.warnings?.[index],li=el('li','',line);
                if(workflowMode&&item?.field==='workflow'&&item.stage!=null)
                    li.append(btn(tr('定位','Locate'),'lg-advice-'+index,()=>composer.go(item),'plain'));
                if(workflowMode&&item?.field==='workflow'&&item.repair)
                    li.append(btn(display(item.repair),'lg-suggest-'+index,()=>{
                        if(result===project)composer.applyFix(item);
                    },'plain'));
                warnings.append(li);
            });
            warnings.hidden=!entries.length;
            flowSchedule=result.outputSchedule?.workflow;
            composer.setSchedule(flowSchedule,result.warnings);
            project=result;file.disabled=jump.disabled=false;
            transfer.disabled=workflowMode;
            if(hints&&project.style!==hints.style)describeTypes(hints.groups);
            snapshot?.update(result.files);
            updateInventory(result);policy.budget(result,frame.atoms.length);
            showFile();
            if(typeof api?.archive!=='function'){
                setNote(status,tr('当前入口只能预览，未启用本机 ZIP 保存。','Preview only. Local ZIP saving is unavailable here.'),true);
                diagnostic.hidden=false;
            }else save.disabled=saving;
        }catch(error){
            invalidate();
            const key=error.field||error.subject||error.issue;
            if(workflowMode&&error.issues?.length){
                flowIssue=error.issues[0];composer.showIssues(error.issues);goto.hidden=false;
            }
            invalid=key==='boundary'?axes.find(axis=>error.code==='densityBoundary'?['s','m'].includes(val(axis)):val(axis)!=='p')||'x':
                Object.hasOwn(controls,key)?key:undefined;
            if(invalid){
                controls[invalid].setAttribute('aria-invalid','true');
                controls[invalid].setAttribute('aria-describedby',status.id);
                goto.hidden=false;
            }
            if(workflowMode){
                fileRow.hidden=output.hidden=true;
                if(!flowIssue){
                    remedy.hidden=false;
                    remedy.append(el('strong','',tr('检查共享参数','Review shared settings')),el('span','',display(error)));
                    if(invalid)remedy.append(btn(tr('前往设置','Go to setting'),'lg-reveal',()=>locate(invalid),'plain'));
                    if(error.code==='minNeighbors'||error.code==='neighborDelay'){
                        const every=controls.neighborEvery,delay=controls.neighborDelay;
                        const before=[every.value,delay.value],unit=units;
                        remedy.append(el('code','lw-diff','every '+every.value+' → 1 · delay '+delay.value+' → 0'),
                            btn(tr('重建间隔改为 1，等待 0 步','Use every 1 delay 0'),'lg-repair-neighbor',()=>{
                                if(units!==unit||!controls.neighborEnabled.checked||every.value!==before[0]||delay.value!==before[1])return;
                                composer.repairShared(()=>{every.value='1';delay.value='0';},()=>{
                                    // Do not overwrite a subsequent edit to a shared field.
                                    if(every.value==='1'&&delay.value==='0')[every.value,delay.value]=before;
                                });
                            },'plain'));
                    }
                    remedy.append(el('p','lw-note',tr('修正后会重新检查全部阶段。当前结构与配方保持不变。',
                        'All stages will be checked again after a change. The structure and stage recipe are unchanged.')));
                }
                preview.scrollTop=0;
            }
            diagnostic.hidden=false;setNote(status,display(error),true);
        }
    }
    function edit(){
        for(const update of equivalents)update();
        clearTimeout(timer);invalidate();layout();policy.refresh();if(!workflowMode){wizard.refresh();recipe.refresh();}
        if(frame.atoms.length<2500)return render();
        setNote(status,tr('正在更新预览…','Updating preview…'));diagnostic.hidden=false;
        timer=setTimeout(()=>{setNote(status,'');diagnostic.hidden=true;render();},200);
    }
    async function send(){
        if(!project||save.disabled||saving)return;
        const current=project,base=name.replace(/\.[^.]*$/,'').replace(/[^\w.-]/g,'_').slice(0,52);
        saving=save.disabled=form.inert=true;
        setNote(delivery,tr('正在保存…','Saving…'));
        try{
            const reply=await api.archive((base||'structure')+'-lammps-'+(workflowMode?'workflow':val('job'))+'.zip',current.files,'lammps');
            if(!signal.aborted)setNote(delivery,inputSaveMessage(reply,tr,{zip:true,changed:current!==project}));
        }catch(e){if(!signal.aborted)setNote(delivery,ui.text(inputSaveError(e,tr)),true);}
        finally{saving=form.inert=false;save.disabled=!project||!api?.archive;}
    }
    for(const [key,node] of Object.entries(controls)){
        node.addEventListener(node.tagName==='SELECT'?'change':'input',()=>{
            if(['version','packages'].includes(key)){
                buildProfile=null;profileError=false;describeProfile();controls.modelReady.checked=false;
            }
            if(['units','pair','potential','elements','solidStyle','hybridTypes','hybridPairs','cutoff','masses'].includes(key))
                controls.hybridReady.checked=false;
            if(key==='units')changeUnits();
            if(['pair','potential','elements'].includes(key))controls.modelReady.checked=false;
            if(key==='pair')changePair();
            if(['units','job','langevin','pair','pressureMode','pressureRamp','boxMode'].includes(key))refreshLabels();
            edit();
        });
    }
    file.onchange=showFile;
    win.addEventListener('rdt-language-change',()=>{if(workflowMode)composer.draw();refreshLabels();edit();},{signal});
    refreshLabels();refreshTypes();edit();panel.showModal();
    return panel;
}
