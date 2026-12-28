// A comparison keeps measured samples, including their original frame index.
// Never invent a common time grid or join through a gap or restart.
import {sameSites,sameConditions,sameGeometry,maxForce} from './potential-comparison.mjs';
import {hasDynamicsSeries,matchesDynamicsStart} from './potential-md-study.mjs';

const finite=Number.isFinite;
const variables=[
  ['delta','势能变化','Potential energy change','meV/atom','dEpot_meV_atom'],
  ['drift','总能量变化','Total energy change','meV/atom','dEtot_meV_atom'],
  ['maxForce','最大力','Max force','eV/Å','max_force_eV_A'],
  ['residual','残余力','Force residual','eV/Å','residual_eV_A'],
  ['temperature','温度','Temperature','K','temperature_K'],
  ['instantPressure','瞬时压力','Instantaneous pressure','GPa','instant_pressure_GPa'],
  ['pressure','静态压力','Static pressure','GPa','static_pressure_GPa'],
  ['volume','每原子体积','Atomic volume','Å³/atom','volume_A3_atom']
];
const axes={
  input:['输入序号','Input number','input'],
  percent:['体积比例 (%)','Volume ratio (%)','volume_percent'],
  timeFs:['时间 (fs)','Time (fs)','time_fs'],
  reactionDistance:['路径长度 (Å)','Path length (Å)','reaction_A'],
  step:['步数','Step','step'],index:['帧号','Frame','frame_number']
};
function tracks(batch){
  return batch.entries.flatMap(({state,packet},member)=>state==='done'&&packet?
    [{member,model:batch.group.models[member],packet}]:[]);
}
export function overlaySegments(batch){
  const counts=new Map();
  for(const {packet} of tracks(batch))for(const s of packet.segments)if(s.count>1)
    counts.set(s.segment,(counts.get(s.segment)??0)+1);
  return [...counts.keys()].filter(k=>counts.get(k)>1).sort((a,b)=>a-b);
}
function traceInputs(batch,{fixed,reference,segment=0}){
  if(fixed){
    if(!fixed.samples.some(s=>s.index===reference))return [];
    return fixed.models.map(({index:member,model,rows})=>({
      member,model,base:rows[reference],rows:fixed.samples.map(s=>rows[s.index])
    }));
  }
  return tracks(batch).flatMap(({member,model,packet})=>{
    const s=packet.segments[segment];
    if(!s?.count)return [];
    return [{member,model,base:packet.rows[s.start],rows:packet.rows.slice(s.start,s.start+s.count)}];
  });
}
function abscissa(all,fixed){
  if(fixed)return fixed.scan?'percent':'input';
  for(const key of ['timeFs','reactionDistance','percent'])if(all.some(t=>t.rows.some(r=>finite(r[key]))))return key;
  return all.every(t=>t.rows.every((r,i)=>!i||r.step>t.rows[i-1].step))?'step':'index';
}
function sample(r,base,key,fixed){
  if(key==='maxForce')return maxForce(r);
  if(key==='volume')return finite(r.volume)?r.volume/r.frame.atoms.length:null;
  if(key!=='delta'&&key!=='drift')return r[key];
  const field=key==='delta'?'energy':'totalEnergy';
  if(!finite(r[field])||!finite(base[field])||(!fixed&&(!sameSites(base.frame,r.frame)||!sameConditions(base,r))))return null;
  const n=r.frame.atoms.length,m=base.frame.atoms.length;
  return 1000*(n===m?(r[field]-base[field])/n:r[field]/n-base[field]/m);
}
const sampleX=(r,axis)=>['input','index'].includes(axis)?r.index+1:r[axis];
function traceSeries(all,axis,fixed,key){
  const curves=[];
  for(const {member,model,rows,base} of all){
    let curve;
    for(const r of rows){
      const x=sampleX(r,axis),y=sample(r,base,key,fixed);
      if(!finite(x)||!finite(y)){curve=null;continue;}
      if(!curve||x<curve.x.at(-1)||axis==='timeFs'&&x===curve.x.at(-1)){
        curve={member,x:[],y:[],refs:[],reference:base.index,
          label:String(member+1).padStart(2,'0')+' · '+model.name,
          markers:rows.length<=80,pointsOnly:axis==='input'};
        curves.push(curve);
      }
      curve.x.push(x);curve.y.push(y);curve.refs.push(r.index);
    }
  }
  for(const c of curves)if(c.x.length===1)c.markers=true;
  return curves;
}
export function overlayData(batch,options={}){
  const {fixed}=options,all=traceInputs(batch,options),axis=abscissa(all,fixed);
  const xOf=r=>sampleX(r,axis);
  const segment=options.segment??0,origin=all[0]?.base;
  const startMismatch=!fixed&&axis==='timeFs'&&all.some(({member,base})=>{
    const p=batch.entries[member].packet;
    if(!p.settings||!hasDynamicsSeries(p,segment))return false;
    return !matchesDynamicsStart(p,p.segments[segment])||base!==origin&&(
      origin.step!==base.step||origin.timeFs!==base.timeFs||!sameGeometry(origin.frame,base.frame)||!sameConditions(origin,base));
  });
  const metrics=variables.filter(([key])=>!(startMismatch&&(key==='delta'||key==='drift'))&&all.filter(({rows,base})=>
    rows.some(r=>finite(xOf(r))&&finite(sample(r,base,key,fixed)))).length>=2);
  function series(key){
    if(!metrics.some(v=>v[0]===key))return [];
    return traceSeries(all,axis,fixed,key);
  }
  return {axis,labels:axes[axis],metrics,series,fixed:!!fixed,segment,startMismatch};
}

// Only transient view state crosses from comparison to a member result.
// Retain the original samples when the member graph has different units,
// a different zero, or a fixed subset with its own input numbering.
export function memberTrace(data,key,curves,member,index,tr){
  const metric=data.metrics.find(m=>m[0]===key);
  const lines=curves.filter(c=>c.member===member);
  const hit=lines.find(c=>c.refs.includes(index));
  if(!metric||!hit)return null;
  const [,zh,en,unit]=metric,memberLabel=hit.label;
  if(!data.fixed&&!['volume','delta','drift'].includes(key))return {key,memberLabel,unit};
  const reference=['delta','drift'].includes(key)?hit.reference:null;
  const label=tr(zh,en)+(reference==null?'':tr(' · 参照帧 ',' · ref. frame ')+(reference+1));
  return comparisonTrace(key,label,unit,memberLabel,lines,data.fixed?null:data.segment,reference,tr(...data.labels.slice(0,2)),tr);
}

function comparisonTrace(key,label,unit,memberLabel,lines,segment,reference,xLabel,tr){
  const id='comparison.'+key;
  const values=new Map();
  for(const c of lines)c.refs.forEach((i,j)=>values.set(i,c.y[j]));
  const comparison={field:{id,label,unit,group:tr('多势叠图','Compare curves')},reference,
    segment,curves:lines,values,xLabel};
  return {key:id,memberLabel,unit,comparison,label:label+' ('+unit+')',group:comparison.field.group};
}

// A card may describe the first frame, the final sample, or B relative to
// a chosen A. Resolve this only on demand, without caching model packets.
export function summaryLocation(batch,row,key,tr,{fixed,gap}={}){
  const member=row.index,entry=batch.entries[member];
  if(entry?.state!=='done'||row.state!=='done'||!entry.packet?.rows?.length)return null;
  const {rows,segments}=entry.packet,first=rows[0],last=rows.at(-1);
  const model=batch.group.models[member],memberLabel=String(member+1).padStart(2,'0')+' · '+model.name;
  if(key==='pair'){
    if(!gap||!fixed||gap.index!==member||!fixed.samples.some(s=>s.index===gap.b)||
        !fixed.samples.some(s=>s.index===gap.a))return null;
    const subset={...fixed,models:fixed.models.filter(m=>m.index===member&&m.rows===rows)};
    const samples=traceInputs(batch,{fixed:subset,reference:gap.a});
    const axis=abscissa(samples,subset),curves=traceSeries(samples,axis,subset,'delta');
    const trace=memberTrace({labels:axes[axis],metrics:variables,fixed:true},'delta',curves,member,gap.b,tr);
    return trace?{index:gap.b,trace}:null;
  }
  if(!finite(row[key]))return null;
  const native=(metric,unit)=>({index:last.index,trace:{key:metric,unit,memberLabel}});
  switch(key){
    case 'lastMaxForce':return native('maxForce','eV/Å');
    case 'deltaPerAtom':return native('relative','eV/atom');
    case 'temperature':return native('temperature','K');
    case 'pressure':return native(finite(last.timeFs)?'instantPressure':'pressure','GPa');
    case 'instantPressure':return native('instantPressure','GPa');
    case 'volumePerAtom':{
      const seg=segments[last.segment];
      const samples=[{member,model,base:rows[seg.start],rows:rows.slice(seg.start,seg.start+seg.count)}];
      const axis=abscissa(samples,false),curves=traceSeries(samples,axis,false,'volume');
      const trace=memberTrace({labels:axes[axis],metrics:variables,segment:last.segment},'volume',curves,member,last.index,tr);
      return trace?{index:last.index,trace}:null;
    }
    case 'initialForceRms':{
      // This is the RMS of the difference of the two force vectors. It is
      // not the within-model RMS force, and is valid at this geometry only.
      if(batch.entries[0]?.state!=='done')return null;
      const label=tr('首帧力差 RMS · 相对 ','First-frame force RMSD · vs ')+batch.group.models[0].name;
      const curve={member,label:memberLabel,refs:[first.index],x:[first.index+1],y:[row[key]],pointsOnly:true};
      const trace=comparisonTrace(key,label,'eV/Å',memberLabel,[curve],null,null,tr(...axes.index.slice(0,2)),tr);
      return {index:first.index,trace};
    }
    default:return null;
  }
}

export function overlayTable(data,key,curves){
  const headers=['member','frame','reference_frame',data.labels[2],data.metrics.find(m=>m[0]===key)[4]];
  const lines=[headers.join('\t')];
  for(const c of curves)for(let i=0;i<c.refs.length;i++)
    lines.push([c.member+1,c.refs[i]+1,['delta','drift'].includes(key)?c.reference+1:'NA',c.x[i],c.y[i]].join('\t'));
  return lines.join('\n')+'\n';
}
