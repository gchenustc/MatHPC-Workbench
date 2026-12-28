// Neutral, fixed-cell defects. Formation energies use E_def - E_bulk - ΣΔn μ.
// The four-term binding cycle cancels both reservoirs at identical composition.
// https://cpb.cpsjournals.org/article/2020/2032/cpb_29_6_066103.html
import {potentials} from './energy-calculator.mjs';
import {add,imagesWithinSolver,norm} from './periodic-distance.mjs';
import {atomNumber,fail,number} from './potential-study.mjs';
import {list,mean,scale} from './potential-finite-t-common.mjs';
import {distance,guardBudget,lines,relaxationConfig,valuesInLine,vector} from './potential-materials-common.mjs';

function elementAt(f,s,doped){
  const host=f.atoms[atomNumber(s.site,f.atoms.length)-1].element;
  if(doped&&(!potentials[s.model].elements.includes(s.element)||s.element===host))
    fail('请指定模型支持且与原位不同的掺杂元素。','Specify a supported dopant different from the original atom.');
  return host;
}
function mu(text){
  if(!text?.trim())fail('请填写同一势对应的化学势。','Enter chemical potentials for this model.');
  return number(valuesInLine(text,1)[0],-1e6,1e6,'化学势','Chemical potential');
}
function repeats(f,s){
  const rows=lines(s.sizes);
  const sizes=rows.length>1?rows.map(row=>valuesInLine(row,3,true)):list(s.sizes,1,128,12).map(k=>[k,k,k]);
  if(sizes.length<2||sizes.length>12||sizes.some((v,i)=>{
    const n=f.atoms.length*v[0]*v[1]*v[2];
    return n<2||n>128||v.some((x,j)=>!Number.isSafeInteger(x)||x<1||i&&x<sizes[i-1][j])||
      i&&v.every((x,j)=>x===sizes[i-1][j]);
  }))fail('请给出 2 至 12 个逐级扩大的正整数超胞，每个 2 至 128 个原子。',
    'Use 2–12 increasing integer repeat sets, each with 2–128 atoms. Do not reduce any axis.');
  return sizes;
}
export function replicate(f,v){
  const cell=f.cell.map((a,j)=>scale(a,v[j])),atoms=[];
  for(let i=0;i<v[0];i++)for(let j=0;j<v[1];j++)for(let k=0;k<v[2];k++){
    const shift=vector(f.cell,[i,j,k]);
    for(const a of f.atoms)atoms.push({id:atoms.length+1,element:a.element,position:add(a.position,shift)});
  }
  return {...f,cell,atoms};
}
export function periodicSpacing(f){
  let spacing=Math.min(...f.cell.map(v=>norm(v))),count=0;
  imagesWithinSolver(f.cell,f.pbc)([0,0,0],spacing,x=>{
    if(x.length>0)spacing=Math.min(spacing,x.length);
  },()=>{
    if(++count>50000)fail('晶胞倾斜或长宽比过大，请约化后重算。','Reduce the highly skewed or elongated lattice first.');
  });
  return spacing;
}
const substitute=(f,s)=>({...f,atoms:f.atoms.map((a,i)=>i===s.site-1?{...a,element:s.element}:a)});
const remove=(f,row)=>({...f,atoms:f.atoms.filter((_,i)=>row!==i+1)});
export function sizesPlan(f,s){
  const doped=s.change==='substitution';
  s.hostSpecies=elementAt(f,s,doped);
  if(!doped&&s.reservoir==='bulk'){
    if(f.atoms.some(a=>a.element!==s.hostSpecies))
      fail('化合物空位需要手动填写移出元素的化学势。','A vacancy in a compound requires a user-supplied reservoir.');
  }else{
    mu(s.muHost);
    if(doped)mu(s.muGuest);
  }
  s.repeats=repeats(f,s);
  const max=replicate(f,s.repeats.at(-1));
  relaxationConfig(max,s);
  const cells=s.repeats.length,n=max.atoms.length;
  const work=cells*2*(s.steps+1);
  guardBudget(n*work,cells*4,n*cells*4);
  return work;
}
export function shellSites(f,s){
  const distanceTo=distance(f),centre=f.atoms[s.site-1].position,possible=[];
  f.atoms.forEach((a,i)=>{
    if(i!==s.site-1&&a.element===s.vacancySpecies)possible.push({site:i+1,d:distanceTo(a.position,centre)});
  });
  const shells=[];
  for(const x of possible.sort((a,b)=>a.d-b.d||a.site-b.site)){
    if(x.d<1e-6)fail('周期位点重叠，请检查坐标。','Check for overlapping periodic sites.');
    if(!shells.length||x.d-shells.at(-1)[0].d>s.shellTolerance+1e-10){
      if(shells.length===s.shells)break;
      shells.push([]);
    }
    shells.at(-1).push(x);
  }
  return shells;
}
export function bindingPlan(f,s){
  const n=f.atoms.length;
  s.hostSpecies=elementAt(f,s,true);
  s.vacancySpecies||=s.hostSpecies;
  relaxationConfig(f,s);
  const count=shellSites(f,s).flat().length;
  if(!count)fail('没有可移除的目标元素位点。替位和空位须位于不同行。',
    'No eligible vacancy sites. The substituted and removed rows must differ.');
  const runs=2+2*count,work=runs*(s.steps+1);
  guardBudget(n*work,runs*2,n*runs*2);
  return work;
}

function optimizer(ctx){
  const {api,s,relax,warn}=ctx;
  const rows=api.table('cell_relaxations',['frame','initial_frame','cell_index','system_kind','vacancy_row','atoms',
    'initial_eV','energy_eV','relaxation_eV','residual_eV_A','max_drift_A','converged','site_retained']);
  return async(f,index,kind,vacancy=null)=>{
    const {start,r,point,ok,status}=await relax(f);
    const initial=api.segment([start],[{step:0,stage:kind}]);
    const frame=api.segment([r],[{...point,stage:kind}],status);
    const d=distance(f);
    const drift=Math.max(...r.frame.atoms.map((a,i)=>d(a.position,f.atoms[i].position)));
    const retained=drift<=s.driftLimit;
    rows.push([frame,initial,index,kind,vacancy,f.atoms.length,start.energy,r.energy,r.energy-start.energy,
      point.residual,drift,+ok,+retained]);
    if(!retained)warn('matDrift');
    return {frame,initial,frozen:start.energy,energy:r.energy,valid:ok&&retained,ok,drift,n:f.atoms.length};
  };
}
export async function sizeSeries(ctx,f){
  const {api,s,warn}=ctx,solve=optimizer(ctx);
  const results=api.table('size_series',['frame','pristine_frame','cell_index','na','nb','nc','atoms','periodic_spacing_A',
    'mu_removed_eV','mu_added_eV','frozen_formation_eV','relaxed_formation_eV','adjacent_change_eV','within_tolerance','usable']);
  const items=[];
  warn('matFiniteCell');
  for(const [i,v] of s.repeats.entries()){
    const cell=replicate(f,v),vacancy=s.change==='vacancy',spacing=periodicSpacing(cell);
    const pure=await solve(cell,i+1,1);
    const defect=await solve(vacancy?remove(cell,s.site):substitute(cell,s),i+1,vacancy?3:2,vacancy?s.site:null);
    items.push({pure,defect,spacing,v});
  }
  const largest=items.at(-1).pure;
  const removed=s.reservoir==='bulk'?(largest.valid?largest.energy/largest.n:null):mu(s.muHost);
  const added=s.change==='vacancy'?null:mu(s.muGuest);
  if(removed===null)warn('matMuMissing');
  let previous=null;
  for(const [i,{pure,defect,spacing,v}] of items.entries()){
    const valid=pure.valid&&defect.valid&&removed!==null;
    const formation=key=>defect[key]-pure[key]+removed-(added??0);
    const relaxed=valid?formation('energy'):null;
    const delta=valid&&previous!==null?Math.abs(relaxed-previous):null;
    results.push([defect.frame,pure.frame,i+1,...v,pure.n,spacing,removed,added,removed!==null?formation('frozen'):null,
      relaxed,delta,delta===null?null:+(delta<=s.sizeTolerance),+valid]);
    previous=relaxed;
  }
}
export async function binding(ctx,f){
  const {api,s,warn}=ctx,solve=optimizer(ctx);
  const pairs=api.table('binding_pairs',['frame','pristine_frame','doped_frame','vacancy_frame','shell_index',
    'vacancy_row','separation_A','frozen_binding_eV','binding_eV','usable']);
  const overview=api.table('binding_shells',['frame','shell_index','shortest_A','longest_A','tested_sites','usable_sites',
    'lowest_eV','mean_binding_eV','highest_eV','favored_site']);
  const pure=await solve(f,1,1),dopedCell=substitute(f,s),doped=await solve(dopedCell,1,2);
  const shells=shellSites(f,s);
  warn('matShells');
  if(shells.length<s.shells)warn('matFewerShells');
  for(const [i,sites] of shells.entries()){
    const accepted=[];
    for(const {site,d} of sites){
      const vacancy=await solve(remove(f,site),1,3,site);
      const pair=await solve(remove(dopedCell,site),1,4,site);
      const valid=[pure,doped,vacancy,pair].every(x=>x.valid);
      const value=key=>doped[key]+vacancy[key]-pair[key]-pure[key];
      const e=valid?value('energy'):null;
      pairs.push([pair.frame,pure.frame,doped.frame,vacancy.frame,i+1,site,d,value('frozen'),e,+valid]);
      if(valid)accepted.push({e,site,frame:pair.frame});
    }
    accepted.sort((a,b)=>b.e-a.e);
    const best=accepted[0];
    const unique=best&&(!accepted[1]||best.e-accepted[1].e>1e-10);
    overview.push([best?.frame??null,i+1,sites[0].d,sites.at(-1).d,sites.length,accepted.length,
      accepted.at(-1)?.e??null,mean(accepted.map(x=>x.e)),best?.e??null,unique?best.site:null]);
  }
}
