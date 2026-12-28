import {requireCp2kOccupancy} from './site-occupancy.mjs';
import {readCp2kInput,exportCp2kPair,cp2kFileMode,cp2kFileArgument,cp2kFileRisk} from './cp2k-input.mjs';
import {cp2kArchivePath,cp2kCollectiveText,cp2kDependencyKey} from './cp2k-workflows.mjs';
import {coordinateTransform} from './geometry-edit.mjs';
import {decimalFormatter} from './precision.mjs';

const words=line=>[...line.matchAll(/"([^"]*)"|'([^']*)'|([^\s]+)/g)].map(hit=>hit[1] ?? hit[2] ?? hit[3]);
const comment=line=>line.match(/"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|[!#].*$/g)?.find(item=>/^[!#]/.test(item));
const indent=line=>/^[ \t]*/.exec(line)[0];
const kindKey=atom=>atom.label || atom.element;
const upper=value=>value?.toUpperCase();
const first=(node,...keys)=>node?.rows.find(row=>keys.includes(row.key));
const children=(node,key)=>node?.children.filter(child=>child.key===key) ?? [];
const only=(node,key)=>{
  const items=children(node,key);
  if (items.length>1) throw Error('当前区块有多个 '+key+'，请用参数树或原文指定实例。');
  return items[0];
};
const value=row=>row ? words(row.expanded).slice(1) : [];
const tagName=section=>section.args[0] || '';
const wrap=(key,lines)=>['&'+key,...lines.map(line=>'  '+line),'&END '+key.split(' ')[0]];

export function indexCp2kSchema(schema) {
  const byPath=new Map();
  for (const [path,repeat,parameter,ids,free=false] of schema.sections) {
    const keywords=ids.map(id=>{
      const [name,kind,count,defaultValue,unit,repeat,aliases,choices]=schema.keywords[id];
      return {path,name,kind,count,defaultValue,unit,repeat,aliases,choices};
    });
    byPath.set(path,{repeat,parameter,keywords,free});
  }
  return byPath;
}

// Review the source that will be saved, not just the expanded dependency
// list. An input can contain two references to the same physical file.
export function cp2kFileAlerts(index) {
  const alerts=new Map();
  for (const node of index?.sections ?? []) {
    if (!['TOPOLOGY','CELL','DFT','FRAME','REPLICA'].includes(node.key)) continue;
    for (const row of node.rows) if (cp2kFileRisk(row,node.key))
      alerts.set(row.id,{row,mode:cp2kFileMode(node.key,row.key)});
  }
  return [...alerts.values()];
}

export function indexCp2kProject(project) {
  if (project.error) throw Error(project.error);
  const root={id:'root',key:'',path:'',args:[],rows:[],children:[],parent:null}, stack=[root];
  const sections=[root];
  for (const [index,line] of project.records.entries()) {
    const parent=stack.at(-1);
    const [, ...args]=words(line.expanded);
    if (line.key==='&END') {
      if (stack.length===1 || args[0] && upper(args[0])!==parent.key)
        throw Error(line.name+':'+(line.index+1)+' 的结束区块与起始不一致。');
      parent.end=line;parent.endIndex=index;stack.pop();
    } else if (/^&[A-Z0-9_][A-Z0-9_-]*$/.test(line.key)) {
      const key=line.key.slice(1);
      const item={key,args,parent,open:line,openIndex:index,rows:[],children:[],
        id:line.id+'\t'+index,path:parent.path ? parent.path+'/'+key : key};
      parent.children.push(item);sections.push(item);stack.push(item);
    } else {
      parent.rows.push(line);
    }
  }
  if (stack.length!==1) throw Error('区块 &'+stack.at(-1).key+' 尚未闭合。');
  return {root,sections,systems:sections.filter(item=>item.path==='FORCE_EVAL/SUBSYS' || item.path==='SUBSYS')};
}

export function cp2kSectionCaption(node) {
  if (node.id==='root') return '输入根目录';
  const parts=[];
  for (let current=node;current.parent;current=current.parent) {
    const peers=children(current.parent,current.key);
    parts.unshift(current.key+(current.args.length ? ' '+current.args.join(' ') : '')+
      (peers.length>1 ? ' #'+(peers.indexOf(current)+1) : ''));
  }
  return parts.join(' / ')+' · '+node.open.name+':'+(node.open.index+1);
}

function makePatches(project) {
  const edits=new Map(), extra=new Map();
  function change(name,index,remove,lines) {
    if (!edits.has(name)) edits.set(name,[]);
    edits.get(name).push({index,remove,lines});
  }
  function unique(record) {
    if (!record || project.positions.get(record.id)!==1) throw Error('包含文件中的位置在输入中被重复引用，请先拆分共享内容。');
  }
  function set(record,lines) {
    unique(record);
    change(record.name,record.index,1,lines);
  }
  function insert(section,lines) {
    if (!lines.length) return;
    if (section.id==='root') {
      const count=project.documents.get(project.main).split(/\r\n|\n|\r/).length;
      change(project.main,count,0,lines);
      return;
    }
    unique(section.end);
    change(section.end.name,section.end.index,0,lines.map(line=>indent(section.end.raw)+'  '+line));
  }
  function replaceRows(rows,lines,node) {
    if (!rows.length) {insert(node,lines);return;}
    if (new Set(rows.map(row=>row.name)).size!==1) throw Error('该区块的目标行来自多个文件，请先指定一个坐标或参数片段。');
    const prefix=indent(rows[0].raw);
    for (const [i,row] of rows.entries()) {
      const del=comment(row.raw);
      set(row,[...(del ? [indent(row.raw)+del] : []),...(i===0 ? lines.map(line=>prefix+line) : [])]);
    }
  }
  function removeSection(node) {
    const records=project.records.slice(node.openIndex,node.endIndex+1);
    const name=node.open.name;
    if (records.some(row=>row.name!==name)) throw Error(node.key+' 跨越多个包含文件，请先用原文编辑。');
    const start=node.open.index, end=node.end.index;
    const raw=project.documents.get(name).split(/\r\n|\n|\r/);
    if (raw.slice(start,end+1).some(line=>/^\s*@/.test(line))) throw Error(node.key+' 中有预处理指令，请先用原文编辑。');
    records.forEach(unique);
    change(name,start,end-start+1,raw.slice(start,end+1).filter(line=>/^\s*[!#]/.test(line)));
  }
  function after(section,lines) {
    unique(section.end);
    change(section.end.name,section.end.index+1,0,lines.map(line=>indent(section.end.raw)+line));
  }
  function put(name,text) {
    if (!cp2kArchivePath(name) || [...project.documents.keys(),...extra.keys()]
      .some(key=>key!==name && key.toLowerCase()===name.toLowerCase()) || edits.has(name))
      throw Error('配套文件路径与项目输入或其他文件冲突。');
    extra.set(name,text);
  }
  function files() {
    const output=new Map([...project.documents,...extra]);
    for (const [name,patches] of edits) {
      const original=output.get(name);
      const eol=original.match(/\r\n|\n|\r/)?.[0] ?? '\n';
      const parts=original.split(/(\r\n|\n|\r)/);
      const grouped=new Map();
      for (const patch of patches) {
        const current=grouped.get(patch.index) ?? {index:patch.index,insert:[],replace:null};
        if (patch.remove) {
          if (current.replace) throw Error(name+' 的多个操作命中同一行。');
          current.replace=patch;
        } else current.insert.push(...patch.lines);
        grouped.set(patch.index,current);
      }
      let last=Infinity;
      for (const {index,insert,replace} of [...grouped.values()].sort((a,b)=>b.index-a.index)) {
        if (index+(replace?.remove ?? 0)>last) throw Error('同一文件的多个编辑区块重叠。');
        last=index;
        const entries=[...insert,...(replace?.lines ?? [])];
        if (index*2>=parts.length) {
          const suffix=parts.at(-1)==='' ? '' : eol;
          if (entries.length) parts.push(suffix+entries.join(eol)+eol);
        } else {
          const remove=2*(replace?.remove ?? 0);
          const edited=entries.length ? entries.flatMap(line=>[line,eol]) : [];
          parts.splice(index*2,remove,...edited);
        }
      }
      output.set(name,parts.join(''));
    }
    return output;
  }
  return {set,insert,after,replaceRows,removeSection,put,files};
}

function primitiveParameter(text,spec) {
  const {name,kind,count,choices}=spec;
  const input=text.trim();
  if (!input || /[#!\x00-\x1f]/.test(input) || /^[@&]/.test(input)) throw Error('请填写一行有效的 '+name+' 参数值。');
  const entries=words(input).filter(item=>!/^\[[^\]]+\]$/.test(item));
  if (!/\$\{?\w+/.test(input)) {
    if (count>0 && entries.length!==count && kind!=='string') throw Error(name+' 需要 '+count+' 个值。');
    const check={
      integer:item=>/^[+-]?\d+$/.test(item),
      logical:item=>/^(?:[TF]|\.?(?:TRUE|FALSE)\.?|YES|NO|ON|OFF|[01])$/i.test(item),
      real:item=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(item)
    }[kind];
    if (check && !entries.every(check)) throw Error(name+' 的值类型为 '+kind+'。');
    if (choices.length && !entries.every(entry=>choices.includes(upper(entry)))) throw Error(name+' 的可选值为 '+choices.join('、')+'。');
  }
  return input;
}

export function cp2kParameterTargets(index,spec) {
  let path=spec.path;
  for (;;) {
    const items=index.sections.filter(section=>section.path===path);
    if (items.length) return items;
    path=path.includes('/') ? path.slice(0,path.lastIndexOf('/')) : '';
  }
}

export function stageCp2kSnippet(project,section,snippet,{replace}={}) {
  if (!section || section.path!==snippet.parentPath) throw Error('请选择与片段相同的父区块。');
  const text=String(snippet.text).trimEnd();
  const lines=text.split(/\r\n|\n|\r/);
  if (!text || lines.length>3000 || text.includes('\0')) throw Error('片段为空或过大。');
  const content=lines.filter(line=>line.trim() && !/^\s*[#!]/.test(line));
  const [start,arg]=words(content[0] ?? '');
  if (upper(start)!=='&'+snippet.key || !/^&END(?:\s|$)/i.test(content.at(-1)?.trim() ?? ''))
    throw Error('片段需要包含一个完整的 CP2K 区块。');
  const conflicts=section.children.filter(node=>node.key===snippet.key &&
    (snippet.key!=='KIND' || upper(tagName(node))===upper(arg)));
  if (conflicts.length && !replace)
    throw Error('目标已有 '+snippet.key+'。可切换到替换，并查看差异后保存。');
  if (conflicts.length>1) throw Error('目标含多个同名区块，请通过原文确认替换位置。');
  const patches=makePatches(project);
  if (conflicts.length) patches.removeSection(conflicts[0]);
  const indentation=indent(lines[0]);
  patches.insert(section,lines.map(line=>line.startsWith(indentation) ? line.slice(indentation.length) : line));
  return patches.files();
}

export function stageCp2kParameter(project,index,spec,target,text,{occurrence,addAnother=false}={}) {
  if (!cp2kParameterTargets(index,spec).includes(target)) throw Error('请指定此参数所在的区块。');
  const input=primitiveParameter(text,spec);
  const mode=cp2kFileMode(spec.path.split('/').at(-1),spec.name);
  if (mode==='literal' && /^["']/.test(input))
    throw Object.assign(Error(spec.name+' 请直接填写文件名，可含空格，不要加引号。'),
      {english:'Enter the '+spec.name+' file name without quotes. Spaces are allowed.'});
  const patches=makePatches(project);
  const names=[spec.name,...spec.aliases];
  const suffix=target.path===spec.path ? [] : spec.path.slice(target.path ? target.path.length+1 : 0).split('/');
  let line=[spec.name+' '+input];
  if (suffix.length) {
    if (suffix.some(key=>['KIND','REPLICA','QM_KIND','METAVAR'].includes(key)))
      throw Error('该实例需要专用参数。请在原文中先添加相应区块，再定制其中的关键词。');
    for (const key of suffix.reverse()) line=wrap(key,line);
    patches.insert(target,line);
  } else {
    const matches=target.rows.filter(row=>names.includes(row.key));
    if (addAnother && !spec.repeat) throw Error('该参数在同一区块只能出现一次。');
    const old=matches[occurrence ?? 0];
    if (old && !addAnother) {
      const trailing=comment(old.raw);
      const name=/^\s*(\S+)/.exec(old.raw)?.[1];
      if (!name || /^[&@$]/.test(name) || old.expanded.endsWith('\\')) throw Error('此行需通过原文编辑。');
      const pad=indent(old.raw);
      patches.set(old,mode && trailing ? [pad+trailing,pad.replace(/^\uFEFF/,'')+name+' '+input] :
        [pad+name+' '+input+(trailing ? '  '+trailing : '')]);
    } else patches.insert(target,line);
  }
  return patches.files();
}

function targetModel(project,node) {
  const text=project.records.slice(node.openIndex,node.endIndex+1).map(row=>row.expanded).join('\n');
  return {text,model:readCp2kInput(text)};
}

async function getOriginalAtoms({model,text},project,read) {
  if (!model.coordinate) return model.atoms;
  if (model.atoms.length) throw Error('目标同时声明内嵌坐标和外部坐标，请先确认实际坐标来源。');
  if (upper(model.format)!=='XYZ') throw Error('此处支持内嵌 &COORD 与外部 XYZ。其他拓扑格式请在原文中选择坐标段。');
  const name=model.coordinate.replace(/^(?:\.\/)+/,'');
  if (!cp2kArchivePath(name) || name===project.main || project.records.some(row=>row.name===name))
    throw Error('请选择项目目录内独立的相对 XYZ 路径。');
  const xyz=(project.documents.get(name) ?? await read(project.base+name)).replace(/^\uFEFF/,'').split(/\r\n|\n|\r/);
  const count=Number(xyz[0]?.trim());
  if (!Number.isSafeInteger(count) || count<1 || count>100000 || xyz.slice(count+2).some(row=>row.trim()))
    throw Error('CP2K 独立坐标应为单帧 XYZ。');
  const rows=xyz.slice(2,2+count).map(row=>row.trim().split(/\s+/).slice(0,4).join(' '));
  if (rows.length!==count) throw Error('XYZ 原子行数和表头不一致。');
  const substituted=text.replace(/&END(?:\s+SUBSYS)?\s*$/i,wrap('COORD',rows).join('\n')+'\n&END SUBSYS');
  return readCp2kInput(substituted).atoms;
}

function originalMap(oldAtoms,baseline,frame,confirmed) {
  const source=baseline?.atoms ?? [];
  const origin=baseline?.origin ?? [0,0,0];
  const match=source.length===oldAtoms.length && oldAtoms.every((atom,i)=>atom.element===source[i].element &&
    (!source[i].label || upper(kindKey(atom))===upper(kindKey(source[i]))));
  const sameGeometry=match && oldAtoms.every((atom,i)=>atom.position.every((n,k)=>Math.abs(n-(source[i].position[k]-origin[k]))<1e-5));
  const ids=new Map();
  for (const [i,atom] of frame.atoms.entries()) {
    if (ids.has(String(atom.id))) throw Error('工作台结构有重复原子 ID。请先用唯一编号整理结构。');
    ids.set(String(atom.id),i);
  }
  if (!sameGeometry) {
    const currentOrigin=frame.origin ?? [0,0,0];
    if (oldAtoms.length===frame.atoms.length && oldAtoms.every((atom,i)=>atom.element===frame.atoms[i].element &&
      atom.position.every((n,k)=>Math.abs(n-(frame.atoms[i].position[k]-currentOrigin[k]))<1e-5)))
      return oldAtoms.map((_,i)=>i+1);
    if (!(confirmed && match)) {
      if (!confirmed || oldAtoms.length!==frame.atoms.length || !oldAtoms.every((atom,i)=>atom.element===frame.atoms[i].element))
        throw Error('项目与工作台的原子对应关系未确认。请核对顺序、元素和来源。');
      return oldAtoms.map((_,i)=>i+1);
    }
  }
  if (new Set(source.map(atom=>String(atom.id))).size!==source.length) throw Error('原结构有重复原子 ID。');
  return source.map(atom=>ids.has(String(atom.id)) ? ids.get(String(atom.id))+1 : 0);
}

function addKind(project,patches,subsys,group,atoms) {
  const {indices,kind,baseKind,magnetization,u,orbital}=group;
  if (!/^[A-Za-z][\w+-]{0,39}$/.test(kind)) throw Error('新 KIND 名称无效。');
  const kinds=children(subsys,'KIND');
  if (kinds.some(item=>upper(tagName(item))===upper(kind))) throw Error('新 KIND '+kind+' 已存在，请选择不同标签。');
  const base=kinds.find(item=>upper(tagName(item))===upper(baseKind));
  if (!base) throw Error('请选择现有 KIND 来继承基组、赝势与其它设置。');
  const element=value(first(base,'ELEMENT'))[0] || tagName(base);
  if (indices.some(i=>upper(atoms[i].element)!==upper(element))) throw Error('新 KIND 只能用于与原 KIND 元素一致的原子。');
  const body=project.records.slice(base.openIndex+1,base.endIndex);
  const updates=new Map(), omit=new Set();
  if (magnetization!=='') {
    if (!Number.isFinite(+magnetization)) throw Error('初始磁化必须为数值。');
    for (const row of base.rows.filter(row=>row.key==='MAGNETIZATION')) omit.add(row);
    updates.set('MAGNETIZATION','MAGNETIZATION '+Number(magnetization));
  }
  if (u!=='') {
    if (!Number.isFinite(+u) || !/^[0-3]$/.test(orbital)) throw Error('请填写有效的 U−J 和轨道 L。');
    const plus=only(base,'DFT_PLUS_U');
    if (plus) {
      for (const row of plus.rows.filter(row=>['U_MINUS_J','L'].includes(row.key))) omit.add(row);
      const end=plus.end;
      updates.set(end.id,['L '+orbital,'U_MINUS_J [eV] '+Number(u),end.expanded]);
      omit.add(end);
    } else updates.set('DFT_PLUS_U',wrap('DFT_PLUS_U',['L '+orbital,'U_MINUS_J [eV] '+Number(u)]));
  }
  const inherited=body.flatMap(row=>omit.has(row) ? updates.get(row.id) ?? [] : [row.expanded]);
  if (!first(base,'ELEMENT')) inherited.unshift('ELEMENT '+element);
  for (const [key,lines] of updates) if (!key.includes('\t')) inherited.push(...[].concat(lines));
  patches.after(base,wrap('KIND '+kind,inherited));
  for (const i of indices) atoms[i]={...atoms[i],label:kind};
}

function indexedReferences(index) {
  return index.sections.flatMap(section=>section.rows.filter(row=>
    /^(?:ATOMS?|ATOM_(?:LIST|INDEX|INDICES|ID|IDS|NUMBER|NUMBERS)|POINTS|MM_INDEX|QM_INDEX|LINK_TYPE|LIST|CONNECTIVITY)$/i.test(row.key) &&
    !['COORD','VELOCITY','KIND'].includes(section.key)).map(row=>({name:row.name,line:row.index+1,key:row.key,section:section.key})));
}

export async function stageCp2kGeometry({project,index,system,frame,baseline,read,options,groups=[],fixedGroups=[],collective=[]}) {
  if (!index.systems.includes(system)) throw Error('请选择要更新的 SUBSYS。');
  if (!frame?.atoms?.length || frame.units && frame.units!=='angstrom') throw Error('请选择长度单位明确的结构。');
  if (options.coordinates) requireCp2kOccupancy(frame);
  const writeFixed=options.fixed || fixedGroups.length;
  if (!options.coordinates && !options.cell && !writeFixed && !groups.length && !collective.length && !options.projectName)
    throw Error('请选择要更新的内容。');
  if (options.replaceTemplate && (!options.coordinates || !options.fixed || !options.confirmed))
    throw Error('换入不同结构时，请核对新结构并同时同步坐标和固定轴。');
  if ((groups.length || collective.length) && !options.coordinates)
    throw Error('新增 KIND 或几何约束需要同步坐标与原子顺序。');
  const source=targetModel(project,system);
  if (source.model.replicated) throw Error('输入声明了 MULTIPLE_UNIT_CELL，请先使用已展开的实际结构。');
  if (options.coordinates && source.model.coordinate) {
    const path=name=>name?.replace(/^(?:\.\/)+/,'').toLowerCase();
    const target=path(source.model.coordinate),topology=only(system,'TOPOLOGY');
    const shared=index.sections.find(node=>node!==topology && ['TOPOLOGY','REPLICA','FRAME'].includes(node.key) &&
      node.rows.some(row=>cp2kDependencyKey(row.key,node.key)==='COORD_FILE_NAME' && path(cp2kFileArgument(row.expanded))===target));
    if (shared) throw Object.assign(Error('多个区块共用该 XYZ 文件，请先为目标区块设置独立的坐标路径。'),
      {english:'Multiple sections share this XYZ file. Give the target section a separate coordinate path.'});
  }
  const old=options.coordinates || writeFixed ? await getOriginalAtoms(source,project,read) : [];
  const mapping=options.replaceTemplate ? [] : old.length ? originalMap(old,baseline,frame,options.confirmed) : [];
  if (!options.coordinates && writeFixed && (!old.length || old.length!==frame.atoms.length || mapping.some((next,i)=>next!==i+1)))
    throw Error('固定原子编号已变化，请同时更新坐标。');
  const warnings=[], references=indexedReferences(index);
  const reordered=options.replaceTemplate || old.length && (frame.atoms.length!==old.length || mapping.some((next,i)=>next!==i+1));
  const electronic=only(system.parent,'DFT');
  const density=first(electronic,'WFN_RESTART_FILE_NAME','RESTART_FILE_NAME');
  const restart=only(index.root,'EXT_RESTART');
  if (options.coordinates && restart) throw Error('项目含 EXT_RESTART，运行时可能覆盖新坐标。请在参数树核对并调整重启设置。');
  if ((reordered || groups.length) && density) warnings.push('项目使用波函数重启文件。请核对波函数与新原子顺序和 KIND 的兼容性。');
  if (reordered && references.length)
    warnings.push('原子顺序或数量已变化。以下输入引用需要按编号映射核对：'+references.slice(0,12).map(ref=>ref.name+':'+ref.line+' '+ref.key).join('、')+
      (references.length>12 ? ' 等 '+references.length+' 处' : '')+'。');
  if (reordered && !options.cell && frame.cell && source.model.cell?.cell &&
      frame.cell.some((axis,i)=>axis.some((coordinate,j)=>Math.abs(coordinate-source.model.cell.cell[i][j])>1e-6)))
    warnings.push('工作台晶胞与输入不同，请核对坐标是否需要连同晶胞一并写入。');
  const patches=makePatches(project);
  if (options.projectName) {
    const name=options.projectName.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(name)) throw Error('项目名以字母或数字开头，可使用 . _ -。');
    const global=only(index.root,'GLOBAL');
    const keys=global?.rows.filter(row=>['PROJECT','PROJECT_NAME'].includes(row.key)) ?? [];
    if (keys.length>1) throw Error('项目有多个 PROJECT 定义，请在原文中核对。');
    if (keys.length) {
      const oldName=keys[0], trailing=comment(oldName.raw);
      if (!/^\s*PROJECT(?:_NAME)?\s/i.test(oldName.raw)) throw Error('请在原文中调整使用预处理的项目名。');
      patches.set(oldName,[indent(oldName.raw)+oldName.key+' '+name+(trailing ? '  '+trailing : '')]);
    } else if (global) patches.insert(global,['PROJECT '+name]);
    else patches.insert(index.root,wrap('GLOBAL',['PROJECT '+name]));
  }
  const origin=frame.origin ?? [0,0,0];
  const atoms=frame.atoms.map(atom=>({...atom,position:atom.position.map((n,i)=>n-origin[i])}));
  for (const [i,dest] of mapping.entries()) if (dest && !atoms[dest-1].label && old[i].label &&
      old[i].element===atoms[dest-1].element) atoms[dest-1].label=old[i].label;
  const assigned=new Set(), labels=new Set();
  for (const group of groups) {
    if (!group.indices.length || group.indices.some(i=>!Number.isSafeInteger(i) || !atoms[i] || assigned.has(i)) ||
        labels.has(upper(group.kind))) throw Error('KIND 分组重叠、标签重复，或包含当前帧无法匹配的原子。');
    group.indices.forEach(i=>assigned.add(i));labels.add(upper(group.kind));
    addKind(project,patches,system,group,atoms);
  }
  if (groups.some(row=>row.magnetization!=='' && Number(row.magnetization)!==0)) {
    if (!electronic) throw Error('初始磁化需要目标 FORCE_EVAL 含 DFT 区块。');
    patches.replaceRows(electronic.rows.filter(row=>['UKS','LSD','SPIN_POLARIZED','UNRESTRICTED_KOHN_SHAM'].includes(row.key)),['UKS TRUE'],electronic);
  }
  const cell=only(system,'CELL');
  const outputFrame={...frame,atoms,origin:[0,0,0]};
  const format=decimalFormatter(options.precision ?? 10);
  if (options.cell) {
    if (!frame.cell) throw Error('当前结构没有晶胞。');
    coordinateTransform(frame.cell);
    if (first(cell,'CELL_FILE_NAME')) throw Error('目标从外部文件读取晶胞，请先在原文中解除晶胞文件引用。');
    const vectors=frame.cell.map((axis,i)=>'ABC'[i]+' [angstrom] '+axis.map(format).join(' '));
    if (cell) patches.replaceRows(cell.rows.filter(row=>['A','B','C','ABC','ALPHA_BETA_GAMMA'].includes(row.key)),vectors,cell);
    else patches.insert(system,wrap('CELL',vectors));
    const existing=source.model.cell?.pbc ?? [true,true,true];
    if (frame.pbcKnown?.every(Boolean) && frame.pbc && frame.pbc.some((p,i)=>p!==existing[i]))
      warnings.push('本次更新晶胞向量，输入中的 PERIODIC 保留。请核对独立的静电边界和真空方向。');
  }
  if (options.coordinates) {
    const kinds=new Set([...children(system,'KIND').map(item=>upper(tagName(item))),...old.map(atom=>upper(kindKey(atom))),...labels]);
    if (atoms.some(atom=>!/^[A-Za-z][\w+-]*$/.test(kindKey(atom))))
      throw Error('结构含无法直接写入的 KIND 标签，请在原文中核对该标签。');
    const unknown=atoms.filter(atom=>!kinds.has(upper(kindKey(atom))));
    if (unknown.length) throw Error('目标 SUBSYS 缺少这些原子种类的 KIND：'+[...new Set(unknown.map(kindKey))].join('、')+'。');
    const rows=atoms.map(atom=>kindKey(atom)+' '+atom.position.map(format).join(' '));
    const coord=only(system,'COORD');
    if (source.model.coordinate) {
      const name=source.model.coordinate.replace(/^(?:\.\/)+/,'');
      patches.put(name,rows.length+'\nCP2K project coordinates\n'+rows.join('\n')+'\n');
    } else if (coord) {
      if (coord.rows.some(row=>row.expanded.endsWith('\\')) || coord.children.length)
        throw Error('坐标含跨行参数或子区块，请用原文确认。');
      patches.replaceRows(coord.rows,['UNIT ANGSTROM',...rows],coord);
    } else patches.insert(system,wrap('COORD',['UNIT ANGSTROM',...rows]));
    if (first(system,'COORD_FILE_NAME') || only(system,'VELOCITY') || only(system,'MASS'))
      warnings.push('目标 SUBSYS 含独立的逐原子数据，请核对它们与当前坐标顺序的对应关系。');
  }
  if (writeFixed || collective.length) {
    if (index.systems.length>1) throw Error('多个 SUBSYS 共享 MOTION。请用原文指定约束归属。');
    const motion=only(index.root,'MOTION'), constraint=only(motion,'CONSTRAINT');
    const additions=[];
    if (writeFixed) {
      const fixedAtoms=atoms.map(atom=>({...atom,movable:options.fixed && atom.movable ? [...atom.movable] : [true,true,true]}));
      if (!options.fixed) {
        const saved=readCp2kInput(project.expanded).fixed;
        for (const rule of saved) for (const [first,last] of rule.ranges) {
          if (last>mapping.length) throw Error('原输入的固定编号超出原子范围。');
          for (let old=first;old<=last;old++) {
            const atom=fixedAtoms[mapping[old-1]-1];
            if (atom) for (const [axis,key] of ['X','Y','Z'].entries()) if (rule.mode.includes(key)) atom.movable[axis]=false;
          }
        }
      }
      for (const group of fixedGroups) {
        if (!group.indices.length || !/^(?:X|Y|Z|XY|XZ|YZ|XYZ)$/.test(group.axes) ||
            group.indices.some(i=>!Number.isSafeInteger(i) || !fixedAtoms[i])) throw Error('选择的固定原子组无效。');
        for (const i of group.indices) for (const [axis,key] of ['X','Y','Z'].entries())
          if (group.axes.includes(key)) fixedAtoms[i].movable[axis]=false;
      }
      const frameForFixed={...outputFrame,atoms:fixedAtoms,cell:options.cell ? frame.cell : source.model.cell?.cell};
      const pair=exportCp2kPair(frameForFixed,{precision:options.precision ?? 10,constraintBasis:options.constraintBasis,includeCell:false});
      for (const fixed of children(constraint,'FIXED_ATOMS')) {
        if (fixed.children.length || fixed.rows.some(row=>!['LIST','COMPONENTS_TO_FIX'].includes(row.key)))
          throw Error('现有固定约束含分子筛选或其他选项，请用原文编辑保留其行为。');
        patches.removeSection(fixed);
      }
      additions.push(...pair.files[1].text.split('\n').filter(line=>line && !line.startsWith('!')));
    }
    if (collective.length) {
      const {definitions,constraints}=cp2kCollectiveText(outputFrame,collective);
      const offset=children(system,'COLVAR').length;
      patches.insert(system,definitions);
      additions.push(...constraints.map(line=>line.replace(/^(\s*COLVAR )(\d+)$/i,(_,prefix,n)=>prefix+(+n+offset))));
    }
    if (constraint) patches.insert(constraint,additions);
    else if (motion && additions.length) patches.insert(motion,wrap('CONSTRAINT',additions));
    else if (additions.length) patches.insert(index.root,wrap('MOTION',wrap('CONSTRAINT',additions)));
  }
  return {files:patches.files(),mapping,oldCount:old.length,atomCount:atoms.length,
    comparesAtoms:Boolean(options.coordinates || writeFixed),hasGeometry:Boolean(options.coordinates || options.cell || writeFixed),warnings};
}

export function cp2kProjectChanges(before,after) {
  const changes=[];
  for (const [name,text] of after) {
    const previous=before.get(name) ?? '';
    if (text===previous) continue;
    const left=previous.split(/\r\n|\n|\r/), right=text.split(/\r\n|\n|\r/);
    let from=0,tail=0;
    while (from<Math.min(left.length,right.length) && left[from]===right[from]) from++;
    while (tail<Math.min(left.length,right.length)-from && left.at(-tail-1)===right.at(-tail-1)) tail++;
    const old=left.slice(from,left.length-tail), next=right.slice(from,right.length-tail);
    changes.push({name,line:from+1,old,next});
  }
  return changes;
}

export function cp2kChangeHunks({line,old,next}) {
  // Unique unchanged lines serve as anchors. Keep the longest ordered chain
  // so widely separated edits remain separate without quadratic coordinate diffs.
  const unique=lines=>{
    const indexes=new Map();
    for (const [i,text] of lines.entries()) indexes.set(text,indexes.has(text) ? -1 : i);
    return indexes;
  };
  const left=unique(old),right=unique(next),points=[],tails=[];
  for (const [i,text] of old.entries()) {
    const j=right.get(text);
    if (left.get(text)!==i || j===undefined || j<0) continue;
    let a=0,b=tails.length;
    while (a<b) {
      const mid=(a+b)>>1;
      if (points[tails[mid]].j<j) a=mid+1; else b=mid;
    }
    const previous=a ? tails[a-1] : -1;
    tails[a]=points.length;points.push({i,j,previous});
  }
  const anchors=[{i:old.length,j:next.length}];
  for (let i=tails.at(-1);i>=0;i=points[i].previous) anchors.push(points[i]);
  const hunks=[];
  let a=0,b=0;
  for (const {i,j} of anchors.reverse()) {
    const gone=old.slice(a,i),added=next.slice(b,j);
    if (gone.length!==added.length || gone.some((text,k)=>text!==added[k])) hunks.push({line:line+a,nextLine:line+b,old:gone,next:added});
    a=i+1;b=j+1;
  }
  return hunks;
}
