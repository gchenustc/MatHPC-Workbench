import {velocityColumns,velocityFields,velocityMatcher,velocityMatched,velocityReasons,velocitySegmentEvidence} from './cp2k-velocity.mjs';
import {cp2kClose} from './cp2k-output.mjs';

const finite=Number.isFinite;
export const cp2kTimeTolerance=.000501;
const tensorFields=['sxx','syy','szz','sxy','sxz','syx','syz','szx','szy'];
const fileField=key=>'fileS'+key.slice(1);
const groups={
  energy:['能量','Ha',{potential:'势能 / 计算能量',kinetic:'动能',mechanical:'动能 + 势能',conserved:'守恒量',
    energyChange:'优化能量变化',trajectoryEnergy:'轨迹注释能量',potentialAverage:'势能（运行平均）',kineticAverage:'动能（运行平均）'}],
  temperature:['温度与漂移','K',{temperature:'瞬时温度',temperatureAverage:'温度（运行平均）',reportedDrift:'CP2K 每原子能量漂移'}],
  pressure:['压力','bar',{pressure:'内部 / 瞬时压力',pressureAverage:'压力（运行平均）',
    targetPressure:'目标压力',pressureDeviation:'压力偏差',pressureTolerance:'压力容差'}],
  cell:['晶胞长度','Å',{a:'a',b:'b',c:'c'}],
  angles:['晶胞角度','°',{alpha:'α',beta:'β',gamma:'γ'}],
  volume:['晶胞体积','Å³',{volume:'体积',volumeAverage:'体积（运行平均）'}],
  stress:['主日志应力张量','GPa',Object.fromEntries(tensorFields.map(k=>[k,'FORCE_EVAL '+k.slice(1)]))],
  fileStress:['应力轨迹（.stress）','GPa',Object.fromEntries(tensorFields.map(k=>[fileField(k),'MOTION '+k.slice(1)]))],
  force:['原子力','Ha/bohr',{maxForce:'最大原子力',rmsForce:'RMS 原子力',atomFx:'Fx',atomFy:'Fy',atomFz:'Fz',atomF:'|F|'}],
  fileForce:['配套文件中的力','',{maxFileForce:'最大原子力',rmsFileForce:'RMS 原子力',
    fileAtomFx:'Fx',fileAtomFy:'Fy',fileAtomFz:'Fz',fileAtomF:'|F|'}],
  velocity:['原子速率','',{maxSpeed:'最大原子速率',rmsSpeed:'RMS 原子速率'}],
  gradient:['优化梯度','a.u.',{maxGradient:'最大梯度',rmsGradient:'RMS 梯度',
    maxGradientLimit:'最大梯度阈值',rmsGradientLimit:'RMS 梯度阈值'}],
  displacement:['优化位移','a.u.',{maxDisplacement:'最大位移',rmsDisplacement:'RMS 位移',
    maxDisplacementLimit:'最大位移阈值',rmsDisplacementLimit:'RMS 位移阈值'}],
  spin:['逐原子自旋布居','μB',{mullikenMax:'Mulliken 最大绝对值',hirshfeldMax:'Hirshfeld 最大绝对值',
    mullikenAtom:'Mulliken 所选原子',hirshfeldAtom:'Hirshfeld 所选原子'}],
  scf:['SCF','次',{scfSteps:'迭代次数'}],
  cpu:['耗时','s',{cpu:'每步耗时'}]
};
export const foundCurves=(rows,forceUnit,velocityUnit)=>Object.entries(groups).flatMap(([key,[name,defaultUnit,members]])=>{
  let unit=key==='fileForce' ? (forceUnit==='unknown' ? '单位未确认' : forceUnit) : defaultUnit;
  if (key==='velocity') {
    const units=new Set();
    for (const row of rows) if (finite(row.maxSpeed)) units.add(row.velocityUnit ?? velocityUnit ?? 'unknown');
    if (units.size!==1) return [];
    const [actual]=units;
    unit=actual==='unknown' ? '单位未确认' : actual;
  }
  const found=new Set();
  const keys=Object.keys(members);
  for (const row of rows) for (const name of keys) if (finite(row[name])) found.add(name);
  const curves=Object.entries(members).filter(([name])=>found.has(name)).map(([name,label])=>({key:name,label,unit}));
  return curves.length ? [{key,name,unit,curves}] : [];
});

function initialCellInfo(meta) {
  return meta?.initialCell && {
    vectors:meta.initialCell,
    referenceOnly:!(/^(?:GEO_OPT|ENERGY(?:_FORCE)?)$/i.test(meta.type ?? '') ||
      /^MD$/i.test(meta.type ?? '') && /^(?:NVE|NVT|NVT_ADIABATIC)$/i.test(meta.ensemble ?? ''))
  };
}
export function cp2kSourceRows(source) {
  const segment=source.data.runs[source.segment ?? 0];
  const initialCell=initialCellInfo(segment?.meta);
  return (segment?.rows ?? []).map(row=>{
    const {refs,...values}=row;
    if (source.data.kind==='log' && Number.isSafeInteger(segment.meta?.atoms) && !segment.meta.conflictingHeader)
      values.atomCount??=segment.meta.atoms;
    // A MOTION tensor can include kinetic and constraint contributions. It
    // must never fill a missing FORCE_EVAL point, or be overwritten by it.
    if (source.data.kind==='stress')for(const key of tensorFields)if(Object.hasOwn(values,key)) {
      values[fileField(key)]=values[key];delete values[key];
    }
    if (source.data.kind==='force-xyz') {
      const {maxForce,rmsForce,...other}=values;
      return {...other,maxFileForce:maxForce,rmsFileForce:rmsForce,
        refs:{fileForce:{...refs.force,source:source.key}}};
    }
    return {...values,...(values.enerRef && {enerRef:{...values.enerRef,source:source.key}}),...(source.data.kind==='trajectory' && {trajectorySource:source.key}),...(initialCell && {initialCell}),
      ...(values.scfTrace?.length && {scfSource:source.key}),
      ...(refs && {refs:Object.fromEntries(Object.entries(refs).map(([key,ref])=>[key,{...ref,source:source.key}]))})};
  });
}
function merge(target,row,mark) {
  const {refs,...fields}=row;
  for (const [key,value] of Object.entries(fields)) if (value!==undefined && target[key]===undefined) {
    target[key]=value;mark?.(key);
  }
  if (refs) target.refs={...refs,...target.refs};
}
// CELL_OPT writes zero time in its .cell rows. Require independent lengths,
// volume and all nine components within the log's printed precision.
function sameOptimizedTensor(log,measured) {
  return log.type==='optimization' && !measured.type &&
    tensorFields.every(k=>cp2kClose(log[k],measured[fileField(k)],1e-8));
}
function sameOptimizedCell(log,measured) {
  if(log.type!=='optimization' || !log.reportedCell || !measured.cellVectors)return false;
  return ['a','b','c','volume'].every(k=>cp2kClose(log[k],measured[k],.000001)) &&
    log.reportedCell.every((v,i)=>v.every((x,j)=>cp2kClose(x,measured.cellVectors[i]?.[j],.000501)));
}
export function cp2kSameObservation(a,b) {
  if (!Number.isSafeInteger(a.step) || a.step!==b.step) return false;
  if (a.refs?.velocity || b.refs?.velocity) {
    const [velocity,other]=a.refs?.velocity ? [a,b] : [b,a];
    if (other.refs?.velocity || other.trajectoryRef || other.refs?.fileForce || other.refs?.force?.kind==='force-xyz') return false;
    return velocityMatched(velocityMatcher([{role:'log',items:[other]}],cp2kTimeTolerance)(velocity));
  }
  if (Number.isSafeInteger(a.atomCount) && Number.isSafeInteger(b.atomCount) && a.atomCount!==b.atomCount) return false;
  const timeKnown=finite(a.time) && finite(b.time);
  if (timeKnown && !cp2kClose(a.time,b.time,cp2kTimeTolerance)) return false;
  const energy=a.potential ?? a.trajectoryEnergy, other=b.potential ?? b.trajectoryEnergy;
  const energyKnown=finite(energy) && finite(other);
  if (energyKnown && !cp2kClose(energy,other,2e-7)) return false;
  return timeKnown || energyKnown || sameOptimizedTensor(a,b) || sameOptimizedTensor(b,a) ||
    sameOptimizedCell(a,b) || sameOptimizedCell(b,a);
}

export function cp2kView(main,attached,runIndex,mode='steps') {
  const run=main.data.runs[runIndex];
  let rows=cp2kSourceRows({...main,segment:runIndex});
  if (main.data.kind==='log' && mode!=='steps') {
    rows=cp2kSourceRows({...main,segment:0,data:{kind:'blocks',runs:[{rows:mode==='evaluations' ? run.evaluations : run.unmatched}]}});
  }
  const detached=[], notes=[], matches=new Map(), rowSources=new WeakMap();
  const from=(target,key,source)=>{
    const fields=rowSources.get(target);
    if (fields) fields.set(key,source);
    else rowSources.set(target,new Map([[key,source]]));
  };
  let defaultSource=main.path ?? main.name;
  const withSources=()=>({rows,notes,forceUnit,velocityUnit,detached,matches,columnSource:(row,key)=>rowSources.get(row)?.get(key) ?? defaultSource});
  let forceUnit=main.data.kind==='force-xyz' ? main.data.forceUnit ?? 'unknown' : undefined;
  let velocityUnit;
  // A selected velocity file is always an independent, unmodified dataset.
  if (main.data.kind==='velocity-xyz') return {...withSources(),...velocitySegmentEvidence(main.data,runIndex)};
  if (mode!=='steps') return withSources();
  const files=attached.filter(source=>source.run===runIndex && source.data.runs.length===1);
  files.sort((a,b)=>Number(b.data.kind==='ener')-Number(a.data.kind==='ener') ||
    Number(a.data.kind==='velocity-xyz')-Number(b.data.kind==='velocity-xyz'));
  const velocities=attached.filter(file=>file.run===runIndex && file.data.kind==='velocity-xyz');
  const velocityChecks=new Map();
  if (velocities.length) {
    const sources=[{role:main.data.kind,items:rows,meta:run.meta,file:main}];
    for (const file of files) if (['ener','velocity-xyz'].includes(file.data.kind)) {
      sources.push({role:file.data.kind,items:cp2kSourceRows(file),file});
    }
    const check=velocityMatcher(sources,cp2kTimeTolerance,{native91:velocities.length===1 && velocities[0].velocityPrintProfile==='9.1'});
    for (const {role,file,items} of sources) if (role==='velocity-xyz') {
      const mixed=file.data.velocityUnitSource==='conflict';
      // Evaluate against the original rows before any other file adds fields.
      for (const item of items) {
        item.velocityPair=check.explain(item,mixed);
        item.velocityMatch=item.velocityPair.result;
      }
      velocityChecks.set(file,items);
    }
    for (const file of velocities) if (file.data.runs.length!==1) {
      const unmatched=file.data.runs.reduce((n,run)=>n+run.rows.length,0);
      matches.set(file.key,{matched:0,unmatched,issues:{...velocityReasons(),segment:unmatched},
        matchCodes:Array(unmatched).fill('segment')});
      detached.push(file);
    }
  }
  const initialCell=initialCellInfo(run.meta);
  const atomCount=Number.isSafeInteger(run.meta?.atoms) && !run.meta.conflictingHeader?run.meta.atoms:undefined;
  if (!rows.length) {
    const series=files.find(file=>file.data.kind==='ener');
    if (series) {
      rows=cp2kSourceRows(series);
      if (initialCell) rows.forEach(row=>{row.initialCell=initialCell;});
      if (atomCount) rows.forEach(row=>{row.atomCount=atomCount;});
      defaultSource=series.path ?? series.name;
    }
    if (!series && !velocities.length) {detached.push(...files);return withSources();}
  }
  for (const file of files) {
    if (file.data.kind==='blocks') { detached.push(file);continue; }
    if (file.data.kind==='velocity-xyz') {
      const byStep=new Map(rows.map(row=>[row.step,row]));
      const items=velocityChecks.get(file),issues=velocityReasons(),matchCodes=[],matchEvidence=[];
      const unit=file.data.velocityUnit ?? 'unknown';
      let matched=0;
      for (const item of items) {
        const target=byStep.get(item.step);
        let reason=item.velocityMatch;
        if (velocityMatched(reason)) {
          if (!['log','ener'].includes(main.data.kind)) reason='segment';
          else if (!target) reason='noStep';
          else if (velocityUnit && (velocityUnit!==unit || unit==='unknown')) reason='unit';
          else if (Number.isSafeInteger(target.atomCount) && target.atomCount!==item.atomCount) reason='atoms';
          else if (finite(target.trajectoryEnergy) && finite(item.velocityEnergy) &&
            !cp2kClose(target.trajectoryEnergy,item.velocityEnergy,2e-7)) reason='energy';
        }
        matchCodes.push(reason);
        item.velocityPair={...item.velocityPair,result:reason,segment:runIndex+1};
        matchEvidence.push(item.velocityPair);
        if (!velocityMatched(reason)) {issues[reason]++;continue;}
        merge(target,item,key=>from(target,key,file.path ?? file.name));
        matched++;
      }
      if (matched) velocityUnit=unit;
      const unmatched=items.length-matched;
      matches.set(file.key,{matched,unmatched,issues,matchCodes,matchEvidence});
      if (unmatched) {
        detached.push(file);
        notes.push(file.name+' · '+matched+' 条已对齐，'+unmatched+' 条单独查看');
      }
      continue;
    }
    const unit=file.data.kind==='force-xyz' ? file.data.forceUnit ?? 'unknown' : undefined;
    if (unit && forceUnit && forceUnit!==unit) {
      notes.push(file.name+' · 力单位与当前曲线不同，请在独立的数据组查看。');
      detached.push(file);continue;
    }
    const byStep=new Map();
    for (const row of rows) {
      if (!Number.isSafeInteger(row.step)) continue;
      if (!byStep.has(row.step)) byStep.set(row.step,[]);
      byStep.get(row.step).push(row);
    }
    const items=cp2kSourceRows(file);
    const assignments=new Map(), counts=new Map(), issues={noStep:0,time:0,energy:0,atoms:0,ambiguous:0,unknown:0};
    const fileName=file.path ?? file.name;
    for (const item of items) {
      const sameStep=byStep.get(item.step) ?? [];
      const candidates=sameStep.filter(row=>cp2kSameObservation(row,item));
      if (candidates.length!==1) {
        const energy=item.potential ?? item.trajectoryEnergy;
        const other=row=>row.potential ?? row.trajectoryEnergy;
        if (!sameStep.length) issues.noStep++;
        else if (candidates.length>1) issues.ambiguous++;
        else if (sameStep.every(row=>finite(row.time) && finite(item.time) && !cp2kClose(row.time,item.time,cp2kTimeTolerance))) issues.time++;
        else if (sameStep.every(row=>finite(other(row)) && finite(energy) && !cp2kClose(other(row),energy,2e-7))) issues.energy++;
        else if (sameStep.every(row=>Number.isSafeInteger(row.atomCount) && Number.isSafeInteger(item.atomCount) &&
            row.atomCount!==item.atomCount)) issues.atoms++;
        else issues.unknown++;
        continue;
      }
      assignments.set(item,candidates[0]);
      counts.set(candidates[0],(counts.get(candidates[0]) ?? 0)+1);
    }
    let matched=0;
    const unmatched=[];
    for (const item of items) {
      const previous=assignments.get(item);
      if (previous && counts.get(previous)===1) {
        if (previous.type==='optimization' && ['stress','cell'].includes(file.data.kind))delete item.time;
        merge(previous,item,key=>from(previous,key,fileName));matched++;
      } else {
        if (previous) issues.ambiguous++;
        unmatched.push(item);
      }
    }
    if (matched && unit) forceUnit=unit;
    // CP2K prints initialization properties before the numbered MD summaries.
    const initial=run.initial;
    if (matched && initial && file.data.kind==='ener') {
      const first=unmatched.filter(row=>row.step===0 && cp2kClose(row.time,0,cp2kTimeTolerance) &&
        cp2kClose(row.potential,initial.potential,2e-7) && !byStep.has(0));
      if (first.length===1) {
        const [row]=first;
        for (const key of Object.keys(row)) from(row,key,fileName);
        merge(row,initial,key=>from(row,key,main.path ?? main.name));
        if (initialCell) row.initialCell=initialCell;
        if (atomCount) row.atomCount=atomCount;
        rows.unshift(row);unmatched.splice(unmatched.indexOf(row),1);matched++;issues.noStep--;
      }
    }
    if (unmatched.length) notes.push(file.name+' · '+matched+' 条已对齐，'+unmatched.length+' 条单独查看');
    if (!matched || unmatched.length) detached.push(file);
    matches.set(file.key,{matched,unmatched:unmatched.length,issues});
  }
  return withSources();
}

export function cp2kDat(rows,curves,{segment,mode,metadata=[],sources=[]}={}) {
  const safe=value=>String(value ?? '').replace(/[\x00-\x1f\x7f]+/g,' ');
  const label=curve=>curve.key+(curve.unit ? ' ['+safe(curve.unit)+']' : '');
  const speeds=curves.some(curve=>['maxSpeed','rmsSpeed'].includes(curve.key));
  const fields=['run_segment','mode','step','time_fs','evaluation','scf_converged',...curves.map(label),
    ...(speeds ? velocityColumns : [])];
  const prefix=['# CP2K',...metadata.map(item=>'# '+safe(item)),...sources.map(source=>'# source '+safe(source))];
  if(curves.some(c=>tensorFields.some(key=>c.key===fileField(key))))prefix.push(
    '# fileSxx etc. are MOTION .stress components. sxx etc. refer to FORCE_EVAL. Both in GPa.');
  const lines=rows.map(row=>[segment,mode,row.step,row.time,row.ordinal,row.scfOK===undefined ? '' : Number(row.scfOK),
    ...curves.map(curve=>row[curve.key]),...(speeds ? velocityFields(row) : [])].map(value=>typeof value==='number' && !finite(value) ? '' : safe(value)).join('\t'));
  return [...prefix,fields.join('\t'),...lines,''].join('\n');
}
