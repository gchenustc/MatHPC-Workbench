import {sub,knownPeriodicAxes,nearestImageSolver,imagesWithinSolver} from './visual/bonds.mjs';

const finite=Number.isFinite;
const counts={distance:2,angle:3,coordination:1,transfer:3};

function cp2kTime(title) {
  const recorded=/^i\s*=\s*\d+\s*,\s*time\s*=\s*([^,]+),\s*E\s*=/i.exec(title ?? '')?.[1];
  return recorded?.trim() ? Number(recorded.replace(/[dD]/,'e')) : NaN;
}

export async function trajectoryEvents(read,settings,{signal,onProgress}={}) {
  const {start,end,kind,ids,clock,dt,near,far,dwell,cutoff,element,periodic,assumeOrder}=settings;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 || end<=start || end-start>50000)
    throw Error('请选择 2–50,001 个连续帧。');
  if (ids.length!==counts[kind] || new Set(ids).size!==ids.length) throw Error('请输入正确数量的不同原子编号。');
  const detects=kind==='distance' || kind==='transfer';
  if (detects && (![near,far,dwell].every(finite) || near<=0 || far<=near || dwell<0))
    throw Error('请给出正的成键距离、较大的断键距离和有效的最短持续时间。');
  if (kind==='coordination' && (!finite(cutoff) || cutoff<=0)) throw Error('配位截断必须大于零。');
  if (clock==='step' && (!finite(dt) || dt<=0)) throw Error('请输入正的 fs/step。');
  const rows=[],events=[];
  let reference,identity,last,stable,pending,searches=0,yieldAt=performance.now()+25;
  for (let index=start;index<=end;index++) {
    signal?.throwIfAborted();
    const frame=await read(index);
    if (frame.units && frame.units!=='angstrom') throw Error('轨迹的坐标需换算为 Å 后再计算。');
    if (!reference) {
      reference=frame;
      identity=ids.map(id=>frame.atoms.find(atom=>String(atom.id)===id));
      if (identity.some(atom=>!atom)) throw Error('首帧找不到指定的原子编号。');
      if (kind==='transfer' && identity[1].element!=='H') throw Error('质子转移按供体、H、受体的顺序指定原子。');
    }
    if (!frame.explicitIds && !assumeOrder) throw Error('轨迹无显式原子 ID，请确认各帧的原子顺序一致。');
    if (!frame.explicitIds && (frame.atoms.length!==reference.atoms.length ||
        frame.atoms.some((atom,i)=>atom.element!==reference.atoms[i].element || atom.label!==reference.atoms[i].label)))
      throw Error('第 '+(index+1)+' 帧的原子顺序或标签已变化。');
    const atoms=ids.map(id=>frame.atoms.find(atom=>String(atom.id)===id));
    if (atoms.some((atom,i)=>!atom || atom.element!==identity[i].element || atom.label!==identity[i].label))
      throw Error('第 '+(index+1)+' 帧的原子编号或种类已变化。');
    const axes=periodic ? knownPeriodicAxes(frame) : [false,false,false];
    if (periodic && (!frame.cell || frame.pbcKnown?.some(known=>!known) || !axes.some(Boolean)))
      throw Error('最小镜像需要已知的周期晶胞。无周期分析请选择直接距离。');
    const closest=nearestImageSolver(frame.cell,axes);
    const delta=(a,b)=>closest(sub(a.position,b.position)).delta;
    const [a,b,c]=atoms;
    const time=clock==='frame' ? index+1 : clock==='step' ? frame.step*dt :
      !frame.lammps && finite(frame.time) ? frame.time : cp2kTime(frame.title);
    if (!finite(time)) throw Error('第 '+(index+1)+' 帧没有所选时间信息。');
    const row={index,step:frame.step,time};
    const reset=last && time<=last.time;
    if (reset) {stable=pending=undefined;row.breakBefore=true;}
    if (kind==='coordination') {
      const neighbors=imagesWithinSolver(frame.cell,axes);
      let total=0;
      for (const atom of frame.atoms) if (!element || atom.element?.toLowerCase()===element.toLowerCase()) {
        neighbors(sub(atom.position,a.position),cutoff,image=>{if (atom!==a || image.length>1e-8) total++;},()=>{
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
      const state=kind==='distance' ? row.distanceA<=near ? 'bound' : row.distanceA>=far ? 'free' : undefined :
        row.distanceA<=near && row.distanceB>=far ? 'donor' : row.distanceB<=near && row.distanceA>=far ? 'acceptor' : undefined;
      if (!state || state===stable) pending=undefined;
      else {
        if (pending?.state!==state) pending={state,row};
        if (time-pending.row.time>=dwell) {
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

export function trajectoryEventDat(result) {
  const {rows,events,kind,clock,ids,unit}=result;
  const eventMap=new Map(events.map(item=>[item.start.index,item]));
  return ['# '+kind+' · atoms '+ids.join(' ')+' · clock '+clock+' · value unit '+unit,
    ['frame','raw_step',clock==='frame' ? 'sample_frame' : 'time_fs','value','distance_A_Angstrom','distance_B_Angstrom','event','confirmed_frame'].join('\t'),
    ...rows.map(row=>{const event=eventMap.get(row.index);return [row.index+1,row.step,row.time,row.value,row.distanceA,row.distanceB,
      event?.kind,event && event.confirmed.index+1].join('\t');}),''].join('\n');
}
