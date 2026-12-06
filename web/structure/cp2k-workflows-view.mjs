import {cp2kDependencies} from './cp2k-workflows.mjs';

export function formatCp2kCheck(text,dependencies) {
  const status=/^RDT_CP2K_EXIT=(\d+)$/m.exec(text)?.[1];
  const details=text.split(/\r?\n/).filter(line=>!/^RDT_(?:CP2K_EXIT|DEP_\d+)=/.test(line)).join('\n').trim();
  const success=status==='0' && /SUCCESS, the input could be parsed correctly/i.test(details);
  const version=/CP2K version ([\d.]+)/i.exec(details)?.[1];
  const hasVersion=version && /^9\.1(?:\.|$)/.test(version);
  const dependencyLines=dependencies.map(({value},i)=>{
    const state=new RegExp('^RDT_DEP_'+i+'=(ok|missing|unknown)$','m').exec(text)?.[1];
    return (state==='ok' ? '可读' : state==='missing' ? '缺失或不可读' : '未定位（请核对 CP2K 数据目录）')+' · '+value;
  });
  return [success ? '语法检查通过' : '语法检查未通过'+(status!=null ? '（退出码 '+status+'）' : ''),
    !hasVersion ? (version ? '实际 CP2K 版本 '+version+'，生成器目标版本为 9.1' : '未检出 CP2K 版本') : '',
    ...dependencyLines,'',details].filter((line,i)=>line || i>1).join('\n');
}

export function locateCp2kDiagnostics(text,project,{expanded=false}={}) {
  const locations=new Map(), records=project.records;
  const add=(name,index,reason)=>{
    if (index>=0 && index<(project.documents.get(name)?.split(/\r\n|\r|\n/).length ?? 0))
      locations.set(name+'\t'+index,{name,index,reason});
  };
  for (const line of text.split(/\r?\n/)) {
    const explicit=/\bline\s+(\d+)\s+of\s+(?:input\s+)?file\s+["']?([^"'|]+?)["']?\s*\*?\s*$/i.exec(line);
    if (!explicit) continue;
    const index=Number(explicit[1])-1, file=explicit[2].trim();
    if (expanded && /(?:^|\/)\.?rdt-cp2k-check-[^/]+(?:\/input\.inp)?$/i.test(file)) {
      const row=records[index];
      if (row) add(row.name,row.index,'展开输入第 '+(index+1)+' 行');
    } else if (!expanded) {
      const direct=file.startsWith(project.base) ? file.slice(project.base.length) : file.replace(/^\.\//,'');
      if (project.documents.has(direct)) add(direct,index,'CP2K 报告行号');
    }
  }
  const causes=[...text.matchAll(/found an unknown (keyword|subsection)\s+(\w+)\s+(?:in|of) section\s+(\w+)/gi)];
  for (const [,kind,name,scope] of causes) {
    const desired=kind.toLowerCase()==='subsection' ? '&'+name.toUpperCase() : name.toUpperCase();
    const stack=[], found=new Map();
    for (const row of records) {
      if (row.key==='&END') {stack.pop();continue;}
      if (row.key===desired && (stack.at(-1) ?? '__ROOT__')===scope.toUpperCase()) found.set(row.id,row);
      if (row.key.startsWith('&')) stack.push(row.key.slice(1));
    }
    if (found.size===1) {
      const [row]=found.values();
      add(row.name,row.index,'唯一匹配的 '+scope+'/'+name);
    }
  }
  return [...locations.values()];
}

export function mountCp2kCheck({doc,check,getInput,remoteDirectory,localAvailable,existingInput,label='CP2K 9.1 预检',onStart,onResult,onFinish}) {
  const el=(tag,text='')=>Object.assign(doc.createElement(tag),{textContent:text});
  const details=el('details');details.className='cp2k-builder-block';
  details.append(el('summary',label));
  const grid=el('div');grid.className='cp2k-builder-grid';
  const field=(name,control,tip)=>{
    const label=el('label');label.className='cp2k-builder-field';
    label.append(el('span',name),control);
    if (tip) control.title=tip;
    grid.append(label);return control;
  };
  const mode=el('select');
  for (const [value,label] of [['remote','当前服务器'],...(!existingInput && localAvailable ? [['wsl','本机 WSL']] : [])])
    mode.append(Object.assign(el('option',label),{value}));
  field('运行位置',mode);
  const directory=field('Linux 工作目录',Object.assign(el('input'),{value:remoteDirectory,placeholder:'/home/user/calculation'}));
  const executable=field('CP2K 程序',Object.assign(el('input'),{value:'cp2k.ssmp',spellcheck:false}),
    '填写 PATH 中的程序名或绝对路径。远程检查通过当前 SSH 连接执行。');
  const data=field('CP2K 数据目录（可选）',Object.assign(el('input'),{placeholder:'/path/to/cp2k/data'}),
    '用于核对基组、赝势和 D3 参数文件。留空时沿用运行环境的 CP2K_DATA_DIR。');
  mode.addEventListener('change',()=>{directory.value=mode.value==='remote' ? remoteDirectory : '';});
  const run=Object.assign(el('button',existingInput ? '检查服务器上的原文件' : '检查当前输入'),{type:'button'});
  const result=el('pre');result.className='cp2k-check-result';result.hidden=true;result.setAttribute('aria-live','polite');
  run.addEventListener('click',async()=>{
    run.disabled=true;result.hidden=false;result.textContent='正在检查语法和依赖文件…';
    try {
      onStart?.();
      const source=getInput();
      if (!source) throw Error('当前输入有待修正的参数。');
      const dependencies=cp2kDependencies(source);
      const response=await check({mode:mode.value,directory:directory.value.trim(),executable:executable.value.trim(),
        dataDirectory:data.value.trim(),dependencies,...(existingInput ? {existingInput} : {text:source})});
      if (response.error) throw Error(response.error);
      result.textContent=formatCp2kCheck(response.text,dependencies);
      onResult?.({text:response.text,source,dependencies});
    } catch(error) {result.textContent=error.message;}
    finally {run.disabled=false;onFinish?.();}
  });
  details.append(grid,run,result);
  return details;
}

