import {sub,knownPeriodicAxes,nearestImageSolver,imagesWithinSolver} from './visual/bonds.mjs';
import {trajectoryClock,scanRunBoundaries,reachedDwell} from './trajectory-clock.mjs';
import {coordinationDelta,coordinationLimit,insideDistanceBand} from './periodic-distance.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {periodicAxisGuard,requireIdentityMode} from './trajectory-continuity.mjs';

const finite=Number.isFinite;
const counts={distance:2,angle:3,coordination:1,transfer:3};

export async function trajectoryEvents(read,settings,{signal,onProgress,segments=[]}={}) {
  const {start,end,kind,ids,clock,dt,near,far,dwell,cutoff,element,periodic,assumeOrder}=settings;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 || end<=start || end-start>50000)
    throw Error('请选择 2–50,001 个连续帧。');
  if (ids.length!==counts[kind] || new Set(ids).size!==ids.length) throw Error('请输入正确数量的不同原子编号。');
  const detects=kind==='distance' || kind==='transfer';
  if (detects && (![near,far,dwell].every(finite) || near<=0 || far<=near || dwell<0))
    throw Error('请给出正的成键距离、较大的断键距离和有效的最短持续时间。');
  if (kind==='coordination' && (!finite(cutoff) || cutoff<=0)) throw Error('配位截断必须大于零。');
  if (clock==='step' && (!finite(dt) || dt<=0)) throw Error('请输入正的 fs/step。');
  const rows=[],events=[],boundary=scanRunBoundaries(segments,start,end);
  const limit=kind==='coordination' ? coordinationLimit(cutoff) : undefined;
  const checkAxes=periodic && periodicAxisGuard();
  let reference,identity,last,stable,pending,searches=0,yieldAt=performance.now()+25;
  for (let index=start;index<=end;index++) {
    const frame=await scanInput(signal,()=>read(index));
    signal?.throwIfAborted();
    if (frame.units && frame.units!=='angstrom') throw Error('轨迹的坐标需换算为 Å 后再计算。');
    if (!reference) {
      reference=frame;
      identity=ids.map(id=>frame.atoms.find(atom=>String(atom.id)===id));
      if (identity.some(atom=>!atom)) throw Error('首帧找不到指定的原子编号。');
      if (kind==='transfer' && identity[1].element!=='H') throw Error('质子转移按供体、H、受体的顺序指定原子。');
    }
    requireIdentityMode(reference.explicitIds,frame,index);
    if (!frame.explicitIds && !assumeOrder) throw Error('轨迹无显式原子 ID，请确认各帧的原子顺序一致。');
    if (!frame.explicitIds && (frame.atoms.length!==reference.atoms.length ||
        frame.atoms.some((atom,i)=>atom.element!==reference.atoms[i].element || atom.label!==reference.atoms[i].label)))
      throw Error('第 '+(index+1)+' 帧的原子顺序或标签已变化。');
    const atoms=ids.map(id=>frame.atoms.find(atom=>String(atom.id)===id));
    if (atoms.some((atom,i)=>!atom || atom.element!==identity[i].element || atom.label!==identity[i].label))
      throw Error('第 '+(index+1)+' 帧的原子编号或种类已变化。');
    const axes=periodic ? knownPeriodicAxes(frame) : [false,false,false];
    if (periodic) checkAxes(axes,index);
    if (periodic && (!frame.cell || frame.pbcKnown?.some(known=>!known) || !axes.some(Boolean)))
      throw Error('最小镜像需要已知的周期晶胞。无周期分析请选择直接距离。');
    const closest=nearestImageSolver(frame.cell,axes);
    const delta=(a,b)=>closest(sub(a.position,b.position)).delta;
    const [a,b,c]=atoms;
    const {step,raw,fs,origin}=trajectoryClock(frame);
    const time=clock==='frame' ? index+1 : clock==='step' ? step*dt : frame.lammps ? undefined : fs;
    if (!finite(time)) throw Error('第 '+(index+1)+' 帧没有所选时间信息。');
    const row={index,step,time,raw,sourceSegment:frame.segmentId??frame.segment};
    const reset=boundary(row,origin);
    row.segment=last ? last.segment+(reset ? 1 : 0) : 1;
    if (last && reset) {stable=pending=undefined;row.breakBefore=true;}
    if (kind==='coordination') {
      const neighbors=imagesWithinSolver(frame.cell,axes);
      let total=0;
      for (const atom of frame.atoms) if (!element || atom.element?.toLowerCase()===element.toLowerCase()) {
        neighbors(coordinationDelta(atom.position,a.position),limit,image=>{if (atom!==a || image.length>1e-8) total++;},()=>{
          if (++searches>20_000_000) throw Error('配位搜索量过大，请缩小帧范围或截断半径。');
        });
      }
      row.value=total;
    } else if (kind==='angle') {
      const left=delta(a,b),right=delta(c,b),product=Math.hypot(...left)*Math.hypot(...right);
      if (!product) throw Error('第 '+(index+1)+' 帧存在重合原子，无法计算键角。');
      row.value=Math.acos(Math.max(-1,Math.min(1,left.reduce((sum,value,i)=>sum+value*right[i],0)/product)))*180/Math.PI;
    } else {
      row.distanceA=Math.hypot(...delta(a,b));
      if (kind==='transfer') row.distanceB=Math.hypot(...delta(c,b));
      row.value=kind==='distance' ? row.distanceA : row.distanceA-row.distanceB;
      const first=insideDistanceBand(row.distanceA,near,far);
      const second=kind==='transfer' ? insideDistanceBand(row.distanceB,near,far) : undefined;
      const state=kind==='distance' ? first===true ? 'bound' : first===false ? 'free' : undefined :
        first===true && second===false ? 'donor' : second===true && first===false ? 'acceptor' : undefined;
      if (!state || state===stable) pending=undefined;
      else {
        if (pending?.state!==state) pending={state,row};
        if (reachedDwell(pending.row.time,time,dwell)) {
          if (stable) events.push({kind:kind==='transfer' ? state==='acceptor' ? '转移到受体' : '返回供体' :
            state==='bound' ? '成键候选' : '断键候选',before:pending.row.index-1,start:pending.row,confirmed:row});
          stable=state;pending=undefined;
        }
      }
    }
    rows.push(row);last=row;
    if (performance.now()>=yieldAt || index===end) {
      onProgress?.(index-start+1,end-start+1);
      await new Promise(resolve=>setTimeout(resolve,0));yieldAt=performance.now()+25;
    }
  }
  signal?.throwIfAborted();
  return {rows,events,kind,clock,ids,unit:kind==='angle' ? 'degree' : kind==='coordination' ? 'count' : 'Å'};
}

// A clock value alone cannot identify a frame after a restart. Keep absolute
// source indices even when only one run is plotted, inspected or exported.
export function trajectorySegments({rows,events}) {
  const segments=[];
  for (const row of rows) {
    if (segments.at(-1)?.id!==row.segment) segments.push({id:row.segment,rows:[],events:[]});
    segments.at(-1).rows.push(row);
  }
  for (const event of events) segments[event.start.segment-1].events.push(event);
  return segments;
}

export function nearestEventRow(rows,time) {
  if (!rows.length || !finite(time)) return;
  let low=0,high=rows.length-1;
  while (low<high) {
    const mid=(low+high)>>>1;
    if (rows[mid].time<time) low=mid+1; else high=mid;
  }
  return low && time-rows[low-1].time<=rows[low].time-time ? rows[low-1] : rows[low];
}

export function eventStructureRows(segment,event) {
  const {before,start,confirmed}=event;
  const first=segment.rows[0].index,last=segment.rows.at(-1).index;
  const after=Math.min(last,Math.max(start.index+1,confirmed.index));
  return [...new Set([Math.max(first,before),start.index,confirmed.index,after])].map(i=>segment.rows[i-first]);
}

export function trajectoryEventDat(result) {
  const {rows,events,kind,clock,ids,unit}=result;
  const eventMap=new Map(events.map(item=>[item.start.index,item]));
  return ['# '+kind+' · atoms '+ids.join(' ')+' · clock '+clock+' · value unit '+unit,
    ['frame','raw_step',clock==='frame' ? 'sample_frame' : 'time_fs','value','distance_A_Angstrom','distance_B_Angstrom','event','confirmed_frame','segment'].join('\t'),
    ...rows.map(row=>{const event=eventMap.get(row.index);return [row.index+1,row.step,row.time,row.value,row.distanceA,row.distanceB,
      event?.kind,event && event.confirmed.index+1,row.segment].join('\t');}),''].join('\n');
}
