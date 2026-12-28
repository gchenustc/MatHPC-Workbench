import {baseSettings,checkBudget,choice,freeFrame,number,fail,requireBulk,study,atomNumber} from './potential-study.mjs';
import {calculatorFrame,potentials} from './energy-calculator.mjs';
import {norm} from './periodic-distance.mjs';
import {cellVolume,coordinate,relativePosition,centeredPositions,radialCount,descriptors} from './potential-bias-cv.mjs';
import {adaptive,emptyHistory,deposit} from './potential-bias-history.mjs';
import {adaptiveRun} from './potential-bias-dynamics.mjs';
import {umbrella} from './potential-bias-umbrella.mjs';
import {biasLabels} from './potential-bias-units.mjs';
import {catalogue} from './potential-bias-fields.mjs';
import {ensembleRun} from './potential-bias-ensemble.mjs';
import {learn} from './potential-bias-learn.mjs';
export {catalogue};

function fields(v){
  if(typeof v.task!=='string'||!Object.hasOwn(catalogue,v.task))fail('请选择增强采样方法。','Choose an enhanced sampling task.');
  const fs=catalogue[v.task].fields,out={},all=Object.fromEntries(fs.map(f=>[f.key,v[f.key]??f.value]));
  const zh=biasLabels(v.task,all,a=>a),en=biasLabels(v.task,all,(_,b)=>b);
  for(const f of fs){
    if(f.when&&!f.when(all))continue;
    const x=all[f.key];
    if(f.options)choice(x,f.options.map(a=>a[0]));
    else if(typeof f.value==='number')number(x,f.min,f.max,zh[f.key]??f.label[0],en[f.key]??f.label[1],
      f.step===1&&f.key!=='temperature'&&f.key!=='hot');
    else if(typeof x!==typeof f.value||typeof x==='string'&&(x.length>2048||/[\u0000-\u0008\u000b-\u001f<>\\/:]/.test(x.replaceAll('\r\n','\n'))))
      fail('请检查采样字段。','Check sampling fields.');
    out[f.key]=typeof x==='string'?x.replaceAll('\r\n','\n'):x;
  }
  return out;
}
const finite=x=>Number.isFinite(x)&&Math.abs(x)<1e10;
const vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(finite);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function incompatible(){
  fail('请加载对应的完整结果，并确认模型、版本、边界和原子行号一致。','Load the corresponding complete result with matching model, version, boundary and atom order.');
}
function packetRows(p,s,f){
  if(!p?.rows?.length||p.models?.length!==1||p.models[0].id!==s.model||p.models[0].sha256!==potentials[s.model].digest||
    (p.settings.charge??0)!==(s.charge??0)||(p.settings.multiplicity??1)!==(s.multiplicity??1))incompatible();
  for(const {frame} of p.rows){
    if(!same(frame.pbc,f.pbc)||frame.atoms.length!==f.atoms.length||frame.atoms.some((a,i)=>
      a.element!==f.atoms[i].element||String(a.id)!==String(f.atoms[i].id)))incompatible();
  }
  return p.rows;
}
function radial(f,v){
  const {inner,outer}=v;
  if(!(inner>=0&&outer<=20&&outer-inner>=.001))fail('截止半径应大于满配位半径。','Cutoff must exceed the inner radius.');
  const species=['',...f.atoms.map(a=>a.element)];
  return {inner,outer,central:choice(v.central.trim(),species),neighbor:choice(v.neighbor.trim(),species)};
}
function references(f,v,refs){
  if(refs.length!==2||refs.some(r=>!vec(r,radialCount)))incompatible();
  const descriptor=radial(f,v);
  const separation=Math.hypot(...refs[0].map((x,i)=>x-refs[1][i]));
  if(separation<v.bandwidth*1e-6)
    fail('首末帧径向特征重合。请更换参照结果或选择其他邻域。','The endpoint radial features coincide. Change the reference result or neighborhood.');
  return refs.map(reference=>({kind:'similarity',...descriptor,reference:reference.slice(),bandwidth:v.bandwidth}));
}
function triple(x){
  const v=x.trim().split(/[,\s]+/).map(Number);
  if(!vec(v,3)||v.some(a=>Math.abs(a)>1e4))fail('每行请输入三个有限坐标分量。','Enter three finite coordinates per line.');
  return v;
}
function cvFor(f,v,key,index){
  const kind=v[key];
  if(kind==='distance'||kind==='difference'){
    const indices=v['sites'+index].trim().split(/[,\s]+/).map(x=>atomNumber(Number(x),f.atoms.length)-1);
    if(indices.length!==(kind==='distance'?2:3)||new Set(indices).size!==indices.length)
      fail('按顺序填写互不相同的原子行号。','Supply distinct atom rows in the selected order.');
    return {kind,indices};
  }
  if(kind==='coordination'||kind==='order')return {kind,...radial(f,v)};
  if(kind==='volume'){
    if(v.ensemble!=='npt')fail('体积变量需要选择等比例变胞。','Volume requires an isotropic barostat.');
    return {kind};
  }
  if(v.ensemble==='npt')fail('位点投影和路径进度需要固定晶胞。','Site projections and paths require a fixed cell.');
  const i=atomNumber(v.site,f.atoms.length)-1,ref=relativePosition(f,i);
  if(kind==='projection'){
    const u=triple(v.direction),l=norm(u);
    if(l<1e-9)fail('投影方向非零。','Provide a nonzero direction.');
    return {kind,i,ref,direction:u.map(x=>x/l)};
  }
  const nodes=v.nodes.trim().split(/\r?\n/).map(triple);
  if(nodes.length<2||nodes.length>64||nodes.every(p=>same(p,nodes[0])))
    fail('需要 2 到 64 个有变化的路径点。','Use 2–64 nonconstant path nodes.');
  return {kind,i,ref,nodes,width:v.width};
}
function readLearned(p,f,kind){
  if(p?.settings.mode!=='biasLearn')incompatible();
  const v=fields({...p.settings.controls,task:'biasLearn'});
  const cv={kind,...radial(f,v)};
  if(kind==='tica'){
    const rows=p.tables.tica_coefficients?.rows;
    if(rows?.length!==radialCount||!rows.every((r,i)=>vec(r,3)&&r[0]===i+1))incompatible();
    return {...cv,mean:rows.map(a=>a[1]),coeff:rows.map(a=>a[2])};
  }
  const refs=p.tables.entropy_reference?.rows;
  if(!refs?.length||refs.length>512||refs.some(r=>!vec(r,radialCount)))incompatible();
  return {...cv,refs,bandwidth:v.bandwidth};
}
function restore(p,s,last){
  const [index,step,random,n,z,logW]=p.tables.bias_checkpoint?.rows?.[0]??[];
  const rows=(p.tables.hills??p.tables.opes_kernels)?.rows;
  const vel=last.frame.atoms.map(a=>a.velocity);
  if(last.index!==index||last.step!==step||!Number.isSafeInteger(step)||step<1||step>1e8||!Number.isInteger(random)||
    random<0||random>0xffffffff||!rows||n!==rows.length||n>2048||n!==Math.floor(step/s.pace)||vel.some(v=>!vec(v,3))||
    last.timeFs!==step*s.dt||last.targetTemperature!==s.temperature)incompatible();
  const history=emptyHistory(),d=s.cvs.length;
  for(const [j,row] of rows.entries()){
    const x=row.slice(1,d+1);
    if(!vec(x,d)||row[0]!==s.pace*(j+1)||!same(row.slice(1+d,1+2*d),s.sigma))incompatible();
    // Deposits inherited from older segments have no frame in this
    // packet. Deposits from this segment must match its observed CVs.
    const i=row[0]-p.rows[0].step;
    if(i>0&&(!p.rows[i]||p.rows[i].step!==row[0]||
      !same(x,p.tables.bias_samples?.rows?.[i]?.slice(3,3+d))))incompatible();
    const k=deposit(history,s,x,adaptive(history,s,x).energy,row[0]);
    if(!same(row.slice(1+2*d),k.height===null?[k.logW,k.logZ]:[k.height]))incompatible();
  }
  if(history.logNorm!==z||history.logWeights!==logW)incompatible();
  return {step,random,history,velocities:vel};
}
export function settings(frame,input,extra={}){
  const f=calculatorFrame(frame),base=baseSettings(f,input),p=extra.packet,n=f.atoms.length;
  const {task}=input,v=fields(input);
  freeFrame(frame);
  if(n<2||n>256)fail('增强采样支持 2 至 256 个原子。','Enhanced sampling accepts 2–256 atoms.');
  if(catalogue[task].extra==='packet')packetRows(p,base,f);
  if(task==='biasResume'){
    if(!['biasMeta','biasOpes','biasLearned','biasReference'].includes(p.settings.mode))incompatible();
    const last=p.rows.at(-1);
    if(!same(calculatorFrame(last.frame),f))incompatible();
    const input={...p.settings.controls,model:base.model,charge:base.charge,multiplicity:base.multiplicity,
      task:p.settings.mode,steps:v.steps,burn:0};
    let s;
    if(input.task==='biasReference'){
      const params=fields(input),refs=p.settings.cvs?.map(cv=>cv.reference)??[];
      if(params.tauFs<params.dt||params.walls&&params.upper<=params.lower)incompatible();
      if(params.ensemble==='npt')requireBulk(f);
      s={...base,...params,mode:input.task,controls:params,dim:'two',sigma:[params.sigma,params.sigma2],
        cvs:references(f,params,refs)};
    }else if(input.task==='biasLearned'){
      const params=fields(input),old=p.settings.cvs?.[0];
      if(!old||typeof old.central!=='string'||typeof old.neighbor!=='string'||params.tauFs<params.dt)incompatible();
      const cv={kind:params.learned,...radial(f,old)};
      if(params.learned==='tica'){
        if(!vec(old.mean,radialCount)||!vec(old.coeff,radialCount))incompatible();
        Object.assign(cv,{mean:old.mean,coeff:old.coeff});
      }else{
        if(!old.refs?.length||old.refs.length>512||old.refs.some(r=>!vec(r,radialCount)))incompatible();
        Object.assign(cv,{refs:old.refs,bandwidth:number(old.bandwidth,.0001,100,'熵核宽度','Bandwidth')});
      }
      s={...base,...params,mode:input.task,controls:params,method:'wt',sigma:[params.sigma],cvs:[cv]};
    }else s=settings(f,input);
    s.burn=s.controls.burn=number(p.settings.burn,0,9999,'舍弃步数','Discard steps',true);
    // The immediate input to a second continuation is already displaced.
    // Preserve the original unwrapped reference and MC proposal width.
    s.cvs.forEach((cv,i)=>{
      if(cv.ref){
        const ref=p.settings.cvs?.[i]?.ref;
        if(!vec(ref,3))incompatible();
        cv.ref=ref.slice();
      }
    });
    if(s.ensemble==='npt')s.volumeWidth=number(p.settings.volumeWidth,1e-20,1e18,'体积试探','Volume trial');
    if(!same(s.cvs,p.settings.cvs)||!same(s.sigma,p.settings.sigma))incompatible();
    const state=restore(p,s,last);
    budget(s,n,state.step);
    return {...s,startStep:state.step,payload:{state}};
  }
  if(task==='biasLearn'){
    if(p.segments.length!==2||p.segments.some(seg=>seg.count<=2*v.lag+2)||p.rows.length>10000)
      fail('请先准备两条独立轨迹，各自帧数须大于两倍滞后帧数加二。','Prepare two independent trajectories with more than twice the lag plus two frames each.');
    const segments=p.segments.map(seg=>p.rows.slice(seg.start,seg.start+seg.count));
    const dt=segments[0][1].timeFs-segments[0][0].timeFs;
    if(!(dt>0)||!(segments[0][0].targetTemperature>0)||
        segments.some(rows=>rows.some((r,j)=>r.timeFs===null||Math.abs(r.timeFs-rows[0].timeFs-j*dt)>1e-7||
        r.targetTemperature!==segments[0][0].targetTemperature||!same(r.frame.cell,f.cell)))||
        !['biasTrajectories','nvt','batch'].includes(p.settings.mode))incompatible();
    if(segments[0].slice(0,segments[1].length).every((r,i)=>r.frame.atoms.every((a,j)=>
      same(a.position,segments[1][i].frame.atoms[j].position))))
      fail('训练与验证轨迹重复，请准备独立采样的两段轨迹。','Training and validation trajectories repeat. Supply two independent runs.');
    return {...base,controls:v,descriptor:radial(f,v),lag:v.lag,bandwidth:v.bandwidth,dt,payload:{packet:p}};
  }
  const s={...base,...v,controls:v};
  if(v.tauFs<v.dt)fail('控温时间不能短于步长。','Thermostat time must be at least one time step.');
  if(task==='biasExpanded')s.ensemble='npt';
  if(s.ensemble==='npt'){
    requireBulk(f);
    s.volumeWidth=cellVolume(f)*s.volumePercent/100;
  }
  if(['biasMeta','biasOpes','biasUmbrella'].includes(task)){
    s.cvs=[cvFor(f,v,'cv',1)];
    if(v.dim==='two'){
      const second=cvFor(f,v,'cv2',2);
      if(same(s.cvs[0],second)||second.kind==='distance'&&s.cvs[0].kind==='distance'&&
          second.indices.every(i=>s.cvs[0].indices.includes(i)))
        fail('两个集体变量应不同。','Choose two distinct collective variables.');
      s.cvs.push(second);
      if(task==='biasUmbrella'){
        s.windows=v.windows1*v.windows2;
        if(s.windows>32||Math.abs(v.first2-v.last2)<1e-8)
          fail('伞窗总数不能超过 32，第二轴两端须不同。','Choose up to 32 windows and distinct CV 2 endpoints.');
      }
    }
  }
  if(task==='biasBand'){
    if(!['neb','cineb','diffusion'].includes(p.settings.mode)||p.rows.length<2||p.rows.length>32||
       p.rows.some(row=>!same(row.frame.cell,f.cell)))incompatible();
    const starts=p.rows.map(r=>calculatorFrame(r.frame));
    s.cvs=[{kind:'band',width:v.width,nodes:starts.map(centeredPositions)}];
    s.windows=starts.length;s.payload={starts};
    s.first=coordinate(starts[0],s.cvs[0]).value;s.last=coordinate(starts.at(-1),s.cvs[0]).value;
  }
  if(task==='biasLearned'){
    s.cvs=[readLearned(p,f,v.learned)];s.method='wt';
  }
  if(task==='biasReference'){
    const refs=[p.rows[0],p.rows.at(-1)].map(r=>descriptors(r.frame,radial(f,v)).avg);
    s.cvs=references(f,v,refs);s.dim='two';
  }
  if(s.cvs)for(const cv of s.cvs)coordinate(f,cv);
  if(s.pace)s.sigma=s.dim==='two'?[v.sigma,v.sigma2]:[v.sigma];
  if(s.walls&&!(s.upper>s.lower))fail('上界须高于下界。','Upper wall must exceed lower wall.');
  if(s.windows&&Math.abs(s.first-s.last)<1e-8)fail('请使用不同的伞窗端点。','Specify distinct umbrella endpoints.');
  if(s.repeats&&s.repeats<40)fail('重采样至少 40 次，或设 0 关闭。','Use at least 40 bootstrap draws, or 0 to disable.');
  if(s.burn>=s.steps)fail('舍弃后至少保留一个样本。','Keep at least one sample after burn-in.');
  if(s.replicas&&(!(s.hot>s.temperature)||s.pressures&&(s.pressureGPa===s.highP||s.pressures*s.replicas>32)))
    fail('请使用递增温度和不同压力，共不超过 32 个状态。','Use increasing temperatures and distinct pressures with at most 32 states.');
  budget(s,n,0);
  return s;
}
function budget(s,n,start){
  const count=s.windows??(s.mode==='biasTrajectories'?2:s.mode==='biasExchange'?s.replicas:1);
  const frames=count*(s.steps+1)+(s.pilot?s.pressures*s.replicas*(s.pilot+1):0);
  checkBudget(n,frames);
  const work=s.method==='wham'?Math.min(s.bins**s.cvs.length,s.windows*s.steps):s.windows*s.steps;
  if(n*frames>65000||s.pace&&Math.floor((start+s.steps)/s.pace)>2048||
    s.windows&&work*s.windows**2*(1+s.repeats)>1e7)
    fail('本机采样预算不足。请减少步数、窗口、核或重采样次数。','Reduce steps, windows, kernels or bootstrap draws for the local budget.');
}
export async function run(frame,settings,options={}){
  const {payload,...s}=settings;
  const count=s.windows??(s.mode==='biasTrajectories'?2:s.mode==='biasExchange'?s.replicas:1);
  const work=count*(s.steps+1)+(s.pilot?s.pressures*s.replicas*(s.pilot+1):0);
  const api=study(s,options,work||1),warnings=new Set(),warn=x=>warnings.add(x),f=calculatorFrame(frame);
  if(s.mode==='biasLearn')await learn(api,s,payload.packet,warn,options);
  else if(s.windows)await umbrella(api,f,s,payload?.starts,warn);
  else if(s.pace)await adaptiveRun(api,f,s,payload?.state,warn);
  else await ensembleRun(api,f,s,warn);
  for(const summary of api.run.summaries)summary.points[0].warnings=[...(summary.points[0].warnings??[]),...warnings];
  return api.finish();
}
