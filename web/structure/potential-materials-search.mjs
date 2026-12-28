// A fixed-cell variant of short escape / quench searches (Goedecker,
// J. Chem. Phys. 120, 9911, 2004). Distances are a screening fingerprint.
import {runEvolution} from './energy-evolution.mjs';
import {nextSeed} from './potential-finite-t-common.mjs';
import {fail} from './potential-study.mjs';
import {distance,guardBudget,relaxationConfig} from './potential-materials-common.mjs';

export function searchPlan(f,s){
  const n=f.atoms.length;
  if(n<2||n*(s.escapeSteps+1)>25000)
    fail('逃逸动力学至少需要两个原子，每次最多记录 25000 个原子位置。','Escapes need at least two atoms and at most 25,000 recorded positions each.');
  relaxationConfig(f,s);
  const frames=s.hops*(s.escapeSteps+2)+1,work=frames+(1+s.hops)*s.steps;
  guardBudget(n*work,frames,n*frames);
  return work;
}
export function fingerprint(f){
  const d=distance(f),pairs=new Map();
  for(const [i,a] of f.atoms.entries())for(const b of f.atoms.slice(0,i)){
    const key=[a.element,b.element].sort().join('-');
    if(!pairs.has(key))pairs.set(key,[]);
    pairs.get(key).push(d(a.position,b.position));
  }
  return [...pairs.keys()].sort().flatMap(k=>pairs.get(k).sort((a,b)=>a-b));
}
function rms(a,b){
  return Math.sqrt(a.reduce((v,x,i)=>v+(x-b[i])**2,0)/a.length);
}
export async function hopping(ctx,f){
  const {api,s,relax,warn,signal}=ctx,n=f.atoms.length;
  const log=api.table('escape_attempts',['frame','attempt','start_frame','kick_K','trial_seed','escape_frame',
    'hop_group','fingerprint_rms_A','energy_eV_atom','residual_eV_A','converged','adopted','distinct_count']);
  const results=api.table('low_candidates',['frame','hop_group','rank','visits','energy_eV_atom','above_best_eV_atom','residual_eV_A']);
  const paths=api.table('escape_steps',['frame','attempt','step','time_fs','temperature_K','potential_eV','drift_eV']);
  const groups=[];
  let current,kick=s.kick;
  warn('matCandidates');
  for(let attempt=0;attempt<=s.hops;attempt++){
    let base=f,seed=null,endpoint=null;
    if(attempt){
      seed=nextSeed(s,attempt-1);
      const out=await runEvolution(current.f,{model:s.model,charge:s.charge,multiplicity:s.multiplicity,mode:'nve',
        steps:s.escapeSteps,seed,dt:s.dt,temperature:kick},{signal,evaluate:x=>api.predict(x)});
      const start=api.segment(out.predictions,out.series.map(x=>({...x,stage:attempt})));
      for(const [i,p] of out.series.entries())
        paths.push([start+i,attempt,p.step,p.timeFs,p.temperature,p.potentialEnergy,p.energyDrift]);
      base=out.final.frame;endpoint=api.index-1;
    }
    const {r,ok,status,point}=await relax(base);
    const frame=api.segment([r],[{...point,stage:attempt}],status);
    const e=r.energy/n;
    let adopted=false,min=null,group=null,fresh=false;
    const previous=current?.frame??null;
    if(ok){
      const fp=fingerprint(r.frame);
      for(const g of groups){
        const delta=rms(fp,g.fp);
        if(min===null||delta<min)min=delta;
        if(delta<=s.matchDistance&&Math.abs(e-g.ref)<=s.matchEnergy&&(!group||delta<group.delta))group={g,delta};
      }
      const item={frame,e,f:r.frame,force:point.residual};
      if(group){
        min=group.delta;
        group=group.g;group.visits++;
        if(e<group.best.e)group.best=item;
      }else{
        fresh=true;
        group={id:groups.length+1,visits:1,fp,ref:e,best:item};
        groups.push(group);
      }
      adopted=!current||e<=current.e+s.acceptance;
      if(adopted)current=item;
    }
    log.push([frame,attempt,previous,attempt?kick:null,seed,endpoint,group?.id??null,min,ok?e:null,
      point.residual,+ok,+adopted,groups.length]);
    // Withhold all escapes if the initial relaxation did not find a seed.
    if(!current)break;
    if(attempt)kick=Math.min(5000,Math.max(1,kick*(fresh?.9:1.25)));
  }
  const ordered=groups.slice().sort((a,b)=>a.best.e-b.best.e);
  for(const {id,best,visits} of ordered){
    const rank=1+ordered.filter(g=>g.best.e<best.e-1e-10).length;
    results.push([best.frame,id,rank,visits,best.e,best.e-ordered[0].best.e,best.force]);
  }
}
