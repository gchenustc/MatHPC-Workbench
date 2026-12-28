import {pairExample} from './potential-pair.mjs';
import {localLimit} from './potential-custom-data.mjs';
import {saveCustomModel} from './potential-files.mjs';
import {setNote} from './research-ui.mjs';

const familyName=s=>({lj:'Lennard-Jones 12–6',morse:'Morse'})[s.family]??
  ((s.version==='format-1'?'NEP · format_version 1':'NEP4')+(s.family==='nep4_zbl'?' + ZBL':''));
const chemistry=s=>s.elements.slice(0,8).join(' · ')+(s.elements.length>8?' …':'');
export function customProfile(s){
  const pair=!s.angular;
  return {title:s.name,system:[familyName(s)+' · '+chemistry(s),familyName(s)+' · '+chemistry(s)],
    pro:pair?['参数透明，适合快速试算。','Explicit parameters for quick trials.']:['使用自己的多体模型。','Use your own many-body model.'],
    con:pair?['两体近似。精度依赖参数。','Pairwise approximation. Accuracy depends on parameters.']:['需要自行核对训练范围。','Verify the training domain independently.']};
}

function describe(ui,s,receipt,reason){
  const {el,tr,ref}=ui,profile=ref(el('section','pw-card pw-profile'),'customSummary');
  function line(key,value,cls=''){
    const part=el('div','pw-info-line');
    part.append(el('strong',cls,key),el('div','',value));profile.append(part);
  }
  line(tr('版本','Revision'),s.name);
  line(tr('模型','Model'),familyName(s)+' · '+s.elements.join(' '));
  line(tr('截断','Cutoff'),s.angular?
    tr('最大径向 ','Max radial ')+s.cutoff+' Å · '+tr('最大角向 ','Max angular ')+s.angular+' Å':
    s.cutoff+' Å · '+tr('能量和力连续归零','Energy and force go smoothly to zero'));
  if(receipt)line(tr('试算','Trial'),tr('力与差分偏差 ','Force residual ')+receipt.residual.toExponential(2)+' eV/Å','rd-positive');
  if(reason)line(tr('当前任务','Task'),ui.english?reason.english||reason.message:reason.message,'rd-caution');
  const more=el('details','pw-fold');
  more.append(el('summary','',tr('来源与适用条件','Source & scope')));
  const unknown=tr('未声明','Not specified');
  for(const [key,value] of [[tr('文件声明','File notes'),s.reference||unknown],[tr('适用条件','Conditions'),s.scope||unknown],['SHA-256',s.sha256]]){
    const p=el('p','pw-sub');p.append(el('strong','',key),' · ',value);more.append(p);
  }
  more.append(el('p','pw-sub',tr('试算只核对数值自洽性。请单独验证材料、温度和压力范围。','The trial checks numerical consistency only. Validate composition, temperature and pressure separately.')));
  profile.append(more);
  return profile;
}

export function customDetails(ui,s,reason,checks){
  const {el,tr}=ui;
  const {panel,main}=ui.dialog('pw pw-info pw-custom',tr('本机自定义势','Custom potential'),tr('此文件由你导入，版本由文件内容确定。','You imported this revision. Its identity comes from the file contents.'));
  if(checks)main.append(checks);
  main.append(describe(ui,s,null,checks?null:reason),el('p','pw-sub',tr(...customProfile(s).con)));
  panel.showModal();return panel;
}

export function openCustomImport(ui,{worker,installed,added}){
  const {el,tr,btn,ref,input,row}=ui;
  const {panel,main,signal}=ui.dialog('pw pw-info pw-custom',tr('导入自定义势','Import a custom potential'),
    tr('仅保存在本机 · 同名版本可并存','Local only · Keep multiple revisions side by side'));
  const file=input('file','customFile',{hidden:true,accept:'.json,.txt'}),preview=el('div','pw-custom-preview');
  const status=ref(el('div','pw-message'),'customStatus');status.setAttribute('role','status');
  const pick=btn(tr('选择文件','Choose file'),'customPick',()=>{file.value='';file.click();},'primary');
  const save=btn(tr('保存到势库','Add to library'),'customSave',store,'primary');
  const strip=row(pick,el('span','pw-sub',tr('多体势 nep.txt 或对势 JSON · 最大 16 MiB','NEP text (nep.txt) or pair JSON · Up to 16 MiB')));
  const example=el('details','pw-fold');
  example.append(el('summary','',tr('模板与文件要求','Templates & format')));
  const examples=row();
  for(const family of ['lj','morse']){
    const caption=family==='lj'?'Lennard-Jones':'Morse';
    examples.append(btn(caption+' JSON','example-'+family,async()=>{
      try{
        const {downloadText}=await import('./potential-result-view.mjs');
        await downloadText(ui.doc,'MatHPC-'+family+'-example.json',JSON.stringify(pairExample(family),null,2)+'\n');
      }catch(e){issue(e);}
    },'plain'));
  }
  const pairTitle=el('strong','',tr('对势示例','Pair examples'));
  for(const [title,body] of [
    ['nep.txt',tr('支持 NEP4 与 format_version 1 能量模型，含固定半径 ZBL。角向阶数 2–4，可含 q₂₂₂ 和 q₁₁₁₁。','NEP4 or format_version 1 energy models, including fixed-radius ZBL. Angular orders 2–4 with optional q222 and q1111.')],
    [tr('对势','Pair potentials'),tr('示例参数仅用于教学。每种元素对都要给出参数，含同种元素，不自动混合。','Teaching parameters only. Supply all element pairs, including identical species. No mixing is applied.')],
    ['LJ 12–6',tr('ε 为能量尺度（eV），σ 为未平移势的零点（Å）。','ε sets the energy scale (eV). σ is the unshifted zero crossing (Å).')],
    ['Morse',tr('depth 为井深（eV），alpha 为衰减常数（Å⁻¹），r0 为未平移平衡距离（Å）。','depth in eV, alpha in Å⁻¹ and the unshifted equilibrium distance r0 in Å.')],
    ['shifted-force',tr('截断处扣除势能与线性项，使势能和力同时为零。','Subtract the cutoff energy and its linear term so that both energy and force vanish there.')]
  ]){
    const p=el('p','pw-sub');p.append(el('strong','',title),' · ',body);example.append(p);
  }
  example.append(pairTitle,examples);
  save.hidden=true;
  main.append(strip,file,status,preview,row(save),example);
  let ticket,blob,receipt;
  signal.addEventListener('abort',()=>ticket?.abort(),{once:true});
  function issue(e){setNote(status,ui.english?e.english||e.message:e.message,true);}
  file.onchange=async()=>{
    const original=file.files?.[0];if(!original)return;
    ticket?.abort();
    const job=ticket=new AbortController();
    save.hidden=true;save.disabled=false;blob=receipt=null;preview.replaceChildren();
    setNote(status,tr('正在核对格式、能量与力…','Checking format, energy and forces…'));
    try{
      if(original.size>localLimit||!original.size)throw Error(tr('请选择 16 MiB 以内的非空文件。','Select a nonempty file of at most 16 MiB.'));
      const copy=new Blob([await original.arrayBuffer()]);
      job.signal.throwIfAborted();
      const trial=await worker({custom:true,blob:copy},{signal:job.signal});
      if(job.signal.aborted)return;
      receipt=trial;blob=copy;
      preview.append(describe(ui,trial.source,trial));
      const duplicate=installed.has(trial.id);
      save.hidden=duplicate;
      setNote(status,duplicate?tr('此版本已在本机，无需重复保存。','This revision is already installed.'):
        tr('试算通过。保存后在「自定义势」中选用。','Trial passed. Save, then select it under Custom potentials.'));
      if(!duplicate)save.focus({preventScroll:true});
    }catch(e){if(!job.signal.aborted)issue(e);}
  };
  async function store(){
    if(!receipt||save.disabled||save.hidden)return;
    pick.disabled=save.disabled=true;
    try{
      const id=await saveCustomModel(blob,receipt);
      await added(id);
      panel.close();
    }catch(e){if(!signal.aborted){pick.disabled=save.disabled=false;issue(e);}}
  }
  panel.showModal();return panel;
}
