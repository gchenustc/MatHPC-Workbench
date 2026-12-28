function field(key,zh,en,value,attrs={}){return {key,label:[zh,en],value,...attrs};}
const num=(key,zh,en,value,min,max,step,extra={})=>field(key,zh,en,value,{min,max,step,...extra});
const select=(key,zh,en,options,attrs={})=>field(key,zh,en,options[0][0],{options,...attrs});
const more={more:true},npt=v=>v.ensemble==='npt';
function md(steps=60){
  return [
    num('temperature','温度 (K)','Temperature (K)',300,1,5000,1),
    num('steps','每条轨迹步数','Steps per trajectory',steps,1,10000,1),
    num('dt','步长 (fs)','Step (fs)',.5,.001,2,.001,more),
    num('tauFs','Langevin 耦合时间 (fs)','Langevin time (fs)',100,.001,100000,.001,more),
    num('seed','随机种子','Random seed',1,0,4294967295,1,more)
  ];
}
const barostat=[
  num('interval','调压步间隔','Volume trial stride',5,1,10000,1,more),
  num('volumePercent','体积试探 ±初始体积 (%)','Volume trial ±initial volume (%)',1,.001,5,.001,more)
];
const cell=[
  select('ensemble','晶胞','Cell',[['nvt','固定 · NVT','Fixed · NVT'],['npt','等比例体积试探 · NPT','Isotropic MC · NPT']],{
    help:['等比例调压固定分数质心，体积接受率计入 N−1 个平动单元和全部偏置。','Volume trials fix the fractional center of mass and account for N−1 translational units and all biases.']}),
  num('pressureGPa','目标压力 (GPa)','Target pressure (GPa)',0,-1000,1000,.001,{when:npt}),
  ...barostat.map(x=>({...x,when:npt}))
];
const radial=[
  field('central','中心元素','Center element','',{...more,help:['可留空表示全部元素。','Leave blank for all elements.']}),
  field('neighbor','邻居元素','Neighbor element','',{...more,help:['可留空表示全部元素。','Leave blank for all elements.']}),
  num('inner','满配位半径 (Å)','Full-weight radius (Å)',2.8,0,20,.001,more),
  num('outer','截止半径 (Å)','Cutoff radius (Å)',3.4,.1,20,.001,more)
];
const types=[
  ['distance','两原子距离 (Å)','Pair distance (Å)'],['difference','距离差 AB − AC (Å)','Distance AB − AC (Å)'],
  ['coordination','平均平滑配位数','Mean smooth coordination'],['volume','单原子体积 (Å³)','Volume per atom (Å³)'],
  ['order','平均局部 q₄²','Mean local q₄²'],['projection','位点位移投影 (Å)','Projected displacement (Å)'],
  ['progress','位点路径进度 (0–1)','Site path progress (0–1)']
];
const dual=v=>v.dim==='two';
function cvFields(two){
  const axes=two?['cv','cv2']:['cv'];
  const has=(v,kinds)=>axes.some((key,i)=>(!i||dual(v))&&kinds.includes(v[key]));
  return [
    ...(two?[select('dim','维度','Dimensions',[['one','一维','1D'],['two','二维','2D']])]:[]),
    ...axes.flatMap((key,i)=>{
      const enabled=v=>!i||dual(v);
      return [
        select(key,'集体变量 '+(i+1),'Collective variable '+(i+1),types,{when:enabled,value:i?'coordination':'distance',
          help:['距离取最近镜像，在等距镜像面上不可微。体积仅适用于 NPT。位点坐标以其余原子的平均位置为参照，仅用于固定晶胞。','Distances use the closest image and have a cusp at ties. Volume needs NPT. Site coordinates refer to the mean of the other atoms in a fixed cell.']}),
        field('sites'+(i+1),'原子行号 '+(i+1),'Atom rows '+(i+1),i?'1 3':'1 2',{when:v=>enabled(v)&&['distance','difference'].includes(v[key]),
          help:['从 1 起算。按 A B 或 A B C 的顺序填写。','Count from 1. Supply A B or A B C in order.']})
      ];
    }),
    ...radial.map(x=>({...x,when:v=>has(v,['coordination','order'])})),
    num('site','移动原子行号','Moving atom row',1,1,10000,1,{when:v=>has(v,['projection','progress'])}),
    field('direction','投影方向','Projection direction','1 0 0',{when:v=>has(v,['projection'])}),
    field('nodes','路径点的位移 (Å)','Path displacements (Å)','0 0 0\n1 0 0',{when:v=>has(v,['progress']),lines:3,
      help:['逐行填写相对初态的连续位移 x y z。路径点应近似等距。','One unwrapped x y z displacement from the initial geometry per line. Space the nodes approximately evenly.']}),
    width({when:v=>has(v,['progress'])})
  ];
}
function width(attrs={}){return num('width','路径平滑宽度 (Å)','Path smoothing width (Å)',.4,.001,20,.001,{...more,...attrs});}
const analysis=[
  num('burn','前段舍弃步数','Discard first steps',0,0,9999,1,more),
  num('bins','每轴分箱数','Bins per axis',24,4,80,1,more)
];
function adaptive(op=false,learned=false){
  return [
    ...(learned?[]:[op?
      select('method','模式','Mode',[['opes','OPES','OPES'],['explore','OPES 探索','OPES Explore']]):
      select('method','沉积模式','Deposition',[['wt','良温 · WT-MetaD','Well-tempered · WT-MetaD'],['meta','普通 · MetaD','Ordinary · MetaD']])]),
    ...(op?[num('barrier','目标能垒尺度 (eV)','Barrier scale (eV)',.25,.00001,50,.001)]:
      [num('height','初始高斯高度 (eV)','Initial hill height (eV)',.01,.000001,10,.001)]),
    num('sigma','核宽度 1 (变量单位)','Kernel width 1 (CV units)',.1,.00001,10000,.001),
    ...(learned?[]:[num('sigma2','核宽度 2 (变量单位)','Kernel width 2 (CV units)',.1,.00001,10000,.001,{when:dual})]),
    num('pace','沉积间隔 (步)','Deposit every (steps)',10,1,10000,1,more),
    num('gamma','偏置因子','Bias factor',10,1.01,1000,.01,{...more,when:v=>v.method!=='meta'}),
    field('walls','对第一变量加谐和边界墙','Harmonic walls on CV 1',false,{...more,
      help:['墙外施加恢复力，重加权保留此约束。','Restoring force outside the interval. Reweighting retains the walls.']}),
    ...[num('lower','下界','Lower bound',0,-1e5,1e5,.001),num('upper','上界','Upper bound',4,-1e5,1e5,.001),
      num('wallK','墙刚度 (eV/变量²)','Wall stiffness (eV/CV²)',5,.001,10000,.001)].map(x=>({...x,...more,when:v=>v.walls})),
    ...analysis
  ];
}
function umbrellas(band){
  const spring=num('spring','弹簧刚度 (eV/变量²)','Spring constant (eV/CV²)',4,.00001,10000,.001);
  return [
    select('method','合并方法','Estimator',[['mbar','MBAR · 逐样本','MBAR · samples'],['wham','WHAM · 分箱','WHAM · bins']]),
    ...band?[width(),spring]:[
      num('first','起点 (变量单位)','Start (CV units)',2,-1e5,1e5,.001),
      num('last','终点 (变量单位)','End (CV units)',3,-1e5,1e5,.001),
      num('windows','窗口数','Windows',9,2,32,1,{when:v=>!dual(v)}),
      num('windows1','第一轴窗口数','Windows along CV 1',3,2,16,1,{when:dual}),spring,
      num('first2','第二变量起点','CV 2 start',2,-1e5,1e5,.001,{when:dual}),
      num('last2','第二变量终点','CV 2 end',3,-1e5,1e5,.001,{when:dual}),
      num('windows2','第二轴窗口数','Windows along CV 2',3,2,16,1,{when:dual,
        help:['矩形网格共不超过 32 个窗口。','Use at most 32 windows in the rectangular grid.']}),
      num('spring2','第二轴弹簧刚度 (eV/变量²)','CV 2 spring constant (eV/CV²)',4,.00001,10000,.001,{when:dual})],
    ...analysis,
    num('block','重采样块长 (步)','Bootstrap block (steps)',10,1,10000,1,{...more,
      help:['取长于相关时间的块。每窗至少四块才估计区间。','Use blocks longer than the correlation time. At least four per window are needed for intervals.']}),
    num('repeats','重采样次数 (0 关闭)','Bootstrap draws (0 disables)',50,0,500,1,more)
  ];
}
function entry(title,hint,fields,packet=false){
  return {group:'enhanced',title,hint,fields,...(packet?{extra:'packet'}:{})};
}
const temp=[
  num('hot','最高温度 (K)','Highest temperature (K)',600,1,5000,1),
  num('replicas','温度个数','Temperatures',4,2,16,1),
  num('exchange','尝试间隔 (步)','Attempt stride (steps)',5,1,10000,1,more)
];
const pmf=['各窗独立恒温，给出坐标概率的平均力势，保留几何雅可比。检查重叠和往返，短程结果不能确定势垒。','Independent thermostatted windows. The PMF retains the coordinate Jacobian. Check overlap and reversibility before estimating barriers.'];
export const catalogue={
  biasMeta:entry(['元动力学 · MetaD','Metadynamics · MetaD'],
    ['选择一到两个坐标，沉积高斯并跟踪自由能估计。良温重加权需要接近准静态，偏置步数不能推算速率。','Deposit hills along one or two CVs. WT reweighting needs a quasi-static regime. Biased steps cannot measure rates.'],
    [...cell,...cvFields(true),...adaptive(),...md()]),
  biasOpes:entry(['概率增强采样 · OPES','Probability enhancement · OPES'],
    ['固定核宽，保留完整历史。探索模式侧重找路径。先剔除瞬态，检查权重集中度。','Fixed bandwidth, full kernel history. Explore prioritizes pathways. Discard transients and inspect weight concentration.'],
    [...cell,...cvFields(true),...adaptive(true),...md()]),
  biasReference:entry(['两端结构相似度 · MetaD','Endpoint similarities · MetaD'],
    ['以结果首末帧的平均径向描述符为参照。沿两个高斯相似度分别加偏置，起点为当前帧。仅凭径向特征可能无法区分两相。',
      'Bias Gaussian similarities to the first and last frames of a result using mean radial descriptors. Start from the current frame. Radial features may not distinguish phases.'],
    [...cell,num('bandwidth','相似度核宽度','Similarity kernel width',1,.0001,100,.001),...radial,
      ...adaptive().map(a=>a.key==='sigma2'?{...a,when:()=>true}:a),...md()],true),
  biasResume:entry(['接续偏置轨迹','Resume adaptive sampling'],
    ['读取 MetaD 或 OPES 结果的末帧、速度、随机状态与完整历史。首帧含上段末次沉积，仅统计新增样本。','Resume a MetaD or OPES packet with velocities, RNG and full history. The connector includes the last deposit. Only new samples enter statistics.'],
    [num('steps','新增步数','Additional steps',60,1,10000,1)],true),
  biasUmbrella:entry(['伞形采样 · WHAM / MBAR','Umbrella sampling · WHAM / MBAR'],pmf,
    [...cell,...cvFields(true),...umbrellas(false),...md()]),
  biasBand:entry(['沿弹性带铺设伞窗','Umbrellas along a band'],
    ['读取 NEB、CI-NEB 或扩散路径。按相同原子顺序取去平移的 3N 距离，每幅图像起一个窗口。保留路径雅可比。','Use an NEB, CI-NEB or diffusion packet. Start a window per image with translation-free 3N distance, fixed atom order and path Jacobian.'],
    [...umbrellas(true),...md()],true),
  biasExchange:entry(['温度副本交换','Temperature replica exchange'],
    ['固定晶胞，邻温按交替奇偶配对。按副本保存轨迹，交换后不能直接计算扩散和寿命。','Fixed cell with alternating neighboring pairs. Tracks follow walkers. Exchange trajectories cannot measure diffusion or lifetimes.'],
    [...temp,...md()]),
  biasExpanded:entry(['多温多压扩展系综','Multithermal multibaric ensemble'],
    ['预采样估计各温压点的自由能偏移，再以固定权重切换温压。只报告有统计支持的离散点，不判相界。','Use pilot windows for free-energy offsets, then switch temperature and pressure with frozen weights. Only supported grid points are reported. No phase boundary is inferred.'],
    [...temp,num('pressureGPa','起始压力 (GPa)','First pressure (GPa)',0,-1000,1000,.001),
      num('highP','终点压力 (GPa)','Last pressure (GPa)',1,-1000,1000,.001),
      num('pressures','压力个数','Pressures',2,2,8,1),num('pilot','各点预采样步数','Pilot steps per state',20,4,500,1,more),
      ...barostat,analysis[0],...md(100)]),
  biasTrajectories:entry(['准备两条独立轨迹','Prepare two independent trajectories'],
    ['同一结构、相同温度，各用独立随机流做 NVT。供训练和留出验证。','Two NVT runs from the same structure and temperature with independent random streams, for training and validation.'],
    md()),
  biasLearn:entry(['学习慢变量与局部信息熵','Slow coordinate and local information entropy'],
    ['使用两段独立等时轨迹。首段拟合径向描述符的线性 tICA 及熵参照，第二段只做留出验证。请另查稳态与遗漏通道。','Use two independent, uniformly spaced runs. Fit linear tICA and entropy references on radial descriptors from the first. Hold out the second and check for missing channels.'],
    [num('lag','滞后帧数','Lag (frames)',2,1,1000,1),num('bandwidth','信息熵核宽度','Entropy kernel width',.15,.0001,100,.001),...radial],true),
  biasLearned:entry(['沿回放坐标做良温采样','WT sampling after replay'],
    ['从已回放的学习结果提取冻结坐标。请先独立检查留出轨迹。有限采样不能保证慢变量已充分。','Freeze a coordinate from the replay packet. Inspect holdout results first. Finite sampling may miss slow modes.'],
    [select('learned','回放坐标','Replayed coordinate',[['tica','线性 tICA','Linear tICA'],['entropy','局部信息熵均值','Mean local information entropy']]),
      ...adaptive(false,true),...md()],true)
};
