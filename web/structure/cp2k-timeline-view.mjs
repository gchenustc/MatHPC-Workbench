import {observeCanvasResize} from './canvas-resize.mjs';
import {velocityKind,velocityUnits,velocityHint,velocitySummary,velocityEvidence,velocityCadencePanel,velocityRoleError} from './cp2k-velocity-view.mjs';
import {cp2kTimeline,cp2kTimelineDat,cp2kRoleNames} from './cp2k-timeline.mjs';
import {cp2kSameObservation,foundCurves} from './cp2k-series.mjs';
import {paintOutcarPlot,plotColors} from './vasp-output-plot.mjs';
import {bindCp2kBrush,cp2kSourceState,readSavedCp2kSource,cp2kSpanLabel,sameCp2kVersion} from './cp2k-analysis-state.mjs';

export function openCp2kTimeline(parent,{path,read,entries,checkRole,velocityPlan,saveDat,openFrame,readRestart,initial,onState,saveSession}) {
  const doc=parent.ownerDocument, win=doc.defaultView;
  const el=(tag,text='',className='')=>Object.assign(doc.createElement(tag),{textContent:text,className});
  const btn=(text,fn,className='')=>{
    const button=Object.assign(el('button',text,className),{type:'button'});
    button.addEventListener('click',fn);return button;
  };
  const select=(node,values,previous=node.value)=>{
    node.replaceChildren(...values.map(([value,label])=>Object.assign(el('option',label),{value})));
    if (values.some(([key])=>String(key)===previous)) node.value=previous;
  };
  const field=(label,node)=>{
    const wrap=el('label','','vout-field');wrap.append(el('span',label),node);return wrap;
  };
  const dialog=el('dialog','','cp2k-builder cp2k-project-dialog');
  const header=el('header','','cp2k-builder-header');
  const title=el('div');title.append(el('h2','CP2K 续跑与算例对比'),el('p','按实际输出记录绘制时间轴'));
  header.append(title,btn('关闭',()=>dialog.close()));
  const form=el('div','','vout-actions output-check-actions');
  const filename=el('select'), format=el('select'), unit=el('select'), segment=el('select'), destination=el('select');
  const filePath=Object.assign(el('input'),{placeholder:'同目录文件名或服务器绝对路径'});
  const caseName=Object.assign(el('input'),{value:'算例 A',maxLength:40});
  select(filename,[['','选择同目录文件'],...[{path,name:path.split('/').at(-1)},...entries].map(item=>[item.path,item.name])]);
  filename.value=path;
  select(format,[['auto','按表头识别'],['trajectory','坐标 XYZ'],['force-xyz','力 XYZ'],[velocityKind,'速度 XYZ']]);
  select(unit,[['unknown','未确认'],['Ha/bohr','Ha/bohr'],['eV/Å','eV/Å']]);
  const unitField=field('力单位',unit);unitField.hidden=true;
  const speedUnit=el('select');
  select(speedUnit,velocityUnits);
  const speedField=field('速度单位',speedUnit), speedHint=el('span',velocityHint,'output-check-note');
  const nativeVelocity=Object.assign(el('input'),{type:'checkbox'});
  const nativeField=field('',nativeVelocity);
  const translateNativeVelocity=()=>{
    const label=nativeField.firstElementChild;
    label.translate=false;
    label.textContent=(win.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en') ?
      'Confirmed original CP2K 9.1 velocity and .ener from the same segment' : '已核实速度和 .ener 为同段 CP2K 9.1 原始输出';
  };
  translateNativeVelocity();win.addEventListener('rdt-language-change',translateNativeVelocity);
  nativeField.hidden=speedField.hidden=speedHint.hidden=true;
  const offset=Object.assign(el('input'),{type:'number',step:'any',value:'0'});
  offset.title='只有当两段原时间重置，并且你掌握同一物理时刻的两个实际记录时才填写。不会根据前一份日志末步计算偏移。';
  const readBtn=btn('读取文件',()=>void load(),'primary');
  const addBtn=btn('加入所选文件段',appendSource);
  const changeOffset=btn('更新已加入段的偏移',()=>{
    const index=destination.value;
    const target=index!=='' && segments[+index], value=offset.valueAsNumber;
    if (!target || !Number.isFinite(value)) return;
    target.offset=value;chartRange=cursor=undefined;update(index);publish();
    status.textContent='已更新 '+target.caseName+' 第 '+(+index+1)+' 段的偏移为 '+value+' fs。';
  });
  addBtn.disabled=true;
  form.append(field('同目录文件',filename),field('指定路径（可选）',filePath),field('文件格式',format),unitField,speedField,nativeField,readBtn,speedHint,
    field('文件中的运行段',segment),field('算例名',caseName),
    field('加入哪个续跑段',destination),field('此算例段的时间偏移（fs）',offset),addBtn,changeOffset);
  const status=el('p','','vout-status');status.setAttribute('role','status');
  const align=el('details','','vout-panel'), anchorOld=el('select'), anchorNew=el('select');
  const alignControls=el('div','','vout-actions');
  const candidate=el('p','','vout-caption');
  const alignButton=btn('用这两条观测记录计算偏移',()=>{
    const left=oldAnchors[+anchorOld.value], right=newAnchors[+anchorNew.value];
    if (!left || !right || !anchorOld.value || !anchorNew.value) return;
    const a=left.potential ?? left.trajectoryEnergy,b=right.potential ?? right.trajectoryEnergy;
    if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)>2e-7) {
      status.textContent='两条记录的能量不一致，请核对它们是否代表同一时刻。';return;
    }
    proposed=Number((left.time-right.time).toPrecision(12));
    candidate.textContent='候选偏移 '+proposed+' fs · 步 '+left.step+' / '+right.step+' · '+left.time+' / '+right.time+' fs。'+
      (Number.isFinite(a) && Number.isFinite(b) ? '能量相符，请确认来自同一物理时刻。' : '能量证据不足，请核对原计算后再确认。');
    applyAlignment.disabled=false;
  });
  const applyAlignment=btn('应用预览偏移',()=>{
    if (!Number.isFinite(proposed)) return;
    offset.value=String(proposed);destination.value='';proposed=undefined;applyAlignment.disabled=true;
    status.textContent='已填入待加入新段的时间偏移 '+offset.value+' fs。';drawBoundary();
  });
  alignControls.append(field('参考段的实际记录',anchorOld),field('待读取段的实际记录',anchorNew),alignButton,applyAlignment);
  align.append(el('summary','原时间重置时，用实际记录对齐'),el('p','先预览偏移，再确认两条观测代表同一物理时刻。','vout-caption'),alignControls,candidate);
  const boundaries=el('details','','vout-panel'), boundaryTable=el('div','','cp2k-scan-table');
  boundaries.append(el('summary','拼接前核对边界'),boundaryTable);
  const restartChoices=el('select'), restartState=el('p','','vout-caption');
  const restartList=el('ul','','vout-caption');
  if (readRestart) {
    select(restartChoices,[['','请选择 .restart'],...entries.filter(item=>/\.restart(?:\.bak-\d+)?$/i.test(item.name)).map(item=>[item.path,item.name])]);
    const verify=btn('读取重启状态',async()=>{
      const selected=restartChoices.value;
      if (!selected) {restartState.textContent='请先选择要核对的 .restart。';return;}
      verify.disabled=true;
      try {
        const model=await readRestart(selected);
        if (disposed) return;
        const line=[selected.split('/').at(-1),'显式起始步 '+(model.step ?? '无'),Number.isFinite(model.time) ?
          '显式起始时间 '+model.time+' fs' : '起始时间未确认',model.atoms+' 个原子',model.hasCell ? '有晶胞' : '未读到晶胞',
          model.hasVelocities ? '有速度' : '未读到完整速度'].join(' · ');
        const entry=restartRecords.get(selected) ?? el('li');
        entry.textContent=line;restartRecords.set(selected,entry);
        restartList.replaceChildren(...restartRecords.values());
        restartState.textContent='已核对所选重启文件。此处显示各文件声明的状态。';
        boundaries.open=true;
      } catch(error) {if (!disposed) restartState.textContent=error.message;}
      finally {verify.disabled=false;}
    });
    const restartRow=el('div','','vout-actions');restartRow.append(field('选定的重启文件',restartChoices),verify);
    boundaries.append(restartRow,restartState,restartList);
  }
  const sources=el('div','','cp2k-scan-table cp2k-timeline-sources');
  const note=el('p','逐份加入日志、热力学、坐标、力、速度或晶胞文件。用相同算例名串起续跑段，换一个算例名则用于叠加对比。','vout-caption');
  const controls=el('div','','vout-actions output-check-actions');
  const role=el('select'), metric=el('select'), axis=el('select'), point=el('select');
  select(axis,[['time','时间（ps）'],['step','原始步号']]);
  const save=btn('导出时间轴 DAT',()=>void download(),'primary');
  const saveVisible=btn('导出可见时间轴 DAT',()=>void download(true));
  const showAll=btn('显示全范围',()=>{chartRange=undefined;draw();publish();});
  const structure=btn('在工作台查看所选帧',()=>void showFrame());structure.hidden=true;
  controls.append(field('数据来源类型',role),field('曲线',metric),field('横轴',axis),field('坐标记录',point),structure,save,saveVisible,showAll);
  if (saveSession) controls.append(btn('保存到分析会话',()=>{
    if (loading) return;
    publish();status.textContent=saveSession() ? '当前续跑设置已写入分析会话。' : '无法保存当前分析会话。';
  }));
  const canvas=el('canvas','','vout-plot');canvas.setAttribute('aria-label','CP2K 续跑时间轴与多算例对比');
  const legend=el('p','','vout-caption'), messages=el('ul','','cp2k-builder-warnings');
  const rangeNote=el('p','','vout-caption');
  const speedEvidence=velocityEvidence(doc,key=>segments.flatMap(segment=>segment.files).find(file=>file.key===key)), speedPosition=Object.assign(el('input'),{type:'range',min:'0',max:'0',value:'0'});
  const speedFieldIndex=field('定位速度记录',speedPosition);
  const speedDetails=el('div','','output-check-panel');
  const speedChecks=new Map();
  const speedCheck=velocityCadencePanel(doc,{saveDat,locate:(row,trigger)=>{
    const index=speedRows.indexOf(row);
    if (disposed || index<0) return;
    speedPosition.value=String(index);cursor=axisValue(row);chartRange=undefined;
    draw();publish();speedEvidence.reveal(trigger);
  }});
  speedDetails.append(speedFieldIndex,speedCheck.root,speedEvidence.root);
  const scroll=el('div','','cp2k-project-pane is-active');
  scroll.style.gridTemplateColumns='minmax(0,1fr)';
  for (const table of [sources,boundaryTable]) {
    table.classList.add('output-check-scroll');table.style.contain='inline-size';table.tabIndex=0;
  }
  scroll.append(note,form,boundaries,align,status,sources,messages,controls,canvas,rangeNote,legend,speedDetails);
  dialog.append(header,scroll);parent.append(dialog);
  let available, loading=false, disposed=false, result={rows:[],sources:[],notes:[]}, pickedRows=[], columns=[], oldAnchors=[], newAnchors=[];
  let loadVersion=0, mixedForceUnits=false, mixedSpeedUnits=false, speedRows=[], proposed, drawing, chartRange, brush, cursor, shown=[], unitsByColumn;
  const segments=[], owners=new Set(), restartRecords=new Map();
  const stopResize=observeCanvasResize([canvas],draw);
  win.addEventListener('rdt-language-change',draw);
  function nameFor(file) {return file.name || file.path.split('/').at(-1);}
  function publish() {
    onState?.({segments:segments.map(item=>({caseName:item.caseName,offset:item.offset,
      files:item.files.map(file=>({...cp2kSourceState(file),segment:file.segment}))})),
      role:role.value,metric:metric.value,axis:axis.value,range:chartRange,speedIndex:+speedPosition.value,point:pickedRows[+point.value] &&
      {segment:pickedRows[+point.value].segment,path:segments[pickedRows[+point.value].segment-1]?.files.find(
        file=>file.key===pickedRows[+point.value].sourceKey)?.path,index:pickedRows[+point.value].trajectoryIndex},cursor});
  }
  function releaseUnused() {
    const retained=new Set(segments.flatMap(item=>item.files.map(file=>file.key)));
    if (available) retained.add(available.key);
    for (const source of owners) if (!retained.has(source.key)) {
      source.close();owners.delete(source);
    }
  }
  function invalidateSource() {
    loadVersion++;
    available=undefined;
    select(segment,[]);
    segment.disabled=addBtn.disabled=true;
    releaseUnused();
    refreshAnchors();
  }
  async function load() {
    const name=filePath.value.trim() || filename.value;
    if (loading || disposed) return;
    invalidateSource();
    if (!name) {status.textContent='请选择要读取的文件。';return;}
    const version=loadVersion;
    loading=true;readBtn.disabled=addBtn.disabled=true;
    status.textContent='正在读取所选文件…';
    try {
      const reason=checkRole?.(name,format.value) || velocityRoleError(name,format.value,{},[],
        segments.flatMap(segment=>segment.files).find(file=>file.path===name)?.data.kind);
      if (reason) throw Error(reason);
      const source=await read(name,format.value,format.value==='force-xyz' ? unit.value : 'unknown',
        undefined,undefined,format.value===velocityKind ? speedUnit.value : 'unknown');
      if (disposed || version!==loadVersion) {source.close();return;}
      if (!cp2kRoleNames[source.data.kind]) {source.close();throw Error('该文件缺少可拼接的日志、热力学、轨迹、晶胞、应力或力记录。');}
      available=source;owners.add(source);
      const choices=source.data.runs.map((run,i)=>[String(i),'第 '+(i+1)+' 段 · '+run.rows.length+' 条 '+(run.meta?.type ?? '')]);
      // These are the only roles used for velocity matching. A default zero index
      // must not establish correspondence on either side of a multi-run file.
      if ([velocityKind,'log','ener'].includes(source.data.kind) && choices.length>1)
        choices.unshift(['','请选择要加入的文件段']);
      select(segment,choices,'');
      segment.disabled=!source.data.runs.length;
      status.textContent=['已读取 '+nameFor(source)+'，请选择要加入的文件段。',
        source.data.kind===velocityKind && velocitySummary(source.data)].filter(Boolean).join(' · ');refreshAnchors();boundaries.open=true;
    } catch(error) {if (!disposed && version===loadVersion) status.textContent=error.message;}
    finally {if (!disposed) {loading=false;readBtn.disabled=false;addBtn.disabled=segment.disabled || segment.value==='';}}
  }
  function appendSource() {
    if (!available || loading || segment.value==='') return;
    const index=+segment.value;
    const value=offset.valueAsNumber;
    if (!Number.isFinite(value) || !caseName.value.trim()) {status.textContent='请填写算例名和有效的时间偏移。';return;}
    let target=destination.value==='' ? undefined : segments[+destination.value];
    if (target && (target.caseName!==caseName.value.trim() || target.offset!==value)) {
      status.textContent='同一续跑段共用算例名和时间偏移。要改变它们，请新建一段。';return;
    }
    if (!target) {
      target={caseName:caseName.value.trim(),offset:value,files:[]};segments.push(target);
    }
    const exists=segments.some(item=>item.files.some(row=>row.path===available.path && row.segment===index));
    if (exists) {status.textContent='这份文件的该段已经加入。';if (!target.files.length) segments.pop();return;}
    if (target.files.some(row=>row.data.kind===available.data.kind)) {
      status.textContent='同一续跑段中该类型已有来源，请建立独立的段或先移除已有来源。';return;
    }
    target.files.push({...available,segment:index,...(available.data.kind===velocityKind && nativeVelocity.checked && {velocityPrintProfile:'9.1'})});
    nativeVelocity.checked=false;
    chartRange=cursor=undefined;
    update(String(segments.indexOf(target)));
    if (available.data.kind===velocityKind) {
      role.value=velocityKind;
      if (!speedRows.some(row=>Number.isFinite(row.time))) axis.value='step';
      updateMetrics();
      const selected=speedRows.findIndex(row=>row.segment===segments.indexOf(target)+1);
      if (selected>=0) {speedPosition.value=String(selected);draw();}
    }
    publish();
    status.textContent='已加入 '+nameFor(available)+' 第 '+(index+1)+' 段。';
  }
  function update(selected=destination.value) {
    select(destination,[['','新建续跑段'],...segments.map((item,i)=>[String(i),item.caseName+' · 段 '+(i+1)])],selected);
    result=cp2kTimeline(segments);
    refreshAnchors();
    const table=el('table'), head=el('thead'), headRow=el('tr');
    for (const name of ['算例 / 段','文件','记录类型','原始覆盖','操作']) headRow.append(el('th',name));
    head.append(headRow);table.append(head);
    const body=el('tbody');
    for (const [index,entry] of result.sources.entries()) {
      const row=el('tr');
      for (const value of [entry.caseName+' / '+entry.segment,entry.source,cp2kRoleNames[entry.role],
        [cp2kSpanLabel(entry.coverage),entry.offset && '偏移 '+entry.offset+' fs',
          entry.role===velocityKind && velocitySummary(entry,entry)].filter(Boolean).join(' · ')]) row.append(el('td',value));
      const action=el('td');action.append(btn('移除',()=>{
        const target=segments[entry.segment-1];
        target.files.splice(index-result.sources.findIndex(item=>item.segment===entry.segment),1);
        if (!target.files.length) segments.splice(entry.segment-1,1);
        releaseUnused();
        chartRange=cursor=undefined;update('');publish();
      }));
      row.append(action);body.append(row);
    }
    table.append(body);sources.replaceChildren(table);
    messages.replaceChildren(...result.notes.map(text=>el('li',text)));
    select(role,[...new Set(result.rows.map(row=>row.role))].map(key=>[key,cp2kRoleNames[key]]));
    speedRows=result.rows.filter(row=>row.role===velocityKind);
    speedChecks.clear();
    for (const entry of result.sources) if (entry.role===velocityKind) {
      const files=segments[entry.segment-1].files;
      const source=files.find(file=>file.data.kind===velocityKind);
      speedChecks.set(entry.segment,{source,index:source.segment,segment:entry.segment,
        rows:[],evidence:entry,plan:velocityPlan?.(source,files)});
    }
    for (const row of speedRows) speedChecks.get(row.segment).rows.push(row);
    for (const check of speedChecks.values()) check.rows.sort((a,b)=>a.refs.velocity.line-b.refs.velocity.line);
    pickedRows=result.rows.filter(row=>row.role==='trajectory' && Number.isSafeInteger(row.trajectoryIndex));
    select(point,pickedRows.map((row,i)=>[String(i),row.caseName+' · 段 '+row.segment+' · 步 '+row.step+' · '+(row.rawTime ?? '时间缺失')]));
    point.disabled=!pickedRows.length;structure.hidden=!pickedRows.length || !openFrame;
    save.disabled=!result.rows.length;
    const all=foundCurves(result.rows,'unknown','unknown').flatMap(group=>group.curves);
    if (speedRows.length && !all.some(curve=>curve.key==='maxSpeed')) all.push({key:'maxSpeed'},{key:'rmsSpeed'});
    columns=[...new Set(all.map(curve=>curve.key))];
    unitsByColumn=new Map(all.map(curve=>[curve.key,['maxFileForce','rmsFileForce'].includes(curve.key) ? 'see force_unit' :
      ['maxSpeed','rmsSpeed'].includes(curve.key) ? 'see velocity_unit' : curve.unit]));
    updateMetrics();
  }
  function refreshAnchors() {
    const selectSample=rows=>rows.length>400 ? [...rows.slice(0,200),...rows.slice(-200)] : rows;
    oldAnchors=selectSample(result.rows.filter(row=>row.caseName===caseName.value.trim() && Number.isFinite(row.time)));
    addBtn.disabled=loading || segment.disabled || segment.value==='';
    newAnchors=segment.value==='' ? [] : selectSample((available?.data.runs[+segment.value]?.rows ?? []).filter(row=>Number.isFinite(row.time)));
    select(anchorOld,[['','选已有记录'],...oldAnchors.map((row,i)=>[String(i),row.source+' · 步 '+row.step+' · '+row.time+' fs'])],'');
    select(anchorNew,[['','选新段记录'],...newAnchors.map((row,i)=>[String(i),'步 '+row.step+' · '+row.time+' fs'])],'');
    alignButton.disabled=true;applyAlignment.disabled=true;proposed=undefined;candidate.textContent='';
    changeOffset.disabled=destination.value==='' || !Number.isFinite(offset.valueAsNumber);
    drawBoundary();
  }
  function drawBoundary() {
    const name=caseName.value.trim(), target=destination.value!=='' && segments[+destination.value];
    const asCase=segments.filter(item=>item.caseName===name);
    const previous=target ? asCase[asCase.indexOf(target)-1] ?? target : asCase.at(-1);
    const next=available && segment.value!=='' ? {...available,segment:+segment.value} : undefined;
    const table=el('table'), head=el('thead'), first=el('tr'), body=el('tbody');
    for (const label of ['数据类型','已有段末记录','待读取段首记录','边界证据']) first.append(el('th',label));
    head.append(first);table.append(head,body);
    const oldFiles=new Map((previous?.files ?? []).map(file=>[file.data.kind,file]));
    const types=new Set([...oldFiles.keys(),...(next ? [next.data.kind] : [])]);
    function showRows(items,timeOffset) {
      return items.map(row=>[Number.isFinite(row.step) && '步 '+row.step,Number.isFinite(row.time) &&
        row.time+' fs'+(timeOffset ? ' → '+Number((row.time+timeOffset).toPrecision(10))+' fs' : ''),
        Number.isFinite(row.potential ?? row.trajectoryEnergy) && (row.potential ?? row.trajectoryEnergy)+' Ha'].filter(Boolean).join(' · '));
    }
    for (const type of types) {
      const old=oldFiles.get(type);
      const before=old?.data.runs[old.segment]?.rows.slice(-3) ?? [];
      const after=next?.data.kind===type ? next.data.runs[next.segment]?.rows.slice(0,3) ?? [] : [];
      const x=previous?.offset ?? 0, y=offset.valueAsNumber;
      const comparable=type===velocityKind ? [] : before.flatMap(left=>after.filter(right=>cp2kSameObservation(
        {...left,time:Number.isFinite(left.time) ? left.time+x : undefined},
        {...right,time:Number.isFinite(right.time) && Number.isFinite(y) ? right.time+y : undefined})));
      const row=el('tr');
      row.append(el('th',cp2kRoleNames[type]));
      for (const [items,shift,file] of [[before,x,old],[after,Number.isFinite(y) ? y : 0,next?.data.kind===type && next]]) {
        const cell=el('td');
        if (file) cell.append(el('strong',nameFor(file)));
        for (const line of showRows(items,shift)) cell.append(el('div',line));
        if (!items.length) cell.append(el('div','—'));
        row.append(cell);
      }
      row.append(el('td',type===velocityKind ? '速度逐段独立保留，不跨段拼接。' : comparable.length ? comparable.length+' 组观测可核对' : before.length && after.length ? '此窗口未找到可配对观测' : '仅有一侧记录'));
      body.append(row);
    }
    boundaryTable.replaceChildren(types.size ? table : el('p','读取待加入的文件后可查看首末记录。','vout-caption'));
  }
  for (const node of [anchorOld,anchorNew]) node.addEventListener('change',()=>{
    alignButton.disabled=anchorOld.value==='' || anchorNew.value==='';
    proposed=undefined;applyAlignment.disabled=true;candidate.textContent='';
  });
  function inputsChanged() {
    nativeVelocity.checked=false;
    invalidateSource();
    status.textContent='文件或格式已更改，请读取当前选择。';
  }
  filename.addEventListener('change',()=>{filePath.value='';speedUnit.value='unknown';inputsChanged();});
  filePath.addEventListener('input',()=>{speedUnit.value='unknown';inputsChanged();});
  format.addEventListener('change',()=>{
    unitField.hidden=format.value!=='force-xyz';nativeField.hidden=speedField.hidden=speedHint.hidden=format.value!==velocityKind;nativeVelocity.checked=false;inputsChanged();
  });
  speedUnit.addEventListener('change',inputsChanged);
  unit.addEventListener('change',inputsChanged);
  destination.addEventListener('change',()=>{
    if (destination.value==='') {refreshAnchors();return;}
    const target=segments[+destination.value];caseName.value=target.caseName;offset.value=target.offset;
    refreshAnchors();
  });
  for (const node of [caseName,segment]) node.addEventListener('change',refreshAnchors);
  offset.addEventListener('input',()=>{
    changeOffset.disabled=destination.value==='' || !Number.isFinite(offset.valueAsNumber);
    drawBoundary();
  });
  function updateMetrics() {
    const records=result.rows.filter(row=>row.role===role.value);
    const forceFiles=segments.flatMap(item=>item.files).filter(file=>file.data.kind==='force-xyz');
    const forceSources=new Set(forceFiles.map(file=>file.data.forceUnit ?? 'unknown'));
    const forceUnit=forceSources.size===1 ? [...forceSources][0] : 'unknown';
    mixedForceUnits=role.value==='force-xyz' && forceFiles.length>1 && (forceSources.size>1 || forceUnit==='unknown');
    const speedSources=result.sources.filter(item=>item.role===velocityKind);
    const commonUnit=speedSources[0]?.velocityUnit ?? 'unknown';
    mixedSpeedUnits=role.value===velocityKind && (speedSources.some(source=>source.velocityUnitSource==='conflict') ||
      speedSources.length>1 && (commonUnit==='unknown' || speedSources.some(source=>source.velocityUnit!==commonUnit)));
    const curves=mixedForceUnits || mixedSpeedUnits ? [] : foundCurves(records,forceUnit,commonUnit).flatMap(group=>group.curves);
    speedDetails.hidden=role.value!==velocityKind || !speedRows.length;
    // A speed record is not a coordinate index, even if this segment also contains positions.
    point.parentElement.hidden=role.value===velocityKind;
    structure.hidden=role.value===velocityKind || !pickedRows.length || !openFrame;
    speedPosition.max=String(Math.max(0,speedRows.length-1));
    speedPosition.disabled=speedRows.length<2;
    speedPosition.value='0';
    select(metric,curves.map(curve=>[curve.key,curve.label+(curve.unit ? '（'+curve.unit+'）' : '')]));
    metric.disabled=!curves.length;
    draw();
  }
  const axisValue=row=>axis.value==='step' ? row.step : Number.isFinite(row.time) ? row.time/1000 : undefined;
  function draw() {
    const speedRow=!speedDetails.hidden && speedRows[+speedPosition.value];
    const check=speedRow ? speedChecks.get(speedRow.segment) : undefined;
    speedCheck.update(check);speedEvidence.update(speedRow,check?.source);
    saveVisible.disabled=true;showAll.disabled=!chartRange;
    if (mixedForceUnits || mixedSpeedUnits) {
      canvas.hidden=true;drawing=null;shown=[];
      rangeNote.textContent='';
      legend.textContent=mixedSpeedUnits ? '速度单位不同或未确认，不叠加曲线。可逐帧核对原值或导出。' : '力记录的单位不同或有未确认的单位。确认并统一单位后才能比较曲线。';
      return;
    }
    const points=result.rows.filter(row=>{
      const at=axisValue(row);
      return row.role===role.value && Number.isFinite(at) && (!chartRange || at>=chartRange[0] && at<=chartRange[1]);
    });
    shown=points;
    points.sort((a,b)=>axisValue(a)-axisValue(b) || a.segment-b.segment);
    const names=[...new Set(points.map(row=>row.caseName))];
    const palette=new Map(names.map((name,i)=>[name,plotColors[i%plotColors.length]]));
    const bySegment=new Map();
    for (const point of points) {
      if (!bySegment.has(point.segment)) bySegment.set(point.segment,[]);
      bySegment.get(point.segment).push(point);
    }
    const curves=[...bySegment].map(([id,list])=>{
      const cadence=result.sources.find(item=>item.segment===id && item.role===role.value)?.coverage.cadence;
      return {rows:list,unit:metric.selectedOptions[0]?.textContent ?? '',color:palette.get(list[0].caseName),
        value:point=>point[metric.value],breakBefore:(row,prev)=>axisValue(row)<=axisValue(prev) ||
          row.overlap || prev.overlap || Boolean(cadence && row.step-prev.step>cadence)};
    });
    const axisConfig={label:axis.selectedOptions[0]?.textContent ?? '',value:axisValue};
    canvas.hidden=!points.length;
    drawing=points.length ? paintOutcarPlot(canvas,{rows:points,axis:axisConfig,curves,active:cursor,brush}) : null;
    rangeNote.textContent=chartRange ? axisConfig.label+' · '+chartRange.map(n=>Number(n.toPrecision(9))).join('–')+' · '+points.length+' 条记录' :
      '在图上横向拖动可缩放。';
    saveVisible.disabled=!chartRange || !shown.length || !metric.value;
    if (role.value===velocityKind && !points.length && !chartRange && axis.value==='time')
      rangeNote.textContent='未报告时间，请改用原始步号。';
    legend.replaceChildren(...names.map(name=>{
      const label=el('span','● '+name+'   ');label.style.color=palette.get(name);return label;
    }));
  }
  async function showFrame() {
    const row=pickedRows[+point.value];
    const source=segments.flatMap(item=>item.files).find(file=>file.key===row?.sourceKey);
    if (!source) return;
    try {await openFrame(source.path,row);}
    catch(error) {if (!disposed) status.textContent=error.message;}
  }
  async function download(visible=false) {
    try {
      const saved=await saveDat(visible ? 'timeline-range' : 'timeline',cp2kTimelineDat(visible ? {rows:shown} : result,
        visible ? [metric.value] : columns,visible ? {axis:axis.value,range:chartRange,role:role.value} : undefined,unitsByColumn));
      if (!disposed && !saved?.cancelled) status.textContent='已导出原始步号、原始时间、对齐时间与来源标记。';
    } catch(error) {if (!disposed) status.textContent=error.message;}
  }
  function selectX(at) {
    if (!shown.length) return;
    const record=shown.reduce((nearest,row)=>Math.abs(axisValue(row)-at)<Math.abs(axisValue(nearest)-at) ? row : nearest,shown[0]);
    cursor=axisValue(record);
    const speedIndex=speedRows.indexOf(record);
    if (speedIndex>=0) speedPosition.value=String(speedIndex);
    const index=pickedRows.indexOf(record);
    if (index>=0) point.value=String(index);
    draw();publish();
  }
  bindCp2kBrush(canvas,()=>drawing,selectX,range=>{
    brush=undefined;
    if (shown.some(row=>axisValue(row)>=range[0] && axisValue(row)<=range[1])) {
      chartRange=range;draw();selectX((range[0]+range[1])/2);
    } else draw();
  },range=>{brush=range;draw();});
  metric.addEventListener('change',()=>{draw();publish();});
  axis.addEventListener('change',()=>{cursor=chartRange=undefined;draw();publish();});
  role.addEventListener('change',()=>{cursor=chartRange=undefined;updateMetrics();publish();});
  speedPosition.addEventListener('input',()=>{
    const row=speedRows[+speedPosition.value];
    if (row) {cursor=axisValue(row);draw();publish();}
  });
  point.addEventListener('change',()=>{cursor=axisValue(pickedRows[+point.value]);draw();publish();});
  async function restore() {
    if (!initial?.segments?.length) return;
    loading=true;readBtn.disabled=true;
    status.textContent='正在核对分析会话中的续跑文件…';
    const changed=[];
    try {
      for (const entry of initial.segments) {
        const target={caseName:entry.caseName,offset:entry.offset,files:[]};
        let verified=true;
        for (const file of entry.files) {
          try {
            const reason=checkRole?.(file.path,file.format);
            if (reason) throw Error(reason);
            const source=await readSavedCp2kSource(file,read);
            if (disposed) {source.close();return;}
            if (!cp2kRoleNames[source.data.kind] || !source.data.runs[file.segment]) {
              source.close();verified=false;changed.push(file.path);continue;
            }
            if (!sameCp2kVersion(source.version,file.version)) {verified=false;changed.push(file.path);}
            owners.add(source);target.files.push({...source,segment:file.segment});
          } catch {verified=false;changed.push(file.path);}
          if (disposed) return;
        }
        if (target.files.length) {
          if (!verified || !Number.isFinite(target.offset)) target.offset=0;
          segments.push(target);
        }
      }
      axis.value=initial.axis==='step' ? 'step' : 'time';
      update('');
      if ([...role.options].some(option=>option.value===initial.role)) role.value=initial.role;
      updateMetrics();
      if ([...metric.options].some(option=>option.value===initial.metric)) metric.value=initial.metric;
      if (!changed.length) {
        const found=pickedRows.findIndex(row=>row.segment===initial.point?.segment && row.trajectoryIndex===initial.point?.index &&
          segments[row.segment-1]?.files.find(file=>file.key===row.sourceKey)?.path===initial.point?.path);
        if (found>=0) point.value=String(found);
        if (initial.range?.length===2 && initial.range.every(Number.isFinite)) chartRange=initial.range;
        if (Number.isSafeInteger(initial.speedIndex) && speedRows[initial.speedIndex]) speedPosition.value=String(initial.speedIndex);
        cursor=initial.cursor;
      }
      status.textContent=changed.length ? '以下来源需要重新核对，受影响段的时间偏移已暂用 0 fs · '+changed.join('；') :
        '已恢复保存的续跑来源、对齐和视图。';
      draw();publish();
    } finally {if (!disposed) {loading=false;readBtn.disabled=false;}}
  }
  dialog.addEventListener('close',()=>{disposed=true;speedEvidence.dispose();win.removeEventListener('rdt-language-change',translateNativeVelocity);speedCheck.update();speedEvidence.update();stopResize();win.removeEventListener('rdt-language-change',draw);for (const source of owners) source.close();dialog.remove();},{once:true});
  invalidateSource();update();dialog.showModal();
  void restore();
  return ()=>{if (dialog.open) dialog.close();};
}
