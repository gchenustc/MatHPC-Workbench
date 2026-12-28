import {calculatorFrame} from './energy-calculator.mjs';
import {matchesEnsembleTimeline} from './potential-ensemble-settings.mjs';
import {choice,fail,number,requireBulk,study} from './potential-study.mjs';
import {cross,dot} from './periodic-distance.mjs';
export const A=[0,1,2],axes=['x','y','z'],components=['xx','yy','zz','yz','xz','xy'];
export const kb=8.617333262145e-5,e=1.602176634e-19;
export const sum=a=>a.reduce((x,y)=>x+y,0),avg=a=>sum(a)/a.length;
export const variance=a=>{const u=avg(a);return sum(a.map(x=>(x-u)**2))/(a.length-1);};
export const se=a=>a.length<2?null:Math.sqrt(variance(a)/a.length);
export const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const det=c=>dot(c[0],cross(c[1],c[2]));
export const times=(n,f)=>Array.from({length:n},(_,i)=>f(i));
export const mul=(v,c)=>v.map(x=>x*c);
export const zero=()=>[0,0,0];
export const zero6=()=>[0,0,0,0,0,0];
export const voigt=([x,y,z],[a,b,c])=>[x*a,y*b,z*c,(y*c+z*b)/2,(x*c+z*a)/2,(x*b+y*a)/2];
export function ensure(ok,zh='数据格式或单位不符，请按示例检查。',en='Invalid data or units. Check the example.'){
  if(!ok)fail(zh,en);
}
export function budget(ok){
  ensure(ok,'计算量或结果过大，请缩短区间、减少原子数或采样点。','Large calculation or result. Shorten the interval, reduce atoms or sample fewer points.');
}
export function check(options){
  if(options.signal?.aborted)throw new DOMException('Cancelled','AbortError');
}
export function line(x,y){
  const u=avg(x),v=avg(y);
  let xx=0,xy=0,yy=0;
  x.forEach((t,i)=>{xx+=(t-u)**2;xy+=(t-u)*(y[i]-v);yy+=(y[i]-v)**2;});
  const slope=xx?xy/xx:0;
  return {slope,intercept:v-slope*u,r2:xx&&yy?xy*xy/(xx*yy):0};
}
export const field=(key,zh,en,value,min,max,extra={})=>({key,label:[zh,en],value,min,max,...extra});
export const opt=(key,zh,en,options,extra={})=>({key,label:[zh,en],value:options[0][0],options,...extra});
export const int=(key,zh,en,value,min,max,extra={})=>field(key,zh,en,value,min,max,{step:1,...extra});
export const text=(key,zh,en,value='',extra={})=>({key,label:[zh,en],value,...extra});
export const spec=(zh,en,cnHint,enHint,fields,extra='packet')=>({group:'transport',extra,title:[zh,en],hint:[cnHint,enHint],fields});
export function controls(c,v){
  const s={mode:v.task};
  for(const f of c.fields){
    if(f.when&&!f.when(s))continue;
    const x=v[f.key]??f.value;
    if(f.options)choice(x,f.options.map(row=>row[0]));
    else if(typeof f.value==='number')number(x,f.min,f.max,...f.label,f.step===1);
    else if(typeof f.value==='boolean')choice(x,[true,false]);
    else ensure(typeof x==='string'&&x.length<=1900&&!/[<>\\/:]/.test(x));
    s[f.key]=typeof x==='string'?x.trim():x;
  }
  return s;
}
export const frameFields=[
  int('segment','结果段号（从 1 起）','Result segment (from 1)',1,1,30000,{more:true}),
  int('stride','每隔几帧分析','Analyze every N frames',1,1,30000,{more:true})];

// Reuse only observations from one segment. Retain real force predictions
// and the model identity. The offline reader has no need for the weights.
export function history(v,s,packet,timed=false){
  const seg=packet?.segments?.[s.segment-1];
  ensure(seg&&Array.isArray(packet.rows),'请打开结果包并选择有效的结果段。','Open a result and select an available segment.');
  let rows=packet.rows.slice(seg.start,seg.start+seg.count);
  const model=packet.models?.find(m=>m.id===seg.modelId);
  ensure(model&&rows.length&&rows.every(r=>r.modelId===model.id&&r.segment===s.segment-1));
  if(timed){
    const original=packet.settings.mode;
    ensure(original==='ensembleRun'?['nvt','nve'].includes(packet.settings.ensemble):['nve','nvt'].includes(original),
      '仅接受内置定胞 NVE 或 NVT 展开轨迹。','Select a built-in unwrapped, fixed-cell NVE or NVT trajectory.');
    if(original==='ensembleRun'){
      // A resumed trajectory repeats the checkpoint, even mid-production.
      // Skip it before applying the user's discard count and sampling stride.
      const resume=packet.settings.start==='resume';
      if(resume)ensure(matchesEnsembleTimeline(packet),
        '续算起点或时间轴与断点不符，请打开原始结果包。','Restart frame or timeline mismatch. Open the original ensemble result.');
      rows=rows.filter((r,i)=>r.stage===2&&(!resume||i>0));
    }
    rows=rows.slice(s.discard??0);
  }
  const beforeStride=rows;
  rows=rows.filter((_,i)=>!(i%s.stride));
  ensure(rows.length>= (timed?4:1),'可用帧不足，请检查平衡段和采样间隔。','Too few frames. Check equilibration and stride.');
  const f=calculatorFrame(rows[0].frame),n=f.atoms.length;
  for(const r of rows){
    const g=calculatorFrame(r.frame);
    ensure(g.atoms.length===n&&g.atoms.every((a,i)=>String(a.id)===String(f.atoms[i].id)&&a.element===f.atoms[i].element),
      '原子 ID、元素或顺序改变。','Atom ID, species or order changed.');
    if(timed)ensure(Number.isFinite(r.timeFs)&&JSON.stringify(g.cell)===JSON.stringify(f.cell)&&
      JSON.stringify(g.pbc)===JSON.stringify(f.pbc)&&JSON.stringify(g.origin)===JSON.stringify(f.origin),
      '需固定晶胞、原点与物理时间。','Use fixed cell, origin and physical sampling times.');
  }
  if(timed){
    requireBulk(f);
    s.intervalFs=rows[1].timeFs-rows[0].timeFs;
    // A non-stride final frame is allowed in saved MD, not in correlation sums.
    const uniform=(r,i)=>Math.abs(r.timeFs-rows[0].timeFs-s.intervalFs*i)<1e-7*Math.max(1,s.intervalFs);
    if(!uniform(rows.at(-1),rows.length-1)&&rows.at(-1).timeFs>rows.at(-2).timeFs&&
      rows.at(-1).timeFs-rows.at(-2).timeFs<s.intervalFs){rows.pop();s.trimmedLast=true;}
    ensure(rows.length>=4&&s.intervalFs>0&&rows.every(uniform),'请选等时间间隔的生产段。','Choose uniformly spaced production samples.');
    // Include changes between samples, but not the discarded prefix,
    // a trimmed tail or the warm-up and checkpoint of a resumed run.
    const end=(rows.length-1)*s.stride,first=rows[0],cfg=packet.settings;
    if((cfg.mode==='nvt'&&cfg.endTemperature!==undefined&&cfg.endTemperature!==cfg.temperature)||
        beforeStride.some((r,i)=>i<=end&&(r.targetTemperature!==first.targetTemperature||
          r.targetPressure!==first.targetPressure)))s.driven=true;
  }
  budget(rows.length*(n*970+3800)<=38*1024**2);
  return {...s,model:model.id,originalMode:packet.settings.mode,payload:{rows,model}};
}

export function fromHistory(s,options){
  check(options);
  const {payload:{model,rows},...cfg}=s;
  const api=study(cfg,options);
  const series=rows.map(r=>({...r,model:model.name,modelTag:model.tag,modelVersion:model.version,modelDigest:model.sha256}));
  api.segment(series,rows);
  return {...api,rows,f:rows[0].frame};
}
