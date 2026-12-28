import {pressureFactor} from './energy-calculator.mjs';

import {budgetReview} from './potential-review-picks.mjs';

const delta=(a,b)=>a===null||b===null?null:a-b;
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const stressOf=r=>r.stress?.flat().map(v=>v*pressureFactor)??null;
const stressGap=(a,b)=>a&&b?distance(a,b)/3:null;
const maxKnown=vs=>vs.some(Number.isFinite)?Math.max(...vs.filter(Number.isFinite)):null;
function relative(map,key,energy){
  if(energy==null)return null;
  if(!map.has(key))map.set(key,energy);
  return energy-map.get(key);
}

export async function committee({rows,models},s,api,notes){
  const calibrated=s.mode==='modelCalibration';
  const predictions=[],origins=models.map(()=>new Map()),referenceZeros=new Map(),counts=new Map(),energyCounts=new Map();
  for(const row of rows){
    // Separate zeros for each composition and partition. A test label can
    // never set the zero used for another source or the development group.
    row.key=row.composition+'_'+row.group;
    counts.set(row.key,(counts.get(row.key)??0)+1);
    if(row.reference?.energy!=null)energyCounts.set(row.key,(energyCounts.get(row.key)??0)+1);
  }
  // Finish one model before loading the next. Some kernels retain just
  // one weight set. Never compare cached outputs with fresh predictions.
  for(const model of models){
    const series=[];
    for(const row of rows)series.push(await api.predict(row.frame,{model}));
    predictions.push(series);
    api.segment(series,rows.map(row=>({step:row.ordinal,warnings:[]})));
  }
  const rank=api.table('review_rank',['frame','input_index','group_id','composition_id','held_out','rank','site','spread_eV_A',
    'stress_spread_GPa','pressure_spread_GPa','relative_spread_eV_atom','max_error_eV_A','alert','exceeded','miss','false_alarm']);
  const sites=api.table('review_sites',['frame','input_index','site','spread_eV_A','first_error_eV_A','pair_i','pair_j']);
  const detail=api.table('review_models',['frame','input_index','model_index','group_id','composition_id','held_out',
    'relative_eV_atom','reference_relative_eV_atom','relative_error_eV_atom','force_max_error_eV_A','force_rmse_eV_A',
    'pressure_GPa','reference_pressure_GPa','pressure_error_GPa','stress_rmse_GPa']);
  const groups=new Map();
  for(const [i,row] of rows.entries()){
    const {frame,ordinal,reference:ref,group,composition,held,key}=row,n=frame.atoms.length;
    const current=predictions.map(series=>series[i]),stress=current.map(stressOf),energies=[],hasZero=counts.get(key)>1;
    const matched=hasZero&&energyCounts.get(key)===counts.get(key);
    if(!hasZero||ref&&!matched)notes.add('ref_baseline');
    const refE=matched?relative(referenceZeros,key,ref.energy/n):null;
    const errors=[];
    for(const [j,result] of current.entries()){
      const relativeE=hasZero?relative(origins[j],key,result.energy/n):null;
      energies.push(relativeE);
      const siteErrors=ref?result.forces.map((f,k)=>distance(f,ref.forces[k])):null;
      errors.push(siteErrors);
      if(!stress[j]||ref&&!ref.stress)notes.add('ref_stress_missing');
      detail.push([j*rows.length+i,ordinal,j+1,group,composition,+held,relativeE,refE,delta(relativeE,refE),
        siteErrors?Math.max(...siteErrors):null,siteErrors?Math.sqrt(siteErrors.reduce((a,v)=>a+v*v,0)/n):null,
        result.pressure??null,ref?.pressure??null,delta(result.pressure??null,ref?.pressure??null),stressGap(stress[j],ref?.stress)]);
    }
    const pairs=[];
    for(let j=0;j<models.length;j++)for(let k=j+1;k<models.length;k++)pairs.push([j,k]);
    const range=values=>maxKnown(pairs.map(([a,b])=>values[a]==null||values[b]==null?null:Math.abs(values[a]-values[b])));
    const spreadT=maxKnown(pairs.map(([a,b])=>stressGap(stress[a],stress[b])));
    let spread=-1,site=0;
    const local=[];
    for(let k=0;k<n;k++){
      let value=-1,first,second;
      for(const [a,b] of pairs){
        const d=distance(current[a].forces[k],current[b].forces[k]);
        if(d>value){value=d;first=a;second=b;}
      }
      if(value>spread){spread=value;site=k+1;}
      local.push([i,ordinal,k+1,value,errors[0]?.[k]??null,first+1,second+1]);
    }
    sites.push(...local.sort((a,b)=>b[3]-a[3]));
    const error=ref?Math.max(...errors[0]):null;
    const alert=calibrated&&spread>=s.alert,exceeded=calibrated&&error>=s.errorLimit;
    const flags=calibrated?[+alert,+exceeded,+(!alert&&exceeded),+(alert&&!exceeded)]:[null,null,null,null];
    rank.push([i,ordinal,group,composition,+held,0,site,spread,spreadT,range(current.map(r=>r.pressure)),range(energies),error,...flags]);
    if(calibrated){
      if(!groups.has(group))groups.set(group,{held,hits:0,misses:0,falseAlarms:0,clear:0});
      const stats=groups.get(group);
      stats[alert?exceeded?'hits':'falseAlarms':exceeded?'misses':'clear']++;
    }
  }
  rank.sort((a,b)=>b[7]-a[7]||a[0]-b[0]).forEach((r,i)=>{r[5]=i+1;});
  if(!calibrated){
    notes.add('ref_unverified');
    budgetReview(rows,rank,s,api,notes);
  }
  else{
    if(!s.holdoutGroup)notes.add('ref_no_holdout');
    const t=api.table('review_groups',['group_id','held_out','count','hits','misses','false_alarms','correct_clear','recall','precision']);
    for(const [id,{held,hits,misses,falseAlarms,clear}] of groups){
      const count=hits+misses+falseAlarms+clear;
      if(count<10)notes.add('ref_sparse');
      t.push([id,+held,count,hits,misses,falseAlarms,clear,hits+misses?hits/(hits+misses):null,hits+falseAlarms?hits/(hits+falseAlarms):null]);
    }
  }
}
