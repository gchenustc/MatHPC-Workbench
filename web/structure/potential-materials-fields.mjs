import {potentials} from './energy-calculator.mjs';

const field=(key,zh,en,value,attrs={})=>({key,label:[zh,en],value,...attrs});
const num=(key,zh,en,value,min,max,step=1,attrs={})=>field(key,zh,en,value,{min,max,step,...attrs});
const pick=(key,zh,en,options,attrs={})=>field(key,zh,en,options[0][0],{options,...attrs});
const more={more:true};
const models=Object.values(potentials).filter(m=>!m.molecular&&!m.local).map(m=>[m.id,m.name,m.name]);
const seed=num('seed','种子','Seed',1,0,4294967295,1,more);
const dt=num('dt','步长 (fs)','Time step (fs)',.5,.001,2,.001,more);
const relax=[
  num('steps','弛豫步数上限','Relaxation step limit',80,1,500,1,more),
  num('tolerance','力容差 (eV/Å)','Force tolerance (eV/Å)',.03,.00001,10,.001,more),
  num('maxStep','最大位移 (Å)','Step limit (Å)',.08,.0001,1,.001,more),
  pick('optimizer','优化器','Optimizer',[['lbfgs','L-BFGS','L-BFGS'],['fire','FIRE','FIRE'],['cg','共轭梯度','Conjugate gradient']],more)
];
const pressure=num('pressureGPa','压力 (GPa)','Pressure (GPa)',0,-1000,1000,.001,{help:[
  '外压以压缩为正。每个相单独优化 H = E + PV。','External pressure is positive in compression. Minimize H = E + PV separately for each phase.']});
const cell=[
  pick('cellMode','晶胞自由度','Cell relaxation',[['full','完整应变','Full strain'],['volume','仅等比缩放','Isotropic volume only']],{...more,help:[
    '仅等比缩放会保留偏应力，结果受晶胞形状约束。','Volume-only relaxation constrains the cell shape and may leave deviatoric stress.']}),
  num('stressTolerance','应力容差 (GPa)','Stress tolerance (GPa)',.1,.00001,100,.001,more),...relax
];
const site=num('site','原子行号','Atom row',1,1,128,1,{help:[
  '从 1 开始，按原胞中的行号定位。扩胞时选第一份副本。','One-based row in the input cell. Use the first copy after replication.']});
const element=field('element','掺杂元素','Dopant','',{help:[
  '填一个受模型支持的元素符号，须与被替换的元素不同。','Enter one supported element different from the replaced species.']});
const muHost=field('muHost','移出元素 μ (eV)','Removed species μ (eV)','',{help:[
  '填写同一模型和能量零点的每原子化学势。保留正负号。','Use a signed per-atom chemical potential with this model and energy reference.']});
const external=v=>v.reservoir==='user';
const pair=v=>v.change==='substitution';
const driftLimit=num('driftLimit','位移警戒值 (Å)','Site drift limit (Å)',.8,.001,20,.001,{...more,help:[
  '偏移超限时核查换位或重构。按周期最短像计算，整体平移也会影响此值。',
  'Check site exchange or reconstruction above this limit. Minimum-image shifts include any collective translation.']});
const indexHint=['按当前晶胞的基矢给出三个整数，以空格分开。','Enter three space-separated integers in the current cell basis.'];

export const catalogue={
  minimaHopping:{
    group:'energy',title:['跳出局部最低点','Minima hopping'],
    hint:['固定晶胞中短程 NVE 逃逸后再弛豫。按元素和距离合并相似结构，只列出已找到的低能候选。',
      'Run short NVE escapes and relax again at fixed cell. Group similar species-resolved distances and rank the low-energy candidates found.'],
    fields:[
      num('hops','跳跃次数','Escapes',5,1,64),
      num('escapeSteps','每次 NVE 步数','NVE steps per escape',30,1,500),
      num('kick','初始动能温标 (K)','Initial kick scale (K)',600,1,5000,.1,{help:[
        '去质心平动后按 (3N−3)kBT/2 赋动能。重复候选提高温标，新候选降低温标，上限 5000 K。此处温度只控制起始速度。',
        'Initialize (3N−3)kBT/2 after removing translation. Repeats raise the scale and new candidates lower it, up to 5000 K. This controls initial velocities only.']}),
      num('acceptance','允许升能 (eV/原子)','Uphill allowance (eV/atom)',.05,0,10,.001,{...more,help:[
        '未收敛分支不作为下次起点。未接受的收敛结构仍保留在候选表。','Only converged branches can seed another escape. Keep rejected converged structures in the candidate table.']}),
      num('matchDistance','相似距离 RMS (Å)','Distance RMS (Å)',.03,0,1,.001,{...more,help:[
        '同类元素对按最短像距离排序。距离 RMS 和能量差都在阈值内才合并。手性以及少数同距离分布的异构体可能无法区分。',
        'Sort nearest-image distances by species pair. Merge only when distance RMS and energy gap both pass. Enantiomers and some isomers can share this fingerprint.']}),
      num('matchEnergy','相似能差 (eV/原子)','Energy gap (eV/atom)',.002,0,10,.0001,more),
      dt,seed,...relax
    ]},
  pressureHull:{
    group:'pressure',extra:'frames',title:['高压凸包与分解','Pressure hull & decomposition'],
    hint:['选择二元或三元体系的纯元素和化合物。用同一势和外压优化，按每原子焓构造 0 K 凸包。结果以给定竞争相为限。',
      'Select elemental and compound phases of a binary or ternary. Relax with one model and pressure. The 0 K enthalpy hull is limited to the candidate list.'],
    fields:[pressure,
      field('expected','待核对的竞争相','Expected competitors','',{lines:2,help:[
        '可选。写化学式，用空格分开，如 SiC SiC2。重复同一式表示期待多个多晶型。另自动检查纯元素和各二元子系。产物系数按原子分数给出。',
        'Optional space-separated formulas, e.g. SiC SiC2. Repeat for expected polymorphs. Pure elements and binary subsystems are also checked. Product weights are atomic fractions.']}),
      ...cell]},
  phaseBracket:{
    group:'pressure',extra:'frames',title:['细化相变压力','Refine transition pressures'],
    hint:['选同组成的两个相。各势单独计算每原子焓差 B−A，在变号处二分加点，跳过未收敛间隔。',
      'Choose two phases of matching composition. Bisect sign changes in B−A enthalpy per atom separately for each model, excluding unconverged intervals.'],
    fields:[
      field('partner','第二势','Second model','mattersim',{options:models}),
      field('pressures','压力网格 (GPa)','Pressure grid (GPa)','0 5 10',{help:[
        '按递增顺序给出 2 至 24 个点。每个点从各自原始相出发。请核实两相没有弛豫到相同结构。',
        'Use 2–24 increasing values. Each pressure starts from the original phase inputs. Check for relaxation to a common structure.']}),
      num('width','目标区间宽度 (GPa)','Target width (GPa)',.1,.00001,100,.001),
      field('third','第三势','Third model','none',{...more,options:[['none','不用','None'],...models]}),
      num('rounds','每个区间加点上限','Refinements per bracket',8,1,20,1,more),
      num('tie','近简并阈值 (eV/原子)','Near tie (eV/atom)',.00001,0,.1,.00001,{...more,help:[
        '近零差值单列。仅用两侧符号明确的点定界，近简并带内的转变压力仍未知。','List near-zero gaps separately. Bound the interval with strict signs on either side. The exact crossing inside a near tie remains unknown.']}),
      ...cell]},
  coexistenceLine:{
    group:'pressure',extra:'frames',title:['温压共存线','Coexistence line'],
    hint:['从已核实的两相共存点出发。分别做等比 NPT 采样，以 Clapeyron 斜率推进，检查体积差、短采样和步长。',
      'Start from verified two-phase coexistence. Sample independent isotropic NPT states and integrate the Clapeyron slope. Check volume contrast, sampling and step size.'],
    fields:[
      num('anchorT','起点温度 (K)','Anchor temperature (K)',300,1,5000,.1),
      num('anchorP','起点压力 (GPa)','Anchor pressure (GPa)',0,-1000,1000,.001),
      num('advanceT','温度增量 (K)','Temperature increment (K)',10,-1000,1000,.1,{help:[
        '正值升温，负值降温。以 dP/dT = ΔH/(TΔV) 做预测和梯形校正。请反向或减半增量复核。','Positive heats and negative cools. Predict with dP/dT = ΔH/(TΔV) and correct by the trapezoidal rule. Recheck in reverse or at half step.']}),
      num('intervals','推进次数','Intervals',3,1,24),
      num('steps','每相每次步数','Steps per phase and run',240,2,100000),
      field('verified','已核实起点共存','Anchor verified',false,{wide:true,help:[
        '请独立核实所选势、两相结构与初始温压的共存关系。算法不负责判定相态。','Independently verify coexistence for these phases, model, temperature and pressure. Phase identity is not determined automatically.']}),
      num('volumeFloor','最小体积差 (Å³/原子)','Min |ΔV| (Å³/atom)',.05,.000001,100,.001,{...more,help:[
        '体积差太小、变号或不能超过分块误差时停止。各相须有接受的生产段体积试探。','Stop for a small or reversing contrast, or one hidden by block uncertainty. Each phase needs accepted production volume moves.']}),
      num('burn','舍弃初段步数','Discard first steps',60,0,99999,1,more),
      num('block','统计块长度 (步)','Block length (steps)',20,2,10000,1,{...more,help:[
        '每块应长于相关时间，至少四个完整块才估计标准误。','Choose blocks longer than the correlation time. Standard errors require four complete blocks.']}),
      num('tauFs','温浴时间 (fs)','Thermostat time (fs)',100,.001,100000,.001,{...more,help:[
        '两相使用独立的 Langevin 温浴和等比体积试探。温浴时间不能短于时间步。','Each phase uses an independent Langevin bath and isotropic volume moves. The thermostat time must be at least one time step.']}),
      num('barostatInterval','调压间隔 (步)','MC move interval',5,1,10000,1,more),
      num('volumeStep','体积试探半宽 (%)','Volume half-width (%)',1,.001,5,.001,more),
      dt,seed]},
  defectConvergence:{
    group:'defect',title:['缺陷弛豫与超胞收敛','Defect size convergence'],
    hint:['同一中性缺陷逐级扩胞。每个尺寸分别做完整与缺陷晶胞的固定胞弛豫，用统一化学势对照原位和弛豫形成能。',
      'Scale one neutral defect through multiple supercells. Relax pristine and defective structures separately at fixed cell. Use common reservoirs for frozen and relaxed formation energies.'],
    fields:[
      pick('change','缺陷','Defect',[['vacancy','空位','Vacancy'],['substitution','替位','Substitution']]),site,
      {...element,when:pair},
      field('sizes','扩胞倍数','Cell repeats','1 2',{help:[
        '填递增的等比倍数，例 1 2 3。也可每行填 a b c 三个倍数。每个完整超胞 2 至 128 个原子。','Increasing cubic repeats, e.g. 1 2 3, or one a b c triple per line. Use 2–128 atoms per pristine supercell.'],lines:2}),
      pick('reservoir','化学势','Reservoirs',[['bulk','单元素空位 · 由体相求 μ','Elemental vacancy · bulk μ'],['user','手动输入','Enter values']],{when:v=>!pair(v),help:[
        '自动取最大已选完整超胞的弛豫每原子能量，所有尺寸共用。多元素或替位请手动填写。','Automatic μ uses the largest selected pristine cell’s relaxed energy per atom for every size. Enter values for compounds and substitutions.']}),
      {...muHost,when:v=>pair(v)||external(v)},
      field('muGuest','加入元素 μ (eV)','Added species μ (eV)','',{when:pair,help:['使用与移出元素相同的模型和参考。','Use the same model and reference as for the removed element.']}),
      num('sizeTolerance','相邻能差容差 (eV)','Adjacent change (eV)',.02,0,10,.001,{...more,help:[
        '每一对相邻尺寸单独比较。小差值不能证明已达稀释极限。','Compare adjacent sizes only. Small changes cannot establish the dilute limit.']}),
      driftLimit,...relax]},
  vacancyBinding:{
    group:'defect',title:['掺杂与空位结合','Dopant–vacancy binding'],
    hint:['给定超胞中按周期距离分壳。完整、单掺、单空位和成对体系各自弛豫，结合能为正表示吸引。',
      'Group sites by periodic distance in the supplied supercell. Relax pristine, doped, vacancy and paired cells separately. Positive binding means attraction.'],
    fields:[{...site,label:['替位行号','Substitution row']},element,
      field('vacancySpecies','空位元素','Vacancy species','',{help:['留空时选择被替换的母元素。','Blank selects the species replaced by the dopant.']}),
      num('shells','距离壳层数','Distance shells',2,1,20,1,{help:[
        '按原始结构的最短周期距离分组。逐位点计算，等距不保证对称等价。每个壳层显示实际取样数和能量范围。','Use the shortest periodic distances in the input. Evaluate all selected sites. Equal distances need not be symmetry-related. Inspect shell counts and ranges.']}),
      num('shellTolerance','壳层距离容差 (Å)','Shell width (Å)',.02,0,1,.001,{...more,help:[
        'E结合 = E单掺 + E单空位 − E成对 − E完整。四个能量须全部收敛。','Ebind = Edoped + Evacancy − Epair − Epristine. All four energies must converge.']}),
      driftLimit,...relax]},
  wulffShape:{
    group:'defect',title:['Wulff 晶形','Wulff shape'],
    hint:['由晶胞和给定表面能构造平衡外形。面到原点的距离与 γ 成正比。势函数单点仅用于记录参考晶胞。',
      'Construct an equilibrium shape from the cell and supplied surface energies. Facet distances scale with γ. The single point records the reference cell only.'],
    fields:[
      field('planes','晶面与表面能 (J/m²)','Facets and γ (J/m²)','',{lines:4,help:[
        '每行 h k l γ，须同一环境及能量参考。例 1 0 0 1.2。请提供足够多的方向围成封闭晶形。','One h k l γ per row, e.g. 1 0 0 1.2. Use the same environment and energy reference. Supply enough orientations to enclose a shape.']}),
      pick('symmetry','等价面','Equivalent faces',[['opposite','正负面相同','Opposite faces equal'],['cubic','立方全对称','Full cubic symmetry'],['explicit','逐面指定','Signed faces']],{help:[
        '极性表面请逐面指定。仅当晶胞和晶体基元服从立方 m3̅m 对称且终止面等价时使用立方展开。','Use signed faces for polar surfaces. Use cubic expansion only for a cubic cell, m3̅m crystal symmetry and equivalent terminations.']}),
      pick('environment','环境','Environment',[['unspecified','未指定','Unspecified'],['vacuum','真空','Vacuum'],['gas','气相','Gas'],['solution','溶液','Solution'],['other','其他','Other']]),
      field('conditions','环境说明','Conditions','',{help:[
        '可填温度、气氛和终止面等，如 300 K Ar。结果包保留此说明，请勿填写路径或私人信息。','Optional temperature, medium and termination, e.g. 300 K Ar. Saved with results. Exclude personal data and paths.']}),
      field('checkPlanes','核对面族 (h k l)','Check families (h k l)','1 0 0\n1 1 0\n1 1 1',{lines:3,more:true,help:[
        '每行一组。检查列表为示例，按材料修改。未提供的方向可能改变外形。','One triple per row. Adapt this example checklist to the material. Omitted orientations can change the shape.']})]},
  slipBarrier:{
    group:'defect',title:['广义层错能','Generalized stacking fault'],
    hint:['沿面内方向刚性平移一侧原子。按切面面积和实际界面数归一，曲线峰值为离散采样。','Rigidly shift one side along an in-plane direction. Normalize by area and interface count. Peaks are sampled values.'],
    fields:[
      field('plane','晶面 (h k l)','Plane (h k l)','0 0 1',{help:indexHint}),
      field('direction','方向 [u v w]','Direction [u v w]','1 0 0',{help:[
        '以当前晶胞为基底，方向必须在晶面内。终点为该向量乘终点系数。','Use the current direct cell basis. The direction must lie in the plane. The end shift equals this vector times its multiplier.']}),
      num('fraction','终点系数','End multiplier',1,.001,4,.001),
      num('points','采样点数','Samples',11,3,201),
      num('cut','切面相位','Cut phase',.5,0,1,.001,{...more,help:[
        '按 (hx+ky+lz) 的分数部分分层，x y z 为相对晶胞原点的分数坐标。切面上的原子随上侧移动。','Use the fractional part of hx+ky+lz for fractional coordinates relative to the origin. Atoms on the cut move with the upper group.']}),
      num('offset','分层起点','Layer origin',0,-1,1,.001,{...more,help:[
        '三维周期时移动一段产生两个相反的界面，报告平均值。二维周期薄片只有一个界面，须以非周期轴为切面法向对应轴。','A shifted portion in bulk creates opposite faults. Report the average over both. A two-periodic slab has one interface and must be cut parallel to the periodic plane.']})]}
};
