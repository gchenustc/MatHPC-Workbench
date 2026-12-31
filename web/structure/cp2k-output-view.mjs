import {velocityKind,velocityProfiles,velocityProfileLabel,velocityUnits,velocityHint,velocitySummary,velocityEvidence,velocityCadencePanel,velocityRoleError,exactVelocityName} from './cp2k-velocity-view.mjs';
import {openLogStudy} from './log-study.mjs';
import {readLogExcerpt} from './case-links.mjs';
import {rowPoint,matchesPoint} from './case-ledger.mjs';
import {actionIcon,plotWidthControl} from './analysis-ui.mjs';
import {showReview,cp2kScfEvidence,cp2kWavefunction,cp2kWavefunctionDat} from './result-review.mjs';
import {cp2kDat,cp2kView,foundCurves} from './cp2k-series.mjs';
import {velocityEvidenceFile} from './cp2k-velocity.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {cp2kCoverage} from './cp2k-timeline.mjs';
import {mountCp2kInspector} from './cp2k-inspect-view.mjs';
import {openCp2kTimeline} from './cp2k-timeline-view.mjs';
import {openCp2kPdos} from './cp2k-pdos.mjs';
import {openCp2kNebResult} from './cp2k-neb-view.mjs';
import {bindCp2kBrush,cp2kManualUnit,cp2kSourceState,readSavedCp2kSource,cp2kSpanLabel,sameCp2kVersion} from './cp2k-analysis-state.mjs';
import {observeCanvasResize} from './canvas-resize.mjs';
import {figureStudioButton} from './analysis-figure.mjs';
import {tabularCurve} from './plot-data.mjs';

const finite=Number.isFinite;
const formatValue=value=>finite(value) ? Number(value.toPrecision(8)).toString() : '—';
const fileTypes=[
  ['auto','按表头识别'],['force-xyz','力轨迹（CP2K XYZ）'],[velocityKind,'速度轨迹（CP2K XYZ）'],['trajectory','坐标轨迹（XYZ / PDB）']
];
const typeNames={log:'主日志',ener:'热力学',cell:'晶胞',stress:'应力',blocks:'数据表','force-xyz':'力轨迹',[velocityKind]:'速度轨迹',trajectory:'坐标轨迹'};

export function mountCp2kOutput(container,{path,caseLink,initialFocus,read,list,close,onAudit,saveDat,saveChart,openTrajectory,openInitial,openNext,resolvePath,readText,readSchedule,readRestart,readInitialCell,openAdvanced,sessionKey}) {
  const doc=container.ownerDocument, win=doc.defaultView;
  const el=(tag,cls='',text='')=>Object.assign(doc.createElement(tag),{className:cls,textContent:text});
  const btn=(text,fn,cls='')=>{
    const button=el('button',cls,text);button.type='button';button.addEventListener('click',fn);return actionIcon(button,text);
  };
  const field=(text,control)=>{
    const label=el('label','vout-field');label.append(el('span','',text),control);return label;
  };
  function options(control,entries,value=control.value) {
    control.replaceChildren(...entries.map(([key,label])=>Object.assign(el('option','',label),{value:key})));
    if (entries.some(([key])=>key===value)) control.value=value;
  }
  const root=el('section','vout cp2k-output');
  const head=el('header','vout-header'), title=el('div','vout-file'), actions=el('div','vout-actions');
  title.append(el('h1','','CP2K 计算分析'),el('p','vout-path',path));
  const refresh=btn('刷新',()=>void begin()), leave=btn('关闭分析',close);
  const saveSession=btn('保存分析会话',storeSession);
  const forgetSession=btn('删除已保存会话',deleteSession);
  saveSession.hidden=!sessionKey;forgetSession.hidden=true;
  let closeAux;
  const timeline=btn('续跑与算例对比',()=>{
    closeAux?.();
    closeAux=openCp2kTimeline(root,{path,entries,checkRole,velocityPlan,read:(name,...args)=>read(resolvePath ? resolvePath(name) : name,...args),
      saveDat,readRestart,initial:timelineState,onState:value=>{timelineState=value;},saveSession:sessionKey && storeSession,
      openFrame:openTrajectory && ((target,row)=>openTrajectory(target,{...row,time:row.rawTime},{input:'',coordinates:'',cell:''}))});
  });
  const pdos=btn('投影态密度',()=>{
    closeAux?.();
    closeAux=openCp2kPdos(root,{entries,readText,saveDat,saveChart});
  });
  const neb=btn('NEB 能量剖面',()=>{
    closeAux?.();
    closeAux=openCp2kNebResult(root,{bands:main.data.runs[+runSelect.value].bands,entries,read,saveDat,
      openFrame:openTrajectory && ((target,row,task)=>openTrajectory(target,row,geometrySelection(),task))});
  });
  const advanced=el('select');
  const more=btn('打开扩展分析',async()=>{
    if (!openAdvanced || !advanced.value) return;
    more.disabled=true;
    try {
      closeAux?.();
      const vibrational=/VIBRATIONAL_ANALYSIS|NORMAL_MODES/i.test(main?.data.runs[+runSelect.value]?.meta?.type ?? '');
      const close=await openAdvanced(advanced.value,advanced.value==='vibration' && vibrational ? path : undefined,geometrySelection());
      if (disposed) close?.();else closeAux=close;
    } catch(error) {if (!disposed) note.textContent=error.message;}
    finally {more.disabled=false;}
  });
  options(advanced,[['volume','CUBE 三维场'],['vibration','振动与红外谱'],['meta','增强采样与自由能']]);
  pdos.hidden=!readText;neb.hidden=true;
  const review=btn('结果可信度检查',()=>{
    if (!main) return;
    const i=+runSelect.value,run=main.data.runs[i];
    const trajectory=storage.find(item=>item.run===i && item.data.kind==='trajectory' && item.data.runs.length===1);
    const series=trajectory && (dataset.value==='steps' && viewInfo || cp2kView(main,storage,i));
    const match=series?.matches.get(trajectory.key);
    const linked=match && {...match,seriesCount:series.rows.length,covered:series.rows.reduce((n,row)=>n+Number(row.trajectorySource===trajectory.key),0)};
    showReview(root,'CP2K',{run,segment:i+1,previous:main.data.runs[i-1],linked,mainLog:main.data.kind==='log',reading:busy});
  });
  review.className='review-results';
  if(onAudit)actions.append(btn('输出核查',onAudit,'rs-open-output-audit'));
  actions.append(review,timeline,pdos,neb,...(openAdvanced ? [field('扩展分析',advanced),more] : []),refresh,saveSession,forgetSession,leave);
  head.append(title,actions);
  const progressPanel=el('div','vout-load'), note=el('p','vout-status'), progress=el('progress');
  progress.max=1;progress.hidden=true;note.setAttribute('role','status');progressPanel.append(note,progress);
  const sources=el('details','vout-panel');sources.open=true;
  const sourceLine=el('p','vout-caption'), files=el('select'), fileKind=el('select'), forceUnits=el('select');
  options(fileKind,fileTypes);
  options(forceUnits,[['unknown','未确认'],['Ha/bohr','Ha/bohr'],['eV/Å','eV/Å']]);
  const forceUnitField=field('力轨迹单位',forceUnits);forceUnitField.hidden=true;
  const velocityUnit=el('select');
  options(velocityUnit,velocityUnits);
  const velocityField=field('速度单位',velocityUnit), velocityHelp=el('p','output-check-note',velocityHint);
  const nativeVelocity=el('select');
  options(nativeVelocity,velocityProfiles);
  const nativeVelocityField=field(velocityProfileLabel,nativeVelocity);
  function chooseKind(){
    forceUnitField.hidden=fileKind.value!=='force-xyz';
    nativeVelocityField.hidden=velocityHelp.hidden=velocityField.hidden=fileKind.value!==velocityKind;
  }
  chooseKind();
  const attach=btn('读取配套文件',()=>void addFile(files.value,fileKind.value,false),'primary');
  const declared=btn('读取日志列出的文件',()=>void readDeclared());
  const sourceTools=el('div','vout-actions');
  const attachedList=el('ul','vout-caption');
  sourceTools.append(field('同目录文件',files),field('文件类型',fileKind),forceUnitField,velocityField,nativeVelocityField,attach,declared);
  sources.append(el('summary','','数据来源'),sourceLine,sourceTools,velocityHelp,attachedList);
  function resetSourceUnits() {
    forceUnits.value=velocityUnit.value='unknown';
    nativeVelocity.value='';
  }
  fileKind.addEventListener('change',()=>{resetSourceUnits();chooseKind();});
  const geometry=el('details','vout-panel');
  const geometryTools=el('div','vout-actions');
  const inputPath=Object.assign(el('input'),{type:'text',placeholder:'例如 project.inp'});
  const coordinatesPath=Object.assign(el('input'),{type:'text',placeholder:'自动读取输入内的坐标'});
  const cellPath=Object.assign(el('input'),{type:'text',placeholder:'变晶胞轨迹可关联 .cell'});
  const inputOptions=el('datalist');inputOptions.id='cp2k-structure-inputs';
  inputPath.setAttribute('list',inputOptions.id);
  const geometryState=el('p','vout-caption');
  const coverage=el('details','vout-panel');
  const coverageBody=el('div','cp2k-scan-table output-check-scroll');
  // A wide audit table must not size the outer <details> grid track.
  coverageBody.style.contain='inline-size';coverageBody.tabIndex=0;
  const selectPlanned=btn('选择输入声明的速度文件',()=>{
    const name=exactVelocityName(declaredSchedule.find(plan=>plan.name==='速度轨迹'));
    if (busy || !entries.some(item=>item.name===name)) return;
    files.value=name;fileKind.value=velocityKind;resetSourceUnits();chooseKind();
    attach.disabled=false;velocityUnit.focus();
  });
  selectPlanned.hidden=true;
  coverage.append(el('summary','','写出设置与实际覆盖'),selectPlanned,coverageBody);
  coverage.addEventListener('toggle',()=>{if (coverage.open) drawCoverage();});
  sources.append(coverage);
  const firstStructure=btn('打开输入中的结构',()=>void showInitial());
  geometryTools.append(field('CP2K 输入文件',inputPath),field('独立坐标路径（可选）',coordinatesPath),
    field('逐帧晶胞路径（可选）',cellPath),firstStructure);
  if (readSchedule) geometryTools.append(btn('读取输入的写出设置',()=>void showSchedule()));
  geometry.append(el('summary','','结构关联'),geometryTools,inputOptions,
    win.rdtReading?.hint('路径与编号',['相对路径从日志所在目录查找。固定编号以输入结构的原子顺序为准。',
      'Relative paths start in the log directory. Fixed indices follow the input atom order.'])
      ?? el('p','vout-caption','相对路径从日志所在目录查找。固定编号以输入结构的原子顺序为准。'),geometryState);
  const restartFiles=el('select'), wfnFiles=el('select'), nextMode=el('select');
  const nextState=el('p','vout-caption');
  const nextSection=el('details','vout-panel');
  if (openNext) {
    const nextTools=el('div','vout-actions');
    options(nextMode,[['ENERGY_FORCE','结构 → 单点能量与力'],['ENERGY','结构 → 单点能量'],
      ['MD','结构 → 新建 MD'],['continue','MD 续跑（继承速度和计步）']]);
    nextTools.append(field('选定的 .restart',restartFiles),field('波函数（可选）',wfnFiles),field('下一步任务',nextMode),
      btn('生成下一步输入',()=>void generateNext(),'primary'));
    nextSection.append(el('summary','','从结果生成下一步'),nextTools,nextState);
  }
  const content=el('div','vout-chart');
  const header=el('div','vout-chart-head'), metadata=el('p','vout-caption'), matchNotes=el('p','vout-caption');
  const runSelect=el('select'), dataset=el('select'), axisChoice=el('select'), quantity=el('select');
  header.append(field('运行段',runSelect),field('数据组',dataset),field('横轴',axisChoice),field('绘图项目',quantity));
  const legend=el('div','vout-legend'), canvas=el('canvas','vout-plot');
  canvas.setAttribute('aria-label','CP2K 数据曲线');
  const empty=el('p','vout-caption','当前数据组没有可以绘制的数值。');
  const cursor=Object.assign(el('input'),{type:'range',min:'0',max:'0',value:'0'});
  const cursorLabel=field('定位数据记录',cursor);
  const rowInfo=el('p','vout-reading');
  const exports=el('div','vout-actions');
  const save=btn('导出当前曲线 DAT',()=>void exportDat(false),'primary');
  const saveAll=btn('导出全部列 DAT',()=>void exportDat(true));
  const image=btn('导出图表 PNG',()=>void exportImage());
  const visibleDat=btn('导出可见区间 DAT',()=>void exportDat(false,true));
  const resetRange=btn('显示全范围',()=>{chartRange=undefined;paint();statusRow();});
  const rangeInfo=el('p','vout-caption');
  const chartGuide=win.rdtReading?.hint('读图操作',['在图上横向拖动可缩放，单击可定位数据记录。',
    'Drag across the plot to zoom. Click to inspect a record.']);
  if(chartGuide)exports.append(chartGuide);
  const goTrajectory=btn('在结构工作台查看此步',()=>void showTrajectory());
  let mdStudy;
  const equil=btn('MD 平衡性检查',()=>{
    const series=rows;
    const [,key,index]=dataset.value.split(':');
    const origin=key?sourceMap().get(key):main;
    const runIndex=key?+index:+runSelect.value;
    mdStudy=openLogStudy(doc,{engine:'CP2K',path:origin?.path||path,run:origin.data.runs[runIndex],
      selection:chartRange ? {start:projection.indices[0],stop:projection.indices.at(-1),count:projection.indices.length}:undefined,
      fields:activeCurves.filter(c=>c.control.checked).map(c=>c.key),axisKey:axisChoice.value,
      segment:runIndex+1,format:origin.data.kind,rows:series,note:message=>{note.textContent=message;},
      save:saveDat,saveChart,locate:i=>{
        if(disposed || rows!==series || !rows[i])return;
        if(chartRange && !projection.indices.includes(i))chartRange=undefined;
        cursor.value=String(i);paint();statusRow();
      }});
  });
  equil.dataset.mdLog='cp2k';
  const studio=figureStudioButton(doc,()=>{
    const group=curveGroups.find(item=>item.key===quantity.value);
    const rows=projection.visible.slice(),count=activeCurves.filter(c=>c.control.checked).length;
    const boardFrame=async(ci,i,signal)=>{
      const row=rows[i];if(ci>=count||!row||disposed)return;
      const frame=await inspector.linkedFrame(row,signal);
      if(frame&&!disposed)return {frame,label:'CP2K · '+(row.step??'#'+(i+1))};
    };
    const xUnit=axisChoice.value==='ordinal'?'index':axisChoice.value;
    return {boardFrame,title:group?.name,kind:'cp2k',xLabel:activeAxis?.label,yLabel:group?.unit,
      curves:activeCurves.filter(c=>c.control.checked).map(c=>tabularCurve(rows,plotNumber,c.value,
        {label:c.label,color:c.color,unit:c.unit,xUnit,breakEqual:true}))};
  },saveChart);
  exports.append(save,saveAll,visibleDat,image,studio,equil,resetRange,goTrajectory);
  const atomic=el('div','vout-atomic vout-actions');
  const atomNumber=Object.assign(el('input'),{type:'number',step:'1',min:'1',value:'1'});
  const atomicKind=el('select');
  const showAtom=btn('读取原子数据',()=>void inspectAtom(false));
  const traceAtom=btn('绘制此原子曲线',()=>void inspectAtom(true));
  const atomInfo=el('p','vout-caption');
  atomic.append(field('原子序号',atomNumber),field('原子数据',atomicKind),showAtom,traceAtom,atomInfo);
  let initialCellRequest;
  const inspector=mountCp2kInspector({el,btn,field,doc,sourceMap:()=>sourceMap(),saveDat,
    scfMetadata:()=>currentWfn() ? ['primary segment '+(+runSelect.value+1),...cp2kWavefunctionDat(currentWfn())] : [],
    readInitialCell:()=>{
    const name=inputPath.value.trim();
    if (!name || !readInitialCell) return;
    if (initialCellRequest?.name!==name) initialCellRequest={name,pending:readInitialCell(name).catch(()=>undefined)};
    return initialCellRequest.pending;
  },
    chooseAtom:(id,key)=>{
      atomNumber.value=String(id);
      if (atomKeys.includes(key)) atomicKind.value=key;
    },
    traceAtom:key=>{if (atomKeys.includes(key)) atomicKind.value=key;void inspectAtom(true);}});
  const sidebar=el('aside','cp2k-source-column'), details=el('aside','cp2k-detail-column');
  const stepCard=el('section','vout-panel cp2k-step-card');
  stepCard.append(el('h3','','当前记录'),rowInfo,atomic);
  let pendingCase=initialFocus;
  const caseSource=(index=+cursor.value)=>{
    if(partial || !main?.version || main?.data.kind!=='log' || !['steps','evaluations'].includes(dataset.value))return;
    const run=main.data.runs[+runSelect.value], evaluations=dataset.value==='evaluations';
    const logs=evaluations ? run.evaluations : run.rows;
    // A verified step zero from an energy table can precede the log.
    const ordinal=index-(rows.length-logs.length);
    const source=logs[ordinal],row=rows[index];
    const ref=source?.logRef ?? source?.evalRef;
    if(!ref || ref.start!==(row?.logRef ?? row?.evalRef)?.start)return;
    return {source,ref,ordinal,evaluations};
  };
  const caseControls=caseLink?.controls(doc,()=>{
    const pick=caseSource();
    if(pick)return rowPoint('CP2K',+runSelect.value+1,pick.ordinal,pick.source,
      {size:main.version.size,mtime:main.version.mtime,signature:main.version.caseSignature,evaluations:pick.evaluations});
  });
  const rawRecord=el('details','rs-raw-record'), rawBody=el('pre','vout-raw'), rawHeading=el('summary','','核对原文');
  rawBody.dataset.rdtVerbatim='';
  rawRecord.append(rawHeading,rawBody);
  let rawTicket=0,rawKey;
  async function updateExcerpt(){
    const pick=caseSource();
    rawRecord.hidden=!pick || !main?.readRecord;
    if(rawRecord.hidden || !rawRecord.open){rawKey=undefined;rawTicket++;rawBody.textContent='';return;}
    const key=[main.version.size,main.version.mtime,main.version.caseSignature,pick.ref.start].join(':');
    if(key===rawKey)return;
    const token=++rawTicket;
    rawKey=key;
    rawBody.textContent='正在读取原文…';
    try{
      const content=await readLogExcerpt(main,pick.ref);
      if(token===rawTicket && !disposed)rawBody.textContent=content;
    }catch(error){if(token===rawTicket){rawKey=undefined;rawBody.textContent=error.message;}}
  }
  rawRecord.addEventListener('toggle',updateExcerpt);
  const wfnCard=el('details','rs-raw-record cp2k-wfn'),wfnHeading=el('summary'),wfnNote=el('p','vout-caption'),wfnSource=el('div');
  wfnCard.dataset.rdtVerbatim='';
  wfnCard.hidden=true;
  wfnCard.append(wfnHeading,wfnNote,wfnSource);
  let wfnTicket=0;
  const currentWfn=()=>!partial && main?.data.kind==='log' && !dataset.value.startsWith('file:') ?
    main.data.runs[+runSelect.value]?.meta?.wavefunction : undefined;
  function drawWfn(keepOpen=false) {
    const ev=currentWfn();
    const english=(win.rdtLocale?.language || doc.documentElement.lang).startsWith('en');
    const report=cp2kWavefunction(ev,english);
    if (!keepOpen || !report) wfnCard.open=false;
    wfnSource.replaceChildren();wfnTicket++;
    wfnCard.hidden=!report;
    if (!report) {
      wfnHeading.textContent=wfnNote.textContent='';
      delete wfnCard.dataset.status;
      return;
    }
    wfnHeading.textContent=(english ? 'WFN · ' : '波函数 · ')+report.title;
    wfnCard.dataset.status=report.status;
    wfnNote.textContent=report.note;
    if (wfnCard.open) void showWfnSources();
  }
  async function showWfnSources() {
    const source=main,ev=currentWfn(),ticket=++wfnTicket;
    wfnSource.replaceChildren();
    if (disposed || !wfnCard.open || !ev) return;
    const english=(win.rdtLocale?.language || doc.documentElement.lang).startsWith('en');
    const t=(zh,en)=>english ? en : zh;
    const refs=[[ev.fallback,t('首次回退','First fallback')],[ev.requested,t('重启请求','Restart request')],
      [ev.read,t('读取调用','Read calls')]];
    for (const [ref,name] of refs) {
      if (!ref) continue;
      const lines=ref.lastLine ? ref.line+'–'+ref.lastLine : ref.line;
      wfnSource.append(el('strong','',name+' · '+t('第 '+lines+' 行',(ref.lastLine?'Lines ':'Line ')+lines)));
      if (!source.readRecord || !source.version) continue;
      const pre=el('pre','vout-raw',t('正在读取原文…','Reading source…'));
      wfnSource.append(pre);
      let raw;
      try {raw=await readLogExcerpt(source,ref);}
      catch {raw=t('无法读取原文，请刷新日志后重试。','Source unavailable. Refresh the log and try again.');}
      if (disposed || ticket!==wfnTicket || !wfnCard.open || main!==source || ev!==currentWfn()) return;
      pre.textContent=raw;
    }
  }
  wfnCard.addEventListener('toggle',showWfnSources);
  const translateWfn=()=>drawWfn(true);
  const speedEvidence=velocityEvidence(doc,key=>sourceMap().get(key));
  const speedCheck=velocityCadencePanel(doc,{saveDat,locate:(row,trigger)=>{
    const index=rows.indexOf(row);
    if (busy || disposed || index<0) return;
    cursor.value=String(index);chartRange=undefined;paint();statusRow();speedEvidence.reveal(trigger);
  }});
  stepCard.append(rawRecord,speedCheck.root,speedEvidence.root);
  function focusRecord(target){
    if(!target || disposed)return;
    if(busy || !main){pendingCase=target;return;}
    if (target.kind==='ldos' && readText) {
      closeAux?.();
      closeAux=openCp2kPdos(root,{entries,readText,saveDat,saveChart,reviewLdos:true,
        preferredTarget:target.target,displayGroups:target.displayGroups});
      return;
    }
    const run=main.data.runs[target.run-1];
    const source=(target.evaluations?run?.evaluations:run?.rows)?.[target.index];
    const candidate=rowPoint('CP2K',target.run,target.index,source,{metric:target.metric,
      size:main.version.size,mtime:main.version.mtime,signature:main.version.caseSignature,evaluations:target.evaluations});
    if(!matchesPoint(target,candidate))return caseLink?.missing();
    runSelect.value=String(target.run-1);
    changeDataset({mode:target.evaluations?'evaluations':'steps'});
    const index=rows.length-(target.evaluations?run.evaluations:run.rows).length+target.index;
    if(caseSource(index)?.ordinal!==target.index)return caseLink?.missing();
    cursor.value=String(index);chartRange=undefined;paint();statusRow();
    if(target.action==='raw'){
      rawRecord.open=true;rawRecord.scrollIntoView({block:'nearest'});
    }else if(target.action==='frame'){
      if(!goTrajectory.hidden)void showTrajectory();
      else note.textContent='没有唯一匹配的坐标帧。请在数据来源关联轨迹并核对步号。';
    }
  }
  sidebar.append(sources,geometry,...(openNext ? [nextSection] : []));
  details.append(stepCard,inspector.structure,inspector.science);
  content.append(header,metadata,wfnCard,matchNotes,legend,canvas,empty,cursorLabel,rangeInfo,exports);
  if(caseControls)canvas.after(caseControls.bar);
  const layout=el('div','cp2k-analysis-grid');layout.append(content,sidebar,details);
  plotWidthControl(layout,header);
  root.append(head,progressPanel,layout);
  container.replaceChildren(root);

  let main, storage=[], entries=[], generation=0, busy=false, disposed=false, rows=[], curveGroups=[], drawing;
  let viewInfo, matchedSources, rawSpeedColumns=[], seriesNumber=0, activeCurves=[], activeAxis, atomKeys=[], projection, cursorPaint=0;
  let chartRange, brush, declaredSchedule=[], scheduleTicket=0, timelineState, partial=false, onIndex;
  const failures=new Map();
  const storageKey=sessionKey && 'rdt-cp2k-analysis-v1:'+sessionKey;
  const atomTraces=new Map();
  const availabilityLabels={force:'力',fileForce:'配套文件中的力',mulliken:'Mulliken 自旋',hirshfeld:'Hirshfeld 自旋'};
  const sourceMap=()=>new Map([main,...storage].filter(Boolean).map(source=>[source.key,source]));
  const basename=name=>name.split('/').at(-1);
  function checkRole(name,format,run=+runSelect.value) {
    if (!name) return;
    const full=resolvePath ? resolvePath(name) : name;
    const adjacent=entries.find(item=>item.path===full || item.name===name);
    const known=storage.find(source=>source.path===full || source.name===name);
    return velocityRoleError(adjacent?.name ?? name,format,adjacent ? main?.data.runs[run]?.meta?.files : {},
      adjacent ? declaredSchedule : [],known?.data.kind);
  }
  function velocityPlan(source,files) {
    const plan=declaredSchedule.find(item=>item.name==='速度轨迹');
    if (!plan || plan.format && !/^(?:XYZ|XMOL)$/i.test(plan.format)) return;
    // Never borrow the active input's PRINT schedule for a different case or path.
    const log=files?.find(file=>file.data.kind==='log');
    if (log && (log.path!==path || log.segment!==+runSelect.value)) return;
    const expected=exactVelocityName(plan) ?? main.data.runs[+runSelect.value]?.meta?.files?.velocities;
    if (expected && entries.some(item=>item.name===expected && item.path===source.path)) return plan;
  }
  function updateSpeedCheck() {
    const [,key,index]=dataset.value.startsWith('file:') ? dataset.value.split(':') : [];
    const source=!busy && !partial && key && sourceMap().get(key);
    speedCheck.update(source && source.data.kind===velocityKind && rows.length ?
      {source,index:+index,segment:+runSelect.value+1,rows,evidence:viewInfo,plan:velocityPlan(source)} : undefined);
  }
  function updateProgress(value) {
    progress.hidden=false;progress.value=value.total ? Math.min(1,value.loaded/value.total) : 0;
  }
  function setBusy(value) {
    busy=value;review.disabled=value || !main;refresh.disabled=runSelect.disabled=dataset.disabled=value;attach.disabled=value || !files.value;
    files.disabled=fileKind.disabled=forceUnits.disabled=velocityUnit.disabled=nativeVelocity.disabled=selectPlanned.disabled=value;
    declared.disabled=value || !main;
    [save,saveAll,visibleDat,image,studio,equil,showAtom,traceAtom,goTrajectory,saveSession].forEach(node=>{node.disabled=value;});
    timeline.disabled=value;firstStructure.disabled=value || !openInitial || !inputPath.value.trim();
    updateSpeedCheck();
    if (!value) {progress.hidden=true;statusRow();}
  }
  function reset() {
    mdStudy?.close();
    atomTraces.clear();seriesNumber++;
    for (const item of [main,...storage]) item?.close();
    main=undefined;storage=[];rows=[];curveGroups=[];content.hidden=true;neb.hidden=true;
    drawWfn();
    speedCheck.update();speedEvidence.update();inspector.update(undefined,0);
  }
  function refreshRuns(preferred='0') {
    options(runSelect,main.data.runs.map((run,index)=>[String(index),`${index+1} · ${run.meta?.type ?? typeNames[main.data.kind]}`]),preferred);
  }
  function viewSelection() {
    const row=rows[+cursor.value];
    const [,key,fileRun]=dataset.value.startsWith('file:') ? dataset.value.split(':') : [];
    return {run:runSelect.value,mode:key ? 'file' : dataset.value,file:sourceMap().get(key)?.path,fileRun,
      axis:axisChoice.value,group:quantity.value,keys:activeCurves.filter(curve=>curve.control.checked).map(curve=>curve.key),
      range:chartRange,record:row && {index:+cursor.value,step:row.step,time:row.time,lineOffset:row.lineOffset,ordinal:row.ordinal,
        trajectoryIndex:row.trajectoryIndex}};
  }
  function updateEquil() {
    const sourceKind=dataset.value.startsWith('file:')?sourceMap().get(dataset.value.split(':')[1])?.data.kind:main?.data.kind;
    equil.hidden=sourceKind!=='ener' && !(dataset.value==='steps' && sourceKind==='log' &&
      (main.data.runs[+runSelect.value]?.meta?.type==='MD' || rows[0]?.type==='md'));
    equil.disabled=busy || rows.length<3;
  }
  function savedSession() {
    try {const saved=storageKey && JSON.parse(win.localStorage.getItem(storageKey));return saved?.schema===1 ? saved : undefined;}
    catch {return undefined;}
  }
  function storeSession() {
    if (!storageKey || !main || busy) return false;
    try {
      win.localStorage.setItem(storageKey,JSON.stringify({schema:1,primary:main.version,view:viewSelection(),link:geometrySelection(),
        files:storage.filter(item=>item.version).map(item=>({...cp2kSourceState(item),run:item.run})),timeline:timelineState}));
      forgetSession.hidden=false;note.textContent='分析会话已保存在这台电脑。';return true;
    } catch(error) {note.textContent='无法保存分析会话 · '+error.message;return false;}
  }
  function deleteSession() {
    try {win.localStorage.removeItem(storageKey);forgetSession.hidden=true;note.textContent='已删除保存的分析会话。';}
    catch(error) {note.textContent=error.message;}
  }
  async function restoreFiles(saved,changed) {
    for (const file of Array.isArray(saved.files) ? saved.files : []) {
      if (disposed || typeof file.path!=='string' || !Number.isSafeInteger(file.run) || !main.data.runs[file.run] ||
          !entries.some(entry=>entry.path===file.path)) {changed.push(file.path ?? '配套文件');continue;}
      try {
        if (checkRole(file.path,file.format,file.run)) {changed.push(file.path);continue;}
        const item=await readSavedCp2kSource(file,read,updateProgress);
        if (disposed || item.data.kind==='log') {item.close();continue;}
        if (!sameCp2kVersion(file.version,item.version)) changed.push(item.name);
        item.run=file.run;storage.push(item);
      } catch {changed.push(file.path);}
    }
  }
  async function begin() {
    if (busy) return;
    const ticket=++generation;
    initialCellRequest=undefined;
    drawWfn();
    const previous=main;
    const saved=previous ? undefined : savedSession();
    const selected=previous ? viewSelection() : saved?.view;
    const retained=previous ? {rows,traces:new Map(atomTraces)} : undefined;
    const changed=[];
    if (saved) {
      forgetSession.hidden=false;timelineState=saved.timeline;
      [inputPath.value,coordinatesPath.value,cellPath.value]=[saved.link?.input ?? '',saved.link?.coordinates ?? '',saved.link?.cell ?? ''];
    }
    setBusy(true);
    note.textContent=previous ? '正在核对文件更新…' : '正在读取所选文件…';
    onIndex=({data,mode},source)=>{
      if (disposed || ticket!==generation || (previous && mode==='replace')) return;
      const selection=main ? viewSelection() : selected;
      partial=true;main={...source,data};refreshRuns(selection?.run);
      changeDataset(selection,retained);
      note.textContent='正在读取 · 已显示完整记录，文件末尾仍在索引。';
    };
    try {
      const primary=previous ? await previous.refresh() : await read(path,'auto','unknown',updateProgress,(...args)=>onIndex?.(...args));
      if (disposed || ticket!==generation) {primary.close();return;}
      const currentSelection=!saved && partial && main ? viewSelection() : selected;
      main=primary;partial=false;
      if (primary.mode==='replace') {
        storage.forEach(item=>item.close());storage=[];declaredSchedule=[];scheduleTicket++;
        changed.push('主文件已截短或替换，原配套关联和视图范围待核对');
      }
      const listing=await list().catch(()=>[]);
      if (disposed || ticket!==generation) return;
      entries=listing.filter(item=>item.name!==basename(path));
      if (saved) {
        if (!sameCp2kVersion(saved.primary,primary.version)) changed.push(basename(path));
        await restoreFiles(saved,changed);
      } else if (previous) {
        for (const item of [...storage]) {
          try {
            await item.refresh();
            if (item.mode==='replace') {
              if (item.format===velocityKind) delete item.velocityPrintProfile;
              if (item.data.kind==='ener') clearVelocityProfile(item.run);
              if (cp2kManualUnit(item)) throw Error(item.format===velocityKind ?
                '速度文件已替换，请重新指定单位。' : '力文件已替换，请重新指定单位。');
              changed.push(item.name);
            }
          }
          catch(error) {
            if (item.data.kind==='ener') clearVelocityProfile(item.run);
            item.close();storage=storage.filter(other=>other!==item);
            changed.push(item.name+' · '+error.message);
          }
          if (disposed) return;
        }
      }
      if (disposed) return;
      const preserve=primary.mode==='replace' ? undefined : changed.length && currentSelection ?
        {...currentSelection,range:undefined,record:undefined} : currentSelection;
      refreshRuns(preserve?.run);
      populateFiles();
      changeDataset(preserve,changed.length ? undefined : retained);
      caseLink?.remember({type:'output',size:main.version?.size,mtime:main.version?.mtime});
      const triedEnergyLink=main.data.kind==='log' && !saved && (!previous || primary.mode==='replace') && await suggestEnergy();
      if (disposed || ticket!==generation) return;
      if (changed.length) {
        note.textContent='以下来源有变化，需重新核对 · '+changed.join('；');
      } else if (previous || saved) {
        note.textContent=saved ? '已恢复保存的分析会话。' : primary.mode==='append' ? '主文件已增量更新。' :
          '已核对主文件与已关联来源。';
      } else if (!triedEnergyLink) {
        note.textContent='已读取 '+typeNames[main.data.kind]+'。';
      }
    } catch (error) {
      if (!disposed) {
        if (!previous) reset();
        else if (partial) {partial=false;main=previous;refreshRuns(selected?.run);changeDataset(selected,retained);}
        partial=false;note.textContent='无法读取 CP2K 数据 · '+error.message;
      }
    } finally {
      if(!disposed && ticket===generation){
        onIndex=undefined;setBusy(false);
        const target=pendingCase;pendingCase=undefined;
        if(target && main)focusRecord(target);
      }
    }
  }
  function populateFiles() {
    resetSourceUnits();
    const prefer=main?.data.runs[+runSelect.value]?.meta?.files ?? {};
    const advertised=new Set(Object.values(prefer));
    const ordered=entries.slice().sort((a,b)=>Number(advertised.has(b.name))-Number(advertised.has(a.name)) || a.name.localeCompare(b.name));
    options(files,[['','选择文件'],...ordered.map(({name})=>[name,name+(advertised.has(name) ? '（日志记录）' :
      /\.(?:ener|cell|stress|xyz)$/i.test(name) ? '（候选文件）' : '')])]);
    inputOptions.replaceChildren(...entries.filter(item=>/\.(?:inp|inc|restart)$/i.test(item.name))
      .map(item=>Object.assign(el('option'),{value:item.name})));
    const project=main?.data.runs[+runSelect.value]?.meta?.project;
    const restart=entries.filter(row=>/\.restart(?:\.bak-\d+)?$/i.test(row.name));
    const wavefunctions=entries.filter(row=>/\.wfn(?:\.bak-\d+)?$/i.test(row.name));
    options(restartFiles,[['','选择结果文件'],...restart.map(row=>[row.path,row.name])],
      restartFiles.value || restart.find(row=>row.name===project+'-1.restart')?.path);
    options(wfnFiles,[['','重新计算初始波函数'],...wavefunctions.map(row=>[row.path,row.name])]);
    attach.disabled=busy || !files.value;
  }
  async function suggestEnergy() {
    const name=main.data.runs[+runSelect.value]?.meta?.files?.energies;
    const unique=name && main.data.runs.filter(run=>run.meta?.files?.energies===name).length===1;
    if (!unique || !entries.some(row=>row.name===name) || storage.some(row=>row.name===name && row.run===+runSelect.value))
      return false;
    await addFile(name,'auto',true);
    return true;
  }
  function declaredEntry(key,name) {
    const exact=entries.find(entry=>entry.name===name);
    if (exact || key!=='coordinates' || !/\.xyz$/i.test(name ?? '')) return exact;
    // CP2K 9.1 can advertise an XYZ filename even when FORMAT PDB was requested.
    const expected=name.replace(/\.xyz$/i,'.pdb');
    const candidates=entries.filter(entry=>entry.name.toLowerCase()===expected.toLowerCase());
    return candidates.length===1 ? candidates[0] : undefined;
  }
  async function readDeclared() {
    if (busy || !main) return;
    const run=+runSelect.value, ticket=generation;
    const names=main.data.runs[run]?.meta?.files ?? {};
    // Even when advertised by a log, a velocity XYZ must be explicitly selected.
    const formats={energies:'auto',coordinates:'trajectory',forces:'force-xyz',cell:'auto',stress:'auto'};
    const pending=Object.entries(names).flatMap(([key,name])=>{
      if (!formats[key] || main.data.runs.filter(item=>Object.values(item.meta?.files ?? {}).includes(name)).length!==1) return [];
      const entry=declaredEntry(key,name);
      return entry && !storage.some(row=>row.run===run && row.path===entry.path) ? [[key,entry.name]] : [];
    });
    for (const [key,name] of pending) {
      if (disposed || ticket!==generation || run!==+runSelect.value) break;
      await addFile(name,formats[key],false,key==='forces' ? 'unknown' : undefined);
    }
    if (!pending.length) note.textContent='当前日志没有可唯一关联的新增文件。';
  }
  function clearVelocityProfile(run) {
    for (const other of storage) if (other.run===run) delete other.velocityPrintProfile;
    nativeVelocity.value='';
  }

  function detachSource(item) {
    if (item.data.kind==='ener') clearVelocityProfile(item.run);
    if (item.name===files.value) resetSourceUnits();
    item.close();storage=storage.filter(other=>other!==item);
    changeDataset();
  }
  async function addFile(name,format,automatic,unit) {
    if (!main || !name || (!automatic && busy)) return;
    const nativeProfile=format===velocityKind && nativeVelocity.value;
    nativeVelocity.value='';
    const run=+runSelect.value, ticket=generation;
    const entry=entries.find(item=>item.name===name);
    if (!entry) return;
    const ownsBusy=!busy;
    if (ownsBusy) setBusy(true);
    note.textContent='正在读取 '+name+'…';
    let item,replacing;
    try {
      const reason=checkRole(entry.path,format);
      if (reason) throw Error(reason);
      // A different path or rejected role cannot invalidate a checked companion.
      replacing=storage.find(source=>source.run===run && source.path===entry.path && source.format===format);
      item=await read(entry.path,format,format==='force-xyz' ? unit ?? forceUnits.value : 'unknown',updateProgress,
        undefined,format===velocityKind ? velocityUnit.value : 'unknown');
      if (disposed || ticket!==generation) {item.close();return;}
      if (automatic && item.data.kind!=='ener') throw Error('与日志记录的热力学文件类型不符。');
      if (item.data.kind==='log') throw Error('这是另一份主日志，请从文件菜单单独打开。');
      item.run=run;
      if (nativeProfile) item.velocityPrintProfile=nativeProfile;
      const previous=storage.find(row=>row.run===run && (row.name===name ||
        row.data.kind===item.data.kind && row.data.kind!=='blocks' && row.data.runs.length===1 && item.data.runs.length===1));
      if (previous) {
        if (previous.data.kind==='ener' && (previous.name!==name || item.data.kind!=='ener' ||
            !sameCp2kVersion(previous.version,item.version))) {
          clearVelocityProfile(run);
        }
        previous.close();storage=storage.filter(row=>row!==previous);
      }
      storage.push(item);failures.delete(name);
      if (item.data.kind==='ener' && main.data.runs[run]?.rows.length===0) dataset.value='steps';
      note.textContent='已读取 '+name+'。';
      if (item.data.kind===velocityKind) {
        coverage.open=true;
        changeDataset({file:item.path,fileRun:0,group:'velocity'});
      } else changeDataset();
    } catch (error) {
      item?.close();
      if (!disposed && ticket===generation) {
        failures.set(name,error.message);
        const stale=replacing && storage.includes(replacing);
        if (stale) detachSource(replacing);
        else drawCoverage();
        note.textContent='无法关联 '+name+' · '+error.message+(stale ? ' · 已移除旧关联。' : '');
      }
    } finally { if (ownsBusy && !disposed && ticket===generation) setBusy(false); }
  }
  function matchesForRun() {
    return matchedSources ??=cp2kView(main,storage,+runSelect.value).matches;
  }
  function drawSources() {
    if (!main) return;
    const run=main.data.runs[+runSelect.value];
    const fileNames=run.meta?.files ?? {};
    const roleNames={energies:'热力学',coordinates:'坐标',forces:'原子力',velocities:'速度轨迹',cell:'晶胞',stress:'应力'};
    const advertised=Object.entries(fileNames).map(([key,name])=>{
      const stride=run.meta?.outputStride?.[key];
      return roleNames[key]+' '+name+(stride>0 ? '（每 '+stride+' 步）' : '');
    });
    sourceLine.textContent=advertised.length ? '日志记录 · '+advertised.join(' · ') : '按表头识别能量表、晶胞、应力或力表；XYZ 请指定坐标、力或速度。';
    const label=(item,index)=>cp2kSpanLabel(cp2kCoverage(item.data.runs[index]?.rows ?? []));
    attachedList.replaceChildren(...[main,...storage.filter(item=>item.run===+runSelect.value)].map(item=>{
      const ranges=item===main ? label(item,+runSelect.value) : item.data.runs.map((_,i)=>label(item,i)).join(' / ');
      const li=el('li','','');
      li.append(el('strong','',item.data.trajectoryFormat==='pdb' ? 'PDB 坐标轨迹' : typeNames[item.data.kind]),
        el('span','',item.name),el('small','',ranges));
      if (item.data.kind===velocityKind) {
        const matched=matchesForRun().get(item.key);
        li.append(el('small','output-check-note',velocitySummary(item.data,matched,declaredSchedule.find(p=>p.name==='速度轨迹'),item.name)));
      }
      if (item!==main) li.append(btn('移除',()=>{
        if (!busy) detachSource(item);
      }));
      return li;
    }));
  }
  function drawCoverage() {
    if (!coverage.open || !main) return;
    const index=+runSelect.value, run=main.data.runs[index];
    const sourcePlan=new Map(declaredSchedule.map(item=>[item.name,item]));
    const scheduled=exactVelocityName(sourcePlan.get('速度轨迹'));
    selectPlanned.hidden=!scheduled || !entries.some(entry=>entry.name===scheduled);
    const table=el('table'), head=el('thead'), headerRow=el('tr'), body=el('tbody');
    for (const name of ['内容','输入 / 日志声明','实际来源及覆盖','状态']) headerRow.append(el('th','',name));
    head.append(headerRow);table.append(head,body);
    function append(values) {
      const row=el('tr');
      for (const value of values) row.append(el('td','',value));
      body.append(row);
    }
    const settings=plan=>plan ? [plan.level,...plan.each.map(({kind,steps})=>kind+' 间隔 '+steps),
      plan.format && 'FORMAT '+plan.format,plan.unit && 'UNIT '+plan.unit,
      plan.last && 'ADD_LAST '+plan.last,plan.filename && 'FILENAME '+plan.filename].filter(Boolean).join(' · ') || '已声明' :
      '未读取或未显式声明';
    append(['主文件','—',main.name+' · '+cp2kSpanLabel(cp2kCoverage(run.rows)),
      run.rows.length ? '已读到记录' : '未读到完整的步摘要']);
    const matches=matchesForRun(), available=storage.filter(item=>item.run===index);
    for (const [name,role,key] of [['热力学','ener','energies'],['轨迹','trajectory','coordinates'],
      ['晶胞','cell','cell'],['力轨迹','force-xyz','forces'],['速度轨迹',velocityKind,'velocities'],['应力轨迹','stress','stress']]) {
      const expected=run.meta?.files?.[key], plan=sourcePlan.get(name);
      const reference=role===velocityKind && scheduled || expected, advertised=reference?.split('/').at(-1);
      const candidates=available.filter(item=>item.data.kind===role);
      if (main.data.kind===role) candidates.unshift(main);
      const joined=[settings(plan),expected && '日志 '+expected].filter(Boolean).join(' · ');
      if (!candidates.length) {
        const entry=declaredEntry(key,reference);
        const failure=failures.get(entry?.name ?? advertised);
        append([name,joined,'—',failure ? '读取失败 · '+failure : !advertised ? '未关联此类数据' :
          entry ? '同目录待关联 · '+entry.name : '同目录未找到声明的文件']);
        continue;
      }
      for (const item of candidates) {
        const matched=matches.get(item.key);
        if (role===velocityKind) {
          const spans=item.data.runs.map(part=>cp2kSpanLabel(cp2kCoverage(part.rows)));
          const why=matched ? '' : spans.length>1 ? '含多个运行段，请分段核对' : '独立查看 · 未验证与主序列配对';
          append([name,joined,item.name+' · '+spans.join(' / '),
            [why,velocitySummary(item.data,matched,plan,item.name)].filter(Boolean).join(' · ')]);
          continue;
        }
        const issues=matched?.issues;
        const reason=issues && [['noStep','无对应步号'],['time','时间不一致'],['energy','能量不一致'],['atoms','原子数不一致'],
          ['ambiguous','匹配有歧义'],['unknown','证据不足']].filter(([key])=>issues[key]>0)
          .map(([key,label])=>label+' '+issues[key]+' 条').join(' · ');
        const status=item===main ? '已读到记录' : item.data.runs.length>1 ? '含多个运行段，请分段核对' :
          run.rows.length && matched ? '已配对 '+matched.matched+' 条 · 独立 '+matched.unmatched+' 条' :
          run.rows.length ? '独立查看 · 未验证与主序列配对' : '没有可对照的主日志步';
        append([name,joined,item.name+' · '+(item===main ? [run] : item.data.runs).map(part=>cp2kSpanLabel(cp2kCoverage(part.rows))).join(' / '),
          [status,reason].filter(Boolean).join(' · ')]);
      }
    }
    for (const [name,key] of [['主日志原子力','maxForce'],['温度','temperature'],['压力','pressure'],['自旋布居','mullikenMax']]) {
      const count=run.rows.filter(row=>finite(row[key]) || key==='mullikenMax' && finite(row.hirshfeldMax)).length;
      append([name,settings(sourcePlan.get(name)),main.name,count+' / '+run.rows.length+' 条主记录含字段']);
    }
    if (sourcePlan.has('结构重启')) append(['结构重启',settings(sourcePlan.get('结构重启')),'—','可在续跑面板读取实际 .restart']);
    coverageBody.replaceChildren(table);
  }
  function changeDataset(selection,retained) {
    if (!main) return;
    content.hidden=false;
    const run=main.data.runs[+runSelect.value], data=[['steps','运行主序列']];
    neb.hidden=!run.bands?.length;
    if (main.data.kind==='log') {
      if (run.evaluations.length) data.push(['evaluations','单次力评估']);
      if (run.unmatched.length) data.push(['unmatched','未对齐的数据表']);
    }
    for (const item of storage.filter(item=>item.run===+runSelect.value))
      for (const [i] of item.data.runs.entries()) data.push(['file:'+item.key+':'+i,item.name+(item.data.runs.length>1 ? ' · 段 '+(i+1) : '')]);
    const source=selection?.file && storage.find(item=>item.path===selection.file && item.run===+runSelect.value);
    const selected=source ? 'file:'+source.key+':'+selection.fileRun : selection?.mode;
    options(dataset,data,selected ?? dataset.value);
    matchedSources=undefined;
    updateSeries(selection,retained);drawSources();drawCoverage();
  }
  function updateSeries(selection,retained) {
    atomTraces.clear();seriesNumber++;
    projection=undefined;
    const run=main.data.runs[+runSelect.value];
    let next=dataset.value.startsWith('file:') ? undefined : cp2kView(main,storage,+runSelect.value,dataset.value);
    if (dataset.value==='steps') matchedSources=next.matches;
    if (dataset.value.startsWith('file:')) {
      const [,key,index]=dataset.value.split(':');
      const item=sourceMap().get(key);
      const compatible=[main,...storage.filter(source=>source!==item && source.run===+runSelect.value &&
          (source.data.runs.length===1 || velocityEvidenceFile(source)))]
        .map(source=>({...source,run:+index,
          data:source===main ? {...source.data,runs:[run]} : source.data}));
      next=cp2kView(item,item.data.kind===velocityKind ? [] : compatible,+index);
      if (item.data.kind===velocityKind) {
        const match=matchesForRun().get(item.key);
        for (const [n,row] of next.rows.entries()) {
          row.velocityMatch=item.data.runs.length>1 ? 'segment' : match?.matchCodes?.[n];
          row.velocityPair=match?.matchEvidence?.[n] ?? {segment:+runSelect.value+1};
        }
      }
    } else if (dataset.value==='steps' && !next.rows.length && main.data.kind==='log' && run.evaluations.length) {
      dataset.value='evaluations';next=cp2kView(main,storage,+runSelect.value,'evaluations');
    } else if (dataset.value==='steps' && !next.rows.length && main.data.kind==='log' && run.unmatched.length) {
      dataset.value='unmatched';next=cp2kView(main,storage,+runSelect.value,'unmatched');
    }
    viewInfo=next;rows=next.rows;updateSpeedCheck();
    const sameRecord=(a,b)=>b && ['step','time','lineOffset','ordinal','trajectoryIndex'].every(key=>a[key]===b[key]);
    if (retained?.traces.size && String(runSelect.value)===selection?.run) {
      for (const [key,value] of retained.traces) atomTraces.set(key,value);
      for (const [index,row] of rows.entries()) if (sameRecord(row,retained.rows[index]))
        for (const key of atomTraces.keys()) if (finite(retained.rows[index][key])) row[key]=retained.rows[index][key];
    }
    const info=run.meta;
    const {total:scfReports,failed}=cp2kScfEvidence(run);
    const details=info ? [
      info.version && '版本 '+info.version+(info.version!=='9.1' ? '（9.1 之外的格式按已识别字段读取）' : ''),
      info.project,info.type,info.printLevel,info.ensemble,
      run.failed ? '异常终止' : run.ended ? '程序已结束' : '未见结束标记',
      run.optimization==='limit' ? '优化达到步数上限' : run.optimization==='converged' ? '优化已收敛' : '',
      scfReports ? `SCF 未收敛 ${failed} / ${scfReports} 次` : '未读到 SCF 收敛记录'
    ] : [typeNames[main.data.kind]];
    metadata.textContent=details.filter(Boolean).join(' · ');
    drawWfn();
    const notes=[...next.notes];
    if (dataset.value==='unmatched' || main.data.kind==='blocks') notes.push('这些表缺少可验证的步号，按原文件中的数据块顺序查看。');
    if (dataset.value==='evaluations') notes.push('一次优化步可能包含多次力评估，此处使用评估序号。');
    if (!rows.length) notes.push(partial ? '正在读取此段的完整记录。' : '当前段未读到可用记录。可以从「数据来源」选择配套文件。');
    if (info?.incompleteSummaries) notes.push('本段遇到 '+info.incompleteSummaries+' 个缺少结束标记的步摘要，已跳过。');
    if (dataset.value==='steps' && info) {
      const expected=[['potential','能量'],['maxForce','原子力'],['sxx','应力张量']];
      if (info.type==='MD') expected.push(['temperature','温度'],['pressure','压力']);
      if (info.type==='CELL_OPT') expected.push(['volume','晶胞体积']);
      const absent=expected.filter(([key])=>!rows.some(row=>finite(row[key]) ||
        key==='maxForce' && finite(row.maxFileForce) || key==='sxx' && finite(row.fileSxx))).map(([,label])=>label);
      if (absent.length) notes.push('此序列未读到 '+absent.join('、'));
    }
    matchNotes.textContent=notes.join(' · ');matchNotes.hidden=!notes.length;
    const hasTime=rows.some(row=>finite(row.time)), hasStep=rows.some(row=>finite(row.step));
    const axes=[...(hasTime ? [['ps','时间（ps）'],['fs','时间（fs）']] : []),...(hasStep ? [['step','原始步号']] : [])];
    if (dataset.value.startsWith('file:') && sourceMap().get(dataset.value.split(':')[1])?.data.kind===velocityKind &&
      rows.some(row=>!finite(row.time))) axes.unshift(['ordinal','原始帧序号']);
    if (!axes.length) axes.push(['ordinal',dataset.value==='evaluations' ? '评估序号' : '数据块序号']);
    options(axisChoice,axes,selection?.axis ?? axes[0][0]);
    chartRange=selection?.axis===axisChoice.value && selection.range?.length===2 && selection.range.every(finite) ?
      selection.range : undefined;
    const marker=selection?.record;
    const selectedRow=marker && rows[marker.index] && sameRecord(rows[marker.index],marker) ? marker.index :
      marker ? rows.findIndex(row=>sameRecord(row,marker)) : -1;
    cursor.max=String(Math.max(0,rows.length-1));cursor.value=String(Math.max(0,selectedRow));
    atomKeys=Object.keys(availabilityLabels).filter(key=>rows.some(item=>item.refs?.[key]));
    options(atomicKind,atomKeys.map(key=>[key,availabilityLabels[key]]));
    atomic.hidden=!atomKeys.length;atomInfo.textContent='';
    const keys=selection?.keys?.some(key=>rows.some(row=>finite(row[key]))) ? selection.keys : undefined;
    rebuildCurves(selection?.group,keys);statusRow();
  }
  function rebuildCurves(requestedGroup, keys) {
    projection=undefined;
    curveGroups=foundCurves(rows,viewInfo.forceUnit,viewInfo.velocityUnit);
    if (viewInfo.velocityUnitSource==='conflict') curveGroups=curveGroups.filter(group=>group.key!=='velocity');
    // Mixed units are inspectable per frame but have no common plot scale.
    rawSpeedColumns=!curveGroups.some(group=>group.key==='velocity') && rows.some(row=>finite(row.maxSpeed)) ?
      ['maxSpeed','rmsSpeed'].map(key=>({key,unit:'see velocity_unit'})) : [];
    empty.textContent=rawSpeedColumns.length ? '速度单位不同，不合并绘图。可逐帧核对或导出全部列。' : '当前数据组没有可以绘制的数值。';
    options(quantity,curveGroups.map(({key,name})=>[key,name]),requestedGroup ?? quantity.value);
    makeLegend(keys);
  }
  function makeLegend(keys) {
    const group=curveGroups.find(item=>item.key===quantity.value);
    legend.replaceChildren();
    const stress=['stress','fileStress'].includes(quantity.value);
    quantity.title=stress?'MD 中，.stress 可包含动能和约束贡献。与主日志的应力分开绘制，导出列分别以 fileS 和 s 开头。':'';
    activeCurves=[];
    for (const [i,curve] of (group?.curves ?? []).entries()) {
      const control=Object.assign(el('input'),{type:'checkbox',checked:keys ? keys.includes(curve.key) : i<5});
      const color=plotColors[i%plotColors.length], dot=el('i');
      dot.style.backgroundColor=color;
      const trace=atomTraces.get(curve.key);
      const caption=curve.label+(trace ? ' · '+trace.element+' #'+trace.id : '');
      const label=el('label','vout-curve');label.append(control,dot,el('span','',caption));
      if (group.key==='velocity') label.append(el('span','',curve.unit));
      control.addEventListener('change',()=>{paint();statusRow();});
      legend.append(label);
      activeCurves.push({...curve,label:caption,color,control,value:row=>row[curve.key]});
    }
    paint();
  }
  function plotNumber(row) {
    if (axisChoice.value==='ps') return finite(row.time) ? row.time/1000 : undefined;
    if (axisChoice.value==='fs') return row.time;
    if (axisChoice.value==='step') return row.step;
    return row.ordinal ?? row.position;
  }
  function paint() {
    if (!projection || projection.rows!==rows || projection.axis!==axisChoice.value) {
      const byIndex=new Map(), plotted=[];
      for (const [i,row] of rows.entries()) {
        const point={...row,original:i,position:i+1};
        if (finite(plotNumber(point))) {plotted.push(point);byIndex.set(i,point);}
      }
      projection={rows,axis:axisChoice.value,plotted,byIndex};
    }
    const {plotted,byIndex}=projection;
    if (projection.range!==chartRange || !projection.visible) {
      projection.range=chartRange;
      projection.visible=chartRange ? plotted.filter(row=>plotNumber(row)>=chartRange[0] && plotNumber(row)<=chartRange[1]) : plotted;
      projection.indices=projection.visible.map(row=>row.original);
    }
    const {visible,indices}=projection;
    const curves=activeCurves.filter(curve=>curve.control.checked);
    canvas.hidden=!curves.length || !visible.length;empty.hidden=!canvas.hidden;
    activeAxis={label:axisChoice.selectedOptions[0]?.textContent ?? '',value:plotNumber};
    const current=byIndex.get(+cursor.value);
    drawing=canvas.hidden ? null : paintOutcarPlot(canvas,{rows:visible,axis:activeAxis,curves,active:current && plotNumber(current),brush,
      warning:row=>row.scfOK===false,breakBefore:(row,previous)=>plotNumber(row)<=plotNumber(previous)});
    if (drawing) drawing.original=indices;
  }
  function statusRow() {
    const row=rows[+cursor.value];
    updateEquil();caseControls?.reset();void updateExcerpt();
    speedEvidence.update(row,row?.refs?.velocity && sourceMap().get(row.refs.velocity.source));
    cursor.disabled=!row || rows.length<2;
    save.disabled=busy || !activeCurves.some(curve=>curve.control.checked);saveAll.disabled=busy || !curveGroups.length && !rawSpeedColumns.length;
    visibleDat.disabled=save.disabled || !chartRange || !projection?.visible.length;
    resetRange.disabled=!chartRange;
    rangeInfo.hidden=Boolean(chartGuide&&!chartRange);
    rangeInfo.textContent=chartRange ? activeAxis.label+' · '+chartRange.map(formatValue).join('–')+' · '+(projection?.visible.length ?? 0)+' 条记录' :
      '在图上横向拖动可缩放，单击可定位数据记录。';
    studio.disabled=image.disabled=busy || canvas.hidden || !projection?.visible?.length || !activeCurves.some(c=>c.control.checked);
    goTrajectory.hidden=!row?.trajectorySource || !openTrajectory || !Number.isSafeInteger(row.trajectoryIndex);
    goTrajectory.disabled=busy;
    firstStructure.disabled=busy || !openInitial || !inputPath.value.trim();
    rowInfo.textContent=row ? [finite(row.step) ? '步 '+row.step : '记录 '+(+cursor.value+1),
      finite(row.time) && formatValue(row.time)+' fs',row.scfOK===false && 'SCF 未收敛',
      ...activeCurves.filter(curve=>curve.control.checked && finite(row[curve.key]))
        .map(curve=>curve.label+' '+formatValue(row[curve.key])+' '+curve.unit)].filter(Boolean).join(' · ') : '';
    showAtom.disabled=busy || !row?.refs?.[atomicKind.value];traceAtom.disabled=busy || !atomKeys.length;
    inspector.update(partial ? undefined : row,atomNumber.valueAsNumber);
  }
  async function inspectAtom(trace) {
    const id=atomNumber.valueAsNumber, key=atomicKind.value, item=rows[+cursor.value], ref=item?.refs?.[key];
    if (busy || (!trace && !ref) || (trace && !atomKeys.includes(key))) return;
    if (!Number.isSafeInteger(id) || id<1) { atomInfo.textContent='请输入原子序号。';return; }
    const current=++seriesNumber;
    atomInfo.textContent='正在读取原子数据…';setBusy(true);
    try {
      if (!trace) {
        const atoms=await sourceMap().get(ref.source).request('atoms',{ref,atom:id});
        if (disposed || current!==seriesNumber) return;
        const atom=atoms[0];
        atomInfo.textContent=atom ? [atom.element+' #'+id,atom.vector ? atom.vector.map(formatValue).join(' / ') :
          formatValue(atom.value),ref.unit==='unknown' ? '单位未确认' : ref.unit].join(' · ') : '该数据块没有这个原子。';
        return;
      }
      const chosen=ref ?? rows.find(row=>row.refs?.[key])?.refs[key];
      const source=sourceMap().get(chosen.source);
      const refs=rows.map(row=>row.refs?.[key]?.source===source.key ? row.refs[key] : null);
      const values=await source.request('atom-series',{refs,atom:id},updateProgress);
      if (disposed || current!==seriesNumber) return;
      const found=values[rows.indexOf(item)] ?? values.find(Boolean);
      if (!found) {atomInfo.textContent='没有读到此原子的记录。';return;}
      const columns=key==='force' ? ['atomFx','atomFy','atomFz','atomF'] :
        key==='fileForce' ? ['fileAtomFx','fileAtomFy','fileAtomFz','fileAtomF'] : [key+'Atom'];
      const identity={id,element:found.element,source:source.path};
      for (const column of columns) atomTraces.set(column,identity);
      for (const [i,row] of rows.entries()) {
        for (const column of columns) delete row[column];
        const value=values[i];
        if (!value || value.element!==found.element) continue;
        const numbers=value.vector ? [...value.vector,Math.hypot(...value.vector)] : [value.value];
        for (const [n,column] of columns.entries()) row[column]=numbers[n];
      }
      rebuildCurves(key==='mulliken' || key==='hirshfeld' ? 'spin' : key,columns);
      atomInfo.textContent=found.element+' #'+id+' · '+values.filter(value=>value?.element===found.element).length+' 条记录';
    } catch(error) { if (!disposed) atomInfo.textContent=error.message; }
    finally {if (!disposed) setBusy(false);}
  }
  async function exportDat(all,visibleOnly=false) {
    const curves=all ? [...curveGroups.flatMap(item=>item.curves),...rawSpeedColumns] : activeCurves.filter(curve=>curve.control.checked);
    if (!curves.length) return;
    const picked=main.data.runs[+runSelect.value]?.meta ?? {};
    const labels=new Map();
    for (const curve of curves) {
      const identity=atomTraces.get(curve.key);
      if (!identity) continue;
      if (!labels.has(identity)) labels.set(identity,[]);
      labels.get(identity).push(curve.key);
    }
    const traceMetadata=[...labels].map(([{id,element,source},keys])=>keys.join(', ')+' = '+element+' #'+id+' from '+source);
    try {
      const indices=visibleOnly ? projection.indices : undefined;
      const records=indices ? indices.map(index=>rows[index]) : rows;
      const sourceMetadata=curves.map(({key})=>{
        const reported=new Set();
        for (const row of records) if (finite(row[key])) reported.add(atomTraces.get(key)?.source ?? viewInfo.columnSource(row,key));
        const values=[...reported].filter(Boolean);
        return values.length ? 'column '+key+' sources '+values.join(' | ') : '';
      });
      const fileSegment=dataset.value.startsWith('file:') ? +dataset.value.split(':')[2]+1 : undefined;
      const speedExport=curves.some(curve=>curve.key==='maxSpeed' || curve.key==='rmsSpeed');
      const result=await saveDat(visibleOnly ? 'cp2k-range' : 'cp2k',cp2kDat(records,curves,{
        segment:fileSegment ?? +runSelect.value+1,mode:dataset.selectedOptions[0]?.textContent,
        metadata:[picked.version && 'version '+picked.version,picked.project && 'project '+picked.project,
          ...cp2kWavefunctionDat(currentWfn()),
          fileSegment && 'linked to primary segment '+(+runSelect.value+1),
          visibleOnly && 'visible '+axisChoice.value+' '+chartRange.join(' '),
          speedExport && 'Atomic speed magnitudes, RMS = sqrt(sum(|v_i|^2)/N). Raw file values only; no unit conversion.',
          ...traceMetadata,...sourceMetadata].filter(Boolean),sources:[path,...storage.filter(source=>source.run===+runSelect.value).map(item=>item.path)]}));
      if (!disposed && !result?.cancelled) note.textContent='DAT 已保存。';
    } catch(error) { if (!disposed) note.textContent=error.message; }
  }
  async function exportImage() {
    try {
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if (!blob) throw Error('无法导出图表。');
      const result=await saveChart({kind:'cp2k',format:'png',blob,width:canvas.width,height:canvas.height});
      if (!disposed && !result?.cancelled) note.textContent='图表已保存。';
    } catch(error) { if (!disposed) note.textContent=error.message; }
  }
  function geometrySelection() {
    return {input:inputPath.value.trim(),coordinates:coordinatesPath.value.trim(),cell:cellPath.value.trim()};
  }
  async function showInitial() {
    setBusy(true);geometryState.textContent='正在核对 CP2K 结构…';
    try {
      const reason=checkRole(coordinatesPath.value.trim(),'trajectory');
      if (reason) throw Error(reason);
      await openInitial(geometrySelection());
      if (!disposed) geometryState.textContent='已打开输入结构。';
    } catch(error) {if (!disposed) geometryState.textContent=error.message;}
    finally {if (!disposed) setBusy(false);}
  }
  async function showSchedule() {
    const file=inputPath.value.trim();
    if (!file) {geometryState.textContent='请先选定 CP2K 输入文件。';return;}
    const ticket=++scheduleTicket;
    declaredSchedule=[];drawSources();drawCoverage();updateSpeedCheck();
    try {
      const rows=await readSchedule(file);
      if (disposed || ticket!==scheduleTicket) return;
      declaredSchedule=rows;coverage.open=true;drawSources();drawCoverage();updateSpeedCheck();
      geometryState.textContent=rows.length ? '已读取输入中的显式写出设置。数据覆盖以各文件中实际写出的记录为准。' :
        '此输入未显式列出相关 PRINT 选项。';
    } catch(error) {if (!disposed && ticket===scheduleTicket) geometryState.textContent=error.message;}
  }
  async function generateNext() {
    if (busy) return;
    if (!restartFiles.value) {nextState.textContent='请先选择包含坐标和晶胞的 .restart。';return;}
    setBusy(true);nextState.textContent='正在读取所选重启文件…';
    try {
      await openNext({restart:restartFiles.value,wavefunction:wfnFiles.value,mode:nextMode.value});
      if (!disposed) nextState.textContent='已打开 CP2K 输入生成器。';
    } catch(error) {if (!disposed) nextState.textContent=error.message;}
    finally {if (!disposed) setBusy(false);}
  }
  async function showTrajectory() {
    const row=rows[+cursor.value], file=sourceMap().get(row.trajectorySource);
    setBusy(true);
    try {
      const reason=checkRole(file.path,'trajectory') || checkRole(coordinatesPath.value.trim(),'trajectory');
      if (reason) throw Error(reason);
      await openTrajectory(file.path,{...row,coordinateUnit:inspector.coordinateUnit(row)},geometrySelection()); }
    catch(error) { if (!disposed) note.textContent=error.message; }
    finally {if (!disposed) setBusy(false);}
  }
  const stopCanvasResize=observeCanvasResize([canvas],paint);
  runSelect.addEventListener('change',()=>{populateFiles();dataset.value='steps';changeDataset();if (!busy) void suggestEnergy();});
  dataset.addEventListener('change',()=>updateSeries());
  axisChoice.addEventListener('change',()=>{chartRange=undefined;paint();statusRow();});
  quantity.addEventListener('change',()=>{makeLegend();statusRow();});
  legend.addEventListener('change',statusRow);
  atomicKind.addEventListener('change',statusRow);
  atomNumber.addEventListener('change',statusRow);
  cursor.addEventListener('input',()=>{
    if (cursorPaint) return;
    cursorPaint=win.requestAnimationFrame(()=>{cursorPaint=0;paint();statusRow();});
  });
  files.addEventListener('change',()=>{resetSourceUnits();attach.disabled=busy || !files.value;});
  inputPath.addEventListener('input',()=>{scheduleTicket++;declaredSchedule=[];geometryState.textContent='';drawSources();drawCoverage();updateSpeedCheck();statusRow();});
  inputPath.addEventListener('change',()=>{initialCellRequest=undefined;inspector.refreshGeometry();});
  function selectX(at) {
    if (!drawing) return;
    let best=Infinity, distance=Infinity, index=+cursor.value;
    for (const [i,x] of drawing.xs.entries()) {
      const delta=Math.abs(x-at), offset=Math.abs(drawing.original[i]-Number(cursor.value));
      if (delta<best || delta===best && offset<distance) {
        best=delta;distance=offset;index=drawing.original[i];
      }
    }
    cursor.value=String(index);
    paint();statusRow();
  }
  bindCp2kBrush(canvas,()=>drawing,selectX,range=>{
    brush=undefined;
    if (projection.plotted.some(row=>plotNumber(row)>=range[0] && plotNumber(row)<=range[1])) {
      chartRange=range;paint();selectX((range[0]+range[1])/2);
    } else paint();
    statusRow();
  },range=>{brush=range;paint();});
  content.hidden=true;
  win.addEventListener('rdt-language-change',paint);
  win.addEventListener('rdt-language-change',translateWfn);
  void begin();
  return {focusRecord,dispose(){disposed=true;generation++;speedEvidence.dispose();if (cursorPaint) win.cancelAnimationFrame(cursorPaint);
    win.removeEventListener('rdt-language-change',translateWfn);
    win.removeEventListener('rdt-language-change',paint);closeAux?.();inspector.dispose();stopCanvasResize();reset();}};
}
