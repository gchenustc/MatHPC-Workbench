import {baseSettings,choice,fail,freeFrame,number,requireBulk} from './potential-study.mjs';
import {calculatorFrame,potentials} from './energy-calculator.mjs';
import {cross,dot,norm} from './periodic-distance.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {centerVelocity,KB} from './potential-ensemble-bath.mjs';
import {velocityFrame} from './potential-velocity.mjs';

const changed=v=>v.start!=='resume';
const fresh=v=>!v.start||v.start==='fresh';
const bath=v=>changed(v)&&['npt','nvt'].includes(v.ensemble);
const npt=v=>changed(v)&&v.ensemble==='npt';
const sigma=v=>npt(v)&&v.barostat==='stress';
const chain=v=>bath(v)&&v.thermostat==='nhc';
const pressure=v=>npt(v)||changed(v)&&v.ensemble==='nph';
const tensor=['XX','YY','ZZ','YZ','XZ','XY'];
const thermostatOptions=[
  ['langevin','Langevin · BAOAB','Langevin · BAOAB'],
  ['csvr','CSVR · 随机速度重标定','CSVR · stochastic velocity rescaling'],
  ['nhc','Nosé–Hoover 链','Nosé–Hoover chain']
];
const barostatOptions=[
  ['mc','MC · 等比体积试探','MC · isotropic volume'],
  ['scr','SCR · 等比变胞','SCR · isotropic'],
  ['semi','SCR · 面内与法向独立','SCR · independent plane and normal'],
  ['plane','SCR · 仅面内，固定 c','SCR · in-plane, fixed c'],
  ['normal','SCR · 仅法向，固定 a 和 b','SCR · normal, fixed a and b'],
  ['flex','SCR · 柔性全胞','SCR · flexible cell'],
  ['stress','SCR · NσT 参考应力','SCR · NσT reference stress']
];
const startOptions=[
  ['fresh','新建 Maxwell 速度','Draw Maxwell velocities'],
  ['velocities','采用结构速度 (Å/fs)','Use structure velocities (Å/fs)'],
  ['previous','接上份结果末帧，另设系综','Previous final frame, new controls'],
  ['resume','精确续算上份系综结果','Resume the previous ensemble exactly']
];

export const catalogue={ensembleRun:{
  group:'dynamics',extra:'packet',
  title:['系综采样','Ensemble sampling'],
  hint:['逐步统计生产段，按间隔保留轨迹。压控要求三轴周期。用多个初态和步长检查平衡与守恒。短轨迹不能确定相变。',
    'Production statistics use every step. Only selected frames are saved. Pressure control needs full periodicity. Check equilibration and conservation across seeds and time steps. Short runs cannot establish a transition.'],
  fields:[
    {key:'start',label:['起点','Start'],value:'fresh',options:startOptions,
      help:['续算沿用同一模型、热浴、活塞和随机数状态。换系综只接续末帧坐标与速度。两者都使用上份结果的结构。',
        'Resume keeps the same model, bath, piston and random stream. New controls retain only final coordinates and velocities. Both take the structure from the previous result.']},
    {key:'removeDrift',label:['移除质心平动','Remove center-of-mass drift'],value:false,when:v=>v.start==='velocities'||v.start==='previous',
      help:['仅减去质量加权平均速度，不按温度重标定。','Subtract mass-weighted mean velocity without rescaling.']},
    {key:'ensemble',label:['系综','Ensemble'],value:'nvt',when:changed,
      options:[['nve','NVE · 定容无热浴','NVE · fixed volume, no bath'],['nvt','NVT · 定容控温','NVT · fixed volume'],
        ['npt','NPT / NσT · 变胞控温','NPT / NσT · variable cell'],['nph','NPH · MTK 等比活塞','NPH · isotropic MTK piston']]},
    {key:'thermostat',label:['温控','Thermostat'],value:'langevin',when:bath,options:thermostatOptions,
      help:['全局控温可能保留不易混合的模式。速度相关函数宜用 NVE 对照。','Global thermostats can leave modes poorly mixed. Compare velocity correlations against NVE.']},
    {key:'barostat',label:['压控','Barostat'],value:'mc',when:npt,options:barostatOptions,
      help:['MC 与 SCR 均固定分数质心，采用 N−1 个平动单元。SCR 含有限步接受校正。面内为 a、b，要求 c 垂直。全胞适合稳定固体，允许晶胞转动。随机变胞不代表真实应变速率。',
        'MC and SCR fix the reduced center of mass and count N−1 translational units. SCR includes a finite-step acceptance test. Constrained modes require c normal to a,b. A flexible cell may rotate and needs a stable solid. Cell jumps are not strain rates.']},
    {key:'temperature',label:['热浴温度 (K)','Bath temperature (K)'],value:300,min:.001,max:5000,when:bath},
    {key:'initialK',label:['初速温度 (K)','Initial T (K)'],value:300,min:0,max:5000,when:fresh,
      help:['仅在起步时生成速度。后续控温由热浴目标决定。','Only draws velocities at startup. The thermostat uses the bath target.']},
    {key:'pressureGPa',label:['外压 (GPa，压缩为正)','Pressure (GPa, compression +)'],value:0,min:-1000,max:1000,when:v=>pressure(v)&&!sigma(v)},
    ...tensor.map(suffix=>({key:'sigma'+suffix,label:['参考 σ'+suffix.toLowerCase()+' (GPa，拉伸为正)','Reference σ'+suffix.toLowerCase()+' (GPa, tension +)'],
      value:0,min:-1000,max:1000,when:sigma,
      ...(suffix==='XX'?{help:['输入初始笛卡尔系中的应力。平均压力恒定，偏应力对 Green 应变做功。变形后实际外应力会改变。',
        'Enter stress in the initial Cartesian frame. Mean reference pressure stays fixed. Deviatoric work couples to Green strain, so the applied stress changes with deformation.']}:{} )})),
    {key:'steps',label:['本次总步数','Steps this run'],value:200,min:1,max:100000,step:1},
    {key:'dt',label:['步长 (fs)','Step (fs)'],value:.5,min:.001,max:2,when:changed},
    {key:'equilibration',label:['平衡步数','Equilibration steps'],value:0,min:0,max:100000,step:1,when:changed,
      help:['平衡步计入总步数，统计从下一步开始。','Equilibration is part of the run. Statistics start on the next step.']},
    {key:'saveEvery',label:['每隔几步存帧','Frame interval (steps)'],value:10,min:1,max:100000,step:1,
      help:['总会保留首末帧和平衡段末帧。导出结果后可从末帧续算。','Always save the endpoints and the end of equilibration. Export a result to resume at its final frame.']},
    {key:'tauFs',label:['温浴时间 τT (fs)','Thermostat τT (fs)'],value:100,min:.001,max:100000,when:bath,more:true,
      help:['Langevin 用作阻尼时间，CSVR 用作动能松弛时间，Nosé–Hoover 链据此设置惯性。至少为一个积分步长。',
        'Langevin uses a damping time, CSVR a kinetic-energy relaxation time and Nosé–Hoover chains an inertia scale. Use at least one time step.']},
    {key:'tauPFs',label:['压浴时间 τP (fs)','Barostat τP (fs)'],value:1000,min:.001,max:1e7,when:v=>pressure(v)&&(v.ensemble==='nph'||v.barostat!=='mc'),more:true,
      help:['SCR 中要与压缩率一起设置，不能小于调压间隔乘以步长。NPH 用于设置活塞惯量，MC 只设试探幅度和间隔。',
        'For SCR set this with compressibility. Use at least the interval times the step. NPH uses it for piston inertia. MC uses a trial size and interval instead.']},
    {key:'chainLength',label:['热浴链长度','Chain length'],value:3,min:1,max:8,step:1,when:chain,more:true},
    {key:'subcycles',label:['链子步数','Chain substeps'],value:4,min:1,max:32,step:1,when:chain,more:true},
    {key:'barostatInterval',label:['调压间隔 (步)','Barostat interval (steps)'],value:5,min:1,max:100000,step:1,when:npt,more:true},
    {key:'volumeStep',label:['体积试探半宽 (初始体积 %)','Proposal half-width (% of initial volume)'],value:1,min:.001,max:5,when:v=>npt(v)&&v.barostat==='mc',more:true},
    {key:'compressibility',label:['压缩率估值 (1/GPa)','Compressibility estimate (1/GPa)'],value:.01,min:1e-7,max:10,when:v=>npt(v)&&v.barostat!=='mc',more:true,
      help:['可填正体积模量的倒数。该值仅调节松弛速度，默认值是示例。','Use the reciprocal of a positive bulk modulus. This tunes the relaxation speed. The default is an example.']},
    {key:'pistonK',label:['活塞质量参考温度 (K)','Piston mass reference (K)'],value:300,min:.001,max:5000,when:v=>changed(v)&&v.ensemble==='nph',more:true,
      help:['只设置惯量，不接热浴。检查物理焓加活塞动能的漂移。','Sets only the inertia. No thermostat. Monitor the drift of physical enthalpy plus piston kinetic energy.']},
    {key:'seed',label:['随机种子','Random seed'],value:1,min:0,max:4294967295,step:1,when:v=>fresh(v)||bath(v),more:true}
  ]
}};

const finite=x=>Number.isFinite(x)&&Math.abs(x)<1e45;
export const vector=v=>Array.isArray(v)&&v.length===3&&[0,1,2].every(i=>finite(v[i]));
export function expectCheckpoint(ok){
  if(!ok)fail('断点、模型版本或参数与末帧不符。请使用完整的原始系综结果。','Checkpoint, model version or controls do not match the last frame. Choose the complete original ensemble result.');
}
export function withVelocities(raw){
  if(raw.velocityUnit||raw.lammps||raw.cp2kVelocityUnit||raw.unreadVelocity)raw=velocityFrame(raw);
  const f=calculatorFrame(raw);
  for(let i=0;i<f.atoms.length;i++){
    const v=raw.atoms[i].velocity;
    if(!vector(v)||norm(v)>10)fail('每个原子都需有有效的 Å/fs 速度。','All atoms need valid velocities in Å/fs.');
    f.atoms[i].velocity=v.slice();
  }
  return f;
}
export function masses(f){
  const m=f.atoms.map(a=>atomicWeight.get(a.element));
  if(m.some(x=>!Number.isFinite(x)||x<=0))fail('缺少原子质量。','Missing atomic mass.');
  return m;
}

function controls(f,v){
  const s=baseSettings(f,{...v,task:'ensembleRun'});
  const ensemble=choice(v.ensemble??'nvt',['nvt','nve','npt','nph']);
  s.ensemble=ensemble;
  s.dof=3*(f.atoms.length-1);
  if(!s.dof)fail('去除质心运动至少需要两个原子。','At least two atoms are needed to remove center-of-mass motion.');
  s.dt=number(v.dt??.5,.001,2,'时间步长','Time step');
  s.seed=number(v.seed??1,0,4294967295,'随机种子','Seed',true);
  s.equilibration=number(v.equilibration??0,0,100000,'平衡步数','Equilibration steps',true);
  if(ensemble==='nvt'||ensemble==='npt'){
    s.temperature=number(v.temperature??300,.001,5000,'热浴温度','Bath temperature');
    // Keep the old checkpoint shape when both temperatures coincide.
    if((fresh(v)||v.start==='resume')&&v.initialK!==undefined&&v.initialK!==s.temperature)
      s.initialK=number(v.initialK,0,5000,'初速温度','Initial velocity temperature');
    s.thermostat=choice(v.thermostat??'langevin',thermostatOptions.map(x=>x[0]));
    s.tauFs=number(v.tauFs??100,s.dt,1e5,'控温时间','Thermostat time');
    if(s.thermostat==='nhc'){
      s.chainLength=number(v.chainLength??3,1,8,'链长度','Chain length',true);
      s.subcycles=number(v.subcycles??4,1,32,'链子步数','Chain substeps',true);
    }
  }else s.temperature=number(v.initialK??v.temperature??300,0,5000,'初温','Initial temperature');
  if(ensemble==='npt'||ensemble==='nph'){
    requireBulk(f);
    if(ensemble==='npt'){
      s.barostat=choice(v.barostat??'mc',barostatOptions.map(x=>x[0]));
      s.barostatInterval=number(v.barostatInterval??5,1,100000,'调压间隔','Barostat interval',true);
      if(['semi','plane','normal'].includes(s.barostat)){
        const [a,b,c]=f.cell;
        if(Math.abs(dot(c,cross(a,b)))/(norm(c)*norm(cross(a,b)))<1-1e-13)
          fail('受限压控要求 c 垂直于 a、b 平面，可改用全胞。','Constrained pressure control requires c normal to the a,b plane. Consider a flexible cell.');
      }
    }
    if(s.barostat==='stress'){
      for(const suffix of tensor){
        const key='sigma'+suffix;
        s[key]=number(v[key]??0,-1000,1000,'参考应力','Reference stress');
      }
      s.referencePressureGPa=-(s.sigmaXX+s.sigmaYY+s.sigmaZZ)/3;
    }else s.pressureGPa=number(v.pressureGPa??0,-1000,1000,'外压','Pressure');
    if(s.barostat==='mc')s.volumeStep=number(v.volumeStep??1,.001,5,'体积试探半宽','Volume half-width');
    else{
      s.tauPFs=number(v.tauPFs??1000,s.dt*(s.barostatInterval??1),1e7,'压控时间','Barostat time');
      if(ensemble==='nph'){
        s.pistonK=number(v.pistonK??300,.001,5000,'活塞质量参考温度','Piston mass reference');
        s.pistonMass=(s.dof+3)*KB*s.pistonK*s.tauPFs**2;
      }else s.compressibility=number(v.compressibility??.01,1e-7,10,'压缩率','Compressibility');
    }
  }
  return s;
}

// The ensemble integrator consumes corrected values directly. Share this
// projection with queue validation so a preprocessed payload is checked once
// against the original frame, without changing the original or the checkpoint.
export function ensembleVelocityFrame(raw,removeDrift){
  const f=withVelocities(raw);
  const drift=centerVelocity(f.atoms.map(a=>a.velocity),masses(f));
  if(removeDrift)for(const a of f.atoms)a.velocity=a.velocity.map((x,j)=>x-drift[j]);
  else if(norm(drift)>1e-9)
    fail('初态有质心平动。请勾选移除质心平动或新建速度。','The input has center-of-mass motion. Select Remove center-of-mass drift or draw new velocities.');
  return f;
}

// The checkpoint belongs to the last saved step, not the first step of
// this segment. Validate the recorded clock before advertising a restart or
// launching a worker. The integrator still verifies the full state checksum.
export function matchesEnsembleTimeline(packet){
  const {settings:s,rows,segments}=packet??{},c=s?.checkpoint;
  if(s?.mode!=='ensembleRun'||c?.version!==1||typeof c.checksum!=='string'||!/^[a-f0-9]{64}$/.test(c.checksum)||
      !Number.isSafeInteger(c.step)||!Number.isSafeInteger(s.steps)||s.steps<1||
      !Number.isFinite(s.dt)||s.dt<=0||!Array.isArray(rows)||rows.length<2||
      segments?.length!==1||segments[0].start!==0||segments[0].count!==rows.length)return false;
  const from=c.step-s.steps,trace=packet.tables?.ensemble_trace?.rows;
  if((s.start==='resume'?from<=0:from!==0)||rows[0].step!==from||rows.at(-1).step!==c.step||
      trace&&trace.length!==rows.length)return false;
  return rows.every(({step,timeFs,modelId},i)=>Number.isSafeInteger(step)&&(!i||step>rows[i-1].step)&&
    modelId===s.model&&Number.isFinite(timeFs)&&timeFs===step*s.dt&&
    (!trace||trace[i]?.[0]===i&&trace[i][1]===step&&trace[i][2]===timeFs));
}

function previousFrame(packet,v,resume){
  const row=packet?.rows?.at?.(-1),model=potentials[v.model];
  if(!row?.frame||!Number.isFinite(row.timeFs))fail('请先打开带速度的动力学结果。','Open a dynamics result containing velocities first.');
  const record=packet.models?.find?.(m=>m.id===row.modelId);
  expectCheckpoint(model&&row.modelId===v.model&&record?.sha256===model.digest&&record.version===model.version&&record.tag===model.tag);
  if(resume&&!matchesEnsembleTimeline(packet))
    fail('断点与轨迹的步号或时间不一致。请重选完整的系综结果，或选「接上份结果末帧，另设系综」重新起步。',
      'The checkpoint does not match the trajectory clock. Choose a complete ensemble result or select “Previous final frame, new controls” to start a new run.');
  return row.frame;
}

export function settings(frame,v,extra={},streamOnly=false){
  const start=choice(v.start??'fresh',startOptions.map(x=>x[0])),resume=start==='resume';
  const raw=resume||start==='previous'?previousFrame(extra.packet,v,resume):frame;
  freeFrame(raw);
  const removeDrift=['velocities','previous'].includes(start)&&v.removeDrift===true;
  // An integrator may amplify tiny allowed residual drift. Resume restores
  // the exact velocities covered by the checkpoint checksum, without a new
  // center-of-mass test or projection. New starts keep the import checks.
  const f=start==='fresh'?calculatorFrame(raw):resume?withVelocities(raw):ensembleVelocityFrame(raw,removeDrift);
  const s=controls(f,resume?extra.packet.settings:v);
  const steps=number(v.steps??200,1,100000,'本次总步数','Run length',true);
  const saveEvery=number(v.saveEvery??10,1,100000,'存帧间隔','Frame interval',true);
  if(resume){
    for(const [k,x] of Object.entries(s)){
      expectCheckpoint(extra.packet.settings[k]===x);
      if(k!=='mode'&&Object.hasOwn(v,k)&&v[k]!==undefined)expectCheckpoint(v[k]===x);
    }
  }else if(s.equilibration>steps)fail('平衡步不能超过总步数。','Equilibration cannot exceed the run length.');
  if(start!=='fresh')s.payload={frame:f};
  // An imported run includes this initial decision in its checkpoint digest.
  // Inherit the flag on resume without subtracting the drift a second time.
  if(removeDrift||(resume&&extra.packet.settings.removeDrift===true))s.removeDrift=true;
  if(resume)s.payload.checkpoint=structuredClone(extra.packet.settings.checkpoint);
  const n=f.atoms.length,offset=s.payload?.checkpoint?.step??0;
  expectCheckpoint(Number.isSafeInteger(offset)&&offset>=0&&offset<=1e10);
  const stored=2+Math.floor((offset+steps-1)/saveEvery)-Math.floor(offset/saveEvery)
    +Number(s.equilibration>offset&&s.equilibration<offset+steps&&s.equilibration%saveEvery!==0);
  // Includes the duplicate trajectory in XYZ and DAT, plus initial and final
  // geometries. Leave room for site moments and the result manifest.
  if(!streamOnly&&(stored>20000||n*stored>150000||stored*(700*n+6400)+1200*n>60*1024*1024))
    fail('轨迹过大。请增大存帧间隔或分段续算。','Trajectory too large. Increase the frame interval or split into restarts.');
  if(n*steps>20000000)fail('单段计算量过大，请分段续算。','Too much work for one segment. Split the run into restarts.');
  return {...s,start,steps,saveEvery};
}
