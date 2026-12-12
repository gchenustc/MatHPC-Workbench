import {cp2kDifferences} from './cp2k-diff.mjs';
import {loadSchema} from './cp2k-project-view.mjs';

const pageSize=40,context=24;

// Keep only line offsets outside the visible context. Even an unstructured
// file can be inspected without injecting its entire contents into the DOM.
function lineIndex(text) {
  const offsets=[0];
  for (const match of text.matchAll(/\r\n|[\r\n]/g)) {
    if (offsets.length>=200000) return null;
    offsets.push(match.index+match[0].length);
  }
  return {count:offsets.length,line:i=>text.slice(offsets[i],offsets[i+1]).replace(/[\r\n]+$/,'')};
}

export function showCp2kDifferences({parent,source,generated,name,original,onClose}) {
  const doc=parent.ownerDocument,win=doc.defaultView;
  const tr=(zh,en)=>win.rdtLocale?.language==='en' ? en : zh;
  const el=(tag,cls='',text='')=>Object.assign(doc.createElement(tag),{className:cls,textContent:text});
  const button=(label,run,cls='small')=>{
    const b=el('button',cls,label);b.type='button';b.onclick=run;return b;
  };
  const title=el('h2'),close=button('',()=>dialog.close()),header=el('header','cp2k-builder-header');
  const dialog=el('dialog','cp2k-diff');
  dialog.setAttribute('translate','no');
  const picker=Object.assign(el('input'),{type:'file',accept:'.inp,.inc,.restart,.txt',hidden:true});
  const choose=button('',()=>picker.click());
  const restore=button('',()=>{source=original;void refresh();});
  const actions=el('div','cp2k-diff-actions');actions.append(choose,restore,close,picker);
  header.append(title,actions);
  const note=el('p','cp2k-diff-note');note.setAttribute('role','status');
  const filter=Object.assign(el('input','cp2k-diff-filter'),{type:'search',maxLength:200});
  const tabs=el('div','cp2k-diff-filters'),toolbar=el('div','cp2k-diff-toolbar');
  const list=el('div','cp2k-diff-list'),pager=el('div','cp2k-diff-pager');
  const left=el('div','cp2k-diff-text'),right=el('div','cp2k-diff-text'),texts=el('div','cp2k-diff-texts');
  texts.append(left,right);toolbar.append(tabs,filter);
  const hint=el('p','cp2k-diff-hint');
  const inner=el('div','cp2k-diff-content');inner.append(note,toolbar,list,pager,texts,hint);
  dialog.append(header,inner);parent.append(dialog);
  let state='loading',generation=0,data,current,entries=[],active='all',page=0;
  let before,after=lineIndex(generated),fileError=false;
  const names=()=>({all:tr('全部','All'),changed:tr('已修改','Changed'),reset:tr('恢复默认','Reset'),
    removed:tr('已删除','Removed'),added:tr('已新增','Added')});
  function showSource(node,index,label,file,at,missing) {
    const top=el('div','cp2k-diff-source-header');
    const title=el('strong','',label),filename=el('span','',file);
    filename.title=file;top.append(title,filename);
    node.replaceChildren(top);
    if (!index) {
      node.append(el('p','cp2k-diff-note',!source && node===left ?
        tr('请先选择本机输入文件。','Choose a local input first.') :
        tr('超过 20 万行，请在文本编辑器中查看。','Over 200,000 lines. Open in a text editor.')));
      return;
    }
    const input=Object.assign(el('input'),{type:'number',min:1,max:index.count,value:(at ?? 0)+1});
    input.setAttribute('aria-label',label+tr(' · 跳至行',' · Go to line'));
    const lines=el('pre');
    lines.tabIndex=0;
    const change=line=>{
      const selected=Math.min(index.count-1,Math.max(0,line));
      input.value=selected+1;
      const start=Math.max(0,selected-3),end=Math.min(index.count,start+context);
      const items=[];
      for (let i=start;i<end;i++) {
        const row=el('span','cp2k-diff-line');
        const code=index.line(i);
        row.append(el('span','',i+1),doc.createTextNode(code.length<=8192 ? code : code.slice(0,8192)+' …'));
        if (i===selected && !missing) row.classList.add('is-current');
        items.push(row);
      }
      lines.replaceChildren(...items);
      lines.scrollTop=lines.scrollLeft=0;
    };
    const jump=()=>{if (input.checkValidity() && input.value) change(+input.value-1);};
    input.onchange=jump;
    input.onkeydown=event=>{if (event.key==='Enter') {event.preventDefault();jump();}};
    const move=dir=>button(dir<0 ? '‹' : '›',()=>change(+input.value-1+dir*(context-4)));
    const prev=move(-1),next=move(1);
    prev.title=tr('上一段','Previous lines');next.title=tr('下一段','Next lines');
    top.append(prev,input,el('small','','/ '+index.count),next);
    node.append(lines);change(at ?? 0);
  }
  function showTexts() {
    showSource(left,before,source?.processed ? tr('原输入 · 已展开','Expanded input') : tr('原输入','Original input'),
      source?.name ?? '',current?.leftLine,current?.before===undefined);
    showSource(right,after,tr('生成结果','Generated input'),name,current?.rightLine,current?.after===undefined);
  }
  const showValue=(value,missing)=>{
    const text=value==null ? missing : value || tr('已声明','Present');
    const span=el('code','',text);span.title=text;return span;
  };
  function renderPage() {
    const caption=names();
    const rows=entries.slice(page*pageSize,(page+1)*pageSize);
    current=rows.includes(current) ? current : rows[0];
    const columns=el('div','cp2k-diff-columns');
    for (const label of [tr('变动','Status'),tr('区块与参数','Section and keyword'),tr('原值','Original'),tr('生成值','Generated')])
      columns.append(el('span','',label));
    list.replaceChildren(columns);
    for (const item of rows) {
      const row=button('',()=>{
        current=item;
        for (const other of list.querySelectorAll('button')) other.setAttribute('aria-pressed',String(row===other));
        showTexts();
      },'cp2k-diff-row');
      row.dataset.status=item.type;
      row.setAttribute('aria-pressed',String(item===current));
      const key=el('span','cp2k-diff-key');
      key.append(el('small','',item.parent),el('strong','',item.name));
      key.title=item.parent+' / '+item.name;
      row.append(el('span','cp2k-diff-badge',caption[item.type]),key,showValue(item.before,'—'),
        showValue(item.after,item.fallback ? tr('默认 ','Default ')+item.fallback : '—'));
      list.append(row);
    }
    if (!rows.length) list.append(el('p','cp2k-diff-note',tr('没有匹配的参数差异。','No matching parameter differences.')));
    list.scrollTop=0;
    const previous=button(tr('上一页','Previous'),()=>{page--;renderPage();});
    const next=button(tr('下一页','Next'),()=>{page++;renderPage();});
    previous.disabled=!page;next.disabled=(page+1)*pageSize>=entries.length;
    pager.hidden=entries.length<=pageSize;
    pager.replaceChildren(previous,el('span','',(page+1)+' / '+Math.ceil(entries.length/pageSize)),next);
    showTexts();
  }
  function restrict() {
    page=0;
    const term=filter.value.trim().toLowerCase();
    entries=data.rows.filter(row=>(active==='all' || row.type===active) &&
      (!term || [row.parent,row.name,row.before,row.after,row.fallback].some(v=>v?.toLowerCase().includes(term))));
    for (const b of tabs.children) b.setAttribute('aria-pressed',String(b.dataset.status===active));
    renderPage();
  }
  function draw() {
    title.textContent=tr('CP2K 输入差异','CP2K input comparison');dialog.setAttribute('aria-label',title.textContent);
    choose.textContent=tr('选择本机原输入','Choose local input');
    restore.textContent=tr('使用导入时的输入','Use imported input');
    restore.hidden=!original || original===source;
    close.textContent=tr('返回生成器','Back to generator');
    filter.placeholder=tr('搜索参数、区块或值','Find a keyword, section or value');
    filter.setAttribute('aria-label',filter.placeholder);
    note.textContent=fileError ? tr('读取失败或超过 8 MiB，原对照未更改。','Read failed or file exceeds 8 MiB. The previous comparison is unchanged.') :
      ({loading:tr('正在核对参数…','Checking parameters…'),
        empty:tr('当前结构未绑定输入。可选择本机 .inp、.inc 或 .restart，仅在此窗口中读取。','Choose a local .inp, .inc or .restart for comparison in this window.'),
        limit:tr('超过参数比较上限（200 万字符、3 万行或单行 65536 字符），仅展示原文。','Input exceeds parameter limits (2 million characters, 30,000 lines or 65,536 characters per line). Text only.'),
        invalid:tr('无法完整解析区块或变量。请核对两侧原文，或选择已展开的完整输入。','Could not resolve all sections or variables. Compare both texts or choose an expanded input.'),
        schema:tr('无法载入 CP2K 9.1 参数索引，仅展示原文。','CP2K 9.1 definitions unavailable. Text only.'),
        ready:tr('点击差异定位两侧原文。重复区块按顺序匹配，KIND 按标签匹配，坐标按原子顺序比较。','Select a change to locate it in both texts. Repeated sections and coordinates match by order, KIND sections by label.')})[state];
    hint.textContent=tr('恢复默认依据 CP2K 9.1 参数表，仅标记保留区块中的单值参数。原文每行最多显示 8192 字符。对照不会写入文件。',
      'Reset marks scalar keywords that return to CP2K 9.1 defaults in retained sections. Text shows up to 8,192 characters per line. Files remain unchanged.');
    toolbar.hidden=list.hidden=pager.hidden=!data;
    if (!data) {showTexts();return;}
    tabs.replaceChildren(...Object.entries(names()).map(([key,name])=>{
      const count=key==='all' ? data.rows.length : data.counts[key];
      const node=button(name+' '+count,()=>{active=key;restrict();});
      node.dataset.status=key;
      return node;
    }));
    restrict();
  }
  filter.oninput=()=>restrict();
  async function refresh() {
    const task=++generation;
    current=data=undefined;fileError=false;filter.value='';active='all';
    before=source ? lineIndex(source.text) : null;
    state=source ? 'loading' : 'empty';draw();
    if (!source) return;
    let schema;
    try {schema=await loadSchema();} catch {if (task===generation) {state='schema';draw();}return;}
    if (task!==generation) return;
    try {data=cp2kDifferences(source.text,generated,schema);state='ready';}
    catch (error) {state=error.message==='limit' ? 'limit' : 'invalid';}
    draw();
  }
  picker.onchange=async()=>{
    const file=picker.files[0];if (!file) return;
    picker.value='';
    const task=++generation;
    try {
      if (file.size>8*1024*1024) throw Error('size');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      if (task!==generation) return;
      if (!text.trim() || text.includes('\0')) throw Error('text');
      source={name:file.name,text};void refresh();
    } catch {if (task===generation) {fileError=true;draw();}}
  };
  win.addEventListener('rdt-language-change',draw);
  dialog.addEventListener('close',()=>{
    generation++;
    win.removeEventListener('rdt-language-change',draw);
    dialog.remove();onClose(source);
  },{once:true});
  dialog.showModal();void refresh();
  return ()=>dialog.close();
}
