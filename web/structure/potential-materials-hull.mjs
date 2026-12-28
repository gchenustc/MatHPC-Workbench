// Static, closed-system enthalpy hull. For two or three elements a minimum
// convex mixture needs at most two or three phases, respectively.
// https://docs.materialsproject.org/methodology/materials-methodology/thermodynamic-stability/phase-diagrams-pds
import {pressureFactor} from './energy-calculator.mjs';
import {elementStyle} from './visual/elements.mjs';
import {fail,species} from './potential-study.mjs';
import {gcd} from './potential-materials-common.mjs';

const reduce=amounts=>amounts.map(n=>n/amounts.reduce(gcd));
const composition=(counts,elements)=>reduce(elements.map(e=>counts[e]??0));
const same=(a,b)=>a.every((v,i)=>v===b[i]);
const extend=a=>[...a,...Array(3-a.length).fill(0)];
const tolerance=1e-10;
function readCompetitors(text,elements){
  const wishes=new Map();
  for(const part of text.trim().split(/[\s,]+/).filter(Boolean)){
    const counts={},tokens=part.match(/[A-Z][a-z]?(?:[1-9][0-9]{0,3})?/g)??[];
    if(tokens.join('')!==part||tokens.length>elements.length)
      fail('请填写简单化学式，用空格分开。','Enter simple chemical formulas separated by spaces.');
    for(const token of tokens){
      const [,e,n]=token.match(/^([A-Z][a-z]?)(\d*)$/);
      if(!elements.includes(e)||Object.hasOwn(counts,e))
        fail('竞争相须使用当前体系中的元素，每种元素只写一次。','List each species once per formula, using only elements in the inputs.');
      counts[e]=n?+n:1;
    }
    const c=composition(counts,elements),k=c.join(',');
    if(!wishes.has(k))wishes.set(k,{c,requested:0});
    wishes.get(k).requested++;
  }
  return [...wishes.values()];
}
export function hullPlan(frames,s){
  const names=[...new Set(frames.flatMap(f=>Object.keys(species(f))))].sort();
  if(![2,3].includes(names.length))
    fail('凸包需要二元或三元体系。单一成分请用多相焓比较。','Use a binary or ternary system. Use phase comparison for a single composition.');
  s.hullElements=names;
  readCompetitors(s.expected,names);
}
function fractions(c){
  const n=c.reduce((a,b)=>a+b,0);
  return c.map(x=>x/n);
}

// Evaluate barycentric coordinates directly. End points and collinear sets
// have their own lower-dimensional tests, avoiding singular normal equations.
export function minimumMixture(points,target){
  let value=Infinity,parts=null;
  function consider(set,weights){
    if(weights.some(w=>w< -tolerance||w>1+tolerance))return;
    const w=weights.map(x=>Math.max(0,x)),den=w.reduce((a,b)=>a+b,0);
    const normal=w.map(x=>x/den);
    if(target.some((x,i)=>Math.abs(x-set.reduce((s,p,j)=>s+p.x[i]*normal[j],0))>tolerance))return;
    const h=set.reduce((s,p,j)=>s+p.h*normal[j],0);
    if(h<value-tolerance){
      value=h;
      parts=set.map((phase,i)=>({phase,weight:normal[i]})).filter(p=>p.weight>0);
    }
  }
  for(const a of points)consider([a],[1]);
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
    const a=points[i],b=points[j],d=b.x.map((x,k)=>x-a.x[k]);
    const k=d.map(Math.abs).indexOf(Math.max(...d.map(Math.abs)));
    if(Math.abs(d[k])<tolerance)continue;
    const r=(target[k]-a.x[k])/d[k];
    consider([a,b],[1-r,r]);
  }
  if(target.length===3){
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)for(let k=j+1;k<points.length;k++){
      const a=points[i],b=points[j],c=points[k];
      const u=b.x[0]-a.x[0],v=b.x[1]-a.x[1],w=c.x[0]-a.x[0],z=c.x[1]-a.x[1];
      const det=u*z-v*w;
      if(Math.abs(det)<1e-14)continue;
      const x=target[0]-a.x[0],y=target[1]-a.x[1];
      const p=(x*z-y*w)/det,q=(y*u-x*v)/det;
      consider([a,b,c],[1-p-q,p,q]);
    }
  }
  return parts&&{h:value,parts};
}

export async function hull(ctx,frames){
  const {api,s,relax,warn}=ctx,P=s.pressureGPa,names=s.hullElements;
  const phases=api.table('hull_phases',['frame','candidate','fraction_B','fraction_C','enthalpy_eV_atom',
    'formation_eV_atom','envelope_eV_atom','above_hull_eV_atom','on_hull','converged']);
  const products=api.table('hull_products',['frame','candidate','product','product_frame','atom_fraction','cells_per_input']);
  const refs=api.table('hull_elements',['frame','element_index','atomic_number','candidate','mu_eV_atom']);
  const missing=api.table('hull_missing',['frame','missing_kind','count_A','count_B','count_C','required','available']);
  const totals=api.table('hull_relaxation',['frame','candidate','target_GPa','atoms','energy_eV','volume_A3',
    'residual_eV_A','stress_residual_GPa','converged']);
  const points=[];
  for(const [i,f] of frames.entries()){
    const {r,point,status,ok,stress}=await relax(f,P);
    const frame=api.segment([r],[{...point,stage:i+1}],status);
    const n=f.atoms.length,c=composition(species(f),names);
    points.push({id:i+1,frame,c,n,x:fractions(c),h:ok?(r.energy+r.volume*P/pressureFactor)/n:null,ok});
    totals.push([frame,i+1,P,n,r.energy,r.volume,point.residual,stress,+ok]);
  }
  const valid=points.filter(p=>p.ok);
  const chemical=names.map((e,i)=>{
    const pure=valid.filter(p=>p.x[i]===1).sort((a,b)=>a.h-b.h)[0];
    if(!pure)missing.push([null,1,...extend(names.map((_,k)=>+(k===i))),1,0]);
    refs.push([pure?.frame??null,i+1,elementStyle(e).z,pure?.id??null,pure?.h??null]);
    return pure?.h??null;
  });
  for(let i=0;i<names.length;i++)for(let j=i+1;j<names.length;j++){
    if(!valid.some(p=>p.c[i]>0&&p.c[j]>0&&p.c.filter(Boolean).length===2))
      missing.push([null,2,...extend(names.map((_,k)=>+(k===i||k===j))),1,0]);
  }
  for(const {c,requested} of readCompetitors(s.expected,names)){
    const available=valid.filter(p=>same(p.c,c)).length;
    if(available<requested)missing.push([null,3,...extend(c),requested,available]);
  }
  for(const p of points.filter(p=>!p.ok))missing.push([p.frame,4,...extend(p.c),1,0]);
  const complete=chemical.every(Number.isFinite);
  warn('matFiniteHull');
  if(!complete)warn('matNoEndmembers');
  if(missing.length)warn('matMissingPhases');
  // The unshifted mixture and the elemental baseline use the same per-atom
  // fractions. An additive constant for any element cancels identically.
  for(const p of points.slice().sort((a,b)=>a.x[1]-b.x[1])){
    const mix=complete&&p.ok?minimumMixture(valid,p.x):null;
    const baseline=mix?chemical.reduce((sum,v,i)=>sum+v*p.x[i],0):null;
    const excess=mix?Math.max(0,p.h-mix.h):null;
    phases.push([p.frame,p.id,p.x[1],p.x[2]??null,p.h,mix?p.h-baseline:null,mix?mix.h-baseline:null,
      excess,mix?+(excess<=tolerance):null,+p.ok]);
    if(excess>tolerance)for(const {phase,weight} of mix.parts)
      products.push([p.frame,p.id,phase.id,phase.frame,weight,weight*p.n/phase.n]);
  }
}
