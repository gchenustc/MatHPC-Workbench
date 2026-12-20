import {collectiveChecks} from './cp2k-lab-geometry.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';
import {indexCp2kSchema} from './cp2k-project.mjs';
import {cp2kLibraryPlan} from './cp2k-library.mjs';
import {cp2kDependencies} from './cp2k-workflows.mjs';
import {args,get,enabled,value,one,child,sourceGrid,only,plan,parseDraft,frameOf,wrap,lookup,insist,decimal,lines,
  bounded,DFT,SUB,PAIR,SCF} from './cp2k-lab-source.mjs';
import {echoProject,effectiveDiff,analyzeSyntax} from './cp2k-lab-language.mjs';

export async function readProfile(result) {
  insist(result.schema && result.version && result.executable,'没有可核验的程序参数表。','No verifiable engine schema.');
  const bytes=Uint8Array.from(atob(result.schema),c=>c.charCodeAt(0));
  const zip=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  let length=0;const chunks=[];
  for await (const chunk of zip) {
    length+=chunk.length;insist(length<=16*1024*1024,'参数表超过上限。','Schema exceeds limit.');
    chunks.push(chunk);
  }
  const data=JSON.parse(await new Blob(chunks).text());
  insist(data.version==='CP2K version '+result.version,'程序与参数表的版本不一致。','Engine and schema versions differ.');
  return {version:result.version,executable:result.executable,flags:result.flags??[],dataDirectory:result.dataDirectory,
    target:result.target,schema:indexCp2kSchema(data),verified:true};
}
export async function runTarget(request,config,labTask,p,extra={}) {
  insist(request && ['wsl','remote'].includes(config.mode),'当前入口无法访问目标程序。','Target is unavailable from this entry.');
  insist(labTask!=='trial' || config.mode==='wsl','短试算仅支持本机 WSL。','Short trials require WSL.');
  if (labTask!=='profile') insist(p?.expanded && !p.error,'请先展开并修正输入。','Resolve preprocessing and section errors first.');
  const payload={...config,labTask};
  if (labTask==='preflight') {
    payload.text=p.expanded;
    payload.dependencies=dependencyRows(p).map(({value,data})=>({value,data}));
    payload.libraryChecks=cp2kLibraryPlan(p.expanded).checks;
  } else if (labTask==='compare') {
    insist(extra.original?.expanded && !extra.original.error,'原文无法展开。','Original could not be expanded.');
    payload.text=echoInput(p);payload.original=echoInput(extra.original);
  } else if (labTask==='trial') {
    payload.text=p.expanded;payload.seconds=bounded(extra.seconds,1,180,true);
    for(const [key,lo,hi] of [['threads',1,4],['memory',512,4096],['disk',4,256]])
      if(extra[key]!=null)payload[key]=bounded(extra[key],lo,hi,true);
  }
  const response=await request(payload);
  if (!response || response.error) throw Error(response?.error || 'No CP2K response');
  insist(response.target===config.mode,'目标已改变。','Target changed.');
  if (labTask==='profile') return readProfile(response);
  if (extra.profile?.verified) insist(response.executable===extra.profile.executable && response.version===extra.profile.version &&
    response.dataDirectory===extra.profile.dataDirectory,'目标程序已改变，请重新获取参数表。','Target changed. Refresh the profile.');
  if (labTask==='compare') {
    for (const k of ['original','text']) {
      const r=response[k];
      insist(r && !r.timeout && !r.code,'--echo 失败 '+k+'\n'+(r?.text??'').slice(-1200),'--echo failed for '+k+'\n'+(r?.text??'').slice(-1200));
    }
    const [a,b]=await Promise.all([response.original,response.text].map(r=>echoProject(r.text,p.schema)));
    return {before:a,after:b,changes:effectiveDiff(extra.original,p,a,b),version:response.version,
      originalText:response.original.text,currentText:response.text.text};
  }
  if (labTask==='trial') {
    const steps=decimal(get(sourceGrid(p,'MOTION/MD')[0],'STEPS'));
    return {...response,expected:{steps,elements:frameOf(p).atoms.map(a=>a.element)}};
  }
  return response;
}
function echoInput(p) {
  // For self-contained templates ask CP2K to evaluate the condition itself.
  // Include projects are sent as expanded text, never as host paths.
  const raw=p.files.get(p.main);
  return !/^\s*@include/im.test(raw) && !/\$\{?[\w]+/m.test(raw.replace(/^\s*@(SET|IF|ENDIF).*$/gim,''))?raw:p.expanded;
}
export function dependencyRows(p) {
  if (!p.expanded) return [];
  const rows=cp2kDependencies(p.expanded,{detailed:true});
  for (const r of rows) r.row=p.records.find(line=>line.key===r.key && args(line)[0]===r.value);
  for (const pair of sourceGrid(p,PAIR)) {
    if (one(pair,'PARAMETER_FILE_NAME') || !/^(?:PAIR_POTENTIAL|PAIR)$/i.test(get(pair.parent,'POTENTIAL_TYPE','DISPERSION_FUNCTIONAL'))) continue;
    const name=lookup(p.schema,PAIR,'PARAMETER_FILE_NAME')?.defaultValue;
    if (name) rows.push({key:'PARAMETER_FILE_NAME',value:name,data:true,row:pair.open,implicit:true});
  }
  return rows;
}
export function fingerprintRows(p,response,other) {
  const lib=cp2kLibraryPlan(p.expanded??'');
  const kinds=sourceGrid(p,SUB+'/KIND');
  return lib.kinds.flatMap(k=>k.rows.map(entry=>{
    const name=k.name,role=entry.role,id=[k.force,name,role,entry.name].join('/'),record=other?.find(r=>r.id===id);
    const force=sourceGrid(p,'FORCE_EVAL')[k.force-1];
    const node=kinds.find(n=>n.parent?.parent===force && n.args[0]===name);
    const row=node?.rows.find(r=>r.key===(role==='potential'?'POTENTIAL':'BASIS_SET') && args(r).includes(entry.name))??node?.open;
    const files=response?.libraries?.[entry.index]??[],candidates=files.flatMap(x=>x.entries);
    let state=entry.state??'unchecked',hit;
    if (files.length) {
      const invalid=files.find(f=>f.state!=='ok');
      if (invalid) state=invalid.state;
      else if (!candidates.length) state='missing-entry';
      else if (candidates.length>1) state='ambiguous';
      else {
        state=candidates[0].state;
        if (state==='ok') hit=candidates[0];
      }
    }
    const diff=record?.hit && hit ? (record.hit.coefficients!==hit.coefficients?'coefficients':
      record.hit.raw!==hit.raw?'annotations':record.hit.path!==hit.path?'path':'equal'):'unknown';
    return {id,name,role,element:k.element,force:k.force,key:entry.name,files,candidates,state,hit,row,diff,request:lib.checks[entry.index]};
  }));
}

export function electrons(p,library) {
  const dfts=sourceGrid(p,DFT),dft=dfts[0],coord=sourceGrid(p,SUB+'/COORD');
  const chargeRow=one(dft,'CHARGE'),multiRow=one(dft,'MULTIPLICITY'),uksRow=one(dft,'UKS','LSD','UNRESTRICTED_KOHN_SHAM');
  const charge=decimal(get(dft,'CHARGE')??0),mult=decimal(get(dft,'MULTIPLICITY')),uks=enabled(uksRow);
  const result={chargeRow,multiRow,uksRow,charge,mult,uks,rows:[],state:'unknown',reasons:[],issues:[]};
  if (dfts.length!==1 || coord.length!==1) {result.reasons.push('structure');return result;}
  const atomCounts=new Map();
  for (const r of coord[0].rows) {
    if (['UNIT','SCALED','UNIT_LENGTH'].includes(r.key)) continue;
    atomCounts.set(r.key,(atomCounts.get(r.key)??0)+1);
  }
  let count=-charge;
  if (!Number.isSafeInteger(charge) || !atomCounts.size) result.reasons.push('charge/coordinates');
  for (const [label,n] of atomCounts) {
    const kinds=sourceGrid(p,SUB+'/KIND').filter(k=>k.args[0]?.toUpperCase()===label);
    const k=kinds[0],matches=library.filter(f=>f.force===1 && f.name.toUpperCase()===label && f.role==='potential');
    const row=one(k,'POTENTIAL')??k?.open;
    const q=matches[0]?.hit?.valence;
    const special=['GHOST','FLOATING_BASIS_CENTER','MONOVALENT'].some(key=>enabled(one(k,key))) ||
      child(k,'POTENTIAL') || child(k,'BS') || k?.rows.filter(r=>r.key==='POTENTIAL').length!==1;
    const valid=!special && kinds.length===1 && matches.length===1 && Number.isSafeInteger(q) && q>0;
    result.rows.push({label,n,q:valid?q:null,total:valid?q*n:null,row,source:matches[0]?.hit});
    if (valid) count+=q*n;
    else result.reasons.push(label);
  }
  const special=[SCF+'/SMEAR',SCF+'/MOM',DFT+'/LOW_SPIN_ROKS',SUB+'/TOPOLOGY',DFT+'/XAS',DFT+'/CDFT'].some(path=>sourceGrid(p,path).some(enabled)) ||
    enabled(one(dft,'ROKS')) || decimal(get(dft,'RELAX_MULTIPLICITY'))>0 ||
    one(child(dft,'SCF'),'OCCUPATION_NUMBERS','OCCUPATION_PRECONDITIONER') || p.records.some(r=>['ELEC_CONF','FRACTIONAL_OCCUPATION'].includes(r.key)) ||
    ['CHARGE','MULTIPLICITY'].some(k=>dft.rows.filter(r=>r.key===k).length>1);
  if (special) result.reasons.push('occupation');
  if (result.reasons.length) return result;
  result.count=count;
  if (count<0) result.issues.push({code:'negative',row:chargeRow??dft.open});
  if (multiRow && (!Number.isInteger(mult) || mult<1 || mult>count+1 || (count+mult)%2!==1))
    result.issues.push({code:'multiplicity',row:multiRow,related:chargeRow});
  if (!uks && (count%2!==0 || mult>1)) result.issues.push({code:'restricted',row:chargeRow??uksRow??multiRow??dft.open,related:multiRow});
  result.state=result.issues.length?'conflict':multiRow?'consistent':'implicit';
  return result;
}

export function dispersionChecks(p,profile) {
  return sourceGrid(p,DFT+'/XC').flatMap(xc=>{
    const terms=child(xc,'XC_FUNCTIONAL'),vdw=child(xc,'VDW_POTENTIAL');
    const style=get(vdw,'POTENTIAL_TYPE','DISPERSION_FUNCTIONAL')?.toUpperCase();
    const name=terms?.args[0]??(terms?.children.length===1?terms.children[0].key:'');
    if (!vdw || !style || style==='NONE') return [{enabled:false,name,row:vdw?.open??xc.open}];
    const pair=child(vdw,'PAIR_POTENTIAL'),ref=get(pair,'REFERENCE_FUNCTIONAL'),explicit=get(pair,'TYPE');
    const typeSpec=lookup(p.schema,PAIR,'TYPE'),model=explicit??typeSpec?.defaultValue;
    const scales=pair?.rows.filter(r=>/^(?:D3BJ|D[234])_SCALING$/.test(r.key))??[];
    const data=get(pair,'PARAMETER_FILE_NAME'),file=data??lookup(p.schema,PAIR,'PARAMETER_FILE_NAME')?.defaultValue;
    const issues=[];
    if (!pair || style!=='PAIR_POTENTIAL' || !name || !ref || !model) issues.push('unverified');
    if (name && ref && ref.toUpperCase()!==name.toUpperCase()) issues.push('reference');
    if (scales.length) issues.push('custom');
    if (!profile?.verified || !typeSpec?.choices?.length) issues.push('target');
    else if (!typeSpec.choices.includes(model?.toUpperCase())) issues.push('unsupported');
    if (/^DFTD4/i.test(model??'') && !profile?.flags?.some(f=>/dftd4/i.test(f))) issues.push('libdftd4');
    return [{enabled:true,name,ref,model,explicit,file,data,scales,issues,row:one(pair,'REFERENCE_FUNCTIONAL')??pair?.open??vdw.open}];
  });
}

export function layeredCheck(p,profile,probe,trial,more=[]) {
  const syntax=analyzeSyntax(p),deps=dependencyRows(p),library=fingerprintRows(p,probe),charge=electrons(p,library),disp=dispersionChecks(p,profile);
  const s=syntax.issues.map(i=>({code:i.kind,row:i.row,related:i.rows?.[0]??i.open,
    detail:[i.row?.raw?.trim()||i.key||i.message,i.expected,...i.suggestions?.map(x=>x.name)??[],...i.paths??[]].filter(Boolean).join(' → ')}));
  const checked=probe?.check?.code===0 && !probe.check.timeout;
  if (probe?.check) s.push({code:probe.check.timeout?'timeout':checked?'checked':'check-failed',detail:String(probe.check.text??'').trim().slice(-1200)});
  const files=deps.map((d,i)=>{
    const file=probe?.dependencies?.[i];
    return {code:file?.state??'unchecked',detail:d.key+' '+d.value+(d.implicit?' *':'')+(file?.path?'\n'+file.path:''),row:d.row};
  });
  for (const f of library) files.push({code:f.state,row:f.row,detail:f.name+' · '+f.role+' · '+(f.key??'—')});
  const physics=charge.issues.map(i=>({...i,detail:'N = '+charge.count+' · Q = '+charge.charge+' · UKS = '+charge.uks+' · M = '+(charge.mult||'—')}));
  if (!charge.issues.length) physics.push({code:charge.state,detail:charge.count==null?charge.reasons.join(', '):'N = '+charge.count,
    row:charge.chargeRow??charge.rows.find(r=>r.q==null)?.row??sourceGrid(p,DFT)[0]?.open});
  for (const d of disp) for (const issue of d.issues??[]) physics.push({code:issue,row:d.row,detail:[d.name,d.ref,d.model,d.file].join(' · ')});
  physics.push(...more,...collectiveChecks(p));
  return [{id:'syntax',items:s,verified:checked && !syntax.issues.length},
    {id:'files',items:files,verified:!!probe && !!files.length && files.every(f=>['ok','built-in'].includes(f.code))},
    {id:'physics',items:physics,verified:false},
    {id:'trial',items:trial?[{code:trial.state,detail:trial.task+' · '+trial.seconds+' s'+(trial.state!=='success'?'\n'+(trial.context??''):'')}]:[],verified:trial?.state==='success'}];
}

const xyzBlock=(name,file)=>wrap(name+' ON',['FORMAT XYZ','FILENAME =WBPROBE-'+file+'.xyz','ADD_LAST NO',...wrap('EACH',['MD 1'])]);
export async function trialDraft(original,task='ENERGY',steps=1) {
  insist(['ENERGY','ENERGY_FORCE','MD'].includes(task),'未知试算任务。','Unknown trial.');
  const p=await parseDraft('trial.inp',new Map([['trial.inp',original.expanded]]),original.schema);
  const f=frameOf(p),op=plan(p),global=only(p,'GLOBAL'),force=only(p,'FORCE_EVAL'),scf=only(p,SCF),dft=only(p,DFT);
  insist(f.atoms.length<=96 && ['QS','QUICKSTEP'].includes((get(force,'METHOD')??'QS').toUpperCase()),
    '仅限含内嵌坐标、至多 96 个原子的 Quickstep 小体系。','Use a small Quickstep case with embedded coordinates and at most 96 atoms.');
  insist(!sourceGrid(p,SUB+'/TOPOLOGY').length && !sourceGrid(p,'MOTION/FREE_ENERGY').length,
    '带拓扑或偏置的任务请在独立算例中运行。','Use a separate run for topology or bias calculations.');
  op.set(global,'PROJECT','WBPROBE',['PROJECT_NAME']).set(global,'RUN_TYPE',task).set(global,'PRINT_LEVEL','MEDIUM');
  for (const key of ['OUTPUT_FILE_NAME','WALLTIME']) op.set(global,key,null);
  op.group(p.root,'EXT_RESTART').group(p.root,'VIBRATIONAL_ANALYSIS');
  op.set(dft,'WFN_RESTART_FILE_NAME',null,['RESTART_FILE_NAME']);
  if (/RESTART|HISTORY/i.test(get(scf,'SCF_GUESS')??'')) op.set(scf,'SCF_GUESS','ATOMIC');
  // Remove potentially large external output requests in the disposable copy.
  op.group(dft,'PRINT');
  op.group(force,'PRINT',task==='ENERGY_FORCE'?wrap('PRINT',wrap('FORCES ON',['FILENAME __STD_OUT__'])):[]);
  const motion=only(p,'MOTION',true);
  if (task==='MD') {
    const count=bounded(steps,1,3,true);
    const pr=wrap('PRINT',[...xyzBlock('TRAJECTORY','pos'),...xyzBlock('VELOCITIES','vel'),...wrap('RESTART OFF',[]),...wrap('RESTART_HISTORY OFF',[])]);
    const md=only(p,'MOTION/MD',true),basic=wrap('MD',['ENSEMBLE NVE','TIMESTEP [fs] 0.5','TEMPERATURE [K] 300','STEPS '+count]);
    if (motion) {
      if (md) op.set(md,'STEPS',count).set(md,'STEP_START_VAL','0').set(md,'TIME_START_VAL','[fs] 0').group(md,'PRINT');
      else op.append(motion,basic);
      op.group(motion,'PRINT',pr);
      for (const key of ['GEO_OPT','CELL_OPT','BAND']) op.group(motion,key);
    } else op.append(p.root,wrap('MOTION',[...basic,...pr]));
  } else if (motion) op.group(p.root,'MOTION');
  return parseDraft(p.main,op.finish(),p.schema);
}

export function xyzFrames(text,{strict=false}={}) {
  const rows=lines(text),frames=[];
  let at=0;
  while (at<rows.length) {
    if (!rows[at].trim()) {at++;continue;}
    const n=+rows[at++].trim();
    if (!Number.isInteger(n) || n<1 || n>500000 || rows.length-at<n+1) return strict?null:frames;
    const comment=rows[at++],atoms=[];
    for (let i=0;i<n;i++) {
      const parts=rows[at++].trim().split(/\s+/),position=parts.slice(1,4).map(decimal);
      if (position.length!==3 || !position.every(Number.isFinite)) return strict?null:frames;
      atoms.push({element:parts[0],position});
    }
    const step=/\bi\s*=\s*(-?\d+)/i.exec(comment)?.[1],time=/\btime\s*=\s*([-+.\deEdD]+)/i.exec(comment)?.[1];
    frames.push({comment,step:decimal(step),time:decimal(time),atoms});
  }
  return frames;
}
export function trialOutcome(task,response) {
  const {trial,outputs={}}=response;
  insist(trial?.text!=null,'试算未返回日志。','Trial returned no log.');
  const {text,seconds,code,timeout}=trial;
  const energies=[...text.matchAll(/^\s*ENERGY\|.*?\[hartree\]\s+(\S+)/gim)].map(m=>decimal(m[1]));
  const reports=[...text.matchAll(/SCF run\s+(NOT\s+)?converged(?:\s+in\s+(\d+))?/gi)];
  const failed=reports.some(m=>m[1]) || /\bSCF\b.*(?:NOT converged|did not converge)/i.test(text);
  const position=xyzFrames(outputs['WBPROBE-pos.xyz']??'',{strict:true})??[];
  const velocity=xyzFrames(outputs['WBPROBE-vel.xyz']??'',{strict:true})??[];
  const snapshot=cp2kProbeTables(text),forces=snapshot.forces;
  // A finished process can still have sparse, truncated or mismatched output.
  // Require a unique matched pair per requested step, in input atom order.
  const expected=response.expected?.elements,steps=response.expected?.steps??1;
  const correctOrder=(a,b)=>a.length===b.length && a.every((el,i)=>el.toUpperCase()===b[i].toUpperCase());
  const elements=f=>f.atoms.map(a=>a.element);
  const complete=series=>series.every((f,i)=>Number.isFinite(f.time) && f.step===i+(series[0].step===0?0:1) &&
    (i===0 || f.time>=series[i-1].time) && correctOrder(elements(f),expected??elements(series[0]))) && series.at(-1)?.step===steps;
  const mdOK=steps>=1 && steps<=3 && complete(position) && complete(velocity) && position.every(f=>{
    const v=velocity.find(v=>v.step===f.step);
    return v && v.time===f.time && correctOrder(elements(f),elements(v));
  }) && position.length===velocity.length;
  const forceOK=forces.length>0 && (!expected || forces.length===expected.length) &&
    forces.every((f,i)=>f.id===i+1 && (!expected || f.element==='?' || f.element.toUpperCase()===expected[i].toUpperCase()) && f.vector.length===3 && f.vector.every(Number.isFinite));
  const ok=code===0 && snapshot.ok && !text.includes('... truncated ...');
  const state=trial.diskLimit?'disk-limit':timeout?'timeout':failed?'scf-failed':!ok?(energies.length?'interrupted':'initialization'):
    task==='MD' && !mdOK || task==='ENERGY_FORCE' && !forceOK?'incomplete':'success';
  const i=text.search(/ABORT|ERROR|SCF run\s+NOT|Assertion failed/i);
  return {task,state,seconds,code,limits:trial.limits,diskBytes:trial.diskBytes,peakKiB:trial.peakKiB,energies,iterations:reports.map(m=>decimal(m[2])),position,velocity,forces,
    log:text,context:i>=0?text.slice(Math.max(0,i-160),i+940):text.slice(-850)};
}
