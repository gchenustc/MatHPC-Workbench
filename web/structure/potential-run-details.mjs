import {constraintSections} from './potential-constraint-text.mjs';
import {runSummary} from './potential-run-summary.mjs';

function constraintDetails(ui,groups){
  const {el,tr,ref,btn,row,win}=ui;
  const details=ref(el('details','pw-fold pw-rule-records'),'constraintDetails');
  const title=tr('约束明细','Constraint details');
  details.append(el('summary','',title));
  const status=ref(el('span','pw-sub'),'constraintCopyStatus');
  status.setAttribute('role','status');
  const fallback=ref(el('textarea','pw-code'),'constraintCopyText');
  fallback.readOnly=true;
  fallback.hidden=true;
  fallback.rows=5;
  fallback.setAttribute('aria-label',title);
  const copy=btn(tr('复制明细','Copy details'),'copyConstraints',async()=>{
    const text=groups.map(group=>[group.name,...group.items.map(item=>item.name+' · '+item.description)].join('\n')).join('\n\n');
    copy.disabled=true;
    status.textContent='';
    fallback.hidden=true;
    try{
      await win.navigator.clipboard.writeText(text);
      status.textContent=tr('已复制','Copied');
    }catch{
      status.textContent=tr('请选择并手动复制','Select and copy the text manually');
      fallback.value=text;
      fallback.hidden=false;
      if(details.isConnected&&details.open){fallback.focus();fallback.select();}
    }finally{
      copy.disabled=false;
    }
  },'plain');
  details.append(row(copy,status),fallback);
  for(const {name,items} of groups){
    const group=el('section','pw-condition-group');
    const list=el('dl','');
    for(const item of items){
      const line=el('div','');
      const value=el('dd','');
      item.description.split(' · ').forEach((part,i)=>{
        if(i)value.append(' · ');
        value.append(el('span','',part));
      });
      line.append(el('dt','',item.name),value);
      list.append(line);
    }
    group.append(el('h4','',name),list);
    details.append(group);
  }
  return details;
}

function rawSettings(ui,settings){
  const {el,tr,ref}=ui;
  const raw=ref(el('details','pw-fold pw-run-raw'),'rawSettings');
  raw.append(el('summary','',tr('原始参数 (JSON)','Raw settings (JSON)')));
  // Checkpoints can include a large RNG and thermostat state. Format only
  // on request, after the concise controls have been rendered.
  raw.addEventListener('toggle',()=>{
    if(!raw.open||raw.querySelector('pre'))return;
    const pre=el('pre','pw-code',JSON.stringify(settings,null,2));
    pre.tabIndex=0;
    raw.append(el('p','pw-sub',tr('可能包含未启用的默认值。','May include inactive defaults.')),pre);
  });
  return raw;
}

export function runDetails(ui,settings,frame,packet=null){
  const {el,ref}=ui;
  const root=ref(el('div','pw-conditions'),'runConditions');
  for(const {name,items} of runSummary(settings,frame,ui.english,packet)){
    const section=el('section','pw-condition-group');
    const list=el('dl','');
    for(const [key,value] of items){
      const item=el('div','');
      item.append(el('dt','',key),el('dd','',value));
      list.append(item);
    }
    section.append(el('h4','',name),list);
    root.append(section);
  }
  const groups=constraintSections(settings,frame,ui.english);
  if(groups.length)root.append(constraintDetails(ui,groups));
  root.append(rawSettings(ui,settings));
  return root;
}

export function showRunConditions(ui,packet,signal){
  const {el,tr}=ui;
  const title=tr('计算条件','Run settings');
  const models=packet.models.map(m=>m.name+' · '+m.version).join('  /  ');
  const {panel,main,actions,signal:closed}=ui.dialog('pw pw-run-details',title,models);
  actions.querySelector('button').dataset.rs='closeConditions';
  signal?.addEventListener('abort',()=>panel.close(),{once:true,signal:closed});
  main.append(runDetails(ui,packet.settings,packet.initial,packet));
  const versions=el('details','pw-fold pw-model-digests');
  versions.append(el('summary','',tr('模型校验值','Model checksums')));
  for(const m of packet.models)versions.append(el('p','pw-sub',m.name+' · '+m.version+' · SHA-256 '+m.sha256));
  main.append(versions);
  panel.showModal();
}
