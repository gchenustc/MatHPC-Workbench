import {calculatorFrame,checkModel} from './energy-calculator.mjs';
import {add,sub,norm,imagesWithinSolver,nearestImageSolver} from './periodic-distance.mjs';
import {randomState,randomStream} from './potential-ensemble-bath.mjs';
import {optimizerSettings,relaxGeometry} from './potential-optimization.mjs';
import {fail,atomNumber} from './potential-study.mjs';
import {KB,scale,sum,mean,blocks,stderr,list} from './potential-finite-t-common.mjs';

export function prepareAlloy(f,s){
  const [A,B,...rest]=s.pair.trim().split(/[\s,]+/);
  if(rest.length||A===B||![A,B].every(x=>/^[A-Z][a-z]?$/.test(x)))
    fail('请按 A B 顺序填写两种不同元素。','Enter two distinct elements A B in order.');
  const allowed=a=>a.element===A||a.element===B;
  const sites=s.sites.trim()?list(s.sites,1,f.atoms.length,f.atoms.length).map(i=>atomNumber(i,f.atoms.length)-1):
    f.atoms.flatMap((a,i)=>allowed(a)?[i]:[]);
  const present=new Set(sites.map(i=>f.atoms[i].element));
  if(!sites.length||sites.some(i=>!allowed(f.atoms[i]))||s.mode==='alloySwap'&&present.size<2)
    fail('检查所选子晶格。定成分交换要求 A 和 B 同时存在。','Check selected sublattice. Fixed-composition swaps require both A and B.');
  s.species=[A,B];s.selection=sites;
  if(s.mode==='alloySemi'){
    s.muValues=list(s.mu,-10000,10000,24);
    if(s.muValues.some((v,i)=>i&&v<=s.muValues[i-1]))fail('请按升序输入化学势。','Enter chemical potentials in ascending order.');
    const selected=new Set(sites);
    for(const e of s.species){
      const atoms=f.atoms.map((a,i)=>selected.has(i)?{...a,element:e}:a);
      checkModel(calculatorFrame({...f,atoms}),s.model,s);
    }
  }
}
// Pair probabilities are evaluated on the eligible sublattice, including
// nonzero translations of a selected site in a small periodic box.
export function cowley(f,sites,[A,B],radius){
  const images=imagesWithinSolver(f.cell,f.pbc),q=f.atoms;
  let all=0,ab=0,budget=250000;
  const b=sites.filter(i=>q[i].element===B).length;
  for(const i of sites)if(q[i].element===A)for(const j of sites)
    images(sub(q[j].position,q[i].position),radius,({shift,length})=>{
      if(i===j&&!shift.some(Boolean)||length>radius)return;
      all++;if(q[j].element===B)ab++;
    },()=>{if(--budget<0)fail('近邻过多，请缩小半径。','Reduce the neighbor cutoff.');});
  return {b,all,ab,alpha:all&&b?1-ab/all/(b/sites.length):null};
}
// U' = U - sum_i e_ref(i) - mu N_B + N kappa (c_B-c0)^2/2.
// No kinetic or mass terms in a configurational fixed-lattice partition.
export function logMove(s,delta,b,db,mu){
  const n=s.selection.length;
  const pen=s.kappa?s.kappa*db*((b+.5*db)/n-s.target):0;
  const diff=s.calibrated?s.refB-s.refA:0;
  return -(delta-db*(mu+diff)+pen)/(KB*s.temperature);
}
export async function alloy(ctx,f){
  const {s,api,warn}=ctx,[A,B]=s.species,sites=s.selection;
  const fixed=s.mode==='alloySwap',rng=randomStream(randomState(s.seed));
  const choose=a=>a[Math.floor(rng.uniform()*a.length)];
  const trials=api.table('alloy_moves',['frame','stage','attempt','row_i','row_j','dB','delta_eV','log_ratio','accepted','B_fraction','alpha_AB']);
  const obs=api.table('alloy_scan',['frame','stage','direction','reference_B_minus_A_eV','model_mu_eV','external_mu_eV',
    'acceptance','mean_B','se_B','mean_energy_eV','mean_alpha_AB','alpha_samples','blocks','kappa_eV','target']);
  const occup=api.table('alloy_sites',['stage','row','P_A','P_B']);
  const hist=api.table('alloy_composition',['stage','B_count','samples','mean_energy_eV']);
  const states=fixed?[[0,0]]:s.muValues.map(x=>[x,1]);
  if(!fixed&&s.reverse&&states.length>1)states.push(...s.muValues.slice().reverse().map(x=>[x,-1]));
  if(!fixed&&!s.calibrated)warn('finiteReference');
  let r=await api.predict(f);
  for(const [id,[mu,dir]] of states.entries()){
    const stage=id+1,series=[r],points=[{step:0,stage}],occupied=sites.map(()=>0),xs=[],alphas=[],es=[];
    const byCount=new Map();
    let accepted=0,b=sites.filter(i=>r.frame.atoms[i].element===B).length;
    for(let t=1;t<=s.steps;t++){
      const src=r.frame.atoms;
      const i=fixed?choose(sites.filter(i=>src[i].element===A)):choose(sites);
      const j=fixed?choose(sites.filter(i=>src[i].element===B)):null;
      const db=fixed?0:src[i].element===A?1:-1;
      const atoms=src.map((a,k)=>k===i||k===j?{...a,element:a.element===A?B:A}:a);
      const trial=await api.predict({...r.frame,atoms});
      const de=trial.energy-r.energy,log=logMove(s,de,b,db,mu);
      const accept=Math.log(rng.uniform())<log;
      if(accept){r=trial;b+=db;if(t>s.burn)accepted++;}
      // Gibbs update of all momenta conditional on new masses and zero
      // COM momentum, regardless of acceptance. Never minimize after swaps.
      if(s.mdSteps){
        const md=await ctx.sample(r.frame,s.temperature,null,undefined,{steps:s.mdSteps,equilibration:0});
        r=md.prediction;
      }
      const save=t===s.steps||t%s.every===0,frame=save?api.index+series.length:null;
      const alpha=cowley(r.frame,sites,s.species,s.cutoff).alpha;
      if(save){series.push(r);points.push({step:t,stage});}
      trials.push([frame,stage,t,i+1,j===null?null:j+1,db,de,log,+accept,b/sites.length,alpha]);
      if(t<=s.burn)continue;
      xs.push(b/sites.length);es.push(r.energy);
      if(alpha!==null)alphas.push(alpha);
      sites.forEach((idx,k)=>occupied[k]+=+(r.frame.atoms[idx].element===B));
      if(!byCount.has(b))byCount.set(b,[]);
      byCount.get(b).push(r.energy);
    }
    const means=blocks(xs,s.block);
    const ref=s.calibrated?s.refB-s.refA:null;
    obs.push([api.index+series.length-1,stage,dir,ref,fixed?null:mu+(ref??0),s.calibrated?mu:null,
      accepted/xs.length,mean(xs),stderr(means),mean(es),mean(alphas),alphas.length,means.length,s.kappa??0,s.target??null]);
    occupied.forEach((hits,i)=>occup.push([stage,sites[i]+1,1-hits/xs.length,hits/xs.length]));
    for(const [b,values] of [...byCount].sort((a,b)=>a[0]-b[0]))hist.push([stage,b,values.length,mean(values)]);
    api.segment(series,points);
    if(means.length<4||accepted<5)warn('finiteShort');
    if(!alphas.length)warn('finiteOrder');
  }
  warn('finiteMC');
}
export function prepareDefect(f,s){
  let frame=f;
  if((s.charge??0)!==0)fail('此方法只支持中性缺陷。','Only neutral defects are supported.');
  if(s.defect==='vacancy'){
    const i=atomNumber(s.site,f.atoms.length)-1;
    s.originSite=f.atoms[i].position.slice();frame={...f,atoms:f.atoms.filter((_,j)=>j!==i)};
  }else s.originSite=list(s.center,-1e6,1e6,3,false);
  if(s.originSite.length!==3||frame.atoms.length>128)
    fail('请给出三个坐标，缺陷胞最多 128 个原子。','Supply three coordinates. Up to 128 atoms in the defect cell.');
  s.changes=list(s.distortions,-90,100,6);
  if(s.changes.includes(0))fail('基线分支已保留，请移除零扰动。','Remove zero distortion. The baseline is already included.');
  const near=nearestImageSolver(f.cell,f.pbc);
  const selected=frame.atoms.flatMap((a,j)=>{
    if(s.ligand.trim()&&s.ligand.trim()!==a.element)return [];
    const image=near(sub(a.position,s.originSite));
    return image?.length>1e-8?[{j,d:image.delta}]:[];
  }).sort((a,b)=>norm(a.d)-norm(b.d)).slice(0,s.count);
  if(selected.length!==s.count)fail('所选邻居不足。请检查元素和原子数。','Not enough neighbors. Check species and site count.');
  const params=optimizerSettings(frame,{model:s.model,steps:s.steps,tolerance:s.tolerance,
    maxStep:.05,cellMode:'fixed',optimizer:'lbfgs',charge:s.charge,multiplicity:s.multiplicity});
  s.payload={frame,selected,params};
}
function signature(f){
  const near=nearestImageSolver(f.cell,f.pbc),bySpecies=new Map();
  f.atoms.forEach((a,i)=>{
    for(let j=0;j<i;j++){
      const b=f.atoms[j],pair=[a.element,b.element].sort().join('/');
      if(!bySpecies.has(pair))bySpecies.set(pair,[]);
      bySpecies.get(pair).push(near(sub(a.position,b.position)).length);
    }
  });
  return [...bySpecies.values()].flatMap(items=>items.sort((a,b)=>a-b));
}
export async function defects(ctx,{frame,selected,params}){
  const {s,api,warn,options}=ctx,rng=randomStream(randomState(s.seed));
  const variants=[{a:null,b:null,percent:0}];
  for(let i=0;i<selected.length;i++)for(let j=0;j<i;j++)for(const percent of s.changes)
    variants.push({a:selected[i],b:selected[j],percent});
  const rows=api.table('defect_branches',['frame','branch','row_i','row_j','distortion_pct','status','steps','residual_eV_A','energy_eV','above_best_eV','group','pair_A']);
  const bonds=api.table('defect_neighbors',['frame','branch','row_i','row_j','distance_A','within_cutoff']);
  const unique=[];
  for(const [index,{a,b,percent}] of variants.entries()){
    const branch=index+1,i=a?.j,j=b?.j,start=structuredClone(frame);
    if(a){
      const d=scale(sub(a.d,b.d),percent/200);
      start.atoms[i].position=add(start.atoms[i].position,d);
      start.atoms[j].position=sub(start.atoms[j].position,d);
      for(const {j:k} of selected)start.atoms[k].position=start.atoms[k].position.map(x=>x+(2*rng.uniform()-1)*s.jitter);
    }
    let out;
    try{out=await relaxGeometry(start,params,{evaluate:api.predict,signal:options.signal});}
    catch(e){
      if(!index||options.signal?.aborted||e.name==='AbortError')throw e;
      rows.push([null,branch,i+1,j+1,percent,-1,null,null,null,null,null,null]);
      warn('finiteDefect');continue;
    }
    const r=out.series[0].at(-1),{status,points}=out.summaries[0],last=points.at(-1);
    const keep=last.step?[0,last.step]:[0];
    const frameId=api.index+keep.length-1;
    api.segment(keep.map(k=>out.series[0][k]),keep.map(k=>({...points[k],stage:branch})),status);
    const converged=status==='converged';
    let group=null;
    if(converged){
      const sig=signature(r.frame);
      group=unique.findIndex(a=>Math.abs(a.e-r.energy)<1e-3&&a.sig.every((x,k)=>Math.abs(x-sig[k])<.02))+1;
      if(!group)group=unique.push({e:r.energy,sig});
    }else warn('finiteDefect');
    const near=nearestImageSolver(r.frame.cell,r.frame.pbc);
    const dist=(i,j)=>near(sub(r.frame.atoms[i].position,r.frame.atoms[j].position)).length;
    rows.push([frameId,branch,a?i+1:null,b?j+1:null,percent,converged?1:0,last.step,last.residual,r.energy,null,group,a?dist(i,j):null]);
    selected.forEach(({j:i},p)=>selected.slice(0,p).forEach(({j})=>{
      const d=dist(i,j);bonds.push([frameId,branch,i+1,j+1,d,+(d<=s.bondCut)]);
    }));
  }
  const best=Math.min(...rows.filter(r=>r[5]===1).map(r=>r[8]));
  for(const row of rows)if(row[5]===1)row[9]=row[8]-best;
}
