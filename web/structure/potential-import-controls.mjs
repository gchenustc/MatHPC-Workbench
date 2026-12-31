import {velocityFrame} from './potential-velocity.mjs';
import {potentialFormat} from './potential-structure-io.mjs';

// These declarations belong to the selected File objects. A new selection
// must never inherit a type map, a POTIM, or an old companion velocity file.
export function structureControls(ui,reload,invalidate,{endpoint=false}={}){
  const {tr,ref,el,field,select,input,btn,row}=ui;
  const node=ref(el('details','pw-fold pw-import'),'structureDetails');
  node.hidden=true;
  const title=el('summary','',tr('结构与速度','Structure and velocities'));
  const box=el('div','pw-pair');
  const units=select('structureUnits',[['file',tr('按文件','From file')],...['metal','real','si','cgs','electron','micro','nano'].map(k=>[k,k])],'file');
  const axes=select('structureBoundary',[['file',tr('按文件','From file')],...['ppp','ppf','pfp','fpp','pff','fpf','ffp','fff'].map(k=>[k,k.split('').join(' ')])],'file');
  const types=input('text','structureTypes',{placeholder:'1=Si, 2=O'});
  const potim=input('number','structurePotim',{min:0,step:'any',placeholder:'POTIM'});
  const ignore=input('checkbox','ignoreVelocities');
  const side=input('file','velocityFile',{hidden:true,accept:'.xyz,.extxyz'});
  const sideUnit=select('sideUnit',[['',tr('请选择单位','Choose units')],['bohr/au_t','bohr/au_t'],['angstrom/fs','Å/fs'],['angstrom/ps','Å/ps'],['nm/ps','nm/ps'],['m/s','m/s']],'');
  const sideInfo=el('span','pw-sub');
  const choose=btn(tr('配对速度 XYZ','Attach velocity XYZ'),'chooseVelocity',()=>side.click(),'plain');
  const remove=btn(tr('移除','Remove'),'removeVelocity',()=>{side.value='';dirty();},'plain');
  const apply=btn(tr('应用并读取','Apply and read'),'applyStructureInfo',reload,'plain');
  const sideControl=field(tr('速度 XYZ 单位','Velocity XYZ units'),sideUnit);
  const companion=row(choose,side,sideInfo,remove);
  const note=el('p','pw-sub',tr('核对原子顺序、步号和时间。扩展 XYZ 须有速度列。','Check atom order, step and time. ExtXYZ needs velocity columns.'));
  note.title=tr('普通 XYZ 按行读取速度。仅一份文件有 ID 时须从 1 依次编号。按帧头的步号和时间配对。单帧均未标注时，请手动确认对应。',
    'Plain XYZ vectors follow row order. IDs in only one file must follow row numbers from 1. Steps and times must match the frame headers. Check alignment if both single frames have neither.');
  const state=el('span','pw-sub');
  let files=[];
  function visibility(){
    const has=!!side.files?.length;
    sideInfo.textContent=has?side.files[0].name:'';
    sideControl.hidden=note.hidden=remove.hidden=!has||ignore.checked;
    companion.hidden=files.length!==1||ignore.checked;
  }
  function dirty(){
    visibility();invalidate();
    state.textContent=tr('设置已变更，请重新读取。','Settings changed. Reload to apply.');
  }
  for(const c of [side,units,axes,types,potim,ignore,sideUnit])c.addEventListener(c.type==='number'||c.type==='text'?'input':'change',dirty);
  node.append(title,box,companion,note,row(apply,state));
  // Reversing a pair changes the labels, never the file-specific controls.
  if(endpoint){
    node.dataset.rs='endpointDetails';
    for(const control of [units,axes,types,potim,ignore,side,sideUnit,choose,remove,apply]){
      const key=control.dataset.rs;
      control.dataset.rs=control===apply?'applyEndpointInfo':'endpoint'+key.replace(/^structure/,'').replace(/^./,c=>c.toUpperCase());
    }
  }
  function syncFiles(next){
    files=next;
    node.hidden=!files.length;
    box.replaceChildren();
    const kinds=next.map(f=>potentialFormat(f.name));
    if(kinds.some(k=>k.startsWith('lammps')))box.append(
      field(tr('LAMMPS 单位制','LAMMPS units'),units,tr('metal 为 Å/ps，real 为 Å/fs。','metal uses Å/ps, real uses Å/fs.')),
      field(tr('边界 · X Y Z','Boundary · X Y Z'),axes,tr('p 周期，f 非周期。','p periodic, f non-periodic.')),
      field(tr('类型 → 元素','Type → element'),types));
    if(kinds.includes('poscar'))box.append(field(tr('源步长 (fs)','Source step (fs)'),potim,tr('仅 Direct 速度需要。','Only for Direct velocities.')));
    box.append(field(tr('仅使用坐标','Ignore velocities'),ignore),sideControl);visibility();
  }
  return {node,
    bind(next,label=''){
      title.textContent=(label?label+' · ':'')+tr('结构与速度','Structure and velocities');
      if(files.length===next.length&&next.every((file,i)=>file===files[i]))return;
      syncFiles(next);
    },
    options(){
      state.textContent='';
      const sidecar=ignore.checked?undefined:side.files?.[0];
      if(sidecar&&(!sidecar.size||sidecar.size>32*1024*1024))throw Error(tr('速度文件须非空且不超过 32 MiB。','Choose a nonempty velocity file up to 32 MiB.'));
      return {units:units.value,boundary:axes.value,types:types.value,potim:potim.value,ignore:ignore.checked,sidecar,sideUnit:sideUnit.value};
    }
  };
}

// A frame passed by another editor has no File object to reload. Keep the
// original Direct vectors outside the mutable form and outside queued jobs.
export function directFrameControls(ui,original,positions,replace){
  const {tr,ref,el,field,input,btn,row}=ui;
  const node=ref(el('details','pw-fold pw-import'),'sourceDirect');
  const summary=ref(el('summary'),'sourceDirectToggle');
  const step=input('number','sourcePotim',{min:0,step:'any',placeholder:'POTIM'});
  const status=ref(el('span','pw-sub'),'sourceDirectStatus');
  status.setAttribute('role','status');
  let pending=false;
  function label(){
    summary.textContent=tr('Direct 初速','Direct velocities')+' · '+
      (pending?tr('待确认','Pending'):step.value?step.value+' fs':tr('未采用','Off'));
  }
  function update(next,dirty,message='',error=false){
    pending=dirty;
    step.setAttribute('aria-invalid',String(error));
    status.textContent=message;
    status.classList.toggle('rs-problem',error);
    label();
    replace(next);
  }
  function apply(){
    let normalized;
    try {normalized=velocityFrame(original,{potim:step.value});}
    catch(e){
      const msg=step.valueAsNumber>0?(ui.english?e.english??e.message:e.message):
        tr('请填写大于零的原始 POTIM。','Enter a positive source POTIM.');
      update(positions,true,msg,true);step.focus();return;
    }
    update(normalized,false,tr('已换算为 Å/fs。','Converted to Å/fs.'));
  }
  step.addEventListener('input',()=>update(positions,true,tr('请应用或仅用坐标。','Apply or use positions only.')));
  step.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();apply();}
  });
  const discard=btn(tr('仅用坐标','Positions only'),'positionsOnly',()=>{
    step.value='';update(positions,false);
  },'plain');
  node.append(summary,field(tr('源 POTIM (fs)','Source POTIM (fs)'),step,
    tr('使用生成该帧的原始时间步长，不能用新任务步长代替。','Use the original step that produced this frame, independent of the new MD step.')),
    row(btn(tr('应用初速','Apply velocities'),'applyDirect',apply,'plain'),discard),status);
  node.hidden=true;label();
  return {node,get pending(){return pending&&!node.hidden;}};
}
