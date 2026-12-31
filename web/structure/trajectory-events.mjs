import {sub,knownPeriodicAxes,nearestImageSolver} from './visual/bonds.mjs';
import {trajectoryClock,scanRunBoundaries,scaledTime,sampleInterval,sustainedSince,stepTimeAxis} from './trajectory-clock.mjs';
import {coordinationImagesWithinSolver,coordinationLimit,coordinationDistanceSolver,insideDistanceBand} from './periodic-distance.mjs';
import {createDistanceKernel,tryDistanceKernel,distanceMetric,bandCapacity,classifyChunk} from './trajectory-kernel.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {periodicAxisGuard,requireIdentityMode} from './trajectory-continuity.mjs';

const finite=Number.isFinite;
const counts={distance:2,angle:3,coordination:1,transfer:3,jump:2};

// The selected IDs form a finite contact graph, not a chemical bond network.
// Membership (not just the largest size) distinguishes equally sized clusters.
function contactGroups(atoms,cell,axes,limit,minimum) {
  const distance=coordinationDistanceSolver(cell,axes);
  const roots=atoms.map((_,i)=>i);
  const root=i=>{while (i!==roots[i]) i=roots[i]=roots[roots[i]];return i;};
  for (let i=0;i<atoms.length;i++) for (let j=0;j<i;j++) {
    const d=distance(atoms[i].position,atoms[j].position);
    if (!finite(d)) throw Error('距离无效。');
    if (d<=limit) roots[root(i)]=root(j);
  }
  const groups=new Map();
  atoms.forEach((atom,i)=>{
    const key=root(i);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(i);
  });
  const all=[...groups.values()];
  return {largest:Math.max(...all.map(g=>g.length)),
    groups:all.filter(g=>g.length>=minimum).map(g=>g.join(','))};
}

const labels={
  '成键候选':['进入接触','Contact entered'], '断键候选':['退出接触','Contact exited'],
  '配位变化':['配位变化','Coordination changed'], '距离增大':['距离增大','Distance increased'],
  '距离减小':['距离减小','Distance decreased'], '团簇出现':['团簇出现','Cluster appeared'],
  '团簇消失':['团簇消失','Cluster disappeared'], '团簇更替':['团簇更替','Cluster membership changed']
};
export function eventLabel(item,tr,text) {
  return (labels[item.kind] ? tr(...labels[item.kind]) : text(item.kind))+(item.detail ? ' · '+item.detail : '');
}

// Dwell is measured between observations. Never carry pending states through
// an indexed restart, equal clocks or an explicitly selected sampling gap.
function geometryDetector({kind,jump,dwell=0,ids},events,stepDuration) {
  let stable,pending;
  return (row,last,groups)=>{
    if (row.breakBefore) stable=pending=undefined;
    if (kind==='jump') {
      if (!last || row.breakBefore) return;
      const hits=value=>coordinationLimit(Math.abs(value))>=jump;
      if (pending && !hits(row.value-pending.base)) {
        // A brief excursion and its return are one rejected spike, not a
        // sustained jump measured from the excursion itself.
        pending=undefined;return;
      }
      if (pending && (row.value-pending.base)*pending.direction<=0) pending=undefined;
      const delta=row.value-last.value;
      if (!pending && hits(delta)) pending={row,base:last.value,direction:Math.sign(delta)};
      if (pending && sustainedSince(pending.row,row,dwell,stepDuration)) {
        const change=pending.row.value-pending.base;
        events.push({kind:change>0?'距离增大':'距离减小',detail:(+change.toPrecision(6))+' Å',
          before:pending.row.index-1,start:pending.row,confirmed:row});
        pending=undefined;
      }
      return;
    }
    const key=groups ? groups.join(';') : row.value;
    if (stable?.key===key) {pending=undefined;return;}
    if (pending?.key!==key) pending={key,groups,row};
    if (!sustainedSince(pending.row,row,dwell,stepDuration)) return;
    if (stable) {
      const item={before:pending.row.index-1,start:pending.row,confirmed:row};
      if (groups) {
        const added=groups.filter(g=>!stable.groups.includes(g)),removed=stable.groups.filter(g=>!groups.includes(g));
        const describe=(sign,group)=>sign+'['+group.split(',').map(i=>ids[i]).join(',')+']';
        item.kind=added.length ? removed.length?'团簇更替':'团簇出现' : '团簇消失';
        item.detail=[...removed.map(g=>describe('−',g)),...added.map(g=>describe('+',g))].join(' ');
      } else {
        item.kind='配位变化';item.detail=stable.key+' → '+key;
      }
      events.push(item);
    }
    stable=pending;pending=undefined;
  };
}

// Distance classification is sufficient outside the cutoff. A point strictly
// inside needs a uniqueness proof. Orthogonal cells use a diameter check;
// tilted cells certify individual hits in the kernel. Enumerate all other
// cases exactly, including translated self images.
function coordinationScanner({element},limit,signal,loadKernel) {
  const distances={classified:0,total:0},filter=element?.toLowerCase();
  let kernel,attempted=false,searches=0;
  const spend=()=>{
    if (++searches>20_000_000) throw Error('配位搜索量过大，请缩小帧范围或截断半径。');
  };
  async function count(frame,axes,center) {
    const neighbors=coordinationImagesWithinSolver(frame.cell,axes);
    const sites=frame.atoms,p=center.position;
    let total=0;
    const hit=()=>{total++;},self=image=>{if(image.length>1e-8)total++;};
    const metric=loadKernel && sites.length>=64 && Array.isArray(p) && p.length===3 &&
      p.every(finite) && distanceMetric(frame.cell,axes,limit);
    // The exact solver recovers some decimal differences that a direct
    // subtraction loses. Widen only the *fallback* band for shifted data.
    const guard=metric && 128*Number.EPSILON*Math.max(limit,metric.scale,Math.abs(p[0]),Math.abs(p[1]),Math.abs(p[2]));
    const fast=metric && guard>0 && guard<limit/2;
    const single=fast && (!metric.box || metric.box.every(side=>!side || side>2*(limit+guard)));
    if(fast && !attempted){
      attempted=true;
      kernel=await tryDistanceKernel(loadKernel,signal);
    }
    const batch=fast && bandCapacity(kernel,metric);
    let yieldAt=performance.now()+25;
    for(let k=0;k<sites.length;){
      const n=Math.min(batch||8192,sites.length-k);
      let bands;
      if(batch && kernel){
        try{
          if(classifyChunk(kernel,sites,k,n,p,metric,limit-guard,limit+guard))bands=kernel.bands;
        }catch{kernel=undefined;}
      }
      for(let j=0;j<n;j++){
        const atom=sites[k+j];
        if(filter && atom.element?.toLowerCase()!==filter)continue;
        distances.total++;
        const band=bands?.[j];
        if(band===0 || (single && band===1)){
          distances.classified++;
          if(band===1 && atom!==center)total++;
        }else neighbors(atom.position,p,limit,atom===center?self:hit,spend);
      }
      k+=n;
      if(k<sites.length && performance.now()>=yieldAt){
        await new Promise(resolve=>setTimeout(resolve,0));
        signal?.throwIfAborted();
        yieldAt=performance.now()+25;
      }
    }
    return total;
  }
  return {distances,count};
}

export async function trajectoryEvents(read,settings,{signal,onProgress,segments=[],loadKernel=createDistanceKernel}={}) {
  const {start,end,kind,ids,clock,dt,near,far,dwell,cutoff,element,periodic,assumeOrder,jump,minimum=2,maxGap}=settings;
  const cluster=kind==='clusters', geometric=cluster || kind==='coordination' || kind==='jump';
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 || end<=start || end-start>50000)
    throw Error('请选择 2–50,001 个连续帧。');
  if (cluster && (ids.length<2 || ids.length>256 || !Number.isSafeInteger(minimum) || minimum<2 || minimum>ids.length))
    throw Error('团簇分析需选择 2–256 个原子；最小团簇原子数应在 2 与选中数量之间。');
  if (cluster && (end-start+1)*ids.length*(ids.length-1)/2>5_000_000)
    throw Error('团簇搜索超过 500 万对，请减少选中原子或缩小帧范围。');
  if (kind==='jump' && (!finite(jump) || jump<=0)) throw Error('距离突变阈值必须大于零。');
  if (geometric && dwell!==undefined && (!finite(dwell) || dwell<0)) throw Error('最短持续量必须为非负数。');
  if (maxGap!==undefined && (!finite(maxGap) || maxGap<=0 || clock==='frame')) throw Error('最大采样间隔须为正的物理时间。');
  if ((!cluster && ids.length!==counts[kind]) || new Set(ids).size!==ids.length) throw Error('请输入正确数量的不同原子编号。');
  const detects=kind==='distance' || kind==='transfer';
  if (detects && (![near,far,dwell].every(finite) || near<=0 || far<=near || dwell<0))
    throw Error('请给出正的成键距离、较大的断键距离和有效的最短持续时间。');
  if ((kind==='coordination' || cluster) && (!finite(cutoff) || cutoff<=0)) throw Error('配位截断必须大于零。');
  if (clock==='step' && (!finite(dt) || dt<=0)) throw Error('请输入正的 fs/step。');
  const stepDuration=clock==='step' ? dt : undefined;
  const rows=[],events=[],boundary=scanRunBoundaries(segments,start,end,{stepClock:clock==='step'});
  const limit=kind==='coordination' || cluster ? coordinationLimit(cutoff) : undefined;
  const coordination=kind==='coordination' && coordinationScanner(settings,limit,signal,loadKernel);
  const detect=geometric && geometryDetector(settings,events,stepDuration);
  const checkAxes=periodic && periodicAxisGuard();
  let reference,identity,last,lastClock,stable,pending,yieldAt=performance.now()+25;
  for (let index=start;index<=end;index++) {
    const frame=await scanInput(signal,()=>read(index));
    signal?.throwIfAborted();
    if (frame.units && frame.units!=='angstrom') throw Error('轨迹的坐标需换算为 Å 后再计算。');
    const lookup=cluster ? new Map() : null;
    if (lookup) for (const atom of frame.atoms) {
      const key=String(atom.id);
      if (lookup.has(key)) throw Error('原子 ID 重复。');
      lookup.set(key,atom);
    }
    const atoms=ids.map(id=>lookup ? lookup.get(id) : frame.atoms.find(atom=>String(atom.id)===id));
    if (!reference) {
      reference=frame;
      identity=atoms;
      if (identity.some(atom=>!atom)) throw Error('首帧找不到指定的原子编号。');
      if (kind==='transfer' && identity[1].element!=='H') throw Error('质子转移按供体、H、受体的顺序指定原子。');
    }
    requireIdentityMode(reference.explicitIds,frame,index);
    if (!frame.explicitIds && !assumeOrder) throw Error('轨迹无显式原子 ID，请确认各帧的原子顺序一致。');
    if (!frame.explicitIds && (frame.atoms.length!==reference.atoms.length ||
        frame.atoms.some((atom,i)=>atom.element!==reference.atoms[i].element || atom.label!==reference.atoms[i].label)))
      throw Error('第 '+(index+1)+' 帧的原子顺序或标签已变化。');
    if (atoms.some((atom,i)=>!atom || atom.element!==identity[i].element || atom.label!==identity[i].label))
      throw Error('第 '+(index+1)+' 帧的原子编号或种类已变化。');
    const axes=periodic ? knownPeriodicAxes(frame) : [false,false,false];
    if (periodic) checkAxes(axes,index);
    if (periodic && (!frame.cell || frame.pbcKnown?.some(known=>!known) || !axes.some(Boolean)))
      throw Error('最小镜像需要已知的周期晶胞。无周期分析请选择直接距离。');
    const closest=!geometric && nearestImageSolver(frame.cell,axes);
    const delta=(a,b)=>{
      const image=closest(sub(a.position,b.position));
      if(!image)throw Error('第 '+(index+1)+' 帧无法确定原子间位移。请检查晶胞和坐标。');
      return image.delta;
    };
    const [a,b,c]=atoms;
    const {step,raw,fs,origin,style}=trajectoryClock(frame);
    const time=clock==='frame' ? index+1 : clock==='step' ? (Number.isSafeInteger(step)?scaledTime(step,dt):undefined)
      : clock==='cp2k' && origin!=='CP2K' ? undefined : fs;
    if (!finite(time)) throw Error('第 '+(index+1)+' 帧没有所选时间信息。');
    const row={index,step,time,raw,style,sourceSegment:frame.segmentId??frame.segment};
    const gap=last && maxGap!==undefined ? sampleInterval(last,row,stepDuration) : undefined;
    const reset=boundary(row,origin) || (clock==='source' && lastClock!==origin) ||
      (gap!==undefined && gap>coordinationLimit(maxGap));
    lastClock=origin;
    row.segment=last ? last.segment+(reset ? 1 : 0) : 1;
    if (last && reset) {stable=pending=undefined;row.breakBefore=true;}
    if (cluster) {
      const {groups,largest}=contactGroups(atoms,frame.cell,axes,limit,minimum);
      row.value=largest;row.clusterCount=groups.length;
      detect(row,last,groups);
    } else if (kind==='jump') {
      row.value=row.distanceA=coordinationDistanceSolver(frame.cell,axes)(a.position,b.position);
      if (!finite(row.value)) throw Error('距离无效。');
      detect(row,last);
    } else if (kind==='coordination') {
      row.value=await coordination.count(frame,axes,a);detect(row,last);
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
        if (sustainedSince(pending.row,row,dwell,stepDuration)) {
          if (stable) events.push({kind:kind==='transfer' ? state==='acceptor' ? '转移到受体' : '返回供体' :
            state==='bound' ? '成键候选' : '断键候选',before:pending.row.index-1,start:pending.row,confirmed:row});
          stable=state;pending=undefined;
        }
      }
    }
    rows.push(row);last=row;
    if (performance.now()>=yieldAt || index===end) {
      onProgress?.(index-start+1,end-start+1);
      if(index<end){await new Promise(resolve=>setTimeout(resolve,0));yieldAt=performance.now()+25;}
    }
  }
  signal?.throwIfAborted();
  const axis=stepTimeAxis(rows,stepDuration);
  if (axis==='ambiguous') throw Error('步号跨度过大，无法区分相邻时间。请缩小帧范围。');
  const criteria=[detects && 'enter_A='+near+' exit_A='+far,kind==='jump' && 'jump_A='+jump,
    limit && 'cutoff_A='+cutoff,cluster && 'min_atoms='+minimum+' value=largest_component',
    kind==='coordination' && 'neighbors='+(element || '*'),kind!=='angle' && 'dwell='+(dwell??0)+(clock==='frame'?'_intervals':'_fs'),
    clock==='step' && 'fs_per_step='+dt,axis==='elapsed' && 'origin_step=first_raw_step_of_each_segment',
    maxGap && 'max_gap_fs='+maxGap,'periodic='+!!periodic,'geometry_only'].filter(Boolean).join(' ');
  return {rows,events,kind,clock,ids,criteria,...(coordination && {distances:coordination.distances}),
    elapsed:axis==='elapsed',unit:kind==='angle' ? 'degree' : kind==='coordination' || cluster ? 'count' : 'Å'};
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
  return ['# '+kind+' · atoms '+ids.join(' ')+' · clock '+clock+' · value unit '+unit+' · '+(result.criteria??''),
    ['frame','raw_step',clock==='frame' ? 'sample_frame' : result.elapsed?'elapsed_fs':'time_fs','value','distance_A_Angstrom','distance_B_Angstrom','event','confirmed_frame',...(kind==='clusters'?['cluster_count']:[]),'segment'].join('\t'),
    ...rows.map(row=>{const event=eventMap.get(row.index);return [row.index+1,row.step,row.time,row.value,row.distanceA,row.distanceB,
      event && eventLabel(event,(_,en)=>en,v=>v),event && event.confirmed.index+1,...(kind==='clusters'?[row.clusterCount]:[]),row.segment].join('\t');}),''].join('\n');
}
