// Shared keyboard and focus handling for calculator and input task cards.
// A section is [[zh, en], [[id, zh, en, shortZh, shortEn, optionalIconPath], ...]].
export function openTaskPicker(ui,{title,sections,currentKey,trigger,choose,prefix='taskChoice-',md=false,help,disabled,compact=false}){
  const {el,btn,tr}=ui;
  const {panel,main}=ui.dialog(md?'pw pw-md-picker':'pw pw-task-picker',tr(...title),
    tr('选择任务，回到工作台设置参数。','Choose a task, then edit its settings in the workbench.'));
  const buttons=[];
  if(compact)panel.classList.add('calc-task-list');
  for(const [[zh,en],entries] of sections){
    const section=el('section','pw-md-section'),grid=el('div','pw-md-choices');
    if(entries.length%3===0)grid.classList.add('thirds');
    if(zh||en)section.append(el('h3','',tr(zh,en)));
    section.append(grid);
    for(const [key,cnName,enName,cnHint,enHint,curve] of entries){
      const current=key===currentKey;
      const b=btn('',prefix+key,()=>{
        panel.close();
        if(compact&&trigger.isConnected)trigger.focus({preventScroll:true});
        if(!current)choose(key);
      },'plain');
      const text=el('span','pw-md-label');
      const icon=ui.win.document.createElementNS('http://www.w3.org/2000/svg','svg');
      const line=ui.win.document.createElementNS(icon.namespaceURI,'path');
      line.setAttribute('d',curve||'M4 4h16v16H4zM8 9h8M8 13h5M8 17h3');icon.setAttribute('viewBox','0 0 24 24');
      icon.setAttribute('aria-hidden','true');icon.append(line);
      text.append(el('strong','',tr(cnName,enName)));
      if(!compact)text.append(el('span','pw-sub',tr(cnHint,enHint)));
      b.setAttribute('aria-current',String(current));b.append(icon,text);
      if(current){
        const mark=el('b','pw-md-check','✓');
        mark.setAttribute('aria-label',tr('当前任务','Current task'));b.append(mark);
      }
      const description=help?.(key)||tr(cnHint,enHint);
      b.disabled=!!disabled?.(key);
      // Automatic focus must not cover the next row or consume Escape.
      b.title=description;b.setAttribute('aria-description',description);
      if(!b.disabled)buttons.push(b);
      grid.append(b);
    }
    main.append(section);
  }
  main.addEventListener('keydown',e=>{
    if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
    const i=buttons.indexOf(e.target.closest('button'));
    if(i<0)return;
    let next=({ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:buttons.length-1})[e.key];
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      // Adjacent sections may have different column counts. Move to
      // the nearest center in the adjacent row, staying put at the edge.
      const dir=e.key==='ArrowUp'?-1:1;
      const rects=buttons.map(b=>b.getBoundingClientRect());
      const center=r=>r.left+r.width/2;
      const row=rects.map(r=>(r.top-rects[i].top)*dir);
      const nearest=Math.min(...row.filter(d=>d>1));
      let distance=Infinity;next=i;
      for(const [j,r] of rects.entries()){
        const gap=Math.abs(center(r)-center(rects[i]));
        if(row[j]===nearest&&gap<distance){distance=gap;next=j;}
      }
    }
    if(next===undefined)return;
    e.preventDefault();buttons[Math.min(buttons.length-1,Math.max(0,next))].focus();
  });
  // A native close event can be delivered after the user has already
  // focused a different control. Never steal that new focus.
  panel.addEventListener('close',()=>{
    if(trigger.isConnected&&ui.doc.activeElement===ui.doc.body)trigger.focus({preventScroll:true});
  },{once:true});
  panel.showModal();
  const selected=main.querySelector('[aria-current=true]:enabled')??buttons[0];
  selected?.focus({preventScroll:true});
  if(selected&&selected.getBoundingClientRect().bottom>main.getBoundingClientRect().bottom)
    selected.scrollIntoView({block:'center',behavior:'instant'});
  return panel;
}

let bindingId=0;
export function taskOptions(sections,variants){
  return sections.flatMap(([,cards])=>cards.flatMap(card=>variants[card[0]]?.choices??[card.slice(0,3)]));
}

// Group only the display. Imports, recipes, validation and export continue to
// use one native control with the exact job ID, including hidden variants.
export function bindTaskPicker(ui,control,{prefix,title,sections,variants={},memory=new Map()}){
  const {el,btn,tr,win}=ui;
  const entries=new Map(sections.flatMap(([,cards])=>cards.map(card=>[card[0],card])));
  const parents=new Map();
  for(const [key,group] of Object.entries(variants)){
    for(const [id] of group.choices)parents.set(id,key);
  }
  const cardFor=id=>parents.get(id)??id;
  const available=id=>Array.from(control.options).find(o=>o.value===id);
  const choicesFor=key=>(variants[key]?.choices??[[key]]).filter(([id])=>available(id));
  const valueFor=key=>{
    const valid=choicesFor(key).filter(([id])=>!available(id).disabled);
    return valid.find(([id])=>id===memory.get(key))?.[0]??valid[0]?.[0];
  };
  const button=btn('',prefix+'-chooseTask',open,'plain calc-task-trigger');
  button.id='calc-task-'+prefix+'-'+(++bindingId);
  button.setAttribute('aria-haspopup','dialog');
  button.autofocus=control.autofocus;
  control.autofocus=false;control.hidden=true;
  control.before(button);
  const label=control.closest('label');
  if(label)label.htmlFor=button.id;
  const caption=el('strong'),arrow=el('span','','⌄');
  arrow.setAttribute('aria-hidden','true');
  button.append(caption,arrow);
  const detail=el('label','calc-task-detail'),nameTag=el('span');
  detail.translate=false;
  let option;
  function setValue(id){
    if(!control.isConnected||control.disabled||!available(id)||available(id).disabled||id===control.value)return;
    control.value=id;
    for(const type of ['input','change'])control.dispatchEvent(new win.Event(type,{bubbles:true}));
  }
  function syncDetail(key){
    const group=variants[key],choices=choicesFor(key);
    detail.hidden=!group||choices.length<2;
    if(detail.hidden){
      if(option){detail.replaceChildren();delete detail.dataset.group;option=undefined;}
      return;
    }
    const binary=group.checkbox;
    if(detail.dataset.group!==key){
      detail.dataset.group=key;
      option=el(binary?'input':'select');
      option.dataset.rs=prefix+'-variant';
      if(binary)option.type='checkbox';
      option.addEventListener('change',event=>{
        const node=event.currentTarget;
        if(node!==option)return;
        setValue(binary?choicesFor(key)[Number(node.checked)][0]:node.value);
      });
      detail.classList.toggle('calc-task-check',!!binary);
      detail.replaceChildren(...(binary?[option,nameTag]:[nameTag,option]));
    }
    const label=tr(...group.label),tip=group.tip?tr(...group.tip):'';
    if(nameTag.textContent!==label)nameTag.textContent=label;
    if(detail.title!==tip)detail.title=tip;
    if(binary){
      option.checked=control.value===choices[1][0];
      option.disabled=control.disabled||available(choices[Number(!option.checked)][0]).disabled;
    }else{
      option.disabled=control.disabled;
      if(option.length>choices.length)option.length=choices.length;
      for(const [i,[id,zh,en]] of choices.entries()){
        const item=option.options[i]??option.appendChild(new win.Option());
        const name=tr(zh,en);
        if(item.value!==id)item.value=id;
        if(item.textContent!==name)item.textContent=name;
        item.disabled=available(id).disabled;
      }
      if(option.value!==control.value)option.value=control.value;
    }
  }
  function sync(){
    const key=cardFor(control.value),active=entries.get(key);
    if(active)memory.set(key,control.value);
    syncDetail(key);
    const name=active?tr(active[1],active[2]):control.selectedOptions[0]?.textContent||tr('选择任务','Choose a task');
    caption.textContent=name;
    button.disabled=control.disabled;
    button.title=active?tr(active[3],active[4]):name;
    button.setAttribute('aria-label',tr(...title)+' · '+name);
  }
  function open(){
    if(control.disabled)return;
    const items=sections.map(([name,cards])=>[name,cards.filter(c=>choicesFor(c[0]).length)]).filter(([,cards])=>cards.length);
    openTaskPicker(ui,{title,sections:items,compact:true,currentKey:cardFor(control.value),trigger:button,prefix:prefix+'-task-',
      disabled:key=>!valueFor(key),choose:key=>setValue(valueFor(key))});
  }
  control.addEventListener('change',sync);
  sync();
  return {button,detail,sync};
}
