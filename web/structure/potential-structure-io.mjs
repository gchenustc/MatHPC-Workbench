import {detectStructure,parseStructure} from './index.mjs';
import {inputSource,inputFrame} from './input-start.mjs';
import {applyLammpsSettings,lammpsConversionIssue} from './lammps-settings.mjs';
import {parseCp2kInputTree,cp2kInitialSource,readCp2kInput} from './cp2k-input.mjs';
import {velocityScale,velocityFrame,discardVelocities,hasFrameVelocities} from './potential-velocity.mjs';
import {xyzClockFields,xyzVelocityUnitsDisagree} from './md.mjs';
import {calculatorFrame} from './energy-calculator.mjs';

const fail=(zh,english)=>{throw Object.assign(Error(zh),{english});};
const children=(parent,name)=>parent.sections.filter(x=>x.name===name);
const num=x=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[EeDd][+-]?\d+)?$/.test(x)?Number(x.replace(/[dD]/,'E')):NaN;

export function potentialFormat(name){
  return /\.(?:inp|inc|restart(?:\.bak-\d+)?|restart-\d+)$/i.test(name)?'cp2k-input':detectStructure(name);
}
function cp2kInput(text,ignore){
  const {root,warnings}=parseCp2kInputTree(text);
  if(warnings.length)fail('请先展开 CP2K 的变量和引用，或选择独立的 &SUBSYS。','Resolve CP2K variables and includes first, or supply a self-contained &SUBSYS.');
  const model=readCp2kInput(text,{allowBare:true});
  if(model.replicated||model.cell?.file||model.coordinate&&!model.atoms.length)
    fail('请先提供展开后的 CP2K 坐标和晶胞。这里不会自动读取输入文件引用的其他文件。','Supply the expanded geometry and cell. Referenced files are not opened automatically.');
  const parents=[root,...children(root,'FORCE_EVAL')];
  const sub=parents.flatMap(n=>children(n,'SUBSYS'))[0]??root;
  if(['CELL','COORD','VELOCITY'].some(name=>children(sub,name).length>1))
    fail('CP2K 晶胞、坐标或速度段重复。','Ambiguous CP2K cell, coordinate or velocity sections.');
  if(!ignore && model.velocityIssue==='unit')
    fail('请检查 CP2K &VELOCITY 的 UNIT，默认单位为 bohr/au_t。','Check the &VELOCITY unit. The CP2K default is bohr/au_t.');
  if(!ignore && model.velocityIssue==='rows')
    fail('CP2K &VELOCITY 必须按坐标顺序逐原子给出三个速度分量。','&VELOCITY requires three numbers for every atom in coordinate order.');
  if(!ignore && model.velocityIssue)
    fail('无法确认速度和坐标一一对应。请提供独立单组结构，或仅导入坐标。','Cannot pair velocities with coordinates. Supply one self-contained structure or import positions only.');
  return cp2kInitialSource(model,{readVelocities:!ignore}).getFrame(0);
}

function typeMap(text){
  const entries=new Map();
  for(const part of String(text??'').trim().split(/[,，;\s]+/).filter(Boolean)){
    const pair=/^([^=:]+)[=:]([a-zA-Z]{1,2})$/.exec(part);
    if(!pair||entries.has(pair[1]))fail('请按 1=Si, 2=O 填写类型，同一类型只写一次。','Use a unique entry per type, e.g. 1=Si, 2=O.');
    entries.set(pair[1],pair[2]);
  }
  return Object.fromEntries(entries);
}
function fromLammps(raw,{boundary='file',units='file',types}){
  const tag=/^LAMMPS data from MatHPC Workbench # units: (?:real|metal) boundary: ([pf]{3})$/i.exec(raw.title??'');
  const flags=boundary==='file'?tag?.[1]?.toLowerCase():boundary;
  if(flags&&!/^[pf]{3}$/.test(flags))fail('边界条件无效。','Invalid boundary conditions.');
  if(raw.sourceUnits&&units!=='file'&&units!==raw.sourceUnits&&raw.sourceUnits!=='angstrom')
    fail('所选单位制和 LAMMPS 文件声明冲突。','The unit style conflicts with the LAMMPS file.');
  const pbc=flags?.split('').map(c=>c==='p');
  if(pbc?.some((b,i)=>raw.pbcKnown?.[i]&&raw.pbc[i]!==b))
    fail('所选边界和文件中已有的边界冲突。','Boundary conditions disagree with the file.');
  const f=applyLammpsSettings(raw,{lengthUnit:units,pbc,typeMap:typeMap(types)});
  const issue=lammpsConversionIssue(f,'extxyz');
  if(issue)fail(issue,'Confirm LAMMPS units, periodic axes and the type-to-element map.');
  if(raw.atoms.some((a,i)=>a.element&&a.element!=='X'&&f.atoms[i].element!==a.element))
    fail('元素映射与文件声明不符。','The type map conflicts with the elements in the file.');
  return f;
}
function stamp(f,raw){
  let step=f.step,time=f.timeFs;
  const invalid=()=>fail('步号或时间格式无效、重复或冲突。','Invalid, repeated or conflicting step or time.');
  // An ExtXYZ display title can repeat the clock but must never hide or
  // contradict the original header. Ignore clock-like text inside notes.
  for(const text of new Set([raw,f.title])){
    if(!text)continue;
    const seen=new Set();
    for(const [key,value] of xyzClockFields(text)){
      if(seen.has(key))invalid();
      seen.add(key);
      if(key==='time'||key==='time_fs'){
        const t=num(value);
        if(!Number.isFinite(t)||time!=null&&time!==t)invalid();
        time=t;
      }else{
        const n=Number(value);
        if(!(key==='i'?/^\d+$/:/^[+-]?\d+$/).test(value)||!Number.isSafeInteger(n)||step!=null&&step!==n)invalid();
        step=n;
      }
    }
  }
  return [step,time];
}
function checkVelocityUnits(frame){
  if(frame.velocityUnitSource==='conflict')
    fail('同一帧的速度单位声明冲突。请核对文件或仅导入坐标。','Conflicting velocity units in one frame. Check the file or import positions only.');
}
function attachSidecar(frame,text,unit,[step,time]){
  if(hasFrameVelocities(frame))fail('结构本身已带速度，请勿重复指定。','This structure already contains velocities.');
  if(!Number.isFinite(velocityScale(unit)))fail('请声明配对速度文件的单位。','Specify the companion velocity unit.');
  // Title can override the raw ExtXYZ header. Remember the schema of each
  // frame, including when plain XYZ and ExtXYZ occur in the same trajectory.
  const headers=[];
  const src=parseStructure(text,'xyz',{onXyzHeader:(_attrs,extended,raw)=>headers.push({extended,raw})});
  let matches=0,vel,selected;
  for(let k=0;k<src.count;k++){
    const candidate=src.getFrame(k),[i,t]=stamp(candidate,headers[k].raw);
    if(step!==i||time!==t||step==null&&time==null&&src.count!==1)continue;
    vel=candidate;selected=k;matches++;
  }
  if(matches!==1)fail('速度文件中找不到唯一对应的步号和时间。','A unique matching step and time are required in the velocity file.');
  if(vel.atoms.length!==frame.atoms.length||vel.atoms.some((a,i)=>a.element!==frame.atoms[i].element))
    fail('速度和结构的原子数或元素顺序不一致。','Atom count or element order differs in the velocity file.');
  checkVelocityUnits(vel);
  if(vel.unreadVelocity)
    fail('配对文件的速度列或单位未能读取。','Could not read the companion velocity columns or their units.');
  // A plain velocity XYZ stores vectors in x y z. A labelled ExtXYZ
  // may have both positions and velocities; never take its positions.
  const columns=hasFrameVelocities(vel);
  if(!columns&&vel.atoms.some(a=>a.force!=null))
    fail('配对文件含力列但没有速度列。','The companion has forces but no velocity column.');
  const {extended,raw}=headers[selected];
  if(!columns&&extended)
    fail('扩展 XYZ 的坐标列不能当作速度。请提供 velocity:R:3 和 velocity_units，或仅使用坐标。',
      'ExtXYZ positions cannot be used as velocities. Supply velocity:R:3 and velocity_units or use positions only.');
  const mismatch=columns ? velocityScale(vel.velocityUnit)!==velocityScale(unit) :
    xyzVelocityUnitsDisagree(raw,unit,false) ||
    (vel.title && vel.title!==raw && xyzVelocityUnitsDisagree(vel.title,unit,false));
  if(mismatch)
    fail('配对速度单位与文件声明冲突。','The declared velocity unit disagrees with the selected unit.');
  if(frame.explicitIds&&vel.explicitIds){
    if(vel.atoms.some((a,i)=>a.id!==frame.atoms[i].id))
      fail('速度和结构的原子 ID 顺序不一致。','Velocity and structure atom IDs are in different orders.');
  }else if(frame.explicitIds||vel.explicitIds){
    // Without IDs, the other file can only identify atoms by 1-based row.
    const identified=frame.explicitIds?frame:vel;
    if(identified.atoms.some((a,i)=>a.id!==i+1))
      fail('只有一份文件带原子 ID，编号需按行从 1 连续排列。请为两份文件提供相同顺序的 ID，或仅使用坐标。',
        'Only one file has atom IDs. These must follow row numbers from 1. Supply matching IDs in both files or use positions only.');
  }
  return {...frame,velocityUnit:unit,velocityUnitSource:'companion',velocitySource:'XYZ · '+unit,
    atoms:frame.atoms.map((a,i)=>({...a,velocity:columns?vel.atoms[i].velocity:vel.atoms[i].position}))};
}
export function potentialInputFrame(name,content,ordinal=1,options={}){
  if(typeof content!=='string'||!content.trim()||content.includes('\0'))
    fail('需要非空的纯文本结构文件。','Choose a nonempty plain-text structure.');
  const text=content.replace(/^\ufeff/,''),format=potentialFormat(name);
  if(!format)fail('支持 VASP、LAMMPS data/dump、CP2K 输入、CIF、PDB 和 XYZ。','Choose VASP, LAMMPS data/dump, CP2K input, CIF, PDB or XYZ.');
  if(format==='xyz'&&/(?:^|[-_.])(?:vel(?:ocities)?|frc|forces?)(?:[-_.]|$)/i.test(name))
    fail('这个文件像是速度或力的记录。请先选坐标，再从「结构与速度」配对速度。','This looks like velocities or forces. Choose positions first, then attach velocities in Structure and velocities.');
  const ignore=options.ignore===true;
  const pairing=options.sidecar!==undefined&&!ignore;
  let selected,rawHeader,index=0;
  const onXyzHeader=pairing&&format==='xyz'?(_attrs,_extended,raw)=>{
    if(++index===ordinal)rawHeader=raw;
  }:undefined;
  if(['cif','pdb','xdatcar'].includes(format)){
    selected=inputFrame(inputSource(name,text),ordinal);
  }else{
    const source=format==='cp2k-input'?{count:1,getFrame:()=>cp2kInput(text,ignore)}:parseStructure(text,format,{readVelocities:!ignore,onXyzHeader});
    if(!Number.isSafeInteger(ordinal)||ordinal<1||ordinal>source.count)fail('请选择有效的结构帧。','Choose a valid structure frame.');
    let frame=source.getFrame(ordinal-1);
    if(frame.lammps){
      if(!ignore&&frame.lammpsProperties?.some(k=>/^v[xyz]$/.test(k))&&frame.atoms.some(a=>!a.velocity))
        fail('LAMMPS 速度列不完整，请同时提供 vx、vy、vz。','Provide vx, vy and vz for every LAMMPS site.');
      frame=fromLammps(frame,options);
    }
    if(!ignore&&format==='xyz')checkVelocityUnits(frame);
    if(!ignore&&format==='xyz'&&frame.unreadVelocity)
      fail('扩展 XYZ 需要 velocity:R:3 和 velocity_units="Angstrom/fs" 或 "Angstrom/ps"。','ExtXYZ needs velocity:R:3 and velocity_units="Angstrom/fs" or "Angstrom/ps".');
    selected={name,frame,ordinal,count:source.count,basis:format==='poscar'||format==='cp2k-input'?'lattice':'cartesian'};
  }
  let f=selected.frame;
  if(pairing){
    const clock=stamp(f,rawHeader);
    if(selected.count>1&&clock.every(x=>x==null))fail('多帧坐标缺少步号和时间，无法明确配对。','Multi-frame coordinates need step or time to match velocities.');
    f=attachSidecar(f,options.sidecar,options.sideUnit,clock);
  }
  f=ignore?discardVelocities(f):velocityFrame(f,options);
  calculatorFrame(f);
  return {...selected,frame:f,format};
}
