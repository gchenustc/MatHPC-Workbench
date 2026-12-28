import {add,dot,sub,isAngstrom,knownPeriodicAxes,nearestImageSolver,imagesWithinSolver,nearbyPairs} from './visual/bonds.mjs';
import {continuityPlan,framesToCheck,periodicAxisGuard,requireIdentityMode} from './trajectory-continuity.mjs';
import {scanInput} from './trajectory-scan-input.mjs';

export const hydrogenDefaults={donors:['N','O','F'],acceptors:['N','O','F'],dh:1.25,ha:2.5,da:3.5,angle:135,periodic:true};
const finite=Number.isFinite;
const sameShift=(a,b)=>a.every((value,i)=>value===b[i]);
const keyFor=entry=>JSON.stringify([entry.donor.id,entry.hydrogen.id,entry.acceptor.id].map(String));

export function findHydrogenBonds(frame,options=hydrogenDefaults,{limit=24000}={}) {
  if (!frame?.atoms?.length) return {bonds:[],ambiguous:0,periodic:[],truncated:false};
  if (!isAngstrom(frame)) throw Error('氢键几何参数使用 Å，请先确认坐标长度单位。');
  const {donors,acceptors,dh,ha,da,angle,exclude=[]}=options;
  if (!donors.length || !acceptors.length || ![dh,ha,da,angle].every(finite) ||
      dh<=0 || ha<=0 || da<=0 || Math.max(dh,ha,da)>20 || angle<0 || angle>180)
    throw Error('请检查供体、受体及距离和角度范围。');
  if (!Number.isSafeInteger(limit) || limit<1) throw Error('氢键结果上限无效。');
  const ds=new Set(donors),as=new Set(acceptors),excluded=new Set(exclude.map(String));
  const axes=options.periodic ? knownPeriodicAxes(frame) : [false,false,false];
  const atoms=frame.atoms.flatMap((atom,index)=>{
    const hydrogen=atom.element==='H',donor=!hydrogen && ds.has(atom.element);
    const acceptor=!hydrogen && as.has(atom.element) && !excluded.has(String(atom.id));
    return hydrogen || donor || acceptor ? [{atom,index,position:atom.position,hydrogen,donor,acceptor}] : [];
  });
  if (!atoms.some(row=>row.hydrogen) || !atoms.some(row=>row.donor) || !atoms.some(row=>row.acceptor))
    return {bonds:[],ambiguous:0,periodic:axes,truncated:false,noPartners:true};
  const nearest=nearestImageSolver(frame.cell,axes), enumerate=imagesWithinSolver(frame.cell,axes);
  const attached=new Map(),closeTo=new Map();
  let checks=0,ambiguous=0;
  const checkImage=()=>{if (++checks>3_000_000) throw Error('周期镜像搜索过多，请缩小氢键距离。');};
  for (const [i,j] of nearbyPairs(atoms,axes,frame.cell,Math.max(dh,ha)*(1+1e-10))) {
    if (++checks>2_000_000) throw Error('氢键候选对过多，请减小距离截断或分析范围。');
    if (atoms[i].hydrogen===atoms[j].hydrogen) continue;
    const [h,other]=atoms[i].hydrogen ? [atoms[i],atoms[j]] : [atoms[j],atoms[i]];
    const delta=sub(other.position,h.position),image=nearest(delta);
    if (!image) throw Error('晶胞中的最小镜像无法可靠求解。');
    if (other.donor && image.length<=dh+1e-10) {
      const list=attached.get(h.index) ?? [];
      const push=entry=>{
        if (entry.length<=1e-8) return;
        list.push({...other,...entry});
        list.sort((a,b)=>a.length-b.length);
        if (list.length>2) list.pop();
      };
      if (axes.some(Boolean)) enumerate(delta,Math.min(dh,image.length+.05),push,checkImage);
      else push(image);
      if (list.length) attached.set(h.index,list);
    }
    if (other.acceptor && image.length<=ha+1e-10) {
      const candidates=closeTo.get(h.index) ?? [];
      candidates.push(other);closeTo.set(h.index,candidates);
    }
  }
  const bonds=[];
  let truncated=false;
  for (const [h,candidates] of attached) {
    const d=candidates[0];
    if (candidates.length>1 && candidates[1].length-d.length<.05) {ambiguous++;continue;}
    const from=frame.atoms[h].position;
    for (const a of closeTo.get(h) ?? []) {
      enumerate(sub(a.position,from),ha,image=>{
        if (truncated || image.length<=1e-8 ||
            a.index===d.index && sameShift(d.shift,image.shift)) return;
        const distance=Math.hypot(...sub(d.delta,image.delta));
        if (distance<=1e-8 || distance>da+1e-10) return;
        const theta=Math.acos(Math.min(1,Math.max(-1,dot(d.delta,image.delta)/(d.length*image.length))))*180/Math.PI;
        if (theta<angle-1e-7) return;
        if (bonds.length>=limit) {truncated=true;return;}
        bonds.push({d:d.index,h,a:a.index,donor:d.atom,hydrogen:frame.atoms[h],acceptor:a.atom,
          dh:d.length,ha:image.length,da:distance,angle:theta,donorShift:d.shift,shift:image.shift,from,to:add(from,image.delta)});
      },checkImage);
      if (truncated) break;
    }
    if (truncated) break;
  }
  bonds.sort((a,b)=>a.h-b.h || a.ha-b.ha || a.a-b.a);
  return {bonds,ambiguous,periodic:axes,truncated};
}

export async function hydrogenBondStats(read,options=hydrogenDefaults,{start,end,stride,assumeOrder,signal,onProgress,segments}) {
  if (![start,end,stride].every(Number.isSafeInteger) || start<0 || end<start || stride<1) throw Error('请选择有效的轨迹帧范围。');
  const n=Math.floor((end-start)/stride)+1;
  if (n>20000) throw Error('每批最多统计 20,000 个采样帧。');
  const histories=[],summary=new Map();
  const lastSample=start+(n-1)*stride;
  const continuity=continuityPlan({start,end:lastSample,stride,segments});
  const checkAxes=options.periodic && periodicAxisGuard();
  let first,identity,reset=false,segment=1,deadline=performance.now()+25;
  const step=continuity.inspectGaps ? 1 : stride;
  for (const frameIndex of framesToCheck(start,lastSample,step,checkAxes,segments)) {
    signal?.throwIfAborted();
    const frame=await scanInput(signal,()=>read(frameIndex));
    signal?.throwIfAborted();
    if (checkAxes) checkAxes(knownPeriodicAxes(frame),frameIndex);
    if (continuity.observe(frame,frameIndex)) reset=true;
    if (first) requireIdentityMode(first.explicitIds,frame,frameIndex);
    if ((frameIndex-start)%stride!==0) {
      if (performance.now()>=deadline) {
        await new Promise(resolve=>setTimeout(resolve,0));deadline=performance.now()+25;
      }
      continue;
    }
    if (reset) segment++;
    if (!first) {
      first=frame;
      identity=first.explicitIds && new Map(first.atoms.map(atom=>[String(atom.id),[atom.element,atom.label]]));
    }
    const consistent=identity ? frame.explicitIds && identity.size===frame.atoms.length &&
      new Set(frame.atoms.map(atom=>String(atom.id))).size===identity.size && frame.atoms.every(atom=>{
      const match=identity.get(String(atom.id));
      return match && match[0]===atom.element && match[1]===atom.label;
    }) : !frame.explicitIds && assumeOrder && first.atoms.length===frame.atoms.length &&
      frame.atoms.every((atom,i)=>atom.element===first.atoms[i].element && atom.label===first.atoms[i].label);
    if (!consistent) throw Error('帧 '+(frameIndex+1)+' 的原子 ID、元素或原子顺序未确认。');
    const result=findHydrogenBonds(frame,options);
    if (result.truncated) throw Error('帧 '+(frameIndex+1)+' 超出氢键统计上限，请缩小截断。');
    const seen=new Map();
    for (const bond of result.bonds) {
      const key=keyFor(bond);
      if (!seen.has(key) || seen.get(key).ha>bond.ha) seen.set(key,bond);
    }
    for (const [key,bond] of seen) {
      let stats=summary.get(key);
      if (!stats) {
        if (summary.size>=200000) throw Error('氢键三元组超过 200,000 组，请缩小轨迹范围或距离截断。');
        stats={bond,frames:0,ha:0,angle:0,last:-Infinity,streak:0,longest:0};summary.set(key,stats);
      }
      stats.frames++;stats.ha+=bond.ha;stats.angle+=bond.angle;
      stats.streak=!reset && frameIndex-stats.last===stride ? stats.streak+1 : 1;
      stats.longest=Math.max(stats.longest,stats.streak);stats.last=frameIndex;
    }
    histories.push({frame:frameIndex+1,step:frame.step,bonds:result.bonds.length,triplets:seen.size,ambiguous:result.ambiguous,
      segment,breakBefore:reset});
    reset=false;
    if (performance.now()>=deadline || histories.length===n) {
      onProgress?.(histories.length,n);
      await new Promise(resolve=>setTimeout(resolve,0));deadline=performance.now()+25;
    }
  }
  signal?.throwIfAborted();
  const occupancy=[...summary.values()].sort((a,b)=>b.frames-a.frames).map(item=>({...item,ha:item.ha/item.frames,
    angle:item.angle/item.frames,percent:100*item.frames/n}));
  return {histories,occupancy,clockReset:segment>1,stride};
}

export function hydrogenBondsDat({bonds,history,settings}) {
  const fmt=n=>Number(n.toPrecision(9));
  const labels=bond=>[bond.donor.id,bond.donor.element,bond.hydrogen.id,bond.acceptor.id,bond.acceptor.element];
  const titles=['donor_id','donor_element','hydrogen_id','acceptor_id','acceptor_element'];
  const lines=['# D-H···A geometric hydrogen-bond candidates',
    '# thresholds D-H='+settings.dh+' A, H-A='+settings.ha+' A, D-A='+settings.da+' A, angle='+settings.angle+' degree',
    '# donors '+settings.donors.join(',')+' acceptors '+settings.acceptors.join(',')+' periodic_requested '+Number(settings.periodic),
    '# excluded_acceptor_ids '+(settings.exclude ?? []).join(',')];
  if (history) {
    lines.push('# sampled_frames '+history.histories.length+' stride '+history.stride,
      '# Occupancy and means pool all sampled frames. Longest runs never cross a sampled segment boundary.',
      'frame\toriginal_step\tcontacts\tunique_triplets\tambiguous_donors\tsampled_segment');
    for (const row of history.histories) lines.push([row.frame,row.step,row.bonds,row.triplets,row.ambiguous,row.segment].join('\t'));
    lines.push('',[...titles,'sampled_frames_present','occupancy_percent','mean_H_A_A','mean_angle_deg','longest_sample_run'].join('\t'));
    for (const row of history.occupancy)
      lines.push([...labels(row.bond),row.frames,fmt(row.percent),fmt(row.ha),fmt(row.angle),row.longest].join('\t'));
  }
  else lines.push([...titles,'D_H_A','H_A_A','D_A_A','D_H_A_angle_deg','donor_image','acceptor_image'].join('\t'),
    ...bonds.map(row=>[...labels(row),fmt(row.dh),fmt(row.ha),fmt(row.da),fmt(row.angle),row.donorShift.join(' '),row.shift.join(' ')].join('\t')));
  return lines.join('\n')+'\n';
}
