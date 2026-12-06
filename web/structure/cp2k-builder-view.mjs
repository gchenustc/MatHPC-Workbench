import {buildCp2kInput,cp2kGeometryKinds,cp2kLibraryFor,defaultCp2kOptions} from './cp2k-builder.mjs';
import {mountPaneTabs} from './analysis-layout.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {colvarTypes,cp2kCollectiveText,cp2kMeasure,cp2kScanCases,parseCp2kScan} from './cp2k-workflows.mjs';
import {mountCp2kCheck} from './cp2k-workflows-view.mjs';

const help={
  project:'PROJECT 用于命名输出和续跑文件。建议为不同算例使用不同项目名。',
  run:'单点求能量或力；几何优化移动原子；晶胞优化同时放松晶胞；MD 按时间推进。',
  periodic:'同时设置 CELL 几何边界与 POISSON 静电边界。体相通常用 XYZ，孤立体系用 NONE，薄膜可选 XY。',
  box:'无晶胞的坐标会居中到新盒子。根据体系尺寸、边界条件和真空收敛选择边长。',
  functional:'交换关联泛函与 GTH 赝势应配套。更换泛函后，请查看各原子种类的设置。',
  cutoff:'CUTOFF 设置最细实空间网格的平面波截断，单位 Ry。可用能量与力做收敛测试。',
  relativeCutoff:'REL_CUTOFF 控制高斯函数映射到多重网格的精度。建议和 CUTOFF 分别检查收敛。',
  epsScf:'EPS_SCF 是电子自洽收敛阈值。减小阈值会提高收敛要求，并可能增加耗时。',
  maxScf:'MAX_SCF 是每次 SCF 迭代上限。达到上限时应在输出中核对收敛状态。',
  solver:'OT 适用于 Γ 点下有带隙的体系。k 点网格使用对角化；金属是否展宽需根据算例另外设置。',
  charge:'体系总电荷。默认 0。与赝势的价电子数和自旋多重度一起校验。',
  multiplicity:'自旋多重度等于 2S+1。高于 1 时启用 UKS，比如双重态填 2。',
  kpoints:'Monkhorst–Pack 网格。每个非周期方向用 1，1×1×1 使用 Γ 点。',
  basisFile:'CP2K 在运行目录或 data 目录查找此文件。自定义文件需在目标机器可读。',
  potentialFile:'CP2K 在运行目录或 data 目录查找 GTH 赝势。各 KIND 的赝势名必须存在于该文件。',
  kinds:'KIND 可区分同元素的不同标签。基组和赝势的 q 后数字表示价电子数，应当一致。',
  optimizer:'BFGS 适合常规优化。LBFGS 的内存开销较小；CG 可用于备选优化策略。',
  iterations:'优化离子步上限。收敛还需要梯度、位移和适用的压力判据满足。',
  maxForce:'最大优化梯度阈值，CP2K 原子单位。越小表示对最差方向要求越严格。',
  rmsForce:'均方根优化梯度阈值，CP2K 原子单位。',
  maxDr:'最大位移收敛阈值，CP2K 原子单位。',
  rmsDr:'均方根位移收敛阈值，CP2K 原子单位。',
  steps:'MD 积分步数。总时长等于步数乘以时间步长。',
  timestep:'MD 时间步长，单位 fs。初值需要用能量漂移和体系振动频率检验。',
  ensemble:'NVE 保持能量；NVT 用 CSVR 调控温度；NPT_I 还允许晶胞作各向同性体积变化。',
  temperature:'初始速度对应的温度。NVT 和 NPT 也使用该数值作为目标温度。',
  thermostatTime:'CSVR 温度耦合时间常数（fs）。偏小会让控温更强。',
  pressure:'外部压力，单位 bar。用于晶胞优化或 NPT 初始化与控压。',
  barostatTime:'NPT 压力耦合时间常数（fs）。可结合体积和压力随时间变化检查。',
  print:'PRINT_LEVEL 控制主日志详细程度，独立打印项还由各自开关和输出间隔决定。',
  stride:'每 N 步写一条适用的轨迹或热力学文件记录。更密的输出需要更大的磁盘空间。',
  printTraj:'写出位置轨迹，可与 CP2K 分析中的步号和时间对应。',
  printEnergy:'写出 MD 的 .ener 表，包含时刻、温度、动能、势能和守恒量。',
  printForce:'打开原子力表。MD 同时输出力轨迹，可在分析中选择原子和分量。',
  printStress:'打开解析应力输出。MD 同时写出逐步应力文件。',
  printCell:'写出逐帧晶胞向量与体积。变晶胞轨迹可用该文件恢复匹配晶胞。',
  mulliken:'输出 Mulliken 原子布居。自旋极化时，可读到对应的自旋布居。',
  hirshfeld:'输出 Hirshfeld 布居。它使用自己的空间分区方式。',
  pdos:'输出逐原子种类与轨道投影。这里使用 CP2K 9.1 的 Γ 点预设。',
  cube:'输出电子密度 CUBE。本预设按 2×2×2 网格间隔写出，文件仍可能较大。',
  precision:'设定输入中坐标和晶胞向量的十进制小数位数。',
  smearing:'对角化时使用费米–狄拉克展宽处理部分占据。请根据体系和收敛情况决定是否开启。',
  electronicTemperature:'控制电子占据展宽，单位 K。MD 粒子的温度在「计算参数」中设置。',
  addedMos:'参与电子占据的额外未占据轨道数。若输出提示最高轨道仍被占据，应增加。',
  unrestricted:'启用 UKS。可为多重度为 1 的体系设置相反的初始局部磁化。',
  magnetization:'按 KIND 设置原子初始猜测的自旋极化。设置非零值时自动启用 UKS。',
  u:'有效 Hubbard U−J（eV）。空白表示这个 KIND 不启用 DFT+U，请使用适合该元素及所选方法的数值。',
  orbital:'Hubbard 修正的角动量，0、1、2、3 分别为 s、p、d、f。',
  mixingAlpha:'对角化迭代密度的 Broyden 混合系数。',
  broydenHistory:'保留用于构建 Broyden 混合的迭代数。',
  dispersion:'用 D3(BJ) 成对色散修正。基于当前 PBE 或 BLYP 泛函选择阻尼参数。',
  dispersionFile:'CP2K 的 D3 参数文件，通常是数据目录中的 dftd3.dat。',
  restartFile:'文本重启文件可提供坐标、晶胞、速度和计步数据。相对路径从计算工作目录解析。',
  wavefunction:'使用无空白的波函数路径。波函数应与当前体系、基组、k 点和自旋设定匹配。此项启用 SCF_GUESS RESTART。',
  restartVelocities:'从 MD 重启文件读取已保存的速度。一般与步数选项一起用于续跑。'
};

export function openCp2kBuilder({parent,frame,sourceName,constraintBasis,settings,save,saveArchive,preflight,next,openAdvanced,loadNebEndpoint}) {
  const doc=parent.ownerDocument, win=doc.defaultView;
  const opts=defaultCp2kOptions(frame,sourceName,settings);
  if (next) {
    opts.run=next.run;
    opts.project=(opts.project.slice(0,50)+'-'+(next.run==='MD' ? 'md' : next.run==='VIBRATIONAL_ANALYSIS' ? 'vib' : 'single'));
    if (next.run==='VIBRATIONAL_ANALYSIS') opts.epsScf=Math.min(opts.epsScf,1e-8);
    opts.wavefunction=next.wavefunction || '';
    if (next.restart) {
      opts.restartFile=next.restart;
      opts.restartPositions=opts.restartCell=true;
      opts.restartVelocities=opts.restartCounters=Boolean(next.continueMd);
      opts.restartThermostat=Boolean(next.restartThermostat);
      opts.restartBarostat=Boolean(next.restartBarostat);
    }
  }
  const create=(tag,cls='',text='')=>Object.assign(doc.createElement(tag),{className:cls,textContent:text});
  const button=(text,run,cls='')=>{
    const node=create('button',cls,text);node.type='button';node.addEventListener('click',run);return node;
  };
  const select=items=>{
    const node=create('select');
    for (const [value,text] of items) node.append(Object.assign(create('option','',text),{value}));
    return node;
  };
  const dialog=create('dialog','cp2k-builder');
  const heading=create('h2','','CP2K 输入生成器');
  const headingId='cp2k-builder-title';heading.id=headingId;dialog.setAttribute('aria-labelledby',headingId);
  const close=button('关闭',()=>dialog.close());
  const header=create('header','cp2k-builder-header');
  const title=create('div');title.append(heading,create('p','','Quickstep · CP2K 9.1'));
  header.append(title,close);
  const body=create('div','cp2k-builder-body'), config=create('div','cp2k-builder-config'),
    forms=create('div','cp2k-builder-forms'), side=create('aside','cp2k-builder-side');
  const helpPanel=create('p','cp2k-builder-help',help.run);helpPanel.setAttribute('role','status');
  const status=create('p','cp2k-builder-status');status.setAttribute('role','status');
  const warnings=create('ul','cp2k-builder-warnings');
  const geometryInfo=create('p','cp2k-builder-geometry-info');
  const viewer=create('canvas','cp2k-builder-canvas');
  viewer.tabIndex=0;viewer.setAttribute('aria-label','待计算结构的三维预览');
  const picked=[];
  let pickMode='';
  const viewport=mountViewport(viewer,{onPick:pickAtom});
  let geometryKey, validResult, request=0, busy=false, disposed=false;
  const preview=create('textarea','cp2k-builder-preview');
  preview.readOnly=true;preview.spellcheck=false;preview.setAttribute('aria-label','CP2K 输入文本预览');
  const previewTitle=create('h3','','输入预览');
  const summary=create('div','cp2k-builder-summary');summary.append(geometryInfo,viewer);
  const raw=create('section','cp2k-builder-raw');raw.append(previewTitle,preview);
  side.append(summary,raw);
  const local=button('导出 .inp',()=>void exportInput('local'),'primary');
  const remote=button('导出到远程…',()=>void exportInput('remote'));
  const copy=button('复制输入',()=>void copyText());
  const foot=create('footer','cp2k-builder-footer');
  foot.append(status,warnings,create('div','cp2k-builder-footer-actions'));
  let closeAdvanced, closeNeb;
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
      if (!disposed) advanced.disabled=!validResult;
      if (!disposed) local.disabled=remote.disabled=copy.disabled=!validResult;
    }
  });
  if (openAdvanced) foot.lastElementChild.append(advanced);
  foot.lastElementChild.append(copy,remote,local);

  const controls={};
  function explain(node,key) {
    const description=help[key];
    if (!description) return;
    node.title=description;
    const show=()=>{helpPanel.textContent=description;};
    node.addEventListener('focus',show);
    node.addEventListener('pointerenter',show);
  }
  function label(name,node,key) {
    const field=create('label','cp2k-builder-field');
    const title=create('span','',name);field.append(title,node);explain(node,key);explain(title,key);
    return field;
  }
  function param(key,name,options={}) {
    const node=options.items ? select(options.items) : Object.assign(create('input'),options);
    const check=node.type==='checkbox';
    if (check) node.checked=opts[key];
    else node.value=opts[key];
    const wrapper=label(name,node,key);controls[key]={node,wrapper};
    const change=()=>{
      opts[key]=check ? node.checked : node.value;
      if (key==='functional') buildKinds();
      syncFields();recompute();
    };
    node.addEventListener('input',change);
    return wrapper;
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
      cells.append(label(name,node,key));
    });
    return box;
  };
  const grid=(...fields)=>{const node=create('div','cp2k-builder-grid');node.append(...fields);return node;};
  const system=create('section','cp2k-builder-pane'), electronic=create('section','cp2k-builder-pane'),
    motion=create('section','cp2k-builder-pane'), output=create('section','cp2k-builder-pane'),
    workflow=create('section','cp2k-builder-pane');
  function block(title,...nodes) {
    const section=create('details','cp2k-builder-block');
    section.append(create('summary','',title),...nodes);return section;
  }
  const box=tuple('box','新晶胞边长（Å）',['a','b','c'],1,100000);
  box.hidden=Boolean(frame.cell);
  system.append(grid(param('project','项目名称',{type:'text',maxLength:64}),choice('run','计算任务',[
    ['ENERGY','单点能量'],['ENERGY_FORCE','单点能量与力'],['GEO_OPT','几何优化'],
    ['CELL_OPT','晶胞优化'],['MD','分子动力学'],['VIBRATIONAL_ANALYSIS','振动频率与模态']]),choice('periodic','周期边界',[
    ['', '请选择边界'],['NONE','无周期'],['XYZ','三维周期 XYZ'],['XY','薄膜 XY'],
    ['XZ','薄膜 XZ'],['YZ','薄膜 YZ'],['X','一维 X'],['Y','一维 Y'],['Z','一维 Z']])),box);
  if (settings) system.append(create('p','cp2k-builder-subtle','已填入原输入中识别出的参数。预览展示本次生成的完整输入。'));
  if (next) system.append(create('p','cp2k-builder-subtle','此输入使用在分析中选定的结构。请核对新任务及继承项。'));
  const kindRows=create('div','cp2k-builder-kinds'), kindSection=create('details','cp2k-builder-block');
  kindSection.open=true;
  const kindTitle=create('summary','','原子种类、基组与赝势');explain(kindTitle,'kinds');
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
  kindSection.append(kindTitle,kindRows,grid(param('basisFile','基组数据文件',{type:'text',maxLength:255}),
    param('potentialFile','赝势数据文件',{type:'text',maxLength:255})));
  kindSection.append(block('为选中的位点分配 KIND',grid(label('种类标签',kindName,'kinds'),kindPick,applyKind),kindPicked));
  electronic.append(grid(choice('functional','交换关联泛函',[['PBE','PBE'],['BLYP','BLYP'],['PADE','LDA · PADE']]),
    choice('solver','SCF 方法',[['diagonalization','对角化'],['ot','轨道变换 · OT']]),
    numeric('cutoff','CUTOFF（Ry）'),numeric('relativeCutoff','REL_CUTOFF（Ry）'),numeric('epsScf','EPS_SCF'),
    numeric('maxScf','MAX_SCF','1',1),numeric('charge','总电荷','1',-100000),numeric('multiplicity','自旋多重度','1',1)),
    tuple('kpoints','k 点网格',['a*','b*','c*'],1,64),
    block('电子展宽与密度混合',grid(toggle('smearing','费米–狄拉克展宽'),numeric('electronicTemperature','电子温度（K）'),
      numeric('addedMos','额外轨道数','1',1),numeric('mixingAlpha','混合系数'),numeric('broydenHistory','Broyden 历史长度','1',1))),
    block('自旋与色散',grid(toggle('unrestricted','启用 UKS'),toggle('dispersion','D3(BJ) 色散修正'),
      param('dispersionFile','D3 参数文件',{type:'text',maxLength:1024}))),kindSection);
  const optFields=grid(choice('optimizer','优化器',[['BFGS','BFGS'],['LBFGS','LBFGS'],['CG','CG']]),
    numeric('iterations','最多优化步','1',1),numeric('maxForce','最大梯度阈值'),numeric('rmsForce','RMS 梯度阈值'),
    numeric('maxDr','最大位移阈值'),numeric('rmsDr','RMS 位移阈值'));
  const mdFields=grid(choice('ensemble','系综',[['NVE','NVE'],['NVT','NVT · CSVR'],['NPT_I','NPT · 各向同性']]),
    numeric('steps','MD 步数','1',1),numeric('timestep','时间步长（fs）'),numeric('temperature','温度（K）'),
    numeric('thermostatTime','恒温时间（fs）'),numeric('barostatTime','恒压时间（fs）'));
  const pressure=grid(numeric('pressure','外压（bar）','any',-100000000));
  const staticHint=create('p','cp2k-builder-subtle','单点任务的参数在「体系」和「电子结构」中设置。');
  const vibration=grid(numeric('vibrationDx','有限差分步长（bohr）'),toggle('vibrationIr','无周期分子 IR 强度'));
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
  const constraintsBlock=block('距离、键角和二面角约束',
    grid(label('约束类型',constraintType),label('目标值（Å / °）',constraintTarget),label('谐和常数 K',constraintSpring)),
    grid(button('从图上依次点选',()=>chooseAtoms('constraint')),addConstraint,fragments),constraintStatus,constraintList);
  const restartBlock=block('从已有计算启动',
    grid(param('restartFile','结构 .restart 路径',{type:'text',maxLength:1024}),param('wavefunction','波函数 .wfn 路径',{type:'text',maxLength:1024})),
    grid(toggle('restartPositions','继承坐标'),toggle('restartCell','继承晶胞'),toggle('restartVelocities','继承速度'),
      toggle('restartCounters','继承计步'),toggle('restartThermostat','继承恒温器状态'),toggle('restartBarostat','继承恒压器状态')));
  restartBlock.open=Boolean(next?.restart);
  motion.append(staticHint,optFields,mdFields,vibration,pressure,constraintsBlock,restartBlock);
  const outputs=grid(toggle('printTraj','位置轨迹'),toggle('printEnergy','MD 热力学 .ener'),toggle('printCell','逐帧晶胞'),
    toggle('printForce','原子力'),toggle('printStress','应力张量'),toggle('mulliken','Mulliken 布居'),
    toggle('hirshfeld','Hirshfeld 布居'),toggle('pdos','投影态密度 PDOS'),toggle('cube','电子密度 CUBE'));
  output.append(grid(choice('print','主日志级别',[
    ['SILENT','SILENT'],['LOW','LOW'],['MEDIUM','MEDIUM'],['HIGH','HIGH'],['DEBUG','DEBUG']]),
    numeric('stride','输出间隔（步）','1',1),numeric('precision','坐标小数位数','1',0,16)),outputs);
  const outputRecipes=grid(
    button('MD · 轨迹与热力学',()=>applyOutput({print:'MEDIUM',printTraj:true,printEnergy:true,printCell:true})),
    button('MD · 包含力轨迹',()=>applyOutput({print:'MEDIUM',printTraj:true,printEnergy:true,printCell:true,printForce:true})),
    button('电子结构 · PDOS',()=>applyOutput({print:'MEDIUM',pdos:true})));
  output.prepend(block('可用的分析输出预设',outputRecipes));
  const sweepInputs=Object.fromEntries([['cutoff','例如 300, 400, 500'],['relative','例如 40, 60'],
    ['kpoints','例如 1x1x1, 2x2x2'],['eps','例如 1e-6, 1e-7']].map(([key,placeholder])=>[
      key,Object.assign(create('input'),{placeholder,maxLength:180})]));
  const scanStatus=create('p','cp2k-builder-subtle','每组算例独立保存。空白项沿用当前表单。');
  scanStatus.setAttribute('role','status');
  if (saveArchive) workflow.append(block('生成收敛测试算例',
    grid(label('CUTOFF（Ry）',sweepInputs.cutoff,'cutoff'),label('REL_CUTOFF（Ry）',sweepInputs.relative,'relativeCutoff'),
      label('k 点网格',sweepInputs.kpoints,'kpoints'),label('EPS_SCF',sweepInputs.eps,'epsScf')),
    button('导出扫描项目 ZIP',()=>void exportScan()),scanStatus));
  if (preflight) workflow.append(mountCp2kCheck({doc,...preflight,getInput:()=>compute()?.text}));
  if (loadNebEndpoint && saveArchive) workflow.append(block('NEB 路径',
    create('p','cp2k-builder-subtle','使用当前工作台结构为起点，加载终点并核对图像。电子结构沿用此表单。'),
    button('配置 NEB 输入',async()=>{
      try {
        const {openCp2kNebBuilder}=await import('./cp2k-neb-view.mjs');
        if (disposed) return;
        closeNeb?.();
        closeNeb=openCp2kNebBuilder(parent,{start:frame,settings:{options:structuredClone(opts),constraintBasis},
          loadEndpoint:loadNebEndpoint,saveArchive});
      } catch(error) {if (!disposed) {status.textContent=error.message;status.dataset.error='true';}}
    })));
  forms.append(system,electronic,motion,output,workflow);
  mountPaneTabs(config,'CP2K 参数分组',[
    {name:'体系',pane:system},{name:'电子结构',pane:electronic},{name:'计算参数',pane:motion},{name:'输出',pane:output},
    ...(workflow.children.length ? [{name:'预检与扫描',pane:workflow}] : [])]);
  config.append(forms,helpPanel);body.append(config,side);dialog.append(header,body,foot);
  parent.append(dialog);

  function buildKinds() {
    kindRows.replaceChildren();
    let kinds;
    try { kinds=cp2kGeometryKinds(frame); }
    catch(error) {kindRows.append(create('p','',error.message));return;}
    for (const kind of kinds) {
      const {name,element,count}=kind, library=cp2kLibraryFor(element,opts.functional);
      const row=create('div','cp2k-builder-kind');
      row.append(create('strong','',name+(name===element ? '' : ' · '+element)+' × '+count));
      const requested=opts.overrides[name] ??= {};
      for (const [key,caption,choices,preferred] of [
        ['basis','基组',library.basis,library.preferred],['potential','赝势',library.potentials,library.potential]]) {
        const node=Object.assign(create('input'),{type:'text',maxLength:90,value:requested[key] ?? '',placeholder:preferred || '填写名称'});
        const datalist=create('datalist');datalist.id='cp2k-kind-'+kindRows.children.length+'-'+key;
        datalist.replaceChildren(...choices.map(value=>Object.assign(create('option'),{value})));
        node.setAttribute('list',datalist.id);
        node.addEventListener('input',()=>{requested[key]=node.value.trim();recompute();});
        row.append(label(caption,node,'kinds'),datalist);
      }
      const settings=block(name+' · 初始磁化与 DFT+U');
      const advanced=[];
      for (const [key,caption,min,max,step] of [['magnetization','初始磁化',-100,100,'any'],
        ['u','U−J（eV）',-100,100,'any'],['orbital','轨道 L（s=0, p=1, d=2, f=3）',0,3,'1']]) {
        const node=Object.assign(create('input'),{type:'number',min,max,step,value:requested[key] ?? ''});
        node.addEventListener('input',()=>{requested[key]=node.value;recompute();});
        advanced.push(label(caption,node,key));
      }
      settings.append(grid(...advanced));
      kindRows.append(row,settings);
    }
  }
  function syncFields() {
    const md=opts.run==='MD', opt=['GEO_OPT','CELL_OPT'].includes(opts.run), moving=md || opt;
    vibration.hidden=opts.run!=='VIBRATIONAL_ANALYSIS';
    staticHint.hidden=moving || !vibration.hidden;optFields.hidden=!opt;mdFields.hidden=!md;
    pressure.hidden=opts.run!=='CELL_OPT' && !(md && opts.ensemble==='NPT_I');
    constraintsBlock.hidden=!moving && !opts.collective.length;
    controls.restartVelocities.wrapper.hidden=controls.restartCounters.wrapper.hidden=!md && !opts.restartVelocities && !opts.restartCounters;
    controls.restartThermostat.wrapper.hidden=!(md && opts.ensemble!=='NVE') && !opts.restartThermostat;
    controls.restartBarostat.wrapper.hidden=!(md && opts.ensemble==='NPT_I') && !opts.restartBarostat;
    controls.electronicTemperature.wrapper.hidden=controls.addedMos.wrapper.hidden=!opts.smearing;
    controls.mixingAlpha.wrapper.hidden=controls.broydenHistory.wrapper.hidden=opts.solver==='ot';
    controls.dispersionFile.wrapper.hidden=!opts.dispersion;
    controls.thermostatTime.wrapper.hidden=opts.ensemble==='NVE';
    controls.barostatTime.wrapper.hidden=opts.ensemble!=='NPT_I';
    controls.printEnergy.wrapper.hidden=!md;
    controls.printTraj.wrapper.hidden=controls.printCell.wrapper.hidden=controls.stride.wrapper.hidden=!moving;
  }
  function applyOutput(values) {
    for (const [key,value] of Object.entries(values)) {
      opts[key]=value;
      const {node}=controls[key];
      if (node.type==='checkbox') node.checked=value;
      else node.value=value;
    }
    syncFields();compute();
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
    constraintStatus.textContent='按顺序选 '+need+' 个原子。已选：'+(pickMode==='constraint' && picked.length ? picked.map(i=>i+1).join('、') : '—');
    if (pickMode==='constraint' && picked.length===need) {
      try {
        const measured=cp2kMeasure(validResult?.frame ?? frame,type,picked);
        constraintTarget.value=measured.toFixed(6);
        constraintStatus.textContent+=' · 当前 '+constraintTarget.value+(type==='DISTANCE' ? ' Å' : '°');
        addConstraint.disabled=false;
      } catch(error) {constraintStatus.textContent=error.message;}
    }
  }
  function renderConstraints() {
    constraintList.replaceChildren(...opts.collective.map((item,index)=>{
      const row=create('li','',item.type+' · '+item.indices.map(i=>i+1).join('–')+' · '+item.target+' ');
      row.append(button('移除',()=>{opts.collective.splice(index,1);renderConstraints();syncFields();compute();}));
      return row;
    }));
    fragments.disabled=!saveArchive || !opts.collective.length;
  }
  function compute() {
    request=0;
    let result,error;
    try {result=buildCp2kInput(frame,opts,{constraintBasis});}
    catch(issue) {error=issue.message;}
    validResult=result;
    local.disabled=remote.disabled=copy.disabled=advanced.disabled=busy || !result;
    status.textContent=error || '可导出 '+opts.project+'.inp';
    status.dataset.error=String(Boolean(error));
    warnings.replaceChildren(...((result?.warnings ?? []).map(text=>create('li','',text))));
    preview.value=result ? result.text.slice(0,120000)+(result.text.length>120000 ? '\n! 预览到此，导出包含完整坐标。' : '') : '';
    const geometry=result?.frame ?? frame;
    const key=JSON.stringify([geometry.cell,geometry.pbc,geometry.origin]);
    if (key!==geometryKey) {
      geometryKey=key;
      updateViewer(geometry);
      viewport.fit();
    }
    const fixed=frame.atoms.filter(atom=>atom.movable?.some(value=>!value)).length;
    const cell=geometry.cell?.map(axis=>Math.hypot(...axis).toFixed(2)).join(' × ');
    geometryInfo.textContent=[frame.atoms.length+' 个原子',fixed+' 个含固定轴',
      cell && cell+' Å',result && 'Poisson '+result.solver,
      result?.electrons!=null && result.electrons+' 个价电子'].filter(Boolean).join(' · ');
    return result;
  }
  function recompute() {
    if (!request) request=win.requestAnimationFrame(compute);
  }
  async function archive(name,files) {
    try {
      const response=await saveArchive(name,files);
      if (!disposed) status.textContent=response?.cancelled ? '已取消保存。' : '已保存 '+name+'。';
    } catch(error) {
      if (!disposed) {status.dataset.error='true';status.textContent=error.message;}
    }
  }
  async function exportScan() {
    try {
      if (!compute()) throw Error(status.textContent);
      const scan=parseCp2kScan(...Object.values(sweepInputs).map(input=>input.value));
      const cases=cp2kScanCases(opts,scan);
      const files=[];
      let size=0;
      for (const row of cases) {
        const {text}=buildCp2kInput(frame,{...opts,...row,printForce:opts.run==='ENERGY_FORCE'},{constraintBasis});
        size+=new TextEncoder().encode(text).length;
        if (size>60*1024*1024) throw Error('扫描项目超过 60 MiB，请缩小扫描范围。');
        files.push({name:row.input,text});
      }
      files.push({name:'scan.json',text:JSON.stringify({format:'RemoteDrive-Term CP2K scan v1',cases},null,2)+'\n'},
        {name:'README.txt',text:'在各算例目录运行：cp2k.ssmp -i input.inp -o cp2k.out\n所有配套文件按各算例工作目录解析。完成后在 CP2K 计算分析中加载 scan.json。\n'});
      scanStatus.textContent='已生成 '+cases.length+' 个算例。';
      await archive(opts.project+'-scan.zip',files);
    } catch(error) {scanStatus.textContent=error.message;}
  }
  async function exportInput(destination) {
    if (busy || disposed) return;
    const result=compute();
    if (!result) return;
    busy=true;local.disabled=remote.disabled=copy.disabled=true;
    try {
      const response=await save({text:result.text,name:opts.project+'.inp',destination});
      if (!disposed) status.textContent=response?.cancelled ? '已取消保存。' : '已保存 '+opts.project+'.inp。';
    } catch(error) {if (!disposed) {status.dataset.error='true';status.textContent=error.message;}}
    finally {if (!disposed) {busy=false;local.disabled=remote.disabled=copy.disabled=!validResult;}}
  }
  async function copyText() {
    const current=compute();
    if (!current) return;
    try {await win.navigator.clipboard.writeText(current.text);status.textContent='已复制完整输入。';}
    catch {preview.focus();preview.select();status.textContent='已选中预览文本，可按 Ctrl+C 复制。';}
  }
  dialog.addEventListener('close',()=>{
    disposed=true;
    if (request) win.cancelAnimationFrame(request);
    closeAdvanced?.();closeNeb?.();viewport.dispose();dialog.remove();
  },{once:true});
  buildKinds();syncFields();renderConstraints();updatePicked();dialog.showModal();compute();
  return ()=>{if (dialog.open) dialog.close();};
}
