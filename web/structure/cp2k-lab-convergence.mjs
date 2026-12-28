import {methodCheck} from './cp2k-lab-evidence.mjs';
// CP2K paired controls. Candidate drafts are returned without writing files.
import {DFT,SUB,SCF,args,one,get,child,value,enabled,only,sourceGrid,decimal,wrap,plan,insist,
  cleanToken,bounded,frameOf} from './cp2k-lab-source.mjs';

const upper=x=>String(x??'').toUpperCase();
const positive=(v,limit=1e8)=>bounded(v,1e-14,limit);
const list=x=>x?.trim().split(/[\s,]+/).filter(Boolean)??[];
const active=(s,k)=>enabled(child(s,k));
export function solverChecks(p,profile) {
  const out=[];
  // Only characterize combinations established with this executable series.
  // A keyword appearing in XML is insufficient evidence of compatibility.
  const confirmed=profile?.verified && profile.version==='2026.2';
  for (const scf of sourceGrid(p,SCF)) {
    const dft=scf.parent,ot=child(scf,'OT'),smear=child(scf,'SMEAR'),mos=one(scf,'ADDED_MOS');
    const k=child(dft,'KPOINTS'),diag=child(scf,'DIAGONALIZATION'),mix=child(scf,'MIXING');
    const added=args(mos).some(s=>decimal(s)!==0);
    const scheme=args(one(k,'SCHEME')).map(upper);
    const nonGamma=!!k && (scheme[0]==='MONKHORST-PACK'?scheme.slice(1).some(v=>+v>1):scheme[0]!=='GAMMA');
    const special=enabled(ot) && (enabled(one(ot,'ROTATION')) || enabled(one(ot,'ENERGIES')) || enabled(one(ot,'OCCUPATION_PRECONDITIONER')));
    const warn=(code,row,other,firm=true)=>out.push({code,row,other,level:confirmed && firm?'conflict':'review',
      detail:[scf.route,profile?.version??'?',value(row),value(other)].filter(Boolean).join(' · ')});
    if (enabled(ot)) {
      if (enabled(diag)) warn('ot-diag',ot.open,diag.open);
      if (enabled(mix)) warn('ot-mix',ot.open,mix.open,false);
      if (nonGamma) warn('ot-k',ot.open,k.open,scheme[0]==='MONKHORST-PACK');
      if (added) warn('ot-mos',ot.open,mos,!special && args(mos).every(s=>Number.isInteger(decimal(s)) && decimal(s)>0));
      if (enabled(smear)) warn(special?'ot-special':'ot-smear',ot.open,smear.open,false);
    }
    if (enabled(smear) && !added) warn('no-mos',smear.open,mos??scf.open,!special);
    if (!enabled(ot) && diag && !enabled(diag)) warn('no-solver',diag.open,ot?.open,false);
  }
  return out;
}
export function solverPlan(p,route,extra=4) {
  const s=only(p,SCF),d=only(p,DFT),op=plan(p);
  insist(['ot','diag'].includes(route),'请选择求解器。','Choose a solver.');
  if (route==='ot') {
    if (!active(s,'OT')) op.group(s,'OT',wrap('OT ON',['MINIMIZER CG']));
    for (const key of ['DIAGONALIZATION','SMEAR','MIXING']) if(active(s,key)) op.group(s,key);
    op.set(s,'ADDED_MOS',null);
    // The user must review a changed Brillouin zone explicitly in the diff.
    if (child(d,'KPOINTS')) op.group(d,'KPOINTS');
  } else {
    if (active(s,'OT')) op.group(s,'OT');
    if (!active(s,'DIAGONALIZATION')) op.group(s,'DIAGONALIZATION',wrap('DIAGONALIZATION ON',[]));
    if (active(s,'SMEAR') && !args(one(s,'ADDED_MOS')).some(v=>decimal(v)!==0))
      op.set(s,'ADDED_MOS',bounded(extra,1,5000,true));
  }
  return op.finish();
}
export function convergenceShape(snapshot) {
  const curve=snapshot?.curves?.at(-1),rows=curve?.rows??[],tail=rows.slice(-10);
  const values=tail.map(r=>r.residual),first=values[0],last=values.at(-1);
  const signs=values.slice(1).map((v,i)=>Math.sign(v-values[i]));
  const turns=signs.filter((s,i)=>i>0 && s*signs[i-1]<0).length;
  const span=values.length?Math.max(...values)-Math.min(...values):0;
  let state='unknown';
  if (curve?.converged===true) state='converged';
  else if (tail.length>=4 && values.every(Number.isFinite) && first>0) {
    if (span<first*0.05) state='stalled';
    else if (turns>=(tail.length-2)*0.65 && last>=first*0.5) state='oscillating';
    else if (last<first*0.7 && signs.filter(s=>s<0).length>=0.75*signs.length) state='falling';
  }
  return {state,rows,turns,span,first,last,count:tail.length};
}
export function scfExperiment(p,variable,newValue) {
  const s=only(p,SCF),op=plan(p);
  const owner={MAX_SCF:s,EPS_SCF:s,ALPHA:child(s,'MIXING'),STEPSIZE:child(s,'OT'),MINIMIZER:child(s,'OT')}[variable];
  insist(enabled(owner) && (variable!=='ALPHA' || !active(s,'OT')),'先核对该变量是否适用于当前求解器。','Check whether this variable applies to the current solver.');
  const v=upper(String(newValue).trim());
  if (variable==='MINIMIZER') insist(/^(CG|DIIS|SD|BROYDEN)$/.test(v),'请选择支持的最小化方法。','Choose a supported minimizer.');
  else if (variable==='MAX_SCF') bounded(v,1,100000,true);
  else positive(decimal(v),variable==='STEPSIZE'?10:1);
  const before=get(owner,variable);
  insist(variable==='MINIMIZER'?v!==upper(before):decimal(v)!==decimal(before),'对照值与原值相同。','Choose a different control value.');
  return op.set(owner,variable,v).finish();
}

function matchingGeometry(a,b) {
  if (!a?.geometry?.length || a.geometry.length!==b?.geometry?.length || a.cell?.length!==3 || b.cell?.length!==3) return false;
  const near=(x,y)=>x.length===y.length && x.every((n,i)=>Number.isFinite(n) && Math.abs(n-y[i])<=1e-9);
  return near(a.cell.flat(),b.cell.flat()) && a.geometry.every((v,i)=>{
    const w=b.geometry[i];
    return v.id===w.id && v.kind===w.kind && upper(v.element)===upper(w.element) && near(v.position,w.position);
  });
}
export function compareRuns(a,b,{requireForces=false}={}) {
  if (!a?.single || !b?.single || ![a.energy,b.energy].every(Number.isFinite)) return {state:'incomplete'};
  if (!matchingGeometry(a,b)) return {state:'structure'};
  const n=a.geometry.length;
  const ordered=r=>r.forces?.length===n && r.forces.every((v,i)=>v.id===i+1 &&
    (!v.element || v.element==='?' || upper(v.element)===upper(r.geometry[i].element)) &&
    v.vector?.length===3 && v.vector.every(Number.isFinite));
  const ok=ordered(a) && ordered(b);
  if (requireForces && !ok) return {state:'forces'};
  let force,stress;
  if (ok) {
    force=0;
    for (let j=0;j<n;j++) force=Math.max(force,Math.hypot(...a.forces[j].vector.map((v,i)=>b.forces[j].vector[i]-v)));
  }
  if ([a,b].every(r=>r.stress?.length===3 && r.stress.every(v=>v?.length===3 && v.every(Number.isFinite))))
    stress=Math.max(...a.stress.flat().map((v,i)=>Math.abs(v-b.stress.flat()[i])));
  return {state:'compared',energy:b.energy-a.energy,force,stress,n,seconds:b.seconds-a.seconds,peak:b.peak-a.peak};
}
export function gridAxis(values) {
  const a=typeof values==='string'?list(values):values;
  insist(a?.length>0 && a.length<=24,'每轴请选择 1–24 个截断值。','Choose 1–24 cutoffs per axis.');
  return [...new Set(a.map(v=>positive(decimal(v),1e6)))].sort((a,b)=>a-b);
}
export const gridId=(x,y)=>'C'+x+'_R'+y;
export function gridDesign(xs,ys,runs,thresholds={energy:1e-5}) {
  xs=gridAxis(xs);ys=gridAxis(ys);
  const keys=['energy','force','stress'].filter(key=>thresholds[key]!=null && thresholds[key]!=='');
  insist(keys.length>0,'请选择至少一个判据。','Select at least one criterion.');
  for (const key of keys) positive(decimal(thresholds[key]));
  const reference=gridId(xs.at(-1),ys.at(-1)),ref=runs.get(reference),points=[];
  const factor=bounded(thresholds.factor??1.2,1.01,3);
  const high=v=>Math.ceil(v*factor*10)/10,tx=high(xs.at(-1)),ty=high(ys.at(-1));
  const review=[[tx,ys.at(-1)],[xs.at(-1),ty],[tx,ty]].filter(([x,y])=>Math.max(x,y)<=1e6)
    .map(([x,y])=>({x,y,id:gridId(x,y)}));
  const fingerprints=new Map();
  for(const [id,r] of runs)if(r?.single){
    // Also catch the same numerical report with a changed header, host or timestamp.
    const key=JSON.stringify([r.grid,r.geometry,r.cell,r.energy,r.forces,r.stress,r.conditions]);
    for(const k of [key,r.hash].filter(Boolean)){
      if(!fingerprints.has(k))fingerprints.set(k,new Set());
      fingerprints.get(k).add(id);
    }
  }
  function evaluate(x,y,i,j){
    const id=gridId(x,y),run=runs.get(id),center=id===reference,diff=compareRuns(ref,run);
    const missing=keys.filter(k=>!Number.isFinite(diff[k]));
    const score=missing.length?null:Math.max(...keys.map(k=>Math.abs(diff[k])/decimal(thresholds[k])));
    const axes=[['cutoff',x,xs],['relative',y,ys]];
    const distance=(k,v)=>Math.abs(run.grid[k]-v);
    const fits=(k,v)=>distance(k,v)<=(run.resolution?.[k]??0.1)+1e-9;
    const evidence=methodCheck(ref?.conditions,run?.conditions);
    const peers=run?.single?[...new Set([run.hash,JSON.stringify([run.grid,run.geometry,run.cell,run.energy,run.forces,run.stress,run.conditions])]
      .flatMap(k=>[...fingerprints.get(k)??[]]))].filter(k=>k!==id):[];
    const rounded=run?.grid&&axes.some(([k,v,axis])=>axis.some(a=>a!==v&&fits(k,a)&&fits(k,v)));
    const state=!run?'missing':run.conflict?'conflict':!run.single?'failed':
      run.grid?.conflict||axes.some(([k,v])=>Number.isFinite(run.grid?.[k])&&!fits(k,v))?'grid-mismatch':
      axes.some(([k])=>!(run.grid?.[k]>0&&Number.isFinite(run.grid[k])))?'unverified':
      peers.length?'duplicate':rounded?'rounded':!ref?.single?'reference':
      evidence.state!=='consistent'?evidence.state:diff.state!=='compared'?diff.state:
      missing.length?'unknown':center?'anchor':score<=1?'pass':'over';
    const ruledOut=['grid-mismatch','reference','method-mismatch','failed','conflict'].includes(state);
    return {id,x,y,i,j,state,diff:ruledOut?{state}:diff,missing,score:ruledOut?null:score,
      seconds:run?.seconds,grid:run?.grid,peers,rounded,evidence};
  }
  for(const [i,x] of xs.entries())for(const [j,y] of ys.entries())points.push(evaluate(x,y,i,j));
  const anchor=points.at(-1);
  const checks=review.map(({x,y})=>evaluate(x,y));
  const reliability=anchor.state!=='anchor'?'reference':checks.some(q=>q.state==='over')?'unstable':
    checks.length===3&&checks.every(q=>q.state==='pass')?'verified':checks.some(q=>q.state!=='missing')?'pending':'unchecked';
  if(anchor.state!=='anchor')for(const q of [...points,...checks])if(['pass','over'].includes(q.state))q.state='reference';
  const possible=points.filter(q=>q.state==='pass' && anchor.state==='anchor');
  const frontier=points.filter(q=>q.state==='missing');
  const cost=q=>q.x*q.y;
  for (const q of frontier) {
    const around=points.filter(r=>Math.abs(q.i-r.i)+Math.abs(q.j-r.j)===1 && ['over','pass','anchor'].includes(r.state));
    q.rank=q.id===reference?1e6:around.length+3*Number(around.some(r=>r.state==='over') && around.some(r=>r.state!=='over'))+
      around.reduce((s,r)=>s+1/(1+Math.abs(r.score-1)),0);
  }
  // Prefer a lower-cost measured point. Never count the reference itself.
  const sorted=possible.sort((a,b)=>(a.seconds??Infinity)-(b.seconds??Infinity)||cost(a)-cost(b));
  const next=frontier.filter(r=>r.rank>0).sort((a,b)=>b.rank-a.rank||cost(a)-cost(b)).slice(0,3);
  return {xs,ys,points,reference,anchor,checks,reliability,recommend:['verified','unchecked'].includes(reliability)?sorted[0]:undefined,next};
}
export function gridDraft(p,x,y,{stress=false}={}) {
  const op=plan(p),d=only(p,DFT),grid=child(d,'MGRID'),f=only(p,'FORCE_EVAL');
  const fields={CUTOFF:'[Ry] '+positive(x),REL_CUTOFF:'[Ry] '+positive(y)};
  if(grid) for (const [k,v] of Object.entries(fields)) op.set(grid,k,v);
  else op.append(d,wrap('MGRID',Object.entries(fields).map(v=>v.join(' '))));
  return forComparison(p,op,stress);
}
export function forComparison(p,op,stress=false) {
  const g=only(p,'GLOBAL'),f=only(p,'FORCE_EVAL');
  op.set(g,'RUN_TYPE','ENERGY_FORCE').set(g,'PRINT_LEVEL','MEDIUM',['IOLEVEL']);
  if(stress)op.set(f,'STRESS_TENSOR','ANALYTICAL');
  const print=child(f,'PRINT'),out=wrap('FORCES ON',['FILENAME __STD_OUT__']);
  const pressure=stress?wrap('STRESS_TENSOR ON',['FILENAME __STD_OUT__']):[];
  if (print) {
    op.group(print,'FORCES',out);
    if (stress) op.group(print,'STRESS_TENSOR',pressure);
  } else op.append(f,wrap('PRINT',[...out,...pressure]));
  return op.finish();
}
export function admmPair(p,auxiliary,file='BASIS_ADMM') {
  const d=only(p,DFT),kinds=sourceGrid(p,SUB+'/KIND'),hf=only(p,DFT+'/XC/HF');
  insist(enabled(hf) && decimal(get(hf,'FRACTION')??'1')>0 && kinds.length,'需先明确启用杂化交换和 KIND。','Enable hybrid exchange and supply KIND definitions first.');
  insist(cleanToken(file) && file[0]!=='/','请提供基组文件的相对路径。','Use a relative basis file path.');
  insist(new Set(kinds.map(k=>upper(k.args[0]))).size===kinds.length,'请先处理重复 KIND。','Resolve duplicate KIND sections first.');
  const full=plan(p),aux=plan(p);
  const section='AUXILIARY_DENSITY_MATRIX_METHOD';
  if (child(d,section)) full.group(d,section);
  if (!active(d,section)) aux.group(d,section,wrap(section,['METHOD BASIS_PROJECTION','ADMM_PURIFICATION_METHOD NONE','EXCH_CORRECTION_FUNC PBEX']));
  if (!d.rows.some(r=>r.key==='BASIS_SET_FILE_NAME' && args(r).includes(file))) aux.append(d,['BASIS_SET_FILE_NAME '+file]);
  const entries=[];
  for (const k of kinds) {
    const name=k.args[0],old=k.rows.filter(r=>r.key==='BASIS_SET' && /^AUX_FIT$/i.test(args(r)[0]));
    const basis=typeof auxiliary==='string'?auxiliary:auxiliary[name];
    insist(old.length<=1 && cleanToken(basis) && !basis.includes('/'),'请为 '+name+' 明确选择一个辅助基组。','Choose one auxiliary basis for '+name+'.');
    const q=/-q(\d+)$/i.exec(get(k,'POTENTIAL')??'')?.[1],a=/-q(\d+)$/i.exec(basis)?.[1];
    insist(!q || !a || q===a,'辅助基组与价电子数不匹配。','Auxiliary valence mismatch.');
    if (old.length) {full.drop(old[0]);aux.value(old[0],'AUX_FIT '+basis);}
    else aux.append(k,['BASIS_SET AUX_FIT '+basis]);
    entries.push({name,basis,file});
  }
  return {full:forComparison(p,full),aux:forComparison(p,aux),entries};
}
