import {committee} from './potential-model-match.mjs';
import {potentials} from './energy-calculator.mjs';
import {pendingLimit} from './potential-comparison.mjs';
import {showPotentialLibrary,showModelDetails} from './potential-library.mjs';
import {taskModelReview,taskText} from './potential-tasks.mjs';
import {methodExtra,needsPotential} from './potential-research.mjs';
import {setNote} from './research-ui.mjs';

export function groupSelector(ui,{form,installed,reviewInput,changed,syncModels}){
  const {el,tr,ref,btn,input,row,doc}=ui;
  const selections=new Map();
  const button=btn('','groupPicker',open,'plain');
  button.dataset.glyph='compare';
  const caption=ref(el('div','pw-group-caption'),'groupLabel');
  form.status.after(button);
  form.status.parentNode.after(caption);
  function select(values){
    const {model,task}=values;
    const enabled=!form.quick&&needsPotential(values)&&!values.compare&&methodExtra(values)!=='packet'&&
      !committee(values)&&task!=='magnetic';
    button.hidden=!enabled;
    const prior=enabled&&selections.get(task);
    // If the primary model is already in this group, swap places.
    let ids=[model];
    if(prior){
      ids.push(...prior.slice(1).map(id=>id===model?prior[0]:id));
      selections.set(task,ids);
    }
    const grouped=ids.length>1;
    form.setGrouped(grouped);
    caption.hidden=!grouped;
    button.textContent=tr('多势对比','Compare models')+(grouped?' · '+ids.length:'');
    caption.textContent=grouped?ids.map(id=>potentials[id]?.name??id).join('  +  '):'';
    return ids;
  }
  function open(){
    const values=form.read(),ctx=reviewInput(),primary=values.model;
    const chosen=new Set(select(values)),review=taskModelReview(values,ctx);
    const {panel,main,signal}=ui.dialog('pw pw-info pw-model-pick',tr('多势对比','Compare models'),
      taskText(values.task,ui.english)+tr(' · 共用输入，逐势独立计算',' · One input, independent runs'));
    const list=el('div','pw-pick-list'),note=ref(el('p','pw-sub'),'groupNote');
    note.setAttribute('role','status');
    const query=input('search','groupQuery',{placeholder:tr('查找已校验的势','Search verified models')});
    query.setAttribute('aria-label',query.placeholder);
    const library=btn(tr('获取其他势','Get models'),'groupLibrary',()=>{
      const center=showPotentialLibrary({doc,selected:primary,settings:values,frames:ctx.frames,frame:ctx.frames[0],review,
        onChange:()=>syncModels()});
      center.addEventListener('close',async()=>{
        await syncModels();
        if(!signal.aborted)draw();
      },{once:true});
    },'plain');
    const reset=btn(tr('只用主势','Use primary only'),'clearGroup',()=>{
      selections.delete(values.task);panel.close();changed();
    },'plain');
    const apply=btn('','applyGroup',()=>{
      if(apply.disabled)return;
      selections.set(values.task,[...chosen]);panel.close();changed();
    },'primary');
    function update(){
      const n=chosen.size;
      const invalid=[...chosen].find(id=>!installed().has(id)||review(id,true));
      apply.textContent=ui.english?'Compare '+n+' models':'对比 '+n+' 个势';
      apply.disabled=n<2||n>pendingLimit||!!invalid;
      const text=invalid?(potentials[invalid]?.name??tr('已移除的势','Removed model'))+tr(' 无法参与本次计算。',' cannot run this task.'):
        n>pendingLimit?tr('一组最多 16 个势。','Up to 16 models per group.'):
        n<2?tr('再选一个势，最多选 16 个。','Choose another model. Up to 16 in total.'):
        !ctx.frames.length?tr('添加结构后再核对适配性。','Compatibility will be checked after adding a structure.'):
        tr('按勾选顺序运行，主势作为力的参照。','Runs in selection order. The primary model is the force reference.');
      setNote(note,text,!!invalid||n>pendingLimit);
    }
    function draw(){
      list.replaceChildren();
      const verified=installed(),needle=query.value.trim().toLowerCase();
      for(const id of new Set([...chosen,...verified.keys()])){
        const p=potentials[id];
        if(!p){
          if(chosen.has(id)){
            const box=input('checkbox','include-'+id,{checked:true,disabled:id===primary});
            const label=el('label','pw-pick-line');label.append(box,el('span','rs-problem',tr('已移除 · ','Removed · ')+id));
            box.onchange=()=>{chosen.delete(id);draw();};
            list.append(label);
          }
          continue;
        }
        if(!chosen.has(id)&&!(id+' '+p.name+' '+p.version).toLowerCase().includes(needle))continue;
        const error=review(id,true);
        const why=!verified.has(id)?tr('请先获取并校验','Get and verify first'):
          error?(ui.english?error.english||error.en||error.message:error.zh||error.message):'';
        const box=input('checkbox','include-'+id,{checked:chosen.has(id),disabled:id===primary||!!why&&!chosen.has(id)});
        const item=el('div','pw-pick-item'),line=el('label','pw-pick-line'),label=el('span');
        label.append(el('strong','',p.name),el('small','pw-sub',p.version+(id===primary?tr(' · 主势',' · Primary'):'')));
        if(why)label.append(el('small','rs-problem',why));
        line.append(box,label);
        const info=btn(tr('详情','Info'),'groupInfo-'+id,()=>showModelDetails(ui,id,ctx.frames[0],values,verified.has(id),error,ctx.frames),'plain');
        item.append(line,info);list.append(item);
        box.onchange=()=>{
          if(box.checked)chosen.add(id);else chosen.delete(id);
          if(why)box.disabled=true;
          update();
        };
      }
      update();
    }
    query.oninput=draw;
    const bar=row(query,library);bar.classList.add('pw-pick-toolbar');
    main.append(bar,list,note,row(reset,apply));
    draw();panel.showModal();
  }
  return {select,replace(task,ids=[]){
    selections.delete(task);
    if(ids.length>1)selections.set(task,ids.slice());
  }};
}
