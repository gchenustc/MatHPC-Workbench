import {outputBudget} from './input-output-budget.mjs';
import {estimateInputOutput} from './input-output-estimate.mjs';
import {cp2kMdStages,maxMdStages} from './cp2k-md-stages.mjs';
import {cp2kFreshMd} from './cp2k-md-velocity.mjs';

// This is a separate export. Its rows never modify the main editor or
// become implicit stages in the ordinary INP, scan, or project ZIP.
export function mountCp2kMdStages({create,button,label,grid,block,select,tr,state,setStageBath,save}) {
  const note=()=>create('p','cp2k-builder-subtle');
  const first=note(),help=note(),handover=note(),list=create('div','cp2k-output-rows'),summary=note(),status=note();
  status.setAttribute('role','status');
  const rows=[],pick=select([]),preview=create('pre','cp2k-package-preview');
  preview.tabIndex=0;
  const field=label('',pick),timing=note();
  timing.dataset.mdStageTiming='';
  summary.dataset.mdStageSummary='';
  const add=button('',()=>insert(true));
  const download=button('',async()=>{
    if (saving || state().busy) return;
    const plan=refresh();
    if (!plan) return;
    saving=download.disabled=true;
    try {await save(plan.name,plan.files);}
    finally {saving=false;refresh();}
  });
  const budget=outputBudget(summary.ownerDocument,tr,true);
  const back=button('',()=>selectedRow?.ensemble.focus(),'cp2k-stage-back');
  back.dataset.mdStageBack='';
  const panel=block('',help,first,list,add,handover,summary,budget.breakdown,status,download,field,timing,preview,back);
  panel.classList.add('cp2k-tuning');
  panel.translate=false;
  panel.dataset.cp2kMdStages='';
  add.dataset.addStage='';
  download.dataset.exportStages='';
  let saving=false,selectedRow;
  function insert(focus,source) {
    if (rows.length+1>=maxMdStages) return;
    const {o}=state();
    const ensemble=select([['NVT','NVT'],['NVE','NVE']]);
    if (source) ensemble.value=source.ensemble.value;
    const steps=Object.assign(create('input'),{type:'number',required:true,step:1,min:1,max:1e8,value:source?.steps.value ?? o.steps});
    const temperature=Object.assign(create('input'),{type:'number',required:true,step:'any',min:1,max:1e6,value:source?.temperature.value ?? o.temperature});
    const actions=create('div','cp2k-stage-actions');
    const period=button('',()=>{
      pick.selectedIndex=rows.indexOf(row)+1;
      pick.onchange?.();
      pick.focus();
      field.scrollIntoView({block:'center'});
    },'cp2k-stage-period');
    const row={ensemble,steps,temperature,period};
    const move=by=>{
      const index=rows.indexOf(row),target=index+by;
      if (target<0 || target>=rows.length) return;
      rows.splice(index,1);rows.splice(target,0,row);
      list.insertBefore(row.node,rows[target+1]?.node ?? null);
      selectedRow=row;
      refresh();
      const action=by<0 ? earlier : later;
      (action.disabled ? ensemble : action).focus();
    };
    const copy=button('',()=>insert(true,row)),earlier=button('',()=>move(-1)),later=button('',()=>move(1));
    const remove=button('',()=>{
      if (rows.length===1) return;
      const index=rows.indexOf(row);
      rows.splice(index,1);
      const next=rows[index] ?? rows.at(-1);
      if (selectedRow===row) selectedRow=next;
      row.node.remove();refresh();next.ensemble.focus();
    });
    const commands=[[copy,'duplicate','复制','Duplicate'],[earlier,'earlier','前移','Earlier'],
      [later,'later','后移','Later'],[remove,'remove','移除','Remove']];
    actions.append(period);
    for (const [action,key] of commands) {
      action.dataset.mdStageAction=key;
      actions.append(action);
    }
    const fields=[label('',ensemble),label('',steps),label('',temperature)];
    row.node=grid(...fields,actions);
    row.node.classList.add('cp2k-output-row');
    row.node.dataset.mdStageRow='';
    row.translate=i=>{
      fields[0].firstElementChild.textContent=tr('第 '+i+' 段系综','Stage '+i+' ensemble');
      fields[1].firstElementChild.textContent=tr('步数','Steps');
      fields[2].firstElementChild.textContent=tr('目标温度（K）','Target (K)');
      fields[2].hidden=temperature.disabled=ensemble.value==='NVE';
      for (const input of [steps,temperature]) {
        if (input.disabled || input.validity.valid) input.removeAttribute('aria-invalid');
        else input.setAttribute('aria-invalid','true');
      }
      for (const [action,,zh,en] of commands) {
        action.textContent=tr(zh,en);
        action.title=tr(zh+'第 '+i+' 段',en+' stage '+i);
        action.setAttribute('aria-label',action.title);
      }
      earlier.hidden=later.hidden=remove.hidden=rows.length===1;
      copy.disabled=rows.length+1>=maxMdStages;
      earlier.disabled=i===2;
      later.disabled=i===rows.length+1;
      period.hidden=true;period.textContent='';
    };
    row.node.addEventListener('input',()=>{selectedRow=row;refresh();});
    selectedRow=row;
    const position=source ? rows.indexOf(source)+1 : rows.length;
    rows.splice(position,0,row);
    list.insertBefore(row.node,rows[position+1]?.node ?? null);
    if (focus) {refresh();ensemble.focus();}
  }
  function refresh() {
    const {frame,o,valid,constraintBasis,attachments}=state();
    panel.hidden=o.run!=='MD';
    panel.firstElementChild.textContent=tr('分段 MD · 单独导出','Staged MD · separate export');
    pick.onchange=null;pick.replaceChildren();
    timing.hidden=back.hidden=true;
    timing.textContent=preview.textContent=summary.textContent=status.textContent='';
    budget.show(null);
    download.disabled=preview.hidden=field.hidden=true;
    const active=!panel.hidden && panel.open;
    if (active && !rows.length) insert(false);
    const laterBath=active && o.ensemble==='NVE' && cp2kFreshMd(o) && !o.wavefunction &&
      rows.some(r=>r.ensemble.value==='NVT');
    setStageBath(laterBath);
    if (!active) return;
    help.textContent=tr('首段取上方设置。各段共用时间步长、电子设置与输出间隔。NVT 分段控温，NVE 自由演化。',
      'Stage 1 uses the settings above. All stages share the time step, electronic settings and output intervals. NVT sets a target per stage. NVE runs without a bath.');
    const bath=o.thermostatType==='NOSE' ? 'NOSE · '+o.noseTime : 'CSVR · '+o.thermostatTime;
    first.textContent=tr('第 1 段','Stage 1')+' · '+o.ensemble+' · '+o.steps+' × '+o.timestep+' fs'+
      (o.ensemble==='NVT' ? ' · '+o.temperature+' K' : '')+
      (o.ensemble==='NVT' ? ' · '+bath+' fs' : laterBath ?
        tr(' · 无热浴。后续 NVT 共用上方恒温器 ',' · No bath. Later NVT stages use the thermostat above ')+bath+' fs' : '');
    handover.textContent=tr('在同一空目录逐段运行。上段未正常结束或缺少末步 .restart 时请停止。新段只接收坐标、晶胞与速度，步号与时间归零，热浴重建。运行产物不入包。',
      'Use one clean directory. Stop if the previous run ended abnormally or lacks its final .restart. Only positions, cell and velocities transfer. Step and time reset to zero. Baths restart. No runtime files are included.');
    rows.forEach((row,i)=>row.translate(i+2));
    add.textContent=tr('添加一段','Add stage');
    add.disabled=rows.length+1>=maxMdStages;
    download.textContent=tr('导出分段 ZIP','Export stages ZIP');
    field.firstElementChild.textContent=tr('预览分段输入','Preview stage input');
    status.dataset.error='true';
    try {
      if (!valid) {status.textContent=tr('请先修正单段输入。','Fix the single-run input first.');return;}
      const following=rows.map(({ensemble,steps,temperature})=>({ensemble:ensemble.value,steps:steps.valueAsNumber,
        ...(ensemble.value==='NVT' && {temperature:temperature.valueAsNumber})}));
      const plan=cp2kMdStages(frame,o,following,{constraintBasis,attachments});
      budget.show(estimateInputOutput('cp2k',plan,frame.atoms.length),'cp2k-stages');
      const {steps,durationFs,spans}=plan.timing;
      for (const [i,row] of rows.entries()) {
        const {startFs,endFs}=spans[i+1];
        row.period.hidden=false;
        row.period.textContent=tr('预览 ','Preview ')+startFs+'–'+endFs+' fs';
        row.period.title=tr('预览第 '+(i+2)+' 段输入 · 计划累计时间','Preview stage '+(i+2)+' input · elapsed time in plan');
        row.period.setAttribute('aria-label',row.period.title+' '+startFs+'–'+endFs+' fs');
      }
      summary.textContent=steps+tr(' 步 · ',' steps · ')+durationFs+' fs · '+
        plan.stages.map(s=>s.ensemble+(s.targetK ? ' '+s.targetK+' K' : '')).join(' → ');
      for (const s of plan.stages) pick.append(create('option','',s.input));
      pick.selectedIndex=rows.indexOf(selectedRow)+1;
      const show=()=>{
        const stage=plan.stages[pick.selectedIndex],text=plan.files.find(f=>f.name===stage.input).text;
        selectedRow=rows[pick.selectedIndex-1];
        const span=spans[pick.selectedIndex];
        timing.textContent=tr('累计时间 ','Elapsed ')+span.startFs+'–'+span.endFs+' fs · '+
          tr('本段步号 ','Local steps ')+'0–'+stage.steps+' · '+stage.durationFs+' fs';
        timing.hidden=false;
        back.hidden=!selectedRow;
        back.textContent=tr('返回第 '+(pick.selectedIndex+1)+' 段设置','Back to stage '+(pick.selectedIndex+1));
        preview.scrollTop=0;
        preview.textContent=text.slice(0,120000)+(text.length>120000 ? '\n…' : '');
        const external=plan.dependencies.filter(d=>d.status!=='packed').map(d=>d.value);
        status.textContent=[stage.requires && tr('先核对 ','Verify first ')+stage.requires+
          ' · STEP_START_VAL '+span.previousSteps,
          external.length && tr('需目标提供 ','Supply on target ')+external.join(', ')].filter(Boolean).join(' · ');
      };
      status.dataset.error='false';
      pick.onchange=show;show();
      // Other save actions have independent lifetimes. Check their busy
      // state on click rather than leaving this button disabled afterward.
      download.disabled=saving;
      preview.hidden=field.hidden=false;
      return plan;
    } catch (error) {
      status.textContent=tr(error.message,error.english || 'Check the MD settings and dependency paths.');
    }
  }
  panel.addEventListener('toggle',refresh);
  return {panel,refresh};
}
