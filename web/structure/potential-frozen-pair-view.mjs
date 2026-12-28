import {frozenPair,compatibleRevision} from './potential-workflow.mjs';
import {composition} from './energy-calculator.mjs';
import {setNote,prettyNumber} from './research-ui.mjs';

export function recheckPair(ui,packets,start,{prepare,active=0}){
  const {input,select,tr,el,ref,btn,field,row}=ui;
  const {panel,main}=ui.dialog('pw pw-info pw-frozen',tr('同构型复算','Recalculate identical inputs'),
    tr('先选两个结构。每套势都会在这两个结构上重新做单点计算。','Pick two structures. Every model will evaluate the same two geometries.'));
  const choices=packets.map((p,i)=>[String(i),p.models.find(m=>m.id===p.rows[0].modelId).name]);
  const revisions=[...new Map(packets.flatMap(p=>p.models.map(m=>[m.id,m]))).values()];
  const usable=revisions.filter(compatibleRevision);
  const note=ref(el('p','pw-sub'),'frozenNote');note.setAttribute('role','status');
  const apply=btn(tr('准备批量单点','Prepare batch'),'preparePair',()=>{
    if(!apply.disabled&&pair){panel.close();prepare(pair,usable.map(m=>m.id));}
  },'primary');
  const preview=el('div','pw-frozen-grid');
  let pair;
  function side(key,member,k){
    const card=el('section','pw-card');
    const which=select('recheckModel'+key,choices,member);
    const frame=input('number','recheckFrame'+key,{value:k+1,min:1,max:packets[member].rows.length,step:1});
    const detail=ref(el('span','pw-sub'),'recheckInfo'+key);
    card.append(el('strong','',tr('结构 ','Structure ')+key));
    if(packets.length>1)card.append(field(tr('取自','From'),which));
    const label=field(tr('帧号','Frame'),frame);
    const first=btn(tr('首帧','First'),'recheckFirst'+key,()=>jump(1),'pw-link');
    const last=btn(tr('末帧','Last'),'recheckLast'+key,()=>jump(packet().rows.length),'pw-link');
    card.append(label,row(first,last),detail);preview.append(card);
    const packet=()=>packets[+which.value];
    function jump(n){frame.value=n;update();}
    which.onchange=()=>{frame.max=packet().rows.length;jump(key==='A'?1:packet().rows.length);};
    frame.oninput=update;
    return ()=>{
      const p=packet(),index=frame.valueAsNumber-1;
      const r=Number.isSafeInteger(index)?p.rows[index]:null;
      detail.textContent=r?[composition(r.frame),tr('步 ','Step ')+r.step,r.timeFs==null?'':prettyNumber(r.timeFs,6)+' fs',
        packets.length===1?p.models.find(m=>m.id===r.modelId).name:''].filter(Boolean).join(' · '):tr('可选 1–','Choose 1–')+p.rows.length;
      return r?{packet:p,index}:null;
    };
  }
  const s=packets[active].segments[packets[active].rows[start].segment];
  const end=s.count>1?s.start+s.count-1:packets[active].rows.length-1;
  const a=side('A',active,s.count>1?s.start:0);
  const b=side('B',active,start===(s.count>1?s.start:0)?end:start);
  function update(){
    pair=null;
    const l=a(),r=b();
    try{
      if(l&&r)pair=frozenPair(l,r);
      const msg=!pair?tr('请填写有效的帧号。','Enter valid frame numbers.'):
        !usable.length?tr('原模型版本不在当前目录。请在下一页重新选择。','Original model versions unavailable. Choose a model on the next page.'):
        usable.length<revisions.length?tr('仅预选版本与摘要一致的势。','Only matching model versions and digests are preselected.'):
        tr('下一页可改选势。只带入坐标、晶胞和边界。','Review models on the next page. Only positions, cell and boundaries are transferred.');
      setNote(note,msg,!pair);
    }catch(e){setNote(note,ui.english&&e.english?e.english:e.message,true);}
    apply.disabled=!pair;
  }
  main.append(preview,note,row(apply));
  update();panel.showModal();
}
