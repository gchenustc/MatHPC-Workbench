import {nextActions} from './potential-workflow-view.mjs';
import {recheckPair} from './potential-frozen-pair-view.mjs';
import {frameParent,compatibleRevision} from './potential-workflow.mjs';
import {potentialLattice} from './potential-lattice.mjs';
import {researchUI,setNote} from './research-ui.mjs';
import {checkFrame} from './potential-check.mjs';
import {knownVersions,installedBlob,localSibling,storedSource as sourceFor} from './potential-files.mjs';
import {showPotentialLibrary,showModelDetails,installPotential} from './potential-library.mjs';
import {calculatorFrame,composition,potentials} from './energy-calculator.mjs';
import {wulffPreview} from './potential-materials-shape.mjs';
import {methodExtra,methods,needsPotential} from './potential-research.mjs';
import {createStudyInput} from './potential-research-input.mjs';
import {openSupercell,supercellPlan,supercellFrames} from './potential-supercell.mjs';
import {createFileImport} from './potential-file-import.mjs';
import {directFrameControls} from './potential-import-controls.mjs';
import {completeVelocities,velocityFrame,discardVelocities} from './potential-velocity.mjs';
import {potentialMethod} from '../interface/potential-method-search.mjs';
import {openMethodPicker} from './potential-research-form.mjs';
import {createPotentialForm} from './potential-form.mjs';
import {outputControls} from './potential-output-view.mjs';
import {readTask,taskText,taskModelReview} from './potential-tasks.mjs';
import {firstMismatch,modelSlots,modelSlotName} from './potential-model-match.mjs';
import {referencePreflight} from './potential-reference-data.mjs';
import {potentialQueue as queue} from './potential-queue.mjs';
import {queueFilters,jobTitle,jobTime,jobWindow} from './potential-job-list.mjs';
import {mountPotentialResult,resultFrame} from './potential-result-view.mjs';
import {openResultOrComparison,openResultOrComparisonFolder} from './potential-comparison-output.mjs';
import {groupSelector} from './potential-group-picker.mjs';
import {terminalState} from './potential-comparison.mjs';
import {mountComparison} from './potential-comparison-view.mjs';
import {mountViewport} from './visual/viewport.mjs';

const friendly=(ui,e)=>ui.english?e?.english||e?.en||e?.message:e?.zh||e?.message;
function pill(ui,name,suffix){
  const {el}=ui,span=el('span','pw-chip',name);
  if(suffix)span.append(el('small','',suffix));return span;
}
function intro(ui){
  const {el,tr}=ui,box=el('div','pw-empty');
  const art=el('img','pw-lattice');art.alt='';art.src=potentialLattice;art.draggable=false;
  box.append(art,el('h3','',tr('从一个结构开始','Start from a structure')),
    el('p','pw-sub',tr('可直接拖入文件','Or drop a file here')));
  return box;
}
export function openPotentialWorkbench({doc=document,page='home',frame,initialTask='single',initialModel,saveChart,saveText,onApply,
  quick=false,sourceLabel,lockBasis,onSingle,quickNote,lammpsUnits,openLegacy,applyLabel,selectedIndices=[]}={}){
  const existing=doc.querySelector('dialog.pw-workbench[open]');
  if(existing&&!frame){existing.focus();return existing;}
  const ui=researchUI(doc),{tr,el,btn,ref,row,field,input,win}=ui;
  const fullTitle=tr('通用势计算工作台','ML potential workbench');
  const fullNote=tr('本机计算 · 模型按需获取','Local calculations · On-demand models');
  const {panel,main,actions,signal}=ui.dialog('pw pw-workbench',quick?tr('通用势试算','Quick potential calculation'):fullTitle,
    quickNote||fullNote);
  panel.querySelector('h2').dataset.glyph='cube';
  panel.classList.toggle('pw-quick',quick);
  const nav=el('nav','pw-nav'),message=ref(el('div','pw-message'),'workbenchNote');
  message.setAttribute('role','status');message.hidden=true;
  const note=(text,error=false)=>setNote(message,text,error);
  const pages=new Map(),tabs=new Map();
  // The right to apply a frame belongs to the calling editor and in-memory
  // job, never to an archive ID or another window's copy of that job.
  const own=new WeakSet(),localGroups=new WeakSet(),localPackets=new WeakSet(),jobCards=new Map();
  let groupWatch=null,staleGroup=false;
  let readId=0,current=page,activeResult=null,output=null,resultAbort=null,autoView=null,resultUI,autoGroup=null,groupSettings;
  function tab(key,cn,en){
    const item=btn(tr(cn,en),'pw-'+key,()=>switchTo(key),'plain');
    item.dataset.glyph={home:'plus',jobs:'clock',results:'chart'}[key];
    const pane=ref(el('section','pw-page pw-'+key),'pw-page-'+key);
    nav.append(item);tabs.set(key,item);pages.set(key,pane);
    return pane;
  }
  const home=tab('home','新建计算','New calculation'),jobs=tab('jobs','任务队列','Queue'),results=tab('results','结果','Results');
  main.append(nav,message,home,jobs,results);
  const openFile=input('file','openResultFile',{hidden:true,accept:'.mhresult,.zip'});
  const openFolder=input('file','openResultFolder',{hidden:true});openFolder.webkitdirectory=true;
  main.append(openFile,openFolder);
  const resetOpen=picker=>{picker.value='';picker.click();};
  function switchTo(key){
    ++readId;
    if(!pages.has(key))key='home';
    current=key;
    if(key!=='results')resultUI?.pause();
    if(key!=='jobs'){autoView=null;autoGroup=null;}
    for(const [k,pane] of pages){
      pane.hidden=k!==key;tabs.get(k).setAttribute('aria-current',k===key?'page':'false');
    }
    note('');main.scrollTop=0;
    if(key==='home'){paint();changed();}
    if(key==='jobs')listJobs();
    if(key==='results'&&!activeResult)emptyResult();
  }
  function emptyResult(){
    const box=el('section','pw-card pw-result-intro');
    box.append(el('h3','',tr('打开计算结果','Open calculation results')),
      el('p','pw-sub',tr('离线查看无需安装模型。','No model needed for offline viewing.')),
      row(btn(tr('打开 .mhresult 或对比 ZIP','Open .mhresult or comparison ZIP'),'readResult',()=>resetOpen(openFile),'primary'),
        btn(tr('选择结果目录','Choose result folder'),'readFolder',()=>resetOpen(openFolder))));
    if(staleGroup)box.append(el('p','pw-warning',tr('对比任务已变化。请从任务队列重新打开。','The comparison changed. Reopen it from the queue.')));
    if(output)box.append(btn(tr('返回最近一次结果','Return to latest result'),'returnResult',()=>show(output),'plain'));
    results.replaceChildren(box);
  }
  function clearView(){
    resultAbort?.abort();resultUI=null;activeResult=null;groupWatch=null;staleGroup=false;
    results.replaceChildren();
  }
  function queueChanged(job,removed){
    // Imported archives can have exactly the same IDs as active jobs.
    // Invalidate only views actually opened from this queue.
    if(removed){
      own.delete(job);
      if(localPackets.has(output)&&output.id===job.id)output=null;
      if(localPackets.has(activeResult)&&activeResult.id===job.id)clearView();
    }
    if(groupWatch&&groupWatch.id===job.group?.id&&(removed||job.state==='queued')){
      groupWatch.invalidate();groupWatch=null;
    }
    if(current==='results'&&!activeResult)emptyResult();
  }
  function showGroup(batch,selection){
    if(signal.aborted)return;
    clearView();activeResult=batch;switchTo('results');
    if(localGroups.has(batch)){
      for(const {packet} of batch.entries)if(packet)localPackets.add(packet);
      groupWatch={id:batch.group.id,invalidate:()=>{clearView();staleGroup=true;}};
    }
    mountComparison(ui,results,batch,{
      saveText,saveChart,selection,recheck:quick?null:openPair,showMember:(p,i,trace,visit)=>show(p,batch,i,trace,visit),
      revealJob:localGroups.has(batch)?index=>revealJob(batch,index):null,
      openAnother:()=>{clearView();emptyResult();}
    });
  }
  function revealJob(batch,index){
    const member=batch.entries[index];
    const job=queue.jobs.find(j=>j.id===member.id&&j.group?.id===batch.group.id&&j.group.index===index);
    if(!job){
      note(tr('此任务已从队列移除。','This job was removed from the queue.'),true);
      return;
    }
    pendingReveal=job;filters.reset();switchTo('jobs');
    const card=jobCards.get(job);
    // Navigating to a member must never restart or cancel it.
    const target=card.querySelector('[data-rs=resumeJob],[data-rs=viewJob]')??card;
    if(target===card)card.tabIndex=-1;
    target.focus({preventScroll:true});
    card.scrollIntoView({block:'center'});
    if(member.state==='unreadable')note(member.error?.code==='missingResult'?friendly(ui,member.error):
      tr('此结果未计入对比，请单独核对。','This result was excluded. Check it separately.'),true);
  }
  function requestResult(){
    // A user-selected result takes precedence immediately, even when its
    // archive is still loading as a newer worker finishes in the background.
    autoView=null;autoGroup=null;
    return ++readId;
  }
  async function viewGroup(id){
    const index=requestResult();
    try{
      const batch=await queue.comparison(id);
      if(index===readId&&current==='jobs'){localGroups.add(batch);showGroup(batch);}
    }catch(e){if(!signal.aborted&&index===readId)note(friendly(ui,e),true);}
  }
  function openPair(packets,index,active=0){
    recheckPair(ui,packets,index,{active,prepare:(pair,ids)=>{
      picker.replace('batch',ids);
      form.startNew('batch',ids,pair[0]);
      setSource(pair.map(({frame,parent},i)=>({frame,parent,name:(i?'B':'A')+' · '+parent.model+tr(' 帧 ',' frame ')+parent.frame,ordinal:1,count:1})));
      switchTo('home');
      if(ids.length<2)note(tr('要比较能差，点「多势对比」再选一个势。','Choose another model under Compare models to compare energy differences.'));
    }});
  }
  function show(packet,batch,selectedIndex,initialTrace,visit){
    if(signal.aborted)return;
    clearView();resultAbort=new AbortController();activeResult=output=packet;switchTo('results');
    const local=queue.jobs.some(j=>own.has(j)&&j.packet===packet);
    if(local&&packet.settings.mode==='single')onSingle?.(packet);
    const apply=local&&packet.settings.mode==='relax'&&onApply;
    resultUI=mountPotentialResult(results,packet,{signal:resultAbort.signal,saveChart,saveText,lammpsUnits:local?lammpsUnits:undefined,
      initialTrace,initialIndex:selectedIndex??(packet.settings.mode==='relax'?packet.rows.length-1:0),applyLabel,
      applyFrame:apply&&(async f=>{if((await apply(f))!==false)panel.close();}),
      continueFrom:quick?null:index=>openMethodPicker(ui,null,k=>{
        form.choose('task',k);
        if(k==='ensembleRun')form.study.set('start',packet.settings.mode==='ensembleRun'?'resume':'previous');
        if(k==='modeSoftening')form.study.set('volumeInput','qha');
        attach(packet);switchTo('home');
      },{filter:k=>methods[k]?.extra==='packet'||(k==='modeSoftening'&&packet.settings.mode==='qha'),heading:tr('下一步','Next step'),
        prior:dialog=>nextActions(ui,packet,index,{
          start:(task,velocities=false)=>fromResult(task,resultFrame(packet,index),index,velocities),
          recheck:()=>{
            const packets=batch?batch.entries.filter(e=>e.state==='done'&&e.packet).map(e=>e.packet):[packet];
            openPair(packets,index,packets.indexOf(packet));
          }
        },dialog)}),
      reuseStart:quick?null:(f,index,raw)=>fromResult('md',f,index,true,raw),
      useFrame:quick?null:useSnapshot,openAnother:()=>{clearView();emptyResult();}});
    function fromResult(task,f,index,velocities,raw=false){
      const r=packet.rows[index];
      const exact=compatibleRevision(packet.models.find(m=>m.id===r.modelId));
      const ids=exact?[r.modelId]:[];
      picker.replace(task);
      form.startNew(task,ids,{charge:r.charge??0,multiplicity:r.multiplicity??1,velocities,
        removeDrift:raw&&packet.settings.removeDrift===true});
      useSnapshot(f,index,raw?'input':'frame');
      if(!exact)note(tr('原版本不可用，请检查当前选择的势。','Original revision unavailable. Check the selected model.'),true);
    }
    function useSnapshot(f,index,scope='frame'){
      const parent=Number.isSafeInteger(index)?frameParent(packet,index,scope):undefined;
      const name=scope==='input'?tr('初态 · 导入速度','Initial geometry · imported velocities'):tr('结果帧','Result frame')+(parent?' '+parent.frame:'');
      setSource([{frame:f,parent,name,ordinal:1,count:1}]);switchTo('home');
      if(parent&&!['completed','converged'].includes(parent.status))note(tr('上一段未确认收敛，启动前请检查结构。','Previous segment convergence unconfirmed. Inspect the frame before starting.'),true);
    }
    if(batch){
      const back=row(btn(tr('返回多势对比','Back to comparison'),'backGroup',()=>showGroup(batch,visit),'plain'));
      results.prepend(back);
      // A sibling changing does not invalidate the selected model itself.
      if(localGroups.has(batch))groupWatch={id:batch.group.id,invalidate:()=>{back.remove();batch=null;}};
    }
  }
  async function readPackage(input){
    if(!input.files.length)return;
    clearView();switchTo('results');const id=readId;note(tr('正在核验文件和逐帧数据…','Checking files and frame data…'));
    try{
      const result=await (input===openFile?openResultOrComparison(input.files[0]):openResultOrComparisonFolder(input.files));
      if(id===readId&&!signal.aborted&&current==='results'){
        if(result.group)showGroup(result);else show(result);
      }
    }catch(e){if(id===readId&&!signal.aborted)note(friendly(ui,e),true);}
  }
  openFile.onchange=()=>readPackage(openFile);openFolder.onchange=()=>readPackage(openFolder);
  const file=input('file','potentialInput',{hidden:true,multiple:true}),slot=el('section','pw-card pw-preview');
  const canvas=ref(el('canvas','pw-canvas'),'structurePreview'),stage=el('div','pw-stage'),empty=intro(ui);
  canvas.tabIndex=0;canvas.setAttribute('aria-label',tr('三维结构预览','3D structure preview'));
  let marked=new Set();
  const preview=mountViewport(canvas,{onPick:i=>{
    if(i<0||!sources[0]||form.locks.hidden||!form.locks.open)return;
    if(!form.editor.drafting)form.editor.focus();
    form.editor.pick(i);
  }}),caption=el('div','pw-caption');
  const pick=btn(tr('选择结构','Choose structure'),'chooseStructure',()=>{file.value='';file.click();});
  const replace=btn(tr('更换','Replace'),'replaceStructure',()=>pick.click(),'plain');
  const clear=btn(tr('移除','Remove'),'clearStructure',()=>setSource([]),'plain');
  const frameNumber=input('number','inputFrame',{min:1,step:1,value:1});
  const frameChooser=field(tr('轨迹帧','Frame'),frameNumber);
  const fit=btn(tr('适配窗口','Fit to window'),'previewFit',()=>preview.fit(),'plain');
  const addDemo=(id,cn,en)=>btn(tr(cn,en),'demo-'+id,()=>{
    const molecular=id==='orbmol';
    const frame=checkFrame(id);
    // The install probe is displaced to exercise the force kernel. For studies
    // start from the symmetric cell instead, so it has no spurious optical force.
    if(!molecular)frame.atoms[1].position=[1.1,1.1,1.1];
    setSource([{name:tr('示例','Example')+' · '+(molecular?'H₂O':'SiC'),frame,ordinal:1,count:1}]);
  },'plain');
  const demos=row(addDemo('nep89','晶体示例','Crystal'),addDemo('orbmol','分子示例','Molecule'));
  pick.dataset.glyph='folderOpen';demos.classList.add('pw-demos');
  empty.append(pick,demos);stage.append(canvas,empty);
  const title=el('strong',''),sourceBar=el('div','pw-between');
  const chooseRules=btn(tr('选原子加约束','Pick for constraints'),'pickConstraints',()=>{
    if(form.locks.hidden)form.choose('task','relax');
    form.locks.open=true;
    form.editor.focus();
    form.locks.scrollIntoView({block:'nearest'});markPreview();
  },'plain');
  const selection=ref(el('span','pw-sub'),'pickedConstraintRows');
  selection.setAttribute('aria-live','polite');
  const picking=el('div','pw-between pw-picking');
  picking.append(chooseRules,selection);
  // The importer always owns the original rows, including files and trajectory
  // selectors. Rebuild from those rows, never from the previous enlargement.
  let originals=[],repeats=[1,1,1],cellModels=[],imported=[],selectionKey,cellConflict='';
  function transformed(rows,frames){
    // Atomic indexing, source editor links and restart packets belong to the
    // original topology. Only carry over the geometry-independent labels.
    return rows.map((item,i)=>({
      name:item.name,ordinal:item.ordinal,count:item.count,frame:frames[i],
      basis:item.basis??(item.fromCaller?lockBasis:null),velocityWarning:item.velocityWarning
    }));
  }
  const supercell=btn(tr('超胞','Supercell'),'supercell',()=>{
    if(supercell.disabled||!originals.length)return;
    const before=originals;
    openSupercell(ui,panel,before.map(x=>x.frame),repeats,(counts,frames)=>{
      if(before!==originals||busy)throw Object.assign(Error('结构已更换，请重新选择。'),{en:'Structure changed. Reopen the supercell settings.'});
      repeats=counts;
      const expanded=counts.some(n=>n>1);
      sources=expanded?transformed(before,frames):before;
      cellConflict='';
      sourceMessage();
      // Reset atom-indexed manual rules and imported results. A supercell
      // cannot write a different number of atoms back to its source editor.
      studyInput.reset();
      form.setSource(sources[0].frame,sources[0].selectedIndices??[]);
      paint();changed();
    },cellModels,form.hasManualConstraints);
  },'plain');
  supercell.dataset.glyph='cube';
  function sourceActions(){
    sourceBar.replaceChildren(title,quick?row(fit):row(frameChooser,supercell,fit,replace,clear));
  }
  sourceActions();
  const reading=ref(el('p','pw-message'),'structureStatus');
  reading.setAttribute('role','status');
  const formats='POSCAR · CONTCAR · XDATCAR · CIF · XYZ · PDB · CP2K · LAMMPS';
  const dropHint=win.rdtReading?.hint(tr('支持的格式','File formats'),formats)||el('p','pw-sub',formats);
  const twoPhases=new Set(['thermalPhase','phaseBracket','coexistenceLine']);
  const paired=new Set(['neb','cineb','diffusion','variableCellPath',...twoPhases]),multi=new Set([...paired,'batch','phases','screen','surface','interface',
    ...Object.keys(methods).filter(k=>methods[k].extra==='frames')]);
  const secondFile=input('file','secondInput',{hidden:true});
  const secondButton=btn(tr('选择终点','Choose endpoint'),'chooseEnd',()=>{secondFile.value='';secondFile.click();},'plain');
  const reverse=btn(tr('交换起终点','Swap ends'),'swapEnds',()=>{
    if(sources.length===2)intake.move(1);
  },'plain');
  const removeEnd=btn(tr('移除第二份结构','Remove second structure'),'dropEndpoint',()=>intake.drop(1),'plain');
  const endLabel=ref(el('div','pw-sub'),'endpoints');
  const endpointBar=el('div','pw-endpoints');endpointBar.append(endLabel,row(secondButton,reverse,removeEnd),secondFile);
  const sourceList=el('details','pw-fold');
  const intake=createFileImport(ui,commitSource);
  const setSource=values=>intake.adopt(values);
  const fromSpeed=btn(tr('沿用速度做 MD','Use velocities for MD'),'useVelocities',()=>{
    if(form.task.value==='ensembleRun')form.study.set('start','velocities');
    else{
      if(!['md','protocol','anneal','ramp','quench','load'].includes(form.task.value))form.choose('task','md');
      form.choose('velocityStart','velocities');
    }
    changed();
  },'pw-link');
  empty.append(dropHint);slot.append(sourceBar,stage,caption,picking,endpointBar,sourceList,reading,file,intake.node);
  let sources=[],frameChoice,loading=false,incompletePair=false,installed=new Set(),getting,calculable=null,missing=[],busy=false;
  // A Direct/step vector belongs to the original lattice. The quick tasks
  // do not need it. Only attach a converted copy after the source step is known.
  const direct=frame?.velocityUnit==='direct/step'&&frame.atoms.some(a=>a.velocity!=null)&&!frame.unreadVelocity;
  const initial=direct?discardVelocities(frame):frame;
  const inherited=direct?directFrameControls(ui,frame,initial,next=>{
    if(sources.length!==1||!sources[0].fromCaller)return;
    const previous=sources[0];
    sources=[{...previous,frame:next}];
    originals=sources;
    intake.updateFirst(sources[0]);
    if(previous.frame!==next)paint();
    changed();
  }):null;
  if(inherited)slot.append(inherited.node);
  const referenceCheck=referencePreflight();
  let reviewInput={frames:[],referenceCheck},replacementKey;
  const config=el('section','pw-card pw-config');
  const form=createPotentialForm(ui,{changed,openLibrary,quick,onExpand(){
      quick=false;
      panel.classList.remove('pw-quick');
      panel.setAttribute('aria-label',fullTitle);
      panel.querySelector('h2').textContent=fullTitle;
      panel.querySelector('.rs-heading .rs-sub').textContent=fullNote;
      panel.querySelector('[data-rs=legacyCalculator]')?.remove();
      outputs.node.hidden=false;
      sourceActions();paint();changed();
    },
    modelDetails:()=>{
      const values=form.read(),id=form.model.value,reason=taskModelReview(values,reviewInput)(id);
      showModelDetails(ui,id,sources[0]?.frame,values,installed.has(id),reason,reviewInput.frames);
    },
    values:{task:potentialMethod(initialTask)?.id??'single',model:initialModel??'nep89'},
    highlight:indices=>{marked=new Set(indices);if(sources.length)markPreview();}});
  const picker=groupSelector(ui,{form,installed:()=>installed,reviewInput:()=>reviewInput,changed,syncModels});
  form.locks.ontoggle=markPreview;
  const studyInput=createStudyInput(ui,form.supplement,{signal,changed,attach,detach:()=>setSource([]),latest:()=>output});
  function attach(packet){
    if(form.task.value!=='modelSpread')form.bindModel(packet);
    setSource([{frame:resultFrame(packet,packet.rows.length-1),packet,parent:frameParent(packet,packet.rows.length-1,'result'),
      name:taskText(packet.settings.mode,ui.english)+' · '+tr('末帧','Final frame'),ordinal:1,count:1}]);
  }
  function markPreview(){
    const f=sources[0]?.frame;
    if(!f)return;
    const enabled=!form.locks.hidden&&form.locks.open;
    const labels=Array.from(marked).filter(i=>f.atoms[i]).map(i=>f.atoms[i].element+' '+(i+1));
    const limited=labels.slice(0,6).join(' → ')+(labels.length>6?' …':'' );
    selection.textContent=enabled?(limited||tr('依次点选，再点一次取消','Pick in order. Pick again to remove.')):
      labels.length?tr('已选 ','Selected ')+labels.length:'';
    selection.title=labels.join(' → ');
    canvas.classList.toggle('pw-picking-active',enabled);
    preview.update(f,-1,[],{renderMode:'atoms',projection:'orthographic',overlays:true,units:'Å',highlight:enabled?marked:undefined});
  }
  const get=btn(tr('获取所选模型','Get selected model'),'fetchModel',()=>obtain());
  const keep=input('checkbox','keepJob'),keepLabel=field(tr('在本机保留任务和结果','Keep jobs and results locally'),keep,
    tr('勾选后可跨次打开，任务队列中可逐条删除。默认只保留在本窗口内。','Reopen across sessions and delete individually in the queue. Off by default.'));
  const launch=btn(tr('开始计算','Run calculation'),'calculate',start,'primary');
  const hint=ref(el('p','pw-sub'),'taskCheck');hint.setAttribute('role','status');
  const compatible=btn('','compatibleModels',()=>{if(replacementKey)openLibrary(replacementKey,true);},'pw-link');
  compatible.hidden=true;
  const loadProgress=el('progress');loadProgress.hidden=true;loadProgress.max=1;
  launch.dataset.glyph='play';
  const warning=el('div','pw-task-issue');warning.append(hint,compatible);
  const shapePreview=btn(tr('预览晶形 · 无需模型','Preview shape · No model needed'),'previewWulff',()=>{
    if(!sources.length||form.task.value!=='wulffShape')return;
    try{
      const geometry=wulffPreview(ui,sources[0].frame,form.read());
      const child=ui.dialog('pw pw-crystal',tr('Wulff 晶形','Wulff shape'),tr('由输入的晶面能预测','From supplied surface energies'),panel);
      child.actions.querySelector('[data-rs=close]').dataset.rs='closeWulff';
      child.main.append(geometry);child.panel.showModal();
      child.signal.addEventListener('abort',()=>shapePreview.focus({preventScroll:true}),{once:true});
      setNote(message,'');
    }catch(e){note(friendly(ui,e),true);}
  },'plain');
  const bar=el('div','pw-run');bar.append(warning,shapePreview,keepLabel,loadProgress,get,launch);
  const outputs=outputControls(ui,{changed});
  outputs.node.hidden=!!quick;
  config.append(form.form,outputs.node,bar);
  if(openLegacy)config.append(btn(tr('打开旧版参数与逐原子对照','Open legacy settings and site comparison'),'legacyCalculator',
    ()=>openLegacy().catch(e=>note(friendly(ui,e),true)),'plain'));
  home.append(slot,config);
  function openLibrary(key='model',matching=false){
    const settings=form.read();
    const locked=methodExtra(settings)==='packet'&&settings.task!=='modelSpread';
    const slot=modelSlots(settings).length>1?tr('选用 · ','Choose · ')+modelSlotName(key,ui.english):'';
    const library=showPotentialLibrary({doc,selected:settings[key]??form.model.value,frame:sources[0]?.frame,settings,
      slot,matching,frames:reviewInput.frames,review:locked?undefined:taskModelReview(settings,reviewInput,key),
      onSelect:locked?undefined:id=>{
        form.syncModels();
        if(['partner','third'].includes(key)){form.study.set(key,id);changed();}
        else form.choose(key,id);
      },onChange:()=>syncModels()});
    library.addEventListener('close',()=>{
      if(matching&&compatible.hidden){
        const active=config.querySelector('[data-rs="'+key+'"]');
        if(active?.isConnected)active.focus({preventScroll:true});
      }
      syncModels();
    },{once:true});
  }
  const library=btn(tr('势函数中心','Model library'),'library',()=>openLibrary(),'plain');
  library.dataset.glyph='layers';actions.prepend(library);
  async function syncModels(){
    try{installed=await knownVersions();form.syncModels();}catch(e){note(friendly(ui,e),true);}
    changed();
  }
  async function obtain(){
    if(getting){getting.abort();return;}
    if(!missing.length)return;
    const id=missing[0],sibling=localSibling(installed,id);
    if(!sibling&&(potentials[id].local||!win.rdtNative?.potentialRequest||sourceFor(id).alternate)){
      const values=form.read();
      const order=modelSlots(values);
      openLibrary(order.find(k=>values[k]===id)??'model');return;
    }
    const abort=new AbortController();
    getting=abort;loadProgress.hidden=false;loadProgress.value=0;changed();
    try{
      const blob=sibling&&await installedBlob(sibling);
      if(sibling&&!blob)throw Error(tr('共用文件已移除，请刷新。','The shared file was removed. Refresh the library.'));
      await installPotential(id,{blob,request:win.rdtNative?.potentialRequest,signal:abort.signal,onProgress:(v,phase)=>{
        loadProgress.value=v;note(potentials[id].name+' · '+(phase==='download'?tr('正在下载','Downloading'):tr('校验与试算','Checking'))+' '+Math.round(v*100)+'%');
      }});
      note(potentials[id].name+tr(' 已就绪。',' is ready.'));
    }catch(e){if(e.name==='AbortError')note('');else note(friendly(ui,e),true);}
    finally{getting=null;loadProgress.hidden=true;await syncModels();}
  }
  function changed(){
    const values=form.read(),supplement=studyInput.sync(values,sources[0]);
    outputs.setTask(values.task);
    const fromPacket=methodExtra(values)==='packet',packet=supplement.packet;
    if(packet&&values.task!=='modelSpread'){
      values.model=packet.rows.at(-1).modelId;
      values.charge=packet.settings.charge??0;values.multiplicity=packet.settings.multiplicity??1;
    }
    const picks=picker.select(values);
    supercell.disabled=busy||!!inherited?.pending||!originals.length||!!supplement.reading||fromPacket;
    supercell.title=fromPacket?tr('已计算的结果使用原始结构。','Saved results use their original structure.'):
      tr('按晶格矢量 a、b、c 重复结构。','Repeat along lattice vectors a, b and c.');
    groupSettings=null;
    picking.hidden=sources.length!==1||!['single','md','relax','search'].includes(values.task);
    chooseRules.title=form.locks.hidden?tr('切换到结构优化并设置约束','Switch to relaxation to define constraints'):tr('按点选顺序建立规则','Create a rule from ordered picks');
    markPreview();
    shapePreview.hidden=values.task!=='wulffShape';
    shapePreview.disabled=busy||sources.length!==1;
    secondButton.textContent=twoPhases.has(values.task)?tr('选择第二相','Choose phase B'):tr('选择终点','Choose endpoint');
    endpointBar.hidden=(!paired.has(values.task)&&!incompletePair)||!sources.length;
    removeEnd.hidden=!incompletePair&&sources.length!==2;
    sourceList.hidden=!endpointBar.hidden||sources.length<2;
    secondButton.disabled=loading||!!inherited?.pending;reverse.disabled=busy||sources.length!==2;
    reviewInput={frames:sources.map(s=>s.frame),bases:sources.map(s=>s.basis),packet,data:supplement.data,referenceCheck};
    calculable=null;replacementKey=null;compatible.hidden=true;setNote(hint,'');
    let incompatible=false;
    if(sources.length&&!busy&&!cellConflict&&!supplement.reading&&!supplement.error)try{
      if(inherited?.pending)throw Error(tr('请先应用源 POTIM，或选择仅用坐标。','Apply the source POTIM or choose positions only.'));
      outputs.read();
      if(!form.locks.hidden&&form.editor.drafting)throw Error(tr('先加入或取消正在编辑的约束。','Save or cancel the constraint draft first.'));
      if(sources.length>1&&!multi.has(values.task))throw Error(tr('单结构任务请仅选择一个文件。','Choose one file for this task.'));
      const parents=sources.map(s=>s.parent).filter(Boolean);
      const evaluate=v=>{
        const s=readTask(v,sources[0].frame,reviewInput);
        return parents.length?{...s,parents}:s;
      };
      calculable=evaluate(values);
      if(picks.length>1)groupSettings=picks.map((id,i)=>{
        if(!i)return calculable;
        try{return evaluate({...values,model:id});}
        catch(error){throw Error((potentials[id]?.name??id)+' · '+friendly(ui,error));}
      });
    }catch(e){
      calculable=null;
      setNote(hint,friendly(ui,e),true);
      if(!fromPacket||values.task==='modelSpread'){
        const issue=e.modelKey?e:firstMismatch(values,reviewInput.frames);
        incompatible=!!issue;
        if(issue&&issue.code!=='boundary'&&(e.modelKey||issue.message.endsWith(e.message))){
          replacementKey=issue.modelKey;
          const slot=modelSlotName(replacementKey,ui.english);
          compatible.textContent=modelSlots(values).length>1?tr('改选','Change ')+slot:tr('查看匹配版本','Find compatible models');
          compatible.hidden=!!getting;
        }
      }
    }
    if(!sources.length&&!busy&&!fromPacket)setNote(hint,tr('选择结构后即可核对模型。','Select a structure to check compatibility.'));
    // A bad selection is corrected beside the model, even on narrow screens.
    warning.hidden=!hint.textContent;
    warning.classList.toggle('pw-model-issue',incompatible);
    if(incompatible&&warning.parentNode===bar)form.status.parentNode.after(warning);
    if(!incompatible&&warning.parentNode!==bar)bar.prepend(warning);
    const ids=picks.length>1?picks.slice():fromPacket&&(!packet||!needsPotential(values))?[]:
      modelSlots(values).map(key=>key==='model'&&fromPacket?calculable?.model??values.model:values[key]);
    cellModels=[...new Set(ids)].map(id=>potentials[id]).filter(Boolean);
    if(ids.some(id=>!Object.hasOwn(potentials,id))){
      calculable=null;ids.length=0;
      warning.hidden=false;
      setNote(hint,tr('此版本不可用，请在势库重新导入或另选模型。','Model unavailable. Import it again or choose another version.'),true);
    }
    missing=ids.filter(id=>!installed.has(id));
    form.status.dataset.ready=String(!missing.length&&ids.length>0);
    const pending=missing[0],prefix=ids.length>1&&pending?potentials[pending].name+' · ':'';
    form.status.textContent=missing.length?prefix+tr('待获取','Not installed')+' · '+(sourceFor(pending).bytes/1048576).toFixed(1)+' MiB':
      !ids.length?'':ids.length>1?ids.length+tr(' 个模型已校验',' models verified'):tr('模型已校验','Model verified');
    get.hidden=(!missing.length||incompatible)&&!getting;
    get.textContent=getting?tr('取消','Cancel'):!missing.length?'':
      localSibling(installed,missing[0])?tr('复用并试算 ','Reuse & test ')+potentials[missing[0]].name:
      potentials[missing[0]].local?tr('重新导入原文件','Import original file'):
      sourceFor(missing[0]).alternate&&win.rdtNative?.potentialRequest?tr('选择下载源','Choose a source'):win.rdtNative?.potentialRequest?
      tr('下载并检查 ','Get & check ')+potentials[missing[0]].name:tr('从本机导入模型','Import a model');
    launch.textContent=picks.length>1?tr('开始计算 · '+picks.length+' 个势','Run '+picks.length+' models'):needsPotential(values)?tr('开始计算','Run calculation'):tr('分析结果','Analyze result');
    launch.disabled=!!getting||!!missing.length||!calculable;
  }
  function paint(){
    const f=sources[0]?.frame;
    if(inherited)inherited.node.hidden=quick||sources.length!==1||!sources[0].fromCaller;
    supercell.hidden=!f||!originals.length||(!cellConflict&&!supercellPlan(originals.map(x=>x.frame),[1,1,1]).axes.some(Boolean));
    supercell.textContent=tr('超胞','Supercell')+(cellConflict?tr(' · 待调整',' · Review'):repeats.some(n=>n>1)?' '+repeats.join('×'):'');
    sourceBar.hidden=!f&&!frameChoice;caption.hidden=canvas.hidden=!f;empty.hidden=!!f;
    frameChooser.hidden=!frameChoice;
    if(frameChoice){
      frameNumber.max=frameChoice.count;
      frameNumber.setAttribute('aria-invalid',String(!Number.isInteger(frameChoice.ordinal)||frameChoice.ordinal<1||frameChoice.ordinal>frameChoice.count));
      if(doc.activeElement!==frameNumber)frameNumber.value=Number.isFinite(frameChoice.ordinal)?frameChoice.ordinal:'';
    }
    if(!f){title.textContent=frameChoice?.name??'';return;}
    const first=sources[0];
    title.textContent=first.name+(sources.length>1?' +'+(sources.length-1):'');
    const label=entry=>entry.name+(entry.count>1?' #'+entry.ordinal:'');
    endLabel.textContent=sources.length>2?tr('此任务需要两份结构。','This task needs two structures.'):
      label(first)+'  →  '+(sources[1]?label(sources[1]):tr('待选择','Not selected'));
    const list=el('ol');
    sources.forEach((entry,i)=>{
      const item=el('li'),name=el('span','',label(entry));
      const up=btn('↑','moveSource',()=>{
        intake.move(i);sourceList.open=true;
      },'plain');
      up.disabled=!i;up.setAttribute('aria-label',tr('上移结构 ','Move up ')+(i+1));
      const remove=btn(tr('移除','Remove'),'dropSource',()=>{
        intake.drop(i);
      },'plain');
      item.append(row(name,up,remove));list.append(item);
    });
    sourceList.replaceChildren(el('summary','',tr('结构顺序','Structure order')+' · '+sources.length),list);
    caption.replaceChildren(pill(ui,composition(f)),pill(ui,f.atoms.length+tr(' 个原子',' atoms')),
      pill(ui,f.pbc?.some(Boolean)?'PBC · '+['X','Y','Z'].filter((_,i)=>f.pbc[i]).join(''):tr('非周期','Nonperiodic')));
    if(completeVelocities(f)&&f.velocityUnit==='angstrom/fs'){
      const speeds=pill(ui,tr('已读速度','Velocities')+' · Å/fs');
      speeds.title=String(f.velocitySource??'Å/fs');
      caption.append(speeds);
      if(!quick&&sources.length===1)caption.append(fromSpeed);
    }
    markPreview();
    preview.showCell(!!f.cell);preview.fit();
  }
  function sourceMessage(){
    const warning=sources.find(v=>v.velocityWarning);
    const reason=warning?(sources.length>1?warning.name+' · ':'')+warning.velocityWarning:'';
    const text=[cellConflict,reason].filter(Boolean).join(' ');
    setNote(reading,text,!!text);
  }
  function commitSource(values,state){
    const old=sources[0]?.frame,wasReading=loading;
    ({frameChoice,loading,incompletePair,blocked:busy}=state);
    // A retained import row is immutable. Keep its normalized and tiled
    // frames by identity so editing B cannot clear rules bound to A.
    const previous=new Map(imported.map((item,i)=>[item,{
      base:originals[i],expanded:sources[i]===originals[i]?null:sources[i]
    }]));
    cellConflict='';
    if(!state.selectionKey||state.selectionKey!==selectionKey)repeats=[1,1,1];
    selectionKey=state.selectionKey;
    imported=[];originals=[];sources=[];
    try{
      sources=values.map(item=>{
        const cached=previous.get(item);
        if(cached)return cached.base;
        let converted=item.frame,velocityWarning=item.velocityWarning;
        try{converted=velocityFrame(item.frame);}
        catch(e){converted=discardVelocities(item.frame);velocityWarning=friendly(ui,e);}
        calculatorFrame(converted);
        return {...item,frame:converted,velocityWarning};
      });
      originals=sources;imported=values;
      if(originals.length&&repeats.some(n=>n>1)){
        const tiled=values.map(item=>previous.get(item)?.expanded);
        const missing=originals.filter((_,i)=>!tiled[i]);
        try{
          if(missing.length){
            const next=transformed(missing,supercellFrames(missing.map(item=>item.frame),repeats));
            let index=0;
            sources=tiled.map(item=>item??next[index++]);
          }else sources=tiled;
        }catch(e){
          // Only A is previewed. Keep all valid expansions for recovery,
          // but never pass a partially expanded set to a calculation.
          sources=tiled.map((item,i)=>item??originals[i]);
          const view=tiled[0]?tr('已保留当前超胞预览。','The current supercell preview was kept.'):
            tr('当前预览为原胞。','Preview shows the original cell.');
          cellConflict=tr('无法统一应用 '+repeats.join('×')+'。','Cannot apply '+repeats.join('×')+' to all inputs. ')+
            view+' '+friendly(ui,e);
        }
      }
      sourceMessage();
      if(values[0])form.setBasis(values[0].basis??(values[0].fromCaller?lockBasis:null)??'cartesian',
        values.some(v=>v.frame.atoms.some(a=>a.movable?.includes(false))),old===sources[0].frame);
      if(values.length>1&&!multi.has(form.task.value))form.choose('task','batch');
    }catch(e){setNote(reading,friendly(ui,e),true);}
    if(state.message)setNote(reading,state.message,!!state.error);
    if(old!==sources[0]?.frame){
      if(old||sources[0]?.packet)studyInput.reset();
      form.setSource(sources[0]?.frame??null,sources[0]?.selectedIndices??[]);
    }
    paint();changed();
    // Keep a failed second structure and its recovery controls in view.
    // Do not scroll on each keystroke or interrupt work in a different task.
    if (wasReading && state.error && current==='home' && !config.contains(doc.activeElement) &&
        reading.getClientRects().length && reading.getBoundingClientRect().bottom+40>main.getBoundingClientRect().bottom) {
      reading.scrollIntoView({block:'start',inline:'nearest'});
    }
  }
  file.onchange=()=>intake.select([...file.files]);
  secondFile.onchange=()=>intake.endpoint(secondFile.files[0]);
  frameNumber.oninput=()=>intake.changeFrame(frameNumber.valueAsNumber,false);
  frameNumber.onchange=()=>intake.changeFrame(frameNumber.valueAsNumber,true);
  slot.ondragover=e=>{e.preventDefault();slot.classList.add('pw-drag');};
  slot.ondragleave=()=>slot.classList.remove('pw-drag');
  slot.ondrop=e=>{e.preventDefault();slot.classList.remove('pw-drag');if(!quick)intake.select([...e.dataTransfer.files]);};
  function start(){
    changed();if(launch.disabled)return;
    try{
      const f=sources[0].frame;
      const config={frame:f,settings:calculable,extra:{output:quick?undefined:outputs.read(),frames:sources.length>1?sources.map(x=>x.frame):undefined,
        initial:methodExtra(form.read())==='packet'&&!needsPotential(form.read())?sources[0].packet?.initial:undefined},
        keep:keep.checked};
      // Only jobs run on the calling editor's original frame can write
      // results back to that editor after switching to the full workbench.
      const linked=sources.length===1&&sources[0].fromCaller;
      if(groupSettings){
        const jobs=queue.enqueueGroup({...config,settings:groupSettings});
        if(linked)for(const job of jobs)own.add(job);
        autoGroup=jobs[0].group.id;autoView=null;
      }else{
        const j=queue.enqueue(config);
        if(linked)own.add(j);
        autoView=j;autoGroup=null;
      }
      jobLimit=pageSize;filters.reset();switchTo('jobs');
    }catch(e){warning.hidden=false;setNote(hint,friendly(ui,e),true);}
  }
  const groupsUI=new Map(),pageSize=40;
  let jobLimit=pageSize,pendingReveal=null;
  const filters=queueFilters(ui,()=>{jobLimit=pageSize;requestResult();note('');listJobs();},()=>{
    const card=jobs.querySelector('.pw-job:not([data-related])');
    if(card){card.focus({preventScroll:true});card.scrollIntoView({block:'nearest'});}
  });
  const keepNote=el('p','pw-sub',tr('任务在本机依次运行。退出应用会中断计算，保留到本机的任务可从头重跑。',
    'Jobs run in order. Quitting interrupts them. Retained jobs can restart from the beginning.'));
  const all=el('div','pw-jobs-list');
  const moreJobs=btn('','moreJobs',()=>{
    const before=jobCards.size;
    jobLimit=before+pageSize;listJobs();
    const first=[...jobCards.values()][before];
    first?.focus({preventScroll:true});first?.scrollIntoView({block:'nearest'});
  },'pw-link');
  jobs.append(filters.bar,keepNote,all,moreJobs);
  function listJobs(){
    const saved=queue.jobs,labels={queued:tr('排队中','Queued'),running:tr('计算中','Running'),cancelled:tr('已取消','Cancelled'),
      failed:tr('失败','Failed'),done:tr('已完成','Done'),interrupted:tr('已中断','Interrupted')};
    const {rows,groups,matches,enabled}=filters.project(saved);
    const button=doc.activeElement,action=button?.dataset?.rs;
    const focused=all.contains(button)?[...jobCards].find(([,card])=>card.contains(button))?.[0]:null;
    const focusedGroup=all.contains(button)?[...groupsUI].find(([,b])=>b===button)?.[0]:null;
    const position=focused?[...jobCards.keys()].indexOf(focused):-1;
    const visible=jobWindow(rows,jobLimit,pendingReveal??focused??groups.get(focusedGroup)?.[0]);
    pendingReveal=null;jobLimit=Math.max(jobLimit,visible.length);
    moreJobs.hidden=visible.length===rows.length;
    moreJobs.textContent=tr('查看更多','Show more')+' · '+visible.length+' / '+rows.length;
    jobCards.clear();groupsUI.clear();all.replaceChildren();
    keepNote.hidden=!saved.length||enabled;
    if(!rows.length)all.append(el('p','pw-card',enabled?tr('没有匹配的任务。','No matching jobs.'):
      tr('队列为空。计算时可以关闭这个面板，保留本窗口即可。','The queue is empty. Jobs can run with this panel closed while the app window stays open.')));
    for(const j of visible){
      if(j.group&&groups.get(j.group.id)[0]===j){
        const {id,models}=j.group,members=groups.get(id);
        const button=btn(tr('查看对比','View comparison'),'viewComparison',()=>viewGroup(id),'primary');
        groupsUI.set(id,button);
        button.disabled=members.some(x=>queue.busy(x)||!terminalState(x.state));
        const header=el('div','pw-between pw-group-head');
        header.append(el('strong','',tr('多势对比','Compare models')+' · '+taskText(j.mode,ui.english)+
          ' · '+members.filter(x=>x.state==='done').length+' / '+models.length),button);
        all.append(header);
      }
      const entry=ref(el('article','pw-card pw-job'),'job-'+j.state);
      jobCards.set(j,entry);entry.tabIndex=-1;
      if(!matches.has(j))entry.dataset.related='true';
      const head=el('div','pw-between'),text=el('div','pw-job-text');
      const active=['running','queued'].includes(j.state);
      const controls=row();
      text.append(el('strong','',jobTitle(j,ui.english)),
        el('div','pw-sub',[j.created?new Date(j.created).toLocaleString():tr('时间未知','Time unknown'),j.keep&&!j.notSaved?tr('保留在本机','Stored locally'):tr('仅本窗口','In memory'),
          ...(j.bytes?[(j.bytes/1048576).toFixed(2)+' MiB']:[]),...(jobTime(j.elapsed)?[jobTime(j.elapsed)]:[])].join(' · ')));
      if(entry.dataset.related)text.prepend(el('span','pw-related',tr('同组','Related')));
      head.append(text,controls);
      const percent=jobPercent(j);
      controls.append(pill(ui,labels[j.state]+(j.state==='running'?' '+percent+'%':'')));
      function jobButton(cn,en,key,fn,cls='plain'){
        const b=btn(tr(cn,en),key,async()=>{
          if(doc.activeElement===b)entry.focus({preventScroll:true});
          b.disabled=true;
          const index=key==='viewJob'||key==='resumeJob'?requestResult():readId;
          try{await fn(index);}catch(e){
            if(!signal.aborted&&index===readId&&e?.code!=='jobChanged')note(friendly(ui,e),true);
          }finally{b.disabled=false;}
        },cls);
        b.disabled=queue.busy(j)&&!active;
        controls.append(b);
      }
      if(active)jobButton('取消','Cancel','cancelJob',()=>queue.cancel(j));
      else{
        if(j.state==='done')jobButton('查看','View','viewJob',async index=>{
          const packet=await queue.packet(j);
          if(index===readId&&current==='jobs'&&queue.jobs.includes(j)&&!queue.busy(j)){
            localPackets.add(packet);show(packet);
          }
        },'primary');
        else jobButton('从头重跑','Restart','resumeJob',async index=>{
          const linked=own.has(j)&&!!j.input;
          const job=await queue.resume(j);
          // A standalone restart gets a different job object. Transfer the
          // original editor link only when reusing that job's live input.
          if(linked&&!signal.aborted)own.add(job);
          if(index!==readId||signal.aborted||current!=='jobs')return;
          if(job.group){autoView=null;autoGroup=job.group.id;}else{autoView=job;autoGroup=null;}
        });
        jobButton('移除','Remove','removeJob',async()=>{
          if((j.state==='done'||j.keep)&&!win.confirm(tr('移除此任务及本机记录？请先导出需要的结果。','Remove this job and its local record? Save any results you need first.')))return;
          await queue.drop(j);
        });
      }
      entry.append(head);
      if(active)entry.append(Object.assign(el('progress'),{max:100,value:percent}));
      if(j.state==='failed'&&friendly(ui,j.error))entry.append(el('div','rs-problem',friendly(ui,j.error)));
      if(j.notSaved)entry.append(el('div','pw-warning',tr('本机存储不足或不可用，请在关闭窗口前导出。','Local storage unavailable. Export before closing this window.')));
      all.append(entry);
    }
    if(focused||focusedGroup){
      const card=jobCards.get(focused);
      const same=focusedGroup?groupsUI.get(focusedGroup):[...(card?.querySelectorAll('button')??[])].find(b=>b.dataset.rs===action);
      const next=card??[...jobCards.values()][Math.min(Math.max(position,0),jobCards.size-1)];
      const fallback=next??(filters.bar.hidden?tabs.get('jobs'):filters.search);
      (same&&!same.disabled?same:fallback).focus({preventScroll:true});
    }
  }
  function jobPercent(job){
    return Math.floor((job.progress?.fraction??0)*100);
  }
  function updateJobProgress(j){
    if(j?.state==='running'&&j.progress&&!jobCards.has(j))return true;
    const card=j?.state==='running'&&jobCards.get(j);
    if(!card||card.dataset.rs!=='job-running')return false;
    const percent=jobPercent(j);
    card.querySelector('progress').value=percent;
    card.querySelector('.pw-chip').textContent=tr('计算中','Running')+' '+percent+'%';
    return true;
  }
  queue.subscribe(j=>{
    const snapshot=queue.jobs;
    if(j&&(j.state==='queued'||!snapshot.includes(j)))queueChanged(j,!snapshot.includes(j));
    const active=snapshot.filter(x=>['queued','running'].includes(x.state)).length;
    tabs.get('jobs').textContent=tr('任务队列','Queue')+(active?' · '+active:'');
    if(current==='jobs'&&!updateJobProgress(j))listJobs();
    if(autoGroup&&j?.group?.id===autoGroup&&current==='jobs'&&
        queue.jobs.every(x=>x.group?.id!==autoGroup||terminalState(x.state))){
      const id=autoGroup;autoGroup=null;void viewGroup(id);
    }
    if(j===autoView&&j?.state==='done'&&current==='jobs'){
      try{localPackets.add(j.packet);show(j.packet);}catch(e){note(friendly(ui,e),true);}
    }
  },signal);
  signal.addEventListener('abort',()=>{intake.cancel();getting?.abort();preview.dispose();clearView();},{once:true});
  setSource(initial?[{frame:initial,fromCaller:true,selectedIndices,name:sourceLabel||tr('当前结构','Current structure'),ordinal:1,count:1}]:[]);
  panel.showModal();switchTo(page);
  void syncModels();
  void queue.restore().catch(()=>{if(!signal.aborted)note(tr('无法读取本机队列，仍可以在本窗口计算。','Cannot read the local queue. Calculations in this window are still available.'),true);});
  return panel;
}
