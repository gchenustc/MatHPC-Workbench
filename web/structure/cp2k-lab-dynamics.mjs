import {cp2kInitialSource,readCp2kInput,cp2kFileArgument,cp2kFileRisk} from './cp2k-input.mjs';
import {cp2kPrintActive,cp2kRestartInfo} from './cp2k-delivery.mjs';
import {cp2kDependencies} from './cp2k-workflows.mjs';
import {cp2kProbeTables} from './cp2k-output.mjs';
import {xyzFrames} from './cp2k-lab-target.mjs';
import {DFT,SUB,SCF,args,get,child,enabled,one,value,only,sourceGrid,decimal,wrap,plan,
  lines,insist,frameOf,bounded,cleanToken} from './cp2k-lab-source.mjs';
import {atomName} from './cp2k-lab-geometry.mjs';

const upper=s=>String(s??'').toUpperCase();
const mdPath='MOTION/MD',restartKeys=['POS','CELL','VEL','COUNTERS','THERMOSTAT'];
const stateRows={POS:SUB+'/COORD',CELL:SUB+'/CELL',VEL:SUB+'/VELOCITY',COUNTERS:mdPath,THERMOSTAT:mdPath+'/THERMOSTAT'};
const restartEnabled=(section,key)=>{
  const row=one(section,'RESTART_'+key)??one(section,'RESTART_DEFAULT');
  return !!section && (!row || enabled(row));
};
const sameNames=(a,b)=>a.length===b.length && a.every((v,i)=>upper(v)===upper(b[i]));
export function restartEvidence(p,{restart,origin,wfn}={}) {
  const external=only(p,'EXT_RESTART',true),d=only(p,DFT),s=only(p,SCF);
  const name=get(external,'RESTART_FILE_NAME','BINARY_RESTART_FILE_NAME');
  const wfnRow=one(d,'WFN_RESTART_FILE_NAME','RESTART_FILE_NAME'),wf=wfnRow&&cp2kFileArgument(wfnRow.expanded);
  const frame=frameOf(p),kinds=frame.atoms.map(atomName),md=only(p,mdPath,true);
  const model=restart?.text?readCp2kInput(restart.text):null;
  const info=model?cp2kRestartInfo(restart.name,model):null;
  const mismatch=info && (info.replicated || !sameNames(kinds,info.kinds));
  const rows=restartKeys.map(key=>{
    const use=restartEnabled(external,key),src=only(p,stateRows[key],true);
    const row=one(external,'RESTART_'+key)??one(external,'RESTART_DEFAULT')??external?.open;
    const local=key==='COUNTERS'?one(md,'STEP_START_VAL','TIME_START_VAL'):src?.open;
    const available={POS:info?.positions?.length,CELL:info?.hasCell,VEL:info?.hasVelocities,
      COUNTERS:Number.isSafeInteger(info?.step) && Number.isFinite(info?.time),THERMOSTAT:info?.thermostatState}[key];
    const state=!use?'local':!name?'missing':!info?'unchecked':info.path!==name?'name':
      mismatch && ['POS','VEL'].includes(key)?'order':!available?'missing':
      key==='THERMOSTAT' && (upper(get(md,'ENSEMBLE'))!==info.ensemble || upper(get(child(md,'THERMOSTAT'),'TYPE'))!==info.thermostatType)?'ensemble':'present';
    const differs=state==='present' && (key==='POS' && info.positions.some((a,i)=>a.some((x,j)=>Math.abs(x-frame.atoms[i].position[j])>1e-6)) ||
      key==='CELL' && !sameCell(frame,model));
    return {key,use,name:use?name:null,row:use?row:local,local,state,differs,shadowed:!!(use && local)};
  });
  const guess=upper(get(s,'SCF_GUESS')??'ATOMIC'),issues=[];
  if (origin) {
    // Compare the expanded model (including nested XC, grids, Hubbard terms,
    // smearing and basis definitions). The guess and its path change on purpose.
    const section=n=>[n.key,n.args,n.rows.filter(r=>
      !(n.path===DFT&&['WFN_RESTART_FILE_NAME','RESTART_FILE_NAME'].includes(r.key))&&
      !(n.path===SCF&&r.key==='SCF_GUESS')).map(r=>[r.key,...args(r)]),
      n.children.filter(c=>c.key!=='PRINT'&&c.path!==DFT+'/KPOINTS').map(section)];
    const signature=q=>[SUB+'/KIND',SUB+'/CELL',SUB+'/COORD',DFT,DFT+'/KPOINTS'].map(path=>
      sourceGrid(q,path).map(section));
    const a=signature(p),b=signature(origin);
    ['KIND','CELL','COORD','DFT','KPOINTS'].forEach((k,i)=>{if(JSON.stringify(a[i])!==JSON.stringify(b[i])) issues.push(k);});
  }
  if (rows.some(r=>r.key==='POS' && r.use && (r.differs || r.state!=='present'))) issues.push('RESTART_POS');
  if (rows.some(r=>r.key==='CELL' && r.use && (r.differs || r.state!=='present'))) issues.push('RESTART_CELL');
  const requested=/RESTART|HISTORY/.test(guess);
  rows.push({key:'WFN',name:wf,guess,use:requested,row:one(s,'SCF_GUESS')??s.open,local:wfnRow,
    state:!requested?(wf?'unused':'local'):cp2kFileRisk(wfnRow,'DFT')?'file-syntax':!wf?'implicit':issues.length?'changed':!wfn?.size?'unchecked':
      wf!==wfn.name?'name':origin?'inputs-match':'unverified',issues});
  return {rows,info};
}
export function freshGuess(p,reset=false) {
  const op=plan(p).set(only(p,DFT),'WFN_RESTART_FILE_NAME',null,['RESTART_FILE_NAME']).set(only(p,SCF),'SCF_GUESS','ATOMIC');
  if (reset) op.group(p.root,'EXT_RESTART');
  return op.finish();
}
export const stages=['01-geo','02-heat','03-nvt','04-nve'];
export function aimdPlan({start=50,end=300,dt=0.5,tau=50,heat=500,nvt=2000,nve=5000,geo=200}={}) {
  start=bounded(start,0.01,1e5);end=bounded(end,0.01,1e5);
  dt=bounded(dt,0.0001,100);tau=bounded(tau,0.001,1e6);
  const counts=[geo,heat,nvt,nve].map(v=>bounded(v,1,100000000,true));
  return stages.map((dir,i)=>({dir,project:dir.slice(3).toUpperCase()+'WB',index:i,start,end,dt,tau,count:counts[i],
    previous:stages[i-1],run:i?'MD':'GEO_OPT',ensemble:[null,'NVE','NVT','NVE'][i],
    inherit:i===0?[]:i===1?['POS','CELL']:['POS','CELL','VEL']}));
}
function sameCell(frame,model) {
  const cell=model.cell;
  return frame.cell?.length===3 && cell?.cell?.length===3 && cell.cell.every((v,i)=>
    v.every((x,j)=>Math.abs(x-frame.cell[i][j])<1e-6) && cell.pbc?.[i]===frame.pbc?.[i]);
}
const near=(value,target,eps=1e-7)=>Number.isFinite(value) && Math.abs(value-target)<=eps+Math.abs(target)*1e-10;
function fsTime(text) {
  const m=/^\s*(?:\[(fs|ps|as)\]\s*)?(\S+)\s*$/i.exec(text);
  return m?decimal(m[2])*({fs:1,ps:1000,as:.001}[m[1]?.toLowerCase()??'fs']):NaN;
}
export function checkStage(p,series,index,previous) {
  if (index===0) return {state:'ready'};
  if (!previous?.log) return {state:'log'};
  const prior=series[index-1],result=cp2kProbeTables(previous.log);
  const frame=frameOf(p),md=result.md,temp=prior.index===1?prior.start:prior.end;
  const mdMatches=()=>result.steps.length===prior.count && result.steps.every((v,i)=>v===i+1) &&
    md.ensemble===prior.ensemble && md.count===prior.count && near(md.dt,prior.dt,5.01e-7) &&
    near(md.time,prior.count*prior.dt,5.01e-7) && near(md.temperature,temp,5.01e-7);
  if (!result.ok || result.runType!==prior.run || upper(result.project)!==prior.project ||
      (prior.index===0?!result.optimized:!mdMatches())) return {state:'failed',result};
  if (!previous.restart?.text || previous.restart.name!==prior.dir+'.restart') return {state:'restart',result};
  const model=readCp2kInput(previous.restart.text),info=cp2kRestartInfo(previous.restart.name,model);
  info.project=model.settings.project;
  // All four templates keep the cell fixed and start new counters. Cross-check
  // the uploaded pair against the requested stage instead of trusting its name.
  if (!info.hasCell || info.replicated || !sameCell(frame,model) || upper(model.settings.project)!==prior.project ||
      info.run!==prior.run || !sameNames(frame.atoms.map(atomName),info.kinds) ||
      (prior.index>0 && (!info.hasVelocities || info.step!==prior.count || info.ensemble!==prior.ensemble ||
        !near(fsTime(model.settings.timestep),prior.dt) || !near(info.time,prior.dt*prior.count))))
    return {state:'incompatible',result,info};
  return {state:'ready',result,info};
}
export function aimdDraft(p,series,index,previous) {
  index=bounded(index,0,3,true);
  const gate=checkStage(p,series,index,previous);
  if (gate.state!=='ready') return {gate};
  const stage=series[index],g=only(p,'GLOBAL'),m=only(p,'MOTION',true),d=only(p,DFT);
  const op=plan(p).set(g,'RUN_TYPE',stage.run).set(g,'PROJECT',stage.project,['PROJECT_NAME']).set(g,'PRINT_LEVEL','MEDIUM',['IOLEVEL']);
  op.set(d,'WFN_RESTART_FILE_NAME',null,['RESTART_FILE_NAME']).set(only(p,SCF),'SCF_GUESS','ATOMIC');
  op.group(only(p,SUB),'VELOCITY');
  const restart=index?wrap('EXT_RESTART',['RESTART_FILE_NAME previous.restart','RESTART_DEFAULT FALSE',
    ...stage.inherit.map(k=>'RESTART_'+k+' TRUE')]):[];
  if (index) op.create('previous.restart',previous.restart.text);
  const bodies=[];
  if (index) {
    bodies.push(...wrap('MD',['ENSEMBLE '+stage.ensemble,'STEPS '+stage.count,'TIMESTEP [fs] '+stage.dt,
      ...(index===1?['TEMPERATURE [K] '+stage.start,'ANNEALING '+Math.pow(stage.end/stage.start,0.5/stage.count).toPrecision(14)]:[]),
      ...(index===2?['TEMPERATURE [K] '+stage.end,...wrap('THERMOSTAT',['TYPE CSVR',...wrap('CSVR',['TIMECON [fs] '+stage.tau])])]:[])]));
  } else bodies.push(...wrap('GEO_OPT',['MAX_ITER '+stage.count]));
  const output=wrap('RESTART ON',['FILENAME ='+stage.dir+'.restart','ADD_LAST NUMERIC','BACKUP_COPIES 1',
    ...wrap('EACH',[(index?'MD':'GEO_OPT')+' '+Math.min(stage.count,20)])]);
  const pr=wrap('PRINT',[...output,...wrap('RESTART_HISTORY OFF',[])]);
  if (m) {
    insist(!child(m,'FREE_ENERGY') && !child(m,'BAND'),'分段预设不覆盖增强采样或 BAND。','Remove metadynamics or BAND before staging.');
    for (const key of ['GEO_OPT','MD','CELL_OPT']) op.group(m,key,key===stage.run?bodies:[]);
    const print=child(m,'PRINT');
    if (print) op.group(print,'RESTART',output).group(print,'RESTART_HISTORY',wrap('RESTART_HISTORY OFF',[]));
    else op.append(m,pr);
  }
  const motion=m?[]:wrap('MOTION',[...bodies,...pr]);
  if (child(p.root,'EXT_RESTART')) op.group(p.root,'EXT_RESTART',restart);
  else motion.push(...restart);
  if (motion.length) op.append(p.root,motion);
  const files=op.finish();
  const manifest=series.map(({dir,previous,run,ensemble,count,inherit})=>({dir,previous,run,ensemble,count,inherit,
    expected:dir+'.restart',input:p.main}));
  return {files,gate,stage,manifest};
}

const outputs={TRAJECTORY:'position.xyz',VELOCITIES:'velocity.xyz',CELL:'box.cell',ENERGY:'series.ener',FORCES:'force.xyz',STRESS:'tensor.stress'};
export const needs={msd:['TRAJECTORY','CELL'],vacf:['VELOCITIES'],variable:['TRAJECTORY','CELL'],kinetic:['TRAJECTORY','VELOCITIES','CELL','ENERGY'],
  pressure:['CELL','STRESS','ENERGY'],forces:['TRAJECTORY','FORCES']};
const gcd=(a,b)=>b?gcd(b,a%b):a;
const lcm=(a,b)=>a&&b?Math.min(1e12,a/gcd(a,b)*b):0;
export function printPlan(p,goals,custom={},useExisting=false) {
  const md=only(p,mdPath),pr=only(p,'MOTION/PRINT',true);
  only(p,'GLOBAL');
  only(p,SUB);
  const model=readCp2kInput(p.expanded);
  insist(upper(model.settings.runType)==='MD','此预报需要 MD 任务。','The output planner needs an MD input.');
  const steps=bounded(get(md,'STEPS')??3,1,1e9,true),first=bounded(get(md,'STEP_START_VAL')??0,0,1e10,true);
  const frame=cp2kInitialSource(model).getFrame(0),atoms=frame.atoms.length,level=upper(model.settings.print??'MEDIUM');
  const requested=new Set(goals.flatMap(key=>needs[key]??[]));
  insist(requested.size,'请至少选择一个分析目标。','Select at least one analysis goal.');
  const rows=[],files=new Map(),mdPrint=child(md,'PRINT');
  const addFile=(file,key)=>{
    if (!file || file==='__STD_OUT__') return;
    const name=file.replace(/^=?\.?\//,'').replace(/^=/,'').toLowerCase();
    if(!files.has(name)) files.set(name,[]);
    files.get(name).push(key);
  };
  // Exact output names can overwrite a source file, an external input or another
  // print section, even if that other section is outside MOTION/PRINT.
  const protectedFiles=new Set([...p.files.keys(),...cp2kDependencies(p.expanded).map(d=>d.value)]);
  for(const name of protectedFiles)addFile(name,'INPUT');
  for(const n of p.sections) {
    if((n.parent===pr||n.parent===mdPrint) && requested.has(n.key))continue;
    if(enabled(n) && one(n,'FILENAME'))addFile(get(n,'FILENAME'),n.key);
  }
  for (const key of requested) {
    const s=child(key==='ENERGY'?mdPrint:pr,key),each=child(s,'EACH'),active=s?cp2kPrintActive({level:upper(s.args[0])},level,key):null;
    const old={file:get(s,'FILENAME'),interval:get(each,'MD'),last:upper(get(s,'ADD_LAST')??'NO'),active};
    const set=useExisting?old:custom[key]??{};
    const interval=useExisting && (active===false || old.interval==null)?(active===false?0:null):
      bounded(set.interval??1,0,1e9,true);
    const last=upper(set.last??'NO');
    insist(['NO','NUMERIC','SYMBOLIC'].includes(last),'无法识别的末步选项。','Unknown ADD_LAST option.');
    const filename=useExisting?old.file:'='+String(set.file??outputs[key]).replace(/^=/,'');
    if (!useExisting) insist(cleanToken(filename.slice(1)) && !filename.includes('/') && !filename.includes('*') &&
      !/\.$/.test(filename) && !/^=(?:PRN|AUX|CON|NUL|COM\d|LPT\d)(?:\.|$)/i.test(filename),'请使用简单文件名。','Use a single filename.');
    addFile(filename,key);
    const count=interval==null?null:interval?Math.floor((first+steps)/interval)-Math.ceil(first/interval)+1:0;
    const extra=(!useExisting || active!==false) && last!=='NO' && (!interval || (first+steps)%interval!==0);
    const estimate=key==='ENERGY'?150:['CELL','STRESS'].includes(key)?225:80+atoms*76;
    const block=wrap(key+' ON',[...(['TRAJECTORY','VELOCITIES','FORCES'].includes(key)?['FORMAT XYZ']:[]),
      'FILENAME '+filename,'ADD_LAST '+last,...wrap('EACH',['MD '+interval])]);
    rows.push({key,old,interval,filename,last,count,extra,block,bytes:count==null?null:(count+Number(extra))*estimate});
  }
  const collisions=[...files].filter(([,ks])=>ks.length>1 && ks.some(k=>requested.has(k)));
  const sync=rows.some(r=>r.interval===null)?null:rows.map(r=>r.interval).reduce(lcm);
  const together=sync===null?null:sync?Math.floor((first+steps)/sync)-Math.ceil(first/sync)+1:0;
  let draft;
  if (!useExisting && !collisions.length) {
    const op=plan(p);
    for (const [parent,print,items] of [[md,mdPrint,rows.filter(r=>r.key==='ENERGY')],
      [only(p,'MOTION'),pr,rows.filter(r=>r.key!=='ENERGY')]]) {
      if (print) for (const r of items) op.group(print,r.key,r.block);
      else if (items.length) op.append(parent,wrap('PRINT',items.flatMap(r=>r.block)));
    }
    if(requested.has('STRESS')) op.set(only(p,'FORCE_EVAL'),'STRESS_TENSOR','ANALYTICAL');
    draft=op.finish();
  }
  const elements=frame.atoms.map(a=>[upper(atomName(a)),upper(a.element)]);
  return {rows,collisions,sync,together,steps,first,elements,draft,estimate:rows.some(r=>r.bytes==null)?null:rows.reduce((s,r)=>s+r.bytes,0)};
}
export function checkPrinted(report,actual) {
  let common;
  const rows=report.rows.map(r=>{
    const name=r.filename?.replace(/^=/,''),f=actual.get(name);
    if (!f) {common=new Set();return {key:r.key,state:'missing',name};}
    const xyz=['TRAJECTORY','VELOCITIES','FORCES'].includes(r.key);
    let bad=false,steps=[];
    if (xyz) {
      const frames=xyzFrames(f.text,{strict:true});
      bad=!frames || !frames.length || frames.some(v=>v.atoms.length!==report.elements.length ||
        !Number.isSafeInteger(v.step) || !Number.isFinite(v.time) ||
        !v.atoms.every((a,i)=>report.elements[i].includes(upper(a.element))));
      if (!bad)steps=frames.map(v=>v.step);
    } else {
      const width={CELL:12,STRESS:11,ENERGY:7}[r.key];
      for(const line of lines(f.text)) {
        if(!line.trim() || /^\s*[#!]/.test(line))continue;
        const fields=line.trim().split(/\s+/).map(decimal);
        if(fields.length!==width || !fields.every(Number.isFinite) || !Number.isSafeInteger(fields[0])) {bad=true;break;}
        steps.push(fields[0]);
      }
    }
    if (bad || !steps.length) {common=new Set();return {key:r.key,name,state:'unknown',bytes:f.size};}
    const set=new Set(steps),back=steps.some((s,i)=>i && s<steps[i-1]),duplicate=set.size!==steps.length;
    const outside=steps.some(s=>s<report.first || s>report.first+report.steps);
    const state=duplicate?'duplicate':back||outside?'segment':'read';
    if (state!=='read')common=new Set();
    else common=common?new Set([...common].filter(s=>set.has(s))):set;
    return {key:r.key,name,state,count:steps.length,bytes:f.size,delta:r.count==null?null:steps.length-r.count};
  });
  return {rows,common:common?.size??0};
}
