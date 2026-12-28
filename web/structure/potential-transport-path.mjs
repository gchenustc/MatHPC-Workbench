// Generalized band with a fixed reference metric. Lattice columns h,
// atomic coordinates y = h0 s, cell coordinates w h. The generalized
// forces are h0^-T h^T F and -V (stress + p I) h^-T / w. No rotation
// removal, automatic supercell search or finite-temperature free energy.
import {calculatorFrame,pressureFactor} from './energy-calculator.mjs';
import {baseSettings,freeFrame,requireBulk,study} from './potential-study.mjs';
import {optimizerDirection} from './potential-optimization.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {add,cross,dot,imagesWithinSolver,nearestImageSolver,norm,sub} from './periodic-distance.mjs';
import {A,budget,check,controls,det,ensure,field,int,mul,opt,spec,times,zero} from './potential-transport-common.mjs';

const path={...spec('变胞相变路径','Variable-cell transition path',
  '选择两端同化学计量且晶轴已对齐的结构。按 ID 匹配，无 ID 时按原子行。联合优化参考胞内原子坐标与加权晶格。固定端点，压力正为压缩。请另验端点稳定性、映射和鞍点阶数。仅给静态焓路径。',
  'Choose two stoichiometric endpoints with axes aligned. Match IDs or, if absent, atom rows. Relax reference-cell coordinates and weighted lattice, endpoints fixed. Positive pressure compresses. Check endpoint stability, mapping and saddle order. Static enthalpy only.',
  [field('pressureGPa','外压 (GPa)','Pressure (GPa)',0,-100,1000),
    int('images','含端点图像数','Images including endpoints',7,3,41),
    int('steps','最大迭代数','Iteration limit',50,0,500),
    field('tolerance','广义力容差 (eV/Å)','Generalized tolerance (eV/Å)',.05,1e-6,10),
    {key:'climb',value:true,label:['爬升内部最高焓图像','Climb highest interior image']},
    opt('branch','端点镜像','Endpoint images',[['nearest','按起点胞最小镜像','Nearest in initial cell'],['literal','保留原展开坐标','Literal unwrapped positions']],{more:true}),
    field('cellWeight','晶格长度权重','Lattice weight',1,.01,100,{more:true}),
    field('spring','弹簧常数 (eV/Å²)','Spring (eV/Å²)',1,.001,100,{more:true}),
    field('maxStep','最大位移 (Å)','Step cap (Å)',.04,.001,.2,{more:true}),
    field('minDistance','最小间距 (Å)','Minimum separation (Å)',.6,.01,5,{more:true})],'frames'),group:'path'};
export const catalogue={variableCellPath:path};

const dual=C=>A.map(i=>mul(cross(C[(i+1)%3],C[(i+2)%3]),1/det(C)));
const len=x=>Math.sqrt(dot(x,x));
const vecs=x=>times(x.length/3,i=>x.slice(3*i,3*i+3));
const maximum=x=>Math.max(...vecs(x).map(v=>norm(v)));
const positive=c=>ensure(det(c)>1e-8,'路径晶胞须保持右手且体积为正。','Use right-handed cells of positive volume throughout the band.');
const plus=(a,b,k)=>a.map((x,i)=>x+k*b[i]);
function encode(f,g,w){
  const to=coordinateTransform(g.cell,g.origin).toFractional,ref=coordinateTransform(f.cell).toCartesian;
  return [...g.atoms.flatMap(a=>ref(to(a.position))),...mul(g.cell.flat(),w)];
}
function decode(f,z,w){
  const cell=vecs(mul(z.slice(-9),1/w));
  positive(cell);
  const to=coordinateTransform(f.cell).toFractional,ref=coordinateTransform(cell,f.origin).toCartesian;
  return {...f,cell,atoms:f.atoms.map((a,i)=>({...a,position:ref(to(z.slice(3*i,3*i+3)))}))};
}
export function generalizedForce(reference,r,w,p){
  const C=r.frame.cell,ref=dual(reference.cell),B=dual(C);
  const atomic=r.forces.flatMap(F=>A.map(d=>C.reduce((x,v,k)=>x+dot(F,v)*ref[k][d],0)));
  const lattice=B.flatMap(b=>A.map(i=>-r.volume*(dot(r.stress[i],b)+b[i]*p/pressureFactor)/w));
  return [...atomic,...lattice];
}

export function settings(frame,v,extra){
  ensure(Array.isArray(extra.frames)&&extra.frames.length===2,'请按顺序选择两个端点。','Select two endpoints in order.');
  freeFrame(frame);
  const f=calculatorFrame(frame),[first,last]=extra.frames,g=calculatorFrame(last);
  freeFrame(first);freeFrame(last);
  requireBulk(f);requireBulk(g);positive(f.cell);positive(g.cell);
  const s={...baseSettings(f,v),...controls(path,v)};
  ensure(JSON.stringify(f)===JSON.stringify(calculatorFrame(first))&&f.atoms.length===g.atoms.length&&
    (first.atoms[0].id==null)===(last.atoms[0].id==null),'请确认起点、原子数和编号规则一致。','Check the initial geometry, count and ID convention.');
  budget(f.atoms.length**2*s.images*(s.steps+1)<6000000);
  const byId=new Map(g.atoms.map((a,i)=>[String(a.id),i])),map=f.atoms.map(a=>byId.get(String(a.id)));
  const atoms=f.atoms.map((a,i)=>{
    const b=g.atoms[map[i]];
    ensure(b?.element===a.element,'端点编号与元素不一致。','Endpoint IDs and elements do not match.');
    return b;
  });
  const start=encode(f,f,s.cellWeight),target=encode(f,{...g,atoms},s.cellWeight);
  const nearest=nearestImageSolver(f.cell,f.pbc);
  const shifts=f.atoms.map((_,i)=>{
    if(s.branch==='literal')return zero();
    const a=start.slice(3*i,3*i+3),image=nearest(sub(target.slice(3*i,3*i+3),a));
    ensure(image);
    target.splice(3*i,3,...add(a,image.delta));return image.shift;
  });
  ensure(len(sub(start,target))>1e-6,'两端在选定映射下重合。','Endpoints coincide under this mapping.');
  return {...s,payload:{start,target,map,shifts}};
}

// Bound the minimum pair separation over every point of each interpolation
// interval and every image. Bisect when the midpoint bound is inconclusive.
function certify(f,s,a,b,work,level=0){
  budget((work.pairs+=f.atoms.length**2)<30000000);
  const z=mul(add(a,b),.5),mid=decode(f,z,s.cellWeight),C=mid.cell,B=dual(C);
  const change=vecs(mul(sub(b.slice(-9),a.slice(-9)),.5/s.cellWeight));
  const eps=len(A.flatMap(i=>A.map(j=>change.reduce((x,v,k)=>x+v[i]*B[k][j],0))));
  let good=eps<.95;
  if(good){
    const d=s.minDistance/(1-eps);
    const search=imagesWithinSolver(C,f.pbc),nearest=nearestImageSolver(C,f.pbc);
    search(zero(),d,img=>{if(img.shift.some(Boolean))good=false;},()=>budget(++work.images<2000000));
    const ref=coordinateTransform(f.cell),cart=coordinateTransform(C);
    const dy=vecs(mul(sub(b.slice(0,-9),a.slice(0,-9)),.5)).map(v=>cart.toCartesian(ref.toFractional(v)));
    for(let i=0;i<mid.atoms.length&&good;i++)for(let j=0;j<i;j++){
      const img=nearest(sub(mid.atoms[i].position,mid.atoms[j].position));
      ensure(img);
      if(img.length<=d+norm(sub(dy[i],dy[j]))){good=false;break;}
    }
  }
  if(good)return;
  ensure(level<10,'路径过近或晶胞接近奇异，请检查原子对应、晶轴和步长。',
    'Insufficient separation or near-singular cell. Check site mapping, axes and step size.');
  certify(f,s,a,z,work,level+1);certify(f,s,z,b,work,level+1);
}
export function bandTangent(left,right,l,x,r){
  const a=Math.abs(l-x),b=Math.abs(r-x),ratio=Math.min(a,b)/Math.max(a,b);
  const t=l<x&&x<r?right:l>x&&x>r?left:l===r?add(left,right):r>l?plus(right,left,ratio):plus(left,right,ratio);
  ensure(len(t)>1e-10,'路径切线退化，请减小位移。','Degenerate tangent. Reduce step cap.');
  return mul(t,1/len(t));
}
export async function run(raw,s,options){
  const {payload:{start,target,map,shifts},...cfg}=s,f=calculatorFrame(raw);
  const api=study(cfg,options,s.images+(s.images-2)*s.steps),last=s.images-1;
  const mapping=api.table('cell_mapping',['atom','endpoint_atom','ia','ib','ic']);
  map.forEach((j,i)=>mapping.push([i+1,j+1,...shifts[i]]));
  const log=api.table('cell_optimization',['iteration','max_force_eV_A','peak_H_eV','climbing_image']);
  const band=times(s.images,i=>plus(start,sub(target,start),i/last)),H=[],r=[],F=[],distance=[0],res=band.map(()=>null);
  const solver=optimizerDirection('fire',start.length*(last-1)),work={pairs:0,images:0};
  let peak=0,climb=-1,count=0,converged=false;
  for(;;count++){
    check(options);
    const edges=times(last,i=>{
      certify(f,s,band[i],band[i+1],work);
      const edge=sub(band[i+1],band[i]);
      ensure(len(edge)>1e-10,'相邻图像重合。','Coincident adjacent images.');
      distance[i+1]=distance[i]+len(edge);
      return edge;
    });
    for(let i=0;i<=last;i++)if(!count||i&&i!==last){
      const g=decode(f,band[i],s.cellWeight),q=await api.predict(g);
      ensure(Number.isFinite(q.energy)&&q.stress?.length===3&&q.stress.every(row=>row.length===3&&row.every(Number.isFinite))
        &&Math.abs(q.volume/det(g.cell)-1)<1e-8,'模型须返回完整应力、能量和体积。','The model must provide full stress, energy and volume.');
      r[i]={...q,frame:g};H[i]=q.energy+q.volume*s.pressureGPa/pressureFactor;
      F[i]=generalizedForce(f,r[i],s.cellWeight,s.pressureGPa);
    }
    peak=H.indexOf(Math.max(...H));
    const next=s.climb?1+H.slice(1,last).indexOf(Math.max(...H.slice(1,last))):-1;
    if(climb!==next)solver.reset();
    climb=next;
    const forces=times(last-1,k=>{
      const i=k+1,t=bandTangent(edges[k],edges[i],H[k],H[i],H[i+1]),p=dot(F[i],t);
      const force=plus(F[i],t,i===climb?-2*p:s.spring*(len(edges[i])-len(edges[k]))-p);
      res[i]=maximum(force);return force;
    });
    const max=Math.max(...res.slice(1,last));
    log.push([count,max,H[peak],climb<0?null:climb]);
    converged=max<=s.tolerance;
    if(converged||count===s.steps)break;
    const step=Array.from(solver.direction(forces.flat())),factor=Math.min(1,s.maxStep/maximum(step));
    for(let i=1;i<last;i++){
      const dx=step.slice((i-1)*start.length,i*start.length);
      band[i]=plus(band[i],dx,Math.min(factor,.45*Math.min(len(edges[i-1]),len(edges[i]))/(len(dx)||1)));
    }
  }
  const curve=api.table('cell_band',['frame','distance_A','volume_A3','energy_eV','enthalpy_eV','delta_eV','generalized_force_eV_A','residual_eV_A','climbing']);
  const points=r.map((q,i)=>{
    curve.push([i,distance[i],q.volume,q.energy,H[i],H[i]-H[0],maximum(F[i]),res[i],Number(i===climb)]);
    return {step:i,image:i,iteration:count,residual:res[i],reactionDistance:distance[i],enthalpy:H[i]};
  });
  const endpoints=maximum(F[0])<=s.tolerance&&maximum(F[last])<=s.tolerance;
  api.table('cell_barrier',['frame','sampled_forward_eV','sampled_reverse_eV','reaction_eV','interior','band_converged','endpoints_stationary'])
    .push([peak,H[peak]-H[0],H[peak]-H[last],H[last]-H[0],Number(peak>0&&peak<last),Number(converged),Number(endpoints)]);
  api.segment(r,points,converged?'converged':'step-limit');
  return api.finish();
}
