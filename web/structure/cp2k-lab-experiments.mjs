// Finite experiments on the user's draft. The WSL bridge enforces limits again
// on the host side and runs each variant in a clean, private directory.
import {SCF,SUB,DFT,child,only,one,get,args,enabled,plan,wrap,sourceGrid,decimal,cleanToken,insist,
  frameOf,bounded,parseDraft,value} from './cp2k-lab-source.mjs';
import {trialDraft,trialOutcome,runTarget} from './cp2k-lab-target.mjs';
import {solverChecks,solverPlan,compareRuns,gridDraft} from './cp2k-lab-convergence.mjs';
import {methodCheck} from './cp2k-lab-evidence.mjs';
import {restartEvidence,freshGuess} from './cp2k-lab-dynamics.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';
import {digest} from './cp2k-lab-scans.mjs';

export const reparse=(p,files)=>parseDraft(p.main,files,p.schema);
const upper=v=>String(v??'').toUpperCase();
const values=text=>String(text).trim().split(/[\s,;]+/).filter(Boolean);
export function numericList(text,min,max,integer=false,limit=32){
  const items=[...new Set(values(text).map(v=>bounded(v,min,max,integer)))];
  insist(items.length&&items.length<=limit,'请填写 1–'+limit+' 个不同值。','Enter 1–'+limit+' different values.');
  return items;
}
export function budget(o={}){
  return {threads:bounded(o.threads??1,1,4,true),seconds:bounded(o.seconds??45,1,180,true),
    memory:bounded(o.memory??4096,512,4096,true),disk:bounded(o.disk??128,4,256,true),
    total:bounded(o.total??240,1,900,true)};
}
export async function solverSeries(p,o={}){
  const candidates=[],seen=new Set();
  const base=await trialDraft(p,'ENERGY_FORCE');
  const scf=only(base,SCF),k=child(only(base,DFT),'KPOINTS');
  const canOT=!enabled(child(scf,'SMEAR'))&&!k&&!args(one(scf,'ADDED_MOS')).some(x=>decimal(x)!==0);
  async function add(id,files){
    const q=await reparse(base,files);
    const body=q.expanded.replace(/\s+/g,' ');
    if(seen.has(body)||solverChecks(q).length)return;
    seen.add(body);candidates.push({id,q});
  }
  await add('current',base.files);
  if(canOT){
    const q=await reparse(base,solverPlan(base,'ot')),ot=child(only(q,SCF),'OT');
    for(const [min,pre] of [['CG','FULL_SINGLE_INVERSE'],['DIIS','FULL_SINGLE_INVERSE'],['CG','FULL_ALL']])
      await add(min+'-'+pre,plan(q).set(ot,'MINIMIZER',min).set(ot,'PRECONDITIONER',pre).finish());
  }
  const q=await reparse(base,solverPlan(base,'diag')),s=only(q,SCF);
  for(const num of numericList(o.alpha??'0.15 0.4',1e-6,1,false,4)){
    const op=plan(q).group(s,'MIXING',wrap('MIXING ON',['METHOD PULAY_MIXING','ALPHA '+num]));
    await add('PULAY-'+num,op.finish());
  }
  insist(candidates.length>0,'请先处理求解器冲突。','Resolve solver conflicts first.');
  return {candidates,canOT};
}
export async function seriesRun({preflight,config,profile},series,limits,{stop=()=>false,report=()=>{},clock=()=>performance.now(),previous=[]}={}){
  insist(profile?.verified&&config.mode==='wsl','先读取 WSL 目标参数表。','Read the WSL target schema first.');
  const start=clock(),rows=[],o=budget(limits);
  insist(series.length>0&&series.length<=16,'每次试算最多 16 个任务。','Use 1–16 trials at a time.');
  for(const [i,{id,q,threads=o.threads}] of series.entries()){
    const prior=previous.find(x=>x.id===id&&x.input===q.expanded&&x.result.state==='success'&&x.threads===threads);
    if(prior){rows.push(prior);continue;}
    const left=Math.floor(o.total-(clock()-start)/1000);
    if(left<=0||stop())break;
    report(i,series.length,id,rows);
    let result;
    try{
      const r=await runTarget(preflight.check,config,'trial',q,{...o,threads,profile,seconds:Math.min(left,o.seconds)});
      result=trialOutcome('ENERGY_FORCE',r);
    }catch(e){result={state:'error',context:e.message,log:'',energies:[],iterations:[]};}
    rows.push({id,threads,result,input:q.expanded});
    report(i+1,series.length,id,rows);
  }
  return rows;
}
export function benchmark(rows,energyTol=1e-5,forceTol=1e-4){
  const valid=rows.map(r=>r.result.state==='success'?cp2kProbeTables(r.result.log):null);
  const anchor=valid.find(r=>r?.single);
  const compared=rows.map((q,i)=>{
    const diff=compareRuns(anchor,valid[i],{requireForces:true});
    const score=diff.state==='compared'?Math.max(Math.abs(diff.energy)/energyTol,diff.force/forceTol):NaN;
    return {...q,diff,score};
  });
  const successes=compared.filter(r=>r.result.state==='success');
  const missing=successes.find(r=>r.diff.state!=='compared');
  const pool=successes.filter(r=>Number.isFinite(r.result.seconds)&&r.result.seconds>0);
  const status=successes.length<2?'insufficient':missing?missing.diff.state:
    successes.some(r=>r.score>1)?'over':pool.length<2?'timing':'agree';
  const allAgree=status==='agree'||status==='timing';
  const best=status==='agree'?pool.sort((a,b)=>a.result.seconds-b.result.seconds)[0]:null;
  return {compared,best,allAgree,status};
}

const axes=['cutoff','relative','eps','mesh','basis'];
const basisOf=(kind,token)=>{
  const rows=kind.rows.filter(r=>['BASIS_SET','BASIS'].includes(r.key)&&
    (args(r).length===1||upper(args(r)[0])==='ORB'));
  insist(rows.length===1,'每个 KIND 需唯一的轨道基组。','Supply one orbital basis per KIND.');
  const before=args(rows[0]).at(-1);
  const next=token==='keep'?before:token;
  insist(cleanToken(next)&&!next.includes('/'),'请核对基组名称。','Review the basis name.');
  return {row:rows[0],name:next,replacement:(args(rows[0]).length>1?'ORB ':'')+next};
};
function basisNames(kinds,option){
  if(!option.includes(':'))return kinds.map(k=>basisOf(k,option));
  const pairs=option.split(',').map(x=>x.trim().split(':'));
  const names=new Map(pairs);
  insist(names.size===pairs.length&&names.size===kinds.length&&pairs.every(x=>x.length===2)&&kinds.every(k=>names.has(k.args[0])),
    '按 KIND 逐个指定基组，例如 O:DZVP-MOLOPT-GTH,H:DZVP-MOLOPT-GTH。','Specify a basis for every KIND, e.g. O:DZVP-MOLOPT-GTH,H:DZVP-MOLOPT-GTH.');
  return kinds.map(k=>basisOf(k,names.get(k.args[0])));
}
const keyOf=v=>axes.map(a=>v[a]).join('|');
export function jointDesign(p,o){
  const frame=frameOf(p),dft=only(p,DFT),kinds=sourceGrid(p,SUB+'/KIND'),kp=child(dft,'KPOINTS');
  insist(kinds.length>0,'未找到 KIND。','Missing KIND definitions.');
  const asc=(a,b)=>a-b;
  const settings={
    cutoff:numericList(o.cutoff,0.1,1e6).sort(asc),relative:numericList(o.relative,0.1,1e6).sort(asc),
    eps:numericList(o.eps,1e-14,0.1).sort((a,b)=>b-a),
    mesh:[...new Set(values(o.mesh).map(m=>m.toLowerCase().replace(/×/g,'x')))],
    basis:[...new Set(o.basis.split(';').map(x=>x.trim()).filter(Boolean))]
  };
  insist(settings.mesh.length&&settings.basis.length&&Object.values(settings).reduce((n,r)=>n*r.length,1)<=256,
    '请填写所有维度，每批最多 256 个组合。','Specify all axes. Use up to 256 cases per batch.');
  const explicit=settings.mesh.some(x=>x!=='keep');
  for(const mesh of settings.mesh){
    if(mesh==='keep'){
      insist(!explicit,'不能混用 keep 和显式 k 网格。','Do not mix keep with explicit meshes.');continue;
    }
    const a=mesh.split('x');
    insist(a.length===3&&a.every((x,i)=>/^[1-9]\d?$/.test(x)&&(frame.pbc[i]||+x===1))&&frame.pbc.some(Boolean),
      '请填写如 2x2x1 的网格，非周期轴只能为 1。','Use meshes like 2x2x1. Non-periodic axes require 1.');
  }
  const existing=args(one(kp,'SCHEME'));
  const keptMesh=upper(existing[0])==='MONKHORST-PACK'?existing.slice(1).join('x'):kp&&upper(existing[0])!=='GAMMA'?'unknown':'gamma';
  const cases=[];
  for(const cutoff of settings.cutoff)for(const relative of settings.relative)for(const eps of settings.eps)
    for(const mesh of settings.mesh)for(const basis of settings.basis){
      const v={cutoff,relative,eps,mesh,basis};
      const names=basisNames(kinds,basis).map(x=>x.name);
      cases.push({...v,key:keyOf(v),id:'WBJ'+String(cases.length+1).padStart(4,'0'),names,kmesh:mesh==='keep'?keptMesh:mesh});
    }
  insist(new Set(cases.map(x=>JSON.stringify([x.names,x.kmesh,x.cutoff,x.relative,x.eps]))).size===cases.length,
    '存在相同的有效参数组合。','Repeated effective parameter combination.');
  return {settings,frame,cases,explicit,reference:cases.at(-1)};
}
export async function experimentInput(p,q,stress=false){
  const copy=await reparse(p,gridDraft(p,q.cutoff,q.relative,{stress})),scf=only(copy,SCF),op=plan(copy);
  op.set(only(copy,'GLOBAL'),'PROJECT',q.id,['PROJECT_NAME']).set(scf,'EPS_SCF',q.eps);
  const kinds=sourceGrid(copy,SUB+'/KIND');
  if(q.basis!=='keep')for(const item of basisNames(kinds,q.basis))op.value(item.row,item.replacement);
  if(q.mesh!=='keep'){
    op.group(only(copy,DFT),'KPOINTS',wrap('KPOINTS',['SCHEME MONKHORST-PACK '+q.mesh.split('x').join(' ')]));
    if(child(scf,'OT'))op.group(scf,'OT');
    if(!enabled(child(scf,'DIAGONALIZATION')))op.group(scf,'DIAGONALIZATION',wrap('DIAGONALIZATION ON',[]));
  }
  const next=await reparse(copy,op.finish());
  insist(!next.error&&!solverChecks(next).length,'请先处理求解器与采样设置。','Review solver and sampling settings first.');
  return next.files;
}
export async function experimentFiles(p,cases,stress=false,onProgress=()=>{}){
  const sets=[];
  const bytes=[...p.files.values()].reduce((n,t)=>n+t.length,0);
  insist(bytes*cases.length<=64*1024**2,'批次过大，请按一个参数分组。','Split large batches by an axis.');
  for(const [i,q] of cases.entries()){
    const files=await experimentInput(p,q,stress);
    const meta={...q,main:p.main,inputHash:await digest(JSON.stringify([...files]))};
    const name='wb-experiment.json';
    insist(!files.has(name),'清单重名。','Manifest name collision.');
    sets.push([q.id,files.set(name,JSON.stringify(meta,null,2)+'\n')]);onProgress(i+1,cases.length);
  }
  return sets;
}
export function observedSettings(r){
  const re=/K-Point grid\s+(\d+)\s+(\d+)\s+(\d+)/i;
  const k=r.conditions?.kpoints?.find(x=>re.test(x));
  return {eps:decimal(r.conditions?.scf?.[0]?.split(/\s+/).at(-1)),
    mesh:k?k.match(re).slice(1).join('x'):r.conditions?.kpoints?.length?'unknown':'gamma',
    names:r.conditions?.basis?.filter(x=>/^Orbital /i.test(x)).map(x=>x.split(' ').at(-1))??[]};
}
const match=(a,b,tolerance)=>a.length===b.length&&a.every((v,i)=>Number.isFinite(v)&&Math.abs(v-b[i])<=tolerance);
export function sameRunFrame(frame,r,tol=1e-5){
  const g=r?.geometry;
  return !!(frame&&g?.length===frame.atoms.length&&g.length&&r.cell?.length===3&&
    match(r.cell.flat(),frame.cell.flat(),tol)&&g.every((a,i)=>a.id===i+1&&upper(a.element)===upper(frame.atoms[i].element)&&match(a.position,frame.atoms[i].position,tol)));
}
export function indexRuns(files){
  const runs=new Map(),textSeen=new Map(),unknown=[];
  for(const f of files){
    const r=f.run??cp2kProbeTables(f.text),name=f.name.replace(/\.(log|txt|out)$/i,'');
    const id=/^WB[JUMS]\d+$/.test(name)?name:r.project;
    if(!id){unknown.push(f.name);continue;}
    const summary=JSON.stringify([r.conditions,r.geometry,r.grid,r.energy,r.forces,r.stress]);
    const copy={...r,name:f.name,source:f,conflict:r.conflict||runs.has(id)};
    if(r.single&&textSeen.has(summary)&&textSeen.get(summary)!==id){
      copy.duplicate=true;runs.get(textSeen.get(summary)).duplicate=true;
    }
    if(r.single)textSeen.set(summary,id);
    runs.set(id,copy);
  }
  return {runs,unknown};
}
export function experimentReview(design,files,limits={}){
  const {cases,reference:ref,frame,settings}=design,{runs,unknown}=indexRuns(files);
  const tolerances={energy:bounded(limits.energy??1e-5,1e-14,1e6)};
  if(limits.force!=='')tolerances.force=bounded(limits.force??1e-4,1e-14,1e6);
  if(limits.stress)tolerances.stress=bounded(limits.stress,1e-12,1e6);
  const varying=['basis','mesh','eps'].filter(k=>settings[k].length>1).map(k=>({eps:'scf',mesh:'kpoints',basis:'basis'})[k]);
  const records=cases.map(q=>{
    const run=runs.get(q.id);
    if(!run)return {...q,state:'missing'};
    const measured=observedSettings(run);
    const gridMatch=['cutoff','relative'].every(k=>Number.isFinite(run.grid?.[k])&&
      Math.abs(run.grid[k]-q[k])<=(run.resolution?.[k]??0)+1e-9&&
      settings[k].filter(v=>Math.abs(run.grid[k]-v)<=(run.resolution?.[k]??0)+1e-9).length===1);
    const state=run.conflict?'conflict':run.duplicate?'duplicate':!run.single?'failed':run.project!==q.id?'project':
      !sameRunFrame(frame,run)?'structure':run.grid?.conflict||!gridMatch?'grid-mismatch':
      measured.eps!==q.eps||!Number.isFinite(measured.eps)||measured.mesh!==q.kmesh||q.kmesh==='unknown'||
      measured.names.length!==q.names.length||measured.names.some((x,i)=>x!==q.names[i])?'settings':'ready';
    return {...q,run,state,measured};
  });
  const anchor=records.at(-1);
  const valid=[];
  for(const q of records){
    if(q.state!=='ready')continue;
    const diff=compareRuns(anchor.run,q.run);
    const evidence=methodCheck(anchor.run?.conditions,q.run.conditions,varying);
    const missing=Object.keys(tolerances).filter(k=>!Number.isFinite(diff[k]));
    if(anchor.state!=='ready'&&anchor.state!=='anchor')q.state='reference';
    else if(evidence.state!=='consistent'){q.state=evidence.state;q.evidence=evidence;}
    else if(diff.state!=='compared'||missing.length)q.state='unknown';
    else{
      q.diff=diff;q.score=Math.max(...Object.keys(tolerances).map(k=>Math.abs(diff[k])/tolerances[k]));
      q.state=q.id===ref.id?'anchor':q.score<=1?'pass':'over';valid.push(q);
    }
  }
  if(anchor.state!=='anchor'){
    for(const q of valid){q.state='reference';delete q.score;delete q.diff;}valid.length=0;
  }
  const unexpected=[...unknown,...[...runs].filter(([id])=>!cases.some(x=>id===x.id)).map(([,r])=>r.name)];
  return {records,anchor,valid,tolerances,unexpected};
}


// Rank adjacent measured intervals in units of the requested tolerances.
// Categorical axes are never interpolated. Frozen IDs are retained in a queue.
export function refineExperiments({records,valid,tolerances},amount=6){
  bounded(amount,1,64,true);
  const proposals=new Map(),seen=new Map(records.map(r=>[r.key,r]));
  function propose(q,score,axis,parents){
    if(!q||proposals.get(q.key)?.priority>=score)return;
    const {cutoff,relative,eps,mesh,basis,names,kmesh}=q;
    proposals.set(q.key,{id:q.id,key:q.key,cutoff,relative,eps,mesh,basis,names,kmesh,axis,priority:score,parents});
  }
  const missing=records.filter(q=>q.state==='missing');
  if(records.at(-1).state==='missing')propose(records.at(-1),Number.MAX_SAFE_INTEGER,'reference',[]);
  for(const axis of axes){
    const groups=new Map();
    for(const q of valid){
      const k=axes.filter(a=>a!==axis).map(a=>q[a]).join('|');
      if(!groups.has(k))groups.set(k,[]);groups.get(k).push(q);
    }
    const choices=[...new Set(records.map(q=>q[axis]))];
    if(['eps','cutoff','relative'].includes(axis))choices.sort((a,b)=>a-b);
    const index=q=>choices.indexOf(q[axis]);
    for(const group of groups.values()){
      group.sort((a,b)=>index(a)-index(b));
      for(const [i,hi] of group.entries()){
        if(!i)continue;
        const lo=group[i-1],diff=compareRuns(lo.run,hi.run);
        const score=Math.max(...Object.keys(tolerances).map(k=>Math.abs(diff[k])/tolerances[k]));
        if(!Number.isFinite(score)||score<=1)continue;
        const parents=[lo.id,hi.id],mid=choices.slice(index(lo)+1,index(hi));
        if(mid.length){
          const key=keyOf({...lo,[axis]:mid[Math.floor(mid.length/2)]}),next=seen.get(key);
          if(next?.state==='missing')propose(next,score,axis,parents);
          continue;
        }
        if(axis==='mesh'||axis==='basis')continue;
        const x=axis==='eps'?Number(Math.sqrt(lo.eps*hi.eps).toPrecision(3)):Math.round((lo[axis]+hi[axis])*5)/10;
        if(x<=lo[axis]||x>=hi[axis])continue;
        const q={...lo,[axis]:x,id:null};q.key=keyOf(q);
        if(!seen.has(q.key))propose(q,score,axis,parents);
      }
    }
  }
  // Keep the next few unmeasured one-axis neighbours of the reference available.
  const ref=records.at(-1);
  for(const q of missing)if(axes.filter(k=>q[k]!==ref[k]).length===1)propose(q,0,'neighbor',[ref.id]);
  const result=[...proposals.values()].sort((a,b)=>b.priority-a.priority).slice(0,amount);
  let index=Math.max(...records.map(r=>+r.id.slice(3)));
  for(const q of result)if(!q.id)q.id='WBJ'+String(++index).padStart(4,'0');
  return result;
}
export function extendDesign(d,more){
  const cases=[...d.cases],settings=structuredClone(d.settings);
  for(const q of more){
    if(cases.some(x=>x.key===q.key))continue;
    insist(!cases.some(x=>x.id===q.id)&&cases.length<256,'组合数量已达上限或编号重复。','Case limit reached or duplicate ID.');
    cases.splice(-1,0,q);
    for(const k of axes)if(!settings[k].includes(q[k]))settings[k].push(q[k]);
  }
  return {...d,cases,settings};
}

export function forecast(samples,{steps=1,threads=1,repeat=1,margin=25,perStep=0,concurrent=1}={}){
  steps=bounded(steps,1,1e8,true);threads=bounded(threads,1,65536,true);repeat=bounded(repeat,1,1e6,true);
  margin=1+bounded(margin,0,1000)/100;perStep=bounded(perStep,0,1e8);
  concurrent=bounded(concurrent,1,repeat,true);
  const byCount=new Map();
  for(const x of samples){
    const k=bounded(x.threads,1,65536,true);
    const value={s:bounded(x.seconds,1e-6,1e10)/bounded(x.steps??1,1,1e8,true),
      m:bounded(x.memory,1,1e10),d:bounded(x.disk,0,1e12)};
    if(!byCount.has(k))byCount.set(k,[]);
    byCount.get(k).push(value);
  }
  insist(byCount.has(threads),'没有目标并行度的实测值，请先补测试算。','Supply measurements for this thread count.');
  const scale=[...byCount].sort(([a],[b])=>a-b).map(([k,items])=>{
    const values=items.map(x=>x.s).sort((a,b)=>a-b),n=values.length;
    return {threads:k,count:n,rate:(values[Math.floor(n/2)]+values[Math.floor((n-1)/2)])/2,
      lo:values[0],hi:values.at(-1),ram:Math.max(...items.map(x=>x.m)),scratch:Math.max(...items.map(x=>x.d))};
  });
  for(const r of scale){r.speedup=scale[0].rate/r.rate;r.efficiency=r.speedup*scale[0].threads/r.threads;}
  const at=scale.find(x=>x.threads===threads),factor=steps*Math.ceil(repeat/concurrent)*margin;
  return {scale,s:at.rate*factor,low:at.lo*factor,high:at.hi*factor,cores:threads*concurrent,
    coreHours:at.rate*steps*threads*repeat*margin/3600,ram:at.ram*concurrent*margin,
    disk:(at.scratch*concurrent+perStep*steps*repeat)*margin};
}
export function measuredSamples(list){
  return list.filter(x=>x.result.state==='success'&&x.result.peakKiB>0&&x.result.diskBytes>=0)
    .map(({threads,result:r})=>({threads,seconds:r.seconds,steps:1,memory:r.peakKiB/1024,disk:r.diskBytes/1048576}));
}

export function stageStatus(run){
  if(!run)return 'missing';
  if(run.conflict||run.duplicate)return 'conflict';
  if(run.aborted||run.failures)return 'failed';
  if(!run.finished)return run.runType&&(run.steps?.length||run.energies?.length||run.curves?.length)?'interrupted':'unknown';
  if(!run.ok)return 'unknown';
  if(['GEO_OPT','CELL_OPT'].includes(run.runType))return run.optimized?'complete':'stopped';
  if(run.runType==='MD'){
    const n=run.md?.count,step=run.steps?.at(-1);
    if(!Number.isSafeInteger(n)||!Number.isSafeInteger(step))return 'unknown';
    if(step<n)return 'stopped';
    if(run.md.printEvery===1&&run.steps.length<n)return 'stopped';
  }
  return 'complete';
}
export async function failedOnly(p,inputs,logs){
  const {runs}=indexRuns(logs),seen=new Set(),rows=[];
  for(const f of inputs){
    const q=f.text!=null?await parseDraft(f.name,new Map([[f.name,f.text]]),p.schema):p;
    const g=only(q,'GLOBAL'),project=get(g,'PROJECT','PROJECT_NAME');
    insist(project&&cleanToken(project)&&!project.includes('/')&&!seen.has(upper(project)),
      '需使用不重名的 PROJECT 标识。','Use unique PROJECT identifiers.');
    seen.add(upper(project));
    const r=runs.get(project),type=upper(get(g,'RUN_TYPE'));
    const state=r&&(!type||r.project!==project||r.runType!==type)?'settings':stageStatus(r);
    const matches=!r||!r.geometry?.length||sameRunFrame(frameOf(q),r);
    const retry=matches&&['failed','interrupted','stopped'].includes(state);
    rows.push({project,q,r,state:matches?state:'structure',retry});
  }
  return rows;
}
export function recovery(p,{restart,wfn,origin,reset=false}={}){
  const md=only(p,'MOTION/MD',true),goal=upper(get(only(p,'GLOBAL'),'RUN_TYPE'));
  const trajectory=goal==='MD',moving=['GEO_OPT','CELL_OPT','MD'].includes(goal);
  const op=plan(p);
  insist(restart||wfn||reset,'请提供重启依据或选择从头计算。','Provide restart evidence or choose a fresh run.');
  if(reset)return {files:freshGuess(p,true),use:[],rows:[],fresh:true};
  const names=[...p.files.keys(),restart?.name,wfn?.name].filter(Boolean).map(upper);
  insist(new Set(names).size===names.length,'重启文件、波函数及项目文件不得重名。','Restart, WFN and project file names must be distinct.');
  if(restart){
    insist(moving&&cleanToken(restart.name)&&!restart.name.includes('/'),'需要当前优化或动力学任务的重启文件。','Supply a restart for this relaxation or dynamics task.');
    const keys=['POS','CELL',...(trajectory?['VEL','COUNTERS']:[])];
    if(trajectory&&upper(get(md,'ENSEMBLE'))!=='NVE'){
      insist(upper(get(md,'ENSEMBLE'))==='NVT'&&child(md,'THERMOSTAT'),'其他系综需在原始重启文件中复核。','Review other ensembles in the raw restart file.');
      keys.push('THERMOSTAT');
    }
    op.group(p.root,'EXT_RESTART',wrap('EXT_RESTART',['RESTART_FILE_NAME '+restart.name,'RESTART_DEFAULT F',...keys.map(k=>'RESTART_'+k+' T')]));
  }else insist(!only(p,'EXT_RESTART',true),'先核实已有 EXT_RESTART 的来源。','Verify the existing EXT_RESTART source.');
  if(wfn)insist(origin?.root&&cleanToken(wfn.name)&&!wfn.name.includes('/')&&wfn.size>0,'请同时提供波函数及其起始输入。','Provide the WFN and its input of origin.');
  op.set(only(p,DFT),'WFN_RESTART_FILE_NAME',wfn?.name??null,['RESTART_FILE_NAME'])
    .set(only(p,SCF),'SCF_GUESS',wfn?'RESTART':'ATOMIC');
  return verifyRecovery(p,op.finish(),{restart,origin,wfn,trajectory});
}
function mdInterval(md) {
  const a=args(one(md,'TIMESTEP')),dt=decimal(a.at(-1));
  const fs=a.length===1?1:a.length===2?({'[FS]':1,'[PS]':1000,'[AU]':0.024188843265857,'[S]':1e15})[upper(a[0])]:NaN;
  return dt*fs;
}
async function checkSource(p,restart){
  const r=await parseDraft(restart.name,new Map([[restart.name,restart.text]]),p.schema);
  const a=only(p,'GLOBAL'),b=only(r,'GLOBAL'),id=get(a,'PROJECT','PROJECT_NAME'),type=upper(get(a,'RUN_TYPE'));
  insist(id&&id===get(b,'PROJECT','PROJECT_NAME')&&type&&type===upper(get(b,'RUN_TYPE')),
    '重启文件的项目名和任务类型必须与当前输入一致。','Restart project name and run type must match the current input.');
  if(type==='MD'){
    const md=only(p,'MOTION/MD'),src=only(r,'MOTION/MD'),dt=mdInterval(md),old=mdInterval(src);
    insist(upper(get(md,'ENSEMBLE'))===upper(get(src,'ENSEMBLE'))&&Number.isFinite(dt)&&dt>0&&Math.abs(dt-old)<=1e-9*dt,
      '系综或时间步长未核实，请先核对原始重启文件。','Verify the ensemble and time step in the original restart.');
  }
}
async function verifyRecovery(p,files,options){
  if(options.restart)await checkSource(p,options.restart);
  const next=await reparse(p,files);
  const {rows,info}=restartEvidence(next,options);
  const use=rows.filter(q=>q.use);
  for(const q of use)insist(q.state===(q.key==='WFN'?'inputs-match':'present'),
    '来源或状态不足 '+q.key+' · '+q.state,'Insufficient evidence '+q.key+' · '+q.state);
  let steps;
  if(options.trajectory&&options.restart){
    const md=only(p,'MOTION/MD'),last=info.step,goal=decimal(get(md,'STEPS'));
    insist(Number.isSafeInteger(goal)&&Number.isSafeInteger(last)&&last>=0&&goal>last,
      '步号不在目标范围，先核对累计步数。','Check the restart step against the cumulative target.');
    // CP2K STEPS counts additional steps even with RESTART_COUNTERS.
    steps={last,goal,remaining:goal-last};
    files=plan(next).set(only(next,'MOTION/MD'),'STEPS',String(steps.remaining)).finish();
  }
  return {files,rows,info,use,steps};
}
