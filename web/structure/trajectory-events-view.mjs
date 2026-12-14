import {trajectoryEvents,trajectoryEventDat,trajectorySegments,nearestEventRow,eventStructureRows} from './trajectory-events.mjs';
import {researchUI} from './research-ui.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {bindCp2kBrush} from './cp2k-analysis-state.mjs';

export function mountTrajectoryEvents({doc,el,button,field,input,choices,help,frame,selected,available,read,seek,save,saveFrames,currentIndex,getSegments}) {
  const {tr,text}=researchUI(doc);
  const panel=el('details','swb-tool-card'), summary=el('summary','','轨迹事件与局部几何');
  const form=el('div','swb-toolbar'), resultTools=el('div','swb-toolbar');
  const kind=choices([['distance','键长与成键 / 断键'],['angle','键角'],['coordination','局部配位'],['transfer','质子转移候选']]);
  const ids=input('text',{placeholder:'原子 ID，例如 3 7 9'});
  const first=input('number',{value:1,min:1,step:1}),last=input('number',{min:2,step:1,placeholder:'最后已索引帧'});
  const clock=choices([['frame','帧序号'],['cp2k','CP2K 注释时间（fs）'],['step','原始步 × fs/step']]);
  const dt=input('number',{value:1,min:0,step:'any'});
  const timeStep=field('fs/step',dt);
  const assume=input('checkbox',{}),periodic=input('checkbox',{checked:Boolean(frame()?.pbc?.some(Boolean))});
  const near=input('number',{value:1.25,min:0,step:'any'}),far=input('number',{value:1.55,min:0,step:'any'});
  const dwell=input('number',{value:1,min:0,step:'any'});
  const cutoff=input('number',{value:2.7,min:0,step:'any'}),element=input('text',{placeholder:'留空统计全部元素'});
  const thresholds=el('div','swb-toolbar'),coordination=el('div','swb-toolbar');
  thresholds.append(field('成键距离（Å）',near),field('断键距离（Å）',far),field('最短持续量',dwell));
  coordination.append(field('事件配位截断（Å）',cutoff),field('事件配位的邻居元素',element));
  help.add(summary,'在画布按顺序多选或手动输入原子。键角为 A–B–C，质子转移为供体–H–受体。');
  const status=el('p','swb-hint');
  status.setAttribute('role','status');
  const progress=el('progress');progress.hidden=true;
  const canvas=el('canvas','vout-plot');canvas.hidden=true;
  canvas.setAttribute('aria-label','轨迹局部几何与事件位置');
  const events=choices([]),eventField=field('已确认持续时间的候选事件',events);
  const runs=choices([]),runField=field(tr('轨迹段（图表与导出）','Segment for plot and export'),runs);
  runs.dataset.rs='event-segment';
  const location=el('p','swb-hint');location.dataset.rs='event-location';
  const jump=button('定位事件帧',()=>void act(()=>seek(current.events[+events.value].start.index)));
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
  resultTools.append(runField,eventField,jump,frames,dat);
  panel.append(summary,form,thresholds,coordination,el('div','swb-toolbar'),status,progress,canvas,resultTools);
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
    thresholds.hidden=!['distance','transfer'].includes(kind.value);coordination.hidden=kind.value!=='coordination';
    timeStep.hidden=clock.value!=='step';dwell.title=clock.value==='frame' ? '单位为帧间隔' : '单位为 fs';
  }
  function controls() {
    run.disabled=busy || available()<2;stop.disabled=!controller;
    runs.disabled=busy;
    jump.disabled=events.disabled=busy || !current?.events.length;
    frames.disabled=jump.disabled || !saveFrames;
    dat.disabled=busy || !current || !save;resultTools.hidden=!current;
  }
  function clear() {
    controller?.abort(Error('分析设置已更改。'));
    results=segments=current=active=undefined;canvas.hidden=true;drawing=undefined;location.textContent='';status.textContent='';controls();
  }
  function followFrame() {
    if (!results) return;
    const row=results.rows[currentIndex?.()-results.rows[0].index];
    const segment=segments[(row?.segment ?? current?.id ?? 1)-1];
    if (current===segment && active===row) return;
    if (current!==segment) {
      current=segment;runs.value=String(current.id);
      events.replaceChildren(...current.events.map((item,i)=>Object.assign(el('option','',
        text(item.kind)+' · '+tr('第 '+(item.start.index+1)+' 帧','Frame '+(item.start.index+1))),{value:String(i)})));
      controls();
    }
    active=row;
    const matches=active?.event && current.events.findIndex(item=>item.start===active);
    if (Number.isInteger(matches) && matches>=0) events.value=String(matches);
    location.textContent=(segments.length>1 ? tr('当前段 ','Segment ')+current.id+' · '+tr('仅导出本段','Exports this segment only')+' · ' : '')+
      (active ? tr('原始帧 ','Source frame ')+(active.index+1)+
        (Number.isSafeInteger(active.step) ? tr(' · 步号 ',' · Step ')+active.step : '')+
        (results.clock==='frame' ? '' : ' · '+active.time+' fs') : tr('当前帧不在分析范围内','Current frame outside analysis range'));
    draw();
  }
  function draw() {
    if (!current || !panel.open) return;
    const {unit,kind,clock}=results,{rows}=current;
    const curves=kind==='transfer' ? ['distanceA','distanceB'] : ['value'];
    drawing=paintOutcarPlot(canvas,{rows,axis:{label:clock==='frame' ? '帧序号' : '时间（fs）',value:row=>row.time},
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
      const computed=await trajectoryEvents(read,{start,end,kind:kind.value,ids:ids.value.trim().split(/[\s,，]+/).filter(Boolean),
        clock:clock.value,dt:dt.valueAsNumber,near:near.valueAsNumber,far:far.valueAsNumber,dwell:dwell.valueAsNumber,
        cutoff:cutoff.valueAsNumber,element:element.value.trim(),periodic:periodic.checked,assumeOrder:assume.checked},
      {signal,segments:(await scanInput(signal,()=>getSegments?.()))??[],onProgress:(n,total)=>{progress.max=total;progress.value=n;}});
      if (disposed || signal.aborted) return;
      results=computed;
      for (const item of results.events) item.start.event=true;
      segments=trajectorySegments(results);
      runField.hidden=segments.length<2;
      runs.replaceChildren(...segments.map(({id,rows})=>Object.assign(el('option','',
        tr('段 ','Segment ')+id+' · '+tr('帧 ','Frames ')+(rows[0].index+1)+'–'+(rows.at(-1).index+1)),{value:String(id)})));
      canvas.hidden=false;followFrame();
      status.textContent=results.rows.length+' 帧 · '+results.events.length+' 个候选事件'+
        (kind.value==='transfer' ? ' · 蓝色为供体–H，橙色为受体–H' : '')+'。事件结构用 XYZ 保存。';
    } catch(error) {if (!disposed) status.textContent=error.message;}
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
  for (const node of [kind,ids,first,last,clock,dt,periodic,assume,near,far,dwell,cutoff,element])
    node.addEventListener('change',()=>{clear();options();});
  panel.addEventListener('toggle',()=>{controls();draw();});
  options();controls();
  return {panel,update(){followFrame();controls();},invalidate:clear,dispose(){disposed=true;controller?.abort();observer.disconnect();}};
}
