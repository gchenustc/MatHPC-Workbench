// Fixed-cell calculations in Cartesian 3N space. Only physical predictions
// enter the trajectory. Springs, projected forces and dimer probes stay separate.
import {calculate,calculatorFrame} from './energy-calculator.mjs';
import {optimizerDirection} from './potential-optimization.mjs';
import {dot,nearestImageSolver,sub} from './periodic-distance.mjs';
import {atomNumber,baseSettings,checkBudget,choice,fail,freeFrame,linspace,number,study} from './potential-study.mjs';

export const pathTasks={
  neb:['path','弹性带路径 · NEB','Nudged elastic band · NEB',
    '按相同原子顺序选择两个端点。固定端点与晶胞，优化最小镜像插值路径。','Select two endpoints in matching site order. Relax a minimum-image band with fixed endpoints and cell.'],
  cineb:['path','攀爬图像 · CI-NEB','Climbing image · CI-NEB',
    '选择两个同序端点，最高能内部图像沿切线爬升。请另行验证鞍点阶数。','Choose two ordered endpoints. The highest interior image climbs along the tangent. Check the saddle order separately.'],
  dimer:['path','Dimer 鞍点搜索','Dimer saddle search',
    '从一个构型出发，沿指定原子方向初始化双体，搜索负曲率驻点。请另行检查虚频数。','Start from one geometry and an atom direction. Seek a stationary point of negative curvature. Check the number of imaginary modes separately.'],
  diffusion:['path','扩散路径与能垒','Diffusion barrier',
    '选择两个同序端点，沿最小镜像直线采样。能垒取未弛豫采样峰值。','Select two endpoints in matching site order. Estimate barriers from a rigid minimum-image line scan.'],
  pes1d:['path','一维势能面','1D energy scan',
    '沿笛卡尔轴平移一个原子，其他原子保持原位。','Move one atom along a Cartesian axis with all other sites fixed.'],
  pes2d:['path','二维势能面','2D energy surface',
    '沿两个不同的笛卡尔轴移动一个原子，采样刚性网格。','Sample a rigid grid by moving one atom along two distinct Cartesian axes.']
};
const axes=['x','y','z'];
const length=v=>Math.sqrt(dot(v,v));
const scale=(v,k)=>v.map(x=>x*k);
const plus=(a,b,k=1)=>a.map((x,i)=>x+k*b[i]);
const positions=f=>f.atoms.flatMap(a=>a.position);
const geometry=(f,x)=>({...f,atoms:f.atoms.map((a,i)=>({...a,position:x.slice(3*i,3*i+3)}))});
function maximum(v){
  let max=0;
  for(let i=0;i<v.length;i+=3)max=Math.max(max,Math.hypot(v[i],v[i+1],v[i+2]));
  return max;
}
function bounded(v,maxStep){
  const step=maximum(v);
  return step>maxStep?scale(v,maxStep/step):v;
}
function endpointDelta(a,b){
  const same=(v,w)=>v.every((x,i)=>Math.abs(x-w[i])<=1e-8);
  if(!a.pbc.every((x,i)=>x===b.pbc[i])||!!a.cell!==!!b.cell||!same(a.origin,b.origin)||
    a.cell&&!same(a.cell.flat(),b.cell.flat()))
    fail('两端须使用相同晶胞、原点和周期边界。','Use the same fixed cell, origin and periodic boundaries at both endpoints.');
  if(a.atoms.length!==b.atoms.length||a.atoms.some(({element,id},i)=>
    element!==b.atoms[i].element||String(id)!==String(b.atoms[i].id)))
    fail('两端原子数、ID 和元素顺序须逐行一致。','Match site count, IDs and element order row by row at both endpoints.');
  const solve=nearestImageSolver(a.cell,a.pbc);
  const delta=a.atoms.flatMap((atom,i)=>{
    const image=solve(sub(b.atoms[i].position,atom.position));
    if(!image)fail('无法确定周期最小镜像。','Cannot resolve the nearest periodic image.');
    return image.delta;
  });
  if(length(delta)<1e-7)fail('最小镜像下两端重合，请选择不同构型。','Endpoints coincide under minimum images. Choose distinct structures.');
  return delta;
}
function prepare(frame,v,frames){
  const s=baseSettings(frame,v),f=calculatorFrame(frame);
  choice(s.mode,Object.keys(pathTasks));
  const band=['neb','cineb','diffusion'].includes(s.mode);
  if(!Array.isArray(frames)||frames.length!==(band?2:1))
    fail(band?'请按起点、终点顺序选择两个结构。':'此任务需要一个结构。',
      band?'Select the initial and final structures, in that order.':'This task needs one structure.');
  freeFrame(frame);
  if(frames[0]!==frame){
    if(JSON.stringify(calculatorFrame(frames[0]))!==JSON.stringify(f))
      fail('首帧与计算起点不一致，请重新选择。','The first frame does not match the input. Reselect the structures.');
    freeFrame(frames[0]);
  }
  if(['neb','cineb','dimer'].includes(s.mode)){
    s.steps=number(v.steps??50,1,500,'最大步数','Step limit',true);
    s.tolerance=number(v.tolerance??.05,1e-5,10,'力容差','Force tolerance');
    s.maxStep=number(v.maxStep??.05,.001,.3,'最大位移','Maximum step');
  }
  let delta,retained,work;
  if(band){
    const end=calculatorFrame(frames[1]);
    freeFrame(frames[1]);
    if((frames[0].atoms[0].id==null)!==(frames[1].atoms[0].id==null))
      fail('仅一端含原子 ID，请统一两端编号。','Only one endpoint has site IDs. Match the numbering at both ends.');
    delta=endpointDelta(f,end);
    s.images=number(v.images??7,3,41,'含端点的图像数','Images including endpoints',true);
    if(s.mode!=='diffusion')s.spring=number(v.spring??1,.001,100,'弹簧常数','Spring constant');
    retained=s.images;
    work=retained+(s.steps??0)*(s.images-2);
  }else{
    s.atom=atomNumber(v.atom??1,f.atoms.length);
    s.axis=choice(v.axis??'x',axes);
    if(s.mode==='dimer'){
      s.separation=number(v.separation??.01,.001,.1,'中心至端点距离','Center-to-tip distance');
      retained=s.steps+1;
      work=retained*(3+4*rotations);
    }else{
      for(const key of s.mode==='pes1d'?['']:['','2']){
        if(key){
          s.axis2=choice(v.axis2??'y',axes);
          if(s.axis2===s.axis)fail('二维扫描须选两个不同的轴。','Select two distinct axes for a 2D scan.');
        }
        const a=s['start'+key]=number(v['start'+key]??-.5,-20,20,'起点位移','Starting displacement');
        const b=s['end'+key]=number(v['end'+key]??.5,-20,20,'终点位移','Final displacement');
        if(a===b)fail('扫描位移的起止值不能相同。','Choose distinct displacement limits.');
        s['points'+key]=number(v['points'+key]??11,2,101,'采样点数','Sample count',true);
      }
      retained=work=s.points*(s.points2??1);
    }
  }
  checkBudget(f.atoms.length,retained,work);
  // A dense grid has thousands of per-frame headers in observations, XYZ
  // and the property tables, on top of the ordinary retained-site budget.
  if(s.mode==='pes2d')checkBudget(f.atoms.length+6,retained);
  return {s,f,delta,work};
}
export function pathSettings(frame,v,frames=[frame]){
  return prepare(frame,v,frames).s;
}

async function surface(api,f,s){
  const rows=api.table('pes',['frame','x_A','y_A','energy_eV','delta_eV']);
  const xs=linspace(s.start,s.end,s.points),ys=s.axis2?linspace(s.start2,s.end2,s.points2):[null];
  const series=[],points=[],x0=positions(f),base=3*(s.atom-1);
  let min=Infinity;
  for(const y of ys)for(const x of xs){
    const coords=x0.slice(),step=series.length;
    coords[base+axes.indexOf(s.axis)]+=x;
    if(s.axis2)coords[base+axes.indexOf(s.axis2)]+=y;
    const r=await api.predict(geometry(f,coords));
    min=Math.min(min,r.energy);
    rows.push([step,x,y,r.energy]);
    series.push(r);points.push({step,image:step,reactionDistance:x});
  }
  rows.forEach(row=>row.push(row[3]-min));
  api.segment(series,points);
}

// Henkelman & Jónsson improved tangent (JCP 113, 9978, 2000).
// Equal neighbor energies, including a completely flat band, use the secant.
function tangent(left,right,em,e,ep){
  let t;
  if(em<e&&e<ep)t=right;
  else if(em>e&&e>ep)t=left;
  else if(em===ep)t=plus(left,right);
  else{
    const a=Math.abs(em-e),b=Math.abs(ep-e),ratio=Math.min(a,b)/Math.max(a,b);
    t=ep>em?plus(right,left,ratio):plus(left,right,ratio);
  }
  const n=length(t);
  if(!(n>1e-12))fail('路径切线退化，请检查端点或减小最大位移。','Degenerate band tangent. Check the endpoints or decrease the step size.');
  return scale(t,1/n);
}
function highest(series,interior){
  let peak=interior?1:0;
  for(let i=peak+1;i<series.length-Number(interior);i++)if(series[i].energy>series[peak].energy)peak=i;
  return peak;
}
async function band(api,f,s,delta){
  // Pick a continuous unwrapped branch once. Rewrapping each atom separately
  // after optimization would introduce a spurious jump in the animation.
  const x0=positions(f),last=s.images-1,rigid=s.mode==='diffusion';
  const x=Array.from({length:s.images},(_,i)=>plus(x0,delta,i/last)),series=[];
  const solver=rigid?null:optimizerDirection('fire',x0.length*(last-1));
  const residual=x.map(()=>null),distance=[0];
  let status=rigid?'completed':'step-limit',iteration=0,climb=-1;
  for(;;iteration++){
    for(let i=0;i<=last;i++){
      if(!iteration||i>0&&i<last)series[i]=await api.predict(geometry(f,x[i]));
    }
    const edges=[];
    for(let i=1;i<=last;i++){
      const edge=sub(x[i],x[i-1]),d=length(edge);
      if(!(d>1e-10))fail('相邻图像重合，请调整端点或减小位移。','Adjacent images coincide. Adjust the endpoints or reduce the step size.');
      edges.push(edge);distance[i]=distance[i-1]+d;
    }
    if(rigid)break;
    if(s.mode==='cineb'){
      const next=highest(series,true);
      if(climb!==next)solver.reset();
      climb=next;
    }
    const forces=[];
    for(let i=1;i<last;i++){
      const t=tangent(edges[i-1],edges[i],series[i-1].energy,series[i].energy,series[i+1].energy);
      const raw=series[i].forces.flat(),parallel=dot(raw,t);
      // The climbing image has no spring and reverses the physical parallel force.
      const shift=i===climb?-2*parallel:s.spring*(length(edges[i])-length(edges[i-1]))-parallel;
      const force=plus(raw,t,shift);
      forces.push(force);residual[i]=maximum(force);
    }
    if(Math.max(...residual.slice(1,last))<=s.tolerance){status='converged';break;}
    if(iteration===s.steps)break;
    const move=bounded(solver.direction(forces.flat()),s.maxStep);
    for(let i=1;i<last;i++){
      const dx=move.slice((i-1)*x0.length,i*x0.length);
      // Keep neighboring replicas from stepping across one another.
      const cap=.45*Math.min(length(edges[i-1]),length(edges[i]));
      x[i]=plus(x[i],dx,Math.min(1,cap/length(dx)));
    }
  }
  const rows=api.table('path',['frame','reaction_A','delta_eV','energy_eV','residual_eV_A','climbing']);
  const peak=highest(series,false),top=series[peak].energy,start=series[0].energy,end=series[last].energy;
  api.table('barrier',['frame','forward_eV','reverse_eV','reaction_eV','interior','converged'])
    .push([peak,top-start,top-end,end-start,+(top>Math.max(start,end)),rigid?null:+(status==='converged')]);
  const points=series.map(({energy},i)=>{
    rows.push([i,distance[i],energy-start,energy,residual[i],+(i===climb)]);
    return {step:i,image:i,reactionDistance:distance[i],iteration,residual:residual[i]};
  });
  api.segment(series,points,status);
}

// Symmetric force dimer (Henkelman & Jónsson, JCP 111, 7010, 1999).
// Use a two-dimensional Rayleigh minimization for each rotation.
const rotations=3,rotationTolerance=.01; // eV/Å²
function internal(v){
  if(v.length===3)return v;
  const sum=[0,0,0];
  v.forEach((x,i)=>sum[i%3]+=x);
  return v.map((x,i)=>x-3*sum[i%3]/v.length);
}
const unit=v=>scale(v,1/length(v));
async function rotate(api,f,x,n,h){
  async function action(axis){
    const left=await api.predict(geometry(f,plus(x,axis,-h)));
    const right=await api.predict(geometry(f,plus(x,axis,h)));
    return internal(scale(sub(left.forces.flat(),right.forces.flat()),.5/h));
  }
  for(let i=0;;i++){
    const hn=await action(n),curvature=dot(n,hn);
    const residual=plus(hn,n,-curvature),rotation=length(residual);
    if(rotation<=rotationTolerance||i===rotations)return {n,curvature,rotation};
    const q=unit(residual),c=dot(q,await action(q));
    const angle=.5*Math.atan2(-2*rotation,c-curvature);
    n=unit(internal(plus(scale(n,Math.cos(angle)),q,Math.sin(angle))));
  }
}
async function saddle(api,f,s){
  const rows=api.table('dimer',['frame','iteration','delta_eV','curvature_eV_A2','rotation_eV_A2','max_force_eV_A']);
  const series=[],points=[];
  let x=positions(f),n=x.map(()=>0),distance=0,status='step-limit';
  const solver=optimizerDirection('fire',x.length);
  n[3*(s.atom-1)+axes.indexOf(s.axis)]=1;
  // Suppress the three rigid translations in the orientation search.
  n=unit(internal(n));
  for(let step=0;step<=s.steps;step++){
    const r=await api.predict(geometry(f,x)),force=r.forces.flat(),max=maximum(force);
    const mode=await rotate(api,f,x,n,s.separation);
    n=mode.n;
    series.push(r);
    points.push({step,iteration:step,image:step,reactionDistance:distance,residual:max});
    rows.push([step,step,r.energy-series[0].energy,mode.curvature,mode.rotation,max]);
    const negative=mode.curvature< -1e-6;
    if(negative&&mode.rotation<=rotationTolerance&&max<=s.tolerance){status='converged';break;}
    if(step===s.steps)break;
    let move;
    if(!negative){
      // Escape a convex basin along the chosen orientation, including at a
      // minimum where the center force itself is zero.
      solver.reset();
      move=scale(n,s.maxStep/maximum(n));
    }else{
      move=bounded(solver.direction(plus(force,n,-2*dot(n,force))),s.maxStep);
    }
    x=plus(x,move);distance+=length(move);
  }
  const mode=api.table('dimer_mode',['frame','atom','nx','ny','nz']);
  f.atoms.forEach((_,i)=>mode.push([series.length-1,i+1,...n.slice(3*i,3*i+3)]));
  api.segment(series,points,status);
}

export async function runPath(frame,settings,options={}){
  // Recheck the actual worker inputs, including restored jobs, before allocating a band.
  const {s,f,delta,work}=prepare(frame,{...settings,task:settings.mode},options.frames??[frame]);
  async function evaluate(input,opts){
    const r=await (options.evaluate??calculate)(input,opts);
    if(!Number.isFinite(r?.energy)||!Array.isArray(r.forces)||r.forces.length!==input.atoms.length||
      r.forces.some(v=>!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite)))
      fail('模型未返回有限能量和逐原子力。','Expected finite energy and a force vector for every atom.');
    if(r.modelId!=null&&r.modelId!==s.model||options.evaluate&&r.frame!==input&&
      JSON.stringify(calculatorFrame(r.frame))!==JSON.stringify(input))
      fail('模型结果与请求的构型或势函数不匹配。','Prediction does not match the requested geometry or model.');
    return r;
  }
  const api=study(s,{...options,evaluate},work);
  if(delta)await band(api,f,s,delta);
  else if(s.mode==='dimer')await saddle(api,f,s);
  else await surface(api,f,s);
  options.signal?.throwIfAborted?.();
  return api.finish();
}
