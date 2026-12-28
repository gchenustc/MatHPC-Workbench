import {trajectoryClock,scanRunBoundaries,clockInterval,clockPageSize,scaledTime} from './trajectory-clock.mjs';
import {scanInput} from './trajectory-scan-input.mjs';

const finite=Number.isFinite;
const faults={
  index:['时间索引不完整，请重新打开轨迹。','Incomplete time index. Reopen the trajectory.'],
  limit:['单条轨迹限 1–8192 个已索引帧，请先裁剪。','Use 1–8192 indexed frames per trajectory. Trim the source first.'],
  duration:['请输入每一步的正时长（fs/step）。','Enter a positive duration in fs/step.'],
  first:['首帧没有时间，不能按首帧归零。','Elapsed time requires a clock at the first frame.'],
  absent:['没有可用的物理时间。请选择原始步号并输入步长，或核对文件时间单位。','No usable physical time. Choose original steps and enter a duration, or check source time units.'],
  reset:['时间、步号或运行段存在断点。请分段比较，或改用分别选帧。','Clock, step or run discontinuity. Split the run or select frames manually.'],
  origin:['文件中物理时间来源发生变化。请分段比较。','Physical clock source changed. Compare separate segments.'],
  ambiguous:['时间精度不足以唯一配对，请分别选帧。','Clock precision is insufficient for a unique match. Select frames manually.']
};

function fail(reason,side='',i,translate=(zh)=>zh) {
  const prefix=side ? side+(i===undefined?'':translate(' 帧 ',' frame ')+(i+1))+': ' : '';
  throw Error(prefix+translate(...faults[reason]));
}

// Decimal step durations can differ from a stored decimal timestamp by ULPs.
// Cap numerical slack so a very large clock never merges distinct samples.
const tie=(a,b)=>a===b || Math.abs(a-b)<=Math.min(1e-8,4*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b)));

// Never manufacture a step from the frame ordinal or infer elapsed time from
// the spacing between saved frames. Unknown samples remain visible as holes.
export async function observedTimeline({side,read,readClocks,companionUnits,count,segments=[],clock='source',dt,elapsed=false,signal,progress,tr}) {
  if (!Number.isSafeInteger(count)||count<1||count>8192) fail('limit',side,undefined,tr);
  if (clock!=='source' && !(clock==='step' && finite(dt) && dt>0)) fail('duration',side,undefined,tr);
  const boundary=scanRunBoundaries(segments,0,count-1),rows=[];
  let first,firstStep,origin,last,observed=0,yieldAt=performance.now()+30;
  let page, useIndex=Boolean(readClocks);
  for (let index=0;index<count;index++) {
    const offset=index%clockPageSize;
    if (useIndex && offset===0) {
      const size=Math.min(clockPageSize,count-index);
      page=await scanInput(signal,()=>readClocks(index,size));
      signal?.throwIfAborted();
      // null on the first request denotes a reader without an independent
      // clock index. Never splice individual frame reads into a partial page.
      if (page===null && !index) useIndex=false;
      else if (!Array.isArray(page) || page.length!==size) fail('index',side,index,tr);
    }
    const frame=useIndex ? page[offset] : await scanInput(signal,()=>read(index));
    signal?.throwIfAborted();
    if (!frame || typeof frame!=='object') fail('index',side,index,tr);
    const stamp=trajectoryClock(frame,companionUnits),step=stamp.step;
    const reset=boundary({index,step,raw:stamp.raw,style:stamp.style,time:index,sourceSegment:frame.segmentId??frame.segment},stamp.origin);
    if (index && reset) fail('reset',side,index,tr);
    const source=clock==='source' ? stamp.fs : Number.isSafeInteger(step) ? scaledTime(step,dt) : undefined;
    if (!index && elapsed && !finite(source)) fail('first',side,index,tr);
    if (!index) {first=source;firstStep=step;}
    // Subtract raw steps before scaling, rather than two rounded products.
    const fs=!elapsed || !finite(source) ? source : clock==='step'
      ? scaledTime(step-firstStep,dt) : clockInterval(first,source);
    if (finite(fs)) {
      if (clock==='source' && origin!==undefined && stamp.origin!==origin) fail('origin',side,index,tr);
      origin=stamp.origin;
      if (last!==undefined && (fs<=last || tie(fs,last))) fail('ambiguous',side,index,tr);
      last=fs;observed++;
    }
    rows.push({index,step,source:finite(source)?source:undefined,fs:finite(fs)?fs:undefined});
    if (performance.now()>=yieldAt || index===count-1) {
      progress?.(side,index+1,count);
      await new Promise(resolve=>setTimeout(resolve,0));yieldAt=performance.now()+30;
    }
  }
  signal?.throwIfAborted();
  if (!observed) fail('absent',side,undefined,tr);
  return {rows,clock,elapsed,observed,source:clock==='step'?'step × '+dt+' fs/step':origin};
}

export function exactTimePairs(a,b,tr) {
  if (a.elapsed!==b.elapsed) fail('origin','',undefined,tr);
  const left=a.rows.filter(r=>finite(r.fs)),right=b.rows.filter(r=>finite(r.fs)),pairs=[];
  let i=0,j=0;
  while (i<left.length && j<right.length) {
    const x=left[i],y=right[j];
    if (tie(x.fs,y.fs)) {
      if (tie(left[i+1]?.fs,y.fs) || tie(x.fs,right[j+1]?.fs)) fail('ambiguous','',undefined,tr);
      pairs.push({a:x,b:y});i++;j++;
    } else if (x.fs<y.fs) i++; else j++;
  }
  return {a,b,pairs};
}

export function physicalTimeDat({a,b,pairs}) {
  const paired=new Map(pairs.map(p=>[p.a.index,p.b])),used=new Set(pairs.map(p=>p.b.index));
  const line=(x,y)=>[x?'A':'B',x?x.index+1:'',x?.step,x?.source,x?.fs,
    y?y.index+1:'',y?.step,y?.source,y?.fs,x&&y?'matched':'unmatched'].join('\t');
  return ['# Discrete samples only; no interpolation. A: '+a.source+'; B: '+b.source+'; zero: '+(a.elapsed?'each first frame':'original'),
    'source\tA_frame\tA_raw_step\tA_source_fs\tA_fs\tB_frame\tB_raw_step\tB_source_fs\tB_fs\tstatus',
    ...a.rows.map(x=>line(x,paired.get(x.index))),...b.rows.filter(y=>!used.has(y.index)).map(y=>line(null,y)),''].join('\n');
}
