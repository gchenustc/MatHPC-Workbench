import {findHydrogenBonds,hydrogenBondStats,hydrogenBondsDat,hydrogenDefaults} from './hydrogen-bonds.mjs';
import {elementStyle} from './visual/elements.mjs';
import {scanInput} from './trajectory-scan-input.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';

const fmt=n=>Number(n.toPrecision(6));
const elements=value=>[...new Set(value.split(/[\s,，]+/).filter(Boolean).map(symbol=>elementStyle(symbol).symbol))];

export function mountHydrogenBonds({doc,el,button,field,input,help,frame,available,trajectory,read,save,onDisplay,focus,center,getSegments}) {
  const panel=el('details','swb-tool-card'), display=input('checkbox'), periodic=input('checkbox',{checked:true});
  const control=(value,max,min=.1)=>input('number',{value,max,min,step:'any'});
  const donor=input('text',{value:'N O F'}),acceptor=input('text',{value:'N O F'}),exclude=input('text',{placeholder:'用空格分隔'});
  const dh=control(1.25,3),ha=control(2.5,20),da=control(3.5,20),angle=control(135,180,0);
  const color=input('color',{value:'#39cfca'}),width=control(2,8,.5);
  const status=el('p','swb-hint');status.setAttribute('role','status');
  const records=el('div','swb-hbond-table');
  const plot=el('canvas','vout-plot');plot.hidden=true;plot.setAttribute('aria-label','轨迹氢键数');
  const trajectoryControls=el('details','swb-tool-card');
  const from=input('number',{value:1,min:1,step:1}),last=input('number',{min:1,step:1,placeholder:'最后已索引帧'});
  const stride=input('number',{value:1,min:1,step:1}),ordered=input('checkbox');
  const trajectoryStatus=el('p','swb-hint');
  trajectoryStatus.setAttribute('role','status');
  const legend=el('div','swb-analysis-legend');
  for (const [i,title] of ['镜像接触数','独立三元组数'].entries()) {
    const label=el('span','',title),marker=el('i');
    marker.style.backgroundColor=plotColors[i];marker.setAttribute('aria-hidden','true');
    label.prepend(marker);legend.append(label);
  }
  legend.hidden=true;
  const occupancyTable=el('div','swb-hbond-table');
  const progress=el('progress');progress.hidden=true;
  let selected,cache,history,controller,disposed=false,editingGeometry=false;
  const grid=(...items)=>{const box=el('div','swb-toolbar');box.append(...items);return box;};
  const exportFrame=button('导出当前帧氢键 DAT',()=>void write(false)), exportStats=button('导出轨迹氢键 DAT',()=>void write(true));
  const run=button('统计轨迹氢键',()=>void compute()),cancel=button('取消统计',()=>controller?.abort(Error('已取消氢键统计。')));
  const title=el('summary','','氢键分析');
  help.add(title,'按元素和几何筛选候选。请根据质子化状态调整受体；两个可能的供体距离相差不足 0.05 Å 时跳过该氢。');
  panel.append(title,
    grid(field('显示氢键虚线',display,'从氢原子连到受体。显示的虚线也会随结构图导出。'),
      field('使用已知周期边界',periodic,'仅使用已确认的周期轴。受体在邻胞时，虚线延伸到对应镜像。'),
      field('氢键线颜色',color),field('氢键线宽',width)),
    grid(field('供体元素',donor,'在 D–H 距离内寻找与氢相邻的供体元素。'),
      field('受体元素',acceptor,'按元素生成候选受体，再以距离和角度筛选。'),
      field('排除受体原子 ID',exclude,'用空格或逗号分隔。例如可排除特定质子化位点。')),
    grid(field('D–H 上限（Å）',dh),field('H···A 上限（Å）',ha),field('D···A 上限（Å）',da),
      field('D–H···A 最小角（°）',angle,'角度以氢原子为顶点，180° 表示供体、氢、受体排成直线。')),
    status,records,grid(exportFrame));
  if (trajectory) {
    trajectoryControls.append(el('summary','','轨迹占据率与氢键数'),
      grid(field('氢键统计起始帧',from),field('氢键统计结束帧',last),
        field('氢键采样间隔',stride,'每隔指定帧数取一个样本。采样间也会核对原子标识方式和启用的周期轴，核对帧不计入占据率。'),
        field('无显式 ID 时确认原子顺序',ordered,'仅在各帧的原子顺序一致时勾选。显式 ID 与行号不能混用。')),
      grid(run,cancel,exportStats),progress,trajectoryStatus,legend,plot,occupancyTable);
    panel.append(trajectoryControls);
  }
  function settings() {
    const config={...hydrogenDefaults,donors:elements(donor.value),acceptors:elements(acceptor.value),
      exclude:exclude.value.trim().split(/[\s,，]+/).filter(Boolean),dh:dh.valueAsNumber,ha:ha.valueAsNumber,da:da.valueAsNumber,
      angle:angle.valueAsNumber,periodic:periodic.checked};
    if (config.donors.includes('X') || config.acceptors.includes('X')) throw Error('供体或受体包含未识别的元素。');
    return config;
  }
  function drawHistory() {
    if (!history || !panel.open || !trajectoryControls.open) return;
    paintOutcarPlot(plot,{rows:history.histories,axis:{label:'原始帧序号',value:row=>row.frame},curves:[
      {unit:'氢键数',color:plotColors[0],value:row=>row.bonds},{unit:'氢键数',color:plotColors[1],value:row=>row.triplets}],
      breakBefore:row=>row.breakBefore});
  }
  const observer=trajectory ? new doc.defaultView.ResizeObserver(drawHistory) : undefined;
  observer?.observe(plot);
  function paintTable(result) {
    const {bonds,ambiguous,periodic,truncated,noPartners}=result;
    status.textContent=bonds.length+' 条几何氢键 · '+(periodic.some(Boolean) ? '已考虑周期镜像' : '直接坐标')+
      (ambiguous ? ' · '+ambiguous+' 个氢的供体不唯一' : '')+(truncated ? ' · 已达到当前帧上限' : '')+
      (bonds.length>5000 ? ' · 画布显示前 5000 条' : '')+(noPartners ? ' · 本帧缺少符合条件的氢、供体或受体' : '');
    exportFrame.disabled=!bonds.length || truncated || !save;
    const t=el('table'),thead=el('thead'),head=el('tr'),tbody=el('tbody');
    for (const label of ['供体–氢···受体','H···A（Å）','D···A（Å）','角度（°）','受体镜像']) head.append(el('th','',label));
    thead.append(head);t.append(thead,tbody);
    for (const [i,entry] of bonds.slice(0,200).entries()) {
      const tr=el('tr'),pick=el('td');
      const label=entry.donor.element+' '+entry.donor.id+' – H '+entry.hydrogen.id+' ··· '+entry.acceptor.element+' '+entry.acceptor.id;
      pick.append(button(label,()=>{
        selected=i;display.checked=true;focus(entry.h);center(entry.from.map((n,j)=>(n+entry.to[j])/2));onDisplay();
      }));
      tr.append(pick,...[fmt(entry.ha),fmt(entry.da),fmt(entry.angle),entry.shift.some(Boolean) ? entry.shift.join(' ') : '—']
        .map(value=>el('td','',String(value))));
      tbody.append(tr);
    }
    records.replaceChildren(...(bonds.length ? [t] : []));
    if (bonds.length>200) records.append(el('p','swb-hint','表格显示前 200 条，可导出所有已计算记录。'));
  }
  function evaluate(model) {
    if (!model || editingGeometry) return undefined;
    if (cache?.frame===model) return cache?.result;
    selected=undefined;
    try {
      const result=findHydrogenBonds(model,settings());
      cache={frame:model,result};
      paintTable(result);return result;
    } catch(error) {
      cache={frame:model};status.textContent=error.message;records.replaceChildren();exportFrame.disabled=true;
    }
  }
  function visual(model) {
    if (!model || !panel.open && !display.checked) return undefined;
    const result=evaluate(model);
    if (!display.checked || !result) return undefined;
    const value=width.valueAsNumber, size=Number.isFinite(value) ? Math.max(.5,Math.min(8,value)) : 2;
    return result.bonds.slice(0,5000).map((bond,i)=>({...bond,color:color.value,width:i===selected ? size+2 : size,
      opacity:i===selected ? 1 : .86,dash:[5,4]}));
  }
  function update() {
    run.disabled=Boolean(controller) || available()<2;cancel.disabled=!controller;exportStats.disabled=!history || !save;
  }
  function clearHistory() {
    controller?.abort(Error('氢键设置或数据源已变化。'));
    history=undefined;legend.hidden=plot.hidden=true;trajectoryStatus.textContent='';occupancyTable.replaceChildren();update();
  }
  async function compute() {
    if (controller) return;
    clearHistory();controller=new AbortController();const {signal}=controller;
    progress.hidden=false;progress.value=0;update();
    try {
      const start=from.valueAsNumber-1,end=(last.value ? last.valueAsNumber : available())-1;
      if (end>=available()) throw Error('结束帧尚未索引。');
      const result=await hydrogenBondStats(read,settings(),{start,end,stride:stride.valueAsNumber,assumeOrder:ordered.checked,signal,
        segments:await scanInput(signal,()=>getSegments?.()),
        onProgress:(done,n)=>{
          if (disposed || signal.aborted || controller?.signal!==signal) return;
          progress.max=n;progress.value=done;
        }});
      if (disposed || signal.aborted || controller?.signal!==signal) return;
      history=result;
      trajectoryStatus.textContent=history.histories.length+' 个采样帧 · '+history.occupancy.length+
        ' 组独立三元组。'+
        (history.clockReset ? ' 占据率和均值合并统计，最长连续占据只按各段内的采样帧计算。' : '');
      showOccupancy(history.occupancy);
      legend.hidden=plot.hidden=false;drawHistory();
    } catch(error) {
      if (!disposed && controller?.signal===signal) trajectoryStatus.textContent=(signal.aborted?signal.reason:error).message;
    } finally {
      if (controller?.signal===signal) {controller=undefined;progress.hidden=true;if (!disposed) update();}
    }
  }
  function showOccupancy(rows) {
    if (!rows.length) return;
    const table=el('table'),head=el('thead'),tr=el('tr'),body=el('tbody');
    for (const title of ['供体–氢···受体 ID','占据率', '平均 H···A（Å）','平均角度（°）','最长连续采样帧'])
      tr.append(el('th','',title));
    head.append(tr);table.append(head,body);
    for (const {bond,percent,ha,angle,longest} of rows.slice(0,200)) {
      const row=el('tr'),label=bond.donor.id+' – '+bond.hydrogen.id+' ··· '+bond.acceptor.id;
      for (const value of [label,fmt(percent)+'%',fmt(ha),fmt(angle),longest]) row.append(el('td','',String(value)));
      body.append(row);
    }
    occupancyTable.replaceChildren(table);
    if (rows.length>200) occupancyTable.append(el('p','swb-hint','表格显示占据率最高的 200 组，可导出完整结果。'));
  }
  async function write(asHistory) {
    try {
      const bonds=asHistory ? undefined : evaluate(frame())?.bonds;
      if (asHistory ? !history : !bonds?.length || cache.result.truncated) return;
      await save(asHistory ? 'hydrogen-bond-trajectory' : 'hydrogen-bonds',
        hydrogenBondsDat({bonds,history:asHistory ? history : undefined,settings:settings()}));
    } catch(error) {status.textContent=error.message;}
  }
  exportFrame.disabled=true;
  const commitGeometry=()=>{
    editingGeometry=false;cache=undefined;clearHistory();onDisplay();
  };
  for (const node of [donor,acceptor,exclude,dh,ha,da,angle]) {
    // Invalidate as soon as typing starts, but keep the neighbor search off
    // the keystroke path. Blur also handles edits reverted to the initial value.
    node.addEventListener('input',()=>{
      if (editingGeometry) return;
      editingGeometry=true;cache=undefined;exportFrame.disabled=true;
      status.textContent='';records.replaceChildren();clearHistory();
      if (display.checked) onDisplay();
    });
    node.addEventListener('change',commitGeometry);
    node.addEventListener('blur',()=>{if (editingGeometry) commitGeometry();});
  }
  periodic.addEventListener('change',commitGeometry);
  for (const node of [from,last,stride,ordered]) {
    node.addEventListener('input',clearHistory);
    node.addEventListener('change',clearHistory);
  }
  for (const node of [display,color,width]) node.addEventListener('input',onDisplay);
  panel.addEventListener('toggle',()=>{update();onDisplay();drawHistory();});
  trajectoryControls.addEventListener('toggle',drawHistory);
  update();
  return {panel,visual,update,invalidate(){cache=undefined;clearHistory();},dispose(){disposed=true;controller?.abort();observer?.disconnect();}};
}
