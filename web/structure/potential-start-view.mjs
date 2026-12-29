import {resultInputFrame} from './potential-results.mjs';
import {fileSaveMessage} from './save-receipt.mjs';
import {completeVelocities} from './potential-velocity.mjs';
import {matchesEnsembleTimeline} from './potential-ensemble-settings.mjs';
import {atomicWeight} from './atomic-weights.mjs';
import {writeXyz} from './md.mjs';
import {prettyNumber as fmt,setNote} from './research-ui.mjs';

// A trajectory sampled from the middle of a run is not evidence of its start.
// Restrict start labels to integrators with a documented initial observation.
const dynamics=new Set(['nve','nvt','npt','ensembleRun','seedReplicas','protocol','ramp','anneal','load','quench']);
export function velocityStart(p,segment=0){
  const first=p.segments[segment]?.start,row=p.rows[first];
  const driver=p.settings.mode==='trajectoryWatch'&&segment===0;
  if(!(driver||dynamics.has(p.settings.mode))||!row||row.timeFs==null||!completeVelocities(row.frame))return null;
  const source=p.settings.start??'fresh';
  if(source==='resume'?!matchesEnsembleTimeline(p):row.timeFs!==0||row.step!==0)return null;
  if(!['velocities','previous','resume','fresh'].includes(source))return null;
  const temperature=p.settings.initialK??p.settings.stages?.[0]?.temperature??p.settings.temperature;
  if(source==='fresh'){
    if(temperature===0&&row.frame.atoms.every(a=>a.velocity.every(v=>v===0)))return {source:'rest',first,row};
    if(!(temperature>0))return {source:'recorded',first,row};
  }
  return {source,first,row};
}
export function velocityStartLabel(tr,source){
  switch(source){
    case 'velocities':return tr('初速 · 导入','Velocities · imported');
    case 'previous':return tr('初速 · 上一段','Velocities · previous');
    case 'resume':return tr('初速 · 断点','Velocities · restart');
    case 'rest':return tr('初速 · 静止','Velocities · at rest');
    case 'recorded':return tr('初速 · 起步帧','Velocities · first frame');
    case 'fresh':return tr('初速 · 温度采样','Velocities · thermal');
  }
}
export function velocityStats(frame){
  let total=0,peak=-1,site=0;
  const sum=[0,0,0];
  frame.atoms.forEach((a,i)=>{
    const m=atomicWeight.get(a.element),speed=Math.hypot(...a.velocity);
    if(speed>peak){peak=speed;site=i;}
    total+=m;
    for(let j=0;j<3;j++)sum[j]+=m*a.velocity[j];
  });
  return {peak,site,center:total>0?Math.hypot(...sum)/total:null};
}
function actualFrame(row){
  const {frame}=row;
  return {...structuredClone(frame),velocityUnit:'angstrom/fs',timeFs:row.timeFs,step:row.step};
}

export function showVelocityStart(ui,p,state,{write,base,reuse,signal}){
  const {tr,el,ref,row,btn,input,select,field}=ui;
  const {first,row:record,source}=state;
  const original=first===0?resultInputFrame(p):null;
  const applied=actualFrame(record),n=applied.atoms.length;
  const appliedName=tr('第 ','Step ')+record.step+tr(' 步','');
  const {panel,main,actions,signal:closed}=ui.dialog('pw pw-velocity-start',velocityStartLabel(tr,source),
    tr('笛卡尔分量','Cartesian components')+' · Å/fs');
  actions.querySelector('button').dataset.rs='closeVelocities';
  signal?.addEventListener('abort',()=>panel.close(),{once:true,signal:closed});
  const choices=[['used',appliedName]];
  if(original)choices.push(['input',tr('导入值','Imported')]);
  const choice=select('velocitySnapshot',choices,'used');
  const head=el('div','pw-between');
  const atom=input('number','velocitySite',{min:1,max:n,value:1,step:1});
  atom.setAttribute('aria-label',tr('原子序号','Atom row'));
  const label=ref(el('strong','rd-key'),'velocityIdentity');
  const prev=btn('‹','previousVelocity',()=>move(site-1),'plain');
  const next=btn('›','nextVelocity',()=>move(site+1),'plain');
  prev.setAttribute('aria-label',tr('上一个原子','Previous atom'));
  next.setAttribute('aria-label',tr('下一个原子','Next atom'));
  const nav=row(prev,atom,el('span','pw-sub','/ '+n),next);
  head.append(label,nav);
  const comparison=ref(el('table','pw-vectors'),'velocityComponents');
  const titles=el('tr');
  for(const name of ['Å/fs',...(original?[tr('导入值','Imported')]:[]),appliedName]){
    const cell=el('th','',name);cell.scope='col';titles.append(cell);
  }
  const tbody=el('tbody');
  comparison.append(el('thead'),tbody);comparison.tHead.append(titles);
  const metrics=ref(el('div','pw-velocity-stats'),'velocityStats');
  const note=ref(el('p','pw-sub'),'velocityTreatment');
  if(source==='velocities'&&!original)
    note.textContent=tr('该结果没有记录处理前的速度，仅显示实际起步值。','The original velocities were not recorded. Only the actual starting values are available.');
  else if(source==='resume')
    note.textContent=tr('续算首帧，沿用断点速度。','First frame of this segment, using the checkpoint velocities.');
  else if(source==='rest')
    note.textContent=tr('初温为 0 K，所有原子从静止开始。','At 0 K all atoms start at rest.');
  else if(source==='recorded')
    note.textContent=tr('仅有起步帧速度记录，未确认初速来源。','Only starting velocities are available. Their origin is unconfirmed.');
  else if(source==='fresh')
    note.textContent=tr('按初温采样，表中是实际起步值。','Sampled by temperature. The table shows the actual starting values.');
  else {
    const treatments=[];
    if(p.settings.removeDrift)treatments.push(tr('已移除质心平动','Center-of-mass drift removed'));
    if(p.settings.integrator==='rattle'){
      treatments.push(tr('已核对速度约束','Velocity constraints checked'));
      if(original&&original.atoms.some((a,i)=>a.position.some((x,k)=>x!==applied.atoms[i].position[k])))
        treatments.push(tr('起步坐标已按约束调整，导入值保留原坐标','Starting positions were adjusted to meet constraints. Imported values keep the original positions.'));
    }
    note.textContent=treatments.join(' · ')||tr('表中是积分前的速度。','Velocities before integration.');
  }
  const selected=()=>choice.value==='input'?original:applied;
  const inputStats=original&&velocityStats(original),usedStats=velocityStats(applied);
  // Show rounding residue as approximately zero only for a subtracted
  // component. The exact values are still available in the title and export.
  const nearZero=(value,scale)=>value!==0&&Math.abs(value)<8*Number.EPSILON*scale;
  let site=0;
  function move(i){
    if(!Number.isSafeInteger(i)||i<0||i>=n)return;
    site=i;
    if(atom.valueAsNumber!==i+1)atom.value=i+1;
    atom.removeAttribute('aria-invalid');
    prev.disabled=!site;next.disabled=site===n-1;
    const a=applied.atoms[site];
    label.textContent=a.element+' · ID '+a.id;
    tbody.replaceChildren();
    for(const [k,name] of ['X','Y','Z','|v|'].entries()){
      const line=el('tr'),axis=el('th','',name);axis.scope='row';line.append(axis);
      for(const f of original?[original,applied]:[applied]){
        const v=f.atoms[site].velocity,number=k===3?Math.hypot(...v):v[k];
        const subtracted=f===applied&&original&&p.settings.removeDrift&&k<3;
        const approx=subtracted&&nearZero(number,Math.abs(original.atoms[site].velocity[k]));
        const cell=el('td','',approx?'≈ 0':fmt(number,8));cell.title=String(number);
        line.append(cell);
      }
      tbody.append(line);
    }
  }
  atom.oninput=()=>{
    const index=atom.valueAsNumber-1;
    if(Number.isSafeInteger(index)&&index>=0&&index<n)move(index);
    else {
      atom.setAttribute('aria-invalid','true');tbody.replaceChildren();
      label.textContent=tr('原子序号应为 ','Choose an atom from ')+'1–'+n;
    }
  };
  atom.onchange=atom.onblur=()=>move(site);
  const error=ref(el('div','pw-message'),'velocityMessage');error.hidden=true;error.setAttribute('role','status');
  const save=btn(tr('导出 extXYZ','Export extXYZ'),'saveVelocityStart',async()=>{
    save.disabled=true;
    try{
      const result=await write(base+'-'+(choice.value==='input'?'imported':'step-'+record.step)+'.extxyz',writeXyz(selected(),'extxyz'));
      if(panel.open&&!signal?.aborted)setNote(error,typeof result==='string'?result:fileSaveMessage(result,tr));
    }catch(e){if(e.name!=='AbortError')setNote(error,ui.english&&e.english?e.english:e.message,true);}
    finally{save.disabled=false;}
  },'plain');
  const buttons=row(save);
  if(reuse){
    const start=btn(tr('带入新 MD','Start new MD'),'reuseVelocityStart',()=>{
      panel.close();reuse(selected(),first,choice.value==='input');
    },'primary');
    start.title=tr('带入结构和速度。请重新核对系综、时间步和约束。','Use geometry and velocities. Check the new ensemble, time step and constraints.');
    buttons.append(start);
  }
  function refresh(){
    const {peak,site:top,center}=choice.value==='input'?inputStats:usedStats;
    const max=btn(tr('最大速率','Peak speed')+' · '+fmt(peak,6)+' ↗','peakVelocity',()=>move(top),'pw-link');
    max.title=tr('查看原子 ','Inspect atom ')+(top+1);
    const approx=choice.value==='used'&&p.settings.removeDrift&&center!=null&&nearZero(center,Math.max(inputStats?.peak??0,peak));
    const com=el('span','',tr('质心速率','COM speed')+' · '+(approx?'≈ 0':fmt(center,6)));
    if(center!=null)com.title=String(center)+' Å/fs';
    metrics.replaceChildren(com,max);
    comparison.dataset.snapshot=choice.value;
    setNote(error,'');
  }
  choice.onchange=refresh;
  const transfer=el('section','pw-card pw-velocity-transfer');
  transfer.append(original?field(tr('导出或带入','Use for export or MD'),choice):el('strong','',appliedName),metrics,buttons);
  if(reuse)transfer.append(el('p','pw-sub',tr('新 MD 从第 0 步开始，需核对系综和约束。','New MD starts at step 0. Check the ensemble and constraints.')));
  main.append(head,comparison,note,transfer,error);
  move(0);refresh();panel.showModal();
}
