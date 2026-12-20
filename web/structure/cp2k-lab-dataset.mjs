// Decode by run ID. Ambiguous files are never paired by upload order or by energy.
import {insist,bounded} from './cp2k-lab-source.mjs';
import {referenceLabel,predictedLabel,forceErrors} from './cp2k-lab-validation.mjs';
import {checkFrame,closeContact,vec,matrix,volume} from './cp2k-lab-sampling.mjs';
import {sub,norm,nearestImageSolver} from './periodic-distance.mjs';
import {assertJob} from './cp2k-lab-labels.mjs';

function owner(file,role){
  const text=file.text;
  if(role==='ref')return /^\s*GLOBAL\|\s+Project name\s+(WBL\d+)\s*$/mi.exec(text)?.[1]||
    /^\s*SYSTEM\s*=\s*(WBL\d+)\s*$/mi.exec(text)?.[1];
  if(role==='stress')return /^WB_PRESSURE\s+(WBL\d+)\s+/m.exec(text)?.[1];
  return /^(WBL\d+)\.dump$/i.exec(file.name)?.[1]?.toUpperCase();
}
export function matchLabels(jobs,logs,{dumps=[],pressure=[],evaluate=false}={}){
  const index=new Map(),unused=[],seen=new Set(jobs.map(j=>j.id));
  insist(seen.size===jobs.length&&jobs.length,'标注清单重复或为空。','Duplicate or empty case manifest.');
  for(const [role,files] of [['ref',logs],['forces',dumps],['stress',pressure]])for(const file of files){
    const id=owner(file,role),key=role+id;
    if(!id||!seen.has(id)){unused.push(file.name);continue;}
    index.set(key,index.has(key)?null:file);
  }
  const rows=jobs.map(job=>{
    const {id}=job;
    const get=role=>{
      const f=index.get(role+id);
      insist(f!==null,'存在多份同编号结果 '+role,'Duplicate results · '+role);
      return f;
    };
    const row={job};
    try{
      const file=get('ref');
      if(!file)return {...row,state:'missing'};
      row.reference=referenceLabel(job,file.text);
      if(evaluate){
        const forces=get('forces'),pressure=get('stress');
        if(!forces)return {...row,state:'prediction'};
        const pred=predictedLabel(job,forces.text,pressure?.text);
        row.result=forceErrors(row.reference,pred);
      }
      return {...row,state:'ok'};
    }catch(error){return {...row,state:'invalid',error};}
  });
  return {rows,unused,complete:!unused.length&&rows.every(r=>r.state==='ok')};
}

const round=n=>Math.round(n*1e6);
function fingerprint(frame){
  const {atoms,pbc,cell}=frame,solve=nearestImageSolver(cell,pbc),base=atoms[0].position;
  const coords=atoms.map(a=>{
    const d=solve(sub(a.position,base))?.delta;
    insist(vec(d),'周期映射失败。','Periodic mapping failed.');
    return d.map(round).join(',');
  });
  return cell.flat().map(round).join(',')+'|'+coords.join('|');
}
const severity=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
const method=label=>JSON.stringify([label.job.engine,label.job.family,label.conditions]);
const tab=a=>a.join(' ');
const numbers=a=>tab(a.map(x=>String(+x.toPrecision(16))));
const raw=rows=>rows.join('\n')+'\n';
const maximum=forces=>forces.reduce((s,f)=>Math.max(s,norm(f)),0);
function checkLabel(label){
  const frame=checkFrame(assertJob(label.job).frame);
  insist(label.source===label.job.engine&&Number.isFinite(label.energy)&&label.forces.length===frame.atoms.length&&
    label.forces.every(vec)&&(!label.stress||matrix(label.stress))&&label.conditions&&Object.keys(label.conditions).length,
    '标签缺失或有非有限值。','Incomplete or nonfinite labels.');
  insist(frame.pbc.every(Boolean)||!frame.pbc.some(Boolean),
    'DeepMD raw 不在此转换混合周期边界。','Mixed periodic boundaries are not supported in this raw dataset.');
}
function groupSplit(names,{val=10,test=10}){
  val=bounded(val,0,99);test=bounded(test,0,99);
  insist(val+test<100,'请为训练集保留正比例。','Leave a positive share for training.');
  // Group membership is stable under rearrangement of the upload list.
  const sorted=[...names].sort(),n=sorted.length;
  const quota=v=>v===0?0:Math.max(1,Math.round(n*v/100));
  const v=Math.min(n-1,quota(val)),k=Math.min(n-v-1,quota(test));
  return Object.fromEntries(sorted.map((g,i)=>[g,i<k?'test':i<k+v?'validation':'train']));
}
export function inspectDataset(labels,{maxForce=30,minDistance=.45,val=10,test=10,virial=false}={}){
  maxForce=bounded(maxForce,.000001,1e9);minDistance=bounded(minDistance,0,10);
  insist(labels.length>0&&labels.length<=5000,'请选择 1–5000 份完整的参考标签。','Choose 1–5,000 complete reference labels.');
  const ids=new Set(),seen=new Map(),rows=[],groups=new Set();
  const budget={work:0};
  for(const label of labels){
    checkLabel(label);
    const {job,forces,stress}=label,{frame,id,group}=job,first=labels[0],f=first.job.frame;
    insist(!ids.has(id),'任务编号重复。','Duplicate job ID.');
    ids.add(id);
    insist(method(label)===method(first),'不同标注方法或计算条件不可合并 '+id,'Different labeling method or settings · '+id);
    insist(f.atoms.length===frame.atoms.length&&frame.atoms.every((a,i)=>a.element===f.atoms[i].element&&String(a.id)===String(f.atoms[i].id))&&
      f.pbc.every((b,i)=>frame.pbc[i]===b),'请按相同边界、原子数、ID、元素和顺序分组 '+id,'Group by boundary, atom count, IDs and element order · '+id);
    insist(!virial||stress&&frame.pbc.every(Boolean),'导出维里需要每帧的三维周期晶胞和势能应力。','Virials require 3D periodic cells and potential stress on every frame.');
    const key=fingerprint(frame),prior=seen.get(key),peak=maximum(forces);
    if(prior){
      insist(Math.abs(prior.energy-label.energy)<1e-5&&forces.every((v,i)=>severity(v,prior.forces[i])<1e-4)&&
        (!virial||severity(stress.flat(),prior.stress.flat())<1e-4),
        '重复构型的标签冲突 '+id+' / '+prior.job.id,'Conflicting labels on a duplicate configuration · '+id+' / '+prior.job.id);
      rows.push({label,id,group,peak,state:'duplicate',duplicate:prior.job.id});
      continue;
    }
    seen.set(key,label);
    const close=closeContact(frame,minDistance,budget);
    const state=close?'contact':peak>maxForce?'force':'ok';
    rows.push({label,id,group,peak,state});
    if(state==='ok')groups.add(group);
  }
  const plan=groups.size?groupSplit(groups,{val,test}):{};
  for(const q of rows)if(q.state==='ok')q.split=plan[q.group];
  const counts=Object.fromEntries(['train','validation','test'].map(key=>[key,rows.filter(q=>q.split===key).length]));
  return {rows,virial,plan,counts,excluded:rows.filter(r=>!r.split).length};
}
export function rawDataset(report){
  const {rows,virial,plan,counts}=report,good=rows.filter(r=>r.split),files=new Map();
  insist(good.length&&counts.train,'没有可用于训练的构型。','No training configurations remain.');
  const first=good[0].label,{atoms,pbc}=first.job.frame,types=[...new Set(atoms.map(a=>a.element))];
  for(const split of ['train','validation','test']){
    const labels=good.filter(r=>r.split===split).map(r=>r.label);
    if(!labels.length)continue;
    const put=(name,text)=>files.set(split+'/'+name,text);
    put('type.raw',tab(atoms.map(a=>types.indexOf(a.element)))+'\n');
    put('type_map.raw',tab(types)+'\n');
    if(!pbc.some(Boolean))put('nopbc','');
    put('box.raw',raw(labels.map(l=>numbers(l.job.frame.cell.flat()))));
    put('coord.raw',raw(labels.map(l=>numbers(l.job.frame.atoms.flatMap(a=>a.position)))));
    put('energy.raw',raw(labels.map(l=>numbers([l.energy]))));
    put('force.raw',raw(labels.map(l=>numbers(l.forces.flat()))));
    if(virial)put('virial.raw',raw(labels.map(l=>numbers(l.stress.flat().map(s=>s*volume(l.job.frame.cell)/160.2176634)))));
  }
  files.set('samples.json',JSON.stringify({format:'deepmd/raw',units:{box:'angstrom',coord:'angstrom',energy:'eV',force:'eV/angstrom',
    ...(virial?{virial:'eV, row-major, compression positive'}:{})},engine:first.job.engine,energy:first.job.engine==='vasp'?'TOTEN':'FORCE_EVAL',
    family:first.job.family,settings:first.conditions,types,siteIds:atoms.map(a=>a.id),plan,counts,
    rows:rows.map(({label, ...q})=>({...q,manifest:label.job.hash,sourceIndex:label.job.frame.index,step:label.job.frame.step}))},null,2)+'\n');
  return files;
}
