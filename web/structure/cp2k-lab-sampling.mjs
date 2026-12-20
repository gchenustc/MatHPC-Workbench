// Coordinates in angstroms. Keep atom IDs across snapshots, including a sorted dump.
import {parseLammps} from './md.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {insist,bounded} from './cp2k-lab-source.mjs';
import {reciprocal} from './cp2k-lab-geometry.mjs';
import {trajectoryFrames,matchCells} from './cp2k-lab-reaction.mjs';
import {cross,dot,norm,sub,nearestImageSolver} from './periodic-distance.mjs';

export const volume=cell=>dot(cell[0],cross(cell[1],cell[2]));
export const vec=a=>Array.isArray(a)&&a.length===3&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<1e12);
export const matrix=a=>Array.isArray(a)&&a.length===3&&a.every(vec);
const duplicateIds=a=>new Set(a.map(r=>String(r.id))).size!==a.length;
export function checkFrame(f){
  insist(f?.units==='angstrom'&&matrix(f.cell)&&volume(f.cell)>1e-8&&f.pbc?.length===3&&
    f.pbc.every(x=>typeof x==='boolean')&&(!f.pbcKnown||f.pbcKnown.every(Boolean)),
    '需要右手晶胞、明确边界与 Å 坐标。','A right-handed cell, explicit boundaries and Å coordinates are required.');
  insist(f.atoms?.length>0&&f.atoms.length<=50000&&f.atoms.every(a=>vec(a.position)&&atomicWeight.has(a.element)&&
    /^[1-9]\d{0,18}$/.test(a.id)&&(typeof a.id==='string'||Number.isSafeInteger(a.id))&&(a.occupancy==null||a.occupancy===1))&&!duplicateIds(f.atoms),
    '需要唯一正整数 ID、有效元素和完整占位，每帧最多 5 万个位点。','Use unique positive atom IDs, known elements and full occupancies. Limit each frame to 50,000 atoms.');
  return f;
}
export function poolFrames(template,text,{types='',units='',cells='',stride=1}={}){
  if(!text)return [checkFrame({...template,index:0})];
  if(!/^\s*ITEM:/i.test(text)){
    insist(!/\b(?:lattice|properties|pbc|units)\s*=/i.test(text),'请使用普通 Å 坐标 XYZ，并为变胞轨迹提供 .cell 文件。','Use plain XYZ in Å with a .cell file for changing cells.');
    let frames=trajectoryFrames(template,text,{steps:!!cells});
    if(cells){
      const matched=matchCells(frames,cells,{stride});
      insist(matched.complete,'步号、时间或晶胞缺失，请先用变胞工具核对。','Check step, time and cell gaps with the variable-cell tool.');
      frames=matched.rows.map(r=>r.frame);
    }
    return frames.map(checkFrame);
  }
  insist(!cells,'dump 已带逐帧盒子，请移除 .cell。','A dump includes its own box. Remove the .cell input.');
  const d=parseLammps(text,'lammps-dump'),order=String(types).trim().split(/[\s,]+/).filter(Boolean);
  insist(d.explicitIds&&!d.warnings.some(w=>/Incomplete trailing/i.test(w))&&d.getFrame(0).atoms.length*d.count<=2000000,
    '请提供带 ID 的完整 dump，上限 200 万个原子记录。','Use a complete dump with atom IDs and at most two million site records.');
  const frames=[];
  for(let i=0;i<d.count;i++){
    const f=d.getFrame(i),first=frames[0];
    insist(['real','metal'].includes(f.sourceUnits??units)&&(!units||!f.sourceUnits||units===f.sourceUnits),
      '请核实并选择 dump 单位 real 或 metal。','Verify the real or metal length convention for this dump.');
    const atoms=f.atoms.map(a=>{
      const label=order[a.type-1];
      insist(!order.length||label&&(a.element==='X'||a.element===label),'类型映射缺项或与 element 冲突。','Missing or conflicting type-to-element mapping.');
      return {id:a.id,element:label??a.element,position:sub(a.position,f.origin)};
    });
    insist(!first||atoms.length===first.atoms.length&&atoms.every((a,j)=>String(a.id)===String(first.atoms[j].id)&&
      a.element===first.atoms[j].element)&&f.pbc.every((b,j)=>first.pbc[j]===b),
      'dump 中的 ID、元素或周期边界发生变化。','The dump changes identity, elements or boundaries.');
    frames.push(checkFrame({index:i,step:f.step,time:f.time,cell:f.cell,pbc:f.pbc,pbcKnown:f.pbcKnown,origin:[0,0,0],atoms,units:'angstrom'}));
  }
  return frames;
}

// Fractional bins have perpendicular widths >= range. Resolve distances with
// the same triclinic minimum-image solver as the workbench, including skew boxes.
export function closeContact(frame,range,budget={work:0}) {
  return range>0&&Number.isFinite(features(frame,range,null,budget).distance);
}
function features(frame,range,pairs,budget) {
  const {atoms,cell,pbc}=frame,basis=reciprocal(cell),n=atoms.length;
  const shape=basis.map(b=>Math.max(1,Math.floor(2*Math.PI/(norm(b)*range))));
  const bins=new Map(),hist=pairs?Array(12+pairs.size).fill(0):null,solve=nearestImageSolver(cell,pbc);
  const key=x=>x.map((v,i)=>pbc[i]?(v%shape[i]+shape[i])%shape[i]:v).join('/');
  let distance=Infinity,sites=[];
  for(const a of atoms){
    const idx=basis.map((b,k)=>Math.floor(dot(a.position,b)*shape[k]/(2*Math.PI))),seen=new Set();
    for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
      const k=key([idx[0]+x,idx[1]+y,idx[2]+z]);
      if(seen.has(k))continue;
      seen.add(k);
      for(const other of bins.get(k)||[]){
        insist(++budget.work<=3500000,'近邻对过多，请减小半径或增加抽帧间隔。','Too many neighbor pairs. Reduce the radius or increase the sampling stride.');
        const d=solve(sub(a.position,other.position))?.length;
        insist(Number.isFinite(d),'晶胞无法解析。','Cannot resolve this cell.');
        if(d>=range)continue;
        if(!pairs)return {distance:d};
        if(d<distance){distance=d;sites=[a.id,other.id];}
        const g=d/range*11,b=Math.floor(g);
        hist[b]+=(b+1-g)/n;
        if(b<11)hist[b+1]+=(g-b)/n;
        hist[12+pairs.get([a.element,other.element].sort().join('/'))]+=(1-d/range)/n;
      }
    }
    const k=key(idx);
    if(!bins.has(k))bins.set(k,[]);
    bins.get(k).push(a);
  }
  if(!pairs)return {distance};
  return {distance,sites,values:[...hist,Math.min(distance,range),Math.cbrt(volume(cell)/n),...cell.map(norm)]};
}
const squared=(a,b)=>a.reduce((s,x,i)=>s+(x-b[i])**2,0);
export function diverseFrames(frames,{count=8,range=4,minimum=.6,stride=1,mode='mixed'}={}){
  count=bounded(count,1,240,true);range=bounded(range,.25,25);minimum=bounded(minimum,0,range);stride=bounded(stride,1,100000,true);
  const types=[...new Set(frames[0]?.atoms.map(a=>a.element))].sort(),pairs=new Map(),budget={work:0};
  insist(frames.length&&types.length<=12&&['mixed','diverse','alerts'].includes(mode),'需要非空轨迹，最多 12 种元素。','Use a non-empty trajectory with at most 12 elements.');
  for(const a of types)for(const b of types)if(a<=b)pairs.set(a+'/'+b,pairs.size);
  const used=frames.filter((_,i)=>i%stride===0);
  insist(used.length*(pairs.size+17)*Math.min(count,used.length)<=60000000&&used.length*frames[0].atoms.length<=600000,
    '本次筛选量过大，请增加间隔或减少抽帧数。','Increase the sampling stride or reduce the selection size.');
  const rows=used.map(frame=>{
    const first=frames[0];
    insist(frame.atoms.length===first.atoms.length&&frame.atoms.every((a,i)=>a.element===first.atoms[i].element&&
      String(a.id)===String(first.atoms[i].id))&&frame.pbc.every((b,i)=>first.pbc[i]===b),
      '轨迹的组成、位点或边界发生变化。','The trajectory changes composition, identities or boundaries.');
    const f=features(checkFrame(frame),range,pairs,budget);
    return {...f,frame,alert:f.distance<minimum,score:Infinity};
  });
  const normal=rows.filter(r=>!r.alert),alerts=rows.filter(r=>r.alert).sort((a,b)=>a.distance-b.distance);
  const selected=alerts.slice(0,mode==='alerts'?count:mode==='mixed'?Math.min(count>1?Math.ceil(count/4):normal.length?0:1,count):0);
  if(normal.length&&mode!=='alerts'){
    const mean=normal[0].values.map((_,k)=>normal.reduce((s,x)=>s+x.values[k],0)/normal.length);
    const spread=mean.map((v,k)=>Math.max(.001,Math.sqrt(normal.reduce((s,x)=>s+(v-x.values[k])**2,0)/normal.length)));
    for(const x of normal)x.z=x.values.map((v,k)=>(v-mean[k])/spread[k]);
    let center=normal.reduce((a,b)=>dot(a.z,a.z)<=dot(b.z,b.z)?a:b);
    while(selected.length<count){
      const score=center.score;
      if(score<1e-10)break;
      center.reason=Number.isFinite(score)?'diverse':'center';
      center.separation=Number.isFinite(score)?Math.sqrt(score):0;
      selected.push(center);
      for(const x of normal)x.score=Math.min(x.score,squared(x.z,center.z));
      center=normal.reduce((a,b)=>a.score>=b.score?a:b);
    }
  }
  for(const x of selected)if(x.alert)x.reason='contact';
  return {rows,selected,alerts,checked:rows.length};
}
