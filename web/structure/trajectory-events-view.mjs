import {eventLabel,trajectoryEvents,trajectoryEventDat,trajectorySegments,nearestEventRow,eventStructureRows} from './trajectory-events.mjs';
import {researchUI} from './research-ui.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {bindCp2kBrush} from './cp2k-analysis-state.mjs';

export function mountTrajectoryEvents({doc,el,button,field,input,choices,help,frame,selected,available,read,computeEvents,seek,save,saveFrames,currentIndex,getSegments}) {
  const {tr,text,win}=researchUI(doc);
  const panel=el('details','swb-tool-card'), summary=el('summary','','轨迹事件与局部几何');
  const form=el('div','swb-toolbar'), resultTools=el('div','swb-toolbar');
  const kind=choices([['distance',''],['jump',''],['coordination','局部配位'],['clusters',''],['angle','键角'],['transfer','质子转移候选']]);
  kind.dataset.rs='event-kind';
  const explanation=el('p','swb-hint');explanation.dataset.rs='event-limit';
  const ids=input('text',{placeholder:'原子 ID，例如 3 7 9'});
  const first=input('number',{value:1,min:1,step:1}),last=input('number',{min:2,step:1,placeholder:'最后已索引帧'});
  const clock=choices([['frame','帧序号'],['source',''],['cp2k','CP2K 注释时间（fs）'],['step','原始步 × fs/step']]);
  const dt=input('number',{min:0,step:'any'});
  const maxGap=input('number',{min:0,step:'any'});
  const gapField=field('',maxGap);
  const timeStep=field('fs/step',dt);
  const assume=input('checkbox',{}),periodic=input('checkbox',{checked:Boolean(frame()?.pbc?.some(Boolean))});
  const near=input('number',{value:1.25,min:0,step:'any'}),far=input('number',{value:1.55,min:0,step:'any'});
  const dwell=input('number',{value:1,min:0,step:'any'});
  const cutoff=input('number',{value:2.7,min:0,step:'any'}),element=input('text',{placeholder:'留空统计全部元素'});
  const thresholds=el('div','swb-toolbar');
  const jumpSize=input('number',{value:0.5,min:0,step:'any'}),minimum=input('number',{value:2,min:2,max:256,step:1});
  const innerField=field('',near),outerField=field('',far),jumpField=field('',jumpSize),dwellField=field('最短持续量',dwell),dwellUnit=el('small','swb-hint');
  dwellField.append(dwellUnit);
  const cutoffField=field('',cutoff),elementField=field('事件配位的邻居元素',element),minimumField=field('',minimum);
  thresholds.append(innerField,outerField,jumpField,cutoffField,minimumField,elementField,dwellField,gapField);
  for (const [key,node] of Object.entries({cutoff,minimum,dwell,jump:jumpSize,ids,clock,dt,maxGap})) node.dataset.rs='event-'+key;
  help.add(summary,'在画布按顺序多选或手动输入原子。键角为 A–B–C，质子转移为供体–H–受体。');
  const status=el('p','swb-hint'),kernel=el('span','swb-hint');
  kernel.dataset.rdtVerbatim='';kernel.tabIndex=0;kernel.hidden=true;
  status.setAttribute('role','status');
  const progress=el('progress');progress.hidden=true;
  const canvas=el('canvas','vout-plot');canvas.hidden=true;
  canvas.setAttribute('aria-label','轨迹局部几何与事件位置');
  const events=choices([]),eventField=field('已确认持续时间的候选事件',events);
  const runs=choices([]),runField=field(tr('轨迹段（图表与导出）','Segment for plot and export'),runs);
  runs.dataset.rs='event-segment';
  const location=el('p','swb-hint');location.dataset.rs='event-location';
  const jump=button('定位事件帧',()=>void act(()=>seek(current.events[+events.value].start.index)));
  const nearby=el('div','swb-toolbar');nearby.dataset.rs='event-nearby';
  events.dataset.rs='event-pick';
  events.addEventListener('change',()=>{showNearby();if (current?.events.length) jump.click();});
  function showNearby() {
    nearby.replaceChildren();
    const item=current?.events[+events.value];
    nearby.hidden=!item;
    if (!item) return;
    const start=item.start.index,confirmed=item.confirmed.index;
    const label=eventLabel(item,tr,text);
    const info=el('span','swb-hint',label+' · '+tr('起始帧 ','Start frame ')+(start+1)+
      tr('，确认帧 ', ' · Confirmed at ')+(confirmed+1)+(results.clock==='frame'?'':' · '+item.start.time+' → '+item.confirmed.time+' fs'));
    info.style.overflowWrap='anywhere';
    nearby.append(info);
    for (const i of new Set([start-2,start-1,start,start+1,start+2,confirmed])) {
      if (i<current.rows[0].index || i>current.rows.at(-1).index) continue;
      const b=button((i===start?'● ':'')+(i+1),()=>void act(()=>seek(i)));
      b.dataset.rs='event-frame-'+(i+1);
      b.setAttribute('aria-label',tr('查看原始帧 ','View source frame ')+(i+1));
      b.setAttribute('aria-pressed',String(i===active?.index));b.disabled=busy;
      nearby.append(b);
    }
  }
  const frames=button('导出事件前后结构',()=>void act(async()=>{
    const response=await saveFrames(eventStructureRows(current,current.events[+events.value]),results.clock);
    if (!response?.cancelled) status.textContent='已按原顺序导出事件附近的已有帧。';
  }));
  const dat=button('导出事件和曲线 DAT',()=>void act(()=>save('trajectory-events',trajectoryEventDat({...results,...current}))));
  const run=button('分析轨迹',()=>void compute());
  const stop=button('取消分析',()=>controller?.abort(Error('已取消分析。')));stop.disabled=true;
  form.append(field('轨迹观测量',kind),field('原子 ID（按顺序）',ids),
    button('使用当前选中的原子',()=>{ids.value=selected().map(atom=>atom.id).join(' ');clear();}),
    field('事件起始帧',first),field('事件结束帧',last),field('事件时间轴',clock),timeStep,
    field('使用已知周期边界',periodic),field('无显式 ID 时确认原子顺序一致',assume));
  for(const [key,node] of Object.entries({element,periodic,run,stop,dat,kernel,status}))node.dataset.rs='event-'+key;
  resultTools.append(runField,eventField,jump,frames,dat,kernel);
  panel.append(summary,form,thresholds,explanation,el('div','swb-toolbar'),status,progress,canvas,resultTools,nearby);
  status.previousElementSibling.append(run,stop);
  canvas.after(location);
  let controller,results,drawing,active,current,segments,disposed=false,busy=false;
  runs.addEventListener('change',()=>void act(async()=>{
    const target=segments[+runs.value-1];
    try {await seek(target.rows[0].index);}
    finally {if (current) runs.value=String(current.id);}
  }));
  const observer=new doc.defaultView.ResizeObserver(draw);observer.observe(canvas);
  function options() {
    const mode=kind.value,cluster=mode==='clusters',coord=mode==='coordination';
    innerField.hidden=outerField.hidden=!['distance','transfer'].includes(mode);
    jumpField.hidden=mode!=='jump';minimumField.hidden=!cluster;cutoffField.hidden=!coord && !cluster;
    elementField.hidden=!coord;dwellField.hidden=mode==='angle';timeStep.hidden=clock.value!=='step';
    gapField.hidden=clock.value==='frame';
    kind.options[0].textContent=tr('距离与接触进出','Distance and contact');
    kind.options[1].textContent=tr('距离突变','Distance jumps');
    kind.options[3].textContent=tr('团簇出现与消失','Cluster appearance and loss');
    clock.options[1].textContent=tr('文件物理时间（fs）','Source time (fs)');
    innerField.firstElementChild.textContent=tr('进入接触 ≤（Å）','Enter ≤ (Å)');
    outerField.firstElementChild.textContent=tr('退出接触 ≥（Å）','Exit ≥ (Å)');
    jumpField.firstElementChild.textContent=tr('相邻帧 |Δd| ≥（Å）','Adjacent |Δd| ≥ (Å)');
    cutoffField.firstElementChild.textContent=tr('接触截断 ≤（Å）','Contact cutoff ≤ (Å)');
    minimumField.firstElementChild.textContent=tr('最小团簇原子数','Minimum cluster size');
    dwellUnit.textContent=clock.value==='frame' ? tr('帧间隔','Frame intervals') : 'fs';
    gapField.firstElementChild.textContent=tr('超过此间隔分段（fs，可选）','Split above gap (fs, optional)');
    explanation.textContent=(cluster ? tr('选择 2–256 个 ID。按接触连通分组，成员变化也记录；曲线为最大连通分量原子数，含孤立原子。','Select 2–256 IDs. Components use distance contacts. Membership changes count; the curve shows the largest component size, including isolated atoms.') :
      mode==='jump' ? tr('选择两个 ID。相邻帧距离突变后，相对突变前的距离须在同方向持续达到阈值。','Choose two IDs. After a jump the distance must stay beyond the threshold in the same direction relative to the pre-jump value.') :
      coord ? tr('选择一个中心 ID。统计截断内的邻居（含周期像），标出持续的配位数变化。','Choose one central ID. Count neighbors within the cutoff, including periodic images, and mark persistent changes.') :
      mode==='distance' ? tr('选择两个 ID。进入距离须小于退出距离。','Choose two IDs. Entry distance must be below exit distance.') : '')+
      tr(' 仅为已采样帧的几何判据，不判定化学成键。',' Sampled geometry only, not evidence of chemical bonding.');
  }
  function controls() {
    run.disabled=busy || available()<2;stop.disabled=!controller;
    runs.disabled=busy;
    for (const b of nearby.children) if (b.tagName==='BUTTON') b.disabled=busy;
    jump.disabled=events.disabled=busy || !current?.events.length;
    frames.disabled=jump.disabled || !saveFrames;
    dat.disabled=busy || !current || !save;resultTools.hidden=!current;
  }
  function kernelInfo(){
    const stats=results?.distances;
    kernel.hidden=!stats;
    if(!stats){kernel.textContent=kernel.title='';kernel.removeAttribute('aria-label');return;}
    kernel.textContent=tr('配位判定 · ','Coordination · ')+(stats.classified?'Rust/Wasm':'JS');
    kernel.title=stats.classified ? tr('全程由 Rust 判定的邻居候选 ','Neighbor candidates classified by Rust across all runs ')+
      stats.classified+' / '+stats.total+tr('。边界和多镜像精确复算。','. Ties and multiple images are checked exactly.') :
      tr('本次逐个核对邻居与周期镜像。','Neighbors and periodic images were checked individually.');
    kernel.setAttribute('aria-label',kernel.textContent+' · '+kernel.title);
  }
  function clear() {
    controller?.abort(Error('分析设置已更改。'));
    results=segments=current=active=undefined;kernelInfo();canvas.hidden=true;drawing=undefined;location.textContent='';status.textContent='';nearby.replaceChildren();nearby.hidden=true;controls();
  }
  function followFrame() {
    if (!results) return;
    const row=results.rows[currentIndex?.()-results.rows[0].index];
    const segment=segments[(row?.segment ?? current?.id ?? 1)-1];
    if (current===segment && active===row) return;
    if (current!==segment) {
      current=segment;runs.value=String(current.id);
      events.replaceChildren(...current.events.map((item,i)=>Object.assign(el('option','',
        eventLabel(item,tr,text).slice(0,100)+' · '+tr('第 '+(item.start.index+1)+' 帧','Frame '+(item.start.index+1))),{value:String(i)})));
      controls();
    }
    active=row;
    const matches=active?.event && current.events.findIndex(item=>item.start===active);
    if (Number.isInteger(matches) && matches>=0) events.value=String(matches);
    showNearby();
    location.textContent=(segments.length>1 ? tr('当前段 ','Segment ')+current.id+' · '+tr('仅导出本段','Exports this segment only')+' · ' : '')+
      (results.elapsed ? tr('段内计时，起始步号 ','Elapsed from step ')+current.rows[0].step+' · ' : '')+
      (active ? tr('原始帧 ','Source frame ')+(active.index+1)+
        (Number.isSafeInteger(active.step) ? tr(' · 步号 ',' · Step ')+active.step : '')+
        (results.clock==='frame' ? '' : ' · '+active.time+' fs') : tr('当前帧不在分析范围内','Current frame outside analysis range'));
    draw();
  }
  function draw() {
    if (!current || !panel.open) return;
    const {unit,kind,clock}=results,{rows}=current;
    const curves=kind==='transfer' ? ['distanceA','distanceB'] : ['value'];
    const label=clock==='frame' ? '帧序号' : results.elapsed ? tr('段内时间（fs）','Elapsed time (fs)') : '时间（fs）';
    drawing=paintOutcarPlot(canvas,{rows,axis:{label,value:row=>row.time},
      curves:curves.map((key,i)=>({color:plotColors[i],unit:kind==='transfer' ? 'H 到供体 / 受体距离（Å）' : unit,value:row=>row[key]})),
      active:active?.time,activeRow:active,breakBefore:row=>row.breakBefore,warning:row=>row.event});
  }
  async function compute() {
    if (busy) return;
    clear();busy=true;controller=new AbortController();const signal=controller.signal;
    progress.hidden=false;progress.value=0;controls();
    try {
      const start=first.valueAsNumber-1,end=(last.value ? last.valueAsNumber : available())-1;
      if (end>=available()) throw Error('结束帧尚未索引。');
      const settings={start,end,kind:kind.value,ids:ids.value.trim().split(/[\s,，]+/).filter(Boolean),
        clock:clock.value,dt:dt.valueAsNumber,near:near.valueAsNumber,far:far.valueAsNumber,dwell:dwell.valueAsNumber,
        jump:jumpSize.valueAsNumber,minimum:minimum.valueAsNumber,
        maxGap:clock.value!=='frame' && (maxGap.value || maxGap.validity.badInput) ? maxGap.valueAsNumber : undefined,
        cutoff:cutoff.valueAsNumber,element:element.value.trim(),periodic:periodic.checked,assumeOrder:assume.checked};
      const onProgress=(n,total)=>{if(!signal.aborted){progress.max=total;progress.value=n;}};
      const computed=computeEvents ?
        await computeEvents(settings,({done,total})=>onProgress(done,total),signal) :
        await trajectoryEvents(read,settings,{signal,segments:(await scanInput(signal,()=>getSegments?.()))??[],onProgress});
      if (disposed || signal.aborted) return;
      results=computed;kernelInfo();
      for (const item of results.events) item.start.event=true;
      segments=trajectorySegments(results);
      runField.hidden=segments.length<2;
      runs.replaceChildren(...segments.map(({id,rows})=>Object.assign(el('option','',
        tr('段 ','Segment ')+id+' · '+tr('帧 ','Frames ')+(rows[0].index+1)+'–'+(rows.at(-1).index+1)),{value:String(id)})));
      canvas.hidden=false;followFrame();
      status.textContent=results.rows.length+' 帧 · '+results.events.length+' 个候选事件'+
        (kind.value==='transfer' ? ' · 蓝色为供体–H，橙色为受体–H' : '')+'。事件结构用 XYZ 保存。';
    } catch(error) {
      if (!disposed) status.textContent=translateEventError(signal.aborted ? signal.reason.message : error.message);
    }
    finally {controller=undefined;progress.hidden=true;busy=false;if (!disposed) controls();}
  }
  async function act(fn) {
    if (busy || !results) return;
    busy=true;controls();
    try {await fn();} catch(error) {if (!disposed) status.textContent=error.message;}
    finally {busy=false;if (!disposed) controls();}
  }
  bindCp2kBrush(canvas,()=>drawing,at=>{
    if (!current) return;
    const row=nearestEventRow(current.rows,at);
    if (row) void act(()=>seek(row.index));
  },()=>{},()=>{});
  function translateEventError(message) {
    const translations={
      '团簇分析需选择 2–256 个原子；最小团簇原子数应在 2 与选中数量之间。':'Choose 2–256 IDs and a minimum size from 2 to the number selected.',
      '团簇搜索超过 500 万对，请减少选中原子或缩小帧范围。':'Over 5 million pairs. Select fewer IDs or a shorter frame range.',
      '距离突变阈值必须大于零。':'Enter a positive distance jump.',
      '最短持续量必须为非负数。':'Minimum dwell must be non-negative.',
      '最大采样间隔须为正的物理时间。':'Enter a positive sampling gap in fs.',
      '步号跨度过大，无法区分相邻时间。请缩小帧范围。':'Adjacent times cannot be distinguished across this many steps. Shorten the frame range.',
      '距离无效。':'Invalid distance.', '原子 ID 重复。':'Duplicate atom ID.',
      '请给出正的成键距离、较大的断键距离和有效的最短持续时间。':'Choose a positive entry distance, a larger exit distance, and nonnegative dwell.'
    };
    const missing=/^第 (\d+) 帧没有所选时间信息。$/.exec(message);
    if (missing) return tr(message,'No selected clock available for frame '+missing[1]+'.');
    if (message==='请给出正的成键距离、较大的断键距离和有效的最短持续时间。')
      return tr('请输入正的接触距离、更大的退出距离和非负的最短持续量。',translations[message]);
    return tr(message,translations[message]??text(message));
  }
  for (const node of [kind,ids,first,last,clock,dt,periodic,assume,near,far,dwell,cutoff,element,minimum,jumpSize,maxGap]) {
    node.addEventListener('input',clear);
    node.addEventListener('change',()=>{clear();options();});
  }
  function localize() {options();kernelInfo();if(results) {current=undefined;followFrame();}}
  win.addEventListener('rdt-language-change',localize);
  panel.addEventListener('toggle',()=>{controls();draw();});
  options();controls();
  return {panel,update(){followFrame();controls();},invalidate:clear,dispose(){win.removeEventListener('rdt-language-change',localize);disposed=true;controller?.abort();observer.disconnect();}};
}
