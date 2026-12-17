import {openMultiwfnSample} from './multiwfn-samples.mjs';

export function showMultiwfnExamples(doc,{current,open}) {
  if (!current() || doc.querySelector('.mw-examples')) return;
  function node(tag,text,cls) {
    const n=doc.createElement(tag);
    if (text) n.textContent=text;
    if (cls) n.className=cls;
    return n;
  }
  const modal=node('dialog','','local-hub mw-examples');
  const header=node('header'),title=node('strong','Multiwfn 示例'),cancel=node('button','取消','plain small');
  title.id='mw-example-heading';modal.setAttribute('aria-labelledby',title.id);
  cancel.dataset.rs='close';header.append(title,cancel);
  const status=node('p','直接打开示例结构和实际输出。无需安装 Multiwfn，也不会读取你的文件。','swb-hint');
  status.setAttribute('role','status');
  modal.append(header,status);
  const examples=[
    ['water','水分子 · 电荷、拓扑与键级','3 个原子 · Mulliken 电荷、QTAIM 临界点、键路径和 Mayer 键级。'],
    ['igmh','苯酚二聚体 · IGMH','查看片段间 δg 等值面和散点图。'],
    ['nci','苯酚二聚体 · NCI','在 RDG 等值面上按 sign(λ₂)ρ 着色。'],
    ['clf3','三氟化氯 · CHG','查看 4 个原子的电荷分布和总电荷。'],
    ['polyyne','聚炔 · PQR','从 PQR 读取 16 个原子的坐标和电荷。']
  ];
  const buttons=[];
  let pending=false;
  for(const [id,label,description] of examples) {
    const button=node('button','','local-hub-action');
    button.type='button';button.dataset.mwExample=id;
    const text=node('span');
    text.append(node('strong',label),node('small',description));button.append(text);
    button.addEventListener('click',async()=>{
      if(pending||!modal.open||!current())return;
      pending=true;buttons.forEach(b=>b.disabled=true);status.textContent='正在核对示例结构和结果…';
      try {
        const sample=await openMultiwfnSample(id);
        if(!modal.open||!current())return;
        modal.close();
        await open(sample);
      } catch(error) {
        if(!modal.open)return;
        pending=false;buttons.forEach(b=>b.disabled=false);
        status.textContent=error.message;button.focus();
      }
    });
    buttons.push(button);modal.append(button);
  }
  const note=node('small','Multiwfn 3.8 (dev, 2024-Nov-13) · Lu & Chen (2012) · Lu (2024)');
  note.setAttribute('data-rdt-verbatim','');modal.append(note);
  cancel.onclick=()=>modal.close();
  modal.addEventListener('close',()=>modal.remove(),{once:true});
  doc.body.append(modal);modal.showModal();buttons[0].focus();
}
