import {bathSummary} from './potential-bath-view.mjs';
import {propertyControls} from './potential-properties-form.mjs';
import {groups,tasks,taskText} from './potential-tasks.mjs';
import {potentials} from './energy-calculator.mjs';
import {syncCustomOptions} from './potential-model-match.mjs';
import {modelOptionsList} from './potential-library.mjs';
import {createSchedulePreview,createStageEditor} from './potential-stages-view.mjs';
import {editableStages} from './potential-dynamics.mjs';
import {dynamicsPicker} from './potential-md-picker.mjs';
import {methodPicker} from './potential-task-picker.mjs';
import {createRuleEditor} from './potential-rule-editor.mjs';
import {createResearchControls,openMethodPicker} from './potential-research-form.mjs';
import {methods,methodExtra} from './potential-research.mjs';

export function createPotentialForm(ui,{changed,openLibrary,highlight,modelDetails,onExpand,quick=false,values={}}){
  const {tr,el,btn,ref,row,input,select,field}=ui,fields=new Map(),labels=new Map();
  const register=(key,control,name,tip)=>{
    if(Object.hasOwn(values,key))control[control.type==='checkbox'?'checked':'value']=values[key];
    const label=field(name,control,tip);
    fields.set(key,control);labels.set(key,label);
    if(control.tagName==='SELECT'||control.type==='checkbox')control.onchange=()=>{
      redraw();changed();
    };else control.oninput=()=>changed();
    return control;
  };
  const opt=(key,name,options,value)=>register(key,select(key,options,value),name);
  const num=(key,name,value,min,max,step='any',tip)=>register(key,input('number',key,{value,min,max,step}),name,tip);
  const task=opt('task',tr('计算任务','Task'),[]),first=values.task??'single';
  // Store one actual task ID per family. Native changes, search, frame
  // handoffs and job restoration all enter the same draft/validation path.
  const families=new Map();
  const assignTask=key=>{
    const family=families.get(tasks[key]?.[0]);
    if(family)family.value=key;
    task.value=(family||key==='single'||key==='relax')?key:'single';
  };
  const chooseTask=key=>{assignTask(key);task.onchange();};
  const dynamics=dynamicsPicker(ui,task,chooseTask);
  const method=methodPicker(ui,task,chooseTask);
  function fillTasks(selected){
    families.clear();
    task.replaceChildren();
    task.setAttribute('aria-label',quick?tr('计算任务','Task'):tr('计算方向','Calculation category'));
    if(quick){
      for(const key of ['single','relax'])task.append(new ui.win.Option(taskText(key,ui.english),key));
    }else for(const [group,zh,en] of groups){
      const firstKey=Object.keys(tasks).find(key=>tasks[key][0]===group);
      if(!firstKey)continue;
      const option=new ui.win.Option(tr(zh,en),firstKey);
      option.dataset.group=group;
      families.set(group,option);
      task.append(option);
    }
    assignTask(selected);
  }
  fillTasks(first);
  const model=opt('model',tr('势函数','Potential'),modelOptionsList(),'nep89');
  if(!model.value&&values.model?.startsWith('local-'))syncCustomOptions(ui,model,values.model);
  const source=btn(tr('适用范围','Model scope'),'modelProfile',modelDetails,'pw-link');
  const compare=register('compare',input('checkbox','compare'),tr('双势叠图','Overlay two models'));
  opt('secondModel',tr('对照势','Comparison model'),modelOptionsList().filter(([id])=>!potentials[id].molecular),'mattersim');
  const ensemble=opt('ensemble',tr('系综','Ensemble'),[['nve',tr('NVE · 微正则','NVE · isolated')],
    ['nvt',tr('NVT · 定容控温','NVT · fixed volume')],['npt',tr('NPT · 控温控压','NPT · T & P control')]],'nve');
  const programEnsemble=opt('programEnsemble',tr('系综','Ensemble'),[
    ['nvt',tr('NVT · 定容控温','NVT · fixed volume')],['npt',tr('NPT · 控温控压','NPT · T & P control')]],
    ['ramp','quench','anneal'].includes(first)&&values.ensemble==='npt'?'npt':'nvt');
  const steps=num('steps',tr('步数','Steps'),25,1,500,1);
  const velocityStart=opt('velocityStart',tr('初速度','Initial velocities'),[
    ['fresh',tr('按温度生成','Draw from temperature')],['velocities',tr('沿用结构速度','Use structure velocities')]],'fresh');
  register('removeDrift',input('checkbox','removeDrift'),tr('移除质心平动','Remove center-of-mass drift'),
    tr('按原子质量减去整体漂移，不按温度重标定。','Subtract mass-weighted drift without rescaling to a temperature.'));
  num('temperature',tr('初始温度 (K)','Initial T (K)'),300,0,5000);
  num('initialK',tr('初速温度 (K)','Initial T (K)'),300,0,5000,'any',
    tr('只在第一步前按此温度分配速度。各段的热浴目标单独设置。','Draw velocities once before the first step. Each stage has its own bath target.'));
  num('dt',tr('步长 (fs)','Step (fs)'),.5,.001,2);
  num('tauFs',tr('温浴时间 τT (fs)','Thermostat τT (fs)'),100,.001,100000,'any',
    tr('Langevin 阻尼时间。数值越小，速度受热浴影响越快。不能小于积分步长。','Langevin damping time. Shorter times couple more strongly. Use at least one time step.'));
  num('seed',tr('随机种子','Random seed'),1,0,4294967295,1);
  num('pressureGPa',tr('目标压力 (GPa)','Target P (GPa)'),0,-1000,1000);
  num('volumeStep',tr('体积试探幅度 (%)','Volume trial (%)'),1,.001,5,'any',
    tr('MC 调压使用试探幅度和间隔。若要设置压浴时间，请选「单段模拟 → 系综采样」里的 SCR。','MC uses volume trials and an interval. For a pressure time constant, choose SCR under Single run → Ensemble sampling.'));
  const interval=num('barostatInterval',tr('调压间隔（步）','Barostat interval'),5,1,500,1);
  // Only the suggested MC interval tracks the run length. A manual entry
  // must survive partial edits and go through the calculation's validation.
  let manualInterval=Object.hasOwn(values,'barostatInterval');
  interval.oninput=()=>{manualInterval=true;changed();};
  steps.oninput=()=>{suggestInterval();changed();};
  function suggestInterval(){
    if(manualInterval||!advancedGrid.contains(interval))return;
    const lengths=task.value==='protocol'?stages.read().filter(s=>s.ensemble==='npt'&&s.barostatInterval===undefined).map(s=>s.steps):
      ['quench','anneal'].includes(task.value)?['steps','holdSteps','coolSteps'].map(k=>fields.get(k).valueAsNumber):[steps.valueAsNumber];
    interval.value=Math.min(5,...lengths.filter(n=>Number.isSafeInteger(n)&&n>0));
    bath();
  }
  num('peakTemperature',tr('峰值温度 (K)','Peak T (K)'),1500,.001,5000);
  num('endTemperature',tr('终止温度 (K)','Final T (K)'),300,.001,5000);
  num('holdSteps',tr('保温步数','Hold steps'),25,1,500,1);
  num('coolSteps',tr('降温步数','Cooling steps'),50,1,500,1);
  for(const key of ['holdSteps','coolSteps'])fields.get(key).oninput=steps.oninput;
  num('maxStep',tr('最大位移 (Å)','Max step (Å)'),.05,.0001,1);
  num('tolerance',tr('力容差 (eV/Å)','Tolerance (eV/Å)'),.03,1e-5,10);
  const cellMode=opt('cellMode',tr('晶胞','Cell'),[
    ['fixed',tr('固定晶胞','Fixed')],['volume',tr('等比例调体积','Isotropic volume')],
    ['diagonal',tr('沿 X、Y、Z 伸缩','Diagonal XYZ strain')],['full',tr('体积与形状','Shape and volume')]],'fixed');
  opt('optimizer',tr('优化算法','Optimizer'),[['lbfgs','L-BFGS'],['fire','FIRE'],['bfgs','BFGS'],
    ['cg',tr('共轭梯度 · CG','Conjugate gradient · CG')],['descent',tr('最速下降','Steepest descent')],
    ['damped',tr('阻尼动力学','Damped dynamics')],['plbfgs',tr('预条件 L-BFGS','Preconditioned L-BFGS')]],'lbfgs');
  num('stressTolerance',tr('应力容差 (GPa)','Stress tolerance (GPa)'),.1,1e-5,100);
  opt('lockBasis',tr('原文件固定方向','Imported fixed axes'),[['cartesian',tr('结构 XYZ','Cartesian XYZ')],['lattice',tr('晶胞 abc','Lattice abc')]],'cartesian');
  const lines=(key,title,placeholder)=>{
    const control=ref(el('textarea'),key);control.rows=2;control.placeholder=placeholder;
    register(key,control,title);labels.get(key).classList.add('pw-wide');
  };
  lines('fixed',tr('固定原子或方向','Freeze rows or axes'),tr('如 1-3 固定前三行，4 z 固定第 4 行的 Z','1-3 fixes rows 1–3, 4 z fixes Z on row 4'));
  lines('internalLocks',tr('几何约束','Internal coordinates'),'1 2 = 1.5\n1 2 3 = 109.5');
  num('minPercent',tr('起始体积 (%)','Start volume (%)'),90,10,300);
  num('maxPercent',tr('结束体积 (%)','End volume (%)'),110,10,300);
  num('points',tr('采样点','Points'),9,3,31,1);
  num('externalGPa',tr('焓参考压力 (GPa)','Reference P (GPa)'),0,-1000,1000);
  opt('eos',tr('状态方程','Equation of state'),[['off',tr('不拟合','No fit')],['birch','Birch–Murnaghan'],['vinet','Vinet']],'birch');
  num('amplitude',tr('扰动半径 (Å)','Displacement (Å)'),.1,.001,2);
  num('repeats',tr('扰动次数','Perturbations'),3,1,32,1);
  num('startPressure',tr('起始压力 (GPa)','Start (GPa)'),0,-1000,1000);
  num('endPressure',tr('终点压力 (GPa)','End (GPa)'),10,-1000,1000);
  // Follow the start only until the user edits the matching endpoint.
  // Other tasks reuse these input nodes but have independent drafts.
  for(const [start,end] of [['temperature','endTemperature'],['pressureGPa','endPressure']]){
    const from=fields.get(start),to=fields.get(end);
    let ownEnd=first==='md'&&Object.hasOwn(values,end);
    from.addEventListener('input',()=>{
      if(task.value==='md'&&!ownEnd)to.value=from.value;
    },true);
    to.addEventListener('input',()=>{if(task.value==='md')ownEnd=true;});
  }
  num('cutoff',tr('近邻截断 (Å)','Neighbor cutoff (Å)'),2.5,.1,12);
  opt('pressureCell',tr('晶胞','Cell'),[['full',tr('体积与形状','Shape and volume')],['volume',tr('等比例调体积','Isotropic volume')],
    ['diagonal',tr('沿 X、Y、Z 伸缩','Diagonal XYZ strain')]],'full');
  num('charge',tr('总电荷 (e)','Total charge (e)'),0,-50,50,1);
  num('multiplicity',tr('自旋多重度','Spin multiplicity'),1,1,100,1);
  const properties=propertyControls({tr,input,num,opt,register,fields,labels});
  const form=el('div','pw-form'),taskNote=el('p','pw-sub'),common=el('div','pw-pair'),advanced=el('details','pw-fold'),
    advancedGrid=el('div','pw-pair'),tip=el('p','pw-sub');
  const title=el('div','pw-between'),status=ref(el('span','pw-sub'),'modelReady');
  title.append(status,source);
  title.classList.add('pw-model-status');
  ui.win.rdtReading?.bind(status,()=>tr('这里显示模型文件是否已通过本机校验。开始计算前还会核对结构和任务。','This checks the model file. The structure and task are checked separately before the run.'));
  const taskHelp=ui.win.rdtReading?.hint(tr('任务说明','About task'),()=>tasks[task.value][ui.english?4:3]);
  // Prerequisites or limits which must remain next to the selector.
  const essential=new Set(['magnetic','phases','quench','elastic','neb','cineb','diffusion','dimer','gamma','molecular','vacancy','substitution','interstitial','adsorption']);

  const bath=bathSummary(ui,advanced,'runControls');
  advanced.append(advancedGrid,tip);
  const locks=ref(el('details','pw-fold'),'constraintSettings'),lockGrid=el('div','pw-pair');
  const ruleTitle=el('summary','',tr('约束','Constraints')),manual=el('details','pw-fold pw-raw-rules');
  const editor=createRuleEditor(ui,{changed:()=>{updateRuleCount();changed();},highlight});
  function updateRuleCount(){
    const n=editor.read().length;
    ruleTitle.textContent=tr('约束','Constraints')+(editor.count?' · '+n+(n===editor.count?'':' / '+editor.count):'');
  }
  manual.append(el('summary','',tr('按行批量填写','Enter rules by row')),lockGrid,el('p','pw-sub',
    tr('从 1 开始按原子行编号，每行一项。输入 2、3、4 个行号分别固定距离、角和二面角。可用 = 指定 Å 或 °，省略取初值。按最近周期像计算。',
    'One rule per line. Use 2, 3 or 4 row numbers starting at 1 for distance, angle or dihedral. Add = for Å or °, otherwise hold the starting value. Uses nearest images.')));
  locks.append(ruleTitle,labels.get('lockBasis'),editor.element,manual);
  const stages=createStageEditor(ui,{changed:()=>{redraw();changed();},initial:values.stages,
    defaults:()=>Object.fromEntries(['tauFs','volumeStep','barostatInterval'].map(k=>[k,fields.get(k).valueAsNumber]))});
  const schedule=createSchedulePreview(ui,index=>{
    if(task.value==='protocol')return stages.focusStage(index);
    if(task.value==='md'&&ensemble.value==='nvt'){
      const target=fields.get('endTemperature');
      target.focus({preventScroll:true});target.scrollIntoView({block:'center'});return;
    }
    if(['ramp','anneal','quench'].includes(task.value)){
      const target=fields.get(['temperature','holdSteps','endTemperature'][index]);
      target.focus({preventScroll:true});target.scrollIntoView({block:'center'});return;
    }
    advanced.open=true;
    interval.focus({preventScroll:true});interval.scrollIntoView({block:'center'});
  });
  dynamics.expand.onclick=()=>{
    const source=read(),rows=editableStages(source);
    const copy=()=>{
      // Preserve the exact controls from the template, including a manual
      // barostat cadence, before changing the active task and its draft.
      const inputs={...defaults};
      for(const key of ['dt','seed','initialK','tauFs','barostatInterval','volumeStep','velocityStart','removeDrift']){
        const c=fields.get(key);
        if(form.contains(c))inputs[key]=c.type==='checkbox'?c.checked:c.value;
      }
      drafts.set('protocol',{inputs,manualInterval});
      stages.replace(rows);
      assignTask('protocol');task.onchange();
      stages.focusStage(0);
    };
    if(!drafts.has('protocol')&&!Array.isArray(values.stages))return copy();
    const {panel,main}=ui.dialog('pw pw-info pw-stage-confirm',tr('替换自定义阶段？','Replace custom stages?'),
      tr('已有自定义方案。替换后可继续调整，原模板会保留。','You already have a custom plan. The template stays available after copying.'));
    const keep=btn(tr('保留原方案','Keep existing'),'keepCustomStages',()=>panel.close(),'plain');
    const apply=btn(tr('替换并编辑','Replace and edit'),'replaceCustomStages',()=>{panel.close();copy();});
    main.append(row(keep,apply));panel.showModal();keep.focus();
  };
  function preview(){
    const protocol=task.value==='protocol';
    const dt=fields.get('dt');
    if(protocol)stages.setStep(dt.validity.valid&&Number.isFinite(dt.valueAsNumber)?dt.valueAsNumber:null);
    const controlled=task.value==='md'&&(ensemble.value==='npt'||ensemble.value==='nvt'&&
      fields.get('temperature').valueAsNumber!==fields.get('endTemperature').valueAsNumber);
    schedule.update(protocol||controlled||['load','ramp','anneal','quench'].includes(task.value)?read():null);
    dynamics.expand.disabled=!schedule.ready;
  }
  form.addEventListener('input',event=>{
    if(event.target.type==='number'&&!stages.element.contains(event.target))preview();
  });
  const study=createResearchControls(ui,()=>{
    const next=methodExtra({task:task.value,...study.read()});
    if((next==='packet')!==labels.get('model').hidden)redraw();
    changed();
  });
  const supplement=el('div','pw-supplement');
  const browse=btn(tr('浏览方法','Browse methods'),'browseMethods',()=>openMethodPicker(ui,task.value,key=>{
    assignTask(key);task.onchange();task.focus();
  }),'pw-link');
  const heading=row(el('strong','',tr('计算任务','Task')));
  if(taskHelp)heading.append(taskHelp);
  const more=btn(tr('更多计算','More tasks'),'moreCalculations',()=>{
    const selected=task.value;
    quick=false;
    fillTasks(selected);
    more.hidden=true;browse.hidden=false;
    redraw();onExpand();
    task.focus();
  },'pw-link');
  more.title=tr('带入当前结构与设置，展开分子动力学、多势对比等任务。','Keep this structure and its settings. Show MD, model comparison and other tasks.');
  more.hidden=!quick;browse.hidden=quick;
  const head=row(heading,more,browse);head.classList.add('pw-between');
  labels.get('task').firstChild.hidden=true;
  form.append(head);
  const taskRow=el('div','pw-task-row');
  taskRow.append(labels.get('task'),dynamics.picker,method.trigger);
  form.append(taskRow,dynamics.modes,dynamics.template,taskNote,supplement,labels.get('model'),title,common,study.area,schedule.element,stages.element,locks,advanced);
  // During a task switch the selector already names the destination but
  // the mounted controls still belong to the outgoing task.
  function readFields(){
    const data={};
    for(const [key,control] of fields){
      if(!form.contains(control))continue;
      data[key]=control.type==='checkbox'?control.checked:control.type==='number'?control.valueAsNumber:control.value;
    }
    if(data.velocityStart){data.start=data.velocityStart;delete data.velocityStart;}
    return data;
  }
  function read(){
    const data=readFields();
    if(data.task==='protocol')data.stages=stages.read();
    if(data.programEnsemble){data.ensemble=data.programEnsemble;delete data.programEnsemble;}
    if(!locks.hidden)data.rules=editor.read();
    if(data.task==='adsorb'){data.start=data.heightStart;data.end=data.heightEnd;}
    if(data.element)data.element=data.element[0].toUpperCase()+data.element.slice(1).toLowerCase();
    for(const key of ['muHost','muGuest']){
      const input=fields.get(key);
      if(Object.hasOwn(data,key)&&input.value===''&&!input.validity.badInput)data[key]=null;
    }
    return {...data,...study.read()};
  }
  // One set of DOM controls serves multiple tasks. Keep the draft of each
  // task, including empty inputs. Models, comparisons and structural locks
  // belong to the current structure and are managed separately. The same
  // pair of endpoints also keeps one image count across diffusion/NEB/CI-NEB.
  const shared=new Set(['task','model','compare','secondModel','charge','multiplicity','lockBasis','fixed','internalLocks','images']);
  const controls=[...fields].filter(([k])=>!shared.has(k)).map(([k,f])=>[k,f,f.type==='checkbox'?'checked':'value']);
  const snapshot=()=>Object.fromEntries(controls.map(([k,f,p])=>[k,f[p]]));
  const defaults=snapshot(),drafts=new Map();
  const integrated=new Set(['md','ramp','anneal','quench','load','protocol']);
  const clockKeys=['dt','initialK','seed','removeDrift'];
  const sharedMD={};
  // Integrated drafts store input strings, while sampling returns numbers
  // for active controls only. Protect unfinished edits in either direction.
  function validCommon(name,value){
    if(name==='removeDrift')return typeof value==='boolean';
    const field=fields.get(name),n=value===''?NaN:Number(value);
    return Number.isFinite(n)&&n>=Number(field.min)&&n<=Number(field.max)&&
      (name!=='seed'||Number.isSafeInteger(n));
  }
  // A first visit to sampling starts from the single-run conditions. On a
  // return visit restore that mode's own controls (including a restart).
  function samplingDefaults(){
    const result={ensemble:ensemble.value};
    for(const k of ['steps','temperature','pressureGPa','tauFs','barostatInterval','volumeStep']){
      const c=fields.get(k);
      if(form.contains(c)&&c.validity.valid&&Number.isFinite(c.valueAsNumber))result[k]=c.valueAsNumber;
    }
    return result;
  }
  function saveCommon(key){
    const sampling=key==='ensembleRun';
    if(!sampling&&!integrated.has(key))return;
    const spec=sampling?study.read():readFields();
    // Resuming a packet must neither consume nor replace the user's fresh
    // start draft. A malformed edit remains in its own task for repair.
    if(!['fresh','velocities'].includes(spec.start))return;
    sharedMD.velocityStart=spec.start;
    for(const name of clockKeys){
      // A hidden option belongs to the task's own draft. Do not carry a
      // stale value from the last time that option was visible.
      if(!Object.hasOwn(spec,name))delete sharedMD[name];
      else if(validCommon(name,spec[name]))sharedMD[name]=spec[name];
    }
  }
  let lastTask,priorModel;
  function switchDraft(key){
    if(lastTask){
      saveCommon(lastTask);
      drafts.set(lastTask,{inputs:snapshot(),manualInterval});
    }
    const saved=drafts.get(key);
    const inputs={...(saved?.inputs??{...defaults,coolSteps:key==='quench'?5:50,endTemperature:key==='ramp'?600:300})};
    if(!saved&&key==='md'){
      inputs.endTemperature=first==='md'&&Object.hasOwn(values,'endTemperature')?defaults.endTemperature:inputs.temperature;
      inputs.endPressure=first==='md'&&Object.hasOwn(values,'endPressure')?defaults.endPressure:inputs.pressureGPa;
    }else if(!saved&&key===first){
      for(const k of ['coolSteps','endTemperature'])if(Object.hasOwn(values,k))inputs[k]=defaults[k];
    }
    if(integrated.has(key))for(const [k,value] of Object.entries(sharedMD)){
      if(saved&&k!=='velocityStart'&&!validCommon(k,inputs[k]))continue;
      inputs[k]=value;
    }
    for(const [k,f,p] of controls)f[p]=inputs[k];
    manualInterval=saved?.manualInterval??Object.hasOwn(values,'barostatInterval');
  }
  function redraw(){
    const key=task.value,md=key==='md';
    task.title=quick?taskText(key,ui.english):task.selectedOptions[0].textContent+' · '+taskText(key,ui.english);
    method.render(quick);
    dynamics.render();
    const switched=key!==lastTask;
    const samplingSeed=lastTask==='md'&&key==='ensembleRun'&&!drafts.has(key)?samplingDefaults():null;
    if(switched)switchDraft(key);
    const thermal=['ramp','anneal','quench'].includes(key);
    const npt=md&&ensemble.value==='npt'||thermal&&programEnsemble.value==='npt'||key==='load';
    const thermostat=md&&ensemble.value!=='nve'||thermal||key==='load';
    if(key==='magnetic'&&lastTask!==key){
      priorModel=model.value;
      if(!potentials[model.value]?.magneticMoments)model.value='chgnet';
    }else if(lastTask==='magnetic'&&key!==lastTask&&priorModel){
      model.value=priorModel;priorModel=null;
    }
    for(const option of model.options)option.disabled=key==='magnetic'&&!potentials[option.value]?.magneticMoments;
    const molecular=potentials[model.value]?.molecular;
    const basic=[],more=[];
    stages.element.hidden=key!=='protocol';
    lastTask=key;
    labels.get('steps').firstChild.textContent=['quench','anneal'].includes(key)?tr('升温步数','Heating steps'):tr('步数','Steps');
    labels.get('temperature').firstChild.textContent=tr('初始温度 (K)','Initial T (K)');
    labels.get('pressureGPa').firstChild.textContent=tr('目标压力 (GPa)','Target P (GPa)');
    labels.get('endPressure').firstChild.textContent=tr('终点压力 (GPa)','End (GPa)');
    study.render(key);
    if(samplingSeed)for(const [name,value] of Object.entries(samplingSeed))study.set(name,value);
    if(switched&&key==='ensembleRun'&&sharedMD.velocityStart&&['fresh','velocities'].includes(study.read().start)){
      study.set('start',sharedMD.velocityStart);
      const active=study.read();
      for(const k of clockKeys)if(Object.hasOwn(sharedMD,k)&&validCommon(k,active[k]))study.set(k,sharedMD[k]);
    }
    const fromPacket=key!=='modelSpread'&&methodExtra({task:key,...study.read()})==='packet';
    labels.get('model').hidden=title.hidden=fromPacket;
    taskNote.hidden=!!methods[key]||(!quick&&!!taskHelp&&!essential.has(key));
    if(taskHelp)taskHelp.hidden=!taskNote.hidden||!!methods[key];
    taskNote.textContent=tasks[key][ui.english?4:3];
    properties(key,basic,more);
    if(molecular&&!fromPacket)basic.push('charge','multiplicity');
    const relax=key==='relax'||key==='search';
    if(key==='search'){basic.push('repeats','amplitude');more.push('seed');}
    if(['pressure','cycle','phases','screen'].includes(key)){
      if(key==='screen')basic.push('pressureGPa');else{
        basic.push('startPressure','endPressure','points');more.push('cutoff');
      }
      basic.push('steps','tolerance');more.push('pressureCell','optimizer','stressTolerance','maxStep');
    }
    if(relax){
      basic.push('steps','tolerance','cellMode');
      if(cellMode.value!=='fixed'){basic.push('pressureGPa');more.push('stressTolerance');}
      more.push('optimizer','maxStep');
    }
    const imported=velocityStart.value==='velocities';
    if(md){
      basic.push('ensemble','steps','dt','velocityStart');
      if(thermostat)basic.push('temperature','endTemperature');
      labels.get('temperature').firstChild.textContent=tr('起始温度 (K)','Start T (K)');
      if(npt){
        labels.get('pressureGPa').firstChild.textContent=tr('起始压力 (GPa)','Start P (GPa)');
        labels.get('endPressure').firstChild.textContent=tr('终止压力 (GPa)','End P (GPa)');
        basic.push('pressureGPa','endPressure');
      }
      basic.push(imported?'removeDrift':'initialK');
      more.push('seed');
      if(thermostat)more.push('tauFs');
      if(npt)more.push('barostatInterval','volumeStep');
    }
    if(key==='scan'){basic.push('minPercent','maxPercent','points','externalGPa','eos');}
    if(['ramp','anneal','quench','load','protocol'].includes(key)){
      if(thermal)basic.push('programEnsemble');
      basic.push('dt','velocityStart',imported?'removeDrift':'initialK');
      if(key!=='protocol'){
        basic.push('temperature');
        labels.get('temperature').firstChild.textContent=tr('起始目标温度 (K)','Start target (K)');
        if(key==='anneal'||key==='quench')basic.push('peakTemperature');
        if(key==='load'){
          labels.get('temperature').firstChild.textContent=tr('NPT 目标温度 (K)','NPT target T (K)');
          basic.push('startPressure','endPressure');
        }else{
          basic.push('endTemperature');
          if(npt)basic.push('pressureGPa');
        }
        basic.push('steps');
        if(key==='anneal'||key==='quench')basic.push('holdSteps','coolSteps');
      }
      more.push('seed');
      const plan=key==='protocol'?stages.read():[];
      if(key!=='protocol'||plan.some(p=>p.ensemble!=='nve'&&p.tauFs===undefined))more.push('tauFs');
      if(npt||plan.some(p=>p.ensemble==='npt'&&p.barostatInterval===undefined))more.push('barostatInterval','volumeStep');
    }
    fields.get('temperature').min=thermostat&&!md ? .001 : 0;
    fields.get('endTemperature').min=md?0:.001;
    for(const k of ['endTemperature','endPressure']){
      if(md)fields.get(k).title=tr('两端相同则保持目标不变，不同则按步数线性过渡。','Equal targets stay constant. Different targets change linearly over the steps.');
      else fields.get(k).removeAttribute('title');
    }
    if((!molecular||compare.checked)&&['single','scan'].includes(key)){
      basic.push('compare');
      if(compare.checked)basic.push('secondModel');
    }
    tip.textContent=relax&&cellMode.value!=='fixed'?tr('正压力表示压缩。优化目标为 E + PV，检查可动方向的力与应力残差。','Positive pressure compresses. Minimize E + PV and check free force and stress residuals.'):
      npt?tr('Langevin 控温，每隔指定步数尝试一次各向同性体积变化。目标压力与瞬时压力分开记录。',
      'Langevin thermostat with isotropic Monte Carlo volume trials. Target and instantaneous pressures are separate.'):
      thermostat?tr('Langevin 控温。控温时间不能小于积分步长。','Langevin thermostat. The damping time must be at least one step.'):
      md?tr('固定晶胞，不控温。建议检查总能量漂移。','Fixed cell, no thermostat. Inspect total energy drift.'):
      tr('保留原始结构，结果可用作下一项计算的起点。','The original stays intact. Use any result frame as a new input.');
    const grid=(box,keys)=>{
      box.replaceChildren(...keys.map(k=>labels.get(k)));box.hidden=!keys.length;
    };
    grid(common,basic);grid(advancedGrid,more);advanced.hidden=!more.length;
    if(!manualInterval&&more.includes('barostatInterval'))suggestInterval();else bath();
    locks.hidden=!relax&&!md;
    grid(lockGrid,locks.hidden?[]:['fixed','internalLocks']);
    editor.setMode(locks.hidden?'off':quick?'quick':key);
    labels.get('secondModel').classList.add('pw-wide');
    preview();
  }
  redraw();
  return {form,read,task,model,status,editor,locks,study,supplement,get quick(){return quick;},
    syncModels(){
      for(const key of ['model','secondModel'])syncCustomOptions(ui,fields.get(key));
      study.syncModels();redraw();
    },
    startNew(taskId,ids,{charge=0,multiplicity=1,velocities=false,removeDrift=false}={}){
      assignTask(taskId);
      compare.checked=false;
      // Restore the destination draft before applying the explicit frame choice.
      redraw();
      velocityStart.value=velocities?'velocities':'fresh';
      fields.get('removeDrift').checked=velocities&&removeDrift;
      if(ids[0]&&Object.hasOwn(potentials,ids[0]))model.value=ids[0];
      fields.get('charge').value=charge;
      fields.get('multiplicity').value=multiplicity;
      redraw();
    },
    setGrouped(enabled){labels.get('compare').hidden=enabled;},
    bindModel(packet,index=packet.rows.length-1){
      const id=packet.rows[index]?.modelId;
      if(Object.hasOwn(potentials,id))model.value=id;
      for(const [k,v] of [['charge',0],['multiplicity',1]])fields.get(k).value=packet.settings[k]??v;
      redraw();
    },
    get hasManualConstraints(){
      return editor.drafting||editor.count>0||['fixed','internalLocks'].some(key=>fields.get(key).value.trim());
    },
    setSource(next,indices){
      for(const key of ['fixed','internalLocks'])fields.get(key).value='';
      editor.setSource(next,indices);
      manual.open=false;locks.open=false;updateRuleCount();
    },
    setBasis(basis,hasFlags,keepBasis=false){
      if(!keepBasis)fields.get('lockBasis').value=basis==='lattice'?'lattice':'cartesian';
      labels.get('lockBasis').hidden=!hasFlags;
    },
    choose(key,id){if(key==='task')assignTask(id);else fields.get(key).value=id;fields.get(key).onchange();}};
}
