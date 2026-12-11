import {cp2kArchivePath,cp2kDependencies} from './cp2k-workflows.mjs';

const key='rdt.cp2k.templates.v1';
const maxBytes=2_000_000;

export function cp2kTemplates(storage) {
  const saved=JSON.parse(storage.getItem(key) ?? '[]');
  if (!Array.isArray(saved)) throw Error('无法读取本机 CP2K 模板。');
  return saved.filter(entry=>entry && typeof entry.name==='string' && typeof entry.main==='string' &&
    cp2kArchivePath(entry.main) && !entry.main.includes('/') &&
    Array.isArray(entry.files) && entry.files.every(file=>Array.isArray(file) && typeof file[0]==='string' &&
      cp2kArchivePath(file[0]) && typeof file[1]==='string') && entry.files.some(([name])=>name===entry.main));
}

export async function saveCp2kTemplate(storage,name,project,files,read) {
  name=name.trim();
  if (!name || name.length>80) throw Error('请输入模板名称，最多 80 字。');
  if (project.error) throw Error('请先修正未解析的输入或包含文件。');
  const contents=new Map(files);
  for (const {key,value} of cp2kDependencies(project.expanded,{detailed:true})) {
    const path=value.replace(/^(?:\.\/)+/,'');
    if (!['COORD_FILE_NAME','CELL_FILE_NAME'].includes(key) || !cp2kArchivePath(path) || contents.has(path)) continue;
    contents.set(path,await read(project.base+path));
  }
  const entries=cp2kTemplates(storage);
  if (entries.some(row=>row.name.toLowerCase()===name.toLowerCase())) throw Error('模板名称已存在，请使用另一个名称。');
  const used=new Set();
  for (const [path,text] of contents) {
    if (!cp2kArchivePath(path) || used.has(path.toLowerCase()) || typeof text!=='string')
      throw Error('项目含无法写入模板的路径或名称冲突。');
    used.add(path.toLowerCase());
  }
  const serialized=JSON.stringify([...entries,{name,main:project.main,files:[...contents]}]);
  if (new TextEncoder().encode(serialized).byteLength>maxBytes) throw Error('本机模板总量已达 2 MiB，可删除旧模板或继续使用项目 ZIP。');
  storage.setItem(key,serialized);
}

export function removeCp2kTemplate(storage,name) {
  storage.setItem(key,JSON.stringify(cp2kTemplates(storage).filter(row=>row.name!==name)));
}

export function chooseCp2kTemplate(parent) {
  const doc=parent.ownerDocument, entries=cp2kTemplates(doc.defaultView.localStorage);
  if (!entries.length) throw Error('请先在 CP2K 项目编辑器的「片段库」保存一个项目模板。');
  const dialog=doc.createElement('dialog');
  dialog.className='cp2k-builder cp2k-template-dialog';
  const body=doc.createElement('form');body.method='dialog';body.className='cp2k-project-pane is-active';
  const title=doc.createElement('h2');title.textContent='复用本机 CP2K 模板';title.id='cp2k-template-heading';
  dialog.setAttribute('aria-labelledby',title.id);
  const label=doc.createElement('label');label.className='cp2k-builder-field';
  const select=doc.createElement('select');
  label.append('项目模板',select);
  for (const [i,entry] of entries.entries()) select.append(Object.assign(doc.createElement('option'),
    {value:String(i),textContent:entry.name+' · '+entry.main}));
  const actions=doc.createElement('div');actions.className='cp2k-project-actions';
  for (const [value,text] of [['cancel','取消'],['open','打开模板副本']]) {
    actions.append(Object.assign(doc.createElement('button'),{type:'submit',value,textContent:text}));
  }
  body.append(title,label,actions);dialog.append(body);parent.append(dialog);dialog.showModal();
  return new Promise(resolve=>dialog.addEventListener('close',()=>{
    const result=dialog.returnValue==='open' ? entries[Number(select.value)] : undefined;
    dialog.remove();resolve(result);
  },{once:true}));
}
