// A selection is a derived export. Never prune the calculation, restart state or the .mhresult archive.
import {batchArchive} from './batch.mjs';
import {resultDat,resultLimit,resultName,resultPrediction,resultTables,resultUnits} from './potential-results.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {atomicSpeed,completeVelocities} from './potential-velocity.mjs';
import {writeXyz,writeLammps} from './md.mjs';
import {writeCif,writePoscar} from './vasp.mjs';
import {writePdb} from './pdb.mjs';
import {exportCp2kPair} from './cp2k-input.mjs';

const fail=(message,english)=>{throw Object.assign(Error(message),{english});};
const formats={extxyz:'extxyz',xyz:'xyz',poscar:'vasp',data:'data',cp2k:'inc',cif:'cif',pdb:'pdb'};
export const outputFormats=Object.freeze(Object.keys(formats));
const defaultOptions={scope:'all',first:1,last:null,every:1,thermalEvery:1,includeLast:true,
  format:'extxyz',units:'metal',structures:true,velocity:true,forces:false,thermo:true,stress:false,
  convergence:true,properties:true,atomTable:false};
export const outputPresets=Object.freeze({
  compact:Object.freeze({...defaultOptions,scope:'final',velocity:false,convergence:false,properties:false}),
  standard:Object.freeze({...defaultOptions}),
  detailed:Object.freeze({...defaultOptions,forces:true,stress:true,atomTable:true})
});
const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=30000;
export function outputOptions(data={}){
  const level=data?.level??'standard';
  if(Object.hasOwn(outputPresets,level))return {level,...outputPresets[level]};
  if(level!=='custom')fail('未知输出级别。','Unknown output preset.');
  const o={level};
  for(const [k,value] of Object.entries(defaultOptions)){
    o[k]=data[k]??value;
    if(typeof value==='boolean'&&typeof o[k]!=='boolean')fail('输出开关无效。','Invalid output switch.');
  }
  if(!outputFormats.includes(o.format)||!['metal','real'].includes(o.units)||!['all','current','ends','final','range','stageEnds'].includes(o.scope))
    fail('检查导出范围、结构格式和单位制。','Check the range, structure format and units.');
  if(!positive(o.every)||!positive(o.thermalEvery))fail('间隔请填写 1 到 30000 的整数。','Enter an integer interval of 1 to 30000.');
  if(o.scope==='range'&&(!positive(o.first)||o.last!=null&&(!positive(o.last)||o.last<o.first)))
    fail('起止帧从 1 开始，末帧不能早于起帧。','Frame numbers start at 1. End must be at or after start.');
  if(!['structures','atomTable','thermo','convergence','stress','properties'].some(k=>o[k]))
    fail('请至少选择一类输出。','Select at least one output.');
  return o;
}
export const supportsStageEnds=mode=>['anneal','quench','protocol'].includes(mode);
// A protocol keeps one continuous trajectory. Its boundary belongs to the
// finishing stage, even when the next stage starts with a different ensemble.
function stageEnds(p){
  const {mode,stages}=p.settings;
  if(!supportsStageEnds(mode)||!Array.isArray(stages)||stages.length<2||stages.length>12)
    fail('仅多阶段动力学可选各阶段末帧。','Stage ends require a multi-stage dynamics run.');
  const ends=[];
  let step=0;
  for(const [i,s] of stages.entries()){
    step+=s?.steps;
    const row=p.rows[step];
    if(!positive(s?.steps)||row?.step!==step||row.stage!==i+1||row.index!==step||row.segment!==0)
      fail('缺少可核对的阶段末帧，请按已存帧导出。','Missing a verified stage end. Select saved frames instead.');
    ends.push(step);
  }
  if(step!==p.rows.length-1||p.segments.length!==1)
    fail('阶段与轨迹长度不一致。','The stages do not match the trajectory length.');
  return ends;
}
export function outputSelection(p,options,current=0){
  const o=outputOptions(options),n=p.rows.length,trajectory=[],statistics=[];
  if(o.scope==='current'&&(!Number.isSafeInteger(current)||current<0||current>=n))
    fail('请选择当前帧。','Select a current frame.');
  if(o.scope==='range'&&(o.first>n||o.last>n))
    fail('所选范围超过已保存的帧数。','The range exceeds the saved frames.');
  if(o.scope==='stageEnds'){
    const ends=stageEnds(p);
    trajectory.push(...ends);statistics.push(...ends);
  }else for(const {start,count} of p.segments){
    let a=start,b=start+count-1;
    if(o.scope==='range'){a=Math.max(a,o.first-1);b=Math.min(b,(o.last??n)-1);}
    if(o.scope==='current'){a=Math.max(a,current);b=Math.min(b,current);}
    if(o.scope==='final')a=b;
    if(b<a)continue;
    for(const [dest,stride] of [[trajectory,o.every],[statistics,o.thermalEvery]]){
      if(o.scope==='ends')dest.push(a);
      else for(let k=a;k<=b;k+=stride)dest.push(k);
      if((o.includeLast||o.scope==='ends')&&dest.at(-1)!==b)dest.push(b);
    }
  }
  if(!trajectory.length)fail('未选中已保存帧。','No saved frames selected.');
  const multi=['extxyz','xyz'].includes(o.format);
  if(o.structures&&!multi&&trajectory.length>100)
    fail('独立结构文件最多 100 份。请缩小范围、增加间隔或选择扩展 XYZ。','Limit individual files to 100. Narrow the range, increase the stride or choose ExtXYZ.');
  const hasVelocity=trajectory.some(i=>completeVelocities(p.rows[i].frame));
  const hasStress=statistics.some(i=>p.rows[i].stress!=null);
  if(o.structures&&['data','cif','poscar'].includes(o.format)&&trajectory.some(i=>!p.rows[i].frame.cell))
    fail('所选结构缺少晶胞，请改用 XYZ 或先添加晶胞。','Missing cell. Choose XYZ or add a cell first.');
  if(o.structures&&['cif','poscar'].includes(o.format)&&trajectory.some(i=>!p.rows[i].frame.pbc.every(Boolean)))
    fail('POSCAR 和 CIF 需要三维周期结构。','POSCAR and CIF require 3D periodic structures.');
  // Imported velocities are tied to the original first frame. They are not
  // an aggregate of a later time window.
  const inputVelocity=!!(o.velocity&&o.properties&&hasVelocity&&trajectory[0]===0&&p.tables?.input_velocities);
  return {o,trajectory,statistics,hasVelocity,hasStress,multi,inputVelocity};
}

function mappedFrame(r,o){
  const f=r.frame;
  const shift=['poscar','cif','cp2k'].includes(o.format);
  const hasVel=o.velocity&&completeVelocities(f);
  const frame={...f,title:'MatHPC frame '+(r.index+1),step:r.step,timeFs:r.timeFs,
    origin:shift?[0,0,0]:f.origin,velocityUnit:hasVel?'angstrom/fs':undefined,forceUnit:'eV/Å',
    atoms:f.atoms.map((a,i)=>({
      id:a.id,element:a.element,position:shift?a.position.map((x,k)=>x-f.origin[k]):a.position.slice(),
      ...(hasVel?{velocity:a.velocity.slice()}:{}),...(o.forces?{force:r.forces[i].slice()}:{})
    }))};
  return frame;
}
export function outputStructure(p,index,options){
  const o=outputOptions(options),r=resultPrediction(p,index),f=mappedFrame(r,o);
  const base='frame-'+String(index+1).padStart(5,'0');
  let text;
  if(o.format==='poscar')text=writePoscar(f,{precision:12,includeVelocities:!!f.velocityUnit});
  else if(o.format==='cif')text=writeCif(f,{precision:12});
  else if(o.format==='pdb')text=writePdb(f);
  else if(o.format==='cp2k'){
    text=exportCp2kPair(f,{includeFixed:false,precision:12}).files[0].text;
    if(f.velocityUnit)text+='\n&VELOCITY\n'+f.atoms.map(a=>'  '+a.velocity.map(v=>v/atomicSpeed).join(' ')).join('\n')+'\n&END VELOCITY\n';
  }else if(o.format==='data'){
    f.lammpsExportUnits=o.units;
    // Positions and speeds in result frames are Å and Å/fs, even when
    // the input was a dump mapped from a different LAMMPS length scale.
    f.lammpsExportScale=1;
    if(f.velocityUnit)f.velocityUnitSource='converted';
    for(const [i,a] of f.atoms.entries()){
      a.id=i+1;
      a.mass=atomicWeight.get(a.element);
      if(!Number.isFinite(a.mass))fail('缺少标准原子质量，请先用扩展 XYZ 导出。','Atomic mass unavailable. Use ExtXYZ.');
    }
    const title='LAMMPS data from MatHPC Workbench # units: '+o.units+' boundary: '+f.pbc.map(b=>b?'p':'f').join('');
    text=writeLammps(f).replace(/^[^\n]*/,title);
  }else text=writeXyz(f,o.format);
  return {name:base+'.'+formats[o.format],text};
}
function atomData(p,trajectory,vel,force){
  const columns=['frame','row','id','element','x_A','y_A','z_A',...(vel?['vx_A_fs','vy_A_fs','vz_A_fs']:[]),
    ...(force?['fx_eV_A','fy_eV_A','fz_eV_A']:[])];
  const rows=[];
  for(const k of trajectory){
    const r=p.rows[k];
    r.frame.atoms.forEach((a,i)=>rows.push([k,i+1,a.id,a.element,...a.position,
      ...(vel?a.velocity??[null,null,null]:[]),...(force?r.forces[i]:[])]));
  }
  return resultDat({columns,rows});
}
function selectedTable(table,chosen,indices){
  const i=table.columns.indexOf('frame');
  const rows=i<0?table.rows:table.rows.filter(row=>indices.has(row[i]));
  if(!chosen)return {...table,rows};
  const mask=table.columns.map((c,k)=>c==='frame'||chosen.includes(c)?k:-1).filter(k=>k>=0);
  if(!mask.some(k=>k!==i))fail('每张选中的表至少需要一列数据。','Select at least one data column per selected table.');
  return {columns:mask.map(k=>table.columns[k]),rows:rows.map(row=>mask.map(k=>row[k]))};
}
// Count only rows in tables that will actually be written. A spectrum without
// a frame column covers the calculation, not each sampled trajectory frame.
export function outputTableSelection({o,statistics,inputVelocity},tables,{columns,properties}={}){
  const selected=[],series=new Set(statistics),written=new Set(),aggregate=[];
  for(const [key,table] of Object.entries(tables)){
    if(key==='frames'||(key==='input_velocities'&&!inputVelocity))continue;
    const core=['thermo','stress','convergence'].includes(key);
    if(core?!o[key]:!o.properties||properties&&!properties.includes(key))continue;
    const sub=selectedTable(table,columns?.[key],series);
    if(!sub.rows.length)continue;
    selected.push({key,core,sub});
    const frame=sub.columns.indexOf('frame');
    if(frame<0)aggregate.push(key);
    else for(const row of sub.rows)written.add(row[frame]);
  }
  return {selected,aggregate,frames:statistics.filter(k=>written.has(k))};
}
function structureUnits(o,vel){
  if(!o.structures)return null;
  const vectors=vel&&!['xyz','pdb','cif'].includes(o.format);
  const velocity=!vectors?null:o.format==='cp2k'?'bohr/au_t':o.format==='data'&&o.units==='metal'?'Å/ps':'Å/fs';
  return {position:resultUnits.position,velocity,force:o.forces&&o.format==='extxyz'?resultUnits.force:null};
}
export function outputFiles(p,options,{current=0,legacyTables=false,legacyExport=false,tables=resultTables(p,{raw:legacyTables}),columns,properties}={}){
  const plan=outputSelection(p,options,current);
  const {o,trajectory,statistics,hasVelocity,hasStress,multi}=plan;
  if(legacyExport&&o.scope==='stageEnds')fail('旧版输出不支持阶段末帧。','Legacy exports cannot select stage ends.');
  const files=[],included=new Set(),encoder=new TextEncoder(),notes=[];
  let bytes=22;
  const check=()=>{
    if(bytes>resultLimit||files.length>128)
      fail('所选输出超过 64 MiB 或 128 份文件。请减少帧数或字段。','Over 64 MiB or 128 files. Reduce sampled frames or fields.');
  };
  function add(name,text){
    if(!/^[A-Za-z][A-Za-z0-9_.-]{0,100}$/.test(name)||included.has(name.toLowerCase()))
      fail('导出文件名无效或重复。','Invalid or duplicate export name.');
    included.add(name.toLowerCase());
    bytes+=76+2*name.length+encoder.encode(text).byteLength;
    files.push({name,text});check();
  }
  if(o.structures){
    if(multi){
      const chunks=[];let taken=0;
      for(const k of trajectory){
        const {text}=outputStructure(p,k,o);taken+=text.length;
        if(taken>resultLimit)fail('轨迹过大，请增大采样间隔。','Trajectory too large. Increase the stride.');
        chunks.push(text);
      }
      add('trajectory.'+formats[o.format],chunks.join(''));
    }else for(const k of trajectory){const f=outputStructure(p,k,o);add(f.name,f.text);}
    if(o.format==='data')notes.push('LAMMPS atomic, '+o.units+', standard atomic masses. Sequential IDs follow original rows. No bonds or force field.');
    if(o.format==='poscar')notes.push('POSCAR groups sites by first element occurrence, with velocities in the same order.');
    if(['cp2k','poscar','cif'].includes(o.format))notes.push('Coordinates are relative to the cell origin.');
    if(o.format==='cp2k')notes.push('Include this geometry fragment inside SUBSYS. Velocities are in bohr/au_t.');
    if(o.format==='pdb'||o.format==='xyz')notes.push('Plain XYZ and PDB are for visualization. Periodicity and precision can be lost.');
  }
  const vel=o.velocity&&hasVelocity;
  const needsSide=o.structures&&((o.forces&&o.format!=='extxyz')||(vel&&['xyz','pdb','cif'].includes(o.format)));
  if(o.atomTable||needsSide)add('atoms.dat',atomData(p,trajectory,vel,o.forces));
  if(o.velocity&&!hasVelocity)notes.push('No saved velocities in this selection.');
  if(o.stress&&!hasStress)notes.push('No stress tensor in this selection.');
  const {selected,aggregate,frames}=outputTableSelection(plan,tables,{columns,properties});
  for(const {key,core,sub} of selected)add((core?'':'analysis-')+key+'.dat',resultDat(sub,legacyTables?undefined:key));
  if(!files.length)fail('所选数据在这次计算中不可用。请改选结构或其他表格。','No data for this selection. Choose structures or another table.');
  // Presets use the same units and frame coverage for all streams. Keep their
  // original bytes, also used to verify older multi-model archives.
  const custom=o.level==='custom'&&!legacyExport;
  const statisticsFrames=custom?frames:statistics;
  const index=new Set(!custom||o.structures||o.atomTable?trajectory:[]);
  for(const i of statisticsFrames)index.add(i);
  add('frames.dat',resultDat(selectedTable(tables.frames,null,index)));
  const manifest={format:'MatHPC export',version:custom?2:1,task:p.settings.mode,models:p.models,
    units:resultUnits,...(custom?{structureUnits:structureUnits(o,vel)}:{}),
    options:o,frameBase:0,structureFrames:o.structures?trajectory:[],
    siteFrames:o.atomTable||needsSide?trajectory:[],statisticsFrames,
    aggregateTables:aggregate,entries:files.map(f=>f.name),notes};
  add('export.json',JSON.stringify(manifest,null,2)+'\n');
  return files;
}
export async function saveOutput(p,options,selection,win=window){
  const files=outputFiles(p,options,selection),archive=batchArchive(files),name=resultName(p)+'-export.zip';
  return saveOutputArchive(name,archive,win);
}
export async function saveOutputArchive(name,archive,win=window){
  if(win.rdtNative?.saveCp2kArchive){
    const answer=await win.rdtNative.saveCp2kArchive(name,await archive.arrayBuffer(),'potential-output');
    if(answer?.cancelled||answer?.canceled)return false;
    if(!answer?.ok&&!answer?.path)fail(answer?.error??'输出保存失败。',answer?.error??'Could not save output.');
  }else{
    const url=URL.createObjectURL(archive),link=win.document.createElement('a');
    link.href=url;link.download=name;link.click();win.setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  return true;
}
