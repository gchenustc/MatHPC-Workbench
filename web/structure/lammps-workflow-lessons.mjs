// Locating a lesson never changes the current recipe or its parameters.
export function workflowLessons(t,docs){
    const list=[];
    const add=(id,target,forStages,sources,title,meaning,system,example,check,version)=>{
        list.push({id,target,forStages,sources:docs(...sources),title:t(...title),meaning:t(...meaning),
            system:t(...system),example:t(...example),check:t(...check),version:t(...(version||
                ['以目标 lmp -help 所列样式为准。','Check available styles in the target lmp -help output.']))});
    };
    add('workflow','kind',[],['run','unfix','fix_nh'],
        ['组合模拟 · 阶段顺序','Workflow · Stage order'],
        ['每个动力学阶段只用一套积分器，段末撤销该段驱动，下一段沿用原子状态。','Each dynamics stage uses one integrator. Drives end at the stage boundary and the next stage inherits atom state.'],
        ['周期晶体退火','Annealing a periodic crystal'],
        ['在组合模拟中载入退火，最小化后升温、保温、降温，最后在目标温度统计 RDF。','Load Anneal. Minimize, heat, hold, cool, then sample the RDF at the target temperature.'],
        ['检查温度和压力是否趋于稳定。调整顺序后逐段复查初末温度、步长与总时长。','Check that T and P settle. After reordering, inspect temperature targets, time steps and duration.']);
    add('workflow-checkpoint','checkpoint',['md'],['write_restart','read_restart','jump'],
        ['段末重启与配方复用','Checkpoints and reusable recipes'],
        ['配方保存选项。重启文件在计算时生成，包含实际原子状态。','A recipe stores settings. A binary restart is produced during a run and carries atom state.'],
        ['平衡后采集扩散数据','Sampling diffusion after equilibration'],
        ['开启第 2 段末的重启点。文件生成后，在同一项目副本中用 lmp -log log.after-s02 -in in.after-s02 运行余下各段。','Enable a checkpoint after stage 2. Once written, run lmp -log log.after-s02 -in in.after-s02 in a copy of that project.'],
        ['备份后续输出，保留原脚本和自备势。核对续算首步，随机热浴不保证逐位复现。配方要重新核对结构和力场。','Back up later outputs and keep the original script and potentials. Verify the resumed step. Stochastic baths can diverge. Recheck the structure and force field when reusing a recipe.'],
        ['用相同构建读二进制重启文件。','Use the same build to read binary restarts.']);
    add('workflow-groups','target',[],['group','fix_setforce','fix_addforce','fix_spring_self'],
        ['分区 · 固定层与加载组','Static clamps and driven groups'],
        ['按初始帧确定组成员。恒力逐原子施加，弹簧参考点为本段开始时各原子的位置。','The input frame fixes group membership. Constant force applies per atom. Each spring starts at the atom’s position at the start of its stage.'],
        ['固定底层向上加载的薄膜','A slab with a clamped base'],
        ['沿 z 固定最下方 20%，单独选最上方 20% 加载。10 个原子各加 0.02 eV/Å 时，合力增量为 0.2 eV/Å。','Clamp the bottom 20% in z and load the top 20% separately. Adding 0.02 eV/Å to each of 10 atoms adds 0.2 eV/Å in total.'],
        ['检查两组人数和交集。加载曲线记录叠加恒力之前的力，质心采用展开坐标。','Check both counts and overlap. The curve records force before the added load and uses unwrapped center-of-mass positions.']);
    add('workflow-limits','limit',['limit'],['fix_nve_limit','fix_langevin'],
        ['限位移与随机热浴','Displacement limits and Langevin'],
        ['nve/limit 限制过大单步位移，会影响能量守恒，只适合短时预处理。','nve/limit caps excessive single-step motion and affects energy conservation. Use it briefly for preparation.'],
        ['有近距离接触的合成粒子盒','A particle box with close contacts'],
        ['先排查重合位置，再短时限位移、随机热浴和小步长自由演化。','Remove coincident sites first. Try a short limited stage, a Langevin bath and a small-step NVE check.'],
        ['步长减半后对比能量漂移。生产采样前撤销限制并检查速度。','Compare energy drift after halving the time step. Remove the limiter and check velocities before sampling.']);
    add('workflow-uniaxial','strain',['deform','cycle'],['fix_deform','fix_nh','compute_pressure'],
        ['单轴与循环加载 · 应力应变','Uniaxial and cyclic stress–strain curves'],
        ['单轴百分比相对该段初始盒长。曲线以拉伸为正，使用法向压力的相反数。','Uniaxial strain refers to that stage’s starting length. Tensile stress is the negative normal pressure.'],
        ['周期固体的加载与卸载','Loading and unloading a periodic solid'],
        ['拉长 5% 后需缩短约 4.7619% 才回到原长度。循环加载可试 4 个周期，每周期 1000 步。','After a 5% extension, shorten by about 4.7619% to return to the original length. Try four cycles of 1000 steps.'],
        ['核对横向定长或控压条件，降低加载速率做对照。metal 中 bar 乘 0.0001 可换算为 GPa。','Compare fixed and pressure-controlled transverse axes and reduce the strain rate. Multiply metal pressures in bar by 0.0001 for GPa.']);
    add('workflow-shear','plane',['shear','flow'],['fix_deform','fix_nvt_sllod','compute_temp_deform'],
        ['剪切 · 固体与 SLLOD 流动','Shear · Solids and SLLOD flow'],
        ['固体随盒仿射映射原子位置。流体用 SLLOD 与速度重映射，输出按假定流速修正的温度和应力。','Affine shear remaps solid positions. SLLOD remaps velocities and uses an assumed stream to correct temperature and stress.'],
        ['xy 简单剪切','Simple xy shear'],
        ['选择 xy，沿 y 分层，检查各层 vx 随 y 的变化。保持时长，把剪切幅度减半再比较。','Select xy, bin along y and plot vx against y. Halve strain over the same duration for a comparison.'],
        ['检查初始速度和稳态梯度。流动曲线与含流速的分层温度应分开解读。','Check initial velocities and the steady gradient. Read the corrected flow curve separately from bin temperatures that include streaming.']);
    add('workflow-indent','indent',['nve','nvt'],['fix_indent','boundary'],
        ['球形压入与回撤','Spherical indentation and retraction'],
        ['球形压头从盒子高端向内移动。曲线给出盒面起算的行程、轴向压头受力和相互作用能。','The sphere travels inward from the upper box face. The curve gives travel from that face, axial force on the tool and interaction energy.'],
        ['有真空层的固体表面','A free surface with vacuum'],
        ['z 轴固定非周期边界，选回撤和偶数步。若先穿过 5 Å 真空，行程 6 Å 并不等于压入材料 6 Å。','Use a fixed nonperiodic z boundary and an even step count for retraction. A 6 Å stroke through 5 Å of vacuum does not indent the material by 6 Å.'],
        ['用首次非零接触力定位接触点，检查转向步是否采到。力常数量纲为力除以长度平方。','Locate contact from the first nonzero force and sample the turnaround. Stiffness has dimensions of force per length squared.']);
    add('workflow-gradient','axis',['gradient'],['fix_langevin','compute_temp_region','fix_ave_chunk'],
        ['分层热浴 · 直接非平衡法','Two reservoirs · Direct NEMD'],
        ['在两个空间区域施加不同温度的随机热浴，记录人数与累计能量交换。','Two regions use different Langevin targets. Track their populations and cumulative energy exchanges.'],
        ['周期棒材沿 z 传热','Transport along a periodic rod'],
        ['用冷热源模板，在 1/4 与 3/4 处设置热浴，沿 z 分层，剔除过渡时段。','Place reservoirs at one quarter and three quarters of z. Bin along z and discard the transient.'],
        ['确认两个区域持续有原子，比较冷热浴能量变化速率。拟合温度时避开热浴区。','Verify occupancy and compare bath energy rates. Exclude both reservoirs from the temperature fit.']);
    add('workflow-exchange','exchangeEvery',['thermal','viscosity'],['fix_thermal_conductivity','fix_viscosity','fix_ave_chunk'],
        ['反向非平衡 · 交换能量或动量','Reverse NEMD · Energy or momentum swaps'],
        ['定胞 NVE 中，底层与中层交换能量或动量。交换前的剖面反映体系响应，transfer 文件记录交换后的累计转移量与横截面积。','Bottom and middle bins exchange energy or momentum at fixed volume in NVE. Profiles capture the response before each swap. The transfer file supplies cumulative transfer and area after it.'],
        ['三向周期的单原子流体','A fully periodic monatomic fluid'],
        ['沿 z 分 16 层。黏度实验交换 x 速度并拟合 vx 随 z 的斜率。热输运实验改拟合温度梯度。','Use 16 bins in z. For viscosity exchange x velocities and fit vx versus z. For heat transport fit the temperature gradient.'],
        ['用累计量对时间的斜率除以两倍截面积求单向通量。避开交换层，分开拟合两侧并降低交换频率做对照。','Divide the steady transfer rate by twice the area for one-way flux. Exclude swap bins, fit the two sides separately and repeat with less frequent swaps.'],
        ['黏度交换需 EXTRA-FIX。','Viscosity swaps require EXTRA-FIX.']);
    add('workflow-heat','heat',['nve'],['compute_heat_flux','compute_stress_atom','fix_ave_correlate'],
        ['平衡热流 · 自相关','Equilibrium heat flux · Autocorrelation'],
        ['脚本将 heat/flux 结果除以体积，写出三个方向的热流密度和分块自相关。','The script divides heat/flux by volume and writes the three flux densities and block autocorrelations.'],
        ['无外驱动的三维周期固体','An undriven 3D periodic solid'],
        ['充分平衡后单独开 NVE 段。每 5 步采样、20 个滞后点的最大滞后是 95 个步长。','After equilibration, use an NVE stage. Sampling every 5 steps with 20 lag points reaches a maximum lag of 95 time steps.'],
        ['检查能量漂移、相关衰减和积分平台，核对单位与体积因子。多体及带约束体系需先确认逐原子应力定义适用。','Check drift, correlation decay, integration plateaus, units and volume factors. Verify the per-atom stress definition for many-body interactions and constraints.']);
    add('workflow-mc','swap',['nvt'],['fix_atom_swap','pair_style'],
        ['MC/MD · 定组分类型交换','MC/MD · Fixed-composition swaps'],
        ['两个已有原子类型尝试交换。接受时调整速度以保持单原子动能，类型总数不变。','Two populated types attempt identity exchanges. Accepted swaps rescale velocities to preserve kinetic energy per atom and keep composition fixed.'],
        ['双组分模型合金的有序化','Ordering in a binary model alloy'],
        ['选择恒温 NVT，设 I=1、J=2，每 10 步尝试 2 对。用累计接受数除以累计尝试数。','Hold NVT at constant temperature. Set I=1, J=2 and try two pairs every ten steps. Divide cumulative accepts by attempts.'],
        ['确认两种原子质量与势映射。类型跳变会干扰扩散分析，应另设无交换采样段。','Check masses and type mapping. Use a separate swap-free stage for diffusion measurements.'],
        ['需要 MC 编译包和目标程序支持的 atom/swap。','Requires the MC package and atom/swap in the target binary.']);
    add('workflow-hybrid','pair',null,['pair_hybrid','pair_lj','pair_tersoff','pair_eam'],
        ['混合势 · 多体固相与 LJ','Hybrid · A many-body solid plus LJ'],
        ['多体势只覆盖指定固相类型，其余类型对显式使用 LJ。每个类型对只有一个作用来源。','The many-body model acts on selected solid types. Explicit LJ parameters cover the remaining pairs, with one assignment per type pair.'],
        ['单一多体固相与吸附粒子','One many-body solid and adsorbate particles'],
        ['类型 1 为固体、2 为气体时，固体势覆盖 1–1。另给 1–2 和 2–2 的 ε 与 σ，先算孤立两相。','For solid type 1 and gas type 2, the solid potential covers 1–1. Provide ε and σ for 1–2 and 2–2. Test the isolated phases first.'],
        ['比较分离与接触能量。混合时会丢失跨子势的多体贡献，跨相成键或电荷转移需另选验证过的模型。','Compare separated and contact energies. Cross-model many-body terms are absent. Choose a validated model for interfacial bonding or charge transfer.'],
        ['核对每个子势的编译包和外部势文件。','Verify the package and external file for each sub-style.']);
    add('workflow-pairs','pair',null,['pair_morse','pair_buck','kspace_style'],
        ['逐对参数 · Morse 与 Buckingham','Pair tables · Morse and Buckingham'],
        ['Morse 需要势阱深度、衰减系数、平衡间距。Buckingham 使用 A、ρ、C，带长程电荷时还要有电荷和倒空间求解。','Morse needs well depth, an inverse length and an equilibrium separation. Buckingham uses A, ρ and C. Long-range charges also need atomic charges and a reciprocal-space solver.'],
        ['两种原子类型的交叉项','Cross terms between two atom types'],
        ['逐行填 1–1、1–2、2–2。先用二聚体扫描距离，比较势能和力，再放大体系。','Enter 1–1, 1–2 and 2–2 rows. Scan a dimer separation to compare energy and force before scaling up.'],
        ['metal 能量为 eV，real 为 kcal/mol。核对截断位置、长程处理和短程行为，不能把缺失项当零。','Energy is eV in metal and kcal/mol in real. Check the cutoff and both distance extremes. Missing coefficients must be supplied.']);
    add('workflow-reax','pair',null,['pair_reaxff','fix_qeq_reaxff','units'],
        ['反应力场 · ReaxFF 与电荷平衡','ReaxFF · Charge equilibration'],
        ['按数据文件类型顺序映射元素。初始电荷与每步求解的电荷分开处理。','Map elements in data-file type order. Initial charges are distinct from charges solved during the run.'],
        ['已具备适配参数文件的反应体系','A reactive system with a validated parameter file'],
        ['选择 real，先核对所有元素和总电荷，再短时试算并减半步长做对照。','Select real units. Check the elements and net charge, run briefly, then halve the time step for comparison.'],
        ['缺失电荷须确认初值策略。查看电荷收敛警告、最小盒高和能量漂移，势文件需自备。','Confirm a policy for missing charges. Inspect convergence warnings, minimum cell height and energy drift. Supply your own potential.'],
        ['需要 REAXFF 编译包。','Requires the REAXFF package.']);
    add('workflow-build','version',null,['Run_options','Build_package','plugin'],
        ['核对目标程序 · lmp -help','Target capabilities · lmp -help'],
        ['粘贴实际执行文件输出，核对发布日期、编译包和可用样式。运行时加载的插件需要另核对。','Paste the target executable’s help to check date, compiled packages and styles. Verify runtime plugins separately.'],
        ['同一集群提供多个 LAMMPS 环境','Multiple LAMMPS installations on one cluster'],
        ['先加载作业使用的环境，再运行 lmp -help。使用 DeepMD 时核对插件、模型文件和类型顺序。','Activate the job environment before running lmp -help. For DeepMD check the plugin, model and type order.'],
        ['检查实际 MPI 启动命令和库路径，再用小结构试跑。界面不会执行粘贴的命令。','Check the MPI launcher and libraries. Try a small structure. Pasted text is never executed.']);
    add('workflow-observables','output',['md'],['compute_coord_atom','compute_centro_atom','compute_stress_atom','fix_ave_time'],
        ['局域结构与分块平均','Local structure and block means'],
        ['按原子记录配位数、中心对称参数、能量和维里应力分量。分块均值另表输出。','Per-atom columns can include coordination, centrosymmetry, energies and virial stress components. Block means are written separately.'],
        ['受载晶体中的缺陷与局域环境','Defects and local environments under load'],
        ['先从 RDF 的第一个谷值估算配位截断半径，再检查完美晶体对照。10 步一采、每块 20 个样本需 200 步。','Try the first RDF minimum as a coordination cutoff and compare to a perfect crystal. Twenty samples ten steps apart need a 200-step block.'],
        ['用晶型匹配的邻居数。逐原子维里应力列带体积因子，必须说明体积划分和符号约定。','Choose a neighbor count appropriate to the crystal. Per-atom virial stress includes a volume factor. Document your volume partition and sign convention.']);
    add('workflow-pressure-acf','stressAcf',['md'],['Howto_viscosity','fix_ave_correlate'],
        ['平衡黏度与压力自相关','Viscosity and pressure autocorrelation'],
        ['记录全盒压力张量的三个非对角分量及各自的自相关，供 Green–Kubo 分析。分块原始乘积没有扣除均值。','Records three off-diagonal pressure components and their autocorrelations for Green–Kubo analysis. Blocks contain raw products without subtracting means.'],
        ['三维周期、各向同性的平衡流体','Isotropic equilibrium fluid in a 3D periodic box'],
        ['步长 1 fs，每 5 步采样，20 个滞后点包含零，最大滞后为 95 fs。每 100 步写一块。','With 1 fs steps, sampling every five steps for 20 lags including zero gives a maximum lag of 95 fs. Write a block every 100 steps.'],
        ['先对照日志中的 Pxy、Pxz、Pyz。核对各滞后样本数、零均值和积分平台，按体积、温度和单位换算。生成器不直接输出黏度。','Compare Pxy, Pxz and Pyz with the log. Check lag counts, zero means and integral plateaus. Account for volume, temperature and units. No viscosity is reported.']);
    return list;
}
