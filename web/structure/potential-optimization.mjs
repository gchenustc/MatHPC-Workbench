import {calculate,calculatorFrame,checkModel,pressureFactor} from './energy-calculator.mjs';
import {evolutionSettings,checkEvolutionFrame} from './energy-evolution.mjs';
import {readConstraints,geometrySpace} from './potential-constraints.mjs';
import {ruleTables,unitId} from './potential-rules.mjs';
import {checkBudget,linspace,progressSlice} from './potential-study.mjs';
import {dot,sub,nearestImageSolver} from './periodic-distance.mjs';

const fail=(zh,en)=>{throw Object.assign(Error(zh),{english:en});};
const scale=(v,k)=>v.map(x=>x*k),sum=(a,b,k=1)=>a.map((x,i)=>x+k*b[i]);
const length=v=>Math.sqrt(dot(v,v));
function maxNorm(v,n){
  let value=0;for(let i=0;i<n;i+=3)value=Math.max(value,Math.hypot(v[i],v[i+1],v[i+2]));
  return value;
}
const finite=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
export function optimizerSettings(frame,values={}){
  const {optimizer='lbfgs',cellMode='fixed',pressureGPa=0,stressTolerance=.1}=values;
  if(!['fire','bfgs','lbfgs','cg','descent','damped','plbfgs'].includes(optimizer)||!['fixed','volume','diagonal','full'].includes(cellMode))
    fail('请选择优化算法及晶胞自由度。','Choose the optimizer and cell degrees of freedom.');
  const f=calculatorFrame(frame);
  const {model,steps,tolerance,maxStep,charge,multiplicity}=evolutionSettings({...values,mode:'relax'});
  const s={mode:'relax',model,steps,tolerance,maxStep,optimizer,cellMode,...(charge!=null?{charge,multiplicity}:{})};
  checkModel(f,model,s);checkEvolutionFrame(f,s);
  if(cellMode!=='fixed'){
    if(!f.pbc.every(Boolean)||!f.cell)fail('晶胞优化与施压要求三轴周期晶胞。','Cell relaxation and pressure require full periodicity.');
    if(!finite(pressureGPa,-1000,1000)||!finite(stressTolerance,1e-5,100))
      fail('压力须在 ±1000 GPa 内，应力容差为 0.00001 到 100 GPa。','Use ±1000 GPa and a stress tolerance of 0.00001 to 100 GPa.');
    Object.assign(s,{pressureGPa,stressTolerance});
  }
  Object.assign(s,readConstraints(frame,values));
  const space=geometrySpace(f,{...s,rules:values.rules});
  const {rules,scan,count,symmetryCount}=space.rules;
  if(rules.length)s.rules=rules;
  if(symmetryCount)s.symmetryOperations=symmetryCount;
  if(scan&&values.task&&values.task!=='relax')
    fail('约束扫描仅适用于单结构优化。','Use a single-structure relaxation for scans.');
  const frames=(steps+1)*(scan?.points??1);
  checkBudget(f.atoms.length,frames);
  if(count*frames>200000)fail('约束记录过多，请减少步数或约束。','Too many observations. Reduce steps or rules.');
  space.satisfy(f);
  return s;
}

// A constant, positive definite metric I + L on the starting neighbour graph.
// Solve each Cartesian block by Cholesky once and keep strain units unchanged.
export function bondMetric(f){
  const n=f.atoms.length,near=nearestImageSolver(f.cell,f.pbc),edges=[];
  const L=Array.from({length:n},(_,i)=>Float64Array.from({length:n},(_,j)=>+(i===j)));
  let d0=Infinity;
  for(let i=0;i<n;i++)for(let j=0;j<i;j++){
    const d=near(sub(f.atoms[i].position,f.atoms[j].position))?.length;
    if(d>1e-6){edges.push([i,j,d]);d0=Math.min(d0,d);}
  }
  for(const [i,j,d] of edges)if(d<2*d0){
    const w=.25*Math.exp(3*(1-d/d0));
    L[i][i]+=w;L[j][j]+=w;L[i][j]-=w;L[j][i]-=w;
  }
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    let v=L[i][j];for(let k=0;k<j;k++)v-=L[i][k]*L[j][k];
    L[i][j]=i===j?Math.sqrt(v):v/L[j][j];
  }
  return g=>{
    const b=g.slice();
    for(let a=0;a<3;a++){
      for(let i=0;i<n;i++){
        for(let j=0;j<i;j++)b[3*i+a]-=L[i][j]*b[3*j+a];
        b[3*i+a]/=L[i][i];
      }
      for(let i=n-1;i>=0;i--){
        for(let j=i+1;j<n;j++)b[3*i+a]-=L[j][i]*b[3*j+a];
        b[3*i+a]/=L[i][i];
      }
    }
    return b;
  };
}
// Compact quasi-Newton updates use positive curvature pairs from accepted moves.
// The full inverse Hessian is bounded by the 128-site relaxation limit.
export function optimizerDirection(kind,n,metric=v=>v){
  let pairs=[],matrix=null,velocity=Array(n).fill(0),dt=.16,mix=.1,positive=0;
  let lastForce,lastDirection,count=0;
  function reset(){pairs=[];matrix=null;velocity.fill(0);dt=.16;mix=.1;positive=0;lastForce=lastDirection=null;count=0;}
  function update(dx,df){
    if(!['lbfgs','plbfgs','bfgs'].includes(kind))return;
    const y=scale(df,-1),curvature=dot(dx,y);
    if(!(curvature>1e-9*length(dx)*length(y)))return;
    const rho=1/curvature;
    if(kind!=='bfgs'){
      pairs.push({dx,y,rho});if(pairs.length>10)pairs.shift();return;
    }
    matrix??=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?.08:0));
    const hy=matrix.map(row=>dot(row,y)),c=(1+rho*dot(y,hy))*rho;
    for(let i=0;i<n;i++)for(let j=0;j<n;j++)matrix[i][j]+=c*dx[i]*dx[j]-rho*(dx[i]*hy[j]+hy[i]*dx[j]);
  }
  function direction(force){
    if(kind==='descent')return scale(force,.25);
    if(kind==='cg'){
      // Nonlinear Polak–Ribière+ in the projected coordinates. Restart on
      // loss of descent and at least once per ambient dimension.
      const beta=!lastForce||count%n===0?0:Math.max(0,
        dot(force,sum(force,lastForce,-1))/Math.max(1e-30,dot(lastForce,lastForce)));
      const d=beta?sum(force,lastDirection,beta):force;
      lastDirection=dot(d,force)>1e-3*dot(force,force)?d:force;
      lastForce=force;count++;
      return scale(lastDirection,.25);
    }
    if(kind==='damped'){
      velocity=sum(scale(velocity,.68),force,.12);
      if(dot(velocity,force)<=0)velocity=scale(force,.12);
      return velocity;
    }
    if(kind==='fire'){
      velocity=sum(velocity,force,dt);
      if(dot(velocity,force)<=0){
        velocity.fill(0);mix=.1;positive=0;dt=Math.max(.0001,dt*.5);
        velocity=scale(force,dt);
      }else{
        velocity=sum(scale(velocity,1-mix),force,mix*length(velocity)/Math.max(1e-18,length(force)));
        if(++positive>5){dt=Math.min(.7,dt*1.1);mix*=.99;}
      }
      return scale(velocity,dt);
    }
    if(kind==='bfgs')return matrix?matrix.map(row=>dot(row,force)):scale(force,.08);
    const alpha=[];
    let z=force;
    for(let i=pairs.length-1;i>=0;i--){
      const {dx,y,rho}=pairs[i];alpha[i]=rho*dot(dx,z);z=sum(z,y,-alpha[i]);
    }
    const last=pairs.at(-1);
    z=scale(metric(z),last?Math.min(10,1/(dot(last.y,metric(last.y))*last.rho)):.08);
    pairs.forEach(({dx,y,rho},i)=>{z=sum(z,dx,alpha[i]-rho*dot(y,z));});
    return z;
  }
  return {reset,direction,update};
}

async function scanRule(initial,s,options,scans){
  // A synchronized scan traces one user-defined path, never a Cartesian product.
  const series=[],summaries=[],rows=[],tables={},[scan,...others]=scans;
  const paths=new Map(scans.map(r=>[r.index,linspace(r.lo,r.hi,r.points)]));
  const values=paths.get(scan.index);
  let start=initial,offset=0;
  for(const [k,target] of values.entries()){
    options.signal?.throwIfAborted?.();
    const rules=s.rules.map((c,i)=>paths.has(i)?{...c,mode:'target',target:paths.get(i)[k]}:c);
    const out=await relaxGeometry(start,{...s,rules},{...options,reference:initial,
      progress:progressSlice(options.progress,k,values.length)});
    const path=out.series[0],info=out.summaries[0],last=path.at(-1);
    for(const [name,t] of Object.entries(out.tables)){
      const tab=tables[name]??={columns:t.columns,rows:[]};
      for(const [frame,...rest] of t.rows)tab.rows.push([frame+offset,...rest]);
    }
    offset+=path.length;
    series.push(path);summaries.push(info);
    const objective=out.tables.relaxation.rows.at(-1)[3];
    rows.push([offset-1,target,last.energy,info.points.at(-1).enthalpy,objective,null,+(info.status==='converged'),...others.map(r=>paths.get(r.index)[k])]);
    start=last.frame;
  }
  const min=Math.min(...rows.filter(r=>r[6]).map(r=>r[4]));
  for(const row of rows)if(row[6])row[5]=row[4]-min;
  tables.constraint_scan={columns:['frame','target_'+unitId(scan.unit),'energy_eV','enthalpy_eV','objective_eV','relative_eV','converged',
    ...others.map(r=>'target_'+(r.index+1)+'_'+unitId(r.unit))],rows};
  return {settings:s,series,summaries,tables};
}
export async function relaxGeometry(input,s,options={}){
  const {evaluate=calculate,progress,signal,reference=input}=options;
  const f=calculatorFrame(input),space=geometrySpace(reference===input?f:calculatorFrame(reference),s);
  if(space.rules.scan)return scanRule(f,s,options,space.rules.scans);
  const {metric,bases,base,size}=space,solver=optimizerDirection(s.optimizer,size,s.optimizer==='plbfgs'?bondMetric(f):undefined);
  const pressure=(s.pressureGPa??0)/pressureFactor,results=[],points=[],trace=[],tables={};
  function point(r){
    const {stress,volume}=r;
    if(bases.length&&(!stress||!volume))fail('该模型没有返回晶胞应力。','This model did not return a stress tensor.');
    const raw=[...r.forces.flat(),...bases.map(a=>-volume/metric*
      a.reduce((t,row,i)=>t+dot(row,stress[i])+pressure*row[i],0))];
    const projection=space.project(r.frame),{tangent,penalty,restoring}=projection,force=tangent(sum(raw,restoring));
    const residual=maxNorm(force,base);
    const stressError=bases.length?Math.max(...force.slice(base).map(Math.abs))*metric*pressureFactor/volume/(bases.length===1?3:1):0;
    const physical=r.energy+pressure*(volume??0);
    return {r,force,tangent,residual,stressError,physical,projection,h:physical+penalty};
  }
  async function predict(frame){
    signal?.throwIfAborted?.();
    return point(await evaluate(frame,s));
  }
  let p=await predict(space.satisfy(f)),status='step-limit';
  for(let step=0;step<=s.steps;step++){
    const {r,h,force,tangent,residual,stressError}=p;
    results.push(r);points.push({step,residual,enthalpy:r.volume?p.physical:null});
    ruleTables(tables,step,p.projection,p.physical);
    trace.push([step,step,r.energy,h,residual,bases.length?stressError:null]);
    progress?.({fraction:step/s.steps,step,energy:r.energy,maxForce:residual});
    if(residual<=s.tolerance&&(!bases.length||stressError<=s.stressTolerance)){status='converged';break;}
    if(step===s.steps)break;
    let next;
    for(let attempt=0;attempt<2&&!next;attempt++){
      let d=attempt?scale(force,.03):tangent(solver.direction(force));
      if(!(dot(force,d)>0)){solver.reset();d=scale(force,.03);}
      let factor=Math.min(1,s.maxStep/Math.max(1e-16,maxNorm(d,base)),.025*metric/Math.max(1e-16,length(d.slice(base))));
      for(let back=0;back<14;back++,factor*=.5){
        const dx=scale(d,factor);
        let trial;
        // A finite step can collapse a bond even when the starting locks are consistent.
        try{trial=space.satisfy(space.move(r.frame,dx));}catch(e){if(e.code==='constraint-geometry')continue;throw e;}
        const q=await predict(trial);
        if(q.h<=h-1e-4*dot(force,dx)+1e-12*Math.max(1,Math.abs(h))){
          if(back>0&&['fire','damped'].includes(s.optimizer))solver.reset();
          solver.update(dx,sum(q.force,force,-1));next=q;break;
        }
      }
      if(!next)solver.reset();
    }
    if(!next){status='stalled';break;}
    p=next;
  }
  progress?.({fraction:1});
  return {settings:s,series:[results],summaries:[{points,status}],tables:{...tables,relaxation:{
    columns:['frame','step','energy_eV','objective_eV','free_force_eV_A','stress_residual_GPa'],rows:trace}}};
}
