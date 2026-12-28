import {potentialUnitGuide} from './lammps-input-units.mjs';
import {researchUI,prettyNumber} from './research-ui.mjs';
import {calculatorAxes,calculatorFrame,composition,energyDifference,energyXyz,maxSites} from './energy-calculator.mjs';
import {presets,settings,checkWorkload,calculatorElements,saveSettings,readSettings,pointTable,scanTable} from './energy-plan.mjs';
import {forceView,plotScan} from './energy-figures.mjs';
import {isEvolution,checkEvolutionFrame} from './energy-evolution.mjs';
import {evolutionControls,evolutionViewer} from './energy-evolution-view.mjs';

const fmt=(x,n=7)=>prettyNumber(x,n);
const letters=['A','B','C'];
const pageSize=40;
export function showEnergyCalculator({doc,frame,original,session={},save,sourceLabel,onSinglePoint,lammpsUnits}){
  const ui=researchUI(doc),{win,tr:t,el,ref,btn,row,select,input,field,dialog}=ui;
  const {panel,main,signal}=dialog('ec-dialog',t('能量与力计算器','Energy & force calculator'),
    t('先获取模型 · 本机试算 · 原结构不变','Get a model first · Local calculation · Original unchanged'));
  const box=(cls,...items)=>{const node=el('div',cls);node.append(...items);return node;};
  const note=text=>el('p','rs-note',text);
  const section=(title,...items)=>box('rs-card ec-stack',el('h3','',title),...items);
  const textError=e=>ui.english&&e.english?e.english:e.message;
  const current=t('当前结构','Current structure'),hasOriginal=original&&original!==frame;
  const source=select('source',[[0,sourceLabel||current],...(hasOriginal?[[1,t('编辑前原结构','Before editing')]]:[])],0);
  source.disabled=!hasOriginal;
  const sourceFrame=()=>source.value==='1'?original:frame;
  const identity=ref(note(''),'identity');
  const presetNames={quick:t('快速单点','Quick single point'),bulk:t('体相单点','Bulk single point'),
    compare:t('双模型交叉检查','Two-model comparison'),volume:t('常压体积扫描','Ambient volume scan'),
    pressure:t('高压扫描 · 100 GPa','High pressure · 100 GPa'),extreme:t('高压扫描 · 500 GPa','High pressure · 500 GPa')};
  const preset=select('preset',[...Object.entries(presetNames),['custom',t('自定义','Custom')]],'quick');
  preset.options[preset.options.length-1].disabled=true;
  const model=select('model',[['nep89','NEP89'],['mattersim','MatterSim 1M'],['both',t('两种模型','Both models')]]);
  const bothModels=model.querySelector('option[value="both"]');
  const chooseOne=new win.Option(t('请选择一种势函数','Choose one potential'),'');
  chooseOne.disabled=chooseOne.hidden=true;
  model.append(chooseOne);
  const mode=select('mode',[['single',t('单点','Single point')],['scan',t('体积扫描','Volume scan')],
    ['relax',t('结构优化 · 固定晶胞','Relaxation · fixed cell')],['nve',t('分子动力学 · NVE','Molecular dynamics · NVE')]]);
  const evolution=evolutionControls(ui,()=>{preset.value='custom';changed();});
  const axes=letters.map(a=>input('checkbox','pbc-'+a));
  const periodic=ref(note(''),'pbc-note');
  const number=(key,min,max,step='any')=>input('number',key,{min,max,step,required:true});
  const lower=number('min-percent',10,300),upper=number('max-percent',10,300),count=number('steps',3,31,1);
  const pressure=number('pressure',-1000,1000);
  const scanFields=box('ec-grid3',field(t('起点 (%)','From (%)'),lower),field(t('终点 (%)','To (%)'),upper),field(t('点数','Points'),count));
  const scanExplain=note(t('V/V₀ 等距取点。晶胞和坐标等比缩放，固定分数坐标，未做弛豫。外压只用于静态焓 H = E + P外V。',
    'Uniform V/V₀ samples scale the cell at fixed fractional positions without relaxation. External pressure only enters static H = E + PₑₓₜV.'));
  const modelDetails=ref(note(''),'model-description');
  const info=el('details','ec-details');
  info.append(el('summary','',t('模型参数与元素范围','Model parameters & elements')),
    note('NEP89 · 20250409 · '+t('径向 6 Å，角向 5 Å，短程 ZBL 平滑区间 1–2 Å。','Radial 6 Å, angular 5 Å, ZBL switching at 1–2 Å.')),
    note('MatterSim · 1M v1.0.0 · '+t('二体 5 Å，三体 4 Å，3 层消息传递。','Pair 5 Å, triplet 4 Å, 3 message-passing blocks.')),
    note(t('模型权重与截断半径固定。两者均支持以下 89 种元素。','Fixed weights and cutoffs. Both models accept these 89 elements.')),
    el('p','ec-elements',calculatorElements),
    note(t('模型仅使用元素、几何与周期边界。应力和内压为静态值。单点与扫描忽略固定约束，优化和动力学遇到固定约束会停止。分子、表面和强关联材料需独立复核。','Models use species, geometry and periodicity only. Stress and pressure are static. Single points and scans ignore constraints. Relaxation and dynamics reject fixed sites or axes. Verify molecules, surfaces and strongly correlated materials independently.')),
    note(t('NEP89 · Liang 等，CC BY 4.0。MatterSim · Microsoft，MIT。来源及许可见 THIRD_PARTY_NOTICES.md。','NEP89 · Liang et al., CC BY 4.0. MatterSim · Microsoft, MIT. See THIRD_PARTY_NOTICES.md.')));
  const status=ref(el('p','rs-note'),'status'),progress=ref(el('progress'),'progress');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  progress.max=1;progress.hidden=true;progress.setAttribute('aria-label',t('计算进度','Calculation progress'));
  const say=(text,bad=false)=>{status.textContent=text;status.classList.toggle('rs-problem',bad);};
  const parameters=()=>isEvolution(mode.value)?evolution.read(mode.value,model.value):settings({model:model.value,mode:mode.value,externalGPa:pressure.valueAsNumber,
    minPercent:lower.valueAsNumber,maxPercent:upper.valueAsNumber,steps:count.valueAsNumber});
  const selectedAxes=()=>axes.map(x=>x.checked);
  let boundaryConfirmed=true;
  function setAxes(pbc){
    boundaryConfirmed=!!pbc;
    axes.forEach((x,k)=>{x.checked=!!pbc?.[k];x.indeterminate=!pbc;});
  }
  function frameAxes(){
    try{setAxes(calculatorAxes(sourceFrame()));}
    catch{setAxes(null);}
  }
  const resetBoundary=btn(t('沿用结构','Use frame'),'frame-pbc',()=>{frameAxes();changed();},'plain');
  const openBoundary=btn(t('无周期','Open'),'open-pbc',()=>{setAxes([false,false,false]);changed();},'plain');
  const bulkBoundary=btn(t('全周期','Periodic'),'bulk-pbc',()=>{setAxes([true,true,true]);changed();},'plain');
  const inputRow=row(...axes.map((x,i)=>field(letters[i],x)),resetBoundary,openBoundary,bulkBoundary);
  const command=btn(t('计算能量与力','Calculate'),'run',start);
  const stop=btn(t('取消','Cancel'),'cancel',()=>{end();say(t('已取消。','Cancelled.'));},'plain');
  stop.hidden=true;
  const loader=ref(input('file','settings-file',{accept:'.json,application/json'}),'settings-file');
  loader.hidden=true;
  const load=btn(t('载入参数','Load inputs'),'load-settings',()=>loader.click(),'plain');
  const store=btn(t('保存参数','Save inputs'),'save-settings',()=>{
    if(verify())void write('energy-settings',saveSettings(parameters(),selectedAxes()));
  },'plain');
  const reset=btn(t('恢复默认','Reset'),'reset',()=>{
    source.value='0';frameAxes();usePreset('quick');
  },'plain');
  const actions=box('ec-launch',command,stop,progress,status);
  const pressureField=field(t('外压 (GPa)','External pressure (GPa)'),pressure);
  const presetField=field(t('内置预设','Built-in preset'),preset);
  const electronics=ref(el('details','ec-details'),'electronics');
  electronics.append(el('summary','',t('如何查看电子性质？','How do I get electronic properties?')),
    note(t('这两个势只预测原子势能、力和静态应力。电子能级、带隙、态密度和电荷密度需要电子结构计算。',
      'These potentials predict potential energy, forces and static stress. Electron levels, gaps, DOS and charge density require electronic structure calculations.')),
    note(t('另存所选构型的 ExtXYZ，在「计算输入」中导入结构，选择 VASP 或 CP2K 并核对电荷、自旋与采样设置。实际计算完成后从「结果」打开对应输出文件。',
      'Save the selected geometry as ExtXYZ. In Calculation inputs, load it in VASP or CP2K and check charge, spin and sampling. Run that calculation and open its outputs in Results.')));
  const controls=box('ec-stack ec-controls',
    section(t('计算设置','Calculation setup'),field(t('结构','Structure'),source),identity,
      field(t('任务','Task'),mode),presetField,field(t('势函数','Potential'),model),modelDetails,evolution.area,
      row(el('strong','',t('周期方向','Periodic axes'))),inputRow,periodic,scanFields,
      pressureField,scanExplain,row(load,store,reset,loader),actions,info,electronics));
  const introTitle=el('h3'),introNote=note('');
  const placeholder=box('rs-card ec-idle',introTitle,introNote);
  const output=ref(box('ec-stack ec-results'),'results');
  main.append(box('ec-layout',controls,placeholder,output));
  output.hidden=true;
  const chosen=select('result-model',[]),point=select('point',[]);
  const chartMode=select('plot-field',[['pressure',t('内压','Internal pressure')],['energy','ΔE'],['enthalpy','ΔH']]);
  const summary=ref(box('ec-metrics'),'metrics'),warn=ref(box('ec-warn'),'warnings');
  const contrast=ref(box('ec-difference'),'difference'),tag=ref(note(''),'reference');
  const pin=btn(t('设为能量参考','Set reference'),'pin',()=>{
    const {model,modelDigest,charge,multiplicity,composition,pbc,energy}=result();
    session.reference={model,modelDigest,charge,multiplicity,composition,pbc,energy};drawReference();
  },'plain');
  const unpin=btn(t('清除参考','Clear reference'),'unpin',()=>{delete session.reference;drawReference();},'plain');
  const refBox=row(pin,unpin,tag);
  const plot=box('ec-plot'),sampleTable=ref(box('rs-table-box ec-grid-table'),'scan-table');
  const scanHint=ref(note(''),'sampling'),pressureReview=ref(box('ec-stack'),'pressure-review');
  const scanExport=btn(t('导出扫描 DAT','Export scan DAT'),'scan-dat',()=>void write('energy-volume',scanTable(run)),'plain');
  const chart=section(t('体积响应','Volume response'),row(chartMode,scanExport),plot,scanHint,pressureReview,sampleTable);
  const view=box('ec-structure'),siteLabel=ref(el('p','rs-count'),'atom');
  const tensor=ref(box('ec-tensor'),'tensor'),extra=el('details','ec-details');
  extra.append(el('summary','',t('应力与力平衡','Stress & force balance')),tensor);
  const order=select('order',[['force',t('力从大到小','Largest forces')],['index',t('原子顺序','Atom order')],['difference',t('力差从大到小','Largest differences')]]);
  const table=ref(box('rs-table-box ec-sites'),'sites'),pageInfo=el('span','rs-note');
  const back=btn(t('上一页','Previous'),'prev',()=>{page--;drawRows();},'plain');
  const next=btn(t('下一页','Next'),'next',()=>{page++;drawRows();},'plain');
  const pointExport=btn(t('导出结果 DAT','Export DAT'),'point-dat',()=>void write('energy-forces',pointTable(run,m,i,session.reference)));
  const xyzExport=btn(t('另存 ExtXYZ','Save ExtXYZ'),'xyz',()=>void write('energy-forces-xyz',
    energyXyz(result(),run.evolution?run.summaries[m].points[i]:undefined)),'plain');
  const playback=evolutionViewer(ui,setPoint,save&&(()=>write('energy-'+run.settings.mode,run.evolution.dat)),
    save&&(()=>write('energy-trajectory-xyz',run.evolution.extxyz)));
  const exportState=ref(note(''),'export-status');
  exportState.setAttribute('role','status');
  const jump=target=>{
    target.tabIndex=-1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  };
  const jumpScan=btn(t('查看扫描','Show scan'),'jump-scan',()=>jump(chart),'plain');
  const jumpForces=btn(t('查看原子力','Show forces'),'jump-forces',()=>jump(siteSection),'plain');
  const unitNote=ref(note(''),'lammps-equivalent');
  const intro=section(t('预测结果','Predictions'),row(chosen,point,jumpScan,jumpForces),playback.section,summary,unitNote,warn,contrast,refBox,extra,
    row(pointExport,xyzExport),exportState);
  const siteSection=section(t('逐原子力','Atomic forces'),playback.timeline,view,siteLabel,row(order,back,pageInfo,next),table,
    note(t('力和力差单位为 eV/Å，位点能单位为 eV。位点能是模型分解量。ExtXYZ 保存所选点的几何与预测值，未保留原结构的其他字段。',
      'Forces and differences in eV/Å. Site energies in eV depend on the model decomposition. ExtXYZ saves the selected geometry and predictions only.')));
  output.append(intro,chart,siteSection);
  let run,m=0,i=0,picked=-1,page=0,indices=[],viewer,worker,revision=0;
  const result=()=>run.series[m][i];
  const busy=value=>{
    stop.hidden=!value;command.disabled=value;progress.hidden=!value;
    controls.setAttribute('aria-busy',String(value));
  };
  function end(){
    worker?.terminate();worker=null;busy(false);
  }
  function clear(){
    revision++;end();playback.pause();run=null;picked=-1;
    output.hidden=true;placeholder.hidden=false;
    exportState.textContent='';
    viewer?.dispose();viewer=null;view.replaceChildren();
    for(const node of [summary,plot,table,sampleTable,contrast,tensor])node.replaceChildren();
  }
  function verify(){
    command.disabled=true;store.disabled=true;
    try{
      if(!boundaryConfirmed)throw Error(t('请明确选择三个方向是否周期。','Confirm all three periodic flags.'));
      const cfg=parameters();
      if(isEvolution(cfg.mode))checkEvolutionFrame(sourceFrame(),cfg);
      const f=calculatorFrame(sourceFrame(),selectedAxes());
      if(!isEvolution(cfg.mode)&&!f.pbc.every(Boolean)&&(cfg.mode==='scan'||cfg.externalGPa!==0))
        throw Error(t('仅三轴周期晶胞可进行体积扫描或设置非零外压。','Volume scans and nonzero pressure require a 3D periodic cell.'));
      checkWorkload(f.atoms.length,cfg);
      command.disabled=!!worker;store.disabled=!save;
      return {frame:f,settings:cfg};
    }catch(e){
      if(e.code==='seed'||e.code==='maxStep')evolution.area.querySelector('details').open=true;
      say(textError(e),true);return null;
    }
  }
  function changed(){
    clear();
    const f=sourceFrame(),bulk=boundaryConfirmed&&selectedAxes().every(Boolean);
    const name=f.atoms.length>maxSites?'':composition(f);
    identity.textContent=(name.length>72?name.slice(0,70)+'…':name)+' · '+f.atoms.length+t(' 个原子',' atoms');
    const scan=mode.value==='scan',moving=isEvolution(mode.value),md=mode.value==='nve';
    evolution.show(mode.value);
    presetField.hidden=pressureField.hidden=moving;
    // A trajectory needs one force field. Do not silently pick one on a task change.
    if(moving&&model.value==='both')model.value='';
    if(!moving&&model.value==='')model.value='both';
    bothModels.disabled=bothModels.hidden=moving;
    command.textContent=moving?(md?t('运行 NVE','Run NVE'):t('优化结构','Relax structure')):t('计算能量与力','Calculate');
    introTitle.textContent=moving?mode.selectedOptions[0].textContent:t('为当前结构计算能量与力','Evaluate the current structure');
    introNote.textContent=moving?t('保留原结构。计算后可逐帧查看受力，导出所选构型或完整轨迹。',
      'Your structure stays unchanged. Inspect forces by step, then export one geometry or the full trajectory.'):
      t('直接使用内置预设，或选择双模型比较。体积扫描可比较压缩前后的内压与静态焓。','Run a preset or compare both models. Scan the volume to examine pressure and static enthalpy under compression.');
    scanFields.hidden=!scan;
    scanExplain.hidden=!scan;
    pressure.disabled=!bulk&&pressure.valueAsNumber===0;
    periodic.textContent=bulk?t('ABC 全周期，可计算应力与静态内压。','Fully periodic. Static pressure and stress are available.'):
      t('无三维周期性时，只计算能量和力。','Only energy and forces for open or mixed boundaries.');
    modelDetails.textContent=!model.value?t('请为本次轨迹选择一种势函数。','Select a single potential for this trajectory.'):
      model.value==='both'?t('两种势使用相同的结构和周期边界。比较原子力、内压或相对能量变化，避免直接比较不同模型的绝对能量。',
        'Both potentials use the same structure and periodicity. Compare forces, pressure or relative energy changes. Absolute energies can have different reference levels.'):
      model.value==='nep89'?t('NEP89 适合快速筛选。强压缩下可能低估内压，请用 MatterSim 和参考计算交叉核对。','NEP89 is fast for screening. It can underestimate pressure under strong compression. Cross-check with MatterSim and a reference calculation.'):
      t('MatterSim 1M 适合体相与高压试算。训练压力最高至 1000 GPa，各材料精度不同。密集结构耗时较长。',
        'MatterSim 1M targets bulk and high-pressure trials. Training extends to 1000 GPa. Accuracy varies by material. Dense structures take longer.');
    if(verify())say(t('设置有效。在本机运行，不提交作业。','Ready to run locally. No job submission.'));
  }
  function fill(cfg){
    model.value=cfg.model;mode.value=cfg.mode;
    if(isEvolution(cfg.mode)){evolution.fill(cfg);cfg=presets.quick;}
    else evolution.fill();
    pressure.value=cfg.externalGPa;
    lower.value=cfg.minPercent;upper.value=cfg.maxPercent;count.value=cfg.steps;
  }
  function usePreset(key){
    preset.value=key;fill(presets[key]);changed();
  }
  preset.onchange=()=>usePreset(preset.value);
  source.onchange=()=>{frameAxes();changed();};
  for(const x of [lower,upper,count,pressure,mode,model])x.oninput=()=>{
    preset.value='custom';
    if(mode.value==='single'&&[lower,upper,count].some(v=>!v.validity.valid||lower.valueAsNumber>=upper.valueAsNumber)){
      lower.value=90;upper.value=110;count.value=9;
    }
    changed();
  };
  for(const x of axes)x.onchange=()=>{boundaryConfirmed=axes.every(y=>!y.indeterminate);changed();};
  loader.onchange=async()=>{
    const file=loader.files?.[0];loader.value='';if(!file)return;
    clear();const token=revision;
    try{
      if(file.size>=16384)throw Error(t('参数文件过大。','Parameter file too large.'));
      const cfg=readSettings(await file.text());
      if(token!==revision||signal.aborted)return;
      fill(cfg);setAxes(cfg.pbc);preset.value='custom';changed();
    }catch(e){
      if(token===revision&&!signal.aborted){verify();say(textError(e),true);}
    }
  };
  async function write(kind,text){
    playback.pause();
    const target=kind==='energy-settings'?status:exportState;
    const token=revision;
    target.textContent=t('正在另存到本机…','Saving locally…');
    try{
      const r=await save(kind,text);
      if(token===revision)target.textContent=r?.cancelled?t('已取消保存。','Save cancelled.'):t('已导出到本机。','Exported locally.');
    }catch(e){if(token===revision)target.textContent=textError(e);}
  }
  function start(){
    if(worker)return;
    clear();
    const data=verify();if(!data)return;
    progress.value=0;busy(true);say(t('正在读取内置参数…','Reading built-in parameters…'));
    try{
      const job=new win.Worker(new URL('./energy-worker.mjs',import.meta.url),{type:'module'});
      worker=job;
      job.onerror=e=>{
        if(job!==worker)return;
        e.preventDefault();end();say(t('本地计算未能启动，请检查软件安装。','Could not start the local calculation. Check the installation.'),true);
      };
      job.onmessage=({data:msg})=>{
        if(job!==worker||signal.aborted)return;
        if(msg.progress){
          const {fraction,step,count,percent,label,phase,steps}=msg.progress;
          progress.value=fraction;
          say(phase?command.textContent+' · '+step+'/'+steps+' · '+Math.floor(fraction*100)+'%':
            label+' · '+step+'/'+count+' · '+fmt(percent,5)+'% · '+Math.floor(fraction*100)+'%');
          return;
        }
        end();
        if(msg.error){say(textError({message:msg.error,english:msg.english}),true);return;}
        run=msg.result;m=0;
        i=run.evolution?run.samples.length-1:run.samples.reduce((best,p,j)=>Math.abs(p-100)<Math.abs(run.samples[best]-100)?j:best,0);
        playback.show(run);
        jumpForces.textContent=run.evolution?t('查看轨迹与原子力','Show trajectory & forces'):t('查看原子力','Show forces');
        xyzExport.textContent=run.evolution?t('另存当前帧 ExtXYZ','Save selected ExtXYZ'):t('另存 ExtXYZ','Save ExtXYZ');
        pointExport.textContent=run.evolution?t('当前帧 DAT','Selected frame DAT'):t('导出结果 DAT','Export DAT');
        chosen.replaceChildren(...run.series.map((s,k)=>new win.Option(s[0].model,String(k))));
        chosen.setAttribute('aria-label',t('结果模型','Result model'));
        chosen.disabled=run.series.length===1;
        point.replaceChildren(...(run.evolution?[]:run.samples.map((v,k)=>new win.Option('V/V₀ · '+fmt(v,9)+'%',String(k)))));
        point.setAttribute('aria-label',t('所选体积','Selected volume'));point.hidden=run.settings.mode!=='scan';
        order.options[2].disabled=!run.comparisons.length;
        if(order.options[2].disabled&&order.value==='difference')order.value='force';
        output.hidden=false;placeholder.hidden=true;
        viewer=forceView(ui,view,selectSite);
        draw();
        if(onSinglePoint && run.settings.mode==='single' && source.value==='0')onSinglePoint(run);
        say(run.evolution?playback.section.firstElementChild.textContent:t('计算完成。','Calculation complete.'));
        intro.scrollIntoView({block:'nearest'});
      };
      job.postMessage(data);
    }catch(e){end();say(textError(e),true);}
  }
  function drawReference(){
    const r=result(),ref=session.reference,difference=energyDifference(r,ref);
    unpin.hidden=!ref;
    tag.textContent=!ref?t('参考值只保留在当前工作台。','The reference stays in this workspace.'):
      ref.model+' · '+ref.composition+' · '+fmt(ref.energy,9)+' eV · '+
        (difference==null?t('模型、成分或边界不同，无法相减。','Model, composition or boundary mismatch.'):
        'ΔE = '+fmt(difference,8)+' eV');
  }
  function selectSite(index){
    if(!run||!indices.includes(index))return;
    picked=index;page=Math.floor(indices.indexOf(index)/pageSize);
    drawRows();
  }
  function sortIndices(){
    const r=result(),diff=run.comparisons[i];
    const vals=order.value==='difference'&&diff?diff.norms:r.magnitudes;
    indices=r.frame.atoms.map((_,index)=>index);
    if(order.value!=='index')indices.sort((a,b)=>vals[b]-vals[a]||a-b);
  }
  function grid(labels,rows){
    const tab=el('table','rs-table'),head=el('thead'),names=el('tr'),body=el('tbody');
    for(const name of labels)names.append(el('th','',name));
    head.append(names);
    for(const [highlight,cols] of rows){
      const tr=el('tr',highlight?'ec-picked':'');
      for(const item of cols){
        const cell=el('td');
        if(typeof item==='number'){cell.textContent=fmt(item,6);cell.title=String(item);}
        else cell.append(item);
        tr.append(cell);
      }
      body.append(tr);
    }
    tab.append(head,body);
    return tab;
  }
  function drawRows(){
    const restoreFocus=table.contains(doc.activeElement);
    const r=result(),n=r.forces.length,d=run.comparisons[i];
    viewer.update(r,picked,!!run.evolution);
    const atom=r.frame.atoms[picked];
    siteLabel.textContent='#'+(picked+1)+' '+atom.element+' · ID '+atom.id+' · |F| '+fmt(r.magnitudes[picked])+' eV/Å'+
      (d?' · |ΔF| '+fmt(d.norms[picked])+' eV/Å':'');
    const end=Math.min(n,(page+1)*pageSize),from=page*pageSize;
    pageInfo.textContent=from+1+'–'+end+' / '+n;
    back.disabled=page===0;next.disabled=end>=n;
    const rows=indices.slice(from,end).map(j=>{
      const a=r.frame.atoms[j];
      const focus=btn('#'+(j+1)+' '+a.element,'site-'+j,()=>selectSite(j),'plain');
      focus.setAttribute('aria-pressed',String(j===picked));
      return [j===picked,[focus,String(a.id),r.magnitudes[j],...(d?[d.norms[j]]:[]),...r.forces[j],r.energies[j]]];
    });
    table.replaceChildren(grid([t('原子','Atom'),'ID','|F|',...(d?['|ΔF|']:[]),'Fx','Fy','Fz',t('位点能','Site E')],rows));
    const active=table.querySelector('.ec-picked button');
    if(restoreFocus)active?.focus({preventScroll:true});
    if(active){
      const target=active.getBoundingClientRect(),box=table.getBoundingClientRect();
      if(target.top<box.top+32||target.bottom>box.bottom)table.scrollTop+=target.top-box.top-box.height/2;
    }else table.scrollTop=0;
  }
  function setPoint(k){
    if(i===k)return;
    const fromRow=sampleTable.contains(doc.activeElement);
    i=k;draw();
    if(fromRow)sampleTable.querySelector('.ec-picked button')?.focus({preventScroll:true});
  }
  function drawPlot(){
    plotScan(ui,plot,run,chartMode.value,i,setPoint);
  }
  function drawScan(){
    jumpScan.hidden=chart.hidden=run.settings.mode!=='scan';
    pressureReview.replaceChildren();
    pressureReview.hidden=true;
    if(chart.hidden)return;
    const s=run.summaries[m];
    drawPlot();
    scanHint.textContent=t('所选模型采样点中，最低静态焓位于 ','Lowest sampled static enthalpy for this model at ')+
      fmt(s.points[s.best].percent)+'%'+t(' 体积。仅供粗筛，未确定平衡体积或相变。',' volume. Screening only. No equilibrium or transition is inferred.')+
      (s.edge?t(' 最低值在区间边界。',' The minimum is on a boundary.'):'')+
      (!s.bracket?t(' 未从高到低跨过目标压力。',' No descending crossing of the target pressure.'):'');
    const locate=(k,key,label)=>btn(label,key,()=>{
      setPoint(k);
      jump(chart);
    },'plain');
    if(run.maxGap!=null){
      const k=run.maxGap;
      pressureReview.append(row(locate(k,'max-pressure-gap',t('定位最大压差','Locate peak pressure gap')),
        el('span','',fmt(run.samples[k],9)+'% · |ΔP| '+fmt(run.comparisons[k].pressure)+' GPa')));
    }
    if(s.rises.length){
      const details=box('ec-warn',el('strong','',t('体积增大时内压也升高','Pressure rises as volume increases')),
        note(t('请加密这些区间并核对参考计算。仅凭曲线无法判断失稳或相变。',
          'Sample these intervals more closely and verify with a reference calculation. The curve alone cannot establish instability or a phase change.')));
      for(const {left,right,gain} of s.rises)details.append(row(
        locate(left,'rise-start-'+left,fmt(run.samples[left],9)+'%'),
        el('span','','→'),locate(right,'rise-end-'+right,fmt(run.samples[right],9)+'%'),
        el('span','','ΔP +'+fmt(gain,5)+' GPa')));
      pressureReview.append(details);
    }
    pressureReview.hidden=!pressureReview.childElementCount;
    const rows=s.points.map((pt,k)=>{
      const go=btn(fmt(pt.percent,9)+'%','point-'+k,()=>setPoint(k),'plain');
      go.setAttribute('aria-pressed',String(k===i));
      return [k===i,[go,pt.volume,pt.energy,pt.pressure,pt.enthalpy,pt.maxForce]];
    });
    sampleTable.replaceChildren(grid(['V/V₀','Å³','E (eV)','P (GPa)','H (eV)','Fmax (eV/Å)'],rows));
  }
  function draw(){
    const r=result(),diff=run.comparisons[i];
    point.value=String(i);chosen.value=String(m);
    exportState.textContent='';
    const metric=(title,value,unit)=>box('ec-metric',el('span','',title),el('strong','',fmt(value,8)),el('small','',unit));
    summary.replaceChildren(metric(t('总势能','Potential energy'),r.energy,'eV'),
      metric(t('每原子能量','Per atom'),r.meanEnergy,'eV'),
      metric(t('最大力','Peak force'),r.maxForce,'eV/Å'),metric(t('力的均方根','RMS force'),r.rmsForce,'eV/Å'));
    const p=run.summaries[m].points[i];
    if(run.evolution){
      playback.update(p);
      if(p.kineticEnergy!=null)summary.append(metric(t('动能','Kinetic energy'),p.kineticEnergy,'eV'),
        metric(t('总能量','Total energy'),p.totalEnergy,'eV'),metric(t('总能量漂移','Energy drift'),p.energyDrift,'eV'));
      if(r.stress)summary.append(metric(t('静态内压','Static pressure'),r.pressure,'GPa'));
    }else if(r.stress)summary.append(metric(t('内压','Internal pressure'),r.pressure,'GPa'),
      metric(t('静态焓','Static H'),p.enthalpy,'eV'),metric(t('体积','Volume'),r.volume,'Å³'),
      metric(t('外压','External pressure'),run.settings.externalGPa,'GPa'));
    const unitText=potentialUnitGuide(lammpsUnits??sourceFrame().sourceUnits,r,t);
    unitNote.hidden=!unitText;
    unitNote.textContent=unitText;
    const warnings={
      dense:t('近邻数超过 NEP89 的参考设置，请复核密度。','NEP89 neighbor counts exceed its reference settings. Check the density.'),
      isolated:t('存在截断半径内没有邻居的原子。','Some sites have no neighbors within the cutoff.'),
      close:t('最近距离小于 0.6 Å，请检查过近接触。','Closest separation is below 0.6 Å. Check for close contacts.'),
      extreme:t('内压超过 1000 GPa，超出本工具的高压参考范围。','Internal pressure exceeds the 1000 GPa screening range.'),
      nonbulk:t('仅体相模型提供三维应力和内压。分子和表面预测需独立复核。','3D stress and pressure require full periodicity. Verify molecular and surface predictions independently.')
    };
    const flags=new Set(run.evolution?r.warnings:run.series.flatMap(arr=>arr.flatMap(s=>s.warnings)));
    warn.replaceChildren(...[...flags].map(k=>el('p','',(run.settings.mode==='scan'?t('扫描提醒 · ','Scan · '):'')+warnings[k])));
    for(const [index,summary] of run.summaries.entries()){
      if(!summary.rises.length)continue;
      const modelLabel=run.series[index][0].model;
      warn.append(row(el('strong','',modelLabel+' · '+t('部分区间内压随体积增大而升高','Pressure rises with volume in part of the scan')),
        btn(t('检查区间','Inspect intervals'),'review-rise-'+index,()=>{
          m=index;i=summary.rises[0].left;draw();jump(pressureReview);
        },'plain')));
    }
    warn.hidden=!warn.childElementCount;
    contrast.hidden=!diff;contrast.replaceChildren();
    if(diff){
      const difference=t('模型间力差 RMS ','Force difference RMS ')+fmt(diff.rms)+' eV/Å'+
        (diff.pressure!=null?' · |ΔP| '+fmt(diff.pressure)+' GPa':'');
      contrast.append(el('strong','',difference),
        row(btn(t('定位最大力差','Locate largest difference')+' #'+(diff.index+1),'diff-site',()=>{selectSite(diff.index);jump(siteSection);},'plain'),
          el('span','',fmt(diff.max)+' eV/Å')),
        note(t('两种势的能量零点不同。分歧只能提示需复核的位置，不能当作误差估计。',
          'Energy zeros differ by model. Disagreement flags sites for review and does not estimate error.')));
    }
    tensor.replaceChildren(note('ΣF = ['+r.netForce.map(x=>fmt(x,5)).join(', ')+'] eV/Å'+
      (r.minDistance!=null?' · '+t('最近距离 ','Nearest distance ')+fmt(r.minDistance)+' Å':'')));
    if(r.stress){
      tensor.append(note(t('静态应力 σ (eV/Å³)，拉伸为正。内压取 −tr(σ)/3，压缩为正。',
        'Static stress σ (eV/Å³), tensile positive. Pressure is −tr(σ)/3, compressive positive.')),
        box('ec-matrix',grid(['','x','y','z'],r.stress.map((line,k)=>[false,['xyz'[k],...line]]))));
    }
    drawReference();drawScan();sortIndices();selectSite(run.evolution&&picked>=0?picked:r.maxIndex);
  }
  chosen.onchange=()=>{m=Number(chosen.value);draw();};
  point.onchange=()=>setPoint(Number(point.value));
  chartMode.setAttribute('aria-label',t('曲线指标','Curve metric'));chartMode.onchange=drawPlot;
  order.setAttribute('aria-label',t('原子排序','Atom order'));
  order.onchange=()=>{sortIndices();selectSite(picked);};
  pointExport.disabled=xyzExport.disabled=scanExport.disabled=!save;
  signal.addEventListener('abort',clear,{once:true});
  frameAxes();usePreset('quick');
  panel.showModal();return panel;
}
