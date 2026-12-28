import {calculatorFrame,checkModel,potentials} from './energy-calculator.mjs';
import {baseSettings,choice,fail,freeFrame,number,requireBulk,study} from './potential-study.mjs';
import {catalogue} from './potential-finite-t-fields.mjs';
import {list,runner,sameSites} from './potential-finite-t-common.mjs';
import {prepareAlloy,prepareDefect,alloy,defects} from './potential-finite-t-alloy.mjs';
import {grid,elastic} from './potential-finite-t-thermal.mjs';
import {prepareOrder,order} from './potential-finite-t-order.mjs';
import {slab,coexist} from './potential-finite-t-coexist.mjs';
import {anchor,phases} from './potential-finite-t-free.mjs';
export {catalogue};

function controls(v){
  if(typeof v.task!=='string'||!Object.hasOwn(catalogue,v.task))fail('请选择计算方法。','Select a valid task.');
  const fields=catalogue[v.task].fields,all=Object.fromEntries(fields.map(f=>[f.key,v[f.key]??f.value])),out={};
  for(const f of fields){
    if(f.when&&!f.when(all))continue;
    let x=all[f.key];
    if(typeof x==='string')x=x.replaceAll('\r\n','\n');
    if(f.options)choice(x,f.options.map(a=>a[0]));
    else if(typeof f.value==='number')number(x,f.min,f.max,...f.label,f.step===1);
    else if(typeof x!==typeof f.value||typeof x==='string'&&(x.length>2048||/[\u0000-\u0008\u000b-\u001f<>\\/:]/.test(x)))
      fail('请检查输入字段。','Check the input fields.');
    out[f.key]=x;
  }
  return out;
}
function axis(x,lo,hi){
  const a=list(x,lo,hi,24);
  if(a.some((t,i)=>i&&t<=a[i-1]))fail('序列须由小到大。','Enter values in increasing order.');
  return a;
}
function replay(f,s,p){
  if(!Array.isArray(p?.rows)||p.rows.length<2||p.models?.length!==1||p.models[0].id!==s.model||
    p.models[0].sha256!==potentials[s.model].digest||!p.segments?.some(a=>a.count>=2)||
    p.rows.some(a=>!a.frame?.pbc?.every(Boolean)||!sameSites(f,a.frame)||!Number.isFinite(a.timeFs)))
    fail('请载入同一模型、周期晶胞和位点顺序的动力学结果。','Load an MD packet with matching model, periodicity and ordered sites.');
  s.payload={packet:p};s.previousId=p.id;
  prepareOrder(p.rows[0].frame,s);
}
function budget(s,n){
  const nt=s.T?.length??1,np=s.P?.length??1,m=nt*np,k=s.steps??0,w=s.windows??0;
  const saves=1+Math.ceil(k/(s.every??1));
  const runs=s.muValues?.length??1,scans=runs*(runs>1&&s.reverse?2:1);
  const branches=1+(s.changes?.length??0)*(s.count??0)*((s.count??0)-1)/2;
  const [work,frames]=({
    alloySwap:[1+k*(1+(s.mdSteps?s.mdSteps+1:0)),saves],
    alloySemi:[1+k*scans,saves*scans],
    defectSearch:[branches*(1+k),branches*2],
    thermalGrid:[m*(1+2*k),m],
    thermalElastic:[m*((3+12*(s.amplitudes?.length??0))*(k+1)+12*Math.ceil(k/(s.bornEvery??1))),
      m*(2+12*(s.amplitudes?.length??0))],
    thermalOrder:[2*nt*(1+2*k),2*nt*saves],
    thermalReplay:[0,s.payload?.packet?.rows.length],
    thermalAnchor:[2*w*(k+1),2*w],
    thermalPhase:[2*m*(1+2*k)+4*w*(k+1),2*m+4*w],
    thermalCoexist:[2+s.prepare+k,2+saves]
  })[s.mode];
  if(work*n>2e7||frames*(720*n+6000)>5e7||n*frames>62000||scans*k>100000||
    s.mode==='thermalGrid'&&m*Math.floor(k/s.block)>80000||
    s.mode==='thermalCoexist'&&frames*s.slices>120000||
    s.mode.startsWith('alloy')&&s.selection.length**2*k*scans>1.5e8)
    fail('本机计算或记录预算不足。请缩小体系、步数或窗口数，或增大存帧间隔。','Reduce size, steps or windows, or increase the save interval.');
  return Math.max(1,work);
}
export function settings(frame,v,extra={}){
  const c=controls(v),f=calculatorFrame(frame);
  const s={...baseSettings(f,v),...c},n=f.atoms.length;
  freeFrame(frame);requireBulk(f);
  if(n<2||n>1024||n*(s.repeat??1)>2048)
    fail('请使用 2 到 1024 个原子，扩胞后不超过 2048 个。','Use 2–1024 atoms and at most 2048 after replication.');
  if(s.burn>=s.steps)fail('舍弃初段后至少要有一个样本。','Keep at least one sample after equilibration.');
  if(s.windows&&!(s.windows%2))fail('积分窗数须为奇数。','Use an odd number of integration windows.');
  if(s.temperatures!=null)s.T=axis(s.temperatures,1,5000);
  if(s.pressures!=null)s.P=axis(s.pressures,-1000,1000);
  if(s.mode==='thermalGrid'){
    if(s.ensemble==='nvt')s.P=[null];
    if(s.harmonic?.trim()){
      s.spectrum=list(s.harmonic,1e-9,1e4,3*n-3,false);
      if(s.spectrum.length!==3*n-3)fail('请给出 3N−3 个正频率。','Supply 3N−3 positive frequencies.');
    }
  }
  if(s.mode==='thermalElastic')s.amplitudes=list(s.strains,.001,3,4).map(x=>x/100);
  if(s.mode==='thermalReplay')replay(f,s,extra.packet);
  if(s.mode==='thermalOrder'){
    if(s.T.length<2)fail('请给出至少两个温度。','Provide two or more temperatures.');
    prepareOrder(f,s);
  }
  if(s.mode==='thermalPhase'){
    const ids=f=>f.atoms.map(a=>a.element).sort().join(',');
    if(!Array.isArray(extra.frames)||extra.frames.length!==2)
      fail('请选择两相结构。','Provide two phase structures.');
    const frames=extra.frames.map(x=>{
      freeFrame(x);
      const q=calculatorFrame(x);requireBulk(q);checkModel(q,s.model,s);return q;
    });
    if(ids(frames[0])!==ids(frames[1])||frames[0].atoms.length!==n)
      fail('两相要求相同的组成和原子数。','The phases need matching composition and atom counts.');
    s.payload={frames};
  }
  if(s.mode==='thermalCoexist')checkModel(slab(f,s).long,s.model,s);
  if(s.mode.startsWith('alloy'))prepareAlloy(f,s);
  if(s.mode==='defectSearch')prepareDefect(f,s);
  budget(s,n*(s.repeat??1));
  return s;
}
export async function run(frame,settings,options={}){
  const {payload,...s}=settings;
  const f=calculatorFrame(frame),work=budget(settings,f.atoms.length*(s.repeat??1));
  const api=study(s,options,work),warnings=new Set(),ctx=runner(api,s,options,x=>warnings.add(x));
  const execute={alloySwap:alloy,alloySemi:alloy,thermalElastic:elastic,thermalGrid:grid,
    thermalAnchor:anchor,thermalCoexist:coexist,thermalOrder:order,thermalReplay:order,
    defectSearch:ctx=>defects(ctx,payload),thermalPhase:ctx=>phases(ctx,payload.frames)};
  await execute[s.mode](ctx,f,payload?.packet);
  for(const x of api.run.summaries){
    const p=x.points[0];
    p.warnings=[...new Set([...(p.warnings??[]),...warnings])];
  }
  return api.finish();
}
