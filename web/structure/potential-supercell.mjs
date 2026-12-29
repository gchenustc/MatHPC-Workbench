import {buildSupercell,knownPeriodicAxes} from './geometry-edit.mjs';
import {calculatorFrame,maxSites} from './energy-calculator.mjs';

const fail=(zh,en)=>{throw Object.assign(new RangeError(zh),{en});};
const directions=['a','b','c'];

// Always plan from the imported cells. No atom arrays are allocated while editing.
export function supercellPlan(frames,repeats){
  if(!Array.isArray(frames)||!frames.length||frames.some(f=>!Array.isArray(f?.atoms)||!f.atoms.length))
    fail('请先选择结构。','Choose a structure first.');
  if(!Array.isArray(repeats)||repeats.length!==3||!directions.every((_,i)=>Number.isSafeInteger(repeats[i])&&repeats[i]>=1))
    fail('三个倍数都须为正整数。','Enter a positive integer on each axis.');
  const axes=directions.map((_,i)=>frames.every(f=>!!f.cell&&knownPeriodicAxes(f)[i]));
  const unsupported=directions.filter((_,i)=>repeats[i]>1&&!axes[i]);
  if(unsupported.length)fail(unsupported.join('、')+' 轴未确认周期性，倍数须为 1。',
    'No confirmed periodic boundary along '+unsupported.join(', ')+'. Use 1.');
  const copies=repeats.reduce((x,y)=>x*y,1);
  if(frames.some(f=>copies>Math.floor(maxSites/f.atoms.length)))
    fail('每份结构最多 10,000 个原子，请减小倍数。','Reduce repetitions to stay within 10,000 atoms per structure.');
  return {axes,counts:frames.map(f=>f.atoms.length*copies),copies,changed:copies>1};
}

export function supercellFrames(frames,repeats){
  if(!supercellPlan(frames,repeats).changed)return frames;
  return frames.map(frame=>{
    // Example structures can have implicit IDs. Assign those before tiling so
    // the first cell and the copies never have colliding or missing IDs.
    const source=frame.atoms.every(a=>a.id==null)?
      {...frame,atoms:frame.atoms.map((a,i)=>({...a,id:i+1}))}:frame;
    const expanded=buildSupercell(source,repeats).frame;
    for(const atom of expanded.atoms)if(Array.isArray(atom.velocity))atom.velocity=atom.velocity.slice();
    calculatorFrame(expanded);
    return expanded;
  });
}

export function openSupercell(ui,parent,frames,repeats,apply,limits=[],hasConstraints=false){
  const {tr,el,ref,btn,field,input,row}=ui;
  const {panel,main}=ui.dialog('pw pw-supercell',tr('结构超胞','Supercell'),
    tr('按原始晶胞重复','Repeat the original cell'),parent);
  panel.querySelector('h2').dataset.glyph='cube';
  const {axes}=supercellPlan(frames,[1,1,1]);
  const group=el('div','pw-cell-axes');
  const controls=directions.map((axis,i)=>{
    const control=input('number','repeat-'+axis,{value:repeats[i],min:1,max:maxSites,step:1,required:true,disabled:!axes[i]});
    const tip=axes[i]?tr('沿晶格矢量 '+axis+' 重复的次数。','Repeat count along lattice vector '+axis+'.'):
      tr('此方向须在所有输入中都已确认为周期轴。','This axis must be periodic in every input.');
    group.append(field(axis+tr(' 轴',' axis'),control,tip));return control;
  });
  const preview=ref(el('div','pw-cell-summary'),'supercellSummary');
  preview.setAttribute('role','status');
  const error=ref(el('div','pw-message'),'supercellError');
  error.setAttribute('role','alert');
  const clear=input('checkbox','clearCellConstraints');
  clear.addEventListener('change',refresh);
  const reset=btn(tr('恢复原结构','Reset repeats'),'supercellReset',()=>{
    for(const c of controls)c.value='1';refresh();
  },'plain');
  const confirm=btn(tr('应用','Apply'),'applySupercell',()=>{
    if(confirm.disabled)return;
    try{
      const next=values();
      apply(next,supercellFrames(frames,next));
      panel.close();
    }catch(e){warn(e);}
  },'primary');
  const values=()=>controls.map(c=>c.valueAsNumber);
  const warn=e=>{
    error.textContent=ui.english?(e.en||e.english||'Check the cell and atomic coordinates.'):e.message;
    error.hidden=false;confirm.disabled=true;
  };
  function refresh(){
    preview.replaceChildren();error.hidden=true;error.textContent='';
    const next=values();
    controls.forEach((control,i)=>control.setAttribute('aria-invalid',String(!Number.isSafeInteger(next[i])||next[i]<1)));
    try{
      const {counts,copies}=supercellPlan(frames,next);
      const first=frames[0];
      preview.append(el('strong','',first.atoms.length+' → '+counts[0]+tr(' 个原子',' atoms')),
        el('span','pw-chip','× '+copies));
      // An incompatible endpoint can be moved to the first slot. Reset
      // remains available even if that structure has no lattice at all.
      if(first.cell){
        const lengths=first.cell.map((v,i)=>Number((Math.hypot(...v)*next[i]).toFixed(4)));
        preview.append(el('div','pw-sub','a · b · c   '+lengths.join(' × ')+' Å'));
      }
      if(frames.length>1)preview.append(el('div','pw-sub',
        tr('以上为首份结构，共 '+frames.length+' 份同步扩胞。','First structure shown. Applies to all '+frames.length+' inputs.')));
      const over=limits.filter(({maxAtoms})=>counts.some(n=>n>maxAtoms));
      if(over.length)preview.append(el('div','pw-cell-warning',tr('超过模型上限 · ','Model limit exceeded · ')+
        over.map(x=>x.name+' ('+x.maxAtoms+')').join(', ')));
      confirm.disabled=next.every((n,i)=>n===repeats[i])||(hasConstraints&&!clear.checked);
    }catch(e){warn(e);}
  }
  group.addEventListener('input',refresh);group.addEventListener('change',refresh);
  group.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();confirm.click();}});
  main.append(group,preview,error);
  if(axes.some(v=>!v))main.append(el('div','pw-sub',tr('仅可沿已确认的周期轴重复。','Only confirmed periodic axes can be repeated.')));
  main.append(el('div','pw-sub',tr('保留导入的速度和固定标记，原文件不变。',
    'Imported velocities and fixed flags are kept. The original file is unchanged.')));
  if(hasConstraints)main.append(field(tr('清除当前手动约束及草稿','Clear manual constraints and drafts'),clear,
    tr('原子编号和几何关系可能改变，应用后请重新添加约束。','Atom indices or geometry may change. Recreate constraints after applying.')));
  main.append(row(reset,confirm));
  refresh();panel.showModal();controls.find(c=>!c.disabled)?.select();
}
