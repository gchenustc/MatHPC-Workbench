import {velocityStart,velocityStartLabel,showVelocityStart} from './potential-start-view.mjs';
import {fileSaveMessage,requestBlobDownload} from './save-receipt.mjs';
import {parentInfo,showDiagnostics} from './potential-workflow-view.mjs';
import {mountReplicas} from './potential-replica-view.mjs';
import {mountWatch} from './potential-watch-view.mjs';
import {mountEndpoints} from './potential-endpoint-view.mjs';
import {mountReview} from './potential-review-view.mjs';
import {mountRegions} from './potential-regions-view.mjs';
import {energyGrid,mountSurfaceMap} from './potential-surface-map.mjs';
import {mountStudyTables} from './potential-data-view.mjs';
import {showRunConditions} from './potential-run-details.mjs';
import {showOutputDialog} from './potential-output-view.mjs';
import {createResultNotices} from './potential-notices.mjs';
import {samplingWarnings} from './potential-ensemble-evidence.mjs';
import {hasDynamicsSeries,potentialMdStudy} from './potential-md-study.mjs';
import {chartOptions,makeCurve,statusText as statusLabel,primaryCurve} from './potential-curves.mjs';
import {resultFacts,showAnisotropy} from './potential-insights.mjs';
import {createModeView} from './potential-modes-view.mjs';
import {researchUI,setQuantityOptions,prettyNumber as fmt,setNote} from './research-ui.mjs';
import {wulffView} from './potential-materials-shape.mjs';
import {sciencePlot} from './science-plot.mjs';
import {forceView} from './energy-figures.mjs';
import {energyXyz,pressureFactor} from './energy-calculator.mjs';
import {compareForces} from './energy-plan.mjs';
import {potentialUnitGuide} from './lammps-input-units.mjs';
import {saveResult,resultName,resultTables,resultPrediction,resultDat,writeResultFolder} from './potential-results.mjs';

export function downloadText(doc,name,text,type='text/plain'){
  return requestBlobDownload(doc.defaultView,name,new Blob([text],{type:type+';charset=utf-8'}));
}
export function resultFrame(packet,k){
  const r=resultPrediction(packet,k);
  return {...r.frame,...(r.timeFs!=null?{velocityUnit:'angstrom/fs'}:{}),
    atoms:r.frame.atoms.map(a=>({...a,position:a.position.slice(),...(a.velocity?{velocity:a.velocity.slice()}:{})}))};
}
export function mountPotentialResult(host,p,{signal,useFrame,applyFrame,applyLabel,lammpsUnits,saveChart,saveText,initialIndex=0,initialTrace,openAnother,continueFrom,reuseStart}={}){
  const ui=researchUI(host.ownerDocument),{el,tr,btn,row,ref,input,select,doc,win}=ui;
  const base=resultName(p),tables=resultTables(p),opts=chartOptions(ui,p,tables);
  const statusText=value=>statusLabel(value,tr);
  const alert=ref(el('div','pw-message'),'resultMessage');alert.setAttribute('role','status');alert.hidden=true;
  let feedbackRevision=0;
  const notify=(message,error=false)=>{feedbackRevision++;setNote(alert,message,error);};
  const action=(label,key,fn,cls='plain')=>btn(label,key,async e=>{
    const b=e.currentTarget;b.disabled=true;
    notify('');
    const revision=feedbackRevision;
    const active=()=>revision===feedbackRevision&&!signal?.aborted;
    try{
      const message=await fn();
      if(active()&&typeof message==='string')notify(message);
    }catch(error){
      if(active())error.name==='AbortError'?notify(tr('已取消。','Cancelled.')):notify(ui.english&&error.english?error.english:error.message,true);
    }
    finally{b.disabled=false;}
  },cls);
  const exportAction=(label,key,fn,cls)=>action(label,key,async()=>fileSaveMessage(await fn(),tr),cls);
  const primary=exportAction(tr('保存结果包','Save .mhresult'),'saveResult',()=>saveResult(p,win),'primary');
  const report=exportAction(tr('离线报告','Offline report'),'report',async()=>{
    const {potentialReport}=await import('./potential-report.mjs');
    return downloadText(doc,base+'.html',potentialReport(p,{english:ui.english}),'text/html');
  });
  const dataKey=select('dataKey',Object.keys(tables).map(k=>[k,k+'.dat']),'thermo');
  dataKey.setAttribute('aria-label',tr('结果表','Data table'));
  const write=(name,text)=>saveText?saveText(name,text):downloadText(doc,name,text);
  const data=exportAction(tr('导出表格','Export DAT'),'saveDat',()=>write(base+'-'+dataKey.value+'.dat',resultDat(tables[dataKey.value],dataKey.value)));
  const xyz=exportAction(tr('当前结构','Current geometry'),'savePoint',()=>write(base+'-'+(index+1)+'.xyz',energyXyz(r,r)));
  const trajectory=exportAction(tr('全部帧','All frames'),'saveAll',()=>write(base+'-trajectory.xyz',p.rows.map(o=>energyXyz(resultPrediction(p,o.index),o)).join('')));
  const extra=el('details','pw-fold');
  extra.append(el('summary','',tr('更多导出','More exports')));
  const files=row(dataKey,data,xyz,trajectory);
  if(win.showDirectoryPicker)files.append(action(tr('保存为目录','Save as folder'),'saveFolder',async()=>{
    const dir=await win.showDirectoryPicker({mode:'readwrite'});
    return tr('已保存到新目录 ','Saved to new folder ')+await writeResultFolder(p,dir);
  }));
  extra.append(files,el('p','pw-sub',tr('力为原始模型预测，应力以拉伸为正，压力以压缩为正。','Forces are raw model predictions. Tension is positive for stress and compression for pressure.')));

  const grid=energyGrid(p);
  if(grid)opts.unshift({key:'map',label:tr('二维相对能量图 (eV)','Relative energy map (eV)')});
  const stats=el('section','pw-stats'),plotKey=select('resultCurve',[]);
  const grouped=opts.length>12&&(hasDynamicsSeries(p,0)||!!tables.elastic_tangent);
  const defaultKey=grid?'map':primaryCurve(p,opts);
  const compare=initialTrace?.comparison;
  if(compare)opts.unshift(initialTrace);
  const updateOptions=(key,inScope=true)=>{
    const list=opts.filter(o=>!o.comparison||inScope);
    setQuantityOptions(plotKey,list.map(o=>[o.key,o.label,grouped?(o.group??tr('常用','Common')):null]),
      list.some(o=>o.key===key)?key:defaultKey);
  };
  updateOptions(initialTrace?.key);
  plotKey.setAttribute('aria-label',tr('纵轴','Quantity'));
  const tensor=select('elasticComponent',[]),lastComponent=new Map();
  tensor.hidden=true;
  tensor.setAttribute('aria-label',tr('弹性分量','Elastic component'));
  tensor.title=tr('Cij 为应力 i 对应变 j 的响应。','Cij is the response of stress i to strain j.');
  const results=el('div','pw-result-grid'),view=el('section','pw-card pw-view'),info=el('section','pw-card pw-info-panel');
  const figure=action(tr('科研绘图','Plot studio'),'plotStudio',async()=>{
    const {showFigureStudio}=await import('./figure-studio.mjs');
    if(!signal?.aborted&&plot.model())showFigureStudio(doc,{...plot.model(),kind:'data'},saveChart,host.closest('dialog')??doc.body);
  });
  const exportChoice=action(tr('自选输出','Export selection'),'exportSelection',()=>{
    pause();
    showOutputDialog(ui,p,{current:index,tables,write,signal,parent:host.closest('dialog')??doc.body,notify});
  });
  const toolbar=row(primary,exportChoice,report);
  if(continueFrom)toolbar.append(btn(tr('下一步','Next step'),'continueFrom',()=>{
    pause();modes.pause();continueFrom(index);
  },'primary'));
  if(applyFrame)toolbar.prepend(action(applyLabel||tr('应用到工作副本','Apply to working copy'),'applyResult',()=>applyFrame(resultFrame(p,index))));
  if(openAnother)toolbar.append(btn(tr('打开结果','Open result'),'openAnother',openAnother,'plain'));
  const control=el('div','pw-bar'),track=el('div','pw-timeline');
  const segment=select('resultSegment',p.segments.map(s=>[String(s.segment),
    (p.settings.mode==='seedReplicas'&&Number.isInteger(p.settings.seedList?.[s.segment])?tr('种子 ','Seed ')+p.settings.seedList[s.segment]:
      p.settings.mode==='trajectoryWatch'?(s.segment?tr('抽查 ','Check ')+s.segment:tr('主势','Primary')):s.segment+1)+' · '+p.models.find(m=>m.id===s.modelId).name+' · '+statusText(s.status)]));
  segment.setAttribute('aria-label',tr('模型与分段','Model and segment'));
  const frameLabel=ref(el('strong',''),'frameLabel');
  if(useFrame)toolbar.append(btn(tr('沿用此帧','Use this frame'),'useResult',()=>useFrame(resultFrame(p,index),index),'plain'));
  let startInfo=null;
  const initial=btn('','velocityStartInfo',()=>{
    if(!startInfo)return;
    pause();modes.pause();
    showVelocityStart(ui,p,startInfo,{write,base,reuse:reuseStart,signal});
  },'pw-link');
  initial.title=tr('查看、导出或沿用起步速度','Inspect, export or reuse starting velocities');
  const conditions=btn(tr('计算条件','Run settings'),'showConditions',()=>{
    pause();modes.pause();showRunConditions(ui,p,signal);
  },'pw-link');
  const position=row(segment,frameLabel,conditions,initial);
  if(!p.tables.electronic_dos&&!p.tables.optical_peaks)position.append(btn(tr('稳定性检查','Stability checks'),'stabilityCheck',()=>{
    pause();modes.pause();showDiagnostics(ui,p,index,move);
  },'pw-link'));
  control.append(position,toolbar);
  const seek=input('range','resultSeek',{min:0,max:p.rows.length-1,step:1,value:0});
  seek.setAttribute('aria-label',tr('帧号','Frame'));
  const play=btn(tr('播放','Play'),'resultPlay',toggle);
  const prev=btn('‹','prevResult',()=>{pause();move(index-1);});
  const next=btn('›','nextResult',()=>{pause();move(index+1);});
  prev.setAttribute('aria-label',tr('上一帧','Previous frame'));next.setAttribute('aria-label',tr('下一帧','Next frame'));
  track.append(play,prev,seek,next);track.hidden=p.rows.length===1;
  const picked=ref(el('p','pw-pick'),'pickedAtom'),modelNote=ref(el('div','pw-result-notes'),'resultWarnings');
  const notices=createResultNotices(ui,modelNote,pause);
  const badge=ref(el('div','pw-compare'),'forceCompare');
  const forceHost=el('div','pw-force'),viewer=forceView(ui,forceHost,atom=>{selected=atom;drawPick();});
  const plot=sciencePlot(ui,{key:'potentialPlot',signal,onPick:({c,j})=>{
    const i=c.refs?.[j];if(Number.isInteger(i)){
      pause();move(i);
      if(plotKey.value.startsWith('magnetic_sites.')&&Number.isInteger(c.x[j])&&c.x[j]>=1&&c.x[j]<=r.frame.atoms.length){selected=c.x[j]-1;drawPick();}
    }
  }});
  view.append(forceHost,picked);
  const map=grid&&mountSurfaceMap(ui,grid,signal,k=>{pause();move(k);});
  const equilibration=action(tr('平衡性','Equilibration'),'mdPotential',async()=>{
    pause();modes.pause();
    const study=potentialMdStudy(p,tables,index,opts.find(o=>o.key===plotKey.value),tr);
    if(!study)return;
    const {showMdStudy}=await import('./md-study.mjs');
    if(signal?.aborted||!host.isConnected)return;
    showMdStudy(doc,{...study,signal,parent:host.closest('dialog')??doc.body,
      locate:k=>{pause();move(k);},saveChart,save:(kind,text)=>write(base+'-'+kind+'.dat',text)});
  },'pw-link');
  equilibration.title=tr('按阶段检查实测量。选中目标温压或调压试探时，统计该阶段保存的温度或瞬时压力。',
    'Check each stage separately. Targets and volume trials use the saved temperatures or instantaneous pressures for that stage.');
  info.append(row(plotKey,tensor,equilibration,figure),plot.box);
  if(map)info.append(map.root);
  info.append(badge,modelNote);
  results.append(view,info);
  const studyTables=mountStudyTables(ui,p,k=>{pause();move(k);},tables);
  const modes=createModeView(ui,p,{signal,useFrame,pauseFrames:pause});
  const directions=showAnisotropy(ui,p,signal);
  const focusSite=(k,site)=>{pause();move(k);selected=site-1;drawPick();};
  const followChart=metric=>{
    const opt=opts.find(o=>o.metric===metric);
    if(opt){plotKey.value=opt.key;drawChart();}
  };
  const replicas=mountReplicas(ui,p,k=>{pause();move(k);},followChart);
  const watch=mountWatch(ui,p,focusSite);
  const endpoints=mountEndpoints(ui,p,focusSite,followChart);
  const review=mountReview(ui,p,focusSite,exportAction,text=>write(base+'-review.xyz',text));
  const regions=mountRegions(ui,p,k=>{pause();move(k);});
  const shape=p.settings.mode==='wulffShape'?[wulffView(ui,p)]:[];
  host.replaceChildren(control,alert,stats,track,...shape,...(regions?[regions.root]:[]),...(review?[review.root]:[]),...(endpoints?[endpoints.root]:[]),...(watch?[watch.root]:[]),...(replicas?[replicas.root]:[]),results,modes.root,directions,studyTables,...parentInfo(ui,p),extra);
  let r,index=-1,selected=0,timer,chart;
  function pause(){win.clearInterval(timer);timer=null;play.textContent=tr('播放','Play');}
  function toggle(){
    modes.pause();
    if(timer){pause();return;}
    const seg=p.segments[r.segment],last=seg.start+seg.count-1;
    if(index===last)move(seg.start);
    play.textContent=tr('暂停','Pause');
    timer=win.setInterval(()=>{if(index>=last)pause();else move(index+1);},165);
  }
  function drawPick(){
    const a=r.frame.atoms[selected],force=r.forces[selected];
    picked.textContent=a.element+' #'+a.id+' · F = ('+force.map(x=>fmt(x,5)).join(', ')+') eV/Å'+
      (r.magmoms?' · |m| '+fmt(r.magmoms[selected],6)+' μB':'')+
      (r.energies?' · '+tr('位点能 ','Site energy ')+fmt(r.energies[selected],7)+' eV':'');
    viewer.update(r,selected,true);
  }
  let curveIssue;
  function drawChart(){
    if(curveIssue&&alert.textContent===curveIssue)notify('');
    curveIssue=null;
    const opt=opts.find(o=>o.key===plotKey.value)??opts[0];
    tensor.hidden=!opt.components;
    if(opt.components){
      const family=opt.table==='elastic_stress'?'strain':'coefficient';
      const remembered=lastComponent.get(family);
      const component=opt.components.find(([key])=>key===remembered)?.[0]??opt.components[0][0];
      if(tensor.dataset.source!==opt.table){
        setQuantityOptions(tensor,opt.components,component);
        tensor.dataset.source=opt.table;
      }
      tensor.value=component;
      tensor.onchange=()=>{lastComponent.set(family,tensor.value);drawChart();};
    }
    const mapped=opt.key==='map';
    plot.box.hidden=figure.hidden=mapped;
    if(map)map.root.hidden=!mapped;
    if(mapped){chart=null;map.select(index);return;}
    chart=makeCurve(ui,p,tables,opt.components?{...opt,component:tensor.value}:opt,r.segment,
      message=>{curveIssue=message;notify(message,true);});
    if(chart&&opt.key===initialTrace?.key){
      const {xLabel}=chart;
      chart.describe=({c,j,x,y})=>initialTrace.memberLabel+' · '+tr('帧 ','Frame ')+(c.refs[j]+1)+
        ' · '+xLabel+' '+fmt(x,7)+' · '+fmt(y,8)+' '+initialTrace.unit;
    }
    plot.set(chart);figure.disabled=!chart;mark();
  }
  function mark(){
    if(!chart)return;
    chart.vlines=[];
    for(const [i,c] of chart.curves.entries()){
      const j=c.refs.indexOf(index);
      if(j>=0&&j!==c.refs.lastIndexOf(index))continue;
      if(j>=0){
        chart.vlines=[{value:c.x[j]}];
        if(plotKey.value===initialTrace?.key)plot.focusAt(i,j);
        break;
      }
    }
    if(!chart.vlines.length&&plotKey.value===initialTrace?.key)plot.clearPick();
    plot.redraw();
  }
  function move(k){
    if(k<0||k>=p.rows.length)return;
    const lastSegment=r?.segment;
    index=k;r=resultPrediction(p,k);seek.value=String(k);segment.value=String(r.segment);modes.update(k);regions?.update(k);review?.update(k);endpoints?.update(k);watch?.update(k);replicas?.update(k);
    const seg=p.segments[r.segment];
    if(lastSegment!==r.segment){
      equilibration.hidden=!hasDynamicsSeries(p,r.segment);
      startInfo=velocityStart(p,r.segment);
      initial.hidden=!startInfo;
      initial.textContent=startInfo?velocityStartLabel(tr,startInfo.source):'';
    }
    play.disabled=seg.count<2;prev.disabled=k<=0;next.disabled=k>=p.rows.length-1;
    if(lastSegment!==r.segment||selected>=r.forces.length)selected=r.maxIndex;
    frameLabel.textContent=r.composition+' · '+tr('帧 ','Frame ')+(k+1)+' / '+p.rows.length+
      (r.stage!=null?' · '+tr('阶段 ','Stage ')+r.stage:'')+
      (r.reactionDistance!=null?' · '+fmt(r.reactionDistance,5)+' Å':'')+
      (r.timeFs!=null?' · '+fmt(r.timeFs,7)+' fs':p.settings.mode==='scan'?' · '+fmt(r.percent,6)+'%':'');
    const momentStats=r.magmoms?[[tr('最大局域磁矩','Peak site |m|'),Math.max(...r.magmoms),'μB'],
      [tr('平均磁矩大小','Mean |m|'),r.magmoms.reduce((a,b)=>a+b,0)/r.magmoms.length,'μB']]:[];
    const entries=[...momentStats,...resultFacts(p,k,tr),...((p.tables.electronic_dos||p.tables.optical_peaks||regions||endpoints)?[]:[[tr('势能','Potential'),r.energy,'eV'],[tr('每原子','Per atom'),r.meanEnergy,'eV'],
      [tr('最大力','Max force'),r.maxForce,'eV/Å'],[tr('静态压力','Static P'),r.pressure,'GPa'],
      [tr('温度','Temperature'),r.temperature,'K'],[tr('热浴温度','Bath T'),r.targetTemperature,'K'],
      [tr('瞬时压力','Instant P'),r.instantPressure,'GPa'],[tr('目标压力','Target P'),r.targetPressure,'GPa'],
      [tr('体积','Volume'),r.volume,'Å³'],[tr('焓','Enthalpy'),r.enthalpy,'eV']])];
    stats.replaceChildren(...entries.filter(([,v])=>v!=null).map(([label,v,unit])=>{
      const box=el('div','pw-stat');box.append(el('span','pw-sub',label),el('strong','',typeof v==='string'?v:fmt(Math.abs(v)<1e-13?0:v,6)),el('small','',unit));return box;
    }));
    // A temporary comparison zero must never leak into another independent run
    // or a different composition in a fixed-input batch.
    if(compare){
      const inScope=compare.segment==null?compare.values.has(index):compare.segment===r.segment;
      if(inScope!==!!plotKey.querySelector('option[value="'+initialTrace.key+'"]')){
        const previous=plotKey.value;
        updateOptions(previous,inScope);
        if(previous!==plotKey.value)chart=null;
      }
    }
    if(!chart||lastSegment!==r.segment&&p.segments.length>8)drawChart();else mark();
    drawPick();
    badge.hidden=true;
    if(!watch&&p.segments.length===2&&p.models.length===2){
      const b=p.segments[1-r.segment],i=k-seg.start;
      if(i<b.count)try{
        const diff=compareForces(r,resultPrediction(p,b.start+i));
        badge.textContent=tr('同构型力差 RMS ','Force difference on same geometry, RMS ')+fmt(diff.rms,6)+' eV/Å'+
          (diff.pressure!=null?' · |ΔP| '+fmt(diff.pressure,6)+' GPa':'');
        badge.hidden=false;
      }catch{/* Do not compare forces for different geometries. */}
    }
    const delta=p.settings.mode==='relax'?'ΔE '+fmt(r.energy-p.rows[seg.start].energy,7)+' eV · ΔFmax '+
      fmt(r.maxForce-resultPrediction(p,seg.start).maxForce,6)+' eV/Å':'';
    const convergence=['completed','converged'].includes(seg.status)?'':
      tr('此段未确认收敛','Convergence unconfirmed')+' · '+statusText(seg.status);
    notices({warnings:samplingWarnings(p,r.warnings,r),convergence,delta,units:potentialUnitGuide(lammpsUnits,r,tr)});
  }
  plotKey.onchange=drawChart;
  seek.oninput=()=>{pause();move(seek.valueAsNumber);};
  segment.onchange=()=>{pause();move(p.segments[+segment.value].start);};
  signal?.addEventListener('abort',()=>{pause();viewer.dispose();},{once:true});
  move(initialIndex);
  return {move,pause(){pause();modes.pause();}};
}
