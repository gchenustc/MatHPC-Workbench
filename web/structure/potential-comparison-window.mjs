// Compare saved measurements within a stage. A shared time is not a shared
// geometry. In particular, the overlay's per-model energy zero must survive
// narrowing the window, and the row at step zero is not an MD sample.
import {dynamicsSections,hasDynamicsSeries} from './potential-md-study.mjs';
import {sameConditions,sameGeometry} from './potential-comparison.mjs';

const finite=Number.isFinite;
const missing='NA';

export function comparisonWindows(batch,data,key,curves,tr){
  if(data.fixed||data.axis!=='timeFs')return [];
  const {segment}=data,metric=data.metrics.find(m=>m[0]===key);
  const selected=new Map(),stages=new Map();
  const invalid=()=>{throw Error(tr('多势曲线与原始运行段不一致。请核对模型、步号和起始条件。',
    'The curves and original runs disagree. Check models, steps and initial conditions.'));};
  if(data.startMismatch)invalid();
  if(!curves?.length)return [];
  if(!metric)invalid();
  for(const curve of curves){
    const {member,reference,refs,x,y}=curve;
    const packet=batch.entries[member]?.packet;
    if(!packet||!hasDynamicsSeries(packet,segment))return [];
    const seg=packet.segments[segment],model=batch.group.models[member];
    if(!seg||seg.start!==reference||model.id!==seg.modelId||batch.entries[member].state!=='done'||
        packet.settings.mode!==batch.group.mode||refs.length!==y.length||y.length!==x.length)invalid();
    let item=selected.get(member);
    if(!item){
      item={member,packet,model,seg,values:new Map()};
      selected.set(member,item);
    }
    for(let j=0;j<refs.length;j++){
      const index=refs[j],r=packet.rows[index];
      if(!r||index<seg.start||index>=seg.start+seg.count||r.timeFs!==x[j]||
          !finite(y[j])||item.values.has(index))invalid();
      item.values.set(index,y[j]);
    }
  }
  if(selected.size<2)return [];
  let origin,commonSeed;
  for(const {member,packet,model,seg,values} of selected.values()){
    const s=packet.settings,first=packet.rows[seg.start];
    const seed=s.mode==='seedReplicas'?s.seedList?.[segment]:s.seed;
    if(s.mode==='seedReplicas'&&!Number.isSafeInteger(seed))invalid();
    if(origin&&(origin.step!==first.step||origin.timeFs!==first.timeFs||!sameGeometry(origin.frame,first.frame)||
        !sameConditions(origin,first)||commonSeed!==seed))invalid();
    origin=first;commonSeed=seed;
    for(const part of dynamicsSections(packet,seg,tr)){
      const {stage,title,production,driven}=part;
      let range=stages.get(stage);
      if(!range){
        range={stage,title,production,driven,segment,mode:s.mode,unit:metric[3],quantity:metric[4],
          label:tr(metric[1],metric[2]),members:[],start:-Infinity,stop:Infinity};
        stages.set(stage,range);
      }
      if(title!==range.title||production!==range.production)invalid();
      range.driven||=driven;
      const points=[];
      for(const r of part.rows){
        if(!sameConditions(first,r))invalid();
        const value=values.get(r.index);
        if(finite(value))points.push({value,t:r.timeFs,step:r.step,index:r.index});
      }
      if(!points.length)continue;
      range.start=Math.max(range.start,points[0].t);
      range.stop=Math.min(range.stop,points.at(-1).t);
      range.members.push({member,model,seed,points,rows:part.rows,
        reference:key==='delta'||key==='drift'?seg.start:null});
    }
  }
  // Never drop an otherwise displayed model just to create a shared interval.
  const ranges=[...stages.values()].sort((a,b)=>a.stage-b.stage);
  for(const r of ranges)r.available=r.members.length===selected.size&&r.start<=r.stop;
  return ranges;
}

function summarize(member,points,available,slots){
  let mean=0,m2=0,n=0,min=points[0],max=min;
  for(const p of points){
    const delta=p.value-mean;
    mean+=delta/++n;
    m2+=delta*(p.value-mean);
    if(p.value<min.value)min=p;
    if(p.value>max.value)max=p;
  }
  const sd=n>1?Math.sqrt(Math.max(0,m2)/(n-1)):null;
  const {rows,points:all,...identity}=member;
  return {...identity,points,n,available,missing:slots-available,mean,sd,min,max,first:points[0],last:points.at(-1)};
}

export function summarizeWindow(range,{from=range?.start,to=range?.stop,paired=true}={},tr){
  if(!range?.available)throw Error(tr('此阶段没有覆盖所有已绘模型的共同时间范围。','This stage has no time span shared by all plotted models.'));
  if(!finite(from)||!finite(to)||from>to||from<range.start||to>range.stop)
    throw Error(tr('请在共同时间范围内填写起止时刻，起点不能晚于终点。',
      'Enter times within the shared span, with the start no later than the end.'));
  const inside=t=>t>=from&&t<=to;
  const lists=range.members.map(m=>m.points.filter(p=>inside(p.t)));
  if(lists.some(list=>!list.length))throw Error(tr('有模型在此范围内没有实测值，请扩大时间范围。',
    'A model has no measurements in this window. Widen the time range.'));
  // Each stage is already validated as strictly increasing. Require the same
  // stored step AND stored time, never resampling or pairing nearest neighbors.
  const common=new Map(lists[0].map(p=>[p.step,p.t]));
  for(let i=1;i<lists.length;i++){
    const times=new Map(lists[i].map(p=>[p.step,p.t]));
    for(const [step,t] of common)if(times.get(step)!==t)common.delete(step);
  }
  if(paired&&!common.size)throw Error(tr('没有步号和时刻都相同的实测点。可改选「各自采样」。',
    'No steps match at exactly the same time. Choose “All saved points”.'));
  const rows=range.members.map((m,i)=>{
    const points=paired?lists[i].filter(p=>common.has(p.step)):lists[i];
    const slots=m.rows.reduce((n,r)=>n+Number(inside(r.timeFs)),0);
    return summarize(m,points,lists[i].length,slots);
  });
  if(rows.some(r=>!finite(r.mean)||r.n>1&&!finite(r.sd)))
    throw Error(tr('数值超出统计范围，请核对原始数据。','Values exceed the numerical range. Check the original data.'));
  return {range,from,to,paired,rows,common:common.size,identical:lists.every(list=>list.length===common.size)};
}

const clean=value=>{
  if(value==null)return missing;
  if(typeof value==='number')return String(value);
  const text=String(value).replace(/[\t\r\n]/g,' ');
  return /^\s*[=+@-]/.test(text)?"'"+text:text;
};

export function windowTable(summary,samples=false){
  const {range:r,from,to,paired,rows,common}=summary;
  const headers=['member','model_id','model_version','model_sha256','task','segment','seed','stage','driven',
    'quantity','unit','reference_frame','from_fs','to_fs','sampling','common','available','missing','used'];
  const location=(name='')=>[name+'frame',name+'step',name+'time_fs'];
  const at=p=>[p.index+1,p.step,p.t];
  headers.push(...samples?[...location(),'value']:['mean','sample_sd',...location('first_'),...location('last_'),
    'min',...location('min_'),'max',...location('max_')]);
  const lines=[headers.join('\t')];
  for(const m of rows){
    const base=[m.member+1,m.model.id,m.model.version,m.model.sha256,r.mode,r.segment+1,m.seed,r.stage,+r.driven,
      r.quantity,r.unit,m.reference==null?null:m.reference+1,from,to,paired?'exact_step_and_time':'all_saved',
      common,m.available,m.missing,m.n].map(clean).join('\t');
    const line=values=>lines.push(base+'\t'+values.map(clean).join('\t'));
    if(samples)for(const p of m.points)line([...at(p),p.value]);
    else line([m.mean,m.sd,...at(m.first),...at(m.last),m.min.value,...at(m.min),m.max.value,...at(m.max)]);
  }
  return lines.join('\n')+'\n';
}
