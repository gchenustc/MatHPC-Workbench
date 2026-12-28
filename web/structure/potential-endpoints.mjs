import {calculatorFrame,pressureFactor,potentials} from './energy-calculator.mjs';
import {baseSettings,checkBudget,choice,fail,freeFrame,number,progressSlice,study} from './potential-study.mjs';
import {firstMismatch,modelSlots} from './potential-model-match.mjs';
import {optimizerSettings,relaxGeometry} from './potential-optimization.mjs';
import {strainBases} from './potential-constraints.mjs';
import {catalogue} from './potential-cross-check-labels.mjs';

export {catalogue};

export function settings(raw,v){
  const f=calculatorFrame(raw),s=baseSettings(raw,v);
  freeFrame(raw);
  if(v.rules?.length||v.fixed||v.locks?.length||v.frozen?.length)
    fail('终点交叉复核要求原子可自由移动。请移除约束或改用单结构优化。',
      'Cross-checks require mobile atoms. Remove restraints or use a single relaxation.');
  for(const field of catalogue.endpointCheck.fields){
    const {key,value,options,label,min,max,step}=field;
    if(field.when&&!field.when(s))continue;
    const x=v[key]===undefined?value:v[key];
    if(key==='partner'||key==='third')s[key]=choice(x,[...Object.keys(potentials),...(key==='third'?['none']:[])]);
    else if(options)s[key]=choice(x,options.map(x=>x[0]));
    else s[key]=number(x,min,max,...label,step===1);
  }
  const issue=firstMismatch(s,[f]);
  if(issue)throw issue;
  const keys=modelSlots(s),count=keys.length;
  for(const key of keys)optimizerSettings(raw,{...s,model:s[key]});
  checkBudget(f.atoms.length,count*(s.steps+1)+count*(count+1));
  return s;
}

// Use the same strain basis as the minimizer. For an isotropic volume
// coordinate divide the trace by three. Fixed-cell stress is not a residual.
function stressError(r,s){
  const basis=strainBases(s.cellMode);
  if(!basis.length)return null;
  if(!r.stress||!(r.volume>0))fail('变胞复核需要应力和体积。','Cell checks require stress and volume.');
  const projected=basis.map(b=>b.flat().reduce((sum,x,i)=>sum+x*(
    r.stress[Math.floor(i/3)][i%3]*pressureFactor+(i%4===0?s.pressureGPa:0)),0));
  return Math.max(...projected.map(Math.abs))/(basis.length===1?3:1);
}
function objective(r,origin,s){
  const n=r.frame.atoms.length,delta=1000*(r.energy-origin.energy)/n;
  const work=s.cellMode==='fixed'?0:1000*s.pressureGPa*(r.volume-origin.volume)/(n*pressureFactor);
  return [delta+work,delta,work];
}
export async function run(raw,input,options={}){
  const s=settings(raw,{...input,task:input.mode}),f=calculatorFrame(raw);
  const ids=modelSlots(s).map(key=>s[key]),n=ids.length,notes=new Set(['crossRow']);
  const api=study(s,{...options,progress:progressSlice(options.progress,n,n+1)},n*(n+1));
  const checks=api.table('endpoint_checks',['frame','model_index','geometry_index','origin_converged',
    'change_meV_atom','remaining_force_eV_A','site','remaining_stress_GPa','within_tolerance','row_minimum','delta_energy_meV_atom','delta_pv_meV_atom']);
  const path=api.table('endpoint_paths',['frame','model_index','step','change_meV_atom','remaining_force_eV_A','remaining_stress_GPa']);
  const paths=[],geometries=[f],complete=[null];
  for(const [i,model] of ids.entries()){
    const plan=optimizerSettings(f,{...s,model});
    const result=await relaxGeometry(f,plan,{...options,progress:progressSlice(options.progress,i,n+1)});
    const summary=result.summaries[0];
    if(summary.status!=='converged')notes.add('crossUnfinished');
    complete.push(+(summary.status==='converged'));
    geometries.push(result.series[0].at(-1).frame);
    paths.push({series:result.series[0],summary});
  }
  // Re-evaluate *all* cells, including the diagonal and common start, with
  // each row's checkpoint. Never splice energies or ranks from other rows.
  for(const [i,model] of ids.entries()){
    const predictions=[],matrix=[];
    for(const frame of geometries)predictions.push(await api.predict(frame,{model}));
    for(const [j,r] of predictions.entries()){
      const [delta,de,dpv]=objective(r,predictions[0],s),stress=stressError(r,s);
      let worst=-1,site;
      for(const [k,force] of r.forces.entries()){
        const value=Math.hypot(...force);
        if(value>worst){worst=value;site=k+1;}
      }
      const pass=worst<=s.tolerance&&(stress===null||stress<=s.stressTolerance);
      if(j&&j!==i+1&&!pass)notes.add('crossResidual');
      matrix.push([api.index+j,i+1,j,complete[j],delta,worst,site,stress,+pass,0,de,dpv]);
    }
    const minimum=Math.min(...matrix.map(r=>r[4]));
    for(const row of matrix){row[9]=+(row[4]<=minimum+s.tieMeV);checks.push(row);}
    api.segment(predictions,predictions.map((_,step)=>({step})));
  }
  for(const [i,{series,summary}] of paths.entries()){
    const start=api.segment(series,summary.points,summary.status);
    for(const [j,r] of series.entries()){
      const point=summary.points[j];
      path.push([start+j,i+1,point.step,objective(r,series[0],s)[0],point.residual,stressError(r,s)]);
    }
  }
  api.run.summaries[0].points[0].warnings=[...notes];
  return api.finish();
}
