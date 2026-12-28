import {calculate,calculatorFrame,potentials,pressureFactor} from './energy-calculator.mjs';
import {optimizerSettings,relaxGeometry} from './potential-optimization.mjs';
import {fail,study} from './potential-study.mjs';
import {add,cross,dot,nearestImageSolver,norm,sub} from './periodic-distance.mjs';
import {scale,volume} from './potential-finite-t-common.mjs';

export function valuesInLine(line,count,integral=false){
  const words=line.trim().split(/[\s,]+/),v=words.map(Number);
  if(words.length!==count||words.some(x=>!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x))||
     v.some(x=>!Number.isFinite(x)||integral&&!Number.isSafeInteger(x)))
    fail('请核对每行数值的格式和个数。','Check the number and format of values per line.');
  return v;
}
export const lines=x=>x.trim()?x.trim().split(/\n+/).map(v=>v.trim()).filter(Boolean):[];
export const gcd=(a,b)=>b?gcd(b,a%b):Math.abs(a);
export function triple(x,reduce=true){
  const v=valuesInLine(x,3,true),d=v.reduce(gcd);
  if(!d||v.some(k=>Math.abs(k)>100))fail('晶面或晶向须为非零整数向量，各分量在 ±100 内。',
    'Use a nonzero Miller or direction vector with integer components within ±100.');
  return v.map(k=>k===0?0:reduce?k/d:k);
}
export const vector=(basis,components)=>basis.reduce((v,a,i)=>add(v,scale(a,components[i])),[0,0,0]);
export function reciprocal([a,b,c]){
  const d=dot(a,cross(b,c));
  return [cross(b,c),cross(c,a),cross(a,b)].map(v=>scale(v,1/d));
}
export function distance(f){
  const near=nearestImageSolver(f.cell,f.pbc);
  return (a,b)=>{
    const d=near(sub(a,b))?.length;
    if(!Number.isFinite(d))fail('晶胞或坐标不足以确定最短周期距离。','Cannot resolve a minimum-image distance in this cell.');
    return d;
  };
}

export function relaxationConfig(f,s,pressureGPa,model=s.model){
  const {steps,tolerance,maxStep,optimizer,charge,multiplicity,cellMode,stressTolerance}=s;
  return optimizerSettings(f,{model,steps,tolerance,maxStep,optimizer,charge,multiplicity,
    cellMode:pressureGPa==null?'fixed':cellMode,pressureGPa,stressTolerance});
}

export function guardBudget(work,stored,sites){
  // Include fixed costs of per-frame metadata and the text trajectory copy.
  if(!Number.isFinite(work+stored+sites)||work>2e7||stored>16000||sites>60000||sites*720+stored*6000>5e7)
    fail('预计计算量或记录过大，请减少尺寸、采样点或步数。','Reduce cell size, points or steps to fit the computation and archive limits.');
}

function sameFrame(a,b){
  const same=(x,y)=>x.length===y.length&&x.every((v,i)=>v===y[i]);
  return same(a.origin,b.origin)&&same(a.pbc,b.pbc)&&same(a.cell?.flat()??[],b.cell?.flat()??[])&&
    a.atoms.length===b.atoms.length&&a.atoms.every((v,i)=>String(v.id)===String(b.atoms[i].id)&&
      v.element===b.atoms[i].element&&same(v.position,b.atoms[i].position));
}
export function requireOrigin(frame,first){
  if(!sameFrame(frame,first))fail('首个候选与当前输入不一致，请重新选择结构。','The first candidate differs from the input. Reselect the structures.');
}
const finite=v=>Number.isFinite(v)&&Math.abs(v)<1e20;
const tripleValues=v=>Array.isArray(v)&&v.length===3&&Array.from(v).every(finite);
// A stale branch must never supply an energy for another phase, site or model.
async function checked(f,s,evaluate,signal){
  signal?.throwIfAborted?.();
  const input=calculatorFrame(f),r=await evaluate(calculatorFrame(input),s);
  signal?.throwIfAborted?.();
  if(!r?.frame||!sameFrame(input,calculatorFrame(r.frame))||
      r.modelId!==s.model||r.modelDigest!==potentials[s.model].digest)
    fail('势函数结果与请求的模型或结构不匹配。','Prediction does not match the requested model or structure.');
  if(!finite(r.energy)||!Array.isArray(r.forces)||r.forces.length!==input.atoms.length||!Array.from(r.forces).every(tripleValues)||
    r.energies!=null&&(!Array.isArray(r.energies)||r.energies.length!==input.atoms.length||!Array.from(r.energies).every(finite)))
    fail('模型返回无效的力或能量。','Invalid forces or energy returned by the model.');
  const lengths=r.forces.map(norm),maxForce=Math.max(...lengths);
  const rmsForce=Math.sqrt(lengths.reduce((t,x)=>t+x*x,0)/lengths.length);
  const stress=r.stress??null,V=input.pbc.every(Boolean)?volume(input):null;
  if(r.volume!=null&&(!V||!finite(r.volume)||Math.abs(r.volume/V-1)>1e-8)||
    stress!==null&&(!V||!Array.isArray(stress)||stress.length!==3||!Array.from(stress).every(tripleValues)||
      stress.some((row,i)=>row.some((x,j)=>Math.abs(x-stress[j][i])>1e-8))))
    fail('应力或体积与晶胞不匹配。','Stress or volume is inconsistent with the cell.');
  const pressure=stress?-pressureFactor*(stress[0][0]+stress[1][1]+stress[2][2])/3:null;
  return {...r,frame:input,volume:V,stress,pressure,maxForce,rmsForce};
}

export function context(record,options,count){
  const {signal,evaluate=calculate}=options;
  const api=study(record,{...options,evaluate:(f,s)=>checked(f,s,evaluate,signal)},Math.max(count,1));
  const notes=new Set(),warn=x=>notes.add(x);
  async function relax(f,P=null,model=record.model){
    const config=relaxationConfig(f,record,P,model);
    const raw=await relaxGeometry(f,config,{signal,evaluate:x=>api.predict(x,{model,pressureGPa:P})});
    const {points,status}=raw.summaries[0],point=points.at(-1),r=raw.series[0].at(-1);
    const stress=raw.tables.relaxation.rows.at(-1).at(-1);
    const ok=status==='converged';
    if(!ok)warn('matUnconverged');
    return {start:raw.series[0][0],r,point:{...point,targetPressure:P},status,ok,stress};
  }
  function finish(){
    signal?.throwIfAborted?.();
    // Results display notices for the selected frame. Global interpretation
    // and convergence caveats must survive a jump from any row or plot marker.
    const global=[...notes];
    for(const segment of api.run.summaries)for(const p of segment.points)
      p.warnings=p.warnings?.length?[...new Set([...p.warnings,...global])]:global;
    return api.finish();
  }
  return {api,s:record,signal,relax,warn,finish};
}
