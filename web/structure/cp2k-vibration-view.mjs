import {parseCp2kVibrationLog,parseMoldenVibration,joinVibrationData,displacedVibration,vibrationDat} from './cp2k-vibration.mjs';
import {scientificDialog,canvasPng} from './scientific-tools-ui.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {bindCp2kBrush} from './cp2k-analysis-state.mjs';

export function openCp2kVibration(parent,{entries,initial,readText,saveDat,saveChart}) {
  const {win,el,input,fields,button,field,body,status,options,select,fileControl,open}=scientificDialog(parent,'CP2K 振动与红外谱');
  const molden=fileControl(entries,'Molden 模态文件',item=>/\.(?:mol|molden)$/i.test(item.name));
  const log=fileControl(entries,'频率日志',item=>!/\.(?:mol|molden|cube|cub|xyz|wfn|inp)$/i.test(item.name));
  const choose=select(),run=select();
  const confirmIr=input('checkbox'),strength=input('range',{min:.05,max:1,step:.05,value:.25});
  const figure=el('canvas','','vout-plot'),geometry=el('canvas','','swb-canvas cube-viewport');
  figure.setAttribute('aria-label','振动频率和红外棒图');geometry.setAttribute('aria-label','选定振动模态');
  geometry.tabIndex=0;
  const viewport=mountViewport(geometry,{});
  const modeInfo=el('p','','vout-caption');
  const animate=button('播放模态',()=>{
    if (!frame || !rows[+choose.value]?.vectors) return;
    if (animation) {pause();return;}
    const start=win.performance.now();
    animate.textContent='暂停模态';
    const tick=at=>{
      const mode=rows[+choose.value];
      if (!mode?.vectors || disposed) {pause();return;}
      paintMode((at-start)*Math.PI/700);
      animation=win.requestAnimationFrame(tick);
    };
    animation=win.requestAnimationFrame(tick);
  });
  const loadBtn=button('读取振动数据',()=>void load());
  const dat=button('导出振动 DAT',()=>void save(false)),png=button('导出谱图 PNG',()=>void save(true));
  body.append(fields(...molden.fields),fields(...log.fields,loadBtn),status);
  const tools=el('div');
  tools.append(fields(field('日志运行段',run),field('振动模态',choose),field('已确认计算了 IR 强度',confirmIr),
    dat,png),figure,modeInfo,
    fields(field('播放振幅（Å）',strength),animate,button('重置视角',()=>viewport.reset())),geometry);
  tools.hidden=true;body.append(tools);
  let frame,rows=[],groups=[],model,drawing,animation=0,pending=false,disposed=false,source='',warning='',version=0;
  const observer=new win.ResizeObserver(plot);observer.observe(figure);
  function withIr() {return confirmIr.checked || rows.some(row=>row.intensity>0);}
  function pause() {if (animation) win.cancelAnimationFrame(animation);animation=0;animate.textContent='播放模态';}
  function paintMode(phase=0) {
    if (!frame || !rows[+choose.value]?.vectors) return;
    viewport.update(displacedVibration(frame,rows[+choose.value],strength.valueAsNumber,phase),-1,[],{renderMode:'atoms',projection:'orthographic'});
  }
  function plot() {
    if (!rows.length) return;
    const ir=withIr();
    const inKm=ir && rows.filter(row=>Number.isFinite(row.intensity)).every(row=>row.intensityUnit==='km/mol');
    const data=rows.slice().sort((a,b)=>a.frequency-b.frequency).flatMap(row=>{
      const y=ir ? row.intensity : 1;
      return y===undefined ? [] : [{x:row.frequency,y:0},{x:row.frequency,y},{x:row.frequency,y:0}];
    });
    drawing=paintOutcarPlot(figure,{rows:data,axis:{label:'波数（cm⁻¹）',value:row=>row.x},
      curves:[{unit:ir ? inKm ? 'IR 强度（km/mol）' : 'IR 强度（输出原值）' : '模态位置',color:plotColors[0],value:row=>row.y}],
      active:rows[+choose.value]?.frequency});
    const row=rows[+choose.value];
    modeInfo.textContent=row ? '模态 '+row.id+' · '+row.frequency+' cm⁻¹'+(row.frequency<0 ? ' · 虚频' : '')+
      (ir && Number.isFinite(row.intensity) ? ' · IR '+row.intensity+(row.intensityUnit==='km/mol' ? ' km/mol' : '（输出原值）') : '')+
      (!row.vectors ? ' · 配套 Molden 模态文件可用于播放。' : ' · 动画振幅仅用于显示。') : '';
  }
  function describe() {
    const count=rows.length+' 个模态 · '+rows.filter(row=>row.frequency<0).length+' 个虚频。';
    status.textContent=[count+(!withIr() ? '没有可辨认的非零 IR 强度，默认显示等高频率棒图。' : ''),warning].filter(Boolean).join(' · ');
  }
  function clearResults() {
    pause();version++;rows=[];groups=[];model=frame=drawing=undefined;source=warning='';
    options(run,[]);options(choose,[]);modeInfo.textContent='';
    confirmIr.checked=false;
    run.disabled=animate.disabled=confirmIr.disabled=dat.disabled=png.disabled=tools.hidden=geometry.hidden=true;
  }
  function changed() {
    clearResults();status.textContent='文件已更改，请读取当前选择。';
  }
  for (const field of [molden.path,molden.dropdown,log.path,log.dropdown]) {
    field.addEventListener('input',changed);field.addEventListener('change',changed);
  }
  function present() {
    pause();frame=model?.frame;rows=model?.rows ?? groups[+run.value] ?? [];
    options(choose,rows.map((row,i)=>[String(i),'#'+row.id+' · '+row.frequency+' cm⁻¹'+(row.frequency<0 ? ' · 虚频' : '')]));
    run.disabled=Boolean(model) || groups.length<2;
    geometry.hidden=!frame;animate.disabled=!frame;tools.hidden=dat.disabled=png.disabled=!rows.length;
    confirmIr.checked=false;confirmIr.disabled=!rows.some(row=>Number.isFinite(row.intensity));
    paintMode();if (frame) viewport.fit();plot();describe();
  }
  async function load() {
    if (pending) return;
    clearResults();
    const first=molden.value(),second=log.value(),request=version;
    if (!first && !second) {status.textContent='请选择日志或 Molden 模态文件。';return;}
    pending=true;loadBtn.disabled=true;status.textContent='';
    try {
      const [structure,text]=await Promise.all([first && readText(first),second && readText(second)]);
      if (disposed || version!==request) return;
      if (text?.trim()) groups=parseCp2kVibrationLog(text);
      if (structure?.trim()) model=parseMoldenVibration(structure);
      if (!model && !groups.length) throw Error('所选振动文件为空，请核对后重新读取。');
      if (first && !model) warning='Molden 文件为空，当前仅显示频率日志数据。';
      if (second && !groups.length) warning='频率日志为空，当前仅显示 Molden 数据。';
      if (model && groups.length) {
        try {model=joinVibrationData(model,groups);}
        catch(error) {groups=[];warning=error.message+' · 当前显示 Molden 数据。';}
      }
      source=[model && first,groups.length && second].filter(Boolean).join(' | ');
      options(run,groups.map((group,i)=>[String(i),'第 '+(i+1)+' 段 · '+group.length+' 个模态']));
      if (groups.length) run.value=String((model?.logSegment ?? groups.length)-1);
      present();
    } catch(error) {if (!disposed && request===version) {clearResults();status.textContent=error.message;}}
    finally {pending=false;loadBtn.disabled=false;}
  }
  async function save(image) {
    if (!rows.length) return;
    const active=rows;
    try {
      if (image) {
        const blob=await canvasPng(figure);
        if (!disposed && active===rows) await saveChart({kind:'cp2k-vibration',format:'png',blob});
      } else await saveDat('vibration',vibrationDat(rows,source,withIr(),groups.length ? +run.value+1 : undefined));
    } catch(error) {if (!disposed && active===rows) status.textContent=error.message;}
  }
  function selectMode() {pause();paintMode();plot();}
  choose.onchange=selectMode;run.onchange=present;confirmIr.onchange=()=>{plot();describe();};
  bindCp2kBrush(figure,()=>drawing,x=>{
    if (!rows.length) return;
    const nearest=rows.reduce((best,row)=>Math.abs(row.frequency-x)<Math.abs(best.frequency-x) ? row : best);
    choose.value=String(rows.indexOf(nearest));selectMode();
  },()=>{},()=>{});
  const close=open(()=>{disposed=true;pause();observer.disconnect();viewport.dispose();});
  if (initial) {
    const entry=/\.(?:mol|molden)$/i.test(initial) ? molden : log;
    entry.path.value=initial;void load();
  }
  return close;
}
