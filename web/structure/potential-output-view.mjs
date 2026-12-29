import {outputOptions,outputPresets,outputSelection,outputTableSelection,supportsStageEnds,saveOutput,outputStructure} from './potential-output.mjs';
import {setNote} from './research-ui.mjs';
import {fileSaveMessage,saveReceipt} from './save-receipt.mjs';

const message=(ui,error)=>ui.english&&error.english?error.english:error.message;
export function outputControls(ui,{packet,changed,initial}={}){
  const {el,ref,field,input,select,tr}=ui,after=!!packet;
  const node=ref(el(after?'div':'details',after?'pw-form':'pw-fold'),'outputSettings');
  const title=el('summary'),body=el('div','pw-form pw-output-body');
  if(!after)node.append(title);
  node.append(body);
  const names={compact:tr('精简','Compact'),standard:tr('标准','Standard'),detailed:tr('详细','Detailed'),custom:tr('自定义','Custom')};
  const descriptions={
    compact:tr('每条轨迹末帧的结构和热力学数据。','Last geometry and thermodynamics of each trajectory.'),
    standard:tr('轨迹、可用速度、热力学、收敛记录和专项分析。','Trajectory, available velocities, thermodynamics, convergence and analysis.'),
    detailed:tr('标准内容加原子力、逐原子表和可用的应力张量。','Standard plus forces, site tables and available stress tensors.'),
    custom:tr('每条轨迹单独计数，间隔 1 表示每帧。','Sample each trajectory separately. A stride of 1 includes every frame.')
  };
  let defaults;
  try{defaults=outputOptions(initial);}catch{defaults=outputOptions();}
  const level=select('outputLevel',Object.entries(names),defaults.level);
  const hint=ref(el('p','pw-sub'),'outputHint'),custom=el('div','pw-form');
  body.append(field(tr('输出内容','Output detail'),level),hint,custom);
  const controls={},grid=el('div','pw-output-grid'),checks=el('div','pw-output-grid');
  function control(key,label,items){
    const id='out'+key[0].toUpperCase()+key.slice(1);
    const c=controls[key]=items?select(id,items):typeof defaults[key]==='boolean'?input('checkbox',id)
      :input('number',id,{min:1,max:30000,step:1,placeholder:key==='last'?tr('最后一帧','Last'):''});
    const w=field(label,c);
    (c.type==='checkbox'?checks:grid).append(w);
    return c;
  }
  const scopes=[['all',tr('全部已存帧','All saved frames')],['ends',tr('每条轨迹首尾','Trajectory endpoints')],['final',tr('每条轨迹末帧','Last per trajectory')],
    ['stageEnds',tr('各阶段末帧','Last per MD stage')],
    ['range',tr('指定范围','Frame range')]];
  if(after)scopes.unshift(['current',tr('当前帧','Current frame')]);
  control('scope',tr('帧范围','Frame scope'),scopes);
  const stageOption=controls.scope.querySelector('[value="stageEnds"]');
  let restoreStages=false;
  function setTask(mode){
    const enabled=supportsStageEnds(mode);
    if(enabled===!stageOption.disabled)return;
    stageOption.hidden=stageOption.disabled=!enabled;
    if(!enabled&&controls.scope.value==='stageEnds'){
      restoreStages=true;
      controls.scope.value='all';
    }else if(enabled&&restoreStages)controls.scope.value='stageEnds';
    update();
  }
  control('format',tr('结构格式','Structure format'),[
    ['extxyz',tr('扩展 XYZ','Extended XYZ')],['poscar','VASP · POSCAR'],['data','LAMMPS · data'],['cp2k','CP2K · SUBSYS'],
    ['cif','CIF'],['pdb','PDB'],['xyz',tr('普通 XYZ','Plain XYZ')]]);
  control('units',tr('LAMMPS 单位制','LAMMPS units'),[['metal','metal · Å/ps'],['real','real · Å/fs']]);
  control('first',tr('起帧（从 1 开始）','First frame (1-based)'));
  control('last',tr('末帧（含）','Last frame (inclusive)'));
  control('every',tr('轨迹间隔（帧）','Trajectory stride'));
  control('thermalEvery',tr('数据表间隔（帧）','Table stride'));
  control('includeLast',tr('保留轨迹末帧','Include trajectory ends'));
  control('structures',tr('结构与轨迹','Structures'));
  control('atomTable',tr('逐原子表','Site table'));
  control('velocity',tr('速度','Velocities'));
  control('forces',tr('原子力','Forces'));
  control('thermo',tr('热力学','Thermodynamics'));
  control('convergence',tr('收敛记录','Convergence'));
  control('stress',tr('应力张量','Stress tensor'));
  control('properties',tr('专项分析','Analysis tables'));
  const note=el('p','pw-sub');
  custom.append(grid,checks,note);
  body.append(el('p','pw-sub',tr('仅决定导出副本的内容。完整结果包和计算采样保持不变。','Applies to exported copies. Full results and simulation sampling stay intact.')));
  const show=(key,on)=>{controls[key].parentElement.hidden=!on;};
  function fill(values){
    for(const [k,c] of Object.entries(controls)){
      if(c.type==='checkbox')c.checked=values[k];else c.value=values[k]??'';
    }
  }
  function update(event){
    const mode=level.value,range=controls.scope.value==='range',stride=range||controls.scope.value==='all';
    const structure=controls.structures.checked,sites=structure||controls.atomTable.checked;
    custom.hidden=mode!=='custom';
    title.textContent=tr('输出设置','Output settings')+' · '+names[mode];
    if(event?.target===controls.scope||event?.target===level)restoreStages=false;
    hint.textContent=mode==='custom'&&controls.scope.value==='stageEnds'
      ?tr('每个阶段仅取结束时的已存帧。','Keep only the saved frame at the end of each stage.')
      :descriptions[mode];
    show('first',range);show('last',range);show('includeLast',stride);
    show('format',structure);show('units',structure&&controls.format.value==='data');
    show('every',stride&&sites);
    show('thermalEvery',stride&&['thermo','convergence','stress','properties'].some(k=>controls[k].checked));
    show('velocity',sites);show('forces',sites);
    const notes={
      poscar:tr('按元素重排坐标和速度。需三维周期晶胞。','Groups positions and velocities by element. Requires a 3D periodic cell.'),
      data:tr('使用 atomic 原子样式和标准原子量，按行编号。','Atomic style with standard masses and sequential IDs.'),
      cp2k:tr('导出 SUBSYS 内的几何片段。速度采用原子单位。','Exports a SUBSYS geometry fragment. Velocities use atomic units.'),
      xyz:tr('仅保留元素和笛卡尔坐标。','Plain XYZ contains elements and Cartesian positions only.'),
      pdb:tr('用于查看结构。格式会限制精度。','For visualization. PDB limits coordinate precision.'),
      cif:tr('仅适用于三维周期晶胞。','Requires a 3D periodic cell.'),
      extxyz:tr('将可用的晶胞、边界及所选原子字段保存在同一个轨迹文件中。','Keeps cell, boundary and selected site fields together when available.')
    };
    const format=controls.format.value;
    const side=structure&&((format!=='extxyz'&&controls.forces.checked)
      ||(['xyz','cif','pdb'].includes(format)&&controls.velocity.checked));
    note.textContent=(structure?notes[format]:'')+(side?
      tr('格式不支持的所选向量另存为 atoms.dat。',' Unsupported vectors go to atoms.dat.'):'')+
      ((side||controls.atomTable.checked)&&controls.velocity.checked?
        tr('逐原子表速度用 Å/fs。',' Site table velocities use Å/fs.'):'');
    if(event)changed?.();
  }
  function read(){
    if(level.value!=='custom')return outputOptions({level:level.value});
    const values={level:'custom'};
    for(const [k,c] of Object.entries(controls)){
      values[k]=c.type==='checkbox'?c.checked:c.type==='number'?
        (c.parentElement.hidden?outputPresets.standard[k]:k==='last'&&!c.value&&!c.validity.badInput?null:c.valueAsNumber):c.value;
    }
    if(!values.structures&&!values.atomTable)values.velocity=values.forces=false;
    return outputOptions(values);
  }
  fill(defaults);
  level.onchange=e=>{if(level.value!=='custom')fill(outputPresets[level.value]);update(e);};
  for(const c of Object.values(controls))c.addEventListener(c.type==='number'?'input':'change',update);
  setTask(packet?.settings.mode);
  update();
  return {node,level,read,custom,setTask};
}

export function showOutputDialog(ui,p,{current,tables,write,signal,parent,notify}){
  const {btn,el,field,ref,input,tr,win}=ui;
  const {panel,main}=ui.dialog('pw pw-output-dialog',tr('自选输出','Export selection'),
    tr('当前帧 ','Current frame ')+(current+1)+' / '+p.rows.length,parent);
  const choices=outputControls(ui,{packet:p,initial:p.settings.output,changed:refresh});
  const summary=ref(el('p','pw-output-preview'),'exportSummary');
  summary.setAttribute('role','status');
  const notice=ref(el('p','pw-message'),'exportNotice');notice.hidden=true;notice.setAttribute('role','status');
  const groups=el('details','pw-fold'),columns=new Map(),props=new Map();
  groups.append(el('summary','',tr('选择数据表和列','Choose tables and columns')),
    el('p','pw-sub',tr('含 frame 的表按数据表间隔抽取，帧索引从 0 开始。频谱等整段统计保留完整范围。','Tables with a frame column use the table stride and zero-based indices. Aggregate data such as spectra keeps its full range.')));
  for(const [key,t] of Object.entries(tables)){
    if(key==='frames')continue;
    const line=el('details','pw-fold'),header=el('summary','',key+'.dat');
    const core=['thermo','convergence','stress'].includes(key);
    if(!core){
      const enabled=input('checkbox','outTable-'+key,{checked:true});props.set(key,enabled);
      header.replaceChildren(key==='input_velocities'
        ?field(tr('导入初速 · Å/fs','Imported velocities · Å/fs'),enabled,tr('第 1 帧处理前的逐原子速度。','Per-site velocities before processing the first frame.'))
        :field(key+'.dat',enabled));
      enabled.onchange=refresh;
    }
    const fields=el('div','pw-output-grid'),items=new Map();
    for(const c of t.columns){
      const check=input('checkbox','outColumn-'+key+'-'+c,{checked:true,disabled:c==='frame'});
      check.onchange=refresh;
      const label=key==='displacement'&&c==='pressure_GPa'&&!t.columns.includes('target_GPa')
        ?tr('目标压力 · target_GPa','Target pressure · target_GPa'):c;
      items.set(c,check);fields.append(field(label,check));
    }
    line.append(header,fields);groups.append(line);columns.set(key,{line,items});
  }
  const buttons=el('div','rs-row pw-output-actions');
  const single=btn(tr('只存当前结构','Save current structure'),'exportCurrent',()=>run(true),'plain');
  const save=btn(tr('导出 ZIP','Export ZIP'),'exportZip',()=>run(false),'primary');
  buttons.append(single,save);
  const footer=el('footer','pw-output-footer');
  footer.append(summary,notice,buttons);
  main.append(choices.node,groups);panel.append(footer);
  function tableEnabled(key,plan){
    if(key==='input_velocities')return plan.inputVelocity;
    return props.has(key)?plan.o.properties:plan.o[key];
  }
  function selection(o,plan=outputSelection(p,o,current)){
    if(o.level!=='custom')return {current,tables};
    const properties=[...props].filter(([k,c])=>c.checked&&tableEnabled(k,plan)).map(([k])=>k);
    const selected={};
    for(const [k,{items}] of columns){
      if(!tableEnabled(k,plan)||props.has(k)&&!props.get(k).checked)continue;
      const keep=[...items].filter(([,c])=>c.checked).map(([key])=>key);
      if(!keep.some(c=>c!=='frame'))throw Error(tr('每张选中的数据表至少需要一列。','Choose at least one data column per selected table.'));
      selected[k]=keep;
    }
    return {current,tables,properties,columns:selected};
  }
  let busy=false;
  function refresh(){
    if(busy)return;
    setNote(notice,'');save.disabled=single.disabled=true;summary.textContent='';
    groups.hidden=choices.level.value!=='custom';
    try{
      const o=choices.read();
      const plan=outputSelection(p,o,current);
      for(const [key,{line}] of columns)line.hidden=!tableEnabled(key,plan);
      single.hidden=!o.structures;
      single.disabled=!o.structures;
      single.title=tr('仅写当前结构文件，使用格式原生支持的字段。','One structure file with fields supported by the chosen format.');
      const {properties}=selection(o,plan);
      const data=outputTableSelection(plan,tables,{properties});
      const note=[];
      if(o.structures||o.atomTable)note.push(plan.trajectory.length+tr(' 个结构帧',' geometry frames'));
      if(data.frames.length)note.push(data.frames.length+tr(' 个数据帧',' table frames'));
      if(data.aggregate.length)note.push(data.aggregate.length+tr(' 张独立表',' standalone tables'));
      if(!note.length)throw Error(tr('没有可导出的数据，请改选结构或其他表格。','No matching data. Choose structures or other tables.'));
      if(o.velocity&&!plan.hasVelocity)note.push(tr('无速度','No velocities'));
      if(o.stress&&!plan.hasStress)note.push(tr('无应力张量','No stress tensor'));
      summary.textContent=note.join(' · ');save.disabled=false;
    }catch(e){setNote(notice,message(ui,e),true);}
  }
  async function run(one){
    if(busy)return;
    busy=save.disabled=single.disabled=main.inert=true;
    setNote(notice,tr('正在保存…','Saving…'));
    let note='',failed=false;
    try{
      const o=choices.read();
      let reply;
      if(one){
        const item=outputStructure(p,current,o);
        reply=await write(item.name,item.text);
      }else reply=await saveOutput(p,o,selection(o),win);
      if(!panel.open||signal?.aborted)return;
      note=fileSaveMessage(reply,tr);
      if(saveReceipt(reply,tr)==='saved'){
        panel.close();
        notify?.(note);
      }
    }catch(e){
      failed=e.name!=='AbortError';
      note=failed?message(ui,e):tr('已取消。','Cancelled.');
    }finally{
      busy=main.inert=false;
      if(panel.open&&!signal?.aborted){
        refresh();
        if(note)setNote(notice,note,failed);
      }
    }
  }
  const close=()=>panel.close();
  signal?.addEventListener('abort',close,{once:true});
  panel.addEventListener('close',()=>signal?.removeEventListener('abort',close),{once:true});
  refresh();panel.showModal();choices.level.focus();
  return panel;
}
