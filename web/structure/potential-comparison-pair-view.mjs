import {relativeEnergies,relativeTable} from './potential-comparison-energy.mjs';
import {downloadText} from './potential-result-view.mjs';
import {setNote} from './research-ui.mjs';

export function pairControls(ui,sets,onChange,saveText,initial){
  if(!sets.length)return;
  const {doc,win,el,tr,btn,ref,field,select}=ui;
  const box=ref(el('div','pw-static-pair'),'pairControls');
  const label=({index,composition,percent})=>
    String(index+1).padStart(2,'0')+' · '+composition+(Number.isFinite(percent)?' · '+Number(percent.toFixed(6))+'%':'');
  const a=select('pairA',sets.flatMap(s=>s.samples.map(r=>[r.index,label(r)])));
  const b=select('pairB',[]);
  const current=()=>sets.find(s=>s.samples.some(r=>r.index===Number(a.value)));
  const pair=()=>({a:Number(a.value),b:Number(b.value)});
  const status=ref(el('span','pw-sub'),'pairFeedback');
  status.setAttribute('role','status');
  function updateB(next=b.value){
    b.replaceChildren(...current().samples.filter(r=>r.index!==Number(a.value)).map(r=>new win.Option(label(r),r.index)));
    if([...b.options].some(o=>o.value===String(next)))b.value=next;
    setNote(status,'');
  }
  if(initial&&sets.some(s=>s.samples.some(r=>r.index===initial.a)))a.value=String(initial.a);
  updateB(initial?String(initial.b):b.value);
  a.onchange=()=>{updateB();onChange();};
  b.onchange=()=>{setNote(status,'');onChange();};
  const swap=btn('⇄','swapPair',()=>{
    const prior=a.value;
    a.value=b.value;updateB(prior);onChange();
  },'plain');
  swap.title=tr('交换 A 与 B','Swap A and B');
  swap.setAttribute('aria-label',swap.title);
  const save=btn(tr('导出这对结构的能量','Save pair energies'),'savePair',async()=>{
    const s=current(),p=pair(),name='energy-A'+(p.a+1)+'-B'+(p.b+1)+'.tsv';
    const text=relativeTable([s],p);
    save.disabled=true;
    try{
      const result=await (saveText?saveText(name,text):downloadText(doc,name,text));
      if(a.value===String(p.a)&&b.value===String(p.b))setNote(status,
        result?.cancelled||result===false?tr('已取消。','Cancelled.'):tr('已提交保存。','Sent to local storage.'));
    }catch(e){setNote(status,ui.english?e.english||e.message:e.message,true);}
    finally{save.disabled=false;}
  },'plain');
  box.append(field(tr('参照 A','Reference A'),a),swap,
    field(tr('比较 B','Compare B'),b,tr('仅列出组成和边界匹配的构型。','Only matching compositions and boundaries are shown.')),save,status);
  return {box,current,pair,values(){
    const p=pair();
    return new Map(relativeEnergies(current(),p.a,p.b).map(r=>[r.index,r]));
  }};
}
