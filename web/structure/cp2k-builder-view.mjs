import {inputEnergy} from './input-energy.mjs';
import {inputSaveError,inputSaveMessage} from './save-receipt.mjs';
import {indexCp2kBasis} from './cp2k-basis-index.mjs';
import {inputSections,revealSetting} from './input-settings.mjs';
import {researchUI} from './research-ui.mjs';
import {bindTaskPicker,taskOptions} from './calculation-task-picker.mjs';
import {cp2kTaskSections,cp2kTaskVariants} from './cp2k-input-picker.mjs';
import {mountOperationPreflight} from './operation-preflight.mjs';
import {appendCp2kLdosSelection,cp2kLdosOverlap} from './cp2k-ldos-evidence.mjs';
import {actionIcon} from './analysis-ui.mjs';
import * as guide from './input-guide.mjs';
import {buildCp2kInput,buildCp2kScanFiles,cp2kCanSetRealSpaceCubes,cp2kElectronicOutputScope,cp2kTuningEnglish,cp2kAuxiliaryNames,cp2kGeometryKinds,cp2kHybridRadiusLimit,cp2kIsHybrid,cp2kLibraryFor,defaultCp2kOptions} from './cp2k-builder.mjs';
import {mountPaneTabs} from './analysis-layout.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {colvarTypes,cp2kCollectiveText,cp2kDependencies,cp2kMeasure,parseCp2kScan} from './cp2k-workflows.mjs';
import {mountCp2kCheck} from './cp2k-workflows-view.mjs';
import {mountCp2kMdStages} from './cp2k-md-stages-view.mjs';
import {cp2kParameterGuide} from './cp2k-parameter-guide.mjs';
import {cp2kLessons,mountCp2kLessons} from './cp2k-lessons.mjs';
import {cp2kGridAdvice,cp2kMotionPrintKeys,cp2kPackageFiles,cp2kPackagePlan,cp2kRestartInfo,cp2kRestartReview} from './cp2k-delivery.mjs';
import {cp2kInputSource,readCp2kInput,cp2kProjectionGroups} from './cp2k-input.mjs';
import {mountInputPackageSummary} from './input-package-summary.mjs';
import {mountParameterPolicy} from './input-parameter-policy.mjs';
import {mountInputParameterRecipe} from './input-parameter-recipe.mjs';
import {classifyInputTaskSystem,mountInputTaskWizard} from './input-task-wizard.mjs';

const taskLabels=Object.fromEntries(taskOptions(cp2kTaskSections,cp2kTaskVariants).map(([id,zh,en])=>[id,{zh,en}]));

const help={
  project:'PROJECT 用于命名输出和续跑文件。建议为不同算例使用不同项目名。',
  run:'单点求能量或力；几何优化移动原子；晶胞优化同时放松晶胞；MD 按时间推进。',
  periodic:'同时设置 CELL 几何边界与 POISSON 静电边界。体相通常用 XYZ，孤立体系用 NONE，薄膜可选 XY。',
  box:'无晶胞的坐标会居中到新盒子。根据体系尺寸、边界条件和真空收敛选择边长。',
  functional:'交换关联泛函与 GTH 赝势应配套。更换泛函后，请查看各原子种类的设置。',
  solver:'OT 适用于 Γ 点下有带隙的体系。k 点网格使用对角化；金属是否展宽需根据算例另外设置。',
  charge:'体系总电荷。默认 0。与赝势的价电子数和自旋多重度一起校验。',
  multiplicity:'自旋多重度等于 2S+1。高于 1 时启用 UKS，比如双重态填 2。',
  poisson:'CELL 的周期性用于几何相互作用，POISSON 的周期性用于静电。生成器使用相同方向，并按求解器限制检查组合。',
  basisFile:'CP2K 在运行目录或 data 目录查找此文件。自定义文件需在目标机器可读。',
  potentialFile:'CP2K 在运行目录或 data 目录查找 GTH 赝势。单独指定赝势库的 KIND 优先使用该库。',
  kindPotentialFile:'留空时沿用全局赝势数据文件。',
  auxBasisFile:'辅助基组库通过额外的 BASIS_SET_FILE_NAME 引用。每个 KIND 另选一个 AUX_FIT 条目，用预检核对目标文件。',
  hfxMemory:'CP2K 9.1 的 HF 积分缓存上限以 MiB 计。起点为 512 MiB，请按进程数和节点内存调整。',
  hfxScreen:'Schwarz 积分筛选阈值。数值越小，保留的积分越多。默认试算值 1e-8，比较能量或力时应验证收敛。',
  hfxRadius:'三维周期 PBE0 的截断半径以 Å 计。空白时由晶胞估算。需小于最短晶胞面间距的一半，并核对交换能收敛。',
  kinds:'KIND 可区分同元素的不同标签。基组和赝势的 q 后数字表示价电子数，应当一致。',
  optimizer:'BFGS 适合常规优化。LBFGS 的内存开销较小；CG 可用于备选优化策略。',
  iterations:'优化离子步上限。收敛还需要梯度、位移和适用的压力判据满足。',
  ensemble:'NPT_I 各向同性缩放晶胞；NPT_F 允许晶胞形状变化。NVE 无恒温器，NVT 保持体积。',
  cellConstraint:'设置晶胞优化中要约束的压力张量分量。固定原子轴在结构工作台另行管理。',
  pressureTolerance:'晶胞优化的压力收敛容差，单位 bar。CP2K 9.1 默认 100 bar。',
  print:'PRINT_LEVEL 控制主日志详细程度，独立打印项还由各自开关和输出间隔决定。',
  stride:'每 N 步写一条适用的轨迹或热力学文件记录。更密的输出需要更大的磁盘空间。',
  printTraj:'写出位置轨迹，可与 CP2K 分析中的步号和时间对应。',
  printEnergy:'写出 MD 的 .ener 表，包含时刻、温度、动能、势能和守恒量。',
  printForce:'打开原子力表。MD 同时输出力轨迹，可在分析中选择原子和分量。',
  printStress:'打开解析应力输出。MD 同时写出逐步应力文件。',
  printCell:'写出逐帧晶胞向量与体积。变晶胞轨迹可用该文件恢复匹配晶胞。',
  mulliken:'输出 Mulliken 原子布居。自旋极化时，可读到对应的自旋布居。',
  hirshfeld:'输出 Hirshfeld 布居。它使用自己的空间分区方式。',
  pdos:'按原子种类和轨道输出投影。选 Γ 点并按运行版本设置 PDOS 语法。',
  cube:'输出电子密度 CUBE，可关联到结构工作台的实空间分析。',
  espCube:'写出 GPW 静电势 CUBE。CP2K 9.1 文件的符号约定与通常的物理静电势相反。',
  cubeStride:'每轴每 N 个网格点输出一次。1 保留全部网格点，增大间隔可减小文件并降低空间分辨率。',
  bandPath:'以倒格分数坐标填写出图路径。此路径独立于计算 SCF 密度使用的 k 点网格。',
  precision:'设定输入中坐标和晶胞向量的十进制小数位数。',
  smearing:'对角化时使用费米–狄拉克展宽处理部分占据。请根据体系和收敛情况决定是否开启。',
  addedMos:'参与电子占据的额外未占据轨道数。若输出提示最高轨道仍被占据，应增加。',
  unrestricted:'启用 UKS。可为多重度为 1 的体系设置相反的初始局部磁化。',
  magnetization:'按 KIND 设置原子初始猜测的自旋极化。设置非零值时自动启用 UKS。',
  orbital:'Hubbard 修正的角动量，0、1、2、3 分别为 s、p、d、f。',
  dispersion:'用 D3(BJ) 成对色散修正。基于当前 PBE 或 BLYP 泛函选择阻尼参数。',
  dispersionFile:'CP2K 的 D3 参数文件，通常是数据目录中的 dftd3.dat。',
  restartFile:'文本重启文件可提供坐标、晶胞、速度和计步数据。相对路径从计算工作目录解析。',
  wavefunction:'使用无空白的波函数路径。波函数应与当前体系、基组、k 点和自旋设定匹配。此项启用 SCF_GUESS RESTART。',
  restartVelocities:'从 MD 重启文件读取已保存的速度。一般与步数选项一起用于续跑。'
};

export function openCp2kBuilder({parent,frame,sourceName,constraintBasis,settings,save,saveArchive,preflight,next,labTool,initialInput,analysisSave,localOnly=false,
  openAdvanced,loadNebEndpoint,readRestart,openTemplate,onCampaign,getSelectedAtomIndices}) {
  const doc=parent.ownerDocument, win=doc.defaultView;
  const opts={...defaultCp2kOptions(frame,sourceName,settings),...initialInput}, selectionFrame=frame;
  // Hold task-specific edits in the open form. Each export and its preview
  // must use just the selections applicable to the current calculation.
  function activeOptions(run=opts.run) {
    const band=cp2kCanSetRealSpaceCubes(run) && opts.band;
    const collective=['GEO_OPT','CELL_OPT','MD'].includes(run) ? opts.collective : [];
    // Keep the user's NVT bath draft, including unfinished NOSE settings.
    // NPT uses CSVR and the NVE writer omits the thermostat entirely.
    const thermostatType=opts.ensemble==='NVT' ? opts.thermostatType : 'CSVR';
    return {...opts,run,band,collective,thermostatType};
  }
  opts.restartMode=opts.restartFile ? 'manual' : 'fresh';
  if (next) {
    opts.run=next.run;
    opts.project=(opts.project.slice(0,50)+'-'+(next.run==='MD' ? 'md' : next.run==='VIBRATIONAL_ANALYSIS' ? 'vib' : 'single'));
    if (next.run==='VIBRATIONAL_ANALYSIS') opts.epsScf=Math.min(opts.epsScf,1e-8);
    opts.wavefunction=next.wavefunction || '';
    opts.restartMode=next.continueMd ? 'continue' : next.restart ? 'manual' : 'fresh';
    if (next.restart) {
      opts.restartFile=next.restart;
      opts.restartInfo=next.restartInfo;
      opts.restartPositions=opts.restartCell=true;
      opts.restartVelocities=opts.restartCounters=Boolean(next.continueMd);
      opts.restartThermostat=Boolean(next.restartThermostat);
      opts.restartBarostat=Boolean(next.restartBarostat);
    }
  }
  // Single-point tables and motion trajectories share a form field, not a preference.
  // Start new force calculations with readable output and respect explicit or imported edits.
  const forceMode=run=>['ENERGY','ENERGY_FORCE'].includes(run) ? run : 'motion';
  const forceSwitch={ENERGY_FORCE:true,ENERGY:false,motion:false};
  let lastForceMode=forceMode(opts.run);
  if (opts.sourceRun) forceSwitch[forceMode(opts.sourceRun)]=opts.printForce;
  if (initialInput?.printForce!=null) forceSwitch[lastForceMode]=initialInput.printForce;
  opts.printForce=forceSwitch[lastForceMode];
  const create=(tag,cls='',text='')=>Object.assign(doc.createElement(tag),{className:cls,textContent:text});
  const button=(text,run,cls='')=>{
    const node=create('button',cls,text);node.type='button';node.addEventListener('click',run);return actionIcon(node,text);
  };
  const select=items=>{
    const node=create('select');
    for (const [value,text] of items) node.append(Object.assign(create('option','',text),{value}));
    return node;
  };
  const dialog=create('dialog','cp2k-builder');
  const heading=create('h2','','CP2K 输入生成器');
  heading.dataset.glyph='molecule';
  const headingId='cp2k-builder-title';heading.id=headingId;dialog.setAttribute('aria-labelledby',headingId);
  const close=button('关闭',()=>dialog.close());
  const header=create('header','cp2k-builder-header');
  const title=create('div'),versionLabel=create('p','','Quickstep · CP2K 9.1');title.append(heading,versionLabel);
  const headerButtons=create('div','input-header-buttons');
  headerButtons.append(inputEnergy({doc,owner:dialog,getFrame:()=>frame,getBasis:()=>constraintBasis,save:analysisSave}),close);
  header.append(title,headerButtons);
  const body=create('div','cp2k-builder-body'), config=create('div','cp2k-builder-config'),
    forms=create('div','cp2k-builder-forms'), side=create('aside','cp2k-builder-side');
  // Keep the reading announcement for keyboard users. Sighted users get
  // the same field-specific help at the label instead of a stale footer.
  const helpPanel=create('p','cp2k-builder-help');helpPanel.setAttribute('role','status');
  const status=create('p','cp2k-builder-status');status.setAttribute('role','status');
  const warnings=create('ul','cp2k-builder-warnings');
  const geometryInfo=create('p','cp2k-builder-geometry-info');
  const viewer=create('canvas','cp2k-builder-canvas');
  viewer.tabIndex=0;viewer.setAttribute('aria-label','待计算结构的三维预览');
  const picked=[];
  let pickMode='';
  const viewport=mountViewport(viewer,{onPick:pickAtom});
  let geometryKey, validResult, validationError, request=0, busy=false, disposed=false;
  const preview=create('textarea','cp2k-builder-preview');
  preview.readOnly=true;preview.spellcheck=false;preview.setAttribute('aria-label','CP2K 输入文本预览');
  const previewTitle=create('h3','','输入预览');
  const summary=create('div','cp2k-builder-summary');summary.append(geometryInfo,viewer);
  const previewBar=create('div','cp2k-preview-bar');
  let comparisonSource=cp2kInputSource(settings),closeComparison;
  const compare=button('对照原输入',async()=>{
    if (busy || disposed || !compute()) return;
    try {
      const {showCp2kDifferences}=await import('./cp2k-diff-view.mjs');
      if (disposed || !dialog.open || !compute() || closeComparison) return;
      closeComparison=showCp2kDifferences({parent:dialog,source:comparisonSource,generated:validResult.text,
        name:opts.project+'.inp',original:cp2kInputSource(settings),onClose:source=>{
          comparisonSource=source;closeComparison=null;
        }});
    } catch(error) {
      if (!disposed) {status.dataset.error='true';status.textContent=error.message;}
    }
  },'small cp2k-compare-input');
  const lab=button('输入实验室',async()=>{
    if (busy || disposed) return;
    try {
      const {openCp2kLab}=await import('./cp2k-lab-view.mjs');
      const src=cp2kInputSource(settings),generated=compute()?.text;
      if (!generated && !src || disposed) return;
      const main=src?.name || opts.project+'.inp';
      await openCp2kLab({parent:dialog,main,files:src?.originals??new Map([[main,generated]]),generated,
        preflight,saveArchive,frame,initialPage:labTool});
    } catch(error) {status.dataset.error='true';status.textContent=error.message;}
  },'small cp2k-open-lab');
  if (labTool) lab.classList.add('primary');
  previewBar.append(previewTitle,lab,compare);
  const raw=create('section','cp2k-builder-raw');raw.append(previewBar,preview);
  side.append(summary,raw);
  const local=button('导出 .inp',()=>void exportInput('local'),'primary');
  const remote=button('导出到远程…',()=>void exportInput('remote'));
  const copy=button('复制输入',()=>void copyText());
  const foot=create('footer','cp2k-builder-footer');
  foot.append(status,warnings,create('div','cp2k-builder-footer-actions'));
  let closeAdvanced, closeNeb, closeTemplate;
  const advanced=button('在项目编辑器中定制',async()=>{
    const result=compute();
    if (!result || busy || disposed) return;
    busy=true;compute();
    try {
      closeAdvanced?.();
      closeAdvanced=await openAdvanced({...result,name:opts.project+'.inp'},parent);
      if (disposed) closeAdvanced?.();
    } catch(error) {
      if (!disposed) {status.dataset.error='true';status.textContent=error.message;}
    } finally {
      busy=false;
      if (!disposed) advanced.disabled=local.disabled=remote.disabled=copy.disabled=createArchive.disabled=!validResult;
    }
  });
  if (openAdvanced) foot.lastElementChild.append(advanced);
  foot.lastElementChild.append(copy,...(localOnly || preflight?.offline ? [] : [remote]),local);

  const ui=researchUI(doc),{tr}=ui;
  const settingsGroups=inputSections(doc,tr);
  const controller=new win.AbortController();
  const packageSummary=mountInputPackageSummary({parent:raw,engine:'cp2k',english:()=>tr(false,true),signal:controller.signal});
  const recipe=mountInputParameterRecipe({parent:raw,engine:'cp2k',english:()=>tr(false,true),signal:controller.signal,
    read:()=>({target:'9.1',scope:frame,values:{epsScf:opts.epsScf,maxScf:opts.maxScf}}),
    onApply:(changes,meta)=>{
      const keys=Object.keys(changes);
      if (busy || disposed || meta.target!=='9.1' || meta.sourceTarget!=='9.1' || !keys.length ||
          keys.some(key=>!['epsScf','maxScf'].includes(key) || !Number.isFinite(changes[key]))) return false;
      try {buildCp2kInput(frame,{...activeOptions(),...changes},{constraintBasis});}
      catch {return false;}
      if(!policy.guard(changes))return false;
      applyValues(changes,'recipe');return true;
    }});
  const snapshot=guide.mountInputSnapshot?.({parent:raw,engine:'cp2k',signal:controller.signal,english:()=>tr(false,true)});
  const controls={};
  function explain(node,key) {
    const description=cp2kParameterGuide[key] || help[key];
    if (!description) return;
    const message=()=>win.rdtLocale?.text?.(description) || description;
    if(node.matches('span,summary'))guide.bindCompatibilityTip(node,message,{signal:controller.signal});
    else node.title=description;
    const show=()=>{helpPanel.textContent=message();};
    node.addEventListener('focus',show);
    node.addEventListener('pointerenter',show);
  }
  function label(name,node,key) {
    const field=create('label','cp2k-builder-field');
    const title=create('span','',name);field.append(title,node);explain(node,key);explain(title,key);
    return field;
  }
  function param(key,name,options={}) {
    const node=options.items ? select(options.items) : Object.assign(create(options.multiline ? 'textarea' : 'input'),options);
    node.dataset.cp2kField=key;
    const check=node.type==='checkbox';
    if (check) node.checked=opts[key];
    else node.value=opts[key];
    const wrapper=label(name,node,key);controls[key]={node,wrapper};
    const change=()=>{
      opts[key]=check ? node.checked : node.validity.badInput ? NaN : node.value;
      if (['functional','auxBasisFile','basisFile','extraBasisFiles'].includes(key)) buildKinds();
      if (key==='restartMode' && opts.restartMode==='fresh') {
        applyValues({restartFile:'',restartPositions:false,restartCell:false,restartVelocities:false,
          restartCounters:false,restartThermostat:false,restartBarostat:false});
        restartStatus.textContent='';
        return;
      }
      if (key==='restartMode' && opts.restartMode==='continue') {
        applyValues({run:'MD',restartPositions:true,restartCell:true,restartVelocities:true,restartCounters:true,
          ...(opts.restartInfo?.path===opts.restartFile.trim() && opts.restartInfo.ensemble &&
            {ensemble:opts.restartInfo.ensemble,restartThermostat:Boolean(opts.restartInfo.thermostatState),
              restartBarostat:Boolean(opts.restartInfo.barostatState)})});
        return;
      }
      if (key==='restartFile') restartStatus.textContent='';
      syncFields();recompute();
    };
    node.addEventListener('input',change);
    return wrapper;
  }
  function useRestartInfo(info) {
    opts.restartInfo=info;
    applyValues({restartFile:info.path,restartMode:opts.restartMode==='fresh' ? 'manual' : opts.restartMode,
      ...(opts.restartMode==='continue' && info.ensemble &&
        {ensemble:info.ensemble,restartThermostat:Boolean(info.thermostatState),restartBarostat:Boolean(info.barostatState)})});
  }
  const numeric=(key,label,step='any',min=0,max)=>param(key,label,{type:'number',step,min,...(max!=null && {max})});
  const toggle=(key,label)=>param(key,label,{type:'checkbox'});
  const choice=(key,label,items)=>param(key,label,{items});
  const tuple=(key,title,labels,min,max)=>{
    const box=create('fieldset','cp2k-builder-tuple');
    const cells=create('div','cp2k-builder-grid');
    box.append(create('legend','',title),cells);
    labels.forEach((name,index)=>{
      const node=Object.assign(create('input'),{type:'number',value:opts[key][index],min,max,
        step:key==='kpoints' ? '1' : 'any'});
      node.addEventListener('input',()=>{opts[key][index]=node.value;recompute();});
      // Recheck a restored mesh after the edit, never halfway through a number.
      if (key==='kpoints') node.addEventListener('change',syncFields);
      cells.append(label(name,node,key));
    });
    return box;
  };
  const grid=(...fields)=>{const node=create('div','cp2k-builder-grid');node.append(...fields);return node;};
  const system=create('section','cp2k-builder-pane'), electronic=create('section','cp2k-builder-pane'),
    motion=create('section','cp2k-builder-pane'), output=create('section','cp2k-builder-pane'),
    workflow=create('section','cp2k-builder-pane'), delivery=create('section','cp2k-builder-pane');
  function block(title,...nodes) {
    const section=create('details','cp2k-builder-block');
    section.append(create('summary','',title),...nodes);return section;
  }
  const references=[];
  function parameterGuide(keys) {
    const reference=create('aside','cp2k-reference');
    const panel=create('div','cp2k-reference-text');
    panel.id='cp2k-reference-'+keys[0];
    panel.hidden=true;
    const toggle=button('取值参考',()=>{
      panel.hidden=!panel.hidden;
      toggle.setAttribute('aria-expanded',String(!panel.hidden));
    });
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-controls',panel.id);
    const rows=create('dl','cp2k-builder-guide');
    for (const key of keys) {
      const term=create('dt','',controls[key]?.wrapper.firstElementChild.textContent || 'k 点网格');
      const detail=create('dd','',cp2kParameterGuide[key]);
      rows.append(term,detail);
      references.push({key,term,detail});
    }
    panel.append(create('strong','','参数取值指南'),
      create('p','cp2k-builder-subtle','建议值用于试算。请按体系、任务和精度要求校验，当前输入值由你填写。'),rows);
    reference.append(toggle,panel);
    return reference;
  }
  const box=tuple('box','新晶胞边长（Å）',['a','b','c'],1,100000);
  box.hidden=Boolean(frame.cell);
  const checksBefore=mountOperationPreflight({doc,frame:()=>frame,options:()=>({target:'cp2k-input',periodic:opts.periodic})});
  const task=choice('run','计算任务',Object.entries(taskLabels).map(([id,label])=>[id,label.zh]));
  const taskPicker=bindTaskPicker(ui,controls.run.node,{prefix:'cp2k',title:['CP2K 计算任务','CP2K calculation'],
    sections:cp2kTaskSections,variants:cp2kTaskVariants});
  const electrostatics=settingsGroups.group('poisson',['静电边界','Electrostatic boundary conditions'],
    ()=>opts.poisson==='AUTO'?tr('自动','Automatic'):opts.poisson,
    choice('poisson','Poisson 求解器',[['AUTO','按周期方向自动选择'],...['PERIODIC','ANALYTIC','MT','MULTIPOLE'].map(key=>[key,key])]));
  system.append(grid(task,taskPicker.detail),grid(param('project','项目名称',{type:'text',maxLength:64}),choice('periodic','周期边界',[
    ['', '请选择边界'],['NONE','无周期'],['XYZ','三维周期 XYZ'],['XY','薄膜 XY'],
    ['XZ','薄膜 XZ'],['YZ','薄膜 YZ'],['X','一维 X'],['Y','一维 Y'],['Z','一维 Z']])),box,electrostatics,checksBefore.panel);
  const allSystems=['0d','slab','3d','unknown'];
  const taskSystems={ENERGY:allSystems,ENERGY_FORCE:allSystems,GEO_OPT:allSystems,
    CELL_OPT:['3d'],MD:allSystems,VIBRATIONAL_ANALYSIS:['0d']};
  // The shared classifier understands raw per-axis provenance and parser
  // warnings. Never pass the generated frame with inferred defaults.
  const knownWizardSystem=()=>classifyInputTaskSystem(frame);
  const taskWizard=mountInputTaskWizard({parent:system,engine:'cp2k',english:()=>tr(false,true),signal:controller.signal,
    read:()=>({system:knownWizardSystem(),scope:frame,fields:{task:opts.run},
      tasks:Object.entries(taskLabels).filter(([id])=>taskSystems[id] &&
        (id!=='CELL_OPT' || opts.periodic==='XYZ') &&
        (id!=='VIBRATIONAL_ANALYSIS' || opts.periodic==='NONE') &&
        (id!=='MD' || !['NPT_I','NPT_F'].includes(opts.ensemble) || opts.periodic==='XYZ'))
        .map(([id,label])=>({id,label,systems:taskSystems[id],patch:[{key:'task',value:id,
          label:{zh:'计算任务',en:'Calculation task'},beforeLabel:taskLabels[opts.run],afterLabel:label}]}))}),
    onApply:(patch,{system:recommendedSystem,taskId})=>{
      const change=patch[0],observed=knownWizardSystem();
      if (busy || disposed || patch.length!==1 || change.key!=='task' || change.value!==taskId ||
          !Object.hasOwn(taskSystems,change.value) || !taskSystems[change.value].includes(recommendedSystem) ||
          observed!=='unknown' && observed!==recommendedSystem ||
          change.value==='CELL_OPT' && observed!=='3d' ||
          change.value==='VIBRATIONAL_ANALYSIS' && observed!=='0d') return false;
      try {buildCp2kInput(frame,activeOptions(change.value),{constraintBasis});}
      catch {return false;}
      applyValues({run:change.value});return true;
    }});
  if (settings) system.append(create('p','cp2k-builder-subtle','已填入原输入中识别出的参数。预览展示本次生成的完整输入。'));
  if (opts.unconverted) system.append(create('p','cp2k-builder-subtle',
    '部分原始参数无法换算为单个数值。请手动填写空缺项，或用项目编辑器保留原值。'));
  if (settings?.customHybrid) system.append(create('p','cp2k-builder-subtle',
    '原输入含自定义 HF 设置。请使用项目编辑器核对和保留原方法。'));
  if (next) system.append(create('p','cp2k-builder-subtle','此输入使用在分析中选定的结构。请核对新任务及继承项。'));
  if (openTemplate) system.append(button('复用本机 CP2K 模板',async()=>{
    if (busy || disposed) return;
    try {
      busy=true;closeTemplate?.();closeTemplate=await openTemplate(frame,parent);
      if (disposed) closeTemplate?.();
    } catch(error) {if (!disposed) {status.textContent=error.message;status.dataset.error='true';}}
    finally {busy=false;}
  }));
  const kindRows=create('div','cp2k-builder-kinds'), kindSection=create('details','cp2k-builder-block');
  kindSection.open=Boolean(settings || opts.extraBasisFiles || Object.keys(opts.overrides).length);
  const kindTitle=create('summary','','基组与赝势');explain(kindTitle,'kinds');
  const kindName=Object.assign(create('input'),{placeholder:'例如 Fe_up',maxLength:40});
  const kindPick=button('从图上选择原子',()=>chooseAtoms('kind'));
  const kindPicked=create('p','cp2k-builder-subtle','可从图上为同元素的不同位点分配 KIND。');
  const applyKind=button('应用种类标签',()=>{
    try {
      const name=kindName.value.trim();
      if (!/^[A-Za-z][\w+-]{0,39}$/.test(name) || !picked.length) throw Error('请选择原子并输入有效的 KIND 标签。');
      const atoms=frame.atoms.map((atom,index)=>picked.includes(index) ? {...atom,label:name} : atom);
      cp2kGeometryKinds({...frame,atoms});
      frame={...frame,atoms};geometryKey=undefined;chooseAtoms('');buildKinds();compute();
    } catch(error) {kindPicked.textContent=error.message;}
  });
  const basisCatalog=['BASIS_MOLOPT','BASIS_SET','BASIS_MOLOPT_UZH','BASIS_MOLOPT_UCL','BASIS_MOLOPT_AcPP1',
    'BASIS_MOLOPT_LnPP1','BASIS_ccGRB_UZH','BASIS_MINIX','BASIS_ZIJLSTRA','BASIS_pob',
    'GTH_BASIS_SETS','EMSL_BASIS_SETS','ALL_BASIS_SETS'];
  const basisList=create('datalist');
  basisList.id='cp2k-basis-library-paths';
  for (const value of basisCatalog) basisList.append(Object.assign(create('option'),{value}));
  const mainLibrary=param('basisFile','基组数据文件',{type:'text',maxLength:1024});
  controls.basisFile.node.setAttribute('list',basisList.id);
  const extraPaths=param('extraBasisFiles','附加基组文件（每行一个路径）',{multiline:true,rows:3,maxLength:12288,spellcheck:false});
  const catalog=select([['','选择要追加的基组库'],...basisCatalog.map(name=>[name,name])]);
  catalog.dataset.cp2kLibrary='';
  const libraryPicker=Object.assign(create('input'),{type:'file',hidden:true});
  libraryPicker.dataset.cp2kBasisIndex='';
  const indexMessage=create('p','cp2k-builder-subtle');
  indexMessage.setAttribute('role','status');
  indexMessage.translate=false;
  const indexes=new Map();
  const basisPaths=()=>[opts.basisFile,...opts.extraBasisFiles.split(/\r?\n/)].map(p=>p.trim()).filter(Boolean);
  const filename=path=>path.split(/[\\/]/).at(-1);
  const indexedNames=element=>[...new Set(basisPaths().flatMap(path=>indexes.get(filename(path))?.get(element) ?? []))];
  const appendLibrary=name=>{
    if (!basisPaths().includes(name)) {
      controls.extraBasisFiles.node.value=opts.extraBasisFiles=[opts.extraBasisFiles.trim(),name].filter(Boolean).join('\n');
    }
    buildKinds();recompute();
  };
  catalog.addEventListener('change',()=>{
    if (catalog.value) appendLibrary(catalog.value);
    catalog.value='';
  });
  let indexNotice, indexRequest=0;
  function showIndexNotice(){
    indexMessage.textContent=indexNotice ? tr(...indexNotice) : '';
    indexMessage.hidden=!indexNotice;
  }
  libraryPicker.addEventListener('change',async()=>{
    const file=libraryPicker.files?.[0];
    libraryPicker.value='';
    if (!file) return;
    const id=++indexRequest;
    try {
      if (file.size>8*1024*1024 || !file.size || file.name.length>255 || /["'!#$\x00-\x1f\x7f/\\]/.test(file.name) || file.name.startsWith('@'))
        throw Object.assign(Error('请选择名称有效、大小不超过 8 MiB 的基组文件。'),
          {english:'Choose a basis file with a valid name, up to 8 MiB.'});
      const text=await file.text();
      if (disposed || id!==indexRequest) return;
      let skipped=0;
      const index=indexCp2kBasis(text,{onSkipped:n=>{skipped=n;}});
      if (indexes.size>=12 && !indexes.has(file.name))
        throw Object.assign(Error('本次最多索引 12 个文件。'),{english:'Index at most 12 files in one session.'});
      const matches=basisPaths().filter(path=>filename(path)===file.name);
      if (matches.length>1)
        throw Object.assign(Error('多个库路径同名，请先消除歧义。'),{english:'Several paths have the same filename. Resolve the ambiguity first.'});
      indexes.set(file.name,index);
      appendLibrary(matches[0] || file.name);
      const matched=[...new Set(cp2kGeometryKinds(frame).map(k=>k.element))].filter(e=>index.has(e)).join(', ');
      indexNotice=[file.name+' · 匹配元素 '+(matched || '无')+'。原有 KIND 取值未改。'+(skipped ? '已略过无法识别的区段。' : ''),
        file.name+' · Matching elements: '+(matched || 'none')+'. KIND values are unchanged.'+(skipped ? ' Unrecognized blocks were skipped.' : '')];
    } catch(error) {
      if (disposed || id!==indexRequest) return;
      indexNotice=[error.message,error.english || 'Unable to read the basis file.'];
    }
    showIndexNotice();
  });
  const moreLibraries=block('添加其他基组库',create('p','cp2k-builder-subtle',
    '库名仅作参考。部分库需另行下载并放到计算机的 CP2K 数据目录，或填写目标机可读路径。请核对基组与赝势是否配套。'),
    grid(label('常见基组库',catalog,'basisFile'),button('读取本地基组并追加文件名',()=>libraryPicker.click())),
    extraPaths,libraryPicker,indexMessage,create('p','cp2k-builder-subtle',
    '本地读取仅为当前窗口列出各元素的基组名称，不会上传或自动打包系数文件。ADMM 辅助库请在杂化泛函中设置。'));
  moreLibraries.open=Boolean(opts.extraBasisFiles);
  kindSection.append(kindTitle,grid(mainLibrary,param('potentialFile','赝势数据文件',{type:'text',maxLength:1024})),
    basisList,moreLibraries,kindRows);
  kindSection.append(block('为选中的位点分配 KIND',grid(label('种类标签',kindName,'kinds'),kindPick,applyKind),kindPicked));
  const gridAdvice=create('ul','cp2k-builder-warnings'), gridStarting=create('p','cp2k-builder-subtle');
  const useGridAdvice=button('采用经验初值',()=>{
    const advice=gridRecommendation();
    if (advice?.complete && advice.cutoff) applyValues({cutoff:advice.cutoff,relativeCutoff:advice.relative},'grid');
  });
  useGridAdvice.dataset.cp2kAction='apply-grid';
  const adviceBlock=block('截断能建议',
    create('p','cp2k-builder-subtle','常规起点为 350 / 50 Ry。较紧价层、过渡金属、半芯和较大基组采用更保守的经验初值。多元素体系取已匹配种类中的较高值。'),
    gridStarting,useGridAdvice,gridAdvice);
  adviceBlock.open=false;
  const hfxInfo=create('p','cp2k-builder-subtle');
  const hybridBlock=block('杂化泛函与 ADMM',
    create('p','cp2k-builder-subtle','用于 CP2K 9.1 的 Γ 点分子或三维周期单点。ADMM 预设用于闭壳层，需为每个 KIND 选择辅助基组。'),
    hfxInfo,grid(numeric('hfxMemory','HF 积分缓存上限（MiB）','1',1,1048576),numeric('hfxScreen','EPS_SCHWARZ'),
      numeric('hfxRadius','HF 截断半径（Å）','any',.001),param('hfxTable','截断积分数据文件',{type:'text',maxLength:255}),
      toggle('admm','启用 ADMM'),param('auxBasisFile','ADMM 辅助基组文件',{type:'text',maxLength:1024})));
  const admmLibraries=create('datalist');
  admmLibraries.id='cp2k-admm-libraries';
  for (const value of ['BASIS_ADMM','BASIS_ADMM_UZH','BASIS_ADMM_MOLOPT'])
    admmLibraries.append(Object.assign(create('option'),{value}));
  controls.auxBasisFile.node.setAttribute('list',admmLibraries.id);
  hybridBlock.append(admmLibraries);
  hybridBlock.open=true;
  // Keep translations local to this pane, including descriptions for settings
  // that have different semantics in other sections (e.g. TIMECON, EPS_SCF).
  const tuningCopy=[];
  function translated(node,zh,en) {
    node.translate=false;
    tuningCopy.push(()=>{node.textContent=tr(zh,en);});
    return node;
  }
  function method(key,name,items) {
    const field=choice(key,name,items);
    for (const [index,[,zh,en]] of items.entries()) translated(field.control.options[index],zh,en);
    return field;
  }
  function tune(field,en,zhHint,enHint) {
    translated(field.firstElementChild,field.firstElementChild.textContent,en);
    const node=field.control;
    guide.bindCompatibilityTip(field.firstElementChild,()=>tr(zhHint,enHint),{signal:controller.signal});
    const explain=()=>{helpPanel.textContent=tr(zhHint,enHint);};
    node.addEventListener('focus',explain);
    field.addEventListener('pointerenter',explain);
    tuningCopy.push(()=>{
      node.title=tr(zhHint,enHint);
      if ([zhHint,enHint].includes(helpPanel.textContent)) explain();
    });
    return field;
  }
  function tuningBlock(zh,en,fields,zhHint,enHint) {
    const node=block(zh,grid(...fields),translated(create('p','cp2k-builder-subtle'),zhHint,enHint));
    node.classList.add('cp2k-tuning');
    translated(node.firstElementChild,zh,en);
    return node;
  }
  const gridTuning=tuningBlock('网格精度','Grid precision',[
    tune(numeric('ngrids','网格层数','1',1,16),'Grid levels',
      'NGRIDS：最细网格由 CUTOFF 决定。晶硅可比较 4 和 5 层，并检查各层负载。','NGRIDS: CUTOFF sets the finest grid. Compare 4 and 5 levels for silicon and check populations.'),
    tune(numeric('progressionFactor','层间截断比','any',1,10),'Cutoff ratio',
      'PROGRESSION_FACTOR：决定相邻网格的截断比。4 层可先试 3。','PROGRESSION_FACTOR: cutoff ratio between consecutive levels. Try 3 for four grids.'),
    tune(numeric('epsDefault','QS · EPS_DEFAULT'),'QS · EPS_DEFAULT',
      '积分阈值的共同起点，不是 SCF 停止条件。先比较 1e-10 与 1e-12。','Common precision target, not the SCF stopping rule. Compare 1e-10 with 1e-12.'),
    tune(numeric('epsPgfOrb','EPS_PGF_ORB'),'EPS_PGF_ORB',
      '显式覆盖重叠矩阵筛选阈值；空白时使用 EPS_DEFAULT 的平方根。','Overrides overlap screening. Blank follows the square root of EPS_DEFAULT.'),
    tune(numeric('epsGvgRspace','EPS_GVG_RSPACE'),'EPS_GVG_RSPACE',
      '实空间 KS 矩阵积分精度，空白时使用 EPS_DEFAULT 的平方根。','Real-space KS integration threshold. Blank follows the square root of EPS_DEFAULT.')
  ],'留空不写该关键词。GPW 默认 4 层、比值 3、EPS_DEFAULT 为 1e-10。改变网格后复核能量和力。',
    'Blank fields omit the keyword. GPW uses 4 levels, ratio 3 and EPS_DEFAULT 1e-10 by default. Recheck energy and forces after grid changes.');
  const items=names=>names.map(name=>[name,name]);
  const otTuning=tuningBlock('轨道变换 · OT','Orbital transformation · OT',[
    tune(choice('otMinimizer','最小化算法',items(['DIIS','CG'])),'Minimizer',
      'Γ 点有隙体系可用 DIIS。若能量振荡，可比较 CG + 3PNT。','Try DIIS for a gapped Γ-point system. For oscillations, compare CG + 3PNT.'),
    tune(choice('otLineSearch','CG 线搜索',items(['','2PNT','3PNT','GOLD'])),'CG line search',
      '默认 2PNT。3PNT 额外试探；GOLD 通常更昂贵。','2PNT is the default. 3PNT adds a trial; GOLD is usually more expensive.'),
    tune(choice('otPreconditioner','预条件器',items(['FULL_SINGLE_INVERSE','FULL_ALL','FULL_KINETIC'])),'Preconditioner',
      'FULL_ALL 按轨道处理；大体系可比较 FULL_SINGLE_INVERSE 的构建成本。','FULL_ALL is state selective. For larger systems compare the setup cost of FULL_SINGLE_INVERSE.'),
    tune(numeric('otEnergyGap','预条件能隙'),'Gap estimate',
      '可留空。FULL_ALL 需要低估实际能隙；FULL_SINGLE_INVERSE 使用能隙下限。','Optional. Underestimate the true gap for FULL_ALL; FULL_SINGLE_INVERSE uses a lower bound.'),
    tune(choice('otGapUnit','能隙输入单位',items(['Ha','eV'])),'Gap input unit',
      '按所选单位解释输入值。导出 ENERGY_GAP 时换算为原子单位。','The selected unit interprets the input. ENERGY_GAP is exported in atomic units.')
  ],'限 Γ 点，不与展宽并用。能隙留空交给 CP2K；填写时按 1 Ha ≈ 27.2114 eV 换算，导出不加单位标记。',
    'Γ point only, without smearing. Blank leaves the gap to CP2K. Values use 1 Ha ≈ 27.2114 eV and export without a unit tag.');
  translated(controls.otLineSearch.node.options[0],'默认 · 2PNT','Default · 2PNT');
  const outerTuning=tuningBlock('外层自洽 · OUTER_SCF','Outer SCF · OUTER_SCF',[
    tune(toggle('outerScf','启用外层迭代'),'Enable outer cycles',
      '在内层达到步数上限后允许继续迭代。外层也须收敛。','Allow another cycle after the inner step limit. Check outer convergence too.'),
    tune(numeric('outerEpsScf','外层 EPS_SCF'),'Outer EPS_SCF',
      '此预设要求外层阈值小于或等于内层；例如内层 1e-6、外层 1e-7。','Keep this at or below the inner threshold, e.g. inner 1e-6, outer 1e-7.'),
    tune(numeric('outerMaxScf','外层 MAX_SCF','1',1,10000),'Outer MAX_SCF',
      '外层循环次数上限，不替代每轮的 MAX_SCF。','Maximum outer cycles, not the inner MAX_SCF per cycle.')
  ],'可用 10 轮作短测。内外两层迭代上限相乘会增加最坏情况下的工作量。',
    'Try 10 cycles as a short test. Multiplying the two limits can raise worst-case work.');
  const mixTuning=tuningBlock('密度混合','Density mixing',[
    tune(choice('mixingMethod','混合方案',items(['BROYDEN_MIXING','PULAY_MIXING','DIRECT_P_MIXING'])),'Mixing method',
      '固定 k 网格与占据方式，再比较残差和迭代步数。','Keep k mesh and occupations fixed when comparing residuals and iteration counts.'),
    tune(numeric('mixingAlpha','混合系数'),'Mixing fraction',
      'ALPHA 是密度混合系数，与 PULAY_ALPHA 不同。','ALPHA is the mixing fraction, distinct from PULAY_ALPHA.'),
    tune(numeric('broydenHistory','Broyden 历史长度','1',1,1000),'Broyden history',
      'NBROYDEN：保留用于构建 Broyden 混合的迭代数。','NBROYDEN: previous iterations retained for Broyden mixing.'),
    tune(numeric('pulayHistory','Pulay 历史长度','1',1,1000),'Pulay history',
      'NPULAY 是 NBUFFER 的别名。起步可用 4 步。','NPULAY is an alias for NBUFFER. Try a history of four.'),
    tune(numeric('pulayAlpha','PULAY_ALPHA','any',0,1),'PULAY_ALPHA',
      'Pulay 展开中新密度的权重，默认为 0。','New-density weight in the Pulay expansion. Default: 0.'),
    tune(numeric('pulayBeta','PULAY_BETA','any',0,1),'PULAY_BETA',
      'Pulay 展开中残差项的权重，默认为 1。','Residual weight in the Pulay expansion. Default: 1.')
  ],'仅导出当前方案。历史越长，保存旧密度所需的内存越多。','Only the selected scheme is written. A longer history needs more density storage.');
  const smearingBlock=block('电子展宽',grid(
    tune(toggle('smearing','费米–狄拉克展宽'),'Fermi–Dirac smearing',
      '仅写入已开启的展宽。导入明确关闭的 SMEAR 不会开启此项。','Only enabled smearing is written. Importing an explicitly disabled SMEAR does not enable it.'),
    tune(numeric('electronicTemperature','电子温度（K）'),'Electronic temperature (K)',
      '费米占据展宽温度，不是离子温度。','Temperature for Fermi occupation smearing, not the ionic temperature.'),
    tune(numeric('addedMos','额外轨道数','1',1),'Extra orbitals',
      '占据展宽所需的额外空轨道。','Additional virtual orbitals for occupation smearing.')));
  translated(smearingBlock.firstElementChild,'电子展宽','Electronic smearing');
  const dispersionTuning=tuningBlock('自旋与色散','Spin and dispersion',[
    tune(toggle('unrestricted','启用 UKS'),'Enable UKS','允许自旋上下通道不同。','Allow separate spin-up and spin-down channels.'),
    tune(toggle('dispersion','启用 D3 色散'),'Enable D3 dispersion',
      '开启时默认采用原有的 D3(BJ)。不同时写入两个阻尼模型。','The existing D3(BJ) choice remains the default when enabled. Both damping models are never written together.'),
    tune(choice('dispersionModel','阻尼模型',items(['DFTD3(BJ)','DFTD3','INHERIT'])),'Damping model',
      'CP2K 9.1：DFTD3 为零阻尼；DFTD3(BJ) 为 Becke–Johnson 阻尼。','CP2K 9.1: DFTD3 is zero damping; DFTD3(BJ) is Becke–Johnson damping.'),
    tune(toggle('omitDispersionRef','省略参考泛函'),'Omit the reference functional',
      '沿用目标程序的解释。请核对自定义系数。','Keep the target interpretation. Check any custom scales.'),
    tune(param('dispersionRef','D3 参考泛函',{type:'text',maxLength:80,placeholder:'XC'}),'D3 reference functional',
      '留空时使用所选 XC。已填的参考泛函保持原值，切换 XC 后请复核。',
      'An empty field follows XC. An explicit reference is retained when XC changes. Check its applicability.'),
    tune(toggle('omitDispersionFile','沿用目标的参数文件名'),'Use the target parameter filename',
      '省略 PARAMETER_FILE_NAME，运行前请核对目标目录。','Leaves PARAMETER_FILE_NAME out. Verify the target data directory.'),
    tune(param('dispersionFile','D3 参数文件',{type:'text',maxLength:1024}),'D3 parameter file',
      '通常用 dftd3.dat。CP2K 9.1 此项不加引号，若路径含空格，请复制或链接到项目内的短文件名。',
      'Usually dftd3.dat. This CP2K 9.1 path is unquoted; copy or link files with spaces to a short project-relative name.')
  ],'PBE 或 BLYP。比较阻尼模型时固定结构、泛函与基组，并检查色散能和力。',
    'PBE or BLYP. Keep the structure, functional and basis fixed when comparing dispersion energies and forces.');
  translated(controls.dispersionModel.node.options[0],'D3(BJ) · BJ 阻尼','D3(BJ) · BJ damping');
  translated(controls.dispersionModel.node.options[1],'D3 · 零阻尼','D3 · Zero damping');
  translated(controls.dispersionModel.node.options[2],'省略 · 沿用目标默认值','Omit · Target default');
  const kmesh=tuple('kpoints','k 点网格',['a*','b*','c*'],1,64);
  const gapwBox=tuningBlock('GAPW 全电子单点','All-electron GAPW single point',[
    tune(toggle('gapw','启用 GAPW 全电子单点'),'Enable all-electron GAPW single point',
      '仅调用确切的 ALL_BASIS_SETS → DZVP-ALL-PADE 与 POTENTIAL ALL，不复用或覆盖 GTH 数据。',
      'Uses only ALL_BASIS_SETS → DZVP-ALL-PADE and POTENTIAL ALL; no reuse or replacement of GTH data.')
  ],'CP2K 9.1 · H/C/N/O、中性闭壳层 Γ 单点、NONE / MT、PBE 或 PADE、对角化。不与未验证的电子输出或续跑叠加。',
    'CP2K 9.1 · H/C/N/O, neutral closed-shell Γ single point, NONE / MT, PBE or PADE and diagonalization. No unverified electronic-output or restart combinations.');
  gapwBox.dataset.cp2kGapw='';
  gapwBox.open=Boolean(opts.gapw || opts.reviewGapw);
  gapwBox.append(translated(create('p','cp2k-builder-subtle'),
    '预计输入中的每个 KIND 会写 DZVP-ALL-PADE 与 POTENTIAL ALL。使用 CP2K 9.1 原始数据文件；先对同一孤立水分子验证网格和基组，勿把全电子总能量与 GTH 总能量直接相减。',
    'Every generated KIND uses DZVP-ALL-PADE and POTENTIAL ALL. Use the original CP2K 9.1 data files. Start with isolated water and check grid and basis convergence. Do not directly subtract all-electron and GTH total energies.'));
  const sccsBox=tuningBlock('SCCS 隐式溶剂','SCCS implicit solvent',[
    tune(toggle('sccs','启用 SCCS 水介电参考'),'Enable the SCCS water-dielectric reference',
      '介电连续体不会在结构中加入水分子。把边界和任务改到适用范围后才能启用。',
      'The dielectric continuum adds no water molecules. The boundary and task must already be compatible.'),
    tune(numeric('sccsPermittivity','相对介电常数','any',1,100),'Relative permittivity',
      '水参考 78.36；1 是不产生同等介电响应的对照。只改变介电常数不等于已验证另一种溶剂。',
      'Water reference: 78.36. Use 1 as a dielectric-response control. Changing it alone does not validate another solvent.')
  ],'CP2K 9.1 · PBE/GPW，三维周期中性闭壳层 Γ 能量单点，对角化无展宽。固定 Andreussi / FFT 空腔，不消除周期镜像影响。',
    'CP2K 9.1 · PBE/GPW, 3D-periodic neutral closed-shell Γ energy single point, diagonalization without smearing. Fixed Andreussi/FFT cavity; periodic-image effects remain.');
  sccsBox.append(translated(create('p','cp2k-builder-subtle'),
    '9.1 周期水复现起点：CUTOFF / REL_CUTOFF 240 / 40 Ry；在电子结构把混合方案选 DIRECT_P_MIXING、ALPHA 0.2，电子 EPS_SCF 1e-3。仅为演示溶剂响应；为生产结果单独收敛。',
    'CP2K 9.1 periodic-water reproduction: CUTOFF / REL_CUTOFF 240 / 40 Ry; select DIRECT_P_MIXING with ALPHA 0.2 and electronic EPS_SCF 1e-3. This illustrates solvent response, not production convergence.'));
  sccsBox.dataset.cp2kSccs='';
  sccsBox.open=Boolean(opts.sccs || opts.reviewSccs);
  const slabBox=tuningBlock('非对称薄膜偶极修正','Asymmetric slab dipole correction',[
    tune(toggle('slabDipole','启用薄膜偶极修正'),'Enable slab dipole correction',
      '不会创建薄膜、改周期或在最长方向自动施加校正。','Does not create a slab, change boundaries, or guess from the largest dimension.'),
    tune(choice('slabAxis','真空法向（SURF_DIP_DIR）',items(['X','Y','Z'])),'Vacuum normal (SURF_DIP_DIR)',
      '选实际表面法向。至少 6 Å 且占轴长三分之一的几何间隙只是筛查，不是收敛条件。',
      'Select the actual surface normal. A geometric gap of at least 6 Å and one-third of that axis is only a screen, not a convergence condition.'),
    tune(toggle('slabConfirm','确认所选轴为非对称薄膜的真空法向'),'I confirm this is the asymmetric slab vacuum normal',
      '只用于三维周期重复薄膜；真正的二维开边界是不同模型。','For a 3D-periodic repeated slab, not a 2D open-boundary model.')
  ],'CP2K 9.1 · 三维周期正交 PBE/GPW、中性闭壳层 Γ 对角化单点。用固定几何对比修正前后，并单独验证真空厚度。',
    'CP2K 9.1 · 3D-periodic orthogonal neutral closed-shell PBE/GPW Γ diagonalization single point. Compare the same geometry with and without correction, and converge the vacuum thickness independently.');
  slabBox.dataset.cp2kSlabDipole='';
  slabBox.open=Boolean(opts.slabDipole || opts.reviewSlabDipole);
  const tdBox=tuningBlock('分子 TDDFPT 激发','Molecular TDDFPT excitations',[
    tune(toggle('tddfpt','启用闭壳层单重激发'),'Enable closed-shell singlet excitations',
      '原生 ENERGY 响应在基态求解后执行。不会运行电子光谱或优化激发态。',
      'Native ENERGY response follows the ground-state calculation. Does not run a calculation or optimize an excited state.'),
    tune(numeric('tddfptStates','低能激发根数（NSTATES）','1',1,6),'Low-energy roots (NSTATES)',
      '用 3 个根起步。根数不是 ADDED_MOS；基组选不对或响应不收敛就没有可靠谱。',
      'Start with three roots. Roots are not ADDED_MOS; an insufficient basis or unconverged response does not yield a reliable spectrum.')
  ],'CP2K 9.1 · H/C/N/O 标准基组、PBE 基态与 PBE 响应，孤立中性闭壳层 Γ、NONE / MT、对角化 ENERGY。先查空态空间和收敛；不会改 SCF 的 ADDED_MOS。',
    'CP2K 9.1 · Standard H/C/N/O basis, PBE ground state and PBE response, isolated neutral closed-shell Γ, NONE / MT, ENERGY diagonalization. Check the virtual-response space and convergence; SCF ADDED_MOS is not rewritten.');
  tdBox.dataset.cp2kTddfpt='';
  tdBox.open=Boolean(opts.tddfpt || opts.reviewTddfpt);
  electronic.append(grid(choice('functional','交换关联泛函',[
    ['PBE','PBE'],['BLYP','BLYP'],['PADE','LDA · PADE'],['PBE0','PBE0'],['HSE06','HSE06']]),
    method('solver','SCF 方法',[
      ['diagonalization','对角化 · k 点或展宽','Diagonalization'],
      ['ot','OT · Γ 点有带隙体系','OT · gapped systems at Γ']]),
    numeric('cutoff','CUTOFF（Ry）'),numeric('relativeCutoff','REL_CUTOFF（Ry）'),numeric('epsScf','EPS_SCF'),
    numeric('maxScf','MAX_SCF','1',1),numeric('charge','总电荷','1',-100000),numeric('multiplicity','自旋多重度','1',1)),
    parameterGuide(['cutoff','relativeCutoff','epsScf','maxScf','kpoints','electronicTemperature']),
    adviceBlock,kmesh,kindSection,hybridBlock,gridTuning,otTuning,mixTuning,outerTuning,
    smearingBlock,dispersionTuning,gapwBox,sccsBox,slabBox,tdBox);
  const optFields=grid(
    tune(method('optimizer','优化器',[
      ['BFGS','BFGS · 常规优化','BFGS · general'],
      ['LBFGS','LBFGS · 节省内存','LBFGS · low memory'],
      ['CG','CG · 共轭梯度','CG · conjugate gradient']]),'Optimizer',
      '仅控制几何最小化或直接变胞优化的当前算法。','Select the algorithm for geometry minimization or direct cell optimization.'),
    tune(numeric('bfgsTrustRadius','BFGS 信赖半径（Å）','any',.0001,10),'BFGS trust radius (Å)',
      'TRUST_RADIUS：留空用 0.25 Å。步长振荡可试 0.10–0.15 Å，复核能量和力。',
      'TRUST_RADIUS: blank uses 0.25 Å. If steps oscillate, try 0.10–0.15 Å and review energies and forces.'),
    tune(numeric('lbfgsHistory','L-BFGS 历史长度','1',1,1000),'L-BFGS history length',
      'MAX_H_RANK：留空用 5。可用 5 与 8 试算，比较迭代数、内存和最终力。',
      'MAX_H_RANK: blank uses 5. Try 5 and 8; compare iterations, memory and final forces.'),
    numeric('iterations','最多优化步','1',1),numeric('maxForce','最大梯度阈值'),numeric('rmsForce','RMS 梯度阈值'),
    numeric('maxDr','最大位移阈值'),numeric('rmsDr','RMS 位移阈值'));
  const dimerBox=tuningBlock('Dimer 过渡态搜索','Dimer transition-state search',[
    tune(toggle('dimer','在 GEO_OPT 启用 Dimer'),'Enable Dimer in GEO_OPT',
      '请先选择 CG。内部旋转同样用 CG。起始几何应靠近候选鞍点。',
      'Choose CG for geometry optimization. Rotation also uses CG. Start near a candidate saddle point.'),
    tune(numeric('dimerDr','Dimer 间距（Å）','any',.00001,.2),'Dimer separation (Å)',
      '从原生 0.01 Å 起测，按力噪声验证。','Start at the native 0.01 Å and cross-check against force noise.'),
    tune(param('dimerVector','初始笛卡尔方向（每原子三个分量）',{multiline:true,rows:3,maxLength:24000}),
      'Initial Cartesian direction (three components per atom)',
      '按预览坐标原子顺序，换行或分号分组。输入来自候选反应坐标或频率模；导出归一化，不能只整体平移。',
      'Use the preview atom order, separated by newlines or semicolons. Supply an approximate reaction coordinate or normal mode; the exported direction is normalized and cannot be just translation.')
  ],'CP2K 9.1 · 仅孤立中性闭壳层 Γ PBE/GPW、NONE / MT、CG，不能与冻结/集体约束或续跑混用。收敛后做独立振动验证：期望一个相关虚频，并检查位移指向反应。',
    'CP2K 9.1 · Isolated neutral closed-shell Γ PBE/GPW, NONE / MT and CG only. No frozen/collective constraints or restarts. Verify a converged candidate with one relevant imaginary mode and displacement along the intended reaction.');
  dimerBox.dataset.cp2kDimer='';
  dimerBox.open=Boolean(opts.dimer || opts.reviewDimer);
  const bsseBox=tuningBlock('两片段 BSSE 反平衡校正','Two-fragment BSSE counterpoise',[
    tune(param('bsseA','片段 A 原子编号',{type:'text',maxLength:24000}),'Fragment A atom indices',
      '按 COORD 行顺序从 1 数，用空格或逗号分隔。','Use one-based COORD row order, separated by spaces or commas.'),
    tune(param('bsseB','片段 B 原子编号',{type:'text',maxLength:24000}),'Fragment B atom indices',
      '与 A 无交集，合计覆盖全部原子。','Together with A, covers all atoms without overlap.'),
    tune(toggle('bsseNeutral','确认两个片段均为中性闭壳层'),'Confirm both fragments are neutral and closed shell',
      '核 GTH 价电子奇偶，不识别真实电荷、自旋或化学键。','Checks GTH electron parity without inferring charges, spins or bonds.')
  ],'CP2K 9.1 · 任务选择 BSSE。孤立 PBE/GPW 的两个中性单重片段，已有 Γ 对角化；生成五组参考，不修改原子顺序或添加真实鬼原子。',
    'CP2K 9.1 · Select BSSE. Two isolated neutral singlet fragments, PBE/GPW and existing Γ diagonalization. Generates five reference calculations and does not insert ghost atoms in the structure.');
  bsseBox.dataset.cp2kBsse='';
  bsseBox.open=Boolean(opts.run==='BSSE' || opts.reviewBsse);
  const mdFields=grid(method('ensemble','系综',[
    ['NVE','NVE · 定能量','NVE · fixed E'],['NVT','NVT · 定温定容','NVT · fixed T, V'],
    ['NPT_I','NPT · 各向同性','NPT · isotropic'],['NPT_F','NPT · 柔性晶胞','NPT · flexible']]),
    numeric('steps','MD 步数','1',1),numeric('timestep','时间步长（fs）'),numeric('temperature','温度（K）'),
    tune(choice('initialVelocity','初速度',[['default','默认'],['frame','当前帧']]),'Initial velocities',
      '默认按 CP2K 或重启设置初始化。选当前帧时，按坐标行序写入原子单位的笛卡尔速度，不去除质心运动。',
      'Default uses CP2K or restart settings. Current frame writes Cartesian velocities in atomic units in coordinate order, retaining center-of-mass motion.'),
    tune(numeric('velocityPotim','源 POTIM（fs）'),'Source POTIM (fs)',
      '仅用于把原始 Direct 速度换算为笛卡尔速度。','Use the original time step to convert Direct velocities to Cartesian values.'),
    tune(choice('thermostatType','NVT 恒温器',[['CSVR','CSVR'],['NOSE','Nosé–Hoover']]),'NVT thermostat',
      'CSVR 随机重标速度；NOSE 使用确定性的热浴链。','CSVR uses stochastic rescaling; NOSE uses a deterministic chain.'),
    numeric('thermostatTime','恒温时间（fs）','any',.001,1000000),numeric('barostatTime','恒压时间（fs）'));
  const noseTuning=tuningBlock('Nosé–Hoover 热浴链','Nosé–Hoover chain',[
    tune(numeric('noseLength','热浴链长','1',1,100),'Chain length',
      'LENGTH：链中的恒温器数。先试 3，再比较 5。','LENGTH: number of thermostats in a chain. Compare 3 and 5.'),
    tune(numeric('noseMts','热浴子步','1',1,100),'Bath substeps',
      'MTS：每步中热浴链的多重时间步数，不改变 MD 步长。','MTS: thermostat substeps, not a change in the MD time step.'),
    tune(numeric('noseTime','热浴时间常数（fs）','any',.001,1000000),'Bath time constant (fs)',
      'TIMECON：链耦合时间，默认 1000 fs。检查温度分布和守恒量。','TIMECON: chain response time; default 1000 fs. Check temperature statistics and the conserved quantity.')
  ],'仅新建 NVT 热浴。不可直接继承 CSVR 或已有热浴链状态。','New NVT baths only. Do not import a CSVR state or a previous chain state.');
  noseTuning.open=true;
  const pressure=numeric('pressure','外压（bar）','any',-100000000);
  mdFields.classList.add('cp2k-common-md');
  const runLength=create('p','cp2k-builder-subtle cp2k-duration'),velocityNote=create('p','cp2k-builder-subtle');
  runLength.translate=velocityNote.translate=false;
  velocityNote.dataset.cp2kInitial='';
  function describeInitial(result) {
    const initial=result?.initialVelocity;
    velocityNote.hidden=opts.run!=='MD';
    const source=initial?.unit==='direct/step' ? 'Direct / '+initial.potim+' fs' : initial?.unit;
    velocityNote.textContent=initial ? initial.count+tr(' 个位点',' sites')+' · '+source+' → bohr/au_t · '+
      tr('最大速率 ','Max speed ')+Number(initial.maximum.toPrecision(6))+tr(' a.u.。不按温度重设，请核对质心漂移。',
        ' a.u. No temperature rescaling at input. Check center-of-mass drift.') :
      opts.initialVelocity==='frame' ? tr('请检查当前帧的速度和启动方式。','Check frame velocities and start mode.') :
      opts.restartFile && opts.restartVelocities ? tr('初速度取自所选重启文件。','Initial velocities come from the selected restart file.') :
      frame.atoms.some(a=>a.velocity!=null || a.cp2kVelocity!=null) ?
        tr('当前帧含速度。默认由 CP2K 初始化，不写入帧速度。','Velocities detected. By default CP2K initializes the run without frame velocities.') :
        tr('由 CP2K 初始化。当前帧没有逐原子速度。','CP2K initializes the run. The frame has no per-atom velocities.');
  }
  function describeMotion(){
    const options=controls.initialVelocity.node.options;
    options[0].textContent=tr('默认','Default');
    options[1].textContent=tr('当前帧','Current frame');
    controls.velocityPotim.wrapper.hidden=opts.initialVelocity!=='frame' || frame.velocityUnit!=='direct/step';
    const duration=Number(opts.steps)*Number(opts.timestep)/1000;
    runLength.hidden=opts.run!=='MD'||!Number.isInteger(+opts.steps)||+opts.steps<=0||+opts.timestep<=0||!Number.isFinite(duration);
    if(!runLength.hidden) runLength.textContent=tr('计划时长 ','Planned duration ')+
      Number(duration.toPrecision(8))+' ps · '+opts.steps+' × '+opts.timestep+' fs';
  }
  const cellFields=grid(choice('cellConstraint','约束晶胞分量',['NONE','X','Y','Z','XY','XZ','YZ'].map(axis=>[axis,axis])),
    toggle('keepAngles','保持晶胞夹角'),numeric('pressureTolerance','压力容差（bar）','any',0.000001));
  const cellOpt=settingsGroups.group('cell',['晶胞约束与压力容差','Cell constraints and pressure tolerance'],
    ()=>[opts.cellConstraint!=='NONE' && opts.cellConstraint,opts.keepAngles && tr('固定夹角','Fixed angles'),
      +opts.pressureTolerance>0 && opts.pressureTolerance+' bar'].filter(Boolean).join(' · '),cellFields);
  const optGuide=parameterGuide(['maxForce','rmsForce','maxDr','rmsDr']);
  const mdGuide=parameterGuide(['timestep','steps','temperature','thermostatTime','pressure','barostatTime']);
  const staticHint=create('p','cp2k-builder-subtle','单点任务的参数在「体系」和「电子结构」中设置。');
  const vibration=grid(
    tune(numeric('vibrationDx','有限差分步长（bohr）'),'Finite-difference step (bohr)',
      '源文件中等价的长度单位会转换到 bohr。','Equivalent source length units are converted to bohr.'),
    tune(toggle('vibrationIr','无周期分子 IR 强度'),'IR intensities for isolated molecules',
      '新输入同时开启 INTENSITIES 与无周期 MOMENTS。','New input enables both INTENSITIES and nonperiodic MOMENTS.'));
  const constraintType=select([['DISTANCE','距离'],['ANGLE','键角'],['TORSION','二面角']]);
  const constraintTarget=Object.assign(create('input'),{type:'number',step:'any'});
  const constraintSpring=Object.assign(create('input'),{type:'number',min:0,step:'any',placeholder:'空白为刚性约束'});
  constraintSpring.title='K 使用 CP2K 内部单位，势能为 K × (X − TARGET)²。距离按 bohr，角度按 rad。';
  const constraintStatus=create('p','cp2k-builder-subtle','按定义顺序在右侧三维图中点选原子。');
  const constraintList=create('ul','cp2k-builder-warnings');
  const addConstraint=button('添加约束',()=>{
    try {
      const item={type:constraintType.value,indices:picked.slice(),target:constraintTarget.value,spring:constraintSpring.value};
      cp2kCollectiveText(validResult?.frame ?? frame,[item]);
      opts.collective.push(item);renderConstraints();chooseAtoms('constraint');compute();
    } catch(error) {constraintStatus.textContent=error.message;}
  });
  constraintType.addEventListener('change',()=>chooseAtoms('constraint'));
  const fragments=button('导出约束片段 ZIP',()=>{
    const {definitions,constraints}=cp2kCollectiveText(validResult?.frame ?? frame,opts.collective);
    void archive(opts.project+'-constraints.zip',[
      {name:'colvar.inc',text:definitions.join('\n')+'\n'},{name:'collective.inc',text:constraints.join('\n')+'\n'},
      {name:'README.txt',text:'colvar.inc → FORCE_EVAL/SUBSYS\ncollective.inc → MOTION/CONSTRAINT\nCOLVAR 编号以本组定义从 1 开始。如原文件已有 COLVAR，请相应调整编号。\n'}]);
  });
  const constraintsBlock=block('约束',
    grid(label('约束类型',constraintType),label('目标值（Å / °）',constraintTarget),label('谐和常数 K',constraintSpring)),
    grid(button('从图上依次点选',()=>chooseAtoms('constraint')),addConstraint,fragments),constraintStatus,constraintList);
  constraintsBlock.dataset.cp2kConstraints='';
  constraintType.dataset.cp2kConstraintType='';
  constraintStatus.setAttribute('role','status');
  const restartSummary=create('ul','cp2k-builder-warnings');
  const restartStatus=create('p','cp2k-builder-subtle');
  restartStatus.setAttribute('role','status');
  const restartPicker=Object.assign(create('input'),{type:'file',accept:'.restart,.inp'});
  restartPicker.hidden=true;
  restartPicker.addEventListener('change',async()=>{
    const file=restartPicker.files?.[0];
    restartPicker.value='';
    if (!file) return;
    try {
      if (file.size>8_000_000) throw Error('重启文件超过可预览大小。');
      const model=readCp2kInput(await file.text());
      if (disposed) return;
      useRestartInfo(cp2kRestartInfo(file.name,model));
      restartStatus.textContent='已核对重启文件 '+file.name;
    } catch(error) {if (!disposed) restartStatus.textContent=error.message;}
  });
  const checkRestart=button('读取服务器重启文件',async()=>{
    const path=opts.restartFile.trim();
    if (!path || !readRestart) return;
    checkRestart.disabled=true;
    try {
      const model=await readRestart(path);
      if (disposed || path!==opts.restartFile.trim()) return;
      useRestartInfo(cp2kRestartInfo(path,model));
      restartStatus.textContent='已核对重启文件 '+path;
    } catch(error) {if (!disposed && path===opts.restartFile.trim()) restartStatus.textContent=error.message;}
    finally {if (!disposed) checkRestart.disabled=false;}
  });
  const restartBlock=block('重启设置',
    choice('restartMode','启动方式',[['fresh','用当前结构开新计算'],['continue','继续原 MD'],['manual','手动选择继承项']]),
    grid(param('restartFile','结构 .restart 路径',{type:'text',maxLength:1024}),param('wavefunction','波函数 .wfn 路径',{type:'text',maxLength:1024})),
    restartPicker,grid(button('读取本机重启文件',()=>restartPicker.click()),...(readRestart ? [checkRestart] : [])),restartStatus,
    grid(toggle('restartPositions','继承坐标'),toggle('restartCell','继承晶胞'),toggle('restartVelocities','继承速度'),
      toggle('restartCounters','继承计步'),toggle('restartThermostat','继承恒温器状态'),toggle('restartBarostat','继承恒压器状态')),
    restartSummary);
  restartBlock.open=Boolean(next?.restart || opts.restartMode!=='fresh' || opts.wavefunction);
  electrostatics.after(restartBlock);
  const optDetails=grid(controls.bfgsTrustRadius.wrapper,controls.lbfgsHistory.wrapper,
    controls.rmsForce.wrapper,controls.maxDr.wrapper,controls.rmsDr.wrapper);
  const optTuning=settingsGroups.group('optimization',['优化细节','Optimization settings'],()=>opts.optimizer,optDetails);
  const bathFields=grid(controls.thermostatType.wrapper,controls.thermostatTime.wrapper,controls.barostatTime.wrapper);
  let stageBath=false;
  const mdTuning=settingsGroups.group('bath',
    ()=>stageBath ? tr('后续 NVT 共用恒温器','Thermostat for later NVT stages') :
      opts.ensemble==='NVT'?tr('恒温器','Thermostat'):tr('温压控制','Thermostat and barostat'),
    ()=>{
      const time=noseTuning.hidden?opts.thermostatTime:opts.noseTime;
      return [noseTuning.hidden?'CSVR':'Nosé–Hoover',+time>0 && time+' fs',
        !controls.barostatTime.wrapper.hidden && +opts.barostatTime>0 && opts.barostatTime+' fs'].filter(Boolean).join(' · ');
    },bathFields,noseTuning);
  function syncBath() {
    const nvt=opts.ensemble==='NVT' || opts.ensemble==='NVE' && stageBath;
    bathFields.hidden=opts.run!=='MD' || opts.ensemble==='NVE' && !stageBath;
    controls.thermostatType.wrapper.hidden=!nvt;
    noseTuning.hidden=!nvt || bathFields.hidden || opts.thermostatType!=='NOSE';
    controls.thermostatTime.wrapper.hidden=bathFields.hidden || !noseTuning.hidden;
  }
  motion.append(staticHint,mdFields,optFields,runLength,velocityNote,cellOpt,vibration,bsseBox,mdTuning,optTuning,
    constraintsBlock,dimerBox,mdGuide,optGuide);
  const cadenceFields=new Map();
  const outputNames={TRAJECTORY:'Positions',VELOCITIES:'Velocities',ENERGY:'Thermodynamics',CELL:'Cell vectors',
    FORCES:'Forces',STRESS:'Stress tensor',RESTART:'Latest restart',RESTART_HISTORY:'Restart history'};
  const formatField=choice('trajectoryFormat','位置轨迹格式',[
    ['inherit','继承 / 默认 XMOL'],['XMOL','XMOL (XYZ)'],['PDB','PDB']]);
  controls.trajectoryFormat.node.dataset.cp2kFormat='';
  const cadenceGuide=create('p','cp2k-builder-subtle');
  cadenceGuide.translate=false;
  const outputs=grid(...cp2kMotionPrintKeys.map(([flag,key,labelText])=>{
    const input=Object.assign(create('input'),{type:'number',min:1,max:10000000,step:1,value:opts.printIntervals[flag] ?? ''});
    input.dataset.cp2kInterval=key;
    input.addEventListener('input',()=>{
      // Empty intentionally inherits; incomplete numeric edits must not silently do so.
      opts.printIntervals[flag]=input.validity.badInput ? NaN : input.value;
      recompute();
    });
    const field=label(labelText+'间隔（步）',input,'stride');
    const enable=toggle(flag,flag==='printForce' ? '原子力' : flag==='printStress' ? '应力张量' : labelText);
    controls[flag].node.dataset.cp2kOutput=key;
    const row=grid(enable,field,...(flag==='printTraj' ? [formatField] : []));
    row.classList.add('cp2k-output-row');
    cadenceFields.set(flag,{field,input,row});
    return row;
  }));
  outputs.className='cp2k-output-rows';
  formatField.translate=false;
  const outputHints=new Map();
  for (const id of ['trajectoryFormat','printVelocity']) {
    const {meaning}=cp2kLessons.find(item=>item.id===id);
    const {node,wrapper}=controls[id];
    const show=()=>{helpPanel.textContent=tr(meaning.zh,meaning.en);};
    outputHints.set(node,meaning);
    node.addEventListener('focus',show);
    wrapper.addEventListener('pointerenter',show);
  }
  function translateOutputs() {
    for (const [node,hint] of outputHints) {
      node.title=tr(hint.zh,hint.en);
      if (helpPanel.textContent===hint.zh || helpPanel.textContent===hint.en) helpPanel.textContent=node.title;
    }
    formatField.firstElementChild.textContent=tr('位置轨迹格式','Position format');
    controls.trajectoryFormat.node.options[0].textContent=tr('继承 / 默认 XMOL','Inherit / default XMOL');
    cadenceGuide.textContent=tr('留空沿用全局间隔。速度输出不改变重启读取设置。',
      'Blank uses the global interval. Velocity output leaves restart reads unchanged.');
    for (const [flag,key,labelText] of cp2kMotionPrintKeys) {
      const title=flag==='printForce' ? '原子力' : flag==='printStress' ? '应力张量' : labelText;
      controls[flag].wrapper.firstElementChild.translate=false;
      cadenceFields.get(flag).field.firstElementChild.translate=false;
      controls[flag].wrapper.firstElementChild.textContent=flag==='printForce' && opts.run==='ENERGY_FORCE' ?
        tr('输出原子力表','Print atomic forces') : tr(title,outputNames[key]);
      cadenceFields.get(flag).field.firstElementChild.textContent=tr(labelText+'间隔（步）',outputNames[key]+' interval (steps)');
    }
  }
  translateOutputs();
  const separateMain=grid(create('p','cp2k-builder-subtle','原文件分别设置了主日志与轨迹的输出。'),
    ...(opts.mainForce==null ? [] : [toggle('mainForce','主日志原子力')]),
    ...(opts.mainStress==null ? [] : [toggle('mainStress','主日志应力张量')]));
  const bandPath=Object.assign(create('textarea'),{rows:5,maxLength:6000,spellcheck:false,value:opts.bandPath ?? ''});
  const bandField=label('能带路径（标签和三个倒格分数坐标）',bandPath,'bandPath');
  bandPath.addEventListener('input',()=>{opts.bandPath=bandPath.value;recompute();});
  const electronicOutputs=block('电子输出',grid(toggle('mulliken','Mulliken 布居'),
    toggle('hirshfeld','Hirshfeld 布居'),toggle('pdos','投影态密度 PDOS'),toggle('cube','电子密度 CUBE'),
    toggle('espCube','静电势 CUBE'),numeric('cubeStride','CUBE 网格间隔','1',1,64),toggle('band','能带路径'),
    numeric('bandPoints','每段能带点数','1',2,1000),numeric('bandMos','能带额外空轨道数','1',0,10000)),
    bandField);
  electronicOutputs.open=Boolean(opts.band || opts.pdos || opts.cube || opts.espCube);
  const realSpace=block('实空间分析 CUBE');
  realSpace.dataset.cp2kRealSpace='';
  realSpace.classList.add('cp2k-tuning');
  const realSpaceTitle=translated(realSpace.firstElementChild,'实空间分析 CUBE','Real-space analysis CUBEs');
  guide.bindCompatibilityTip(realSpaceTitle,()=>tr(
    'CP2K 9.1 · Quickstep/GPW；Γ 点单点，无展宽。不需要额外插件。',
    'CP2K 9.1 · Quickstep/GPW; Γ-point single point without smearing. No extra plugin.'),{signal:controller.signal});
  const realSpaceIntro=translated(create('p','cp2k-builder-subtle'),
    '独立选择前线轨道或电子局域函数。只有 CP2K 实际运行后才会写出 CUBE；导出不会运行 CP2K 或将 CUBE 打入 ZIP。',
    'Choose frontier orbitals or the electron localization function independently. CP2K writes CUBEs only after it runs; exporting neither runs CP2K nor includes them in the ZIP.');
  const dormantCubes=translated(create('p','cp2k-builder-subtle'),
    '这些参数只用于单点计算。当前任务不写入 CUBE 指令，返回单点计算可继续编辑。',
    'These CUBE settings apply only to single points. Return to Single point to resume the draft.');
  const moToggle=tune(toggle('moCubes','CP2K 前线轨道 CUBE'),'CP2K Frontier Orbital CUBEs',
    'CP2K 9.1：Γ 点、无展宽、对角化单点。输出带符号的轨道振幅，不是密度。',
    'CP2K 9.1: Γ-point diagonalization without smearing, single point. The CUBE stores signed orbital amplitudes, not density.');
  const elfToggle=tune(toggle('elfCube','CP2K 电子局域函数 CUBE'),'CP2K Electron Localization Function CUBE',
    'CP2K 9.1：GPW Γ 点无展宽单点，可用对角化或 OT。输出无量纲 0–1 局域化场。',
    'CP2K 9.1: GPW Γ-point single point without smearing, using diagonalization or OT. Writes a dimensionless localization field from 0 to 1.');
  const makeStride=prefix=>['X','Y','Z'].map(axis=>tune(numeric(prefix+'Stride'+axis,'网格步长 '+axis,'1',1,64),
    'Grid stride '+axis,'每 N 个网格点采样一次。先用 2，再用 1 检查细节；不是 Å，也不重算 SCF 网格。',
    'Keep every Nth grid point. Start at 2 and confirm details at 1. Not a length; it does not change the SCF grid.'));
  const moFields=grid(
    tune(numeric('moHomo','最高占据轨道数（NHOMO）','1',0,200),'Highest occupied orbitals (NHOMO)',
      'CP2K 原生默认 1；0 不写占据轨道。孤立水分子可先试 1。',
      'Native default: 1. Zero suppresses occupied cubes. For an isolated water molecule start with 1.'),
    tune(numeric('moLumo','最低未占据轨道数（NLUMO）','1',0,200),'Lowest unoccupied orbitals (NLUMO)',
      'CP2K 原生默认 0。本表单启用时预填 1；须有足够基组自由度，不能保证请求个数全部写出。',
      'Native default: 0. This form starts at 1; enough basis functions must be available for the requested virtual orbitals.'),
    tune(numeric('moAddedMos','SCF 额外空轨道数（可选）','1',0,10000),'SCF extra virtual orbitals (optional)',
      '留空使用 CP2K 9.1 默认 0，由后处理求空轨道。若设置非零 ADDED_MOS，至少等于 NLUMO；仍须核对实际基组容量。',
      'Blank uses CP2K 9.1 default 0, with virtuals solved in post-processing. A nonzero ADDED_MOS must cover NLUMO; still check the actual basis size.'),
    ...makeStride('mo'));
  const elfFields=grid(...makeStride('elf'),
    tune(numeric('elfDensityCutoff','低密度截断','any',0,1),'Low-density cutoff',
      'DENSITY_CUTOFF 默认 1e-10；低密度区域需谨慎判读。对小分子可先比较 1e-10 和 1e-8，不要用截断调出预期等值面。',
      'DENSITY_CUTOFF defaults to 1e-10. Interpret dilute regions cautiously. For a small molecule, compare 1e-10 and 1e-8; do not tune the cutoff just to obtain an expected isosurface.'));
  realSpace.append(realSpaceIntro,dormantCubes,grid(moToggle),moFields,grid(elfToggle),elfFields);
  const momentOutput=block('孤立分子电多极矩'), moldenOutput=block('电子波函数 Molden');
  momentOutput.dataset.cp2kPrintsMultipoles='';
  moldenOutput.dataset.cp2kPrintsMoMolden='';
  for (const [box,zh,en] of [[momentOutput,'孤立分子电多极矩','Isolated molecular electric multipoles'],
    [moldenOutput,'电子波函数 Molden','Electronic wavefunction (Molden)']]) {
    box.classList.add('cp2k-tuning');
    const title=translated(box.firstElementChild,zh,en);
    guide.bindCompatibilityTip(title,()=>tr(
      'CP2K 9.1 · Quickstep/GPW，孤立（NONE / MT）中性闭壳层 Γ 点无展宽单点，无额外插件。',
      'CP2K 9.1 · Quickstep/GPW, isolated (NONE / MT), neutral closed-shell Γ-point single point without smearing; no extra plugin.'),{signal:controller.signal});
  }
  const momentToggle=tune(toggle('multipoles','在主日志写入分子电多极矩'),'Print molecular electric multipoles in the main log',
    '这不是振动红外输出；打开后只在实际单点运行写入主日志。',
    'Separate from vibrational IR; writes to the main log only when an actual single point is run.');
  const momentFields=grid(
    tune(choice('momentOrder','最高多极阶数（MAX_MOMENT）',[['1','1 · DIP'],['2','2 · DIP + Q']]),'Highest moment (MAX_MOMENT)',
      '选 1 仅偶极，选 2 另输出四极；偶极单位 Debye，四极单位 Debye·Å。',
      '1 writes the dipole; 2 also writes the quadrupole. Units are Debye and Debye·Å, respectively.'),
    tune(choice('momentReference','参考点（REFERENCE）',[['ZERO','ZERO'],['COM','COM']]),'Reference point (REFERENCE)',
      'ZERO 为实际导出坐标原点，COM 为质心。中性体系偶极不随平移改变；若有非零偶极，四极可随参考点改变。',
      'ZERO is the exported coordinate origin; COM is the center of mass. A neutral dipole is origin independent, but the quadrupole can change with the origin when the dipole is nonzero.'));
  const momentState=translated(create('p','cp2k-builder-subtle'),
    '仅用于孤立中性闭壳层 Γ 点无展宽单点，泊松求解用 MT。更换任务时暂存值不会写入其他任务。',
    'Requires an isolated, neutral, closed-shell Γ-point single point without smearing and the MT Poisson solver. Draft settings do not leak into other tasks.');
  momentOutput.append(momentState,grid(momentToggle),momentFields,translated(create('p','cp2k-builder-subtle'),
    '起点：用中性水分子试 1 和 COM，再对同一结构与参考点比较。不给带电体系套用此预设；日志参考坐标以 bohr 打印。',
    'Start with 1 and COM for neutral water, then compare the same geometry and reference. Not for charged systems; the log reports the reference coordinates in bohr.'));
  const moldenToggle=tune(toggle('moMolden','请求电子波函数 .molden'),'Request electronic .molden wavefunction',
    '现有对角化 Γ 单点且无额外空轨道；不会开启 ADDED_MOS，不等同振动 MOLDEN_VIB。',
    'Requires existing Γ-point diagonalization without extra virtual orbitals; does not enable ADDED_MOS and is not vibrational MOLDEN_VIB.');
  const moldenFields=grid(tune(numeric('moldenDigits','Molden 有效数字（NDIGITS）','1',3,12),'Molden significant digits (NDIGITS)',
    '9.1 默认 3 适合浏览，预设 9 便于后续数值分析；该参数影响写出精度，不改 SCF 精度。',
    'CP2K 9.1 defaults to 3 for visualization; start with 9 for downstream numerical checks. This affects output precision, not SCF accuracy.'));
  const moldenState=translated(create('p','cp2k-builder-subtle'),
    '仅孤立中性闭壳层 Γ 点无展宽、已有对角化且无额外空带。实际运行后写出占据轨道文件；不运行 CP2K，不打入 ZIP。',
    'For isolated neutral closed-shell Γ-point diagonalization without smearing or extra virtual orbitals. CP2K writes occupied-orbital data only after a run; this export neither runs CP2K nor includes it in the ZIP.');
  moldenOutput.append(moldenState,grid(moldenToggle),moldenFields,translated(create('p','cp2k-builder-subtle'),
    'CP2K 9.1 的 Molden 不携带周期晶胞或赝势有效核电荷；[Cell] 只适用于此预设以外的周期工作流；赝势分析另核对 [Nval]。本软件不添加或改写，也不保证 VMD 等任意查看器兼容。',
    'CP2K 9.1 Molden does not carry periodic cell or pseudopotential effective nuclear charge data; [Cell] concerns periodic workflows outside this preset; verify [Nval] separately for pseudopotential analysis. Workbench never adds or rewrites them and does not promise VMD or every viewer will read them.'));
  momentOutput.open=Boolean(opts.multipoles || opts.reviewMultipoles);
  moldenOutput.open=Boolean(opts.moMolden || opts.reviewMolden);
  const ldosBox=tuningBlock('按原子分组的局域态密度','Local DOS by atom group',[
    tune(toggle('ldos','输出分组 PDOS'),'Project DOS onto atom groups',
      '同时输出各 KIND 的投影。','Also writes the per-KIND projections.'),
    tune(choice('ldosSyntax','PDOS 输出语法',[['9.1','CP2K 9.1 · PRINT/PDOS'],['2026.2','CP2K 2026.2 · PRINT/DOS']]),
      'PDOS syntax','按运行版本选择。普通和分组投影共用此项。2026.2 还写出总 DOS。选 1 × 1 × 1 生成 Γ 点输入，省略 KPOINTS。',
      'Match the target CP2K version. Both per-kind and grouped projections use this setting. The 2026.2 form also writes total DOS. A 1 × 1 × 1 grid omits KPOINTS for a Γ-only run.'),
    tune(param('ldosGroups','原子编号，每行一组',{multiline:true,rows:3,maxLength:24000,placeholder:'1\n2 3'}),
      'Atom indices, one group per line','编号从 1 开始，按 COORD 顺序。组内用空格分隔，水分子 O H H 可分为 1 和 2 3。',
      'One-based COORD order. Separate indices with spaces. For O H H use 1 on the first line and 2 3 on the next.'),
    tune(toggle('ldosComponents','分辨角动量分量'),'Resolve angular components',
      '例如分别查看各 p 分量。关闭时按角动量求和。','Inspect individual p components. Leave off for sums within each angular momentum.')
  ],'CP2K 9.1 / 2026.2 · 中性闭壳层 Γ 点 PBE/GPW 对角化单点。分组可重叠，比较总权重时应选互不重叠的完整分组。',
    'CP2K 9.1 / 2026.2 · Neutral closed-shell PBE/GPW single point at Γ with diagonalization. Use disjoint groups covering every atom when comparing total weights.');
  ldosBox.dataset.cp2kLdos='';
  ldosBox.open=Boolean(opts.ldos || opts.reviewLdos);
  let ldReviewClose, lastAdded, selectionNotice;
  const ldChoice=create('div','vout-actions');
  const ldSummary=create('p','cp2k-builder-subtle');
  ldSummary.dataset.cp2kLdosGroups='';
  ldSummary.setAttribute('role','status');ldSummary.translate=false;
  const ldAdd=translated(button('',()=>{
    if (busy || disposed || !opts.ldos) return;
    const result=appendCp2kLdosSelection(opts.ldosGroups,frame===selectionFrame ? getSelectedAtomIndices?.() : null,frame.atoms.length);
    selectionNotice=result.status;
    if (result.status==='added') {
      opts.ldosGroups=controls.ldosGroups.node.value=result.text;
      lastAdded=result.group;recompute();
    }
    describeGroups();
  }),'用当前选区新增组','Add current selection as a group');
  ldAdd.dataset.cp2kLdosAdd='';
  const ldReview=translated(button('',async()=>{
    if (busy || disposed || !compute()?.ldos) return;
    // Copy the plan before opening. Edits in the reviewer do not change the draft.
    const evidence={sourceName:sourceName || tr('当前结构草稿','Current structure draft'),
      groups:validResult.ldos.groups.map(group=>[...group])};
    try {
      const {openCp2kPdos}=await import('./cp2k-pdos.mjs');
      if (disposed || !dialog.open || ldReviewClose) return;
      const closer=openCp2kPdos(dialog,{reviewLdos:true,displayGroups:evidence});
      const review=dialog.querySelector(':scope > dialog[open]');
      review?.addEventListener('close',()=>{ldReviewClose=undefined;},{once:true});
      ldReviewClose=closer;
    } catch(error) {if (!disposed) status.textContent=error.message;}
  }),'核对分组 LDOS 结果','Review grouped LDOS results');
  ldReview.dataset.cp2kLdosReview='';
  controls.ldosGroups.node.addEventListener('input',()=>{lastAdded=selectionNotice=undefined;describeGroups();});
  ldChoice.append(ldAdd,ldReview,ldSummary);ldosBox.append(ldChoice);
  tuningCopy.push(describeGroups);
  function describeGroups() {
    const groups=cp2kProjectionGroups(opts.ldosGroups,frame.atoms.length), overlap=cp2kLdosOverlap(groups);
    const notices={added:tr('已从当前选区写入末组：','Added last group from current selection: ')+lastAdded?.join(', '),
      unavailable:tr('当前结构与选区无法对应，保留原有分组。','Selection cannot be mapped to this structure; groups unchanged.'),
      empty:tr('当前没有选中原子。','No atoms selected.'),
      limit:tr('组数或原子数超过上限。','Group count or atom count exceeds the limit.'),
      invalid:tr('请先修正现有分组。','Correct existing groups first.')};
    ldSummary.textContent=[sourceName && tr('COORD 来源：','COORD source: ')+sourceName,
      groups && tr('组：','Groups: ')+groups.map((g,i)=>(i+1)+': ['+g.join(', ')+']').join(' · '),
      overlap?.length && tr('重叠编号：','Shared indices: ')+overlap.join(', '),notices[selectionNotice]].filter(Boolean).join(' · ');
  }
  const totalDosBox=tuningBlock('k 网格总态密度','k-mesh total density of states',[
    tune(toggle('totalDos','请求原生 k 网格总 DOS'),'Request native k-mesh total DOS',
      '仅对三周期 PBE/GPW 的对角化单点；使用已有的 Monkhorst–Pack k 网格。',
      'For 3D-periodic PBE/GPW single-point diagonalization; uses the existing Monkhorst–Pack k mesh.'),
    tune(numeric('dosDeltaE','能量分箱（Ha）','any',.0001,.1),'Energy bin width (Ha)',
      '默认 0.001 Ha。只影响输出直方图，不改变 k 点、空轨道或展宽。',
      'Default: 0.001 Ha. Changes the output histogram only, not the k mesh, extra orbitals or smearing.')
  ],'CP2K 9.1 · 输出原生 .dos 中已有 SCF 态的能量、按 CP2K k 权重聚合的态权重与占据。不是 Γ-PDOS，也不是逐 k 能带。',
    'CP2K 9.1 · Native .dos bins SCF states by energy with CP2K k-weighted state counts and occupancies. Not Γ-PDOS and not a per-k band table.');
  totalDosBox.dataset.cp2kTotalDos='';
  totalDosBox.open=Boolean(opts.totalDos || opts.reviewTotalDos);
  const defaultNames=tune(toggle('defaultOutputNames','使用默认输出名'),'Use default output names',
    '取消沿用本次导入的 PRINT 文件名。保留格式和输出间隔，取消勾选可恢复原名。原文件不变。',
    'Ignore imported PRINT filenames. Keep formats and intervals. Clear this box to restore the names. Source files stay intact.');
  for (const translate of tuningCopy) translate();
  const expectedOutputs=create('section','ig-output-summary');
  expectedOutputs.translate=false;
  output.append(grid(choice('print','主日志级别',[
    ['SILENT','SILENT'],['LOW','LOW'],['MEDIUM','MEDIUM'],['HIGH','HIGH'],['DEBUG','DEBUG']]),
    numeric('stride','输出间隔（步）','1',1),numeric('precision','坐标小数位数','1',0,16)),defaultNames,cadenceGuide,outputs,separateMain,electronicOutputs,realSpace,momentOutput,moldenOutput,ldosBox,totalDosBox,expectedOutputs);
  const outputGuide=create('p','cp2k-builder-subtle');
  const outputRecipes=grid(
    button('MD · 轨迹与热力学',()=>applyValues({print:'MEDIUM',printTraj:true,printEnergy:true,printCell:true})),
    button('MD · 包含力轨迹',()=>applyValues({print:'MEDIUM',printTraj:true,printEnergy:true,printCell:true,printForce:true})),
    button('变胞轨迹',()=>{
      outputGuide.textContent='变胞分析按步号或时间关联位置与晶胞。此操作将两者设为相同间隔，并提醒核对任务类型。';
      opts.printIntervals.printCell=opts.printIntervals.printTraj || opts.stride;
      cadenceFields.get('printCell').input.value=opts.printIntervals.printCell;
      applyValues({printTraj:true,printCell:true});
    }),
    button('电子结构 · PDOS',()=>applyValues({print:'MEDIUM',pdos:true})),
    button('能带分析',()=>{
      electronicOutputs.open=true;
      outputGuide.textContent='先设定电子结构中的 SCF k 点网格，再填写用于绘图的能带路径。标签示例：GAMMA 0 0 0。';
      applyValues({band:true});bandPath.focus();
    }),
    button('电荷与实空间分析',()=>{
      outputGuide.textContent='布居用于原子电荷分析，密度与静电势 CUBE 用于实空间分析。可在下方单独关闭其中任一项。';
      applyValues({hirshfeld:true,cube:true,espCube:true});
    }));
  const recipePanel=block('输出预设',outputRecipes,outputGuide);
  electronicOutputs.before(recipePanel);

  const attachments=new Map();
  const stages=saveArchive ? mountCp2kMdStages({create,button,label,grid,block,select,tr,
    // Each stage decides whether to use the NVT draft, even when stage 1 is NVE.
    state:()=>({frame,o:{...activeOptions(),thermostatType:opts.thermostatType},constraintBasis,attachments,
      valid:Boolean(validResult),busy:busy || disposed}),
    setStageBath(enabled) {
      if (!stageBath && !enabled) return;
      stageBath=enabled;
      syncBath();
      // A later bath can invalidate the plan while the standalone NVE input is valid.
      if (opts.ensemble==='NVE') {
        for (const key of ['thermostatTime','noseLength','noseMts','noseTime']) {
          const {node}=controls[key];
          const active=key==='thermostatTime' ? noseTuning.hidden : !noseTuning.hidden;
          if (enabled && active && (!node.value || !node.validity.valid)) {
            node.setAttribute('aria-invalid','true');
            revealSetting(node);
          } else node.removeAttribute('aria-invalid');
        }
      }
      settingsGroups.refresh();
    },
    save:archive
  }) : null;
  function labelPreview() {
    previewTitle.textContent=stages?.panel.open && !stages.panel.hidden
      ? tr('单段输入预览','Single-run input preview') : tr('输入预览','Input preview');
  }
  previewTitle.translate=false;
  if (stages) {
    mdTuning.after(stages.panel);
    stages.panel.addEventListener('toggle',labelPreview);
  }
  const fileInputs=Object.assign(create('input'),{type:'file',multiple:true});
  fileInputs.hidden=true;
  const projectStatus=create('p','cp2k-builder-subtle');
  projectStatus.setAttribute('role','status');
  const manifestPreview=create('section','ig-output-summary');
  manifestPreview.translate=false;
  const packagePreview=create('pre','cp2k-package-preview');
  packagePreview.tabIndex=0;
  const createArchive=button('导出完整项目 ZIP',async()=>{
    if (busy || disposed || !saveArchive) return;
    const result=compute();
    if (!result) return;
    try {
      const plan=cp2kPackagePlan(result,opts.project,attachments);
      await archive(opts.project+'-project.zip',cp2kPackageFiles(plan));
    } catch(error) {if (!disposed) projectStatus.textContent=translatedError(error);}
  },'primary');
  createArchive.dataset.cp2kSave='archive';
  fileInputs.addEventListener('change',async()=>{
    const selected=[...fileInputs.files];
    fileInputs.value='';
    if (!selected.length || busy || disposed) return;
    const result=compute();
    if (!result) return;
    busy=true;createArchive.disabled=true;
    try {
      const dependencies=cp2kPackagePlan(result,opts.project).dependencies;
      const updated=new Map(attachments);
      let total=[...updated.values()].reduce((size,bytes)=>size+bytes.byteLength,0);
      for (const file of selected) {
        const paths=[...new Set(dependencies.filter(dep=>dep.status!=='external' && dep.path.split('/').at(-1)===file.name).map(dep=>dep.path))];
        if (paths.length!==1) throw Error('配套文件名无法唯一匹配输入中的引用：'+file.name);
        total+=file.size-(updated.get(paths[0])?.byteLength ?? 0);
        if (total>50*1024*1024) throw Error('配套文件合计超过 50 MiB。');
        updated.set(paths[0],new Uint8Array(await file.arrayBuffer()));
      }
      if (disposed) return;
      attachments.clear();
      for (const [path,bytes] of updated) attachments.set(path,bytes);
      projectStatus.textContent='已加入选定的配套文件。';
    } catch(error) {if (!disposed) projectStatus.textContent=translatedError(error);}
    finally {busy=false;if (!disposed) compute();}
  });
  if (saveArchive) delivery.append(
    create('p','cp2k-builder-subtle','项目包把方法、结构和约束写入独立片段。右侧仍显示展开后的完整 INP。解压后请在项目目录运行。'),
    fileInputs,grid(button('加入配套文件',()=>fileInputs.click()),
      button('清除已附加文件',()=>{attachments.clear();projectStatus.textContent='';compute();}),createArchive),
    projectStatus,create('h3','','项目文件与依赖'),manifestPreview,block('预览项目主 INP',packagePreview));
  const sweepInputs=Object.fromEntries([['cutoff','例如 300, 400, 500'],['relative','例如 40, 60'],
    ['kpoints','例如 1x1x1, 2x2x2'],['eps','例如 1e-6, 1e-7']].map(([key,placeholder])=>[
      key,Object.assign(create('input'),{placeholder,maxLength:180})]));
  const scanStatus=create('p','cp2k-builder-subtle');
  scanStatus.setAttribute('role','status');
  scanStatus.translate=false;
  let scanError,scanCount;
  function renderScanStatus() {
    scanStatus.textContent=scanError ? translatedError(scanError) : scanCount ?
      tr('已生成 '+scanCount+' 个算例。',scanCount+' cases generated.') :
      tr('每组算例独立保存。空白项沿用当前表单。','Cases are saved separately. Blank fields keep the current settings.');
    scanStatus.dataset.error=String(Boolean(scanError));
  }
  function resetScanStatus() {
    if (!scanError && !scanCount) return;
    scanError=scanCount=undefined;
    renderScanStatus();
  }
  for (const input of Object.values(sweepInputs)) input.addEventListener('input',resetScanStatus);
  renderScanStatus();
  const scanCoverage=create('p','cp2k-builder-subtle');
  scanCoverage.dataset.rs='cp2k-scanCoverage';
  scanCoverage.translate=false;
  if (saveArchive) workflow.append(block('生成收敛测试算例',
    grid(label('CUTOFF（Ry）',sweepInputs.cutoff,'cutoff'),label('REL_CUTOFF（Ry）',sweepInputs.relative,'relativeCutoff'),
      label('k 点网格',sweepInputs.kpoints,'kpoints'),label('EPS_SCF',sweepInputs.eps,'epsScf')),
    scanCoverage,button('导出扫描项目 ZIP',()=>void exportScan()),scanStatus));
  if(onCampaign)workflow.append(button('批量计算与收敛测试',()=>{
    if(!compute() || busy)return;
    const options=structuredClone(activeOptions()),relative=!sweepInputs.cutoff.value.trim() && !!sweepInputs.relative.value.trim();
    onCampaign({kind:'builder',count:1,options,basis:constraintBasis,variant:()=>({frame,label:options.project}),
      values:relative?sweepInputs.relative.value:sweepInputs.cutoff.value,axis:relative?'REL_CUTOFF':'CUTOFF'});
  }));
  const preflightPanel=preflight && mountCp2kCheck({doc,...preflight,getInput:()=>compute()?.text});
  if (preflightPanel) workflow.append(preflightPanel.pane);
  if (loadNebEndpoint && saveArchive) workflow.append(block('NEB 路径',
    create('p','cp2k-builder-subtle','使用当前工作台结构为起点，加载终点并核对图像。电子结构沿用此表单。'),
    button('配置 NEB 输入',async()=>{
      try {
        const {openCp2kNebBuilder}=await import('./cp2k-neb-view.mjs');
        if (disposed) return;
        closeNeb?.();
        closeNeb=openCp2kNebBuilder(parent,{start:frame,settings:{options:structuredClone(activeOptions()),constraintBasis},
          loadEndpoint:loadNebEndpoint,saveArchive});
      } catch(error) {if (!disposed) {status.textContent=error.message;status.dataset.error='true';}}
    })));
  const teaching=create('section','cp2k-builder-pane');
  const other=create('section','cp2k-builder-pane cp2k-other');
  const tools=[
    ...(saveArchive ? [{name:'项目导出',pane:delivery}] : []),
    ...(workflow.children.length ? [{name:'预检与扫描',pane:workflow}] : []),
    {name:'参数教学',pane:teaching}];
  other.append(...tools.map(item=>item.pane));
  const subTabs=mountPaneTabs(other,'其他',tools,{onSelect:()=>renderOutputPlan(validResult)});
  forms.append(system,electronic,motion,output,other);
  const primary=mountPaneTabs(config,'CP2K 参数分组',[
    {name:'体系',pane:system},{name:'电子结构',pane:electronic},{name:'计算参数',pane:motion},{name:'输出',pane:output},
    {name:'其他',pane:other}],{onSelect:()=>{
      forms.scrollTop=0;
      renderOutputPlan(validResult);
    }});
  const tabs={tablist:subTabs.tablist,reveal(node){
    primary.reveal(node);
    if (other.contains(node)) subTabs.reveal(node);
  }};
  const lessons=mountCp2kLessons({dialog,pane:teaching,tabs,onLocate(id) {
    // PRESSURE and EXTERNAL_PRESSURE share one field but not an input path.
    if (id==='externalPressure' || id==='pressure') {
      if ((id==='externalPressure')!==(opts.run==='CELL_OPT')) return false;
      id='pressure';
    }
    const node=id==='kpoints' ? kmesh.querySelector('input') :
      id==='u' ? kindRows.querySelector('[data-cp2k-u]') :
      id==='printVelocity' && opts.printVelocity ? cadenceFields.get(id).input : controls[id]?.node;
    if (!node || node.disabled || node.closest('[hidden]')) return false;
    tabs.reveal(node);
    for (let section=node.closest('details');section;section=section.parentElement.closest('details')) section.open=true;
    node.focus();
    return true;
  }});
  for (const {id} of cp2kLessons) {
    const title=controls[id]?.wrapper.firstElementChild;
    if (title) lessons.tip(title,()=>id==='pressure' && opts.run==='CELL_OPT' ? 'externalPressure' : id);
  }
  lessons.tip(kmesh.querySelector('legend'),()=>'kpoints');
  lessons.tip(cadenceFields.get('printVelocity').field.firstElementChild,()=>'printVelocity');
  config.append(forms,helpPanel);body.append(config,side);dialog.append(header,body,foot);
  parent.append(dialog);

  const kindTips=[];
  function buildKinds() {
    for (const clear of kindTips.splice(0)) clear();
    kindRows.replaceChildren();
    let kinds;
    try { kinds=cp2kGeometryKinds(frame); }
    catch(error) {kindRows.append(create('p','',error.message));return;}
    for (const kind of kinds) {
      const {name,element,count}=kind, library=cp2kLibraryFor(element,opts.functional);
      const row=create('div','cp2k-builder-kind');
      row.append(create('strong','',name+(name===element ? '' : ' · '+element)+' × '+count));
      const requested=opts.overrides[name] ??= {};
      const auxiliaryChoices=create('datalist');
      auxiliaryChoices.id='cp2k-aux-'+kindRows.children.length;
      const refreshAux=()=>auxiliaryChoices.replaceChildren(...cp2kAuxiliaryNames(element,
        requested.potential || library.potential,opts.auxBasisFile).map(value=>Object.assign(create('option'),{value})));
      for (const [key,caption,choices,preferred] of [
        ['basis','基组',library.basis,library.preferred],['potential','赝势',library.potentials,library.potential]]) {
        const node=Object.assign(create('input'),{type:'text',maxLength:120,value:requested[key] ?? '',placeholder:preferred || '填写名称'});
        node.dataset.cp2kKind=key;
        const local=key==='basis' ? indexedNames(element) : [];
        const datalist=create('datalist');datalist.id='cp2k-kind-'+kindRows.children.length+'-'+key;
        datalist.replaceChildren(...[...new Set([...local,...choices])].map(value=>Object.assign(create('option'),{value})));
        node.setAttribute('list',datalist.id);
        node.addEventListener('input',()=>{requested[key]=node.value.trim();if (key==='potential') refreshAux();recompute();});
        row.append(label(caption,node,'kinds'),datalist);
        if (local.length) {
          const pick=select([['','从已读取的库选择'],...local.map(value=>[value,value])]);
          pick.dataset.cp2kIndexed=element;
          pick.addEventListener('change',()=>{
            if (!pick.value) return;
            requested.basis=node.value=pick.value;
            pick.value='';recompute();
          });
          const source=label('本地基组库',pick,'basisFile');
          source.classList.add('cp2k-local-basis');
          row.append(source);
        }
      }
      const settings=block(name);
      settings.firstElementChild.append(' · 初始磁化与 DFT+U');
      const potentialFile=Object.assign(create('input'),{type:'text',maxLength:1024,value:requested.potentialFile ?? ''});
      potentialFile.addEventListener('input',()=>{requested.potentialFile=potentialFile.value.trim();recompute();});
      const potentialField=label('KIND 专属赝势库',potentialFile,'kindPotentialFile');
      const advanced=[];
      for (const [key,caption,min,max,step] of [['magnetization','初始磁化',-100,100,'any'],
        ['u','U−J（eV）',-100,100,'any'],['orbital','轨道 L（s=0, p=1, d=2, f=3）',0,3,'1']]) {
        const node=Object.assign(create('input'),{type:'number',min,max,step,value:requested[key] ?? ''});
        node.addEventListener('input',()=>{requested[key]=node.value;recompute();});
        const field=label(caption,node,key);
        if (key==='u') {
          node.dataset.cp2kU='';
          kindTips.push(lessons.tip(field.firstElementChild,()=>'u'));
        }
        advanced.push(field);
      }
      if (cp2kIsHybrid(opts.functional)) {
        const auxiliary=Object.assign(create('input'),{type:'text',maxLength:90,value:requested.auxBasis ?? ''});
        refreshAux();
        auxiliary.setAttribute('list',auxiliaryChoices.id);
        auxiliary.addEventListener('input',()=>{requested.auxBasis=auxiliary.value.trim();recompute();});
        const field=label('AUX_FIT 辅助基组',auxiliary,'auxBasisFile');
        field.dataset.admmKind='';
        field.append(auxiliaryChoices);
        kindRows.append(row,field);
      } else kindRows.append(row);
      settings.append(grid(...advanced));
      kindRows.append(potentialField,settings);
    }
  }
  function syncFields() {
    taskPicker.sync();
    const nextForceMode=forceMode(opts.run);
    if (nextForceMode!==lastForceMode) {
      forceSwitch[lastForceMode]=opts.printForce;
      lastForceMode=nextForceMode;
      controls.printForce.node.checked=opts.printForce=forceSwitch[nextForceMode];
      translateOutputs();
    }
    defaultNames.hidden=opts.sourceRun!==opts.run || !Object.values(opts.sourceOutputs ?? {}).some(group=>
      Object.values(group).some(block=>block?.rows.some(([name])=>name.toUpperCase()==='FILENAME')));
    controls.printForce.wrapper.hidden=opts.run==='ENERGY' && !opts.printForce;
    const md=opts.run==='MD', opt=['GEO_OPT','CELL_OPT'].includes(opts.run), moving=md || opt;
    const isolated=opts.periodic==='NONE', bulk=opts.periodic==='XYZ', hybrid=cp2kIsHybrid(opts.functional);
    const diagonal=opts.solver==='diagonalization', meshAvailable=!!opts.periodic && !isolated && diagonal && !hybrid;
    controls.dimer.node.disabled=opts.run!=='GEO_OPT';
    controls.bsseA.node.disabled=controls.bsseB.node.disabled=controls.bsseNeutral.node.disabled=opts.run!=='BSSE';
    controls.dimerDr.wrapper.hidden=controls.dimerVector.wrapper.hidden=controls.dimer.node.disabled || !opts.dimer;
    const npt=md && ['NPT_I','NPT_F'].includes(opts.ensemble), fresh=opts.restartMode==='fresh';
    vibration.hidden=opts.run!=='VIBRATIONAL_ANALYSIS';
    controls.vibrationIr.wrapper.hidden=!isolated && !opts.vibrationIr;
    dimerBox.hidden=opts.run!=='GEO_OPT' || !isolated && !opts.dimer && !opts.reviewDimer;
    bsseBox.hidden=opts.run!=='BSSE';
    staticHint.hidden=moving || !vibration.hidden || !bsseBox.hidden;
    optFields.hidden=optGuide.hidden=optDetails.hidden=!opt;
    mdFields.hidden=mdGuide.hidden=!md;
    syncBath();
    describeMotion();
    cellFields.hidden=opts.run!=='CELL_OPT';
    const pressureGroup=md?mdFields:optFields;
    if (pressure.parentElement!==pressureGroup) pressureGroup.append(pressure);
    pressure.hidden=cellFields.hidden && !npt;
    constraintsBlock.hidden=!moving;
    controls.restartFile.wrapper.hidden=controls.restartPositions.wrapper.hidden=controls.restartCell.wrapper.hidden=fresh;
    controls.restartVelocities.wrapper.hidden=controls.restartCounters.wrapper.hidden=fresh || !md && !opts.restartVelocities && !opts.restartCounters;
    controls.restartThermostat.wrapper.hidden=fresh || !(md && opts.ensemble!=='NVE') && !opts.restartThermostat;
    controls.restartBarostat.wrapper.hidden=fresh || !npt && !opts.restartBarostat;
    checkRestart.hidden=fresh;
    // Keep incompatible imported values reachable so they can be corrected.
    kmesh.hidden=!meshAvailable && opts.kpoints.every(value=>+value===1);
    smearingBlock.hidden=(!diagonal || hybrid) && !opts.smearing;
    controls.electronicTemperature.wrapper.hidden=controls.addedMos.wrapper.hidden=!opts.smearing;
    otTuning.hidden=opts.solver!=='ot';
    mixTuning.hidden=opts.solver==='ot';
    controls.otLineSearch.wrapper.hidden=opts.otMinimizer!=='CG';
    controls.otGapUnit.wrapper.hidden=controls.otEnergyGap.wrapper.hidden=opts.otPreconditioner==='FULL_KINETIC';
    controls.outerEpsScf.wrapper.hidden=controls.outerMaxScf.wrapper.hidden=!opts.outerScf;
    const pulay=opts.mixingMethod==='PULAY_MIXING';
    controls.broydenHistory.wrapper.hidden=opts.mixingMethod!=='BROYDEN_MIXING';
    controls.pulayHistory.wrapper.hidden=controls.pulayAlpha.wrapper.hidden=controls.pulayBeta.wrapper.hidden=!pulay;
    controls.omitDispersionRef.wrapper.hidden=controls.omitDispersionFile.wrapper.hidden=controls.dispersionModel.wrapper.hidden=!opts.dispersion;
    controls.dispersionRef.wrapper.hidden=!opts.dispersion || opts.omitDispersionRef;
    controls.dispersionFile.wrapper.hidden=!opts.dispersion || opts.omitDispersionFile;
    controls.bfgsTrustRadius.wrapper.hidden=!opt || opts.optimizer!=='BFGS';
    controls.lbfgsHistory.wrapper.hidden=!opt || opts.optimizer!=='LBFGS';
    controls.barostatTime.wrapper.hidden=!npt;
    controls.printVelocity.wrapper.hidden=controls.printEnergy.wrapper.hidden=!md;
    cadenceGuide.hidden=!moving;
    formatField.hidden=!moving || !opts.printTraj;
    separateMain.hidden=opts.sourceRun!==opts.run || (opts.mainForce==null && opts.mainStress==null);
    controls.printTraj.wrapper.hidden=controls.printCell.wrapper.hidden=controls.stride.wrapper.hidden=
      controls.printRestart.wrapper.hidden=controls.printRestartHistory.wrapper.hidden=!moving;
    for (const [flag,{field,input,row}] of cadenceFields) {
      row.hidden=controls[flag].wrapper.hidden;
      field.hidden=!moving || controls[flag].wrapper.hidden || !opts[flag];
      input.placeholder=String(opts.stride);
    }
    const realSpaceActive=cp2kCanSetRealSpaceCubes(opts.run);
    bandField.hidden=controls.bandPoints.wrapper.hidden=controls.bandMos.wrapper.hidden=!realSpaceActive || !opts.band;
    controls.cubeStride.wrapper.hidden=!opts.cube && !opts.espCube;
    dormantCubes.hidden=realSpaceActive;
    controls.moCubes.node.disabled=controls.elfCube.node.disabled=!realSpaceActive;
    moFields.hidden=!realSpaceActive || !opts.moCubes;
    elfFields.hidden=!realSpaceActive || !opts.elfCube;
    const initialSpin=Object.values(opts.overrides).some(row=>row?.magnetization!=='' &&
      row?.magnetization!=null && +row.magnetization!==0);
    const electronicScope=cp2kElectronicOutputScope(opts,{initialSpin});
    const bandAvailable=electronicScope.active && meshAvailable;
    controls.band.wrapper.hidden=!realSpaceActive || !bandAvailable && !opts.band;
    for (const [index,button] of [...outputRecipes.children].entries())
      button.hidden=index<2 ? !md : index===2 ? !(npt || opts.run==='CELL_OPT') : index===4 ? !bandAvailable : !electronicScope.active;
    recipePanel.hidden=![...outputRecipes.children].some(node=>!node.hidden);
    const pbeDiagonal=diagonal && opts.functional==='PBE';
    for (const [panel,applicable,retained] of [
      [gapwBox,isolated && diagonal && ['PBE','PADE'].includes(opts.functional),opts.gapw || opts.reviewGapw],
      [slabBox,bulk && pbeDiagonal,opts.slabDipole || opts.reviewSlabDipole],
      [momentOutput,isolated,opts.multipoles || opts.reviewMultipoles],
      [moldenOutput,isolated && diagonal,opts.moMolden || opts.reviewMoMolden],
      [ldosBox,pbeDiagonal,opts.ldos || opts.reviewLdos],
      [totalDosBox,bulk && pbeDiagonal,opts.totalDos || opts.reviewTotalDos]
    ]) panel.hidden=!(electronicScope.active && applicable || retained);
    realSpace.hidden=!realSpaceActive && !opts.moCubes && !opts.elfCube;
    sccsBox.hidden=(opts.run!=='ENERGY' || !bulk || !pbeDiagonal) && !opts.sccs && !opts.reviewSccs;
    tdBox.hidden=(opts.run!=='ENERGY' || !isolated || !pbeDiagonal) && !opts.tddfpt && !opts.reviewTddfpt;
    controls.multipoles.node.disabled=controls.moMolden.node.disabled=controls.gapw.node.disabled=!electronicScope.active;
    momentFields.hidden=!electronicScope.active || !opts.multipoles;
    moldenFields.hidden=!electronicScope.active || !opts.moMolden;
    controls.sccs.node.disabled=opts.run!=='ENERGY';
    controls.sccsPermittivity.wrapper.hidden=controls.sccs.node.disabled || !opts.sccs;
    controls.slabDipole.node.disabled=!electronicScope.active;
    controls.slabAxis.wrapper.hidden=controls.slabConfirm.wrapper.hidden=!electronicScope.active || !opts.slabDipole;
    controls.ldos.node.disabled=!electronicScope.active;
    const grouped=opts.ldos && electronicScope.active;
    const projection=opts.pdos || grouped;
    versionLabel.textContent=projection && opts.ldosSyntax==='2026.2'
      ? 'Quickstep · CP2K 2026.2 · PDOS' : 'Quickstep · CP2K 9.1';
    // One selector for both outputs. Keep it next to the enabled request.
    const syntax=controls.ldosSyntax.wrapper,anchor=opts.pdos ? controls.pdos.wrapper : controls.ldos.wrapper;
    if (anchor.nextElementSibling!==syntax) anchor.after(syntax);
    syntax.hidden=!projection;
    controls.ldosGroups.wrapper.hidden=controls.ldosComponents.wrapper.hidden=!grouped;
    ldChoice.hidden=!electronicScope.active || !opts.ldos;
    ldAdd.disabled=!getSelectedAtomIndices || frame!==selectionFrame;
    describeGroups();
    controls.totalDos.node.disabled=!electronicScope.active;
    controls.dosDeltaE.wrapper.hidden=controls.totalDos.node.disabled || !opts.totalDos;
    controls.tddfpt.node.disabled=opts.run!=='ENERGY';
    controls.tddfptStates.wrapper.hidden=controls.tddfpt.node.disabled || !opts.tddfpt;
    const periodicPbe0=opts.functional==='PBE0' && bulk;
    hybridBlock.hidden=!hybrid;
    controls.hfxRadius.wrapper.hidden=controls.hfxTable.wrapper.hidden=!periodicPbe0;
    controls.auxBasisFile.wrapper.hidden=!hybrid || !opts.admm;
    for (const field of kindRows.querySelectorAll('[data-admm-kind]')) field.hidden=!hybrid || !opts.admm;
  }
  function applyValues(values,origin='default') {
    for (const [key,value] of Object.entries(values)) {
      if(!policy.write(key,value,origin))continue;
      opts[key]=value;
      const {node}=controls[key];
      if (node.type==='checkbox') node.checked=value;
      else node.value=value;
    }
    syncFields();compute();
  }
  function gridRecommendation(result) {
    if (result) return cp2kGridAdvice(result.kinds);
    try {
      return cp2kGridAdvice(cp2kGeometryKinds(frame).map(kind=>{
        const library=cp2kLibraryFor(kind.element,opts.functional), override=opts.overrides[kind.name];
        return {...kind,basis:override?.basis || library.preferred,potential:override?.potential || library.potential};
      }));
    } catch {return undefined;}
  }
  function renderDelivery(result) {
    const advice=gridRecommendation(result);
    useGridAdvice.disabled=!advice?.complete || !advice.cutoff;
    gridStarting.textContent=advice?.complete && advice.cutoff ? '当前体系的经验初值：'+advice.cutoff+' / '+advice.relative+' Ry' :
      '部分种类缺少已知适用的经验初值，请根据所选基组和赝势填写。';
    gridAdvice.replaceChildren(...(advice?.rows ?? []).map(row=>create('li','',
      row.name+' · '+(row.basis || '—')+' · '+(row.cutoff ? row.cutoff+' / '+row.relative+' Ry · ' : '')+row.reason)));

    const restart=result?.restartReview ?? cp2kRestartReview(opts,frame);
    const info=restart.info;
    const restartRows=restart.fields.map(row=>row.label+' ← '+opts.restartFile+' · '+
      (row.available===true ? '已核对' : row.available===false ? '缺失' : '待核对'));
    if (info) restartRows.unshift(info.atoms+' 个原子 · '+(info.ensemble || '—')+' · '+(info.step ?? '—')+' 步 · '+(info.time ?? '—')+' fs');
    if (!opts.restartFile || !opts.restartPositions) restartRows.push('坐标 ← 当前工作台结构');
    if (!opts.restartFile || !opts.restartCell) restartRows.push('晶胞 ← 当前输入');
    if (opts.wavefunction) restartRows.push('SCF 初猜 ← '+opts.wavefunction+' · 需在目标机核对波函数');
    restartSummary.replaceChildren(...restartRows.map(text=>create('li','',text)));
    renderOutputPlan(result);
  }
  function outputMessage(message) {
    const english=cp2kTuningEnglish(message);
    if (english) return tr(message,english);
    const interval=message.match(/^输出间隔 ([A-Z_]+)必须是 (\d+) 至 (\d+) 之间的整数。$/);
    if (interval) return tr(message,interval[1]+' interval must be an integer from '+interval[2]+' to '+interval[3]+'.');
    if (message==='位置轨迹格式仅支持继承、XMOL 或 PDB。') return tr(message,'Choose Inherit, XMOL or PDB for positions.');
    if (message==='变胞轨迹尝试追加末步，但晶胞未配置同步追加，请核对实际输出步号。')
      return tr(message,'A final position frame is requested without a matching final cell request. Check actual steps.');
    return message;
  }
  function renderWarnings(result) {
    warnings.replaceChildren(...(result?.warnings ?? []).map(text=>create('li','',outputMessage(text))));
  }
  function outputGroup(role,title) {
    const card=create('section','ig-output-group');
    card.dataset.cp2kRole=role;
    card.append(create('h3','ig-output-title',title));
    return card;
  }
  const note=text=>create('p','ig-output-note',text);
  const code=text=>create('code','ig-output-code',text);
  function runtimeOutputs(result) {
    const card=outputGroup('runtime',tr('运行后预计输出','Expected after running CP2K'));
    card.append(note(tr('仅列出所选输出，不打入 ZIP。文件名为规则或模式，取决于实际运行与打印级别。',
      'Selected outputs only, never ZIP entries. Names are patterns or directives; actual files depend on the run and print level.')));
    const list=create('ul','ig-output-list');
    const rows=result.outputSchedule.filter(row=>row.enabled || row.addLast);
    for (const row of rows) {
      const item=create('li');
      item.dataset.cp2kKey=row.key;
      const schedule=['EACH '+row.iteration+' '+row.interval,
        !row.enabled && tr('常规输出关闭','regular output off'),
        row.addLast && 'ADD_LAST '+row.last+' · '+tr('尝试追加末步，不保证写出','final write requested, not guaranteed')];
      item.append(create('strong','',tr(row.label,outputNames[row.key])+' · '),
        code([row.pattern,row.format,row.unit].filter(Boolean).join(' · ')),note(schedule.filter(Boolean).join(' · ')));
      list.append(item);
    }
    const destination=value=>value==='STDOUT' ? tr('主日志','Main log') : value;
    const extras=[result.forceTable && destination(result.forceTable)+tr(' · 原子力',' · forces'),
      result.stressTable && destination(result.stressTable)+tr(' · 应力张量',' · stress tensor'),
      (opts.mulliken || opts.hirshfeld) && tr('主日志 · 原子布居','Main log · atomic populations'),
      result.ldos && tr('分组局域态密度 · 组数 ','Local DOS · groups ')+result.ldos.groups.length,
      result.pdosSyntax==='2026.2' && tr('*.dos · 总态密度','*.dos · total DOS'),
      (opts.pdos || result.ldos) && tr('*.pdos · 投影态密度','*.pdos · projected DOS'),
      cp2kCanSetRealSpaceCubes(opts.run) && opts.band && opts.project+'-bands.bs · '+tr('能带路径','band path'),
      (opts.cube || opts.espCube) && '*.cube · '+tr('网格间隔 ','grid stride ')+opts.cubeStride];
    const {mo,elf}=result.realSpaceCubes;
    if (mo) extras.push('*-WFN_*.cube · '+tr('前线轨道','Frontier orbitals')+
      ' · HOMO '+mo.nHomo+' / LUMO '+mo.nLumo+' · STRIDE '+mo.strides.join(' × '));
    if (elf) extras.push('*-ELF_S*.cube · '+tr('电子局域函数','Electron localization function')+
      ' · STRIDE '+elf.strides.join(' × '));
    const {multipoles,moMolden}=result.electronicOutputs;
    if (multipoles) extras.push(tr('主日志 · 分子电多极矩','Main log · molecular electric multipoles')+' · '+
      multipoles.reference+' · '+(multipoles.order===2 ? 'Debye + Debye·Å' : 'Debye'));
    if (result.totalDos) extras.push(tr('*-DOS-*.dos · k 加权总态密度与占据','*-DOS-*.dos · k-weighted total DOS and occupancies')+' · ΔE '+result.totalDos.delta+' Ha ('+result.totalDos.deltaEv.toPrecision(5)+' eV/bin)');
    if (result.tddfpt) extras.push(tr('主日志 · 单重 TDDFPT 激发能','Main log · singlet TDDFPT excitation energies')+' · '+result.tddfpt.states);
    if (result.bsse) extras.push(tr('主日志 · 两片段 BSSE 五组参考','Main log · two-fragment BSSE, five references'));
    if (result.dimer) extras.push(tr('主日志 · Dimer 过渡态迭代','Main log · Dimer transition-state iterations'));
    if (result.slabDipole) extras.push(tr('主日志 · 薄膜偶极修正','Main log · slab dipole correction')+' · '+result.slabDipole.axis);
    if (result.sccs) extras.push(tr('主日志 · SCCS 溶剂响应','Main log · SCCS solvent response')+' · ε '+result.sccs.permittivity);
    if (moMolden) extras.push('*-MOS-*.molden · '+tr('电子波函数（占据轨道）','Electronic wavefunction (occupied orbitals)')+
      ' · NDIGITS '+moMolden.digits);
    for (const extra of extras.filter(Boolean)) list.append(create('li','',extra));
    if (list.children.length) card.append(list);
    else card.append(note(tr('未选择额外输出。','No additional outputs selected.')));
    const position=rows.find(r=>r.key==='TRAJECTORY');
    if (position && !['XMOL','XYZ','PDB'].includes(position.format))
      card.append(note(tr('此位置格式未核验分析兼容性。请另选 XMOL 或 PDB，或自行转换后再关联。',
        'Analysis compatibility is unverified for this format. Choose XMOL or PDB, or convert positions before linking.')));
    else if (position) card.append(note(tr('CP2K 分析 → 数据来源：可关联 XYZ (XMOL) 或 PDB 位置帧。核实格式、单位与原子顺序，勿从日志末步推断末帧。',
      'CP2K analysis → Data sources: link XYZ (XMOL) or PDB positions. Verify format, units and atom order. The last log step need not have a frame.')));
    if (position || rows.some(r=>r.key==='CELL')) card.append(note(tr('变胞分析需同一步号和时间的 .cell 晶胞向量，不能只按帧序配对。',
      'For variable cells, match .cell vectors by step and time, not frame index alone.')));
    if (rows.some(r=>r.key==='VELOCITIES')) card.append(note(tr('速度用于动力学后处理，不是位置帧，也不能代替 .restart 续算。',
      'Velocities are for dynamics post-processing, not position frames or a substitute for a .restart file.')));
    if (rows.some(r=>r.key.startsWith('RESTART'))) card.append(note(tr('重启文件保存续算状态。在「体系 → 从已有计算启动」中设置继承速度。',
      'Restart files store continuation state. Configure velocity inheritance under System → Start from an existing calculation.')));
    if (rows.some(r=>r.filename)) card.append(note(tr('FILENAME 以 = 开头表示精确文件名。自定义后缀可能与实际格式不符，请核对。',
      'A leading = in FILENAME specifies an exact name. Check custom extensions against the actual format.')));
    return card;
  }
  function expectedPackageEntries(result) {
    const rows=result.outputSchedule.filter(row=>row.enabled || row.addLast).map(row=>({
      name:row.pattern || row.key,
      detail:{zh:row.label,en:outputNames[row.key] || row.key}
    }));
    const add=(ok,name,zh,en)=>{if(ok) rows.push({name,detail:{zh,en}});};
    const {mo,elf}=result.realSpaceCubes, {multipoles,moMolden}=result.electronicOutputs;
    add(result.forceTable && result.forceTable!=='STDOUT',result.forceTable,'原子力','Atomic forces');
    add(result.stressTable && result.stressTable!=='STDOUT',result.stressTable,'应力张量','Stress tensor');
    add(result.forceTable==='STDOUT' || result.stressTable==='STDOUT' || opts.mulliken || opts.hirshfeld ||
      multipoles || result.sccs || result.slabDipole || result.dimer || result.tddfpt || result.bsse,'STDOUT','主日志：所选力、应力、原子布居或电性','Main log: selected force, stress, population or electric properties');
    add(result.pdosSyntax==='2026.2','*.dos','总态密度','Total DOS');
    add(result.ldos,'*-list*.pdos','分组局域态密度','Local DOS by atom group');
    add(opts.pdos || result.ldos,'*.pdos','投影态密度','Projected DOS');
    add(result.totalDos,'*-DOS-*.dos','k 加权总态密度与占据','k-weighted total DOS and occupancies');
    add(cp2kCanSetRealSpaceCubes(opts.run) && opts.band,opts.project+'-bands.bs','能带路径','Band path');
    add(opts.cube || opts.espCube,'*.cube','所选实空间密度或势','Selected real-space density or potential');
    add(mo,'*-WFN_*.cube','前线轨道','Frontier orbitals');
    add(elf,'*-ELF_S*.cube','电子局域函数','Electron localization function');
    add(moMolden,'*-MOS-*.molden','电子波函数（占据轨道）','Electronic wavefunction (occupied orbitals)');
    return rows;
  }
  function renderOutputPlan(result) {
    scanCoverage.hidden=!result || opts.run!=='ENERGY_FORCE' || result.forceTable==='STDOUT';
    if(!scanCoverage.hidden) scanCoverage.textContent=result.forceTable ?
      tr('原子力表另存到文件。扫描分析只读主日志，无法比较力差。',
         'Forces go to a separate file. The sweep compares forces only from the main log.') :
      tr('原子力表已关闭。若要比较力差，请在「输出」中开启原子力表。',
         'To compare forces, turn on Print atomic forces under Output.');
    // Keep large coordinate fragments out of the keystroke path on other tabs.
    const zip=saveArchive && other.classList.contains('is-active') && delivery.classList.contains('is-active');
    createArchive.disabled=busy || !result;
    expectedOutputs.replaceChildren();manifestPreview.replaceChildren();packagePreview.textContent='';
    expectedOutputs.hidden=!result || !output.classList.contains('is-active');
    manifestPreview.hidden=!result || !zip;
    if (!result) {packageSummary.update(null);return;}
    const target=zip ? manifestPreview : expectedOutputs;
    let files=[opts.project+'.inp'],dependencies;
    if (zip) {
      try {
        const plan=cp2kPackagePlan(result,opts.project,attachments);
        files=cp2kPackageFiles(plan).map(file=>file.name);
        dependencies=plan.dependencies.filter(item=>item.status!=='packed');
        const main=plan.files[0].text;
        packagePreview.textContent=main.slice(0,120000)+(main.length>120000 ? '\n…' : '');
      } catch (error) {
        packageSummary.update(null);target.append(note(translatedError(error)));createArchive.disabled=true;return;
      }
    } else dependencies=cp2kDependencies(result.text,{detailed:true});
    packageSummary.update({
      mode:zip ? 'zip' : 'input',generated:files.map(name=>({name})),
      required:dependencies.map(dep=>({name:dep.key+': '+dep.value,
        detail:{zh:'需目标环境提供或核对',en:'Supply or verify in the target environment'}})),
      expected:expectedPackageEntries(result)
    });
    if (expectedOutputs.hidden && !zip) return;
    const generated=outputGroup('export',zip ? tr('将导出 · 项目 ZIP','Export · project ZIP') : tr('将导出 · 单个输入文件','Export · input file only'));
    generated.append(code(files.join(' · ')));
    const required=outputGroup('dependencies',tr('需自行提供或核对','Supply or verify separately'));
    const locations={'target-data':tr('目标 CP2K 数据目录','target CP2K data directory'),
      external:tr('目标机外部路径','external path on target'),missing:tr('需补齐相对路径','relative file needed')};
    for (const dep of dependencies) required.append(code(dep.key+': '+dep.value+(dep.status ? ' · '+locations[dep.status] : '')));
    required.append(note(tr('未核验目标机文件、附加文件内容或运行环境。','Target files, attachment contents and runtime environment are not verified.')));
    target.append(generated,runtimeOutputs(result),required);
  }
  function updateViewer(geometry=validResult?.frame ?? frame) {
    viewport.update(geometry,picked.at(-1) ?? -1,[],{
      renderMode:'atoms',overlays:true,projection:'orthographic',selectionHighlight:new Set(picked)});
  }
  function chooseAtoms(mode) {
    pickMode=mode;picked.length=0;constraintTarget.value='';updateViewer();updatePicked();
  }
  function pickAtom(index) {
    if (!pickMode || index<0) return;
    const previous=picked.indexOf(index);
    const limit=pickMode==='kind' ? frame.atoms.length : colvarTypes[constraintType.value];
    if (previous>=0) picked.splice(previous,1);
    else if (picked.length<limit) picked.push(index);
    constraintTarget.value='';updateViewer();updatePicked();
  }
  function updatePicked() {
    kindPicked.textContent=pickMode==='kind' ? '已选 '+picked.length+' 个：'+picked.slice(0,16).map(i=>i+1).join('、') : '可为同元素的不同位点分配 KIND。';
    applyKind.disabled=pickMode!=='kind' || !picked.length;
    const type=constraintType.value, need=colvarTypes[type];
    addConstraint.disabled=true;
    constraintStatus.textContent=tr('按顺序选 '+need+' 个原子。已选 ','Select '+need+' atoms in order. Selected ')+
      (pickMode==='constraint' && picked.length ? picked.map(i=>i+1).join(tr('、',', ')) : '—');
    if (pickMode==='constraint' && picked.length===need) {
      try {
        const measured=cp2kMeasure(validResult?.frame ?? frame,type,picked);
        constraintTarget.value=measured.toFixed(6);
        constraintStatus.textContent+=tr(' · 当前 ',' · Current ')+constraintTarget.value+(type==='DISTANCE' ? ' Å' : '°');
        addConstraint.disabled=false;
      } catch(error) {constraintStatus.textContent=error.message;}
    }
  }
  function renderConstraints() {
    constraintList.replaceChildren(...opts.collective.map((item,index)=>{
      const name=[...constraintType.options].find(option=>option.value===item.type)?.textContent || item.type;
      const unit=item.type==='DISTANCE' ? ' Å' : '°';
      const restraint=item.spring==='' ? tr('刚性','Rigid') : 'K = '+Number(item.spring);
      const row=create('li','',name+' · '+item.indices.map(i=>i+1).join('–')+' · '+
        Number(Number(item.target).toPrecision(10))+unit+' · '+restraint+' ');
      row.title=item.type+' · '+item.target+unit+(item.spring==='' ? '' : '\n'+constraintSpring.title);
      row.append(button('移除',()=>{opts.collective.splice(index,1);renderConstraints();syncFields();compute();}));
      return row;
    }));
    fragments.disabled=!saveArchive || !opts.collective.length;
  }
  function compute() {
    // A synchronous export consumes pending edits. Do not let an older
    // animation-frame callback erase the receipt on the next paint.
    if(request)win.cancelAnimationFrame(request);
    checksBefore.update();
    request=0;
    let result,error;
    try {result=buildCp2kInput(frame,activeOptions(),{constraintBasis});}
    catch(issue) {error=issue;}
    for (const {node} of Object.values(controls)) node.removeAttribute('aria-invalid');
    const invalid=controls[error?.cp2kField]?.node;
    invalid?.setAttribute('aria-invalid','true');
    settingsGroups.refresh();
    if (invalid && !invalid.closest('[hidden]')) revealSetting(invalid);
    for (const {key,term,detail} of references)
      term.hidden=detail.hidden=key==='kpoints'?kmesh.hidden:Boolean(controls[key]?.wrapper.closest('[hidden]'));
    validResult=result;
    describeInitial(result);
    stages?.refresh();
    labelPreview();
    ldReview.disabled=!result?.ldos;
    taskWizard.refresh();
    recipe.refresh();policy.budget(result,result?.frame?.atoms?.length??frame.atoms.length,opts);
    snapshot?.update(result ? [{name:opts.project+'.inp',text:result.text}] : null);
    compare.disabled=!result;
    preflightPanel?.invalidate(result?.text);
    local.disabled=remote.disabled=copy.disabled=advanced.disabled=busy || !result;
    validationError=error;
    status.textContent=error ? translatedError(error) : '可导出 '+opts.project+'.inp';
    for (const {input,field} of cadenceFields.values()) {
      if (!field.hidden && !input.validity.valid) input.setAttribute('aria-invalid','true');
      else input.removeAttribute('aria-invalid');
    }
    if (result) formatField.hidden=!result.outputSchedule.some(r=>r.key==='TRAJECTORY' && (r.enabled || r.addLast));
    status.dataset.error=String(Boolean(error));
    renderWarnings(result);
    renderDelivery(result);
    preview.value=result ? result.text.slice(0,120000)+(result.text.length>120000 ? '\n! 预览到此，导出包含完整坐标。' : '') : '';
    const geometry=result?.frame ?? frame;
    const limit=cp2kHybridRadiusLimit(geometry.cell);
    hfxInfo.textContent=opts.functional==='HSE06' ? 'HSE06 使用 25% 短程精确交换，屏蔽参数为 0.11 bohr⁻¹。' :
      opts.periodic==='XYZ' && limit>0 ? 'PBE0 使用截断库仑势与长程修正。当前晶胞半间距：'+limit.toFixed(3)+' Å' :
        '孤立分子 PBE0 使用未截断库仑势和 25% 精确交换。';
    const key=JSON.stringify([geometry.cell,geometry.pbc,geometry.origin]);
    if (key!==geometryKey) {
      geometryKey=key;
      updateViewer(geometry);
      viewport.fit();
    }
    const fixed=frame.atoms.filter(atom=>atom.movable?.some(value=>!value)).length;
    const cell=geometry.cell?.map(axis=>Math.hypot(...axis).toFixed(2)).join(' × ');
    const vacuum=result && opts.periodic!=='XYZ' ? ['X','Y','Z'].flatMap((axis,i)=>{
      if (opts.periodic.includes(axis)) return [];
      let low=Infinity,high=-Infinity;
      for (const atom of geometry.atoms) {low=Math.min(low,atom.position[i]);high=Math.max(high,atom.position[i]);}
      return [axis+' '+Math.max(0,Math.hypot(...geometry.cell[i])-(high-low)).toFixed(2)+' Å'];
    }) : [];
    geometryInfo.textContent=[frame.atoms.length+' 个原子',fixed+' 个含固定轴',
      cell && cell+' Å',vacuum.length && '非周期方向的剩余盒长 '+vacuum.join(' / '),result && 'Poisson '+result.solver,
      result?.electrons!=null && result.electrons+' 个价电子'].filter(Boolean).join(' · ');
    return result;
  }
  function translatedError(issue) {
    return issue.english ? tr(issue.message,issue.english) : outputMessage(issue.message);
  }
  function recompute() {
    resetScanStatus();
    policy.budget(null);
    snapshot?.update(null);
    if (!request) request=win.requestAnimationFrame(compute);
  }
  async function saveOutput(write,zip) {
    if (busy || disposed) return;
    const snapshot=validResult;
    busy=true;
    advanced.disabled=local.disabled=remote.disabled=copy.disabled=createArchive.disabled=true;
    status.dataset.error='false';
    status.textContent=tr('正在保存…','Saving…');
    try {
      const response=await write();
      if (disposed || (validationError && snapshot!==validResult)) return;
      status.textContent=inputSaveMessage(response,tr,{zip,changed:snapshot!==validResult});
      status.dataset.error='false';
    } catch(error) {
      if (disposed || (validationError && snapshot!==validResult)) return;
      status.dataset.error='true';
      status.textContent=inputSaveError(error,tr);
    } finally {
      busy=false;
      if (!disposed) advanced.disabled=local.disabled=remote.disabled=copy.disabled=createArchive.disabled=!validResult;
    }
  }
  function archive(name,files) {
    return saveOutput(()=>saveArchive(name,files),true);
  }
  async function exportScan() {
    if (busy || disposed) return;
    try {
      if (!compute()) throw validationError ?? Error(status.textContent);
      const scan=parseCp2kScan(...Object.values(sweepInputs).map(input=>input.value));
      const files=buildCp2kScanFiles(frame,activeOptions(),scan,{constraintBasis});
      scanCount=files.length-2;
      scanError=undefined;
      renderScanStatus();
      await archive(opts.project+'-scan.zip',files);
    } catch(error) {scanError=error;scanCount=undefined;renderScanStatus();}
  }
  async function exportInput(destination) {
    if (busy || disposed) return;
    const result=compute();
    if (!result) return;
    await saveOutput(()=>save({text:result.text,name:opts.project+'.inp',destination}),false);
  }
  async function copyText() {
    const current=compute();
    if (!current) return;
    try {await win.navigator.clipboard.writeText(current.text);status.textContent='已复制完整输入。';}
    catch {preview.focus();preview.select();status.textContent='已选中预览文本，可按 Ctrl+C 复制。';}
  }
  function changeLanguage() {
    taskPicker.sync();
    settingsGroups.refresh();
    describeMotion();
    describeInitial(validResult);
    stages?.refresh();
    labelPreview();
    showIndexNotice();
    translateOutputs();
    renderOutputPlan(validResult);
    for (const translate of tuningCopy) translate();
    if (validationError) status.textContent=translatedError(validationError);
    renderScanStatus();
    renderWarnings(validResult);
  }
  win.addEventListener('rdt-language-change',changeLanguage);
  dialog.addEventListener('close',()=>{
    win.removeEventListener('rdt-language-change',changeLanguage);
    controller.abort();
    snapshot?.dispose();
    disposed=true;ldReviewClose?.();checksBefore.dispose();
    if (request) win.cancelAnimationFrame(request);
    closeComparison?.();closeAdvanced?.();closeNeb?.();closeTemplate?.();viewport.dispose();dialog.remove();
  },{once:true});
  const policy=mountParameterPolicy({parent:raw,engine:'cp2k',english:()=>tr(false,true),signal:controller.signal,controls,
    fields:{cutoff:'CUTOFF (Ry)',relativeCutoff:'REL_CUTOFF (Ry)',epsScf:'EPS_SCF',maxScf:'MAX_SCF',
      steps:['步数','Steps'],timestep:['时间步长 (fs)','Time step (fs)'],temperature:['温度 (K)','Temperature (K)'],
      pressure:['外压 (bar)','Pressure (bar)'],thermostatTime:['温浴时间 (fs)','Thermostat (fs)'],
      barostatTime:['压浴时间 (fs)','Barostat (fs)'],stride:['输出间隔','Output stride']},
    initial:key=>Object.hasOwn(initialInput??{},key)||Object.hasOwn(settings??{},key),
    visible:key=>!controls[key].wrapper.hidden&&(
      !['steps','timestep','temperature','thermostatTime','barostatTime'].includes(key)||opts.run==='MD')
  });
  preview.after(policy.panel);
  showIndexNotice();buildKinds();syncFields();renderConstraints();updatePicked();dialog.showModal();compute();
  if (labTool) {
    lab.scrollIntoView({block:'nearest'});
    lab.focus({preventScroll:true});
  }
  return ()=>{if (dialog.open) dialog.close();};
}
