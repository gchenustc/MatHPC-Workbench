// MatHPC Results v1. All saved quantities have the same meaning for every
// calculator. One observed frame is the join key for every table and view.
// A file may be opened offline, without a weight, adapter, or source path.
import {hasFrameVelocities,velocityFrame,needVelocities} from './potential-velocity.mjs';
import {requestBlobDownload,saveReceipt} from './save-receipt.mjs';
import {batchArchive,readStoredArchive} from './batch.mjs';
import {calculatorFrame,composition,energyXyz,potentials,pressureFactor} from './energy-calculator.mjs';
import {checkEvolutionFrame,targetAt} from './energy-evolution.mjs';
import {meanDisplacement,protocols,sameDynamicsLayout,matchesDynamicsCell,uncoupledDynamics} from './potential-dynamics.mjs';
import {geometrySpace} from './potential-constraints.mjs';
import {measuredStats,measuredThermalStates} from './potential-ensemble-evidence.mjs';

export const resultLimit=64*1024*1024;
export const resultFormat='MatHPC Results',resultVersion=1;
export const resultUnits=Object.freeze({position:'Å',energy:'eV',force:'eV/Å',velocity:'Å/fs',
  time:'fs',temperature:'K',volume:'Å³',pressure:'GPa (compression positive)',
  stress:'eV/Å³ (tension positive)',stressTable:'GPa (tension positive)'});
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const json=value=>JSON.stringify(value)+'\n';
const token=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_.-]{0,62}$/.test(value);
const label=value=>typeof value==='string'&&value.length>0&&value.length<150&&!/[\u0000-\u001f<>\\]/.test(value);
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const numeric=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e50;
const nullable=v=>v===null||numeric(v);
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(numeric);
const digestRe=/^[0-9a-f]{64}$/;
const same=(a,b)=>json(a)===json(b);
function requireValid(value){
  if(!value)throw Object.assign(Error('结果包不完整或数据不一致。请重新选择原始 .mhresult 或完整结果目录。'),
    {english:'Missing or inconsistent result data. Choose the original .mhresult or the complete result folder.'});
}
function limit(value){
  if(!value)throw Object.assign(Error('结果超过单包限制。请减少输出帧或分批计算。'),
    {english:'This result exceeds the package limit. Save fewer frames or use smaller batches.'});
}
export async function resultDigest(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
}

// Calculation options are numeric values, symbolic choices and constrained
// indices. Never save the selected file, folder, user name, or a remote URI.
export const resultSettings=value=>parameters(value);
function parameters(value,depth=0){
  requireValid(depth<=6);
  if(value===null||numeric(value)||typeof value==='boolean')return value;
  if(typeof value==='string'){
    requireValid(value.length<=2048&&!/[\u0000-\u0008\u000b-\u001f<>\\/:]/.test(value));
    return value;
  }
  if(Array.isArray(value)){
    requireValid(value.length<=10000);
    return value.map(v=>parameters(v,depth+1));
  }
  requireValid(value&&Object.getPrototypeOf(value)===Object.prototype&&Object.keys(value).length<=150);
  const safe={};
  for(const [k,v] of Object.entries(value)){
    requireValid(token(k)&&!['constructor','prototype'].includes(k));
    if(v!==undefined&&!/path|url|directory|file|password|token|credential|author|hostname|username|source|folder|^name$/i.test(k))
      safe[k]=parameters(v,depth+1);
  }
  return safe;
}
function geometry(frame,velocities=false){
  const clean=calculatorFrame(frame);
  if(velocities){
    clean.atoms.forEach((a,i)=>{
      const v=frame.atoms[i].velocity;
      requireValid(vector(v));
      a.velocity=v.slice();
    });
  }
  return clean;
}
// Keep v1's canonical geometry and trajectory intact. The optional property
// records Cartesian input *before* any drift removal or constraint projection.
// Row indices refer to initial.atoms, not floating point casts of atom IDs.
const inputVelocityColumns=['site','vx_A_fs','vy_A_fs','vz_A_fs'];
export function importedVelocityRows(frame){
  if(!frame || !hasFrameVelocities(frame) ||
      !(frame.velocityUnit||frame.cp2kVelocityUnit||frame.lammps))return null;
  const normalized=velocityFrame(frame);
  needVelocities(normalized);
  return normalized.atoms.map((a,i)=>[i+1,...a.velocity]);
}
const rattleStart=s=>s.integrator==='rattle'&&['nve','nvt'].includes(s.mode);
export function matchesStartingSites({initial,settings:s},frame){
  const recorded=geometry(frame);
  if(!rattleStart(s))return same(recorded,initial);
  // Replay the pre-force projection from runConstrained. Checking only
  // constraint residuals would also accept translated or exchanged sites.
  try{
    checkEvolutionFrame(initial,s);
    const n=initial.atoms.length,{locks,frozen}=s;
    const indices=(a,min,max,limit)=>Array.isArray(a)&&a.length>=min&&a.length<=max&&
      a.every(i=>whole(i)&&i<limit)&&new Set(a).size===a.length;
    if(s.cellMode!=='fixed'||recorded.atoms.length!==n||
        !Array.isArray(locks)||locks.length>64||!locks.every(l=>indices(l.idx,2,4,n)&&numeric(l.target))||
        !Array.isArray(frozen)||frozen.length>4*n||!frozen.every(f=>whole(f.i)&&f.i<n&&
          ['cartesian','lattice'].includes(f.basis)&&indices(f.axes,1,3,3)))return false;
    const expected=geometrySpace(initial,s).satisfy(initial,1e-11);
    return same(recorded,expected);
  }catch{return false;}
}
function validateStartingState(p){
  const t=p.tables.input_velocities;
  // Thermal starts and earlier v1 files may have no raw velocity table.
  if(!t&&!rattleStart(p.settings))return;
  const first=p.rows[0];
  requireValid(first.step===0&&first.timeFs===0&&matchesStartingSites(p,first.frame));
  if(t)requireValid(p.settings.start==='velocities'&&same(t.columns,inputVelocityColumns)&&
    t.rows.length===p.initial.atoms.length&&
    t.rows.every(([site,x,y,z],i)=>site===i+1&&vector([x,y,z])&&Math.hypot(x,y,z)<=10));
}
export function resultInputFrame(p){
  if(!p.tables?.input_velocities)return null;
  validateStartingState(p);
  const clean=geometry(p.initial);
  clean.velocityUnit='angstrom/fs';
  clean.atoms.forEach((a,i)=>{a.velocity=p.tables.input_velocities.rows[i].slice(1);});
  return clean;
}

function modelRecord(r){
  const m=potentials[r.modelId];
  const record={id:r.modelId,name:r.model,tag:r.modelTag??m?.tag,version:r.modelVersion??m?.version,sha256:r.modelDigest};
  requireValid(token(record.id)&&token(record.tag)&&label(record.name)&&label(record.version)&&digestRe.test(record.sha256));
  return record;
}
const metrics=['timeFs','percent','kineticEnergy','totalEnergy','temperature','instantPressure','energyDrift',
  'volumeMove','targetPressure','targetTemperature','enthalpy','residual','reactionDistance','iteration','image','stage'];
function observation(r,point,index,segment,ordinal,settings){
  const step=point.step??ordinal;
  const values=Object.fromEntries(metrics.map(k=>[k,point[k]??null]));
  values.targetPressure??=settings.pressureGPa??(r.volume!=null?settings.externalGPa:null)??null;
  values.targetTemperature??=['nvt','npt'].includes(settings.mode)?settings.temperature:null;
  const warnings=[...new Set([...(r.warnings??[]),...(point.warnings??[])])];
  const row={index,segment,step,modelId:r.modelId,frame:geometry(r.frame,values.timeFs!==null),
    energy:r.energy,forces:r.forces,energies:r.energies??null,stress:r.stress??null,volume:r.volume??null,
    pressure:r.pressure??null,minDistance:r.minDistance??null,charge:r.charge??null,multiplicity:r.multiplicity??null,
    warnings,...values};
  validateObservation(row);
  return row;
}
function close(a,b){return Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));}
function validateObservation(o){
  const n=o.frame.atoms.length;
  requireValid(whole(o.step)&&numeric(o.energy)&&Array.isArray(o.forces)&&o.forces.length===n&&o.forces.every(vector));
  requireValid(o.energies===null||Array.isArray(o.energies)&&o.energies.length===n&&o.energies.every(numeric));
  requireValid(nullable(o.minDistance)&&nullable(o.charge)&&nullable(o.multiplicity)&&metrics.every(k=>nullable(o[k])));
  requireValid(Array.isArray(o.warnings)&&o.warnings.length<64&&o.warnings.every(token));
  const periodic=o.frame.pbc.every(Boolean);
  if(periodic){
    const [a,b,c]=o.frame.cell;
    const volume=Math.abs(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]));
    requireValid(numeric(o.volume)&&o.volume>0&&close(o.volume,volume));
  }else requireValid(o.volume===null&&o.stress===null&&o.instantPressure===null);
  if(o.stress!==null){
    const t=o.stress;
    requireValid(Array.isArray(t)&&t.length===3&&t.every(vector)&&numeric(o.pressure));
    requireValid(close(o.pressure,-pressureFactor*(t[0][0]+t[1][1]+t[2][2])/3));
    for(let i=0;i<3;i++)for(let j=0;j<i;j++)requireValid(close(t[i][j],t[j][i]));
  }else requireValid(o.pressure===null);
  if(o.timeFs!==null)requireValid(o.timeFs>=0&&o.frame.atoms.every(a=>vector(a.velocity)));
  if(o.kineticEnergy!==null)requireValid(o.kineticEnergy>=0&&numeric(o.totalEnergy)&&close(o.energy+o.kineticEnergy,o.totalEnergy));
}
function tablesFor(tables,n){
  requireValid(tables&&Object.getPrototypeOf(tables)===Object.prototype&&Object.keys(tables).length<=48);
  return Object.fromEntries(Object.entries(tables).map(([key,t])=>{
    requireValid(/^[a-z][a-z0-9_-]{0,47}$/.test(key)&&!/^(?:frames|thermo|stress|convergence|con|prn|aux|nul|com\d|lpt\d|constructor|prototype)$/.test(key));
    const {columns,rows}=t;
    requireValid(Array.isArray(columns)&&columns.length>=2&&columns.length<=128&&columns.every(token)&&
      new Set(columns).size===columns.length&&Array.isArray(rows)&&rows.length<=250000);
    const ref=columns.indexOf('frame');
    requireValid(rows.every(row=>Array.isArray(row)&&row.length===columns.length&&row.every(nullable)&&
      (ref<0||row[ref]===null||whole(row[ref])&&row[ref]<n)));
    return [key,{columns,rows}];
  }));
}
// Each row refers to a one-based atom in the recorded geometry, not to a
// magnetic sublattice. Never infer signs, a net magnetization or an electronic gap.
const magneticColumns=['frame','atom','moment_abs_muB'];
const momentsByFrame=new WeakMap();
function indexMoments(packet){
  const t=packet.tables.magnetic_sites;
  if(!t){requireValid(packet.settings.mode!=='magnetic');return;}
  requireValid(same(t.columns,magneticColumns)&&t.rows.length>0);
  let previous=-1,bucket;
  const byFrame=new Map();
  for(const [index,site,value] of t.rows){
    requireValid(whole(index)&&packet.rows[index]&&numeric(value)&&value>=0);
    if(index!==previous){
      requireValid(index>previous);previous=index;
      bucket=[];byFrame.set(index,bucket);
    }
    requireValid(site===bucket.length+1);
    bucket.push(value);
  }
  for(const [index,values] of byFrame)requireValid(values.length===packet.rows[index].frame.atoms.length);
  if(packet.settings.mode==='magnetic')requireValid(packet.rows.length===1&&byFrame.has(0));
  momentsByFrame.set(t,byFrame);
}
// A scheduled target is present on every NPT frame. Only recorded volume
// proposals count as trials. Frame indices are global, stage steps start at 1.
function barostatTrials(settings,observations){
  if(!['npt','load','protocol','ramp','anneal','quench'].includes(settings.mode))return null;
  const rows=[];
  let previous,stageStart=0;
  for(const o of observations){
    if(!previous||previous.segment!==o.segment)stageStart=0;
    else if(o.stage!==previous.stage)stageStart=previous.step;
    previous=o;
    if(!o.volumeMove)continue;
    requireValid((o.volumeMove===1||o.volumeMove===-1)&&numeric(o.targetPressure)&&numeric(o.timeFs)&&o.step>stageStart);
    rows.push([o.index,o.stage??1,o.step-stageStart,o.timeFs,o.targetPressure,o.instantPressure,o.volumeMove===1?1:0]);
  }
  return rows.length?{columns:['frame','stage','local_step','time_fs','target_GPa','instant_GPa','accepted'],rows}:null;
}
export function resultFromRun(run,initial,{id=crypto.randomUUID(),created=new Date().toISOString()}={}){
  const settings=parameters(run.settings),models=new Map(),rows=[],segments=[];
  requireValid(token(settings.mode)&&run.series?.length>0);
  const moments=[];
  let sites=0;
  for(const [segment,series] of run.series.entries()){
    const first=series[0],meta=modelRecord(first),old=models.get(meta.id);
    requireValid(!old||same(old,meta));
    models.set(meta.id,meta);
    const start=rows.length,summary=run.summaries[segment];
    requireValid(summary.points.length===series.length&&series.length>0);
    const status=summary.status??run.evolution?.status??'completed';
    requireValid(token(status));
    segments.push({segment,start,count:series.length,modelId:meta.id,status});
    for(const [i,r] of series.entries()){
      requireValid(same(modelRecord(r),meta));
      sites+=r.frame.atoms.length;
      limit(sites<=180000&&rows.length<30000);
      if(r.magmoms){
        requireValid(Array.isArray(r.magmoms)&&r.magmoms.length===r.frame.atoms.length);
        r.magmoms.forEach((v,k)=>moments.push([rows.length,k+1,v]));
      }
      rows.push(observation(r,summary.points[i],rows.length,segment,i,settings));
    }
  }
  const extra={...run.tables};
  requireValid(!Object.hasOwn(extra,'input_velocities')&&!Object.hasOwn(extra,'barostat_trials'));
  const trials=barostatTrials(settings,rows);
  if(trials)extra.barostat_trials=trials;
  const imported=settings.start==='velocities'&&importedVelocityRows(initial);
  if(imported)extra.input_velocities={columns:inputVelocityColumns.slice(),rows:imported};
  if(moments.length)extra.magnetic_sites={columns:magneticColumns.slice(),rows:moments};
  const packet={id,created,settings,models:[...models.values()],segments,initial:geometry(initial??rows[0].frame),
    rows,tables:tablesFor(extra,rows.length)};
  validatePacket(packet);
  return packet;
}
// Basic MD and protocols save every integration step. Sampled ensembles
// have a different clock. A boundary frame belongs to the finishing stage.
function validateSchedule({settings:s,segments,rows,tables}){
  const staged=Object.hasOwn(protocols,s.mode);
  if(!staged&&!['nve','nvt','npt'].includes(s.mode))return;
  if(s.mode==='nve'){
    // A stored NVE segment can be sampled or start after step zero. Keep
    // its measured values available. Comparison checks its own time origin
    // and shared input. No thermostat or volume move is valid here.
    requireValid(uncoupledDynamics(s,rows));
    for(const segment of segments){
      const base=rows[segment.start].frame;
      for(let i=segment.start+1;i<segment.start+segment.count;i++){
        const f=rows[i].frame;
        requireValid(sameDynamicsLayout(base,f)&&matchesDynamicsCell(base.cell,f.cell));
      }
    }
    return;
  }
  // Earlier v1 and sampled inputs can lack an integration step count.
  if(s.mode==='nvt'&&s.steps===undefined&&s.endTemperature===undefined&&s.endPressure===undefined)return;
  const plan=staged?s.stages:[s],{stages,displacement}=tables;
  requireValid(segments.length===1&&s.steps===rows.length-1&&numeric(s.dt)&&s.dt>=.001&&s.dt<=2);
  if(staged){
    const expected=s.mode==='anneal'||s.mode==='quench'?3:1;
    requireValid(Array.isArray(plan)&&(s.mode==='protocol'?plan.length>=2&&plan.length<=12:plan.length===expected));
    requireValid(stages?.rows.length===plan.length&&same(stages.columns,
      ['frame','stage','first_step','last_step','time_fs','mean_K','mean_P_GPa','volume_acceptance']));
    requireValid(displacement?.rows.length===rows.length&&same(displacement.columns,
      ['frame','time_fs','MSD_A2','stage','bath_K','pressure_GPa']));
  }
  const first=rows[0].frame;
  const temperature=x=>numeric(x)&&x>0&&x<=5000,pressure=x=>numeric(x)&&Math.abs(x)<=1000;
  let offset=0;
  for(const [j,p] of plan.entries()){
    requireValid(['nve','nvt','npt'].includes(p?.mode)&&whole(p.steps)&&p.steps>=1&&p.steps<=500&&offset+p.steps<=s.steps);
    const npt=p.mode==='npt',bath=p.mode!=='nve';
    if(staged&&s.mode!=='protocol')requireValid(bath&&p.mode===plan[0].mode&&(s.mode!=='load'||npt));
    if(bath)requireValid(temperature(p.temperature)&&(!staged&&p.endTemperature===undefined||temperature(p.endTemperature)));
    else requireValid(p.endTemperature===undefined&&p.tauFs===undefined);
    if(npt)requireValid(first.pbc.every(Boolean)&&pressure(p.pressureGPa)&&(!staged&&p.endPressure===undefined||pressure(p.endPressure))&&
      whole(p.barostatInterval)&&p.barostatInterval>=1&&p.barostatInterval<=p.steps&&
      numeric(p.volumeStep)&&p.volumeStep>=.001&&p.volumeStep<=5);
    else requireValid(p.endPressure===undefined&&p.pressureGPa===undefined);
    let sumT=0,sumP=0,trials=0,accepted=0;
    for(let k=j?1:0;k<=p.steps;k++){
      const i=offset+k,r=rows[i],target=targetAt(p,k);
      requireValid(r.step===i&&r.stage===(staged?j+1:null)&&r.timeFs===i*s.dt&&
        r.targetTemperature===(bath?target.temperature:null)&&r.targetPressure===target.pressureGPa);
      if(npt&&k>0&&k%p.barostatInterval===0){
        requireValid(r.volumeMove===1||r.volumeMove===-1);
        trials++;
        if(r.volumeMove===1)accepted++;
      }else requireValid(r.volumeMove===(npt?0:null));
      requireValid(sameDynamicsLayout(first,r.frame));
      if(i){
        const prev=rows[i-1],acceptedMove=r.volumeMove===1;
        const scale=acceptedMove?Math.cbrt(r.volume/prev.volume):1;
        requireValid(matchesDynamicsCell(prev.frame.cell,r.frame.cell,scale));
        if(acceptedMove)requireValid(Math.abs(r.volume-prev.volume)<=rows[0].volume*(p.volumeStep/100+1e-10));
      }
      if(!staged)continue;
      const [frame,time,msd,stage,t,P]=displacement.rows[i];
      requireValid(frame===i&&time===r.timeFs&&stage===r.stage&&t===r.targetTemperature&&P===r.targetPressure);
      requireValid(numeric(msd)&&msd>=0&&close(msd,meanDisplacement(first,r.frame)));
      if(k){
        requireValid(numeric(r.temperature)&&r.temperature>=0);
        sumT+=r.temperature;
        sumP=sumP===null||r.instantPressure===null?null:sumP+r.instantPressure;
      }
    }
    if(staged){
      const last=offset+p.steps;
      requireValid(same(stages.rows[j],[last,j+1,offset+1,last,last*s.dt,sumT/p.steps,
        sumP===null?null:sumP/p.steps,trials?accepted/trials:null]));
    }
    offset+=p.steps;
  }
  requireValid(offset===s.steps);
}

function validatePacket(p){
  requireValid(typeof p.id==='string'&&/^[0-9a-f-]{36}$/.test(p.id)&&typeof p.created==='string'&&
    Number.isFinite(Date.parse(p.created))&&new Date(p.created).toISOString()===p.created);
  requireValid(token(p.settings.mode)&&same(parameters(p.settings),p.settings)&&same(geometry(p.initial),p.initial));
  requireValid(Array.isArray(p.models)&&p.models.length>0&&p.models.length<=64&&
    new Set(p.models.map(m=>m.id)).size===p.models.length);
  for(const m of p.models)requireValid(token(m.id)&&token(m.tag)&&label(m.name)&&label(m.version)&&digestRe.test(m.sha256));
  requireValid(Array.isArray(p.rows)&&p.rows.length>0&&p.rows.length<=30000&&
    Array.isArray(p.segments)&&p.segments.length>0&&p.segments.length<=p.rows.length);
  let start=0,sites=0;
  for(const [s,seg] of p.segments.entries()){
    requireValid(s===seg.segment&&seg.start===start&&whole(seg.count)&&seg.count>0&&seg.count<=p.rows.length-start&&
      token(seg.status)&&p.models.some(m=>m.id===seg.modelId));
    let previous=null;
    for(let i=0;i<seg.count;i++){
      const o=p.rows[start];
      requireValid(o.index===start++&&o.segment===s&&o.modelId===seg.modelId&&
        same(geometry(o.frame,o.timeFs!==null),o.frame));
      limit((sites+=o.frame.atoms.length)<=180000);
      validateObservation(o);
      if(previous)requireValid(o.step>previous.step&&(o.timeFs===null||previous.timeFs===null||o.timeFs>previous.timeFs));
      previous=o;
    }
  }
  requireValid(start===p.rows.length&&same(tablesFor(p.tables,start),p.tables));
  validateStartingState(p);
  validateSchedule(p);
  // Earlier v1 packages have no trial table. Do not add a member on read.
  if(p.tables.barostat_trials)requireValid(same(p.tables.barostat_trials,barostatTrials(p.settings,p.rows)));
  indexMoments(p);
}
export function resultPrediction(p,index){
  const row=p.rows[index],m=p.models.find(meta=>meta.id===row.modelId),n=row.forces.length;
  const magnitudes=row.forces.map(f=>Math.hypot(...f)),maxForce=Math.max(...magnitudes);
  const netForce=row.forces.reduce((sum,f)=>sum.map((x,j)=>x+f[j]),[0,0,0]);
  const moments=p.tables.magnetic_sites;
  if(moments&&!momentsByFrame.has(moments))indexMoments(p);
  const magmoms=momentsByFrame.get(moments)?.get(index);
  const atoms=row.frame.atoms.map((a,i)=>({...a,force:row.forces[i],...(row.energies?{siteEnergy:row.energies[i]}:{})}));
  return {...row,...(magmoms?{magmoms}:{}),model:m.name,modelTag:m.tag,modelVersion:m.version,modelDigest:m.sha256,
    frame:{...row.frame,atoms},pbc:row.frame.pbc,composition:composition(row.frame),meanEnergy:row.energy/n,
    magnitudes,maxForce,maxIndex:magnitudes.indexOf(maxForce),netForce,
    rmsForce:Math.sqrt(magnitudes.reduce((a,b)=>a+b*b,0)/n)};
}

// A v1 result archive must reproduce its original DAT bytes on reopen.
// Use an explicit target pressure header only in stand-alone table exports.
export function resultDat({columns,rows},exportTable){
  const header=exportTable==='displacement'&&!columns.includes('target_GPa')
    ?columns.map(c=>c==='pressure_GPa'?'target_GPa':c):columns;
  return ['# '+header.join('\t'),...rows.map(row=>row.map(x=>x??'NA').join('\t')),''].join('\n');
}
// Older monotonic scans marked every point as loading. Only repair the
// derived table when all candidates reproduce the stored descending grid.
export function legacyUnloading({settings,tables}){
  const grid=settings.pressures,t=tables.lattice;
  if(!t||!['pressure','phases'].includes(settings.mode)||!Array.isArray(grid)||grid.length<2||
    !grid.every((p,i)=>Number.isFinite(p)&&(!i||p<grid[i-1])))return false;
  const [target,candidate,branch]=['target_GPa','candidate','branch'].map(key=>t.columns.indexOf(key));
  return Math.min(target,candidate,branch)>=0&&t.rows.length>0&&t.rows.length%grid.length===0&&
    t.rows.every((r,i)=>r[branch]===1&&r[candidate]===1+Math.floor(i/grid.length)&&r[target]===grid[i%grid.length]);
}
export function resultTables(p,{raw=false}={}){
  const frames={columns:['frame','segment','step','time_fs','stage','image','iteration','reaction_A','volume_pct'],rows:[]};
  const thermo={columns:['frame','energy_eV','per_atom_eV','kinetic_eV','total_eV','change_eV','enthalpy_eV',
    'T_K','target_K','volume_A3','P_static_GPa','P_instant_GPa','P_target_GPa','volume_move'],rows:[]};
  const stress={columns:['frame','xx_GPa','yy_GPa','zz_GPa','yz_GPa','xz_GPa','xy_GPa'],rows:[]};
  const convergence={columns:['frame','max_force_eV_A','rms_force_eV_A','residual','max_force_atom_row'],rows:[]};
  for(const o of p.rows){
    const i=o.index,r=resultPrediction(p,i);
    frames.rows.push([i,o.segment,o.step,o.timeFs,o.stage,o.image,o.iteration,o.reactionDistance,o.percent]);
    thermo.rows.push([i,o.energy,r.meanEnergy,o.kineticEnergy,o.totalEnergy,o.energyDrift,o.enthalpy,o.temperature,
      o.targetTemperature,o.volume,o.pressure,o.instantPressure,o.targetPressure,o.volumeMove]);
    const t=o.stress;
    if(t)stress.rows.push([i,...[t[0][0],t[1][1],t[2][2],t[1][2],t[0][2],t[0][1]].map(x=>x*pressureFactor)]);
    convergence.rows.push([i,r.maxForce,r.rmsForce,o.residual,r.maxIndex+1]);
  }
  const tables={frames,thermo,convergence,...(stress.rows.length?{stress}:{}),...p.tables};
  if(!raw){
    for(const key of ['ensemble_stats','ensemble_blocks'])
      if(tables[key])tables[key]=measuredStats(p.settings,tables[key]);
    if(tables.thermal_states)tables.thermal_states=measuredThermalStates(p.settings,tables.thermal_states,tables.thermal_blocks);
    if(legacyUnloading(p)){
      const t=tables.lattice,i=t.columns.indexOf('branch');
      tables.lattice={...t,rows:t.rows.map(row=>{const copy=row.slice();copy[i]=-1;return copy;})};
    }
  }
  return tables;
}
function inputXyz(f){
  const header=['Properties=species:S:1:pos:R:3:source_id:S:1','length_units=angstrom',
    'pbc="'+f.pbc.map(b=>b?'T':'F').join(' ')+'"','Origin="'+f.origin.join(' ')+'"'];
  if(f.cell)header.push('Lattice="'+f.cell.flat().join(' ')+'"');
  return [f.atoms.length,header.join(' '),...f.atoms.map(a=>[a.element,...a.position,a.id].join(' ')),''].join('\n');
}
function content(p){
  const tables=resultTables(p,{raw:true});
  const summary={task:p.settings.mode,frames:p.rows.length,segments:p.segments,
    warnings:[...new Set(p.rows.flatMap(o=>o.warnings))],
    endpoints:p.segments.map(s=>{
      const o=resultPrediction(p,s.start+s.count-1);
      return {frame:o.index,composition:o.composition,atoms:o.frame.atoms.length,energy:o.energy,
        maxForce:o.maxForce,pressure:o.pressure,temperature:o.temperature};
    })};
  const xyz=o=>energyXyz(resultPrediction(p,o.index),o).replace(/^Properties=/m,
    'frame='+o.index+' segment='+o.segment+' Properties=');
  const files=new Map();
  function put(name,text){files.set(name,encoder.encode(text));}
  put('input.json',json({settings:p.settings,initial:p.initial}));
  put('summary.json',json(summary));
  put('data/observations.json',json({rows:p.rows,tables:p.tables}));
  put('run.log',[resultFormat+' v'+resultVersion,p.created+' '+p.settings.mode,
    ...p.models.map(m=>m.tag+' '+m.version+' SHA256 '+m.sha256),
    ...p.segments.map(s=>'segment '+s.segment+' '+s.modelId+' frames '+s.start+'..'+(s.start+s.count-1)+' '+s.status),
    ...summary.warnings.map(v=>'warning '+v),''].join('\n'));
  put('initial.extxyz',inputXyz(p.initial));
  put('final.extxyz',p.segments.map(s=>xyz(p.rows[s.start+s.count-1])).join(''));
  put('trajectory/trajectory.extxyz',p.rows.map(xyz).join(''));
  for(const [key,t] of Object.entries(tables)){
    const dir=key==='frames'?'trajectory':Object.hasOwn(p.tables,key)?'properties':'data';
    put(dir+'/'+key+'.dat',resultDat(t));
  }
  return files;
}
const allowed=name=>/^(?:(?:manifest|input|summary)\.json|run\.log|(?:initial|final)\.extxyz|trajectory\/(?:trajectory\.extxyz|frames\.dat)|data\/(?:observations\.json|(?:thermo|stress|convergence)\.dat)|properties\/[a-z][a-z0-9_-]{0,47}\.dat)$/.test(name);
async function describe(files){
  const members=[];
  let size=0;
  for(const [name,bytes] of files){
    requireValid(allowed(name)&&bytes instanceof Uint8Array);
    limit((size+=bytes.length)<=resultLimit);
    if(name!=='manifest.json')members.push({name,bytes:bytes.length,sha256:await resultDigest(bytes)});
  }
  return members.sort((a,b)=>a.name<b.name?-1:1);
}
export async function resultFiles(p){
  validatePacket(p);
  const files=content(p);
  const manifest={format:resultFormat,version:resultVersion,id:p.id,created:p.created,task:p.settings.mode,units:resultUnits,
    models:p.models,frames:p.rows.length,indexBase:0,members:await describe(files)};
  return [{name:'manifest.json',bytes:encoder.encode(json(manifest))},...Array.from(files,([name,bytes])=>({name,bytes}))];
}
export async function resultArchive(p){
  const blob=batchArchive(await resultFiles(p));
  limit(blob.size<=resultLimit);
  return blob;
}
export async function openResultFiles(files){
  try{
    const parse=name=>{requireValid(files.has(name));return JSON.parse(decoder.decode(files.get(name)));};
    requireValid(files instanceof Map&&files.size<=64);
    const m=parse('manifest.json');
    if(m?.format===resultFormat&&m.version!==resultVersion)
      throw Object.assign(Error('暂不支持此结果包版本。请使用兼容版本的工作台。'),{english:'Unsupported result version. Open it with a compatible Workbench.'});
    requireValid(m.format===resultFormat&&m.indexBase===0&&same(m.units,resultUnits)&&same(m.members,await describe(files)));
    const input=parse('input.json'),data=parse('data/observations.json'),summary=parse('summary.json');
    const p={id:m.id,created:m.created,models:m.models,initial:input.initial,settings:input.settings,
      segments:summary.segments,rows:data.rows,tables:data.tables};
    requireValid(p.settings.mode===m.task&&p.rows.length===m.frames);
    validatePacket(p);
    // Missing payloads or mismatched derivatives must not silently produce an
    // apparently valid but different result in a plot or trajectory viewer.
    const derived=content(p);
    requireValid(derived.size+1===files.size);
    for(const [name,bytes] of derived){
      const stored=files.get(name);
      requireValid(stored?.length===bytes.length&&stored.every((b,i)=>b===bytes[i]));
    }
    return p;
  }catch(e){if(e?.english)throw e;requireValid(false);}
}
export async function openResult(source){
  if(source?.size>resultLimit||source?.byteLength>resultLimit)limit(false);
  try{
    const bytes=source instanceof Uint8Array?source:new Uint8Array(source instanceof ArrayBuffer?source:await source.arrayBuffer());
    return await openResultFiles(readStoredArchive(bytes,{limit:resultLimit,maxEntries:64,allowName:allowed}));
  }catch(e){if(e?.english)throw e;requireValid(false);}
}
export async function openResultFolder(selection){
  const files=new Map();
  let root=null,total=0;
  for(const file of selection){
    const [parent,...parts]=file.webkitRelativePath.split('/'),name=parts.join('/');
    root??=parent;
    requireValid(parent&&parent===root&&allowed(name)&&!files.has(name));
    limit(files.size<64&&(total+=file.size)<=resultLimit);
    files.set(name,new Uint8Array(await file.arrayBuffer()));
  }
  return openResultFiles(files);
}
export function resultName(p){
  return 'MatHPC-'+p.settings.mode+'-'+p.created.slice(0,10)+'-'+p.id.slice(0,8);
}
export async function saveResult(p,win=window){
  const name=resultName(p)+'.mhresult',blob=await resultArchive(p);
  return savePotentialArchive(name,blob,'potential-result',win);
}
export async function savePotentialArchive(name,blob,kind,win){
  if(!win.rdtNative?.saveCp2kArchive)return requestBlobDownload(win,name,blob);
  const reply=await win.rdtNative.saveCp2kArchive(name,await blob.arrayBuffer(),kind);
  const receipt=saveReceipt(reply,(zh,en)=>(win.rdtLocale?.language||win.document?.documentElement?.lang||'').startsWith('en')?en:zh);
  if(receipt==='cancelled')return false;
  if(receipt==='requested')throw Object.assign(Error('未确认写入，请检查保存位置。'),{english:'File write not confirmed. Check the destination.'});
  // Preserve the boolean contract of older bridges that acknowledge without a path.
  return receipt==='saved'&&!reply?.path?true:reply;
}
export async function writeResultFolder(p,parent){
  const name=resultName(p);
  try{
    await parent.getDirectoryHandle(name);
    throw Object.assign(Error('此结果目录已存在，请选择不同的位置。'),{english:'This result folder already exists. Choose another location.'});
  }catch(e){if(e.name!=='NotFoundError')throw e;}
  const files=await resultFiles(p),dir=await parent.getDirectoryHandle(name,{create:true});
  // Manifest last. A cancelled or interrupted export cannot be reopened as
  // a completed run. Never recursively remove a user-selected directory.
  for(const {name,bytes} of [...files.slice(1),files[0]]){
    const path=name.split('/'),leaf=path.pop();
    let base=dir;
    for(const part of path)base=await base.getDirectoryHandle(part,{create:true});
    const file=await base.getFileHandle(leaf,{create:true}),out=await file.createWritable();
    try{await out.write(bytes);await out.close();}catch(e){await out.abort().catch(()=>{});throw e;}
  }
  return name;
}
