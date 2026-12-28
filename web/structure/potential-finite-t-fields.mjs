const field=(key,zh,en,value,attrs={})=>({key,label:[zh,en],value,...attrs});
const num=(key,zh,en,value,min,max,step,attrs={})=>field(key,zh,en,value,{min,max,step,...attrs});
const select=(key,zh,en,options,attrs={})=>field(key,zh,en,options[0][0],{options,...attrs});
const entry=(group,title,hint,fields,extra)=>({group,title,hint,fields,...(extra?{extra}:{})});
const more={more:true};
const temp=num('temperature','温度 (K)','Temperature (K)',300,1,5000,.01);
const pressure=num('pressureGPa','外压 (GPa)','External pressure (GPa)',0,-1000,1000,.001);
const seed=num('seed','种子','Seed',1,0,4294967295,1,more);
const dt=num('dt','步长 (fs)','Time step (fs)',.5,.001,2,.001,more);
const steps=num('steps','每点总步数','Total steps per point',240,2,100000,1);
const burn=num('burn','舍弃前段步数','Discard initial steps',60,0,99999,1,more);
const block=num('block','分块步数','Block length (steps)',20,2,10000,1,{...more,
 help:['请设为长于相关时间。至少四个完整块才报告块间标准误。','Choose a block longer than the correlation time. At least four full blocks are required for a standard error.']});
const every=num('every','保留帧间隔','Save every (steps)',20,1,100000,1,more);
const md=[steps,burn,block,dt,seed];
const temperatures=field('temperatures','温度序列 (K)','Temperatures (K)','250 300 350');
const pressures=field('pressures','压力序列 (GPa)','Pressures (GPa)','0');
const pressureOptions=[
 num('barostatInterval','调压间隔 (步)','Barostat interval (steps)',5,1,10000,1,more),
 num('volumeStep','体积试探半宽 (%)','Volume half-width (%)',1,.001,5,.001,more)
];
const mdMoves=v=>v.mdSteps>0;
const swap=[
 field('pair','依次输入元素 A 和 B','Elements A and B in order','Cu Au'),
 field('sites','可交换原子行号','Eligible atom rows','',{...more,help:['从 1 开始，留空选中全部 A、B。','One-based. Blank selects all A and B.']}),
 num('cutoff','统计邻域半径 (Å)','Neighbor radius (Å)',3.2,.1,15,.001),
 temp,num('steps','每点试交换次数','Attempts per point',200,1,20000,1),burn,block,every,seed
];
const strain=field('strains','正负应变幅值 (%)','Symmetric strain amplitudes (%)','0.25 0.5 1');
const profile=[
 num('cutoff','近邻半径 (Å)','Neighbor radius (Å)',3.45,.1,15,.001),
 num('threshold','六阶键相关阈值','Bond correlation threshold (l=6)',.7,-1,1,.001,more),
 num('links','有序近邻下限','Minimum coherent neighbors',7,1,64,1,more)
];
const order=[
 field('central','多面体中心元素','Polyhedron center element','',{help:['留空时统计所有中心。','Leave blank for all centers.']}),
 field('neighbor','顶点元素','Vertex element',''),
 num('cutoff','局域配位半径 (Å)','Local coordination radius (Å)',2.5,.1,15,.001),
 select('modeType','投影参照','Mode reference',[['none','仅局域结构','Local environment only'],['vector','位移向量','Displacement vector'],['tilt','角点连接八面体 M、R','Corner-sharing octahedra M, R']]),
 field('vector','每行 x y z，顺序与原子一致','One x y z vector per atom in order','',{lines:4,when:v=>v.modeType==='vector'}),
 field('periods','沿 a b c 的八面体数目','Octahedra along a b c','2 2 2',{when:v=>v.modeType==='tilt',
 help:['用于正交赝立方参考，每轴须为偶数，每个中心有六个顶点。','Use an orthogonal pseudocubic reference with even repeats and six vertices per center.']}),
];
const free=[
 num('frequency','参考振子频率 (THz)','Reference oscillator frequency (THz)',5,.01,100,.001),
 num('windows','积分窗数 (奇数)','Integration windows (odd)',9,3,41,1),
 num('driftLimit','最大位点位移 (Å)','Maximum site displacement (Å)',.8,.001,10,.001,more)
];
const npt=v=>v.ensemble==='npt';
export const catalogue={
 alloySwap:entry('alloy',['定成分交换 · MC / MD','Fixed-composition MC / MD'],
  ['在指定子晶格内交换两种元素，统计 Warren–Cowley 参数与位点占据。可穿插重新抽取速度的 NVT，交换步没有物理时间。','Swap two elements on selected sites and monitor Warren–Cowley order and occupations. Optional NVT intervals redraw velocities. Swap counts do not measure time.'],
  [...swap,num('mdSteps','每次试交换后的 NVT 步数','NVT steps after each attempt',0,0,100,1),{...dt,when:mdMoves}]),
 alloySemi:entry('alloy',['半巨正则 · SGC / VC-SGC','Semi-grand canonical MC · SGC / VC-SGC'],
  ['固定晶格，单点改换 A、B。外部 Δμ = μB − μA，相对指定的纯元素参考。未校准时仅报告模型坐标下的响应。','Fixed lattice with single A/B flips. External Δμ = μB − μA relative to elemental references. Without calibration interpret only the model response.'],
  [field('mu','Δμ 序列 (eV)','Δμ sequence (eV)','-0.1 0 0.1'),
   field('calibrated','已有同势的元素能量校准','Elemental energies calibrated with this model',false),
   ...['A','B'].map(el=>num('ref'+el,el+' 参考能 (eV/原子)',el+' reference (eV/atom)',0,-1e5,1e5,.0001,{when:v=>v.calibrated})),
   num('kappa','方差约束 κ (eV)','Variance penalty κ (eV)',0,0,1e4,.001,{help:['惩罚项 Nκ(cB−c₀)²/2。设 0 使用普通 SGC。','Penalty Nκ(cB−c₀)²/2. Zero selects ordinary SGC.']}),
   num('target','目标 B 比例','Target B fraction',.5,0,1,.001,{when:v=>v.kappa>0}),
   field('reverse','另做反向扫描','Also scan in reverse',true),...swap]),
 defectSearch:entry('defect',['中性缺陷多起点重构','Neutral defect reconstruction'],
  ['删除一个原子或指定已有缺陷中心，独立弛豫原始分支及近邻配对扰动。按距离指纹筛查重复，保留失败分支。','Remove a site or locate an existing defect. Independently relax the original and pair distortions. Screen duplicates by distances and retain failure records.'],
  [select('defect','起点','Input',[['vacancy','新建空位','Create vacancy'],['existing','已有缺陷','Existing defect']]),
   num('site','移除原子行号','Remove atom row',1,1,10000,1,{when:v=>v.defect==='vacancy'}),
   field('center','中心笛卡尔坐标 (Å)','Center Cartesian position (Å)','0 0 0',{when:v=>v.defect==='existing'}),
   field('ligand','指定邻居元素，可留空','Neighbor element, optional',''),
   num('count','参与扰动的邻居数','Selected neighbors',4,2,8,1),
   field('distortions','配对间距变化 (%)','Pair distance changes (%)','-30 10'),
   num('jitter','额外随机扰动 (Å)','Additional random perturbation (Å)',.01,0,.3,.001,more),
   num('steps','各分支优化步数','Relaxation steps per branch',80,1,500,1),
   num('tolerance','最大力容差 (eV/Å)','Force tolerance (eV/Å)',.03,.00001,10,.001,more),
   num('bondCut','报告成键距离上限 (Å)','Bond reporting cutoff (Å)',3,.1,10,.001,more),seed]),
 thermalGrid:entry('thermal',['温压扫描 · 热膨胀与热容','Thermal expansion, heat capacity and compression'],
  ['每个点独立采样，报告密度、晶格、压力、涨落与相邻点差分。经典热容含动能。跨相变请分开扫描。','Independent states report density, lattice parameters, pressure, fluctuations and adjacent finite differences. Classical heat capacity includes kinetic energy. Split scans across phase changes.'],
  [select('ensemble','系综','Ensemble',[['npt','NPT · 等比例体积试探','NPT · isotropic MC'],['nvt','NVT · 固定晶胞','NVT · fixed cell']]),
   temperatures,{...pressures,when:npt},...md,...pressureOptions.map(f=>({...f,when:npt})),
   field('harmonic','同胞谐波频率 (THz)','Same-cell harmonic frequencies (THz)','',{...more,lines:2,when:v=>!npt(v),
     help:['可选。给出全部 3N−3 个非平动正频率，用于量子热容对照。','Optional. Supply all 3N−3 positive non-translational frequencies for a quantum heat-capacity reference.']}),
   num('jump','体积跳变屏蔽阈值 (%)','Suppress volume jumps above (%)',3,.01,100,.01,{...more,when:npt})]),
 thermalElastic:entry('elastic',['等温弹性 · 应力响应','Isothermal stress response'],
  ['先用 NPT 平均体积定位，再在形变晶胞内做 NVT。报告含动能的 Cauchy 应力斜率与涨落复核。剪切为工程应变。','Use an NPT mean volume followed by strained NVT windows. Report Cauchy stress slopes including kinetic stress and a fluctuation check. Engineering shear.'],
  [temperatures,pressures,strain,...md,...pressureOptions,num('bornEvery','仿射应力复核间隔 (步)','Affine stress check stride',20,1,10000,1,more)]),
 thermalOrder:entry('thermal',['升降温 · 结构序参量','Heating and cooling · structural order'],
  ['先升温再降温。消去均匀晶胞变形和整体平移后对照参照模式。变化区间随扫描速率而变。','Heat and then cool. Remove homogeneous cell deformation and translation before projection. Changes can depend on scan rate.'],
  [temperatures,pressure,...order,...md,...pressureOptions,every]),
 thermalReplay:entry('thermal',['轨迹回放 · 序参量','Structural order · trajectory replay'],
  ['在原始动力学包上按帧回放，首帧为参照。需要相同的元素和原子顺序。稀疏记录只用于慢变化。','Replay an MD packet relative to its first frame. Match elements and atom order. Sparse records reveal only slow changes.'],order,'packet'),
 thermalAnchor:entry('thermal',['固体自由能 · Einstein 晶体积分','Solid free energy · Einstein crystal integration'],
  ['固定晶胞、质心和原子标号的经典固相自由能。连接独立振子与物理势，双向采样。先确认位点稳定并检查积分误差。','Classical solid free energy at fixed cell, center of mass and site labels. Sample both ways between oscillators and physical forces. Verify site stability and integration error.'],
  [temp,...free,...md]),
 thermalPhase:entry('thermal',['多晶型 · 温压自由能差','Polymorph free-energy differences'],
  ['选择同组成、同原子数的两个晶体。各相首点取 NPT 均体积的固体积分锚点，以焓体积沿两条路线延伸。只显示候选区间。','Select two crystals with matching composition and size. Anchor each at the NPT mean volume and integrate enthalpy and volume along two routes. Candidate brackets only.'],
  [temperatures,pressures,...free,...md,...pressureOptions],'frames'),
 thermalCoexist:entry('thermal',['固液共存 · 长盒与界面','Solid–liquid coexistence · interface'],
  ['沿 c 扩胞，局部升温准备无序层，再整体做 NPH。按六阶键相关分析界面。请先证实固液分层，单条轨迹不能确定熔点。','Repeat along c, heat a slab and release to NPH. Track interfaces using sixth-order bond correlations. Verify separation first. One run cannot establish melting.'],
  [num('repeat','沿 c 重复数','Repeats along c',4,1,20,1),num('fraction','初始加热比例','Heated fraction',.5,.1,.9,.01),
   num('hot','局部制备温度 (K)','Slab preparation (K)',1800,1,5000,.01),num('prepare','局部制备步数','Preparation steps',100,1,100000,1),
   num('initialK','释放初温 (K)','Release temperature (K)',900,1,5000,.01),pressure,
   num('slices','沿 c 分层数','Slabs along c',8,4,64,1,more),...profile,...md,every])
};
