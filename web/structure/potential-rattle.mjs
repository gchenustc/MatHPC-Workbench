// Fixed-cell constrained velocity Verlet with a mass-metric RATTLE solve.
// In NVT, stochastic velocity half-steps bracket the reversible Verlet map.
import {atomicWeight} from './atomic-weights.mjs';
import {calculatorFrame} from './energy-calculator.mjs';
import {checkEvolutionFrame,inputVelocities,targetAt} from './energy-evolution.mjs';
import {dot} from './periodic-distance.mjs';
import {geometrySpace,readConstraints} from './potential-constraints.mjs';
import {ruleTables} from './potential-rules.mjs';
import {fail,rand,study} from './potential-study.mjs';

const KB=8.617333262145e-5,accel=.009648533212331001;
const scale=(a,t)=>a.map(x=>x*t);
const axpy=(v,k,row)=>{if(k)for(let i=0;i<v.length;i++)v[i]+=k*row[i];};
const invalid=()=>fail('约束迭代失败或自由度改变，请检查几何并减小步长。','The constrained step failed or the constraint rank changed. Check geometry and reduce the time step.');
function freeTranslation(s){
  return !s.frozen.length&&(s.rules??[]).every(r=>['distance','angle','torsion','groupGap','rigid'].includes(r.kind)||
    r.kind==='combo'&&!/(?:com[xyz]|[pxyzh])\s*\(/.test(r.formula));
}
function metricFor(f){
  const m=f.atoms.flatMap(a=>Array(3).fill(atomicWeight.get(a.element)));
  if(!m.every(x=>x>0&&Number.isFinite(x)))fail('受约束动力学需要已知的原子质量。','Constrained dynamics requires known masses.');
  const root=m.map(Math.sqrt);
  const mw=v=>v.map((x,i)=>x*root[i]),unweight=v=>v.map((x,i)=>x/root[i]);
  function tangentBasis(proj,com){
    const basis=[];
    function add(v){
      for(let k=0;k<2;k++)for(const q of basis)axpy(v,-dot(v,q),q);
      const len=Math.sqrt(dot(v,v));
      if(!(len>1e-9))invalid();
      basis.push(scale(v,1/len));
    }
    for(const row of proj.orth)add(unweight(row));
    if(com)for(let k=0;k<3;k++)add(root.map((w,i)=>i%3===k?w:0));
    return basis;
  }
  function projectVelocity(v,basis){
    const y=mw(v);
    for(const b of basis)axpy(y,-dot(y,b),b);
    return unweight(y);
  }
  return {m,root,unweight,tangentBasis,projectVelocity};
}

function importedTangent(input,s,basis,metric){
  const v=inputVelocities(input,s,s.removeTranslation).velocities.flat();
  const tangent=metric.projectVelocity(v,basis);
  if(tangent.some((x,i)=>Math.abs(x-v[i])>1e-9))
    fail('初速度违反固定原子或几何约束，请调整速度或改为按温度生成。',
      'Initial velocities violate a fixed atom or geometric constraint. Adjust them or initialize by temperature.');
  return v;
}
export function constrainedSettings(input,settings,v){
  const locks=readConstraints(input,v),f=calculatorFrame(input);
  if(!locks.frozen.length&&!locks.locks.length&&(!v.rules||Array.isArray(v.rules)&&!v.rules.length)){
    checkEvolutionFrame(input,settings);
    if(settings.start==='velocities')inputVelocities(input,settings);
    return settings;
  }
  if(!['nve','nvt'].includes(settings.mode))
    fail('当前约束仅支持固定晶胞 NVE 或 NVT。请切换系综或去掉约束。','Choose fixed-cell NVE or NVT, or remove the constraints.');
  checkEvolutionFrame(f,settings);
  const s={...settings,...locks,cellMode:'fixed',integrator:'rattle'};
  const space=geometrySpace(f,{...s,rules:v.rules}),a=space.satisfy(f,1e-11);
  if(space.rules.count*(s.steps+1)>200000)fail('请减少约束或步数。','Use fewer rules or steps.');
  s.rules=space.rules.rules;
  if(space.rules.symmetryCount)s.symmetryOperations=space.rules.symmetryCount;
  s.removeTranslation=freeTranslation(s);
  const basis=metricFor(f).tangentBasis(space.project(a),s.removeTranslation);
  if(s.start==='velocities')importedTangent(input,s,basis,metricFor(f));
  s.degreesOfFreedom=space.size-basis.length;
  if(s.degreesOfFreedom<1)fail('已无可运动的自由度。请解除部分约束。','No moving degrees of freedom remain. Release some constraints.');
  return s;
}

function solve(rows){
  const n=rows.length,answer=new Float64Array(n);
  for(let i=0;i<n;i++){
    let pivot=i;
    for(let j=i+1;j<n;j++)if(Math.abs(rows[j][i])>Math.abs(rows[pivot][i]))pivot=j;
    [rows[i],rows[pivot]]=[rows[pivot],rows[i]];
    const a=rows[i];
    if(!(Math.abs(a[i])>1e-10))invalid();
    for(let j=i+1;j<n;j++){
      const b=rows[j],coef=b[i]/a[i];
      if(coef)for(let k=i+1;k<=n;k++)b[k]-=coef*a[k];
    }
  }
  for(let i=n-1;i>=0;i--){
    let x=rows[i][n];
    for(let j=i+1;j<n;j++)x-=rows[i][j]*answer[j];
    answer[i]=x/rows[i][i];
  }
  return answer;
}
// RATTLE position impulses are normal at the *old* coordinates. Solving
// the closest-point projection at the new point instead breaks reversibility.
function drift(space,f,old,basis,metric,velocity,dt){
  const delta=scale(velocity,dt),normals=basis.slice(0,old.orth.length).map(metric.unweight);
  for(let it=0;it<32;it++){
    const next=space.move(f,delta),projection=space.project(next);
    if(projection.orth.length!==normals.length)invalid();
    if(projection.maxError<1e-11)return {next,projection,v:scale(delta,1/dt),it};
    const m=projection.orth.map(row=>[...normals.map(n=>dot(row,n)),dot(row,projection.correction)]);
    const increment=solve(m);
    for(let j=0;j<normals.length;j++)axpy(delta,increment[j],normals[j]);
  }
  invalid();
}
export async function runConstrained(input,s,options={}){
  const frame=calculatorFrame(input),random=rand(s.seed),space=geometrySpace(frame,s),metric=metricFor(frame);
  const {payload,...settings}=s;
  const {projectVelocity,tangentBasis,m,root}=metric,api=study(settings,options,s.steps+1),series=[],points=[];
  const dof=s.degreesOfFreedom,dt=s.dt;
  const rows=api.table('rattle',['frame','dof','iterations','position_correction_A','normal_speed_A_fs',
    'restraint_eV','extended_total_eV','extended_change_eV']);
  const normal=()=>Math.sqrt(-2*Math.log(1-random()))*Math.cos(2*Math.PI*random());
  const kinetic=v=>.5*v.reduce((a,x,i)=>a+x*x*m[i],0)/accel;
  const kick=(v,r,projection)=>{
    const force=r.forces.flat();
    if(force.length!==v.length||!force.every(Number.isFinite)||!Number.isFinite(r.energy))invalid();
    return v.map((x,i)=>x+dt*.5*accel*(force[i]+projection.restoring[i])/m[i]);
  };
  const bath=(v,basis,target)=>{
    if(s.mode!=='nvt')return v;
    const damp=Math.exp(-.5*dt/s.tauFs),noise=Math.sqrt(accel*KB*target)*Math.sqrt(-Math.expm1(-dt/s.tauFs));
    return projectVelocity(v.map((x,i)=>damp*x+noise*normal()/root[i]),basis);
  };
  let f=space.satisfy(frame,1e-11),proj=space.project(f),basis=tangentBasis(proj,s.removeTranslation),iterations=0;
  if(space.size-basis.length!==dof||dof<=0)invalid();
  let v;
  if(s.start==='velocities')v=importedTangent(input,s,basis,metric);
  else{
    v=projectVelocity(root.map(w=>normal()/w),basis);
    v=scale(v,Math.sqrt(.5*KB*dof*(s.initialK??s.temperature)/kinetic(v)));
  }
  let r=await api.predict(f),start,extended0,target=s.temperature;
  for(let step=0;step<=s.steps;step++){
    options.signal?.throwIfAborted?.();
    const kineticEnergy=kinetic(v),totalEnergy=r.energy+kineticEnergy,extended=totalEnergy+proj.penalty;
    if(!Number.isFinite(extended)||!v.every(Number.isFinite))invalid();
    start??=totalEnergy;extended0??=extended;
    const temperature=2*kineticEnergy/(dof*KB);
    points.push({step,timeFs:dt*step,temperature,kineticEnergy,totalEnergy,energyDrift:totalEnergy-start,
      ...(s.endTemperature!==undefined?{targetTemperature:target}:{}),
      warnings:r.volume?['constraint_virial_unavailable']:[]});
    const atoms=f.atoms.map((a,i)=>({...a,velocity:v.slice(i*3,i*3+3)}));
    series.push({...r,frame:{...f,atoms}});
    ruleTables(api.run.tables,step,proj,r.energy);
    rows.push([step,dof,iterations,Math.max(0,...proj.correction.map(Math.abs)),
      Math.max(0,...proj.orth.map(q=>Math.abs(dot(q,v)))),proj.penalty,extended,extended-extended0]);
    if(step===s.steps)break;
    // Both half-kicks belong to the same integration step.
    target=targetAt(s,step+1).temperature;
    v=kick(bath(v,basis,target),r,proj);
    const move=drift(space,f,proj,basis,metric,v,dt);
    f=move.next;proj=move.projection;iterations=move.it;
    basis=tangentBasis(proj,s.removeTranslation);
    r=await api.predict(f);
    v=bath(projectVelocity(kick(move.v,r,proj),basis),basis,target);
  }
  api.segment(series,points);
  return api.finish();
}
