export function scientificDialog(parent,title) {
  const doc=parent.ownerDocument,win=doc.defaultView;
  const el=(tag,text='',className='')=>Object.assign(doc.createElement(tag),{textContent:text,className});
  const button=(text,handler)=>{const node=Object.assign(el('button',text),{type:'button'});node.onclick=handler;return node;};
  const input=(type,attrs={})=>Object.assign(el('input'),{type,...attrs});
  const field=(label,node)=>{const wrap=el('label','','vout-field');wrap.append(el('span',label),node);return wrap;};
  const options=(select,entries)=>select.replaceChildren(...entries.map(([value,label])=>Object.assign(el('option',label),{value})));
  const select=(entries=[])=>{const node=el('select');options(node,entries);return node;};
  const fields=(...nodes)=>{const body=el('div','','vout-actions');body.append(...nodes);return body;};
  const dialog=el('dialog','','cp2k-builder cp2k-project-dialog');
  const header=el('header','','cp2k-builder-header');
  const heading=el('h2',title);
  header.append(heading,button('关闭',()=>dialog.close()));
  dialog.setAttribute('aria-label',title);
  const body=el('div','','cp2k-project-pane is-active'),status=el('p','','vout-status');
  status.setAttribute('role','status');
  dialog.append(header,body);parent.append(dialog);
  function fileControl(entries,label,filter=()=>true) {
    const dropdown=select([['','选择同目录文件'],...entries.filter(filter).map(item=>[item.path,item.name])]);
    const path=input('text',{placeholder:'可输入文件名或服务器绝对路径'});
    dropdown.onchange=()=>{path.value='';};
    return {dropdown,path,fields:[field(label,dropdown),field('指定路径（可选）',path)],value:()=>path.value.trim() || dropdown.value};
  }
  return {doc,win,el,button,input,field,options,select,fields,dialog,body,status,fileControl,
    open(dispose){dialog.addEventListener('close',()=>{dispose?.();dialog.remove();},{once:true});dialog.showModal();
      return ()=>{if (dialog.open) dialog.close();};}};
}

export const canvasPng=canvas=>new Promise((resolve,reject)=>canvas.toBlob(
  blob=>blob ? resolve(blob) : reject(Error('无法生成 PNG。')),'image/png'));
