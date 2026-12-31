import {cp2kNativeVelocityFormat,cp2kNativeVelocityPair} from './cp2k-velocity-evidence.mjs';

// CP2K 9.1 MOTION/PRINT/VELOCITIES: XMOL/XYZ. The declared UNIT is
// configurable. Neither the CP2K default nor a filename is file evidence.
// Accept only an unambiguous quotient of named lengths and times, or its
// CP2K-style inverse-time spelling. See CP2K 9.1 units.html. Normalize
// spellings for comparison only; the numerical vectors are never converted.
export function normalizeVelocityUnit(text) {
  const unit=String(text ?? '').trim().replace(/^\[([^\]]+)\]$/,'$1').replace(/\s+/g,'')
    .replace(/^(?:angstrom|å)/i,'Å').replace(/^bohr/i,'bohr')
    .replace(/\*(s|fs|ps|au_t|au_time)\^-1$/,'/$1');
  const match=/^(bohr|m|pm|nm|Å)\/(s|fs|ps|au_t|au_time)$/.exec(unit);
  if (!match) return 'unknown';
  const [,length,time]=match;
  return length+'/'+(time==='au_t' ? 'au_time' : time);
}

export const velocityFormatError='未找到完整的 CP2K 速度 XYZ 帧。请核对格式、单位和末行换行。';
export const velocityDeclaredUnitError='未找到完整的 CP2K 速度 XYZ 帧：有帧头单位不受支持或与速度量纲不符。';
const finite=Number.isFinite;
const header=/^i\s*=\s*(\d+)(?:\s*,\s*time\s*=\s*([^,\s]+))?(?:\s*,\s*E\s*=\s*([^,\s]+))?(?:(?:\s*,\s*|\s+)(?:velocity[_ ]?)?units?\s*[:=]\s*([^,\s]+))?$/i;

// Consume terminated lines only. The framer retains a constant-size accumulator
// and byte range, never a second copy of all atomic vectors.
export function createVelocityFramer(runs,requested,number) {
  const unit=normalizeVelocityUnit(requested);
  if (unit==='unknown' && requested && requested!=='unknown') throw Error(velocityFormatError);
  let frame,segment,lastTime,invalid=0,unitConflict=0,unsupportedUnit=0;
  const units=new Set(),origins=new Set();
  const discard=()=>{invalid++;frame=undefined;};
  function accept(line,start,end,lineNumber) {
    if (/^\d+$/.test(line)) {
      if (frame) discard();
      const count=Number(line);
      if (count<1 || count>100_000) {discard();return;}
      frame={count,start,line:lineNumber,atoms:0,max:0,scaledSum:0};
      return;
    }
    if (!frame) return;
    if (!frame.comment) {
      const match=header.exec(line);
      if (!match) return discard();
      const step=Number(match[1]),time=number(match[2]),energy=number(match[3]);
      if (!Number.isSafeInteger(step) || (match[2] && !finite(time)) || (match[3] && !finite(energy))) return discard();
      const declared=match[4],actual=normalizeVelocityUnit(declared);
      if (declared && actual==='unknown') {unsupportedUnit++;frame=undefined;return;}
      const conflict=declared && unit!=='unknown' && unit!==actual;
      Object.assign(frame,{comment:true,step,time:finite(time) ? time : undefined,
        velocityPrint:{time:match[2],potential:match[3]},velocityEnergy:finite(energy) ? energy : undefined,velocityUnit:declared ? actual : unit,
        declaredUnit:declared,velocityUnitSource:conflict ? 'conflict' : declared ? 'header' : unit==='unknown' ? 'unknown' : 'user'});
      return;
    }
    const [element,...fields]=line.split(/\s+/);
    if (!/^[a-z][a-z0-9_+-]*$/i.test(element) || fields.length!==3) return discard();
    const speed=Math.hypot(...fields.map(number));
    if (!finite(speed)) return discard();
    // Scale before squaring: 1e200 and 1e-200 must not become Infinity or 0.
    if (speed>frame.max) {
      frame.scaledSum=frame.scaledSum*(frame.max/speed)**2+1;
      frame.max=speed;
    } else if (speed) frame.scaledSum+=(speed/frame.max)**2;
    if (++frame.atoms!==frame.count) return;
    const {step,time,velocityEnergy,velocityUnit,velocityUnitSource,count,max,scaledSum}=frame;
    const last=segment?.rows.at(-1);
    // Equal steps are ambiguous in this segment, not evidence of a restart.
    if (!segment || step<last.step || time<lastTime) {
      segment={rows:[]};runs.push(segment);lastTime=undefined;
    }
    if (finite(time)) lastTime=time;
    units.add(velocityUnit);origins.add(velocityUnitSource);
    if (velocityUnitSource==='conflict') unitConflict++;
    segment.rows.push({step,time,atomCount:count,velocityPrint:frame.velocityPrint,velocityEnergy,velocityUnit,velocityUnitSource,
      maxSpeed:max,rmsSpeed:max*Math.sqrt(scaledSum/count),
      refs:{velocity:{kind:'velocity-xyz',start:frame.start,end,count,unit:velocityUnit,line:frame.line,...(frame.declaredUnit && {declaredUnit:frame.declaredUnit})}}});
    frame=undefined;
  }
  function summary(tail) {
    const mixed=units.size>1;
    return {velocityUnit:mixed ? 'unknown' : units.values().next().value ?? 'unknown',
      velocityUnitSource:mixed || unitConflict ? 'conflict' : origins.has('user') ? 'user' : origins.values().next().value ?? 'unknown',
      velocityIssues:{invalid,unsupportedUnit,incomplete:Number(Boolean(frame || tail)),unitConflict:unitConflict+Number(mixed)}};
  }
  return {accept,summary,get error(){return unsupportedUnit ? velocityDeclaredUnitError : velocityFormatError;}};
}

// The file-level warning must survive switching between clean runs. Never
// infer a frame's missing unit from another frame, run, or input plan.
export function velocitySegmentEvidence(data,index) {
  const fileUnitConflict=data.velocityUnitSource==='conflict';
  const units=new Set(),sources=new Set();
  let conflicts=0;
  for (const row of data.runs[index]?.rows ?? []) {
    units.add(row.velocityUnit ?? 'unknown');
    sources.add(row.velocityUnitSource ?? 'unknown');
    if (row.velocityUnitSource==='conflict') conflicts++;
  }
  const mixed=units.size>1;
  return {
    velocityUnit:units.size===1 ? units.values().next().value : 'unknown',
    velocityUnitSource:mixed || conflicts ? 'conflict' : sources.has('user') ? 'user' : sources.values().next().value ?? 'unknown',
    velocityIssues:{...(data.runs.length===1 && data.velocityIssues),unitConflict:conflicts+Number(mixed)},
    fileUnitConflict,fileVelocityIssues:data.velocityIssues
  };
}

// Walk in original file order. Do not sort, connect runs or expand a gap
// into per-step records. Missing clocks never replace the latest known time.
function walkVelocityIntervals(rows,visit) {
  let previous,lastTime;
  for (let i=0;i<rows.length;i++) {
    const row=rows[i],time=row.rawTime ?? row.time;
    if (previous) {
      const reset=row.segment!==previous.segment || row.sourceKey!==previous.sourceKey ||
        row.refs?.velocity?.source!==previous.refs?.velocity?.source || (finite(time) && time<lastTime);
      const valid=[row.step,previous.step].every(step=>Number.isSafeInteger(step) && step>=0);
      const delta=valid ? row.step-previous.step : null;
      const reason=reset || delta<0 ? 'reset' : !valid ? 'invalid' : !delta ? 'duplicate' : '';
      visit(previous,row,delta,reason,i===rows.length-1);
      if (reason==='reset') lastTime=undefined;
    }
    if (finite(time)) lastTime=time;
    previous=row;
  }
}

// CP2K 9.1: EACH MD controls regular output; ADD_LAST is an independent
// request. A discrepancy is evidence to inspect, never proof of frame loss.
export function velocityCadence(rows,{plan}={}) {
  const md=(plan?.each ?? []).filter(item=>item.kind==='MD').map(item=>item.steps);
  const invalid=md.some(step=>!Number.isSafeInteger(step) || step<0);
  const conflicting=new Set(md).size>1;
  const declared=invalid || conflicting ? null : md[0] ?? null;
  const off=/^OFF$/i.test(plan?.level ?? '');
  const addLast=/^(NUMERIC|SYMBOLIC)$/i.test(plan?.last ?? '');
  const counts=new Map();
  let peak=null,votes=0,total=0;
  walkVelocityIntervals(rows,(_a,_b,delta,reason)=>{
    if (reason) return;
    const count=(counts.get(delta) ?? 0)+1;
    counts.set(delta,count);total++;
    if (count>votes) {peak=delta;votes=count;}
  });
  // Like cp2kCoverage: at least two observations, and a strict majority.
  const observed=votes>=2 && votes>total/2 ? peak : null;
  const conflict=conflicting || Boolean(declared && observed && declared!==observed);
  const source=off || declared===0 ? 'disabled' : invalid ? 'insufficient' : conflict ? 'conflict' :
    declared ? 'declared' : observed ? 'observed' : 'insufficient';
  const stride=source==='declared' ? declared : source==='observed' ? observed : null;
  const result={source,stride,declared,observed,missingWindows:0,missingPoints:0,anomalies:[],
    reason:off ? 'off' : declared===0 ? 'zero' : invalid ? 'invalid' : conflict ? 'conflict' :
      !stride || !total ? 'insufficient' : 'ok'};
  const line=row=>row.refs?.velocity?.line ?? null;
  walkVelocityIntervals(rows,(a,b,delta,reason,last)=>{
    if (!reason) {
      if (!stride || delta===stride) return;
      reason=delta%stride===0 ? 'gap' : last && addLast ? 'addLast' : 'irregular';
    }
    const gap=reason==='gap',missingPoints=gap ? delta/stride-1 : 0;
    if (gap) {result.missingWindows++;result.missingPoints+=missingPoints;}
    if (result.reason==='ok' && reason!=='addLast') result.reason='irregular';
    result.anomalies.push({reason,fromStep:a.step ?? null,toStep:b.step ?? null,fromLine:line(a),toLine:line(b),
      delta,missingPoints,firstMissing:gap ? a.step+stride : null,lastMissing:gap ? b.step-stride : null});
  });
  return result;
}

export const velocityReasons=()=>({noStep:0,time:0,missingTime:0,missingEner:0,energy:0,atoms:0,ambiguous:0,unit:0,segment:0,unknown:0});
export const velocityMatched=code=>code==='log' || code==='ener';

// A default preview of run zero is not an explicit segment selection.
export const velocityEvidenceFile=file=>['velocity-xyz','log','ener'].includes(file.data.kind);
export const ambiguousVelocityRun=file=>velocityEvidenceFile(file) && file.data.runs.length>1 &&
  (!Number.isInteger(file.segment) || !file.data.runs[file.segment]);

export const velocityPrintProfiles=Object.freeze(['9.1','2026.2']);

// Build this index on original, unmerged rows of ONE explicitly selected
// segment. A later column merge or display offset must never provide a clock
// missing in the source, or hide contradictory .ener / log evidence.
export function velocityMatcher(sources,tolerance,{native91=false,nativeProfile=native91?'9.1':undefined}={}) {
  const steps=new Map();
  const sourceByRow=new WeakMap();
  const knownVersions=new Set(sources.filter(source=>source.role==='log' && source.meta?.version).map(source=>source.meta.version));
  const requestedProfile=velocityPrintProfiles.includes(nativeProfile);
  const confirmedProfile=requestedProfile &&
    [...knownVersions].every(version=>version===nativeProfile || version===nativeProfile+'.0');
  let atomCount,ambiguousAtoms=false;
  for (const {role,items,meta,file} of sources) {
    if (!['log','ener','velocity-xyz'].includes(role)) continue;
    if (role==='log') {
      if (meta?.conflictingHeader) ambiguousAtoms=true;
      if (Number.isSafeInteger(meta?.atoms)) {
        if (atomCount!==undefined && atomCount!==meta.atoms) ambiguousAtoms=true;
        atomCount=meta.atoms;
      }
    }
    for (const row of items) {
      sourceByRow.set(row,file?.name ?? file?.path?.split(/[\\/]/).at(-1));
      if (!Number.isSafeInteger(row.step)) continue;
      let step=steps.get(row.step);
      if (!step) steps.set(row.step,step={});
      if (step[role]) step.duplicate=true;
      else step[role]=row;
    }
  }
  function code(row,conflict,step) {
    if (conflict || row.velocityUnitSource==='conflict') return 'unit';
    if (step?.duplicate) return 'ambiguous';
    if (!finite(row.time)) return 'missingTime';
    if (!step?.log && !step?.ener) return 'noStep';
    const evidence=[row,step.log,step.ener].filter(Boolean);
    const times=evidence.map(item=>item.time);
    if (!times.every(finite)) return 'missingTime';
    if (confirmedProfile && !step.ener) return 'missingEner';
    const printed=cp2kNativeVelocityFormat(row.velocityPrint,step.ener?.enerPrint);
    if (confirmedProfile && !printed) return 'unknown';
    if (printed) {
      if (confirmedProfile) {
        if (row.velocityUnit==='unknown' || !row.velocityUnit) return 'unit';
        const status=cp2kNativeVelocityPair(row.velocityPrint,step.ener.enerPrint);
        if (status!=='ener') return status;
      } else {
        // Without a verified file/version claim, never assume native rounding.
        if (row.time!==step.ener.time) return 'time';
        if (!finite(row.velocityEnergy) || !finite(step.ener.potential)) return 'unknown';
        if (row.velocityEnergy!==step.ener.potential) return 'energy';
        return 'unknown';
      }
      if (step.log && Math.abs(step.log.time-step.ener.time)>tolerance) return 'time';
      if (step.log && finite(step.log.potential) && Math.abs(step.log.potential-step.ener.potential)>2e-7) return 'energy';
    } else {
      if (Math.max(...times)-Math.min(...times)>tolerance) return 'time';
      const energies=evidence.flatMap(item=>[item.potential,item.trajectoryEnergy,item.velocityEnergy]).filter(finite);
      if (energies.length>1 && Math.max(...energies)-Math.min(...energies)>2e-7) return 'energy';
      // A missing or shortened .ener row cannot override a version mismatch.
      if (requestedProfile) return 'unknown';
    }
    const counts=new Set([atomCount,...evidence.map(item=>item.atomCount)].filter(Number.isSafeInteger));
    if (ambiguousAtoms || counts.size>1) return 'atoms';
    return step.log ? 'log' : 'ener';
  }
  const check=(row,conflict=false)=>code(row,conflict,steps.get(row.step));
  check.explain=(row,conflict=false)=>{
    const step=steps.get(row.step), result=code(row,conflict,step);
    const record=(matched,role)=>{
      if (!matched) return undefined;
      const ref=matched.enerRef ?? matched.logRef;
      const print=matched.enerPrint ?? matched.logPrint;
      return {source:sourceByRow.get(matched),line:ref?.line,ref,step:matched.step,
        time:print?.time ?? matched.time,potential:print?.potential ?? matched.potential,role};
    };
    return {result,profile:confirmedProfile ? nativeProfile : undefined,
      rule:confirmedProfile ? 'native-rounded' :
        requestedProfile || cp2kNativeVelocityFormat(row.velocityPrint,step?.ener?.enerPrint) ? 'native-unconfirmed' : 'legacy',
      log:step?.duplicate ? undefined : record(step?.log,'log'),ener:step?.duplicate ? undefined : record(step?.ener,'ener')};
  };
  return check;
}

export const velocityColumns=['velocity_unit','velocity_unit_source','velocity_match','velocity_line'];
export const velocityFields=row=>[row.velocityUnit,row.velocityUnitSource,row.velocityMatch,row.refs?.velocity?.line];
