import {velocityColumns,velocityFields,velocityMatcher,velocityMatched,velocityReasons,velocitySegmentEvidence} from './cp2k-velocity.mjs';
import {cp2kClose} from './cp2k-output.mjs';
import {cp2kSameObservation,cp2kSourceRows,cp2kTimeTolerance} from './cp2k-series.mjs';

export const cp2kRoleNames={log:'日志',ener:'热力学',trajectory:'坐标',cell:'晶胞',stress:'应力','force-xyz':'力','velocity-xyz':'速度'};
const timed=row=>Number.isFinite(row.time);
const previousEnergy=row=>row.potential ?? row.trajectoryEnergy;
const metadata=new Set(['time','rawTime','step','source','sourceKey','segment','caseName','role','ordinal','refs','alsoIn','overlap',
  'velocityPrint','logPrint','enerPrint','enerRef','velocityPair','trajectorySource','trajectoryIndex','trajectoryRef','scfSource','scfTrace','lineOffset','logRef','evalRef','forceUnit','initialCell']);

export function cp2kCoverage(rows) {
  const spacing=new Map();
  let first,last,knownTimes=0,minTime=Infinity,maxTime=-Infinity,validIntervals=0,previousStep;
  for (const row of rows) {
    const timeKnown=timed(row), stepKnown=Number.isSafeInteger(row.step);
    if (!timeKnown && !stepKnown) continue;
    first ??= row;last=row;
    if (timeKnown) {knownTimes++;minTime=Math.min(minTime,row.time);maxTime=Math.max(maxTime,row.time);}
    if (stepKnown && Number.isSafeInteger(previousStep) && row.step>previousStep) {
      const distance=row.step-previousStep;
      spacing.set(distance,(spacing.get(distance) ?? 0)+1);
      validIntervals++;
    }
    previousStep=stepKnown ? row.step : undefined;
  }
  let cadence=null,votes=0;
  for (const [distance,count] of spacing) if (count>votes || count===votes && distance<cadence) {
    cadence=distance;votes=count;
  }
  if (votes<2 || votes<=validIntervals/2) cadence=null;
  let missingWindows=0;
  if (cadence) for (const [distance,count] of spacing)
    if (distance>cadence && distance%cadence===0) missingWindows+=count;
  return {count:rows.length,timed:knownTimes,first,last,cadence,missingWindows,
    minTime:knownTimes ? minTime : undefined,maxTime:knownTimes ? maxTime : undefined};
}

const identicalScalars=(a,b)=>{
  // Matching clocks alone do not establish equal physical records across restarts.
  const energy=previousEnergy(a), other=previousEnergy(b);
  if (!cp2kClose(energy,other,2e-7)) return false;
  return Object.keys(a).every(key=>metadata.has(key) ||
    (typeof a[key]==='number' && typeof b[key]==='number' ? cp2kClose(a[key],b[key],2e-7) :
      !Array.isArray(a[key]) && a[key]===b[key]));
};

export function cp2kTimeline(segments) {
  const sources=[], rows=[], notes=[];
  for (const [i,segment] of segments.entries()) {
    const offset=segment.offset ?? 0;
    if (!Number.isFinite(offset)) throw Error('时间偏移应为有限数值（fs）。');
    const inputs=segment.files.map(file=>({file,role:file.data.kind,items:cp2kSourceRows(file),
      meta:file.data.runs[file.segment ?? 0]?.meta}));
    // A default preview of run 0 does not establish a run correspondence.
    const ambiguousRun=inputs.some(({file,role})=>['velocity-xyz','log','ener'].includes(role) &&
      file.data.runs.length>1 && (!Number.isInteger(file.segment) || !file.data.runs[file.segment]));
    const check=inputs.some(input=>input.role==='velocity-xyz') && !ambiguousRun && velocityMatcher(inputs,cp2kTimeTolerance,{native91:inputs.filter(input=>input.role==='velocity-xyz').length===1 &&
      inputs.some(({role,file})=>role==='velocity-xyz' && file.velocityPrintProfile==='9.1')});
    for (const {file,items,role} of inputs) {
      const coverage=cp2kCoverage(items);
      const sourceName=file.name ?? file.path;
      const source={caseName:segment.caseName,segment:i+1,source:sourceName,role,offset,coverage};
      if (role==='velocity-xyz') {
        const evidence=velocitySegmentEvidence(file.data,file.segment ?? 0);
        const issues=velocityReasons();
        let matched=0;
        for (const item of items) {
          item.velocityPair=ambiguousRun ? {result:'segment',segment:i+1} :
            {...check.explain(item,evidence.velocityUnitSource==='conflict'),segment:i+1};
          item.velocityMatch=item.velocityPair.result;
          if (velocityMatched(item.velocityMatch)) matched++;
          else issues[item.velocityMatch]++;
        }
        Object.assign(source,evidence,{issues,matched,unmatched:items.length-matched});
      }
      sources.push(source);
      for (const item of items) {
        const {trajectorySource,trajectoryIndex,cellVectors,refs,...values}=item;
        rows.push({...values,rawTime:item.time,time:timed(item) ? item.time+offset : undefined,
          source:sourceName,role,caseName:segment.caseName,segment:i+1,
          sourceKey:file.key,trajectorySource,trajectoryIndex,cellVectors,refs,forceUnit:file.data.forceUnit});
      }
    }
  }
  const countOutsideLog=new Map();
  const withLog=new Set(), recordKeys=new Map();
  for (const item of rows) {
    if (item.role==='log' && Number.isSafeInteger(item.step)) {
      withLog.add(item.segment);
      const key=item.segment+':'+item.step;
      if (!recordKeys.has(key)) recordKeys.set(key,[]);
      recordKeys.get(key).push(item);
    }
  }
  for (const row of rows) {
    if (row.role==='log' || !withLog.has(row.segment)) continue;
    if (row.role==='velocity-xyz') {
      if (velocityMatched(row.velocityMatch)) continue;
    } else {
      const paired=(recordKeys.get(row.segment+':'+row.step) ?? []).filter(log=>cp2kSameObservation(log,row));
      if (paired.length===1) continue;
    }
    if (!countOutsideLog.has(row.segment)) countOutsideLog.set(row.segment,new Map());
    const count=countOutsideLog.get(row.segment);
    count.set(row.role,(count.get(row.role) ?? 0)+1);
  }
  for (const [segment,counts] of countOutsideLog) {
    notes.push('段 '+segment+' 独立保留的记录 · '+[...counts].map(([role,count])=>
      (cp2kRoleNames[role] ?? role)+' '+count+' 条').join('、')+'。');
  }
  const byChannel=new Map();
  for (const item of sources) {
    const start=item.coverage.minTime, end=item.coverage.maxTime;
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const key=JSON.stringify([item.caseName,item.role]);
    if (!byChannel.has(key)) byChannel.set(key,[]);
    byChannel.get(key).push({item,start:start+item.offset,end:end+item.offset});
  }
  for (const intervals of byChannel.values()) {
    intervals.sort((a,b)=>a.start-b.start || b.end-a.end);
    let previous;
    for (const range of intervals) {
      const {item,start,end}=range;
      if (previous && start<previous.end-cp2kTimeTolerance && end>previous.start+cp2kTimeTolerance)
        notes.push(item.caseName+' · '+cp2kRoleNames[item.role]+' 的段 '+item.segment+' 与段 '+previous.item.segment+
          ' 时间区间重叠，已保留分段曲线。');
      if (!previous || end>previous.end) previous=range;
    }
  }
  rows.sort((a,b)=>(a.time ?? Infinity)-(b.time ?? Infinity) || a.segment-b.segment || (a.step ?? Infinity)-(b.step ?? Infinity));
  const sameChannel=new Map(), retained=[];
  let duplicates=0, overlaps=0;
  for (const row of rows) {
    const key=JSON.stringify([row.caseName,row.role,row.step]);
    if (!timed(row) || !Number.isSafeInteger(row.step)) {retained.push(row);continue;}
    const candidates=(sameChannel.get(key) ?? []).filter(item=>cp2kClose(item.time,row.time,cp2kTimeTolerance));
    const earlier=candidates.filter(item=>item.segment!==row.segment);
    const identical=['log','ener'].includes(row.role) ? earlier.filter(item=>identicalScalars(item,row) && identicalScalars(row,item)) : [];
    if (identical.length===1 && !identical[0].alsoIn?.some(item=>item.segment===row.segment)) {
      duplicates++;
      const [prior]=identical;
      (prior.alsoIn ??= []).push({segment:row.segment,source:row.source,rawTime:row.rawTime,step:row.step});
      continue;
    }
    if (earlier.length) {
      overlaps++;
      row.overlap=true;
      for (const previous of earlier) previous.overlap=true;
    }
    retained.push(row);
    candidates.push(row);sameChannel.set(key,candidates);
  }
  if (duplicates) notes.push('合并 '+duplicates+' 条数值和步号一致的重复标量记录，保留各来源。');
  if (overlaps) notes.push('保留 '+overlaps+' 处重叠边界的独立记录，结构帧及有差异的记录仍可各自查看。');
  if (rows.some(row=>!timed(row))) notes.push('缺少时间的记录保留原始步号，时间栏留空。');
  return {rows:retained,sources,notes,duplicates,overlaps};
}

export function cp2kTimelineDat(result,metrics,visible,units=new Map()) {
  const field=value=>String(value ?? '').replace(/[\x00-\x1f\x7f]+/g,' ');
  const speeds=result.rows.some(row=>row.role==='velocity-xyz');
  const header=['case','segment','source_kind','source','step','raw_time_fs','timeline_fs','force_unit','overlap','also_in',
    ...metrics,...(speeds ? velocityColumns : [])];
  return ['# CP2K MD timeline. Time column is raw report time plus the explicit segment offset.',
    '# Each source contributes its own complete records. Blank fields were not reported by this source.',
    ...(visible ? ['# Visible '+field(visible.role)+' '+field(visible.axis==='time' ? 'time_ps' : 'step')+' '+visible.range.map(field).join(' ')] : []),
    ...metrics.filter(key=>units.get(key)).map(key=>'# column '+field(key)+' ['+field(units.get(key))+']'),
    header.join('\t'),...result.rows.map(row=>[row.caseName,row.segment,row.role,row.source,row.step,row.rawTime,row.time,row.forceUnit,
      row.overlap ? 1 : 0,row.alsoIn?.map(item=>item.segment+':'+item.source+'@'+item.rawTime).join(' | '),
      ...metrics.map(key=>row[key]),...(speeds ? velocityFields(row) : [])].map(field).join('\t')),''].join('\n');
}
