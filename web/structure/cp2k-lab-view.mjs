import {cp2kLabTools} from '../interface/cp2k-lab-tools.mjs';
// The lab only edits a private in-memory copy. The host owns all file and target operations.
import {loadSchema} from './cp2k-project-view.mjs';
import {parseDraft,fileHistory,combine,diffs,lines,loc,requireName,insist} from './cp2k-lab-source.mjs';
import {analyzeSyntax} from './cp2k-lab-language.mjs';
import {solverChecks} from './cp2k-lab-convergence.mjs';
import {sourcePage} from './cp2k-lab-source-view.mjs';
import {designPage} from './cp2k-lab-design-view.mjs';
import {labelPage} from './cp2k-lab-label-view.mjs';
import {reactionPage} from './cp2k-lab-reaction-view.mjs';
import {materialsPage} from './cp2k-lab-materials-view.mjs';
import {experimentPage} from './cp2k-lab-experiment-view.mjs';
import {advicePage} from './cp2k-lab-advice-view.mjs';
import {motionPage} from './cp2k-lab-motion-view.mjs';
import {gridRecord,mergeScans,volumes} from './cp2k-lab-scans.mjs';
import {attachFigures} from './cp2k-lab-figures.mjs';

const groups=[
  ['核验输入','Verify input'],['编辑与追踪','Edit & trace'],['电子与结构','Electrons & geometry'],
  ['收敛与对照','Convergence'],['动力学与路径','Dynamics & paths'],
  ['输入决策','Input decisions'],['试算与优化','Trials & tuning'],['材料模型','Materials'],
  ['采样与自由能','Sampling & free energy'],['构型与标注','Frames & labels']
];
const pages=cp2kLabTools.map(v=>v.name);
const idText=id=>String(id).padStart(2,'0');
const cap=12*1024*1024;
export async function openCp2kLab({parent,main,files,original=files,generated,saveArchive,preflight={},stage,frame,initialPage}) {
  const doc=parent.ownerDocument,win=doc.defaultView;
  const t=(zh,en)=>(win.rdtLocale?.language||doc.documentElement.lang||'').startsWith('en')?en:zh;
  const tr=pair=>t(...pair),err=e=>t(e.message,e.english||e.message);
  const ref=await loadSchema();
  if (!parent.isConnected || parent.open===false || parent.querySelector('dialog.cp2k-lab')) return;
  const history=fileHistory(files),baseline=new Map(original),forms=new Map(),uploads=new Map();
  let p=await parseDraft(main,files,ref),page=Number.isInteger(initialPage) && pages[initialPage-1]?initialPage:5,disposed=false,busy=false,dirty=false,selected=main,line=0;
  let queue=[],pending,unmount=[],saved=new Map(files),returned=false;
  const config={mode:preflight.localAvailable?'wsl':preflight.remoteDirectory?'remote':'reference',
    directory:preflight.localAvailable?'/tmp':preflight.remoteDirectory||'/tmp',executable:'auto',dataDirectory:''};
  const suggestion=generated?await parseDraft('generator.inp',new Map([['generator.inp',generated]]),ref):null;
  if (!parent.isConnected || parent.open===false || parent.querySelector('dialog.cp2k-lab')) return;
  const state={profile:null,targets:new Map(),config,ref,cache:{},preflight,baseline,main,generated,suggestion,frame,history,err};
  const el=(tag,text='',cls='')=>Object.assign(doc.createElement(tag),{className:cls,textContent:text??''});
  function box(cls,...nodes){const n=el('div','',cls);n.append(...nodes.filter(v=>v!=null));return n;}
  const bar=(...nodes)=>box('cl-bar',...nodes);
  const dialog=el('dialog','','cp2k-lab');
  dialog.dataset.rdtVerbatim='';dialog.translate=false;dialog.setAttribute('aria-labelledby','cl-title');
  const title=el('h2',t('CP2K 输入实验室','CP2K input lab'));title.id='cl-title';
  const status=el('div','','cl-status');status.setAttribute('role','status');
  const center=el('section','','cl-page'),nav=el('nav','','cl-nav'),source=el('section','','cl-source');
  const editing=el('textarea','','cl-text');editing.spellcheck=false;editing.wrap='off';
  editing.setAttribute('aria-label',t('项目原文副本','Project source copy'));
  const head=el('h3'),target=el('button','','cl-target'),picker=el('select','','cl-picker');
  picker.setAttribute('aria-label',t('选择工具','Choose tool'));
  const say=(text,bad=false)=>{status.textContent=text;status.dataset.bad=String(bad);};
  const stop=el('button',t('当前算例后停止','Stop after this case'),'cl-stop');
  stop.type='button';stop.hidden=true;
  const quiet=()=>say(t('仅修改内存副本，原文件保持不变。','Edits stay in memory. Original files are untouched.'));
  const changed=()=>p.files.size!==saved.size || [...p.files].some(([k,v])=>v!==saved.get(k));
  const handle=(fn,allow=false)=>async event=>{
    if(busy||disposed)return;
    if(!allow && dirty){say(t('请先暂存或撤销原文输入。','Stage or discard the source edit first.'),true);return;}
    try{
      busy=true;dialog.setAttribute('aria-busy','true');quiet();
      const run=fn(event);
      if(run?.then){
        dialog.dataset.running='true';
        pane.inert=true;dialog.querySelector('.cl-footer .cl-bar').inert=true;
        dialog.querySelector('.cl-header').inert=true;
        say(t('正在处理，请稍候…','Working…'));
        await run;
      }
    }catch(e){say(err(e),true);}
    finally{
      busy=false;dialog.removeAttribute('aria-busy');
      if(dialog.dataset.running){
        delete dialog.dataset.running;stop.hidden=true;stop.onclick=null;
        pane.inert=false;dialog.querySelector('.cl-footer .cl-bar').inert=false;
        dialog.querySelector('.cl-header').inert=false;
        if(status.textContent===t('正在处理，请稍候…','Working…'))quiet();
      }
    }
  };
  const button=(label,fn,cls='',allow=false)=>{
    const n=el('button',label,cls);n.type='button';n.addEventListener('click',handle(fn,allow));return n;
  };
  const fieldWrap=(title,node)=>{const n=el('label','','cl-field');n.append(el('span',title),node);return n;};
  const go=id=>{
    if(dirty)return;
    page=id;pending=null;dialog.classList.remove('cl-reading');render(true);
  };
  const close=button(t('关闭','Close'),requestClose,'',true);
  function requestClose(){
    if(!returned && (dirty||changed()||queue.length||pending)){
      const msg=t('尚有未另存的修改或预览。丢弃并关闭？','Discard unsaved edits and previews?');
      if(!win.confirm(msg))return;
    }
    dialog.close();
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)requestClose();});
  const filter=el('input');filter.type='search';filter.placeholder=t('查找工具或关键词','Search tools');
  filter.setAttribute('aria-label',filter.placeholder);
  const links=[];
  const list=box('cl-tools');
  nav.append(filter,list);nav.setAttribute('aria-label',picker.getAttribute('aria-label'));
  groups.forEach((group,i)=>{
    const g=el('optgroup');g.label=tr(group);picker.append(g);
    const block=el('div','','cl-group');block.append(el('h4',tr(group)));list.append(block);
    const start=i<5?6*i:30+5*(i-5);
    pages.slice(start,start+(i<5?6:5)).forEach((pair,j)=>{
      const id=start+j+1,label=tr(pair),option=el('option',idText(id)+'  '+label);option.value=String(id);g.append(option);
      const b=button(label,()=>go(id),'cl-link');
      b.prepend(el('span',idText(id)));b.dataset.tool=String(id);b.title=pair[2];
      links.push(b);block.append(b);
    });
  });
  filter.oninput=()=>{
    links.forEach((b,i)=>b.hidden=!pages[i].join(' ').toLowerCase().includes(filter.value.trim().toLowerCase()) &&
      !idText(i+1).includes(filter.value.trim()));
    for(const g of nav.querySelectorAll('.cl-group'))g.hidden=!g.querySelector('button:not([hidden])');
  };
  filter.onkeydown=e=>{
    if(e.key!=='Enter'||e.isComposing)return;
    const first=links.find(b=>!b.hidden);
    if(first){e.preventDefault();first.click();first.focus({preventScroll:true});}
  };
  picker.onchange=handle(()=>go(+picker.value));
  target.type='button';target.addEventListener('click',handle(()=>go(2)));
  const filesList=el('select'),position=el('span'),sourceToggle=button(t('原文','Source'),()=>{
    dialog.classList.toggle('cl-reading');
    if(dialog.classList.contains('cl-reading'))editing.focus();
  },'cl-switch',true);
  filesList.setAttribute('aria-label',t('项目文件','Project file'));
  const undo=button(t('撤销','Undo'),()=>update('undo')),redo=button(t('重做','Redo'),()=>update('redo'));
  const review=button('',()=>go(12));
  const zip=button(t('另存 ZIP','Save ZIP'),()=>save(main.split('/').at(-1).replace(/\.[^.]+$/,'')+'-lab',p.files,true),'primary');
  zip.hidden=!saveArchive;
  const submit=button(t('返回并暂存','Return & stage'),async()=>{
    insist(!p.error && !pending && !queue.length,'请先解决原文错误及未确认的预览。','Resolve source errors and pending previews first.');
    await stage(history.files);returned=true;dialog.close();
  });
  submit.hidden=!stage;
  const draft=button(t('暂存原文','Stage edit'),()=>{
    const text=p.files.get(selected),eol=text.match(/\r\n|\n|\r/)?.[0]||'\n';
    const old=lines(text),next=editing.value.split('\n');
    let a=0,b=0;
    while(a<Math.min(old.length,next.length)&&old[a]===next[a])a++;
    while(b<Math.min(old.length,next.length)-a&&old.at(-b-1)===next.at(-b-1))b++;
    const ends=text.match(/\r\n|\n|\r/g)||[];
    const nextText=next.map((v,i)=>v+(i===next.length-1?'':(i<a?ends[i]:i>=next.length-b?ends[i+old.length-next.length]:null)??eol)).join('');
    return update(new Map(p.files).set(selected,nextText));
  },'',true);
  const reset=button(t('还原','Discard edit'),()=>{dirty=false;showSource();sync();},'',true);
  const tools=button(t('返回工具','Tools'),()=>dialog.classList.remove('cl-reading'),'cl-switch',true);
  source.append(bar(filesList,position,tools),editing,bar(draft,reset));
  function sync(){
    filesList.disabled=picker.disabled=dirty;undo.disabled=dirty||!history.canUndo;redo.disabled=dirty||!history.canRedo;
    zip.disabled=dirty||!!pending||!!queue.length||!!p.error;
    submit.disabled=dirty||!history.canUndo||!!p.error||!!pending||!!queue.length;
    draft.disabled=reset.disabled=!dirty;review.textContent=t('改动','Changes')+(queue.length?' · '+queue.length:'');
    target.textContent=state.profile?'CP2K '+state.profile.version+' · '+config.mode.toUpperCase():t('9.1 参考 · 未核验','9.1 reference · Unverified');
    target.dataset.live=String(!!state.profile);dialog.dataset.dirty=String(dirty);
    center.inert=dirty;nav.inert=dirty;
  }
  function showSource(){
    if(!p.files.has(selected)){selected=main;line=0;}
    filesList.replaceChildren(...[...p.files.keys()].map(name=>Object.assign(el('option',name),{value:name})));
    filesList.value=selected;
    editing.value=p.files.get(selected);
    line=Math.min(Math.max(0,line),lines(editing.value).length-1);
    position.textContent='L'+(line+1);
    const begin=editing.value.split('\n').slice(0,line).reduce((n,r)=>n+r.length+1,0);
    editing.setSelectionRange(begin,begin);
    editing.scrollTop=Math.max(0,line-4)*20;
  }
  function locate(r){
    if(!r || !p.files.has(r.name??r.file))return;
    selected=r.name??r.file;line=r.index;showSource();
    if(win.matchMedia('(max-width: 880px)').matches)dialog.classList.add('cl-reading');
    editing.focus();const a=editing.selectionStart,b=editing.value.indexOf('\n',a);
    editing.setSelectionRange(a,b<0?editing.value.length:b);
    editing.scrollTop=Math.max(0,line-4)*20;
  }
  const jump=r=>r && p.files.has(r.name??r.file)?button(loc(r),()=>locate(r),'cl-location'):'—';
  filesList.onchange=()=>{selected=filesList.value;line=0;showSource();if(page===9)render();};
  function cursor(){
    const at=editing.value.slice(0,editing.selectionStart).split('\n').length-1;
    if(at===line)return;
    line=at;position.textContent='L'+(line+1);if(!dirty && !busy && page===9)render();
  }
  editing.oninput=()=>{
    dirty=editing.value!==p.files.get(selected).replace(/\r\n?/g,'\n');sync();cursor();
    if(dirty)say(t('原文编辑中。暂存后重新分析，并清除待确认方案。','Staging this edit will recompute checks and clear pending proposals.'));
    else quiet();
  };
  editing.addEventListener('keyup',cursor);editing.addEventListener('click',cursor);
  const pane=box('cl-space',nav,box('cl-main',bar(head,picker),center),source);
  dialog.append(box('cl-header',title,target,sourceToggle,close),pane,box('cl-footer',status,stop,bar(undo,redo,review,submit,zip)));
  async function update(next){
    if(typeof next==='string')history[next]();
    else{
      const checked=await parseDraft(main,next,state.profile?.schema||ref);
      if(!history.apply(checked.files)) {dirty=false;showSource();sync();return;}
    }
    dirty=false;queue=[];pending=null;
    state.cache={};state.results=null;uploads.clear();forms.clear();
    p=await parseDraft(main,history.files,state.profile?.schema||ref);
    showSource();render();
    const count=analyzeSyntax(p).issues.length+solverChecks(p,state.profile).length;
    say(t('副本已更新。语法和求解器复查有 '+count+' 项提示，运行结果需重验。',
      'Copy updated. '+count+' syntax and solver notices. Recheck runtime results.'),count>0);
  }
  async function save(stem,map,current=false){
    insist(saveArchive,'当前入口不能保存项目。','No ZIP saver at this entry.');
    insist(map.size>0 && map.size<=1500,'项目文件数超限。','Too many files.');
    const names=new Set(),files=[];let size=0;const encoder=new TextEncoder();
    for(const [name,text] of map){
      const key=requireName(name).toLowerCase();
      insist(typeof text==='string'&&!names.has(key),'文件重名或非文本。','Duplicate file or non-text content.');
      names.add(key);files.push({name,text});
      size+=encoder.encode(text).byteLength;
    }
    insist(size<64*1024*1024,'请分批另存。','Save in smaller batches.');
    const name=stem.replace(/[^\w.-]/g,'_').slice(0,60)+'.zip',result=await saveArchive(name,files);
    if(current && !result?.cancelled)saved=new Map(map);
    say(result?.cancelled?t('已取消。','Cancelled.'):t('已另存 ','Saved ')+name);
  }
  function preview(files,title,options={}){
    const changes=diffs(p.files,files);
    insist(changes.length,'没有需要修改的字段。','No fields changed.');
    pending={files,title,changes,...options};render(true);
  }
  function prepare(name,sets,options={}){
    const parts=volumes(sets);
    insist(parts.length,'没有可导出的算例。','No cases to export.');
    if(parts.length===1)return preview(parts[0],name,{...options,exportOnly:true});
    preview(parts[0],name,{...options,exportOnly:true,parts,part:0});
  }
  function invalidateTarget(){
    state.profile=null;state.cache={};state.results=null;pending=null;queue=[];p.schema=ref;sync();
  }
  function select(profile){
    state.profile=profile;state.cache={};pending=null;queue=[];state.results=null;p.schema=profile?.schema||ref;
    render();
  }
  function mut(key,initial) {
    if(!forms.has(page))forms.set(page,{});
    const form=forms.get(page);return form[key]??=initial;
  }
  function refreshField(node) {
    if (busy||disposed||!node.isConnected) return;
    const key=node.dataset.param,focused=doc.activeElement===node;
    const start=node.selectionStart,end=node.selectionEnd,top=center.scrollTop;
    render();
    const current=[...center.querySelectorAll('[data-param]')].find(n=>n.dataset.param===key);
    if (current && focused) {
      current.focus({preventScroll:true});
      if(start!=null && end!=null)current.setSelectionRange(start,end);
    }
    center.scrollTop=top;
  }
  function field(key,label,initial,choices,refresh=false) {
    const n=el(choices?'select':'input');n.dataset.param=key;
    const val=mut(key,String(initial??''));
    if(choices)for(const item of choices){
      const [v,text]=Array.isArray(item)?item:[item,item];
      n.append(Object.assign(el('option',text),{value:String(v)}));
    }
    n.value=val;
    if(choices && n.selectedIndex<0){n.selectedIndex=0;forms.get(page)[key]=n.value;}
    const model=forms.get(page);
    n.oninput=e=>{
      if (!n.isConnected) return;
      model[key]=n.value;
      if(!choices && refresh && !e.isComposing)refreshField(n);
    };
    if(!choices && refresh)n.oncompositionend=()=>refreshField(n);
    n.onchange=()=>{model[key]=n.value;if(refresh)refreshField(n);};
    return fieldWrap(label,n);
  }
  function toggle(key,label,initial=false,refresh=false){
    const n=el('input');n.type='checkbox';n.dataset.param=key;n.checked=mut(key,initial);
    n.onchange=()=>{forms.get(page)[key]=n.checked;if(refresh)refreshField(n);};
    return fieldWrap(label,n);
  }
  function resetReadback(){
    if(page===51)delete state.cache.pool;
    if(page===53||page===55)delete state.cache['labels'+page];
    if(page===53){delete state.cache.focused;forms.delete(54);}
  }
  const uploadKey=key=>page+':'+key;
  function upload(key,label,multi=false,raw=false){
    const n=el('input');n.type='file';n.multiple=multi;n.dataset.upload=key;
    const id=uploadKey(key),current=uploads.get(id)||[];
    n.onchange=handle(async()=>{
      const list=[...n.files];
      if(!list.length)return;
      const batch=key==='grid'&&page===21;
      if(!batch){uploads.delete(id);resetReadback();}
      if(page===40&&['logs','inputs'].includes(key))delete state.cache.retries;
      const form=forms.get(page);
      if(key==='psf')form.confirmTypes=false;
      if(page===28)form.confirmOrder=false;
      if(page===49&&['path','band'].includes(key)){form.confirm=false;form.energies='';}
      delete form.camera;
      try{
        insist(batch?list.length<=1200&&list.every(f=>f.size<=cap*6):list.length<=256 && (raw||list.reduce((s,f)=>s+f.size,0)<=cap*6),
          '文件过大，请按窗口分组或缩短日志。','Use smaller logs or fewer files.');
        const records=[];
        let bytes=0;
        for(const f of list){
          if(batch)say(t('正在核对 ','Verifying ')+(records.length+1)+' / '+list.length);
          const text=raw?'':new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer());
          insist(raw||!text.includes('\0'),'只接受 UTF-8 文本。','UTF-8 text required.');
          const record={name:f.name,size:f.size,text};
          records.push(batch?await gridRecord(record):record);
          if(batch) {
            bytes+=JSON.stringify(records.at(-1)).length;
            insist(bytes<=32*1024**2,'结果摘要过大，请分批。','Result summaries too large. Split the batch.');
          }
        }
        const next=batch?mergeScans(current,records).records:records;
        if(batch)insist(JSON.stringify(next).length<=36*1024**2,'摘要过大，请先另存并分组。','Save the checkpoint and use smaller sets.');
        uploads.set(id,next);
        if(batch)say(t('新增 / 忽略重复 ','Added / duplicates skipped ')+(next.length-current.length)+' / '+(current.length+records.length-next.length));
      }finally{render();}
    });
    const wrap=box('cl-drop',fieldWrap(label,n));
    if(current.length){
      n.classList.add('cl-replace');
      wrap.append(button((current.length>5?t('清空','Clear')+' ('+current.length+')':current.map(f=>f.name).join(', '))+' ×',()=>{
        uploads.delete(id);resetReadback();
        if(key==='psf')forms.get(page).confirmTypes=false;
        if(page===28)forms.get(page).confirmOrder=false;
        render();
      },'cl-location'));
    }
    return wrap;
  }
  const note=(text,tone='')=>el('p',text,'cl-note '+tone);
  const titleNode=text=>el('h4',text);
  const pre=(text,cls='')=>el('pre',text,cls);
  const add=(...items)=>center.append(...items.filter(v=>v!=null));
  function fold(label,text,open=false){
    const n=el('details');n.open=open;n.append(el('summary',label),typeof text==='string'?pre(text):text);return n;
  }
  function table(headers,rows){
    const wrap=box('cl-scroll'),tab=el('table');wrap.append(tab);
    function row(values,th=false){
      const tr=el('tr');
      for(const v of values){
        const c=el(th?'th':'td');
        if(v?.nodeType)c.append(v);else c.textContent=v??'—';
        tr.append(c);
      }
      return tr;
    }
    tab.createTHead().append(row(headers,true));const tbody=tab.createTBody();
    let count=0;
    const more=button(t('再显示 100 行','Show 100 more'),pageIn);
    function pageIn(){
      for(const values of rows.slice(count,count+100))tbody.append(row(values));
      count+=100;more.hidden=count>=rows.length;
    }
    wrap.append(more);pageIn();return wrap;
  }
  function diffList(changes){
    const holder=box('cl-diff');
    for(const h of changes)holder.append(el('strong',h.name+' · L'+h.line+' → '+h.nextLine),
      ...[h.old.length?pre(h.old.map(s=>'- '+s).join('\n'),'cl-del'):null,
        h.next.length?pre(h.next.map(s=>'+ '+s).join('\n'),'cl-add'):null].filter(Boolean));
    return holder;
  }
  function previewPage(){
    const {files,title,changes,exportOnly,combined,parts,part}=pending;
    const stem=parts?title+'-part'+String(part+1).padStart(3,'0')+'-of-'+parts.length:title;
    if(parts)add(note(t('分卷另存，每卷含完整算例。','Save each volume separately. Cases are kept intact.')),
      bar(...parts.map((v,i)=>button((i===part?'✓ ':'')+(i+1)+' / '+parts.length,()=>{
        pending={...pending,files:v,part:i};render(true);
      }))));
    const back=button(t('返回','Back'),()=>{pending=null;render();});
    const apply=button(t('确认暂存','Apply to copy'),()=>update(files),'primary');
    apply.hidden=exportOnly;
    const addTo=button(t('加入联动修改','Queue changes'),()=>{
      queue.push(pending);pending=null;render();say(t('已加入方案，可在「联动修改」合并。','Queued. Open Review changes to combine.'));
    });
    addTo.hidden=exportOnly||combined;
    const output=button(t('另存此方案 ZIP','Save this ZIP'),()=>save(exportOnly?stem:'cp2k-variant',files),'primary');
    output.hidden=!saveArchive;
    const approval=el('label','','cl-approval');
    if(pending.physics){
      const n=el('input');n.type='checkbox';n.dataset.confirm='model';
      n.onchange=()=>{apply.disabled=addTo.disabled=output.disabled=!n.checked;};n.onchange();
      approval.append(n,el('span',t('我已核对模型、采样方式与计算条件的变化。','I reviewed the changes to the model, sampling and calculation settings.')));
    }
    add(titleNode(stem),pending.notice?note(pending.notice):null,pending.physics?approval:null,bar(back,apply,addTo,output),note(exportOnly?
      t('只导出下列文件。需要的库、初始波函数和轨迹请自行准备。','Only these files are exported. Supply external libraries, wavefunctions and trajectories separately.'):
      t('确认后只更新内存副本。暂存或撤销会清空待合并方案。','Applies in memory. Applying or undoing clears the queue.')));
    if(exportOnly){
      if(files.size<=30)for(const [name,text] of files)add(fold(name,text,files.size===1));
      else {
        const names=[...files.keys()],pick=el('select'),content=pre(files.get(names[0]));
        for(const name of names)pick.append(Object.assign(el('option',name),{value:name}));
        pick.onchange=()=>{content.textContent=files.get(pick.value);};
        add(fieldWrap(t('逐文件预览','Preview file')+' · '+names.length,pick),content);
      }
    }else {
      add(diffList(changes));
      if(pending.expansion?.length)add(titleNode(t('展开后生效的行','Effective lines after expansion')),
        table([t('来源','Source'),t('原值','Before'),t('新值','After')],pending.expansion.map(([key,a,b])=>[key.replace('\t',':L').replace(/:L(\d+)$/,(_,i)=>':'+(+i+1)),a,b])));
      for(const name of new Set(changes.map(c=>c.name)))add(fold(name+' · '+t('完整对照','Full comparison'),
        box('cl-road',box('cl-card',titleNode(t('原文','Before')),pre(p.files.get(name))),box('cl-card',titleNode(t('新文','After')),pre(files.get(name))))));
    }
  }
  function queuePage(){
    const changes=diffs(baseline,p.files);
    add(note(t('在某项预览中选择「加入联动修改」，再合并到同一份副本。不会自动决定电子设置。',
      'Queue previews here before merging. Electronic settings always require a choice.')));
    for(const [i,item] of queue.entries())
      add(bar(button('× '+item.title,()=>{queue.splice(i,1);render();})),diffList(item.changes));
    add(bar(button(t('查看复查详情','Review checks'),()=>go(5)),button(t('核对重复定义','Check duplicates'),()=>go(10)),
      button(t('比较求解路线','Compare solvers'),()=>go(19))));
    if(queue.length)add(button(t('合并预览','Preview merge'),()=>{
      preview(combine(p,queue.map(x=>x.files)),t('联动方案','Combined changes'),{combined:true,physics:queue.some(q=>q.physics)});
    },'primary'));
    add(titleNode(t('与最初输入对照','Changes from original')+' · '+changes.length),
      changes.length?diffList(changes):note(t('尚未改动。','No edits.')));
  }
  function render(first=false){
    if(disposed)return;
    unmount.splice(0).forEach(fn=>fn());
    center.replaceChildren();if(first)center.scrollTop=0;
    head.textContent=idText(page)+'   '+tr(pages[page-1]);picker.value=String(page);
    dialog.dataset.page=String(page);
    links.forEach((n,i)=>n.setAttribute('aria-current',i+1===page?'page':'false'));
    if(first && !links[page-1].hidden)links[page-1].scrollIntoView({block:'nearest'});
    sync();
    if(!forms.has(page))forms.set(page,{});
    const ui={...state,label:id=>tr(pages[id-1]),doc,t,err,el,box,bar,add,note,h:titleNode,pre,table,button,jump,field,toggle,fold,upload,render,
      invalidateTarget,select,go,locate,save,preview,prepare,forms,form:forms.get(page),page,p,selected,line,state,mut,
      allowStop:fn=>{stop.hidden=false;stop.disabled=false;stop.onclick=()=>{stop.disabled=true;fn();};},
      setData:(key,records,to=page)=>uploads.set(to+':'+key,records),say,
      data:key=>uploads.get(uploadKey(key))||[],first:key=>uploads.get(uploadKey(key))?.[0],
      retain:fn=>unmount.push(fn)};
    attachFigures(ui);
    try{
      if(pending)return previewPage();
      if(p.error)add(note(p.error,'warn'),p.errorAt?jump(p.errorAt):null);
      if(page===12)queuePage();
      else if(page<15||page===16)sourcePage(ui);
      else if(page<25)designPage(ui);
      else if(page<=30)motionPage(ui);
      else if(page<=35)advicePage(ui);
      else if(page<=40)experimentPage(ui);
      else if(page<=45)materialsPage(ui);
      else if(page<=50)reactionPage(ui);
      else labelPage(ui);
    }catch(e){
      add(note(err(e),'warn'),bar(button(t('查看分层预检','Review checks'),()=>go(5)),
        button(t('转到原文','Show source'),()=>locate({name:selected,index:line}))));
    }
  }
  const language=()=>{if(dialog.open && !busy)render();};
  win.addEventListener('rdt-language-change',language);
  function release(){
    if(disposed)return;
    disposed=true;unmount.splice(0).forEach(f=>f());uploads.clear();
    win.removeEventListener('rdt-language-change',language);parent.removeEventListener('close',release);dialog.remove();
  }
  parent.addEventListener('close',release);dialog.addEventListener('close',release);
  parent.append(dialog);dialog.showModal();showSource();quiet();render(true);
  return {dialog,close:release};
}
