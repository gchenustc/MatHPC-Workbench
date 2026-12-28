// Units refer to an entire input system. References in text fields are
// observations in the source result, never offset indices into a filtered view.
const field=(key,zh,en,value,extra)=>({key,label:[zh,en],value,...extra});
const num=(key,zh,en,value,min,max,extra)=>field(key,zh,en,value,{min,max,...extra});
const int=(key,zh,en,value,min,max,extra)=>num(key,zh,en,value,min,max,{step:1,...extra});
const pick=(key,zh,en,options,extra)=>field(key,zh,en,options[0][0],{options,...extra});
const manual=v=>v.spectra==='manual';
const chain=v=>v.networkMode==='chain';
const replay=v=>v.volumeInput==='qha';
const scan=v=>!replay(v);
const seed=int('seed','随机种子','Seed',127,0,4294967295,{more:true});
const displacement=when=>num('displacement','位移 (Å)','Displacement (Å)',.01,.001,.1,{more:true,when,step:.001,
  help:['逐原子、逐轴做正负中心差分。请用另一位移复查低频。','Central differences along each axis of each site. Check low frequencies at a second displacement.']});
const cutoff=num('cutoffTHz','近零范围 (THz)','Near zero (THz)',.05,.000001,2,{more:true,
  help:['分离刚体运动后，绝对频率落在此范围内的模态不参与比值。','After removing rigid motion, modes within this absolute frequency threshold preclude frequency ratios.']});
export const catalogue={
  harmonicRate:{group:'path',extra:'packet',requiresModel:v=>!manual(v),
    title:['谐过渡态速率','Harmonic transition rates'],
    hint:['由势垒和振动求正反向跃迁速率。经典 HTST 采用 Vineyard 前因子，去除刚体运动，鞍点只去掉一支虚频。没有量子隧穿、回穿或路径简并修正。',
      'Estimate forward and reverse rates from barriers and vibrations. Classical HTST uses the Vineyard prefactor after removing rigid motion and one unstable saddle mode. Tunneling, recrossing and path multiplicity are omitted.'],
    fields:[
      pick('spectra','振动来源','Vibrations',[['finite','路径上重算','Recompute on path'],['manual','填写能量与频率','Enter energies and frequencies']],{wide:true,
        help:['重算要求已收敛的 NEB 或 CI-NEB。用原势在两端和内部峰顶做 Γ 点或分子差分。手填时使用结果的原子数和边界核对自由度，原结果仅作结构参照。',
          'Recompute Γ or molecular modes on a converged NEB or CI-NEB path with its original model at both ends and the interior maximum. For manual data, the result supplies only the reference structure, site count and boundaries.']}),
      field('energyModes','A、鞍点、B 三行 (eV, THz)','A, saddle, B (eV, THz)','',{lines:3,when:manual,
        help:['每行先写同一零点的体系总能，再写全部内部频率，用空格分隔，虚频为负。省略平动和分子转动。周期双原子示例，三行分别填 0 2 3 4、0.5 -1 3 4、0 2 3 4。',
          'Use one energy zero. Enter total energy, then all internal frequencies separated by spaces. Negative values denote imaginary modes. Exclude translations and molecular rotations. Three example lines for a two-site crystal are 0 2 3 4, 0.5 -1 3 4 and 0 2 3 4.']}),
      field('verified','已核对同体系、同势和驻点','Same system, model and stationary points verified',false,{wide:true,when:manual}),
      num('temperature','温度 (K)','Temperature (K)',300,1,10000),
      int('tempPoints','温度点数','Temperatures',1,1,101,{more:true}),
      num('endK','末温 (K)','Final T (K)',900,1,10000,{more:true,when:v=>v.tempPoints>1}),
      displacement(v=>!manual(v)),cutoff,
      num('forceLimit','驻点最大力 (eV/Å)','Stationary force limit (eV/Å)',.03,.00001,.2,{more:true,when:v=>!manual(v),
        help:['比较三个构型各自的实际最大原子力。端点即使固定，也要核对残余力。峰顶负模与局部质量加权路径切线的重叠平方小于 0.1 时暂不报告速率。','Check the largest force on each structure, including fixed endpoints. Rates are withheld if the squared overlap of the saddle mode with the local mass-weighted path tangent is below 0.1.']})
    ]},
  committor:{group:'path',requiresModel:true,
    title:['过渡态短轨迹','Committor shooting'],
    hint:['从同一候选构型多次发射，统计先到 A、B 与未决比例。按 Maxwell 分布重新抽样速度并去质心平动，定胞 NVE 每步检查一次。约一半先到 B 只支持本坐标和两区定义下的候选。',
      'Launch repeated trajectories from one geometry and count A-first, B-first and unresolved shots. Draw Maxwell velocities, remove center-of-mass drift and check every fixed-cell NVE step. A 50% split is evidence only for the chosen coordinate and basins.'],
    fields:[
      pick('coordinate','反应坐标','Reaction coordinate',[['distance','原子间距离','Pair distance'],['x','相对 x','Relative x'],['y','相对 y','Relative y'],['z','相对 z','Relative z']],{wide:true,
        help:['距离取最近周期像。分量取第二个原子减第一个原子的展开坐标，保留输入时的周期分支。两原子和阈值均按你定义的稳定区选择。',
          'Distance uses nearest images. Components use unwrapped atom 2 minus atom 1 on the input branch. Choose sites and thresholds that identify stable basins.']}),
      int('atomA','原子 1','First site',1,1,100000),int('atomB','原子 2','Second site',2,1,100000),
      num('lowerA','A 区 ≤ (Å)','Basin A ≤ (Å)',2,-1e5,1e5),
      num('upperB','B 区 ≥ (Å)','Basin B ≥ (Å)',3,-1e5,1e5),
      num('temperature','抽样温度 (K)','Sampling T (K)',300,1,5000),
      int('shots','发射次数','Shots',16,2,2000),
      int('steps','每次最多步数','Steps per shot',50,1,5000),
      num('dt','时间步 (fs)','Step (fs)',.5,.001,2),
      int('saveEvery','存帧间隔 (步)','Save every (steps)',5,1,5000,{more:true,
        help:['始终保留起点与首次入区或截止帧。95% Wilson 区间只统计已决轨迹，未决样本另列最坏情况界限。','Keep the start and first-hit or final frame. The 95% Wilson interval uses resolved shots only. Separate bounds include unresolved shots.']}),
      seed
    ]},
  jumpNetwork:{group:'path',extra:'packet',requiresModel:false,
    title:['跃迁网络扩散','Jump network diffusion'],
    hint:['按跃迁速率做连续时间动力学蒙特卡洛。各行是一条独立有向通道，位移按展开坐标累加。按相同物理时刻计算去漂移扩散估计，需复查长时收敛。',
      'Run continuous-time kinetic Monte Carlo with supplied jump rates. Each row is a directed channel. Accumulate unwrapped displacements and estimate drift-corrected diffusion at common times. Check long-time convergence separately.'],
    fields:[
      pick('networkMode','速率来源','Rate input',[['manual','填写有向通道','Enter channels'],['chain','谐速率交替链','HTST alternating chain']],{wide:true,
        help:['手填时结果只作结构参照。交替链取谐过渡态结果 A⇄B，假定一维周期排列，每个状态有左右等价近邻，每条通道用该方向的单跃迁速率。',
          'Manual input uses the result only as a structural reference. For an HTST A⇄B result, the 1D alternating periodic chain assumes equivalent left and right neighbors. Each edge uses the corresponding single-hop rate.']}),
      field('channels','起点 终点 Δx Δy Δz 速率','From to Δx Δy Δz rate','',{lines:4,when:v=>!chain(v),
        help:['空格分列。状态号从 1 起，位移用 Å，速率用 s⁻¹。等价晶胞可共用状态号。一维例子分两行写 1 1 2 0 0 1e9 和 1 1 -2 0 0 1e9。反向通道须反向位移。',
          'Space-separated state IDs from 1, displacement in Å and rate in s⁻¹. Equivalent cells may share an ID. Two 1D example lines are 1 1 2 0 0 1e9 and 1 1 -2 0 0 1e9. Reverse edges require opposite displacements.']}),
      int('dimension','扩散维数','Dimensions',1,1,3,{when:v=>!chain(v),
        help:['1、2、3 分别使用 x、xy、xyz，其他轴的位移须为零。','Use x, xy or xyz for 1, 2 or 3 dimensions. Omitted components must be zero.']}),
      int('rateRow','温度行号','Temperature row',1,1,101,{when:chain}),
      num('jumpA','相邻间距 (Å)','Spacing (Å)',2,.00001,1e4,{when:chain}),
      int('initialState','初始状态','Initial state',1,1,1000000),
      int('walkers','独立轨迹数','Walkers',256,2,10000),
      pick('timeMode','时长单位','Duration unit',[['scaled','最快平均等待时间','Fastest mean waiting time'],['seconds','秒','Seconds']],{more:true,wide:true}),
      num('waits','等待时间倍数','Wait multiples',100,.001,1e6,{when:v=>v.timeMode!=='seconds',
        help:['模拟时长为该倍数除以最大出速率。结果按秒给出。','Duration is this multiple divided by the largest outgoing rate. Results use seconds.']}),
      num('durationSec','时长 (s)','Duration (s)',1e-8,1e-35,1e30,{when:v=>v.timeMode==='seconds'}),
      int('intervals','采样区间数','Sample intervals',20,2,500,{more:true}),seed
    ]},
  modeSoftening:{group:'vibration',extra:v=>replay(v)?'packet':undefined,requiresModel:v=>!replay(v),
    title:['受压软模','Phonon softening'],
    hint:['用质量加权本征矢跟踪同一振动。按 −Δlnν/ΔlnV 估计模式格林艾森参数。负值表示压缩时频率降低。固定分数坐标的体积扫描只作筛查，需在各体积弛豫复核。',
      'Track modes using mass-weighted eigenvectors. Estimate mode Grüneisen parameters from −Δlnν/ΔlnV. Negative values indicate softening upon compression. The fixed-fractional scan is a screen. Recheck after relaxation at each volume.'],
    fields:[
      pick('volumeInput','数据来源','Volume input',[['scan','体积微扰','Volume scan'],['qha','准谐结果 Γ','QHA result at Γ']],{wide:true,
        help:['扫描在当前体积两侧对称取点。准谐结果只复用已存 Γ 点振型，无需原势。','Scan both sides of the current volume. QHA replay uses only saved Γ eigenvectors and requires no model weights.']}),
      num('spreadPercent','体积变化 ± (%)','Volume ± (%)',2,.01,20,{when:scan}),
      int('points','体积点数（奇数）','Volumes (odd)',5,3,15,{when:scan}),
      field('qPoint','分数波矢','Fractional q','0 0 0',{more:true,when:scan,help:['如 0.5 0 0。非 Γ 波矢使用重复超胞的力常数，需检查超胞收敛。','Example 0.5 0 0. A nonzero q uses supercell force constants. Check supercell convergence.']}),
      int('supercell','每轴重复数','Repeats per axis',2,2,5,{more:true,when:v=>scan(v)&&!isGamma(v.qPoint)}),
      displacement(scan),cutoff,
      num('degenerateTHz','简并容差 (THz)','Degeneracy (THz)',.01,1e-7,1,{more:true,
        help:['近简并簇只报告共同子空间的平均频率与整体变化，单支参数留空。','Group near-degenerate modes and report their subspace mean and collective change. Individual derivatives are withheld.']}),
      num('minOverlap','最小重叠平方','Min. squared overlap',.7,.5,1,{more:true,step:.01,
        help:['相邻体积按投影平方总和最大配对。弱匹配、近零和虚频均不用于求导。','Pair adjacent volumes to maximize total squared projections. Weak matches, near-zero and imaginary modes preclude derivatives.']})
    ]},
  freeEnergyCorrection:{group:'enhanced',extra:'packet',requiresModel:false,
    title:['单点自由能修正','Single-point free energy correction'],
    hint:['对定容恒温轨迹的同一批快照做自由能微扰。用第一性原理单点总能减去原势总能，对指数权重求均值。单向重加权只能检查已有样本，不能排除未采到的低能区。',
      'Apply free energy perturbation to matching NVT snapshots. Average exponential weights from first-principles minus model total energies. One-way reweighting cannot detect unsampled low-energy regions.'],
    fields:[
      field('targetRows','帧索引 步号 原势能 目标能 (eV)','Frame index, step, model and target E (eV)','',{lines:5,
        help:['按结果包中从 0 起的帧索引，等间隔选同一段已平衡快照。每行四项，如 5 5 -12.3456789 -12.321。原势能照抄 thermo.dat 的 energy_eV 核对，允许差 10⁻⁶ eV。只填体系总势能，不含动能。',
          'Use evenly spaced, equilibrated snapshots in one segment with zero-based packet frame indices. Example row 5 5 -12.3456789 -12.321. Copy energy_eV from thermo.dat to match within 10⁻⁶ eV. Use system total potential energies without kinetic energy.']}),
      field('verified','已核对构型、单位、能量基准和独立采样','Geometry, units, energy zero and independent sampling verified',false,{wide:true,
        help:['逐行复核原子顺序、晶胞与坐标完全一致，目标计算体系、设置和能量约定统一。至少 8 个独立样本。自由能差包含两个方法的参考能差。','Verify site order, cell and coordinates for every row. Use consistent target settings and energy conventions. At least eight independent samples are required. The difference includes energy reference offsets.']}),
      int('minEffective','最少有效样本','Minimum effective count',8,8,10000,{more:true}),
      num('minFraction','有效占比下限','Min. effective fraction',.2,.1,1,{more:true,step:.01,
        help:['按归一化权重平方和的倒数估计有效数。有效数、占比及最大权重是筛查条件，不能证明收敛。','Effective count is the reciprocal sum of squared normalized weights. Count, fraction and largest weight screen overlap without proving convergence.']}),
      num('maxWeight','单帧权重上限','Max. frame weight',.25,.001,.5,{more:true}),
      int('blocks','分块数','Blocks',4,2,50,{more:true,
        help:['按时间分成近等长块，查看权重集中和删块敏感性。单块承载超过 90% 权重时暂不报告修正。','Split into nearly equal chronological blocks. Check sensitivity by omitting each block. A block carrying over 90% of the weight precludes reporting a correction.']})
    ]}
};
function isGamma(value='0 0 0'){
  return typeof value==='string'&&value.trim().split(/\s+/).every(x=>Number(x)===0);
}

export const plotChoices={
  harmonicRate:['htst_rates.forward_s_1','htst_rates.reverse_s_1','htst_modes.frequency_THz'],
  committor:['shooting_hits.b_resolved','shooting_trace.coordinate_A','shooting_hits.unresolved_fraction'],
  jumpNetwork:['kmc_diffusion.msd_A2','kmc_diffusion.diffusion_cm2_s','kmc_diffusion.events_mean'],
  modeSoftening:['mode_tracks.tracked_THz','mode_tracks.mode_gamma','mode_clusters.mean_THz','mode_checks.minimum_THz'],
  freeEnergyCorrection:['fep_samples.delta_eV','fep_samples.weight_fraction','fep_blocks.weight_fraction']
};
export const studyAxes={
  htst_rates:'temperature_K',htst_modes:'mode',shooting_hits:'shot',shooting_trace:'time_fs',
  kmc_diffusion:'elapsed_s',kmc_trace:'elapsed_s',mode_tracks:'volume_A3',mode_clusters:'volume_A3',
  mode_checks:'volume_A3',fep_samples:'input_index',fep_blocks:'block'
};
export const studyGroups={
  htst_modes:['station'],shooting_trace:['shot'],mode_tracks:['track','cluster','cluster_rank'],mode_clusters:['cluster']
};
export const studyTableNames={
  htst_rates:['正反向跃迁','Forward and reverse rates'],htst_stationary:['驻点检查','Stationary points'],
  htst_modes:['内部振动','Internal vibrations'],shooting_summary:['首次入区统计','First-passage summary'],
  shooting_hits:['逐次发射','Shots'],shooting_trace:['反应坐标轨迹','Coordinate trajectories'],
  kmc_diffusion:['长时扩散','Diffusion estimates'],kmc_edges:['通道与反向检查','Channels and reversibility'],
  kmc_states:['状态占据','State occupation'],kmc_trace:['首条轨迹','First walker'],
  mode_tracks:['振动分支','Mode branches'],mode_clusters:['简并子空间','Degenerate subspaces'],
  mode_checks:['体积与残余力','Volume and residual forces'],fep_summary:['自由能修正','Free energy correction'],
  fep_samples:['快照权重','Snapshot weights'],fep_blocks:['分块复核','Block check']
};
export const studyColumnNames={
  forward_s_1:['正向 (s⁻¹)','Forward (s⁻¹)'],reverse_s_1:['反向 (s⁻¹)','Reverse (s⁻¹)'],
  shot:['发射序号','Shot'],b_resolved:['已决中 B 占比','B among resolved'],coordinate_A:['反应坐标 (Å)','Coordinate (Å)'],
  unresolved_fraction:['未决占比','Unresolved fraction'],elapsed_s:['时间 (s)','Time (s)'],
  diffusion_cm2_s:['去漂移扩散估计 (cm²/s)','Drift-corrected D (cm²/s)'],events_mean:['平均跃迁数','Mean jumps'],
  tracked_THz:['分支频率 (THz)','Tracked frequency (THz)'],mode_gamma:['格林艾森参数','Grüneisen parameter'],
  mean_THz:['簇平均频率 (THz)','Cluster mean (THz)'],track:['分支','Track'],cluster:['简并簇','Cluster'],
  weight_fraction:['权重占比','Weight fraction'],input_index:['原帧索引','Input frame index'],block:['块号','Block'],
  eligible:['通过检查','Eligible'],time_fs:['时间 (fs)','Time (fs)'],step:['步号','Step'],
  sample_count:['样本数','Samples'],max_force_eV_A:['最大力 (eV/Å)','Max force (eV/Å)'],
  station:['驻点序号','Station'],forward_eV:['正向能垒 (eV)','Forward barrier (eV)'],reverse_eV:['反向能垒 (eV)','Reverse barrier (eV)'],
  prefactor_A_s_1:['A 前因子 (s⁻¹)','A prefactor (s⁻¹)'],prefactor_B_s_1:['B 前因子 (s⁻¹)','B prefactor (s⁻¹)'],
  log10_forward:['正向速率常用对数','log₁₀ forward rate'],log10_reverse:['反向速率常用对数','log₁₀ reverse rate'],
  translations:['平动数','Translations'],rotations:['转动数','Rotations'],internal:['内部振动数','Internal modes'],
  imaginary:['显著虚频数','Imaginary modes outside cutoff'],near_zero:['近零频数','Near-zero modes'],
  path_overlap:['路径投影平方','Squared path overlap'],asymmetry_eV_A2:['力常数不对称量 (eV/Å²)','Force-constant asymmetry (eV/Å²)'],
  first_A:['先到 A','A first'],first_B:['先到 B','B first'],unresolved:['未决','Unresolved'],
  a_fraction:['先到 A 占比','A first / all'],b_fraction:['先到 B 占比','B first / all'],
  wilson_low:['已决 B 区间下限','Resolved B, lower 95%'],wilson_high:['已决 B 区间上限','Resolved B, upper 95%'],
  b_lower:['全样本 B 下限','B lower bound, all'],b_upper:['全样本 B 上限','B upper bound, all'],
  start_A:['初始坐标 (Å)','Initial coordinate (Å)'],initial_K:['初始温度 (K)','Initial T (K)'],
  max_drift_eV:['最大绝对漂移 (eV)','Max absolute drift (eV)'],drift_eV:['能量漂移 (eV)','Energy drift (eV)'],
  centered_A2:['去漂移方差 (Å²)','Centered variance (Å²)'],dimension:['维数','Dimensions'],
  mean_x_A:['x 平均位移 (Å)','Mean x (Å)'],mean_y_A:['y 平均位移 (Å)','Mean y (Å)'],mean_z_A:['z 平均位移 (Å)','Mean z (Å)'],
  dx_A:['x 位移 (Å)','Δx (Å)'],dy_A:['y 位移 (Å)','Δy (Å)'],dz_A:['z 位移 (Å)','Δz (Å)'],
  channel:['通道','Channel'],from_state:['起态','From'],to_state:['终态','To'],rate_s_1:['速率 (s⁻¹)','Rate (s⁻¹)'],
  reverse_id:['反向通道号','Reverse channel'],log_balance_error:['对数平衡残差','Log balance residual'],
  event_count:['跃迁次数','Jumps'],state:['状态','State'],exit_rate_s_1:['总出速率 (s⁻¹)','Total exit rate (s⁻¹)'],
  visit_count:['访问次数','Visits'],time_fraction:['驻留时间占比','Residence fraction'],absorbing:['吸收态','Absorbing'],
  previous_mode:['前一振型编号','Previous mode'],overlap_squared:['重叠平方','Squared overlap'],
  order_changed:['频率排序变化','Frequency rank changed'],softens:['压缩软化','Softens under compression'],
  members:['簇内模式数','Modes in cluster'],minimum_THz:['最低频率 (THz)','Minimum frequency (THz)'],
  cluster_rank:['簇内频率排序（非追踪）','Frequency rank within cluster (untracked)'],
  overlap_bound:['子空间重叠下限','Subspace overlap bound'],cluster_gamma:['簇平均频率的格林艾森参数','Cluster-mean Grüneisen parameter'],
  order_changes:['排序变化数','Rank changes'],resolved_modes:['可求导分支数','Resolved branches'],resolved_clusters:['可求导簇数','Resolved clusters'],
  qx:['波矢分量 q₁','Fractional q₁'],qy:['波矢分量 q₂','Fractional q₂'],qz:['波矢分量 q₃','Fractional q₃'],
  effective_count:['有效样本数','Effective samples'],effective_fraction:['有效样本占比','Effective fraction'],
  largest_weight:['最大帧权重','Largest snapshot weight'],largest_block:['最大块权重','Largest block weight'],
  correction_eV:['单点修正 (eV)','Free energy correction (eV)'],correction_eV_atom:['单原子修正 (eV/原子)','Correction (eV/atom)'],
  omit_shift_eV:['删块最大变化 (eV)','Max omission shift (eV)'],omit_correction_eV:['删块后修正 (eV)','Omit-block correction (eV)'],
  model_eV:['原势总能 (eV)','Model energy (eV)'],target_eV:['目标总能 (eV)','Target energy (eV)']
};
const notices={
  htst_classical:['经典谐近似','Classical HTST',
    '驻点 1、2、3 对应 A、鞍点、B。使用普通频率的乘积比，按单条路径计。请另核对非谐、回穿及隧穿效应。',
    'Stations 1, 2 and 3 are A, saddle and B. Rates use products of cyclic frequencies for one path. Check anharmonicity, recrossing and tunneling separately.'],
  htst_manual:['手填频谱','Entered spectra',
    '能量和振动由手填数据提供，原帧只作结构参照。驻点、负模方向与两端连通性须自行核对。',
    'Energies and vibrations come from entered data. The stored frame is a structural reference only. Independently verify stationarity, unstable direction and endpoint connectivity.'],
  htst_spectrum:['频谱条件不满足','Invalid stationary spectrum',
    '两个极小点的内部频率都须为正，鞍点须恰有一支虚频。内部近零频、自由度不一致或虚频数不符时速率留空。',
    'Both minima require positive internal modes and the saddle exactly one imaginary mode. Near-zero modes, different dimensions or inconsistent imaginary counts preclude rates.'],
  htst_barrier:['能垒非正','Nonpositive barrier','鞍点能量须高于两端能量，请检查能量基准。','The saddle must lie above both minima. Check the energy reference.'],
  htst_forces:['驻点残余力过大','Large residual forces','请重新优化端点或鞍点，再核对频谱。','Refine the endpoints or saddle before checking the spectrum.'],
  htst_alignment:['负模偏离路径','Unstable mode off path',
    '负模与相邻路径切线的质量加权投影平方低于 0.1，请检查鞍点连接哪两个极小点。',
    'Squared mass-weighted overlap with the path tangent is below 0.1. Verify which minima the saddle connects.'],
  htst_range:['速率尺度超界','Rate scale out of range','部分指数值超出结果包范围。请使用以 s⁻¹ 计的速率常用对数。','Some exponentials fall outside archive range. Use log₁₀ rates in s⁻¹.'],
  shoot_conditional:['首次入区统计','First-passage counts',
    '发射表按序累计已决比例和 95% Wilson 区间。全样本下限和上限分别假定未决全部先到 A 或全部先到 B。',
    'The shots table accumulates resolved fractions and 95% Wilson limits. Bounds for all shots assign all unresolved paths to A or to B.'],
  shoot_plot:['轨迹图仅显示前 192 条','First 192 traces shown',
    '单条轨迹图最多显示前 192 条。统计和数据表包括全部发射结果。',
    'The trajectory plot shows the first 192 shots. Counts and tables include every shot.'],
  shoot_unresolved:['有未决轨迹','Unresolved shots',
    '截止时仍未进入任一稳定区。检查区域定义并延长轨迹，勿把已决比例当作全体比例。',
    'Some trajectories reached neither basin before cutoff. Check basin definitions and extend shots. The resolved fraction excludes these trajectories.'],
  shoot_drift:['检查能量漂移','Check energy drift',
    '至少一次总能漂移超过预期初始平均动能的 1%，请减小时间步复查。',
    'At least one trajectory drifted by more than 1% of the expected initial mean kinetic energy. Repeat with a smaller time step.'],
  kmc_manual:['手填速率网络','Entered rates','原帧仅作结构参照。各通道用输入的单跃迁速率，请确认温度和时间单位相同。','The original frame is a structural reference only. Verify a common temperature and time unit for all entered rates.'],
  kmc_chain:['假定交替链','Alternating-chain model','左右两个近邻的单跃迁速率相同，仅对应假定的一维周期拓扑。','The two neighbors have equal per-edge rates. This estimate assumes a one-dimensional periodic topology.'],
  kmc_finite:['有限时长估计','Finite-time estimate',
    '以独立轨迹位移的无偏方差除以 2dt，d 为维数，t 为时间。请延长时长、增加轨迹数并检查扩散估计平台。',
    'Divide the unbiased displacement variance by 2dt, with dimension d and time t. Increase duration and walker count and check for a plateau.'],
  kmc_reverse:['缺反向通道','Missing reverse channels','有通道缺少起终点交换且位移相反的路径。未自动补速率，不能据此推断平衡扩散。','Some jumps lack an inverse edge of opposite displacement. No rates were added. Equilibrium diffusion is unverified.'],
  kmc_balance:['详细平衡不符','Detailed balance violated','沿闭环的正反速率比乘积偏离 1，请核对驱动条件及通道方向。','A cycle has a nonunit product of forward-to-reverse rate ratios. Check the driving conditions and channel directions.'],
  kmc_trap:['存在吸收态','Absorbing states','到达无出通道的状态后停留至结束，请核对网络连通性。','Walkers remain in states with no outgoing edges. Check network connectivity.'],
  kmc_sparse:['跃迁样本不足','Sparse events','平均不足十次跃迁或有状态未到达。增加模拟时长或轨迹数。','Fewer than ten jumps on average or unvisited states. Increase duration or walker count.'],
  kmc_rare:['通道概率极小','Very rare channel','某些相对速率接近随机数分辨极限，罕见事件统计不可靠。','Some relative rates approach random number resolution. Rare-event statistics are unreliable.'],
  mode_fixed:['定分数坐标','Fixed fractional sites',
    '按相邻体积的对数割线求导，端点单侧差分。压力是静态值。负参数表示压缩软化，需检查弛豫、位移和超胞收敛。',
    'Use logarithmic secants through neighboring volumes and one-sided endpoints. Pressure is static. Negative values signal softening under compression. Check relaxation, displacement and supercell convergence.'],
  mode_cluster:['简并子空间','Degenerate subspaces',
    '简并簇内本征矢可自由旋转。原始频率按簇内高低排列。只对匹配的整个子空间用平均频率求导，单支参数留空。',
    'Eigenvectors can rotate in a degenerate subspace. Raw frequencies are ranked within each cluster. Only matched cluster means have derivatives. Individual derivatives are blank.'],
  mode_weak:['振型匹配偏弱','Weak overlap','相邻体积的振型重叠不足或配对不唯一，已断开相应分支。请加密体积点。','Insufficient or ambiguous overlap breaks a branch. Use a finer volume grid.'],
  mode_split:['简并簇拆分或合并','Cluster split or merge','相邻简并簇无法整体配对，相关导数留空。','Adjacent clusters cannot be paired as complete subspaces. Affected derivatives are blank.'],
  mode_crossing:['频率顺序变化','Frequency rank changed','相邻模式频率排序发生变化，已按本征矢投影配对。','Frequency ranks change between volumes. Eigenvector projections determine the pairs.'],
  mode_unstable:['有虚频或近零频','Imaginary or soft modes','未对跨越虚频或近零频的区间求导，请核对结构稳定性。','Derivatives spanning imaginary or near-zero modes are withheld. Check stability.'],
  mode_residual:['残余力偏大','Large residual forces','部分构型最大力超过 0.03 eV/Å。结果仅供初筛，请在对应体积弛豫。','Some structures exceed 0.03 eV/Å. Treat results as a screen and relax at those volumes.'],
  mode_unresolved:['暂无可靠导数','No resolved derivatives','没有稳定且可靠匹配的区间。请检查频率、重叠和体积采样。','No stable, confidently matched interval. Check frequencies, overlaps and volume spacing.'],
  fep_one_way:['单向重加权','One-way reweighting',
    '按整体系 ΔE 求指数平均。删块变化只衡量敏感性。即使通过筛查，仍须验证采样独立性和双向相空间重叠。',
    'Exponential averaging uses whole-system ΔE. Block omission measures sensitivity only. Verify sample independence and two-way overlap even after passing these screens.'],
  fep_overlap:['重叠不足，暂停报告','Insufficient overlap',
    '有效样本数或占比过低、单帧权重过大或单块超过 90%。增加独立样本或引入中间参考势，再估计自由能差。',
    'Low effective count or fraction, excessive snapshot weight or over 90% in one block. Add independent samples or intermediate reference potentials before estimating the free energy difference.'],
  fep_small_blocks:['分块样本偏少','Small blocks','部分时间块只有一帧。分块数最多取样本数，请增加样本。','Some blocks have only one snapshot. The block count is capped at the number of samples. Collect more samples.']
};
export const warningText=Object.fromEntries(Object.entries(notices).map(([k,v])=>[k,v.slice(2)]));
export const noticeTitles=Object.fromEntries(Object.entries(notices).map(([k,v])=>[k,v.slice(0,2)]));
export const contextNotes=['htst_classical','htst_manual','shoot_conditional','shoot_plot','kmc_chain','kmc_manual','kmc_finite','mode_fixed','mode_cluster','mode_crossing','fep_one_way'];

// Tables and column names are also read from offline, user-supplied packets.
export function resultFacts(p,index,tr){
  const facts=[],t=p.tables;
  const read=(table,key,row=0)=>t[table]?.rows[row]?.[t[table].columns.indexOf(key)];
  const add=(zh,en,value,unit='')=>{
    if(Number.isFinite(value)||typeof value==='string')facts.push([tr(zh,en),value,unit]);
  };
  if(t.htst_rates?.rows.length){
    add('首点温度','First T',read('htst_rates','temperature_K'),'K');
    add('正向速率','Forward rate',read('htst_rates','forward_s_1'),'s⁻¹');
    add('反向速率','Reverse rate',read('htst_rates','reverse_s_1'),'s⁻¹');
    if(!read('htst_rates','eligible'))add('速率','Rates',tr('暂不报告','Withheld'));
  }
  if(t.shooting_summary?.rows.length){
    add('先到 A','A first',read('shooting_summary','first_A'));
    add('先到 B','B first',read('shooting_summary','first_B'));
    add('未决','Unresolved',read('shooting_summary','unresolved'));
    add('已决中 B 占比','B among resolved',read('shooting_summary','b_resolved'));
  }
  if(t.kmc_diffusion?.rows.length){
    const row=t.kmc_diffusion.rows.length-1;
    add('模拟时长','Duration',read('kmc_diffusion','elapsed_s',row),'s');
    add('平均跃迁数','Mean jumps',read('kmc_diffusion','events_mean',row));
    add('末点扩散估计','Final estimate of D',read('kmc_diffusion','diffusion_cm2_s',row),'cm²/s');
  }
  if(t.mode_tracks?.rows.length){
    let resolved=false;
    for(const [table,key,zh,en] of [['mode_tracks','mode_gamma','软化分支','Softening branches'],['mode_clusters','cluster_gamma','软化简并簇','Softening clusters']]){
      const data=t[table];
      if(!data)continue;
      const frame=data.columns.indexOf('frame'),column=data.columns.indexOf(key);
      const local=data.rows.filter(r=>r[frame]===index&&Number.isFinite(r[column])).map(r=>r[column]);
      if(!local.length)continue;
      resolved=true;
      add(zh,en,local.filter(x=>x<0).length+' / '+local.length);
      const single=key==='mode_gamma';
      add(single?'最小分支 γ':'最小簇 γ',single?'Min. mode γ':'Min. cluster γ',local.reduce((a,b)=>Math.min(a,b)));
    }
    if(!resolved)add('格林艾森参数','Grüneisen parameter',tr('暂不报告','Withheld'));
  }
  if(t.fep_summary?.rows.length){
    add('有效样本','Effective samples',read('fep_summary','effective_count'));
    add('最大权重','Largest weight',read('fep_summary','largest_weight'));
    add('自由能修正','Free energy correction',read('fep_summary','correction_eV')??tr('暂不报告','Withheld'),
      Number.isFinite(read('fep_summary','correction_eV'))?'eV':'');
  }
  return facts;
}
