// An in-memory project. Physical positions are always (file, zero-based line).
// Expanded records may share a position. Never infer which use to modify.
import {readCp2kEditableProject,cp2kArchivePath} from './cp2k-workflows.mjs';
import {indexCp2kProject,cp2kProjectChanges,cp2kChangeHunks} from './cp2k-project.mjs';
import {readCp2kInput,cp2kInitialSource,cp2kFileRisk} from './cp2k-input.mjs';

export const DFT='FORCE_EVAL/DFT', SUB='FORCE_EVAL/SUBSYS', SCF=DFT+'/SCF', PAIR=DFT+'/XC/VDW_POTENTIAL/PAIR_POTENTIAL';
export const tokens=s=>[...String(s??'').matchAll(/"([^"]*)"|'([^']*)'|([^\s]+)/g)].map(m=>m[1]??m[2]??m[3]);
export const args=row=>tokens(row?.expanded).slice(1);
export const value=row=>row?.expanded.replace(/^\S+\s*/,'')??'';
export const scalar=row=>args(row).at(-1);
export const one=(node,...keys)=>node?.rows.find(r=>keys.includes(r.key));
export const get=(node,...keys)=>scalar(one(node,...keys));
export const child=(node,key)=>node?.children.find(n=>n.key===key);
export const enabled=x=>x!=null && !/^(?:F|FALSE|NO|0|OFF|\.FALSE\.)$/i.test(x.args?.[0]??scalar(x)??'');
export const decimal=x=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[ed][+-]?\d+)?$/i.test(x)?Number(String(x).replace(/d/i,'e')):NaN;
export const short=x=>Number.isFinite(x)?String(+x.toPrecision(11)):'—';
export const lines=s=>s.split(/\r\n|\n|\r/);
export const loc=r=>r?((r.name??r.file)+':'+(r.index+1)):'—';
export const indent=line=>line?.match(/^[ \t]*/)?.[0]??'';
export const wrap=(name,items)=>['&'+name,...items.flat().map(v=>'  '+v),'&END '+name.split(' ')[0]];
export const cleanToken=v=>typeof v==='string' && /^[A-Za-z0-9_][a-zA-Z0-9_.+*()/-]{0,119}$/.test(v) && !v.split('/').includes('..');
export function insist(condition,zh,en) {
  if (!condition) throw Object.assign(Error(zh),{english:en});
}
export function bounded(v,min,max,integer=false) {
  const x=decimal(v);
  insist(Number.isFinite(x) && x>=min && x<=max && (!integer || Number.isSafeInteger(x)),
    '请输入 '+min+' 到 '+max+' 之间的'+(integer?'整数':'数值')+'。','Enter '+(integer?'an integer':'a number')+' between '+min+' and '+max+'.');
  return x;
}
export function requireName(name) {
  insist(typeof name==='string' && cp2kArchivePath(name) && !/[!#$@&]/.test(name),'请使用安全的项目相对文件名。','Use a safe project-relative filename.');
  return name;
}
export const sourceGrid=(p,path)=>p.sections.filter(n=>n.path===path);
export function only(p,path,optional=false) {
  const a=sourceGrid(p,path);
  insist(p.root && (a.length===1 || optional && a.length===0),
    '需要唯一的 '+path+' 区块，请在原文中核对。','Expected one '+path+' section. Check the source.');
  return a[0];
}
export function frameOf(p) {
  only(p,SUB);
  return cp2kInitialSource(readCp2kInput(p.expanded)).getFrame(0);
}
export const lookup=(schema,path,key)=>schema?.get(path)?.keywords.find(s=>s.name===key || s.aliases.includes(key));
export async function parseDraft(main,files,schema=new Map()) {
  const p=await readCp2kEditableProject(main,name=>{
    if (!files.has(name)) throw Error('找不到项目文件 '+name);
    return files.get(name);
  },{allowUnresolved:true});
  p.files=new Map(files);
  p.schema=schema;
  p.sections=[];
  p.scope=new Map();
  if (!p.error) {
    try {
      Object.assign(p,indexCp2kProject(p));
      for (const section of p.sections) {
        if (section.parent) {
          const peers=section.parent.children.filter(n=>n.key===section.key);
          section.route=(section.parent.route?section.parent.route+'/':'')+section.key+
            (section.key==='KIND'?'('+section.args[0]+')':'')+(peers.length>1?'['+(peers.indexOf(section)+1)+']':'');
          p.scope.set(section.open,section);
          p.scope.set(section.end,section);
        }
        for (const r of section.rows) p.scope.set(r,section);
      }
    } catch (e) {p.error=e.message;}
  }
  return p;
}
export function diagnostics(p) {
  const stack=[],issues=[];
  for (const r of p.records) {
    if (r.key==='&END') {
      const open=stack.pop(), expected=open?.key.slice(1);
      if (!expected || args(r)[0] && args(r)[0].toUpperCase()!==expected)
        issues.push({kind:'close',row:r,expected,open});
    } else if (r.key.startsWith('&')) stack.push(r);
  }
  if (p.errorAt) issues.push({kind:'source',row:p.errorAt,message:p.error});
  if (!p.errorAt) for (const open of stack.reverse()) issues.push({kind:'unclosed',row:open,expected:open.key.slice(1)});
  if (p.error && !issues.length) issues.push({kind:'source',message:p.error});
  return issues;
}

// Derive a literal-only value span. Preserve the source spelling, comments,
// separators, BOM, all line endings and the presence of a final newline.
export function literalParts(row) {
  if (!row?.raw) return;
  const m=/^(\uFEFF?[ \t]*)([^\s#!]+)([ \t]*)(.*)$/.exec(row.raw);
  if (!m) return;
  const comment=m[4].match(/"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|[!#].*$/g)?.find(t=>/^[!#]/.test(t));
  const text=(comment?m[4].slice(0,-comment.length):m[4]).trimEnd();
  if (text.endsWith('\\') || /\$|^@/.test(m[2]+text)) return;
  return {prefix:m[1],key:m[2],space:m[3],text,tail:m[4].slice(text.length)};
}
export function replaceValue(row,newValue) {
  const a=literalParts(row);
  insist(a && typeof newValue==='string' && !/[\r\n\0]/.test(newValue),
    '此行由变量、续行或指令生成，请定位到源定义。','This value uses variables, continuations or directives. Edit the definition.');
  return a.prefix+a.key+(a.space || (newValue?' ':''))+newValue+a.tail;
}
export function renameRow(row,name) {
  const a=literalParts(row);
  insist(a && /^&?[A-Z0-9_]+$/.test(name),'不能安全替换，需编辑原文。','Cannot substitute this name safely. Edit the source.');
  return a.prefix+name+a.space+a.text+a.tail;
}

export function plan(p) {
  const changes=new Map(),creates=new Map(),tail=[];
  const check=r=>{
    insist(r && p.files.has(r.name) && (p.positions.get(r.id)??1)===1,
      '同一原行被多次引用，请先为当前引用建立副本。','This line is shared. Localize the include before editing.');
  };
  function add(r,count,body) {
    check(r);
    insist(Array.isArray(body) && body.every(line=>typeof line==='string' && !/[\0\r\n]/.test(line)),
      '替换文本包含异常换行。','Unexpected line break in a replacement.');
    const list=changes.get(r.name)??[];
    const a=r.index,b=a+count;
    for (const edit of list) {
      if (!count && !edit.count && edit.a===a) {edit.body.push(...body);return api;}
      insist(a>=edit.b || b<=edit.a,'两项修正覆盖了同一原行 '+loc(r),'Changes overlap at '+loc(r));
    }
    list.push({a,b,count,body:[...body],raw:r.raw});
    changes.set(r.name,list);
    return api;
  }
  const api={
    line:(r,text)=>add(r,1,[text]),
    value:(r,v)=>add(r,1,[replaceValue(r,String(v))]),
    before:(r,body)=>add(r,0,body),
    append(node,items) {
      const pad=node===p.root?'':indent(node.open.raw)+'  ';
      if (node===p.root) {
        insist(items.every(s=>typeof s==='string' && !/[\0\r\n]/.test(s)),
          '区块包含异常换行。','Unexpected line break in a section.');
        tail.push(...items);
        return api;
      }
      return add(node.end,0,items.map(s=>pad+s));
    },
    set(node,key,v,aliases=[]) {
      insist(node,'找不到目标区块。','Missing target section.');
      const hits=node.rows.filter(r=>r.key===key || aliases.includes(r.key));
      insist(hits.length<=1,'请先选定 '+key+' 的具体实例。','Select a specific occurrence of '+key+'.');
      if (v==null) return hits.length?this.drop(hits[0]):api;
      if (hits.length && cp2kFileRisk(hits[0],node.key)) {
        const row=hits[0],parts=literalParts(row);
        const updated=replaceValue(row,String(v));
        const comment=parts.tail.trimStart();
        // A WFN path can already match the selected name in expanded text,
        // yet the engine may search for the entire line including a comment.
        if (comment) return add(row,1,[parts.prefix+comment,
          updated.slice(0,-parts.tail.length).replace(/^\uFEFF/,'')]);
        return add(row,1,[updated]);
      }
      if (hits.length) return value(hits[0])===String(v)?api:this.value(hits[0],v);
      return this.append(node,[key+' '+v]);
    },
    subtree(node,body) {
      const rows=p.records.slice(node.openIndex,node.endIndex+1);
      // Replace only the self-contained span in the owning file. Deleting
      // an @INCLUDE here removes this reference, never the included file.
      // A setting or conditional may affect the remaining source outside it.
      const file=node.open.name;
      const inside=d=>d.offset>node.openIndex && d.offset<=node.endIndex;
      insist(file===node.end.name && node.end.index>node.open.index &&
        !p.directives.some(d=>inside(d) && !['include','use'].includes(d.kind)),
        '区块边界跨文件或包含条件或变量定义，请逐字段修改。','Section boundaries span files, or the section defines a variable or condition. Edit individual fields.');
      for (const r of rows) if (r.name===file) check(r);
      return add(node.open,node.end.index-node.open.index+1,body.map(line=>indent(node.open.raw)+line));
    },
    group(parent,key,body) {
      const peers=parent.children.filter(n=>n.key===key);
      insist(peers.length<=1,'请先选定 &'+key+' 的实例。','Select an instance of &'+key+'.');
      if (peers.length) return this.subtree(peers[0],body??[]);
      if (body?.length) return this.append(parent,body);
      return api;
    },
    drop(r) {
      insist(!/\\\s*(?:[#!].*)?$/.test(r.raw),'续行需要在原文中删除。','Delete continuations in source.');
      return add(r,1,[]);
    },
    create(name,body) {
      requireName(name);
      insist(![...p.files.keys(),...creates.keys()].some(f=>f.toLowerCase()===name.toLowerCase()),'目标文件已存在。','File already exists.');
      creates.set(name,body);return api;
    },
    finish() {
      const out=new Map([...p.files,...creates]);
      for (const [file,list] of changes) {
        const src=out.get(file),arr=src.split(/(\r\n|\n|\r)/),eol=src.match(/\r\n|\n|\r/)?.[0]??'\n';
        for (const {a,count,body,raw} of list.sort((x,y)=>y.a-x.a || y.count-x.count)) {
          const start=2*a,end=start+2*count,sep=arr[start+1]??eol;
          if (count && raw!==undefined) insist(arr[start]?.replace(/^\uFEFF/,'')===raw.replace(/^\uFEFF/,''),
            '原文已改变，请重新预览。','Source changed. Refresh the preview.');
          if (count===1 && body.length===1) arr[start]=body[0];
          else {
            const last=end>=arr.length && count>0;
            const next=body.flatMap(x=>[x,sep]);
            if (last && next.length) next.pop();
            arr.splice(start,2*count,...next);
          }
        }
        out.set(file,(src.startsWith('\uFEFF')?'\uFEFF':'')+arr.join('').replace(/^\uFEFF/,''));
      }
      // Append after all edits. The original final block may itself have
      // been removed, for example EXT_RESTART in a short MD trial.
      if (tail.length) {
        const text=out.get(p.main),src=p.files.get(p.main),eol=src.match(/\r\n|\n|\r/)?.[0]??'\n';
        const separator=text && !/[\r\n]$/.test(text)?eol:'';
        out.set(p.main,text+separator+tail.join(eol)+(/[\r\n]$/.test(src)?eol:''));
      }
      return out;
    }
  };
  return api;
}

export function diffs(before,after) {
  return cp2kProjectChanges(before,after).flatMap(change=>cp2kChangeHunks(change).map(h=>({...h,name:change.name})));
}
// Merge against the exact original, including each physical line's separator.
// An append to a file without a final EOL also replaces its last physical line.
function physical(text) {
  return text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g)??[];
}
export function combine(p,proposals) {
  const result=new Map(p.files),updates=new Map(),taken=new Set(),created=new Set();
  for (const files of proposals) {
    for (const [name,text] of files) {
      if (!p.files.has(name)) {
        const key=requireName(name).toLowerCase();
        insist(!created.has(key) && ![...p.files.keys()].some(f=>f.toLowerCase()===key),
          '新文件重名。','Conflicting new files.');
        result.set(name,text);created.add(key);continue;
      }
      if (p.files.get(name)===text) continue;
      const edit=updates.get(name)??{source:physical(p.files.get(name)),hunks:[]};
      updates.set(name,edit);
      const chunks=cp2kChangeHunks({line:1,old:edit.source,next:physical(text)});
      for (const h of chunks) {
        for (let j=0;j<Math.max(h.old.length,1);j++) {
          const id=name+'\t'+(h.line-1+j);
          insist(!taken.has(id),'两项方案修改同一行，请只选一项。','The proposals edit the same line. Choose one.');
          taken.add(id);
        }
        edit.hunks.push(h);
      }
    }
  }
  for (const [name,{source,hunks}] of updates) {
    let start=0;
    const parts=[];
    for (const {line,old,next} of hunks.sort((a,b)=>a.line-b.line)) {
      parts.push(source.slice(start,line-1).join(''),next.join(''));
      start=line-1+old.length;
    }
    result.set(name,parts.join('')+source.slice(start).join(''));
  }
  return result;
}

export function localize(p,d,name) {
  insist(d?.kind==='include' && p.files.has(d.target) && !d.raw.includes('\\'),
    '请先解决缺失文件或续行。','Resolve missing files or continuations first.');
  const r={name:d.file,index:d.index,raw:d.raw};
  insist(p.directives.filter(x=>x.kind==='include' && x.file===d.file && x.index===d.index).length===1,
    '此引用的上级文件也被共享，请先拆分上级。','Localize the shared parent include first.');
  const m=/^(\s*@include\s+)(?:"[^"]*"|'[^']*'|[^\s#!]+)(\s*(?:[#!].*)?)$/i.exec(d.raw);
  insist(m,'请在原文中指定唯一引用。','Choose a single include in the source.');
  return plan(p).create(name,p.files.get(d.target)).line(r,m[1]+'"'+name+'"'+m[2]).finish();
}

export function fileHistory(files) {
  let current=new Map(files),back=[],forward=[],revision=0;
  const same=m=>current.size===m.size && [...current].every(([k,v])=>m.get(k)===v);
  return {
    get files(){return new Map(current);},get revision(){return revision;},
    get canUndo(){return !!back.length;},get canRedo(){return !!forward.length;},
    apply(next,expected=revision) {
      insist(expected===revision,'预览过期，请重新生成。','Preview expired. Generate it again.');
      if (same(next)) return false;
      back.push(current);if(back.length>32)back.shift();
      current=new Map(next);forward=[];revision++;return true;
    },
    undo(){if(back.length){forward.push(current);current=back.pop();revision++;}},
    redo(){if(forward.length){back.push(current);current=forward.pop();revision++;}}
  };
}
