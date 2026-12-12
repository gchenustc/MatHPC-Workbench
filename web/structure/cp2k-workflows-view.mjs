import {cp2kDependencies} from './cp2k-workflows.mjs';
import {cp2kLibraryPlan,cp2kLibraryResults,cp2kLibintStatus} from './cp2k-library.mjs';

export function formatCp2kCheck(text,dependencies) {
  const status=/^RDT_CP2K_EXIT=(\d+)$/m.exec(text)?.[1];
  const details=text.split(/\r?\n/).filter(line=>!/^RDT_(?:CP2K_EXIT|DEP_\d+|LIB_\d+)=/.test(line)).join('\n').trim();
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

export function mountCp2kCheck({doc,check,getInput,remoteDirectory,localAvailable,existingInput,label='CP2K 9.1 预检',onStart,onResult,onFinish,onInvalidate}) {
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
  const offline=remoteDirectory===null;
  if (offline && !localAvailable) {
    details.append(el('p','本地预检需要安装 WSL 和 CP2K。'));
    return {pane:details,invalidate(){}};
  }
  for (const [value,label] of [...(offline ? [] : [['remote','当前服务器']]),...(!existingInput && localAvailable ? [['wsl','本机 WSL']] : [])])
    mode.append(Object.assign(el('option',label),{value}));
  field('运行位置',mode);
  const directory=field('Linux 工作目录',Object.assign(el('input'),{value:remoteDirectory ?? '',placeholder:'/home/user/calculation'}));
  const executable=field('CP2K 程序',Object.assign(el('input'),{value:'cp2k.ssmp',spellcheck:false}),
    offline ? '填写 WSL 中的程序名或绝对路径。' : '填写 PATH 中的程序名或绝对路径。远程检查通过当前 SSH 连接执行。');
  const data=field('CP2K 数据目录（可选）',Object.assign(el('input'),{placeholder:'/path/to/cp2k/data'}),
    '用于核对基组、赝势和 D3 参数文件。留空时沿用运行环境的 CP2K_DATA_DIR。');
  const run=Object.assign(el('button',existingInput ? '检查服务器上的原文件' : '检查当前输入'),{type:'button'});
  const result=el('pre');result.className='cp2k-check-result';result.hidden=true;result.setAttribute('aria-live','polite');
  const library=el('section');library.className='cp2k-library-report';library.hidden=true;
  library.setAttribute('aria-live','polite');
  const states={ok:'条目已核对','missing-entry':'文件可读但未找到条目','missing-file':'库文件缺失或不可读',
    unknown:'条目尚无法核对',duplicate:'同一文件中有重复条目',malformed:'条目头或价电子配置异常',
    unspecified:'输入未显式指定条目','built-in':'无需外部库条目',inline:'定义在输入文件内'};
  const roles={orbital:'轨道基组',auxiliary:'ADMM 辅助基组',potential:'赝势'};
  function renderLibrary(plan,text) {
    library.replaceChildren(el('h4','KIND 库条目核对'));
    library.hidden=false;
    if (plan.note) library.append(el('p',plan.note));
    if (plan.needsLibint) {
      const state=cp2kLibintStatus(text);
      const build=el('p',state==='ok' ? '目标程序的编译标记包含 Libint。' :
        state==='unavailable' ? '目标程序的编译标记缺少 Libint，请核对精确交换支持。' : '无法从目标程序的版本输出确认 Libint。');
      build.dataset.state=state==='unavailable' ? 'missing-entry' : state;
      library.append(build);
    }
    for (const kind of cp2kLibraryResults(text,plan)) {
      const card=el('details');
      card.className='cp2k-builder-block';
      card.open=plan.kinds.length<=6 || kind.mismatch ||
        kind.rows.some(row=>!['ok','built-in','inline'].includes(row.state));
      const summary=el('summary');
      summary.append(el('span','FORCE_EVAL '+kind.force+' / KIND '+kind.name),el('span',kind.element ? ' · '+kind.element : ' · 元素待确认'));
      const list=el('ul');
      for (const row of kind.rows) {
        const item=el('li');
        const label=el('strong',roles[row.role] || row.role || '基组');
        const entry=el('code',row.name || '—');
        const status=el('span',states[row.state]);
        status.dataset.state=row.state;
        item.append(label,entry,status);
        if (row.path && row.line) item.append(el('code',row.path+':'+row.line));
        else if (plan.checks[row.index]) item.append(el('code',plan.checks[row.index].files.join(' · ')));
        if (row.canonical && row.canonical!==row.name) item.append(el('small','库中名称：'+row.canonical));
        if (row.valence) item.append(el('small','价电子数：'+row.valence));
        list.append(item);
      }
      card.append(summary,list);
      if (kind.mismatch) card.append(el('p','基组名称标注的价电子数与赝势配置不一致，请核对。'));
      if (kind.advice?.cutoff && !kind.mismatch) card.append(el('p',
        'CUTOFF / REL_CUTOFF 经验初值：'+kind.advice.cutoff+' / '+kind.advice.relative+' Ry'));
      library.append(card);
    }
  }
  const selection=()=>[mode.value,directory.value.trim(),executable.value.trim(),data.value.trim()];
  let checked;
  function clearReport() {
    checked=undefined;
    library.hidden=true;
    result.hidden=true;
    onInvalidate?.();
  }
  const sameTarget=selected=>selection().every((value,i)=>value===selected[i]);
  const invalidateTarget=()=>{if (checked && !sameTarget(checked.selected)) clearReport();};
  mode.addEventListener('change',()=>{
    directory.value=mode.value==='remote' ? remoteDirectory : '';
    invalidateTarget();
  });
  for (const field of [directory,executable,data]) field.addEventListener('input',invalidateTarget);
  const isCurrent=request=>sameTarget(request.selected) && request.source===getInput();
  const stale='预检期间输入或目标环境已改变，请重新检查。';
  run.addEventListener('click',async()=>{
    checked=undefined;
    run.disabled=true;result.hidden=false;result.textContent='正在检查语法和依赖文件…';
    library.hidden=true;
    let request;
    try {
      onStart?.();
      const source=getInput();
      if (!source) throw Error('当前输入有待修正的参数。');
      const dependencies=cp2kDependencies(source);
      const plan=cp2kLibraryPlan(source);
      const selected=selection();
      request={source,selected};
      const [modeValue,working,program,dataDir]=selected;
      const response=await check({mode:modeValue,directory:working,executable:program,
        dataDirectory:dataDir,dependencies,libraryChecks:plan.checks,...(existingInput ? {existingInput} : {text:source})});
      if (!isCurrent(request)) {result.textContent=stale;return;}
      if (response.error) throw Error(response.error);
      checked=request;
      result.textContent=formatCp2kCheck(response.text,dependencies);
      renderLibrary(plan,response.text);
      onResult?.({text:response.text,source,dependencies});
    } catch(error) {
      const current=!request || isCurrent(request);
      if (current) checked=request;
      result.textContent=current ? error.message : stale;
    }
    finally {run.disabled=false;onFinish?.();}
  });
  details.append(grid,run,library,result);
  return {pane:details,invalidate(source) {if (checked && source!==checked.source) clearReport();}};
}

