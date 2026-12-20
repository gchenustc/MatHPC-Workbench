import {DFT,SUB,PAIR,parseDraft,sourceGrid,lookup,args,value,get,loc,one,plan,decimal,short,
  insist,diagnostics,literalParts,renameRow,indent,lines} from './cp2k-lab-source.mjs';

const schemaInfo=new WeakMap();
function meta(schema) {
  if (schemaInfo.has(schema)) return schemaInfo.get(schema);
  const parents=new Map(),children=new Map(),used=new Map();
  function add(map,key,item) {
    if (!map.has(key)) map.set(key,[]);
    map.get(key).push(item);
  }
  for (const [path,def] of schema) {
    const parts=path.split('/'),name=parts.pop(),parent=parts.join('/');
    add(parents,'&'+name,path);
    add(children,parent,{name:'&'+name,kind:'section',path,repeat:def.repeat,parameter:def.parameter});
    for (const kw of def.keywords) {
      for (const key of [kw.name,...kw.aliases]) add(used,key,path);
    }
  }
  const m={parents,children,used};schemaInfo.set(schema,m);return m;
}
function distance(a,b) {
  if (Math.abs(a.length-b.length)>4 || a.length>80) return 100;
  let row=Array.from({length:b.length+1},(_,i)=>i),prev;
  for (let i=0;i<a.length;i++) {
    const next=[i+1];
    for (let j=0;j<b.length;j++) {
      next[j+1]=Math.min(row[j+1]+1,next[j]+1,row[j]+(a[i]===b[j]?0:1));
      if (i && j && a[i]===b[j-1] && a[i-1]===b[j]) next[j+1]=Math.min(next[j+1],prev[j-1]+1);
    }
    prev=row;row=next;
  }
  return row.at(-1);
}
export function keyChoices(schema,path,query='',limit=12) {
  const q=query.trim().toUpperCase(),options=[...schema.get(path)?.keywords??[],...meta(schema).children.get(path)??[]];
  return options.map(o=>{
    const score=Math.min(...[o.name,...o.aliases??[]].map(k=>!q?0:k===q?-4:k.startsWith(q)?-3:k.includes(q)?-2:distance(q,k)));
    return {...o,score};
  }).filter(o=>o.score<=Math.min(3,Math.ceil(q.length/3))).sort((a,b)=>a.score-b.score || a.name.localeCompare(b.name)).slice(0,limit);
}
export function cursorScope(p,file,index) {
  const exact=p.records.filter(r=>r.name===file && r.index===index);
  if (exact.length>1) return {ambiguous:true};
  const r=exact[0];
  if (r && p.scope.has(r)) {
    const node=p.scope.get(r),section=node.open===r?node.parent:node;
    return {path:section.path,section,row:r,query:r.key};
  }
  const stack=[];
  const first=p.records.findIndex(r=>r.name===file && r.index>=index);
  const last=p.records.findLastIndex(r=>r.name===file);
  const edge=first>=0?first:last+1;
  for (const row of p.records.slice(0,edge)) {
    if (row.key==='&END') stack.pop();
    else if (row.key.startsWith('&')) stack.push(row.key.slice(1));
  }
  return {path:stack.join('/'),row:r,query:r?.key??''};
}
function closest(p,path,key) {
  const candidates=(key[0]==='&'?meta(p.schema).parents:meta(p.schema).used).get(key)??[],a=path.split('/');
  const score=x=>{
    const b=x.split('/');
    let i=0;while(i<Math.min(a.length,b.length) && a[i]===b[i])i++;
    return b.length+a.length-2*i;
  };
  return [...candidates].sort((x,y)=>score(x)-score(y)).slice(0,3);
}
export function analyzeSyntax(p) {
  const issues=diagnostics(p),groups=[],schema=p.schema;
  if (!schema.size || !p.root) return {issues,groups};
  const unknown=(key,path,row,node)=>{
    if (issues.length>=300) return;
    const paths=closest(p,path,key),suggestions=keyChoices(schema,path,key,4);
    issues.push({kind:paths.length?'misplaced':'spelling',key,path,row,node,paths,suggestions});
  };
  for (const node of p.sections) {
    const path=node.path, def=schema.get(path);
    if (node.parent && !def) {
      if (!node.parent.path || schema.has(node.parent.path)) unknown('&'+node.key,node.parent.path,node.open,node);
      continue;
    }
    const occurrences=new Map();
    function add(key,row,repeat) {
      if (!occurrences.has(key)) occurrences.set(key,{node,key,repeat,rows:[]});
      occurrences.get(key).rows.push(row);
    }
    for (const sub of node.children) if (schema.has(sub.path)) add('&'+sub.key,sub.open,schema.get(sub.path).repeat);
    const free=/\/(?:COORD|VELOCITY|BASIS|POTENTIAL|TOPOLOGY\/GENERATE\/ISOLATED_ATOMS|MASS|SHELL_COORD|CORE_COORD|REFTRAJ|EAM|GENPOT|CENTER_COORDINATES|XYZ)$/.test(path);
    for (const r of node.rows) {
      const spec=lookup(schema,path,r.key);
      if (!spec) {
        if (!free && !def?.free && /^[A-Z_][A-Z_0-9-]*$/.test(r.key)) unknown(r.key,path,r,node);
        continue;
      }
      add(spec.name,r,spec.repeat);
      const v=args(r),a=v[0]?.startsWith('[')?v.slice(1):v;
      const invalid=spec.choices.length && spec.count===1 && a.length===1 && !spec.choices.some(c=>c.toUpperCase()===a[0].toUpperCase()) ||
        spec.count===1 && ['real','integer'].includes(spec.kind) && a.length===1 && !/^\$\{/.test(a[0]) &&
        (!Number.isFinite(decimal(a[0])) || spec.kind==='integer' && !/^[+-]?\d+$/.test(a[0]));
      if (invalid && issues.length<300) issues.push({kind:'value',row:r,key:spec.name,spec,path});
    }
    for (const group of occurrences.values()) if (group.rows.length>1) {
      groups.push(group);
      if (!group.repeat) issues.push({kind:'duplicate',row:group.rows[1],...group,path});
    }
  }
  return {issues,groups};
}
export function completeKey(p,row,name,text='') {
  const section=name.startsWith('&'),r=row,op=plan(p);
  insist(!/[\0\r\n]/.test(text),'需要单行值。','Enter one line.');
  if (r.key.startsWith('&') && r.key!=='&END') {
    const node=p.scope.get(r);
    insist(section && node?.open===r,'请手动核对区块边界。','Check section boundaries in the source.');
    op.line(r,renameRow(r,name));
    if (args(node.end).length) op.value(node.end,name.slice(1));
  } else {
    insist(!section && r.key!=='&END','请在相应层级插入区块。','Insert sections at the appropriate level.');
    op.line(r,renameRow(r,name));
    if (text) {
      const a=literalParts(r);
      return plan(p).line(r,a.prefix+name+(a.space || ' ')+text+a.tail).finish();
    }
  }
  return op.finish();
}
export function closeSections(p) {
  const issues=diagnostics(p);
  insist(issues.length && issues.every(i=>i.kind==='unclosed' && i.row.name===p.main),
    '请先在原文核对其他错误或跨文件区块。','Resolve other errors or cross-file boundaries in the source.');
  const files=new Map(p.files),text=files.get(p.main),eol=text.match(/\r\n|\r|\n/)?.[0]??'\n';
  files.set(p.main,text+(/[\r\n]$/.test(text)?'':eol)+issues.map(i=>indent(i.row.raw)+'&END '+i.expected).join(eol)+eol);
  return files;
}

const dims={
  time:{fs:1,ps:1e3,au_t:0.024188843265857},
  length:{angstrom:1,bohr:.529177210903,nm:10,pm:.01},
  energy:{hartree:1,ry:.5,ev:1/27.211386245988},
  angle:{deg:1,rad:180/Math.PI},
  pressure:{bar:1,gpa:1e4,mpa:10,pa:1e-5}
};
const dimension=x=>Object.entries(dims).find(([,m])=>Object.hasOwn(m,String(x).toLowerCase()));
export function unitFields(p) {
  const fields=[];
  for (const n of p.sections) for (const r of n.rows) {
    const unit=lookup(p.schema,n.path,r.key)?.unit,dim=dimension(unit);
    if (!dim || !literalParts(r)) continue;
    const m=/^(?:\[([^\]]+)\]\s*)?(.+)$/.exec(value(r));
    if (m) fields.push({r,n,unit,from:m[1]??unit,values:m[2].trim().split(/\s+/),options:Object.keys(dim[1]),dim:dim[0]});
  }
  return fields;
}
export function convertField(p,f,to,keep=true) {
  const from=f.from.toLowerCase(),target=String(to).toLowerCase(),d=dims[f.dim];
  insist(Object.hasOwn(d,from) && Object.hasOwn(d,target),'单位量纲不匹配或暂未支持，原值不变。','Incompatible or unsupported units. Original preserved.');
  const a=f.values.map(decimal),b=a.map(x=>keep?x*d[from]/d[target]:x);
  insist([...a,...b].every(Number.isFinite),'无法换算表达式，请保留原文。','Expression cannot be converted. Preserve the original.');
  const count=f.r.key==='TIMESTEP'?decimal(get(f.n,'STEPS')):NaN;
  const newText='['+target+'] '+(keep?b.map(x=>String(+x.toPrecision(15))).join(' '):f.values.join(' '));
  return {files:plan(p).value(f.r,newText).finish(),factor:keep?1:d[target]/d[from],
    before:count*a[0]*d[from],after:count*b[0]*d[target],newText};
}

function fieldKey(p,n,r) {return lookup(p.schema,n.path,r.key)?.name??r.key;}
export function fieldTransfers(p,generated) {
  const options=[];
  for (const n of generated.sections) {
    if (!n.path || /\/(?:COORD|VELOCITY)$/.test(n.path)) continue;
    const hits=sourceGrid(p,n.path).filter(m=>n.key!=='KIND' || n.args[0]===m.args[0]);
    for (const r of n.rows) {
      const key=fieldKey(generated,n,r),v=value(r);
      if (!v || !literalParts(r)) continue;
      const targets=hits.flatMap(node=>{
        const rows=node.rows.filter(q=>fieldKey(p,node,q)===key);
        if (!rows.length) return [];
        return rows.map(row=>({row,node,allowed:!!literalParts(row) && p.positions.get(row.id)===1}));
      });
      if (targets.length===1 && value(targets[0].row)===v) continue;
      options.push({key,generated:r,section:n,targets,value:v,absent:!targets.length});
    }
  }
  return options;
}
export function transferFields(p,selection) {
  const op=plan(p);
  for (const {option,target} of selection) {
    insist(target?.allowed && option.targets.includes(target),'请先选择具体的源实例。','Choose a specific source occurrence first.');
    op.value(target.row,option.value);
  }
  return op.finish();
}
export function omittedFields(p) {
  const rows=[];
  for (const node of p.sections.filter(n=>n.path)) {
    const interesting=node.path===PAIR?['TYPE','PARAMETER_FILE_NAME','REFERENCE_FUNCTIONAL','D3_SCALING','D3BJ_SCALING']:
      node.path===DFT?['CHARGE','MULTIPLICITY','UKS']:node.path===DFT+'/SCF'?['MAX_SCF','EPS_SCF','SCF_GUESS']:
      node.path===DFT+'/MGRID'?['CUTOFF','REL_CUTOFF']:node.path==='MOTION/MD'?['TIMESTEP','STEPS','ENSEMBLE']:
      node.path===SUB+'/CELL'?['PERIODIC']:[];
    for (const key of interesting) {
      const spec=lookup(p.schema,node.path,key),r=one(node,key,...spec?.aliases??[]);
      rows.push({node,key,r,spec,raw:r?.raw.trim(),actual:spec?.defaultValue});
    }
  }
  return rows;
}
export function pinDefault(p,field,echo) {
  const {node,key,spec,r}=field;
  const target=echo?.sections.find(n=>n.route===node.route),line=one(target,spec?.name??key,...spec?.aliases??[]);
  const text=value(line);
  insist(!r && echo && line && text && literalParts(line) && spec,'请先获取当前草稿在目标 CP2K 的有效值。','Fetch the effective value of this draft from CP2K first.');
  return plan(p).set(node,key,text).finish();
}

function collect(p) {
  const values=new Map();
  for (const n of p.sections) {
    if (!n.parent) continue;
    values.set(n.route+'/@',{path:n.path,key:'@',row:n.open,text:n.args.join(' '),route:n.route});
    const seen=new Map();
    for (const r of n.rows) {
      const key=fieldKey(p,n,r),count=1+(seen.get(key)??0);seen.set(key,count);
      values.set(n.route+'/'+key+'#'+count,{path:n.path,key,row:r,text:value(r),route:n.route});
    }
  }
  return values;
}
export async function echoProject(text,schema) {
  const p=await parseDraft('effective.inp',new Map([['effective.inp',text]]),schema);
  insist(!p.error && p.sections.length>1,'目标程序未返回可读的 --echo 输入。','Target did not return a readable --echo input.');
  return p;
}
// CP2K --echo has converted units into a common reference. Allow a few
// floating-point ulps, only for real-valued parameters, with no absolute
// tolerance floor that could erase a tiny nonzero SCF threshold.
function sameEcho(a,b,schema) {
  if (a?.text===b?.text) return true;
  if (!a || !b || lookup(schema,a.path,a.key)?.kind!=='real') return false;
  const av=a.text.split(/\s+/).map(decimal),bv=b.text.split(/\s+/).map(decimal);
  return av.length===bv.length && av.every((v,i)=>Number.isFinite(v) && Number.isFinite(bv[i]) &&
    Math.abs(v-bv[i])<=8*Number.EPSILON*Math.max(Math.abs(v),Math.abs(bv[i])));
}
export function effectiveDiff(original,draft,before,after) {
  insist(before?.root && after?.root,'两个版本都必须成功展开。','Both echoes must succeed.');
  const left=collect(before),right=collect(after),lRaw=collect(original),rRaw=collect(draft),result=[];
  for (const id of new Set([...left.keys(),...right.keys()])) {
    const a=left.get(id),b=right.get(id),l=lRaw.get(id),r=rRaw.get(id);
    if (sameEcho(a,b,after.schema)) continue;
    const {key,path,route}=b??a;
    const important=/^(?:CHARGE|UKS|MULTIPLICITY|PERIODIC|POISSON_SOLVER|METHOD|TYPE|BASIS_SET|POTENTIAL|REFERENCE_FUNCTIONAL|PARAMETER_FILE_NAME|TIMESTEP|UNIT|EPS_SCF|SCHEME|CUTOFF|REL_CUTOFF|RUN_TYPE|MAGNETIZATION)$/.test(key) ||
      /\/(?:XC|KPOINTS|SUBSYS\/CELL|SCF)(?:\/|$)/.test(path);
    result.push({key,path,route,important,from:a?.text,to:b?.text,left:l?.row,right:r?.row,
      wasOmitted:!!a&&!l && !!r,isOmitted:!!b&&!r && !!l});
  }
  return result.sort((a,b)=>Number(b.important)-Number(a.important));
}
export function insertAt(p,file,index,spec,entry='') {
  const text=lines(p.files.get(file))[index];
  insist(text!=null && !/[\r\n\0]/.test(entry),'需要单行。','Enter one line.');
  const row={name:file,index,raw:text,id:file+'\t'+index};
  const pad=indent(text)+(/^\s*&END\b/i.test(text)?'  ':'');
  const item=pad+spec.name+(entry?' '+entry:'');
  return plan(p).before(row,spec.name.startsWith('&')?[item,pad+'&END '+spec.name.slice(1)]:[item]).finish();
}
