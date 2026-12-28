// Equilibrium path-integral sampling. Do not export the fictitious clock
// or fictitious momenta as physical MD observations.
import {calculate,calculatorFrame,potentials,pressureFactor} from './energy-calculator.mjs';
import {cross,dot} from './periodic-distance.mjs';
import {fail} from './potential-study.mjs';
import {masses,vector} from './potential-ensemble-settings.mjs';
import {polymer} from './potential-pimd-ring.mjs';
import {schedule} from './potential-pimd-settings.mjs';
export {catalogue,settings} from './potential-pimd-settings.mjs';

const labels=['U_eV','K_cv_eV','K_primitive_eV','E_cv_eV','Rg_A'];
const table=columns=>({columns,rows:[]});
function results(){
  return {
    pimd_trace:table(['frame','segment','beads','step','stage','sampling_fs','bath_K','volume_A3',
      'centroid_U_eV','mean_U_eV',...labels.slice(1)]),
    pimd_stats:table(['segment','beads','dt_fs','seed','bath_K','volume_A3','samples','block_steps','blocks',
      ...['mean','se','delta','delta_se'].flatMap(prefix=>labels.map(label=>prefix+'_'+label))]),
    pimd_sites:table(['frame','segment','beads','atom','mass_u','rms_Rg_A','mean_K_cv_eV']),
    pimd_beads:table(['frame','segment','beads','bead','atom','x_A','y_A','z_A','Fx_eV_A','Fy_eV_A','Fz_eV_A','bead_U_eV'])
  };
}

// All production steps contribute equally to a mean. Only full,
// non-overlapping blocks enter its uncertainty estimate. The block length
// must exceed the correlation time for the latter to be meaningful.
function statistics(size,n){
  const zeros=()=>labels.map(()=>0);
  const mean=zeros(),piece=zeros(),blocks=zeros(),m2=zeros();
  const radii=new Float64Array(n),energies=new Float64Array(n);
  let count=0,part=0,completed=0;
  function add(values,sites){
    count++;part++;
    for(let i=0;i<n;i++){
      radii[i]+=(sites.radius2[i]-radii[i])/count;
      energies[i]+=(sites.Ksite[i]-energies[i])/count;
    }
    for(let i=0;i<values.length;i++){
      mean[i]+=(values[i]-mean[i])/count;
      piece[i]+=(values[i]-piece[i])/part;
    }
    if(part===size){
      completed++;
      for(let i=0;i<piece.length;i++){
        const d=piece[i]-blocks[i];
        blocks[i]+=d/completed;
        m2[i]+=d*(piece[i]-blocks[i]);
      }
      part=0;
    }
  }
  function finish(){
    const se=m2.map(x=>completed<2?null:Math.sqrt(Math.max(0,x)/(completed*(completed-1))));
    return {mean,se,radii,energies,count,completed};
  }
  return {add,finish};
}

function check(signal){
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
}

export async function run(frame,s,{signal,progress,evaluate=calculate}={}){
  check(signal);
  const f=calculatorFrame(frame),mass=masses(f),n=mass.length,trials=schedule(s);
  const volume=f.pbc.every(Boolean)?Math.abs(dot(f.cell[0],cross(f.cell[1],f.cell[2]))):null;
  const tables=results(),series=[],summaries=[];
  const {model,charge,multiplicity}=s;
  const expected=trials.reduce((sum,t)=>sum+(t.steps+1)*t.beads,0);
  const interval=Math.max(1,Math.ceil(expected/500));
  let frameId=-1,calls=0,previous;
  for(const [segment,t] of trials.entries()){
    const {beads:P,steps,equilibration,dt}=t;
    const ring=polymer(f,mass,t),st=statistics(t.blockSize,n);
    const samples=[],points=[],warnings=new Set(),U=new Float64Array(P);
    async function predict(g){
      check(signal);
      const r=await evaluate(g,{model,charge,multiplicity,boundary:'frame'});
      check(signal);
      if(!(Math.abs(r?.energy)<1e20&&Number.isFinite(r.energy))||
          !Array.isArray(r.forces)||r.forces.length!==n||!Array.from(r.forces).every(vector)||
          r.modelId&&r.modelId!==model||r.modelDigest&&r.modelDigest!==potentials[model].digest)
        fail('副本的能量、力或模型不符，请检查结构或减小步长。','Invalid bead energy, forces or model. Check geometry or reduce the time step.');
      for(const w of r.warnings??[])warnings.add(w);
      return r;
    }
    for(let step=0;step<=steps;step++){
      if(step)ring.advance();
      let first;
      for(let j=0;j<P;j++){
        const r=await predict(step?ring.frame(j):f);
        if(!j)first=r;
        U[j]=r.energy;
        ring.setForce(j,r.forces);
        if(++calls%interval===0)progress?.({step:calls,count:expected,fraction:Math.min(.999,calls/expected),
          energy:r.energy,maxForce:r.maxForce});
      }
      if(step)ring.kick();
      const stage=!step?0:step<=equilibration?1:2;
      const sites=ring.estimate(),{Kcv,Kpr,Rg}=sites,meanU=U.reduce((a,b)=>a+b,0)/P;
      const values=[meanU,Kcv,Kpr,meanU+Kcv,Rg];
      if(!values.every(x=>Number.isFinite(x)&&Math.abs(x)<1e40))
        fail('环聚合物估计量失稳，请减小步长。','Unstable ring-polymer estimator. Reduce the step size.');
      if(stage===2)st.add(values,sites);
      if(step!==0&&step!==steps&&step!==equilibration&&step%t.saveEvery!==0)continue;

      // The shared result record is always a real evaluation at the
      // displayed coordinates. The ring averages have separate columns.
      const centroid=step?ring.frame():f;
      const r=P===1||!step?first:await predict(centroid);
      const stress=r.stress??null;
      if(stress&&(!volume||!Array.isArray(stress)||stress.length!==3||!Array.from(stress).every(vector)))
        fail('质心结构应力无效。','Invalid stress for the centroid geometry.');
      const pressure=stress?-pressureFactor*(stress[0][0]+stress[1][1]+stress[2][2])/3:null;
      samples.push({...r,frame:centroid,volume,stress,pressure});
      points.push({step,stage,targetTemperature:t.temperature,warnings:[...warnings]});
      warnings.clear();
      tables.pimd_trace.rows.push([++frameId,segment,P,step,stage,dt*step,t.temperature,volume,r.energy,...values]);
    }
    const stats=st.finish(),{mean,se,count,completed}=stats;
    // Consecutive trials compare increasing P at fixed dt. The optional
    // last trial compares the two integration steps at the largest P.
    const delta=mean.map((x,i)=>previous?x-previous.mean[i]:null);
    const error=se.map((x,i)=>x==null||previous?.se[i]==null?null:Math.hypot(x,previous.se[i]));
    tables.pimd_stats.rows.push([segment,P,dt,t.seed,t.temperature,volume,count,t.blockSize,completed,
      ...mean,...se,...delta,...error]);
    previous=stats;
    for(let i=0;i<n;i++){
      tables.pimd_sites.rows.push([frameId,segment,P,i+1,mass[i],Math.sqrt(stats.radii[i]),stats.energies[i]]);
      for(let j=0;j<P;j++){
        const d=3*i,q=ring.x[j],F=ring.F[j];
        tables.pimd_beads.rows.push([frameId,segment,P,j+1,i+1,q[d],q[d+1],q[d+2],F[d],F[d+1],F[d+2],U[j]]);
      }
    }
    series.push(samples);summaries.push({points,status:'completed'});
  }
  check(signal);
  progress?.({step:expected,count:expected,fraction:1});
  return {settings:s,series,summaries,tables};
}
