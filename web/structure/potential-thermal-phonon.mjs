// Finite-temperature vibrations. Packet processing uses the selected
// observations and their original model metadata, never a display copy
// of the last frame. Text imports only use a single-point anchor.
import {phononTriples,uniqueAtomRows} from './potential-phonon-input.mjs';
import {calculatorFrame} from './energy-calculator.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {resultPrediction,resultDigest} from './potential-results.mjs';
import {baseSettings,freeFrame,requireBulk,number,choice,fail,study,checkBudget} from './potential-study.mjs';
import {catalogue} from './potential-thermal-phonon-catalogue.mjs';
import {spectralGrid,vdos,currents,modePower,recordFit,hMeV,sum} from './potential-thermal-phonon-spectra.mjs';
import {harmonic,eigenHessian,compactModel,displacements,effective,sigma} from './potential-thermal-phonon-harmonic.mjs';
import {tdep,tdepFit,numeric} from './potential-thermal-phonon-tdep.mjs';
import {selfConsistent,modeScattering} from './potential-thermal-phonon-variational.mjs';
import {phononAt} from './harmonic-native.mjs';

export {catalogue,warningText} from './potential-thermal-phonon-catalogue.mjs';
const spectra=mode=>['vacf','dynamicStructure','modePower'].includes(mode);
const close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b));
const vec=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1e12);
const tooLarge=()=>fail('超过本机振动计算限额。请减少位点、帧、波矢或抽样数。','Local vibration limit exceeded. Reduce sites, frames, q points or samples.');
function fields(spec,v){
  const out={};
  for(const field of spec.fields){
    if(field.when&&!field.when(out))continue;
    const {key,value,options,label,min,max,step}=field,x=v[key]??value;
    if(options)choice(x,options.map(a=>a[0]));
    else if(typeof value==='number')number(x,min,max,...label,step===1);
    else if(typeof x!==typeof value||typeof x==='string'&&(x.length>2048||/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>\\/:]/.test(x)))
      fail('请核对设置。','Check your settings.');
    out[key]=typeof x==='string'?x.replace(/\r\n?/g,'\n').trim():x;
  }
  return out;
}
function triples(text,min,max,integer=false){
  return phononTriples(text,min,max,integer)??
    fail('请按每行三个数填写波矢或重复数。','Enter three components per line for vectors or repeats.');
}
function parseControls(f,s){
  const n=f.atoms.length,d=3*n;
  const out={};
  if(s.branch>d)fail('模态编号超过晶胞的总自由度。','Mode exceeds the cell dimension.');
  if(s.mode==='vacf'){
    const ids=uniqueAtomRows(s.selection,n);
    if(!ids)
      fail('请填写不重复的有效原子行号。','Enter unique valid atom numbers.');
    if(!f.atoms.some(({element},i)=>(!s.element||s.element===element)&&(!ids.length||ids.includes(i+1))))
      fail('元素和原子选择没有交集。','Element and atom selection have no intersection.');
    out.sites=ids;
  }
  if(s.mode==='dynamicStructure'){
    const qPoints=triples(s.hkl,1,48,true);
    if(qPoints.some(v=>v.every(x=>x===0))||new Set(qPoints.map(v=>v.join(','))).size!==qPoints.length)
      fail('请填写互异的非零波矢。','Use distinct nonzero wave vectors.');
    if(!!s.pairA!==!!s.pairB||[s.pairA,s.pairB].some(x=>x&&!f.atoms.some(a=>a.element===x)))
      fail('请从当前体系选择一对元素，或两格都留空。','Choose both elements from the sample or leave both blank.');
    out.qPoints=qPoints;
  }
  if(s.repeatGrid!=null){
    const [r]=triples(s.repeatGrid,1,1,true);
    if(r.some(x=>x<1||x>40)||n%(r[0]*r[1]*r[2])!==0)
      fail('三轴重复数须与原子数和参考位点相符。','Repeats must match the site count and reference lattice.');
    out.repeats=r;
  }
  if(s.targetQ!=null)out.qTarget=triples(s.targetQ,1,1)[0];
  if(s.nodes!=null){
    out.qNodes=triples(s.nodes,2,32);
    if(out.qNodes.some((p,i)=>i>0&&p.every((x,k)=>close(x,out.qNodes[i-1][k]))))
      fail('相邻路径节点不能重合。','Adjacent nodes must differ.');
    const dim=d/(out.repeats?.reduce((x,y)=>x*y,1)??1);
    if(((out.qNodes.length-1)*s.intervals+1)*dim**3>1.8e8)tooLarge();
  }
  return out;
}
function packetSelection(packet,s){
  const segment=packet?.segments?.[s.segment-1];
  if(!segment||!Array.isArray(packet.rows)||!packet.initial||!packet.models?.some(m=>m.id===segment.modelId))
    fail('请选择含有效轨迹段的统一结果。','Select a results packet with a valid trajectory segment.');
  const begin=segment.start+s.skip,end=s.take?begin+s.take:segment.start+segment.count;
  if(end>segment.start+segment.count||end>packet.rows.length||end-begin<8)
    fail('请在同一轨迹段中选择至少 8 个连续观测。','Select at least eight consecutive observations in one segment.');
  return {segment,rows:packet.rows.slice(begin,end),begin};
}
function validateBlock(packet,s,f){
  const {segment,rows,begin}=packetSelection(packet,s);
  const dt=rows[1].timeFs-rows[0].timeFs,stride=rows[1].step-rows[0].step;
  const sampled=spectra(s.mode),n=f.atoms.length;
  const bad=()=>fail('轨迹须来自同一模型与定容参考结构，原子顺序固定，时间和步号等间隔。请排除缺帧、变胞或非动力学记录。',
    'Use a fixed-cell trajectory with matching model, ordered sites and equal time and step spacing. Check gaps, cell changes and non-MD rows.');
  if(!(dt>=1e-6&&dt<1e7&&Number.isSafeInteger(stride)&&stride>0))bad();
  let nve=true,target=null;
  for(const [i,r] of rows.entries()){
    const frame=r.frame;
    if(r.modelId!==s.model||r.segment!==segment.segment||!frame?.pbc?.every(Boolean)||frame.atoms.length!==n||
        !frame.cell?.every((v,j)=>vec(v)&&v.every((x,k)=>close(x,f.cell[j][k])))||
        !Number.isFinite(r.timeFs)||!Number.isFinite(r.temperature)||r.temperature<0||
        i&&(!close(r.timeFs-rows[i-1].timeFs,dt)||r.step-rows[i-1].step!==stride)||
        r.forces?.length!==n||!r.forces.every(vec))bad();
    if(frame.atoms.some((a,j)=>a.element!==f.atoms[j].element||String(a.id)!==String(f.atoms[j].id)||
        !vec(a.position)||sampled&&!vec(a.velocity)))bad();
    const mode=packet.settings?.stages?.[r.stage-1]?.mode??packet.settings?.ensemble??packet.settings?.mode;
    nve&&=mode==='nve';
    if(r.targetTemperature!=null){
      if(!sampled&&target!=null&&!close(target,r.targetTemperature))
        fail('温度拟合要求单一目标温度，请排除升降温段。','Select a single target temperature and exclude ramps.');
      target=r.targetTemperature;
    }
  }
  if(rows.length*n>110000||rows.length>16000)tooLarge();
  return {rows,dt,stride,begin,nve};
}
function work(n,s,spec){
  const d=3*n-3;
  if(spec.extra==='packet'&&!spec.requiresModel(s))return 1;
  let count=1;
  if(spec.extra!=='data'){
    count+=6*n;
    if(s.mode==='selfConsistent')count+=s.approach==='scph'?2*d*(d+2):s.iterations*2*s.pairs;
    if(s.mode==='modeScattering')count+=4*d+2;
    checkBudget(n,1,count);
  }
  return count;
}
export function settings(frame,v,extra={}){
  const mode=choice(v?.task,Object.keys(catalogue)),spec=catalogue[mode];
  const opts=fields(spec,v),packet=spec.extra==='packet'?extra?.packet:null;
  if(spec.extra==='packet')packetSelection(packet,opts);
  const raw=packet?.initial??frame,f=calculatorFrame(raw),n=f.atoms.length;
  if(mode!=='dhoFit')requireBulk(f);
  if(!spec.extra||spec.requiresModel?.(opts))freeFrame(raw);
  if(!['vacf','dynamicStructure','dhoFit'].includes(mode)&&n>64)tooLarge();
  if(spec.requiresModel?.(opts)&&n>64)tooLarge();
  if((!spec.extra||['modePower','anharmonicity','effectivePhonons','tdepFit'].includes(mode))&&n<2)
    fail('请提供至少两个周期位点。','Use at least two periodic sites.');
  if(f.atoms.some(a=>!atomicWeight.has(a.element)))
    fail('缺少标准原子量。','Missing standard atomic weight.');
  const model=packet?packet.segments[opts.segment-1].modelId:v.model;
  const s=packet&&!spec.requiresModel(opts)?{mode,model}:baseSettings(raw,{task:mode,model,
    charge:packet?0:v.charge,multiplicity:packet?1:v.multiplicity});
  Object.assign(s,opts);
  const controls=parseControls(f,s);
  if(packet){
    const {rows}=validateBlock(packet,s,f);
    if(controls.qPoints&&controls.qPoints.length*(2**Math.ceil(Math.log2(rows.length*2-1))/2+1)>48000)tooLarge();
    s.payload=packet;
  }
  if(spec.extra==='data'){
    if(typeof extra?.data!=='string'||!extra.data.trim()||extra.data.length>32*1024*1024||
      new TextEncoder().encode(extra.data).length>32*1024*1024)
      fail('请选择有效的 UTF-8 文本，最大 32 MiB。','Choose a UTF-8 text file up to 32 MiB.');
    s.payload=extra.data;
  }
  if(s.statistics==='classical'&&s.temperature===0)
    fail('经典统计要求正温度。','Classical sampling requires positive temperature.');
  work(n,s,spec);
  return s;
}
function fitText(ctx,text){
  const {s,api,warnings}=ctx,x=[],y=[];
  const unit={THz:1,meV:hMeV,radps:2*Math.PI}[s.axisUnit];
  const bad=()=>fail('请提供两列非负数，横轴递增。所选窗口需有 8 至 5000 个谱点。',
    'Use two nonnegative columns with an increasing horizontal axis and 8 to 5000 points in the fit window.');
  let last=-1,resolution=s.resolution/unit;
  if(text.length>8e6)tooLarge();
  for(const line of text.split(/\r?\n/)){
    const data=line.split('#')[0].trim();
    if(!data)continue;
    const tokens=data.split(/\s*,\s*|\s+/);
    if(tokens.length!==2||tokens.some(t=>!t))bad();
    let a,b;
    try{[a,b]=tokens.map(numeric);}catch{bad();}
    if(!(a>last&&a>=0&&b>=0))bad();
    last=a;
    if(a<s.low||s.high&&a>s.high)continue;
    if(x.length)resolution=Math.max(resolution,a/unit-x.at(-1));
    x.push(a/unit);y.push(b);
    if(x.length>5000)bad();
  }
  if(x.length<8||!(resolution>0)||Math.max(...y)===0)bad();
  api.table('fit_range',['bins','lower_THz','upper_THz','resolution_THz']).push([x.length,x[0],x.at(-1),resolution]);
  recordFit(api,warnings,x,y,s.observable,resolution,null);
}

function blockInfo(ctx,block){
  const {api,s,rows,warnings,f}=ctx,{dt,stride,nve,begin}=block;
  const mean=a=>sum(a)/a.length;
  const T=rows.map(r=>r.temperature),mid=Math.floor(rows.length/2),avg=mean(T),lo=mean(T.slice(0,mid)),hi=mean(T.slice(mid));
  if(Math.abs(lo-hi)>.2*avg)warnings.add('phonon_drift');
  api.table('phonon_block',['first_input_frame','last_input_frame','count','step_stride','dt_fs','duration_fs',
    'mean_K','first_half_K','last_half_K','volume_A3'])
    .push([begin,begin+rows.length-1,rows.length,stride,dt,dt*(rows.length-1),avg,lo,hi,rows[0].volume]);
  const t=api.table('reference_sites',['atom','mass_u','x_A','y_A','z_A']);
  f.atoms.forEach((a,i)=>t.push([i+1,ctx.masses[i],...a.position]));
  if(!spectra(s.mode))return;
  if(!nve)warnings.add('phonon_bath');
  if(dt*rows.length<1000)warnings.add('phonon_short');
  ctx.grid=spectralGrid(rows.length,dt,s.window);
  api.table('spectral_resolution',['period_fs','physical_spacing_THz','padded_spacing_THz','nyquist_THz'])
    .push([dt*rows.length,ctx.grid.resolution,ctx.grid.df,500/dt]);
}
async function analyze(ctx){
  const {s,api,packet,masses,f,warnings}=ctx,block=validateBlock(packet,s,f);
  const {rows,begin}=block;
  ctx.rows=rows;
  blockInfo(ctx,block);
  if(s.mode==='vacf')vdos(ctx);
  if(s.mode==='dynamicStructure'){
    currents(ctx);
    if(s.overlay){
      const {modes}=await harmonic(ctx);
      const model=compactModel(ctx,eigenHessian(modes,masses));
      const table=api.table('current_reference',['q_index','qx','qy','qz','mode','frequency_THz']);
      s.qPoints.forEach((p,i)=>{
        const q=p.map((x,k)=>x/s.repeats[k]);
        phononAt(model,q,{vectors:false}).modes.forEach((m,j)=>table.push([i+1,...q,j+1,m.frequency]));
      });
    }
  }
  if(['modePower','anharmonicity','effectivePhonons'].includes(s.mode)){
    const samples=displacements(ctx);
    if(samples){
      if(s.mode==='effectivePhonons')effective(ctx,samples);
      else{
        const {modes}=await harmonic(ctx);
        if(s.mode==='anharmonicity')sigma(ctx,samples,modes);
        else modePower(ctx,modes);
      }
    }
  }
  const series=rows.map((r,i)=>resultPrediction(packet,begin+i));
  api.segment(series,rows.map((r,i)=>i?r:{...r,warnings:[...r.warnings,...warnings]}));
}

export async function run(frame,input,options={}){
  const spec=catalogue[choice(input?.mode,Object.keys(catalogue))];
  const extra=spec.extra?{[spec.extra]:input.payload}:{};
  const {payload,...clean}=settings(frame,{...input,task:input.mode},extra);
  const packet=extra.packet,f=calculatorFrame(packet?.initial??frame);
  if(packet)clean.packetId=packet.id;
  if(extra.data)clean.dataDigest=await resultDigest(new TextEncoder().encode(payload));
  const api=study(clean,options,work(f.atoms.length,clean,spec));
  const s={...clean,...parseControls(f,clean)},warnings=new Set(),signal=options.signal;
  const ctx={s,api,f,packet,warnings,signal,masses:f.atoms.map(a=>atomicWeight.get(a.element))};
  signal?.throwIfAborted();
  try{
    if(packet)await analyze(ctx);
    else{
      let anchor;
      if(spec.extra==='data'){
        if(s.mode==='dhoFit')fitText(ctx,payload);
        else if(s.mode==='tdepFit')tdepFit(ctx,payload);
        else tdep(ctx,payload);
        signal?.throwIfAborted();
        anchor=await api.predict(f);
      }else anchor=await (s.mode==='selfConsistent'?selfConsistent(ctx):modeScattering(ctx));
      api.segment([anchor],[{step:0,warnings:[...warnings]}]);
    }
  }catch(e){
    if(e.problem)fail('无法构造晶格映射，请核对参考位点、重复数和晶胞。','Cannot map the lattice. Check sites, repeats and cell.');
    if(e instanceof RangeError)fail('声子矩阵求解失败，请检查输入与矩阵大小。','Phonon matrix solve failed. Check input and matrix size.');
    throw e;
  }
  signal?.throwIfAborted();
  return api.finish();
}
