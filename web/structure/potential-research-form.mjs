import {syncCustomOptions} from './potential-model-match.mjs';
import {syncBiasDrafts} from './potential-bias-drafts.mjs';
import {biasLabels} from './potential-bias-units.mjs';
import {bathSummary,samplingBath} from './potential-bath-view.mjs';
import {methods} from './potential-research.mjs';
import {methodAliases,methodQueryText,searchPotentialMethods} from '../interface/potential-method-search.mjs';
import {groups,tasks,taskText} from './potential-tasks.mjs';
import {dynamicsKey} from './potential-md-picker.mjs';

const names=(options,tr)=>options.map(([value,cn,en])=>[value,tr(cn,en)]);
const valueOf=c=>c.type==='checkbox'?c.checked:c.type==='number'?c.valueAsNumber:c.value;

// Keep each task's draft separate. Only the active branch supplies settings,
// even if an inactive thermostat or CV contains an unfinished number.
export function createResearchControls(ui,changed){
  const {tr,el,field,ref,select,input}=ui,cache=new Map();
  const area=el('div','pw-method-fields'),main=el('div','pw-pair');
  const advanced=el('details','pw-fold'),more=el('div','pw-pair');
  const help=el('details','pw-fold'),detail=el('div','pw-method-info');
  const bath=bathSummary(ui,advanced,'samplingControls');
  advanced.append(more);
  help.append(el('summary','',tr('方法与适用条件','Method & limitations')),detail);
  area.append(main,advanced,help);
  let current,items=[],visible=[];
  function build(f){
    const id='research-'+f.key;
    let node;
    if(f.options)node=select(id,names(f.options,tr),f.value);
    else if(typeof f.value==='boolean')node=input('checkbox',id,{checked:f.value});
    else if(typeof f.value==='number'){
      node=input('number',id,{value:f.value,step:f.step??'any'});
      for(const k of ['min','max'])if(f[k]!==undefined)node[k]=f[k];
    }else if(f.lines)node=Object.assign(ref(el('textarea'),id),{rows:f.lines,value:f.value??'',spellcheck:false});
    else node=input('text',id,{value:f.value??'',spellcheck:false});
    if(['partner','third'].includes(f.key))syncCustomOptions(ui,node);
    const title=tr(...f.label),label=field(title,node,f.help&&tr(...f.help));
    if(f.lines||f.wide||f.key==='start'||f.key==='barostat'||f.options?.some(o=>tr(o[1],o[2]).length>24))
      label.classList.add('pw-wide');
    node.addEventListener(f.options||node.type==='checkbox'?'change':'input',()=>{
      render(current);changed();
    });
    return {f,node,label,title};
  }
  const values=rows=>Object.fromEntries(rows.map(({f,node})=>[f.key,valueOf(node)]));
  function render(key){
    const spec=methods[key];area.hidden=!spec;
    if(!spec){current=null;items=[];visible=[];return;}
    const different=current!==key;
    if(different){
      current=key;
      if(!cache.has(key))cache.set(key,spec.fields.map(build));
      items=cache.get(key);
      advanced.open=false;help.open=false;
      main.replaceChildren(...items.filter(x=>!x.f.more).map(x=>x.label));
      more.replaceChildren(...items.filter(x=>x.f.more).map(x=>x.label));
    }
    const all=values(items);
    syncBiasDrafts(key,all,items,tr);
    const active=items.filter(({f})=>!f.when||f.when(all));
    const labels=biasLabels(key,all,tr);
    let renamed=false;
    for(const item of active){
      const title=labels[item.f.key]??tr(...item.f.label);
      if(title===item.title)continue;
      item.title=title;
      item.label.querySelector('span').textContent=title;
      renamed=true;
    }
    if(!renamed&&!different&&active.length===visible.length&&active.every((item,i)=>item===visible[i]))return;
    visible=active;
    for(const item of items)item.label.hidden=!visible.includes(item);
    advanced.hidden=!visible.some(x=>x.f.more);
    main.hidden=!visible.some(x=>!x.f.more);
    bath(samplingBath(key,spec));
    detail.replaceChildren(el('p','',tr(...spec.hint)));
    for(const {f,title} of visible)if(f.help){
      const p=el('p');p.append(el('strong','',title),' · ',tr(...f.help));detail.append(p);
    }
  }
  return {area,render,read:()=>values(visible),
    syncModels(){
      for(const controls of cache.values())for(const {f,node} of controls)if(['partner','third'].includes(f.key))syncCustomOptions(ui,node);
    },
    set(key,value){
      const item=items.find(x=>x.f.key===key);
      if(!item)return;
      const c=item.node;c[c.type==='checkbox'?'checked':'value']=value;render(current);
      if(current==='ensembleRun'&&item.f.more)bath(samplingBath(current,methods[current]));
    }
  };
}

export function openMethodPicker(ui,selection,choose,{filter,heading,prior}={}){
  const {tr,btn,el,input,ref,english}=ui;
  const {panel,main}=ui.dialog('pw pw-method-dialog',heading||tr('选择计算任务','Choose a task'),
    tr('按研究目标浏览，或搜索方法名。','Browse by goal or search for a method.'));
  if(prior)main.append(prior(panel));
  const query=input('search','methodQuery',{placeholder:tr('搜索任务、方法或关键词','Search tasks, methods or keywords')});
  query.setAttribute('aria-label',query.placeholder);
  query.maxLength=320;
  const entries=Object.keys(tasks).filter(k=>!filter||filter(k));
  const buckets=groups.filter(([g])=>entries.some(k=>tasks[k][0]===g));
  let selected=entries.includes(selection)?tasks[selection][0]:buckets[0]?.[0];
  const nav=el('nav','pw-method-groups'),list=ref(el('div','pw-method-list'),'methodMatches');
  const category=ui.select('methodGroup',[['',tr('全部类别','All categories')],...names(buckets,tr)]);
  const label=tr('任务类别','Task category');
  category.setAttribute('aria-label',label);nav.setAttribute('aria-label',label);
  category.onchange=()=>{query.value='';selected=category.value;render();};
  const shell=el('div','pw-method-browser');shell.append(nav,category,list);main.append(query,shell);
  const normalize=s=>s.normalize('NFKC').toLowerCase().trim();
  const searchable=new Map(entries.map(k=>[k,normalize([...tasks[k],k,methodAliases[k]??'',...(methods[k]?.fields??[]).flatMap(f=>[
    ...f.label,...(f.options??[]).flat()])].join(' '))]));
  for(const [id,cn,en] of buckets){
    const b=btn(tr(cn,en),'group-'+id,()=>{query.value='';selected=id;render();},'plain');nav.append(b);
  }
  function render(){
    const q=methodQueryText(query.value)||normalize(query.value);
    // Rank public method names first, then add matches on field names and options.
    const direct=new Set(searchPotentialMethods(query.value).map(m=>m.id).filter(k=>searchable.has(k)));
    const ranked=direct.size?[...direct,...entries.filter(k=>!direct.has(k))]:entries;
    category.value=q?'':selected;
    for(const [i,b] of [...nav.children].entries())b.setAttribute('aria-pressed',String(!q&&buckets[i][0]===selected));
    list.replaceChildren();
    const words=q.split(/\s+/);
    for(const k of ranked){
      if(q){
        if(!direct.has(k)&&!words.every(w=>searchable.get(k).includes(w)))continue;
      }else if(selected&&tasks[k][0]!==selected)continue;
      // Browsing shows one entry per simulation type. Keyword searches and
      // restricted pickers can still open a specific template directly.
      const browsing=!filter&&!q;
      if(browsing&&k!==dynamicsKey(k))continue;
      const combined=browsing&&k==='md';
      const text=combined?tr('基础积分、升降温、加卸压或系综采样。','Basic MD, temperature or pressure ramps, or ensemble sampling.'):
        browsing&&k==='protocol'?tr('自定义阶段，或选用退火及淬火模板。','Set individual stages or use annealing and quenching templates.'):tasks[k][english?4:3];
      const current=k===(browsing?dynamicsKey(selection):selection);
      const b=btn('','method-'+k,()=>{panel.close();choose(current?selection:k);},'plain');
      b.setAttribute('aria-current',String(current));
      const lead=text.split(/(?<=。)|(?<=\.)\s/)[0];
      if(ui.win.rdtReading&&text!==lead)ui.win.rdtReading.bind(b,text);else b.title=text;
      b.append(el('strong','',combined?tr('单段模拟','Single run'):taskText(k,english)),el('span','pw-sub',lead));list.append(b);
    }
    if(!list.children.length)list.append(el('p','pw-sub',tr('没有匹配的方法，试试缩短关键词。','No match. Try a shorter search.')));
    list.scrollTop=0;
  }
  query.oninput=render;
  query.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return;
    const first=list.querySelector('button');
    if(!first)return;
    if(e.key==='Enter'&&list.childElementCount===1){e.preventDefault();first.click();}
    else if(e.key==='ArrowDown'){e.preventDefault();first.focus();}
  };
  list.onkeydown=e=>{
    if(e.isComposing||e.altKey||e.metaKey||e.ctrlKey||!['ArrowUp','ArrowDown'].includes(e.key))return;
    const current=e.target.closest('button');
    if(!current)return;
    e.preventDefault();
    const next=e.key==='ArrowUp'?current.previousElementSibling||query:current.nextElementSibling;
    next?.focus();
  };
  render();panel.showModal();query.focus();
}
