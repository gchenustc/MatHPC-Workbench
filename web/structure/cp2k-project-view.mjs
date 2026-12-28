import {actionIcon} from './analysis-ui.mjs';
import {mountPaneTabs} from './analysis-layout.mjs';
import {cp2kTemplates,removeCp2kTemplate,saveCp2kTemplate} from './cp2k-templates.mjs';
import {locateCp2kDiagnostics,mountCp2kCheck} from './cp2k-workflows-view.mjs';
import {colvarTypes,cp2kMeasure,readCp2kEditableProject} from './cp2k-workflows.mjs';
import {cp2kChangeHunks,cp2kFileAlerts,cp2kParameterTargets,cp2kProjectChanges,cp2kSectionCaption,indexCp2kProject,indexCp2kSchema,stageCp2kGeometry,stageCp2kParameter,stageCp2kSnippet} from './cp2k-project.mjs';
import {decimalFormatter} from './precision.mjs';
import {mountViewport} from './visual/viewport.mjs';
import {cp2kProjectParameterGuide} from './cp2k-parameter-guide.mjs';
import {mountCp2kLessons,cp2kLessonForSpec} from './cp2k-lessons.mjs';

const parameterTips={
  PROJECT_NAME:'用于命名计算日志、轨迹、重启文件和波函数。',
  RUN_TYPE:'选择实际运行的任务，相关参数也要设置在对应的 MOTION 区块。',
  PRINT_LEVEL:'控制主日志详略，每一种独立输出还受所在 PRINT 区块控制。',
  EPS_SCF:'控制每次电子自洽的收敛判据。',
  MAX_SCF:'限制电子自洽迭代次数。达到上限时应结合日志检查收敛。',
  ADDED_MOS:'给未占据轨道预留空间，可用于电子展宽。',
  ELECTRONIC_TEMPERATURE:'费米占据的展宽温度，与 MD 温度分别设置。',
  CUTOFF:'控制最细实空间网格的截断值。',
  REL_CUTOFF:'决定如何把高斯基函数分配到不同网格层级。',
  ALPHA:'在 SCF / MIXING 中控制新旧电荷密度的混合比例。',
  SCHEME:'选择 K 点采样方式及网格。',
  CHARGE:'体系总电荷，与赝势价电子数和自旋多重度配合使用。',
  MULTIPLICITY:'自旋多重度，等于 2S + 1。',
  UKS:'开启自旋极化，允许 α、β 自旋使用独立的轨道。',
  MAGNETIZATION:'改变该 KIND 的原子初猜自旋占据。',
  U_MINUS_J:'指定 DFT+U 的有效 Hubbard 参数，常用 eV。',
  BASIS_SET:'此 KIND 的基组名称，需在相应的数据文件中存在。',
  POTENTIAL:'此 KIND 的赝势名称，通常要和泛函及价电子配置配套。',
  PERIODIC:'设定当前区块的周期方向。检查晶胞与静电求解器的边界条件是否匹配。',
  MAX_ITER:'限制几何或晶胞优化的最大迭代次数。',
  MAX_FORCE:'优化时检查原子梯度的最大值是否低于阈值。',
  TIMESTEP:'分子动力学积分的时间间隔。',
  TEMPERATURE:'MD / TEMPERATURE 是离子温度。电子展宽温度在 DFT / SCF / SMEAR 中设置。',
  ENSEMBLE:'决定 MD 的系综，例如 NVE、NVT 或 NPT。',
  TIMECON:'在恒温器或恒压器中用于设置耦合时间。',
  STRIDE:'在当前输出区块设置采样步幅。',
  FILENAME:'控制当前 PRINT 项的文件名，运行时命名还可能包含项目名或文件序号。',
  MD:'位于 PRINT 子区块 EACH 时，指定每隔多少 MD 步输出。'
};
const manual='https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT';
const guideUrl=path=>manual+(path ? '/'+path : '')+'.html';
const parameterTip=spec=>cp2kProjectParameterGuide(spec.path,spec.name) || parameterTips[spec.name];
let pendingSchema;
let nextEditor=0;
export function loadSchema() {
  return pendingSchema ??= fetch(new URL('./cp2k-91-schema.json',import.meta.url)).then(response=>{
    if (!response.ok) throw Error('CP2K 9.1 参数索引读取失败。');
    return response.json();
  }).then(indexCp2kSchema).catch(error=>{pendingSchema=undefined;throw error;});
}

export function openCp2kProjectEditor({parent,project,read,save,check,remoteDirectory,localAvailable,existingInput,structure,openStructure,template}) {
  const doc=parent.ownerDocument;
  const el=(tag,text='',cls='')=>Object.assign(doc.createElement(tag),{textContent:text,className:cls});
  const button=(label,action,cls='')=>{
    const node=Object.assign(el('button',label,cls),{type:'button'});
    actionIcon(node,label);
    node.addEventListener('click',action);
    return node;
  };
  const field=(label,node)=>{
    const wrap=el('label','','cp2k-builder-field');
    wrap.append(el('span',label),node);return wrap;
  };
  const input=(attrs={})=>Object.assign(el('input'),attrs);
  function choose(control,entries,preferred=control.value) {
    control.replaceChildren(...entries.map(([key,label])=>Object.assign(el('option',label),{value:key})));
    if (entries.some(([key])=>key===preferred)) control.value=preferred;
  }
  const checkbox=(name,checked=false)=>{
    const box=input({type:'checkbox',checked});return {box,field:field(name,box)};
  };
  const teamGroups=structure?.groups ?? [];
  const original=new Map(project.documents);
  let current=project, currentFiles=new Map(project.documents), index, schema=new Map(), disposed=false, busy=false, generation=0;
  let sectionId, keywordName, currentSpec, rawDirty=false, notices=[], history=[], geometryReport, outstandingChecks=0;
  const draftInput=()=>!rawDirty && !current.error ? current.expanded : undefined;
  let stagedCheck;
  const dialog=el('dialog','','cp2k-builder cp2k-project-editor cp2k-project-dialog');
  const header=el('header','','cp2k-builder-header');
  const title=el('div');
  const heading=el('h2','编辑 CP2K 输入');
  heading.dataset.glyph='fileCode';
  heading.id='cp2k-project-heading';dialog.setAttribute('aria-labelledby',heading.id);
  const source=el('p',template ? template.name+' · '+project.main : existingInput || project.main);
  source.dataset.rdtVerbatim='';
  title.append(heading,source);
  const close=button('关闭',()=>dialog.close());
  const headerActions=el('div','','cp2k-project-actions');
  const draftStatus=el('span','','cp2k-draft-status');
  draftStatus.setAttribute('role','status');
  headerActions.append(draftStatus);
  if (openStructure) headerActions.append(button('在工作台打开结构',()=>void run(openStructure)));
  const lab=button('输入实验室',()=>void run(async()=>{
    const {openCp2kLab}=await import('./cp2k-lab-view.mjs');
    if(disposed || rawDirty)return;
    await openCp2kLab({parent:dialog,main:project.main,files:currentFiles,original,stage,saveArchive:save,
      preflight:{check,localAvailable,remoteDirectory,offline:!remoteDirectory},frame:structure?.frame});
  }),'small cp2k-open-lab');
  headerActions.append(lab,close);header.append(title,headerActions);

  const content=el('div','','cp2k-project-layout');
  const parameter=el('section','','cp2k-project-pane'), raw=el('section','','cp2k-project-pane'),
    geometry=el('section','','cp2k-project-pane'), review=el('section','','cp2k-project-pane');
  const checkPane=el('section','','cp2k-project-pane');
  const checkSummary=el('div','','cp2k-project-actions'), diagnostics=el('div','','cp2k-project-changes');
  const library=el('section','','cp2k-project-pane');
  const teaching=el('section','','cp2k-project-pane');
  const panes=[{name:'参数树',pane:parameter},{name:'原文',pane:raw},
    ...(structure ? [{name:'结构同步',pane:geometry}] : []),{name:'改动预览',pane:review},
    {name:'片段库',pane:library},
    ...(check ? [{name:'预检',pane:checkPane}] : []),{name:'参数教学',pane:teaching}];
  const tabs=mountPaneTabs(content,'CP2K 项目编辑方式',panes);
  content.append(...panes.map(tab=>tab.pane));
  const status=el('p','','cp2k-builder-status');status.setAttribute('role','status');
  const actionBar=el('div','','cp2k-project-actions');
  const undo=button('撤销上一次暂存',()=>void run(async()=>{
    const previous=history.pop();
    if (!previous) return;
    notices=previous.notices;geometryReport=previous.geometryReport;
    await reload(previous.files,{allowInvalid:true});
    note('已撤销上一次暂存。');
  }));
  const inspect=button('查看改动',()=>tabs.reveal(review));
  const reviewPaths=button('核对文件名',()=>{
    tabs.reveal(review);
    fileChecks.querySelector('button')?.focus();
  },'small cp2k-file-review');
  reviewPaths.hidden=true;
  const download=button('保存项目副本 ZIP',()=>void run(async()=>{
    if (rawDirty) throw Error('请先暂存或恢复正在编辑的原文。');
    const changes=cp2kProjectChanges(original,currentFiles);
    if (!changes.length) return;
    const name=project.main.replace(/\.[^.]+$/,'')+'-edited.zip';
    const result=await save(name,[...currentFiles].map(([name,text])=>({name,text})));
    note(result?.cancelled ? '已取消保存。' : '已保存 '+name+'。');
  }),'primary');
  actionBar.append(reviewPaths,undo,inspect,download);
  const footer=el('footer','','cp2k-project-footer');footer.append(status,actionBar);

  const search=input({type:'search',placeholder:'搜关键词、区块或文件，如 EPS_SCF'});
  search.setAttribute('aria-label','搜索 CP2K 关键词和区块');
  const tree=el('nav','','cp2k-project-tree');tree.setAttribute('aria-label','输入区块');
  const treeSide=el('aside','','cp2k-project-tree-side');treeSide.append(search,tree);
  const detail=el('div','','cp2k-project-detail');
  const detailHead=el('div','','cp2k-project-detail-head');
  const detailHeading=el('h3'), detailPath=el('p','','cp2k-project-path');
  detailHead.append(detailHeading,detailPath);
  const catalog=el('div','','cp2k-project-catalog');catalog.setAttribute('aria-label','匹配的 CP2K 参数');
  const editor=el('div','','cp2k-project-keyword');
  const target=el('select'), occurrence=el('select');
  const suggestion=el('select');
  const suggestField=field('可选值',suggestion);
  const value=input({spellcheck:false});value.setAttribute('aria-label','参数新值');
  const example=el('p','','cp2k-project-help');
  const placeholder=el('p','','cp2k-builder-subtle');
  const manualLink=Object.assign(el('a','9.1 手册'),{target:'_blank',rel:'noopener noreferrer'});
  const linkLine=el('div','','cp2k-project-keyword-head');
  const keyTitle=el('strong');
  const lessonLink=button('查看案例',()=>lessons.show(cp2kLessonForSpec(currentSpec)));
  const links=el('div','','cp2k-project-actions');
  links.append(lessonLink,manualLink);
  linkLine.append(keyTitle,links);
  const lessons=mountCp2kLessons({dialog,pane:teaching,tabs,link:lessonLink});
  lessons.tip(keyTitle,()=>cp2kLessonForSpec(currentSpec));
  const write=button('暂存参数改动',()=>void writeKeyword(),'primary');
  const gotoRaw=button('编辑该区块原文',()=>pickSectionText(target.value));
  const controls=el('div','','cp2k-project-field-row');
  controls.append(field('写入区块',target),field('参数位置',occurrence));
  const valueRow=el('div','','cp2k-project-value-row');
  valueRow.append(field('参数新值',value),write,gotoRaw);
  controls.append(suggestField);
  const suggestions=el('datalist');suggestions.id='cp2k-project-values-'+(++nextEditor);
  value.setAttribute('list',suggestions.id);
  editor.append(linkLine,example,controls,valueRow,placeholder,suggestions);
  detail.append(detailHead,catalog,editor);
  const split=el('div','','cp2k-project-split');split.append(treeSide,detail);parameter.append(split);

  const rawFile=el('select'), rawScope=el('select');
  const rawText=Object.assign(el('textarea','','cp2k-project-source'),{spellcheck:false});
  rawText.setAttribute('aria-label','编辑 CP2K 原文');
  const rawInfo=el('p','','cp2k-builder-subtle');
  const applyRaw=button('暂存原文改动',()=>void run(applyText),'primary');
  const resetRaw=button('恢复到暂存版本',()=>showSource(true));
  const saveFragment=button('将当前区块存为片段',()=>{
    if (!currentScope() || rawDirty) {note('请选择完整区块，并先暂存原文改动。',true);return;}
    snippetSetup.name.value=currentScope().key;
    tabs.reveal(library);snippetSetup.name.focus();
  });
  const rawControls=el('div','','cp2k-project-field-row');
  rawControls.append(field('项目文件',rawFile),field('编辑范围',rawScope));
  const rawActions=el('div','','cp2k-project-actions');rawActions.append(applyRaw,resetRaw,saveFragment);
  raw.append(rawControls,rawInfo,rawText,rawActions);

  const changes=el('div','','cp2k-project-changes');
  const fileChecks=el('div','','cp2k-file-checks');
  const checklist=el('div','','cp2k-project-mapping');
  const acknowledgment=checkbox('已核对上面的原子引用和计算设置');
  acknowledgment.box.addEventListener('change',updateButtons);
  review.append(fileChecks,changes,checklist,acknowledgment.field);
  if (check) {
    function setupLocations(holder,expanded) {
      return {onStart(){
        outstandingChecks++;holder.replaceChildren();
      },onFinish(){outstandingChecks--;},onInvalidate(){holder.replaceChildren();},onResult({text,source}) {
        if (disposed) return;
        const checked=expanded ? current : project;
        if (expanded && (source!==checked.expanded || rawDirty)) {
          holder.textContent='草稿在预检期间有改动，请重新检查当前版本。';return;
        }
        const places=locateCp2kDiagnostics(text,checked,{expanded});
        for (const {name,index,reason} of places) {
          const item=button(name+' · 第 '+(index+1)+' 行',()=>jumpToDiagnostic(checked,name,index));
          item.title=reason;holder.append(item);
        }
        if (!places.length && !/SUCCESS, the input could be parsed correctly/i.test(text))
          holder.textContent='此诊断未能唯一定位到项目文件，请核对下方 CP2K 原始输出。';
      }};
    }
    const stagedLocations=el('div','','cp2k-project-actions');
    stagedCheck=mountCp2kCheck({doc,check,remoteDirectory,localAvailable,label:'检查当前草稿',
      getInput:draftInput,...setupLocations(stagedLocations,true)});
    stagedCheck.pane.open=true;
    diagnostics.append(stagedLocations);
    checkPane.append(checkSummary,el('p','检查展开后的草稿语法，并核对目标运行目录里可读取的依赖。ZIP 新增的坐标文件需解包到运行目录。','cp2k-builder-subtle'),
      diagnostics,stagedCheck.pane);
    if (existingInput) {
      const existingLocations=el('div','','cp2k-project-actions');
      checkPane.append(existingLocations,mountCp2kCheck({doc,check,remoteDirectory,existingInput,
        label:'检查服务器原文件',getInput:()=>project.expanded || project.documents.get(project.main),...setupLocations(existingLocations,false)}).pane);
    }
  }
  dialog.append(header,content,footer);parent.append(dialog);

  const syncing=structure && mountGeometry();
  const snippetSetup=mountSnippets();
  const refreshTemplates=mountTemplates();
  function note(message,error=false) {status.textContent=message;status.dataset.error=String(error);}
  async function run(action) {
    if (busy || disposed) return;
    busy=true;updateButtons();
    try {await action();}
    catch(error) {if (!disposed) note(/^en/i.test(doc.documentElement?.lang) && error.english || error.message,true);}
    finally {if (!disposed) {busy=false;updateButtons();}}
  }
  function updateButtons() {
    stagedCheck?.invalidate(draftInput());
    const changed=[...currentFiles].filter(([name,text])=>text!==(original.get(name) ?? '')).length;
    draftStatus.dataset.state=rawDirty ? 'editing' : changed ? 'staged' : 'clean';
    draftStatus.dataset.glyph=rawDirty ? 'edit' : changed ? 'check' : 'shield';
    draftStatus.textContent=rawDirty ? '原文尚未暂存' : changed ? '改动已暂存' : '原文件未改动';
    draftStatus.title='当前仅编辑项目副本。暂存后请核对改动并另存 ZIP。';
    inspect.textContent=changed ? '查看改动 · '+changed+' 份文件' : '查看改动';
    download.disabled=busy || !changed || rawDirty || notices.length>0 && !acknowledgment.box.checked;
    lab.disabled=busy || rawDirty;
    undo.disabled=busy || !history.length || rawDirty;
    applyRaw.disabled=busy || !rawDirty;resetRaw.disabled=!rawDirty;
    saveFragment.disabled=busy || rawDirty || !currentScope();
    rawFile.disabled=rawScope.disabled=rawDirty;
    write.disabled=busy || !currentSpec || !target.value || rawDirty;
    if (syncing) syncing.disabled=busy || rawDirty || !index?.systems.length;
    refreshTemplates();
  }
  function snapshot() {
    return {files:new Map(currentFiles),notices:[...notices],geometryReport};
  }
  async function reload(files,{allowInvalid=false}={}) {
    const token=++generation;
    const external=new Map();
    const next=await readCp2kEditableProject(project.path,async file=>{
      const name=file.slice(project.base.length);
      if (files.has(name)) return files.get(name);
      const text=await read(file);
      external.set(name,text);
      return text;
    },{allowUnresolved:allowInvalid});
    let nextIndex;
    try {nextIndex=indexCp2kProject(next);}
    catch(error) {if (!allowInvalid) throw error;next.error=error.message;}
    if (disposed || token!==generation) return false;
    for (const [name,text] of external) if (!original.has(name)) original.set(name,text);
    current=next;currentFiles=new Map([...files,...next.documents]);index=nextIndex;
    renderAll();
    return true;
  }
  async function stage(files,{allowInvalid=false,stageNotices,report}={}) {
    const backup=snapshot();
    if (!await reload(files,{allowInvalid})) return;
    history.push(backup);
    if (stageNotices) {notices=stageNotices;acknowledgment.box.checked=false;}
    if (report) geometryReport=report;
    renderReview();
    note(current.error ? '已暂存。区块树待原文修正后更新。'+current.error : '已暂存，可在「改动预览」核对。',Boolean(current.error));
  }
  function renderAll() {
    sectionId=index?.sections.find(node=>node.id===sectionId)?.id ??
      index?.sections.find(node=>node.path==='GLOBAL')?.id ?? index?.sections[1]?.id;
    renderTree();
    renderParameters();
    choose(rawFile,[...currentFiles.keys()].map(name=>[name,name]));
    updateScopes();
    syncing?.refresh();
    snippetSetup.refresh();
    renderReview();
  }
  function renderTree() {
    const frag=doc.createDocumentFragment();
    for (const section of index?.sections.slice(1,800) ?? []) {
      const item=button(section.key+(section.args.length ? ' '+section.args.join(' ') : ''),()=>{
        sectionId=section.id;keywordName=undefined;search.value='';renderTree();renderParameters();
      },'cp2k-project-tree-item');
      item.style.paddingInlineStart=(10+Math.min(8,section.path.split('/').length-1)*13)+'px';
      item.title=cp2kSectionCaption(section);
      if (section.id===sectionId) item.setAttribute('aria-current','true');
      frag.append(item);
    }
    if (!frag.childNodes.length) frag.append(el('p',current.error || '请在原文中创建区块。','cp2k-builder-subtle'));
    tree.replaceChildren(frag);
  }
  function activeKeyword(section,row) {
    const def=schema.get(section.path)?.keywords.find(item=>item.name===row.key || item.aliases.includes(row.key));
    return def ?? {path:section.path,name:row.key,kind:'',count:0,unit:'',defaultValue:'',repeat:true,aliases:[],choices:[]};
  }
  function renderParameters() {
    const section=index?.sections.find(node=>node.id===sectionId);
    const terms=search.value.trim().toUpperCase().split(/[\s/]+/).filter(Boolean);
    detailHeading.textContent=terms.length ? '搜索参数' : section?.key || '输入参数';
    detailPath.textContent=terms.length ? 'CP2K 9.1 · 全部关键词' : section ?
      cp2kSectionCaption(section)+' · 当前 '+section.rows.length+' 行参数' : current.error || '';
    let options=[];
    if (terms.length) {
      const paths=new Set(index?.sections.map(node=>node.path));
      const ranking=path=>path===section?.path ? 0 : paths.has(path) ? 1 :
        /^(?:GLOBAL|FORCE_EVAL\/(?:DFT|SUBSYS)|MOTION)(?:\/|$)/.test(path) ? 2 : 3;
      for (const [path,entry] of schema) for (const spec of entry.keywords) {
        if (terms.every(term=>[path,spec.name,...spec.aliases].join(' ').includes(term))) options.push(spec);
      }
      options.sort((a,b)=>ranking(a.path)-ranking(b.path) ||
        Number(terms.includes(b.name))-Number(terms.includes(a.name)) || a.path.length-b.path.length);
      options=options.slice(0,90);
    } else if (section) {
      const keys=new Map();
      for (const row of section.rows) {
        const spec=activeKeyword(section,row);
        if (/^[A-Z][A-Z0-9_]+$/.test(spec.name) && !['COORD','VELOCITY'].includes(section.key)) keys.set(spec.name,spec);
      }
      for (const spec of schema.get(section.path)?.keywords ?? []) if (!keys.has(spec.name)) keys.set(spec.name,spec);
      options=[...keys.values()];
    }
    currentSpec=options.find(spec=>spec.path+'|'+spec.name===keywordName) ?? options[0];
    catalog.replaceChildren(...options.map(spec=>{
      const id=spec.path+'|'+spec.name;
      const row=button(spec.name,()=>{keywordName=id;renderParameters();},'cp2k-project-key');
      row.title=spec.name+' · '+(parameterTip(spec) || spec.path);
      if (section?.path===spec.path && section.rows.some(source=>[spec.name,...spec.aliases].includes(source.key)))
        row.classList.add('is-defined');
      if (terms.length) row.append(el('small',spec.path));
      row.setAttribute('aria-pressed',String(spec===currentSpec));
      return row;
    }));
    if (!options.length) catalog.append(el('p',terms.length ? '没有匹配的关键词。' : '可搜索 9.1 参数，或在原文中继续编辑。','cp2k-builder-subtle'));
    editor.hidden=!currentSpec;
    if (currentSpec) {
      const spec=currentSpec;
      keyTitle.textContent=spec.name;
      lessonLink.hidden=!cp2kLessonForSpec(spec);
      manualLink.href=guideUrl(spec.path);
      example.textContent=parameterTip(spec) || '在此区块中配置 '+spec.name+'。';
      example.title=[spec.kind,spec.unit,spec.defaultValue].filter(Boolean).join(' · ');
      placeholder.textContent=[spec.kind && '类型 '+spec.kind,spec.unit && '单位 '+spec.unit,
        spec.defaultValue && '默认 '+spec.defaultValue,spec.repeat ? '可重复' : '单次定义'].filter(Boolean).join(' · ');
      const values=spec.choices.length ? spec.choices : spec.kind==='logical' ? ['TRUE','FALSE'] : [];
      suggestField.hidden=!values.length || spec.count!==1;
      choose(suggestion,[['','选择一个值'],...values.map(option=>[option,option])],'');
      suggestions.replaceChildren(...values.map(option=>Object.assign(el('option'),{value:option})));
      const targets=index ? cp2kParameterTargets(index,spec) : [];
      choose(target,targets.map(node=>[node.id,cp2kSectionCaption(node)]),
        targets.some(node=>node.id===sectionId) ? sectionId : target.value);
      renderOccurrences();
    }
    updateButtons();
  }
  function parameterRows(node) {
    return node?.path===currentSpec?.path ? node.rows.filter(row=>[currentSpec.name,...currentSpec.aliases].includes(row.key)) : [];
  }
  function renderOccurrences() {
    const node=index?.sections.find(item=>item.id===target.value);
    const rows=parameterRows(node);
    const items=rows.map((row,i)=>[String(i),row.name+':'+(row.index+1)]);
    if (!rows.length || currentSpec?.repeat) items.push(['new','新增参数']);
    choose(occurrence,items);
    gotoRaw.disabled=!node || !node.open;
    fillParameter();
  }
  function fillParameter() {
    const row=parameterRows(index?.sections.find(item=>item.id===target.value))[+occurrence.value];
    value.value=row ? row.expanded.replace(/^\S+\s*/,'') : '';
    value.placeholder=currentSpec?.defaultValue || '输入参数值';
    suggestion.value=[...suggestion.options].some(option=>option.value===value.value) ? value.value : '';
  }
  async function writeKeyword() {
    await run(async()=>{
      if (rawDirty) throw Error('请先暂存原文改动。');
      const spec=currentSpec, node=index?.sections.find(item=>item.id===target.value);
      if (!spec || !node) throw Error('请先选择关键词和区块。');
      const files=stageCp2kParameter({...current,documents:currentFiles},index,spec,node,value.value,{
        occurrence:occurrence.value==='new' ? undefined : +occurrence.value,
        addAnother:occurrence.value==='new' && parameterRows(node).length>0
      });
      await stage(files);
    });
  }
  function updateScopes(preferred='') {
    const nodes=index?.sections.filter(section=>section.open?.name===rawFile.value &&
      section.end?.name===rawFile.value && current.positions.get(section.open.id)===1 && current.positions.get(section.end.id)===1) ?? [];
    choose(rawScope,[['','完整文件'],...nodes.map(node=>[node.id,cp2kSectionCaption(node)])],preferred);
    showSource(true);
  }
  function currentScope() {return index?.sections.find(section=>section.id===rawScope.value);}
  function showSource(force=false) {
    if (rawDirty && !force) return;
    const text=currentFiles.get(rawFile.value) ?? '', scope=currentScope();
    rawText.value=scope ? text.split(/\r\n|\n|\r/).slice(scope.open.index,scope.end.index+1).join('\n') : text;
    rawInfo.textContent=scope ? rawFile.value+' · 第 '+(scope.open.index+1)+'–'+(scope.end.index+1)+' 行' :
      '编辑当前文件。项目引用关系会在暂存时重新解析。';
    rawDirty=false;updateButtons();
  }
  function pickSectionText(id) {
    if (rawDirty) {note('请先暂存或恢复正在编辑的原文。',true);return;}
    const node=index?.sections.find(section=>section.id===id);
    if (node?.open) {rawFile.value=node.open.name;updateScopes(node.id);}
    tabs.reveal(raw);
  }
  function jumpToDiagnostic(checked,name,index) {
    if (rawDirty) {note('请先暂存或恢复正在编辑的原文。',true);return;}
    if (currentFiles.get(name)!==checked.documents.get(name)) {
      note('这份文件的草稿已更新，请检查当前草稿后再定位。',true);return;
    }
    rawFile.value=name;updateScopes();tabs.reveal(raw);
    const previous=rawText.value.split('\n').slice(0,index);
    const at=previous.reduce((sum,line)=>sum+line.length+1,0);
    const end=rawText.value.indexOf('\n',at);
    rawText.focus();rawText.setSelectionRange(at,end<0 ? rawText.value.length : end);
    const height=parseFloat(doc.defaultView.getComputedStyle(rawText).lineHeight) || 22;
    rawText.scrollTop=Math.max(0,(index-3)*height);
    note('已定位 '+name+' 第 '+(index+1)+' 行。');
  }
  async function applyText() {
    if (!rawDirty) return;
    const old=currentFiles.get(rawFile.value);
    if (old==null) return;
    const scope=currentScope(), eol=old.match(/\r\n|\n|\r/)?.[0] ?? '\n';
    const updated=rawText.value.replace(/\r\n|\n|\r/g,eol);
    let next=updated;
    if (scope) {
      const segments=old.split(/(\r\n|\n|\r)/);
      segments.splice(scope.open.index*2,(scope.end.index-scope.open.index)*2+1,updated);
      next=segments.join('');
    }
    if (next.includes('\0') || next.length>8_000_000) throw Error('输入文件超过文本大小上限。');
    const files=new Map(currentFiles);files.set(rawFile.value,next);
    await stage(files,{allowInvalid:true});
  }
  function mountSnippets() {
    const key='rdt.cp2k.snippets.v1';
    const name=input({maxLength:60,placeholder:'例如 NVT 输出或 Fe DFT+U'});
    const files=el('select'), target=el('select');
    const replace=checkbox('替换目标中唯一的同名区块');
    const contents=el('pre','','cp2k-check-result');
    function records() {
      const parsed=JSON.parse(doc.defaultView.localStorage.getItem(key) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    }
    function refresh() {
      try {
        const saved=records(), selected=files.value;
        choose(files,[['','请选择片段'],...saved.map(fragment=>[fragment.name,fragment.name+' · '+fragment.key])],selected);
        const item=saved.find(row=>row.name===files.value);
        choose(target,item ? (index?.sections ?? []).filter(node=>node.path===item.parentPath)
          .map(node=>[node.id,cp2kSectionCaption(node)]) : []);
        contents.textContent=item?.text ?? '保存后的区块会在这里显示。';
      } catch(error) {note('无法读取本机片段库。',true);}
    }
    const keep=button('保存所选原文区块',()=>{
      try {
        const scope=currentScope(), label=name.value.trim(), lines=currentFiles.get(rawFile.value)?.split(/\r\n|\n|\r/);
        if (!scope || !lines || !label || rawDirty) throw Error('请从原文页选定完整区块并填写片段名。');
        if (records().some(item=>item.name===label)) throw Error('同名片段已存在，请另取一个名字。');
        const text=lines.slice(scope.open.index,scope.end.index+1).join('\n');
        if (scope.end.index-scope.open.index>3000 || text.length>160000)
          throw Error('片段过大，请选择更小的区块。');
        doc.defaultView.localStorage.setItem(key,JSON.stringify([...records(),
          {name:label,text,key:scope.key,parentPath:scope.parent.path}]));
        refresh();files.value=label;refresh();note('已保存本机片段。');
      } catch(error) {note(error.message,true);}
    });
    const insert=button('暂存应用片段',()=>void run(async()=>{
      if (rawDirty) throw Error('请先暂存原文改动。');
      const item=records().find(row=>row.name===files.value);
      if (!item) throw Error('请选择片段。');
      const node=index?.sections.find(section=>section.id===target.value);
      await stage(stageCp2kSnippet({...current,documents:currentFiles},node,item,{replace:replace.box.checked}));
      tabs.reveal(review);
    }),'primary');
    const remove=button('删除保存的片段',()=>{
      try {
        const label=files.value;
        if (!label || !doc.defaultView.confirm('删除本机片段「'+label+'」？')) return;
        doc.defaultView.localStorage.setItem(key,JSON.stringify(records().filter(item=>item.name!==label)));
        refresh();
      } catch(error) {note(error.message,true);}
    });
    const saveRow=el('div','','cp2k-project-field-row');
    saveRow.append(field('片段名',name),keep,field('已保存片段',files),remove);
    const useRow=el('div','','cp2k-project-field-row');useRow.append(field('写入目标父区块',target),replace.field,insert);
    library.append(el('p','在原文页选择完整的 SCF、PRINT、恒温器或 KIND 区块，保存后可在其他 CP2K 项目应用。','cp2k-builder-subtle'),
      saveRow,contents,useRow);
    files.addEventListener('change',refresh);
    return {name,refresh};
  }
  function mountTemplates() {
    const storage=doc.defaultView.localStorage, name=input({maxLength:80}), list=el('select');
    const keep=button('保存当前项目为本机模板',()=>void run(async()=>{
      if (rawDirty || !index) throw Error('请先暂存原文并修正输入。');
      await saveCp2kTemplate(storage,name.value,current,currentFiles,read);
      note('已保存本机 CP2K 模板。');
    }));
    const remove=button('删除本机项目模板',()=>{
      if (!list.value || !doc.defaultView.confirm('删除本机项目模板「'+list.value+'」？')) return;
      try {removeCp2kTemplate(storage,list.value);refresh();}
      catch (error) {note(error.message,true);}
    });
    const area=el('details','','cp2k-builder-block'), controls=el('div','','cp2k-project-field-row');
    controls.append(field('项目模板名',name),keep,field('已保存的项目模板',list),remove);
    area.append(el('summary','整套项目模板'),
      el('p','模板保存在本机。可从工作台复用主输入、包含文件和可读的相对路径结构文件。','cp2k-builder-subtle'),controls);
    library.prepend(area);
    function refresh() {
      if (area.open || !list.options.length) {
        let entries=[];
        try {entries=cp2kTemplates(storage);} catch (error) {note(error.message,true);}
        choose(list,[['','选择一个项目模板'],...entries.map(row=>[row.name,row.name])]);
      }
      keep.disabled=busy || rawDirty || !index;
      remove.disabled=busy || !list.value;
    }
    area.addEventListener('toggle',refresh);
    list.addEventListener('change',()=>{remove.disabled=busy || !list.value;});
    return refresh;
  }
  function renderReview() {
    const diff=cp2kProjectChanges(original,currentFiles);
    const alerts=cp2kFileAlerts(index);
    reviewPaths.hidden=!alerts.length;
    fileChecks.replaceChildren();
    if (alerts.length) {
      const literal=alerts.some(a=>a.mode==='literal');
      fileChecks.append(el('strong','核对文件名'),el('p',literal ?
        '坐标和波函数路径请去掉外层引号。文件名后的注释请另起一行，以免找不到文件或退回原子初猜。' :
        '晶胞文件名后的注释请另起一行，以免找不到文件。'));
      const jump=el('div','','cp2k-project-actions');
      for (const {row} of alerts.slice(0,12)) {
        const link=button(row.name+':'+(row.index+1)+' · '+row.key,()=>jumpToDiagnostic(current,row.name,row.index),'small');
        link.dataset.rdtVerbatim='';
        jump.append(link);
      }
      if (alerts.length>12) jump.append(el('span','+ '+(alerts.length-12)));
      fileChecks.append(jump);
    }
    if (check) {
      const label=diff.length ? diff.length+' 份文件待保存 · '+diff.slice(0,5).map(change=>change.name).join('、') : '当前草稿无暂存改动。';
      checkSummary.replaceChildren(el('span',label,'cp2k-builder-subtle'),button('查看草稿差异',()=>tabs.reveal(review)));
      if (!outstandingChecks) for (const holder of diagnostics.children) holder.replaceChildren();
    }
    changes.replaceChildren(...diff.map(change=>{
      const {name,line}=change;
      const details=el('details','','cp2k-builder-block');details.open=diff.length<4;
      const label=name+(original.has(name) ? ' · 第 '+line+' 行起' : ' · 新文件');
      const hunks=cp2kChangeHunks(change);
      const body=el('pre','','cp2k-check-result cp2k-project-diff');
      for (const {line,nextLine,old,next} of hunks.slice(0,30)) {
        body.append(el('span','旧 '+line+'  →  新 '+nextLine,'cp2k-project-diff-location'));
        for (const text of old.slice(0,50)) body.append(el('span','− '+text,'cp2k-project-diff-remove'));
        if (old.length>50) body.append(el('span','− … 另 '+(old.length-50)+' 行','cp2k-project-diff-remove'));
        for (const text of next.slice(0,50)) body.append(el('span','+ '+text,'cp2k-project-diff-add'));
        if (next.length>50) body.append(el('span','+ … 另 '+(next.length-50)+' 行','cp2k-project-diff-add'));
      }
      if (hunks.length>30) body.append(el('span','… 另 '+(hunks.length-30)+' 处，完整内容见原文。'));
      details.append(el('summary',label),body);
      return details;
    }));
    if (!diff.length) changes.append(el('p','尚无暂存改动。','cp2k-builder-subtle'));
    checklist.replaceChildren();
    if (geometryReport) {
      const {mapping,oldCount,atomCount,comparesAtoms,hasGeometry}=geometryReport;
      const changed=mapping.map((next,i)=>next===i+1 ? '' : (i+1)+' → '+(next || '移除')).filter(Boolean);
      const summary=comparesAtoms ? '原子数 '+oldCount+' → '+atomCount+(mapping.length ? ' · '+(changed.length ?
        changed.slice(0,40).join('、')+(changed.length>40 ? ' … 共 '+changed.length+' 处' : '') : '原有编号一致') : '') :
        hasGeometry ? '当前结构 '+atomCount+' 个原子 · 晶胞向量已暂存' : '项目名已暂存';
      checklist.append(el('p',summary,'cp2k-builder-subtle'));
      if (changed.length>40) {
        const full=el('details','','cp2k-builder-block');
        full.append(el('summary','查看完整编号映射'),el('pre',changed.join('\n'),'cp2k-check-result'));
        checklist.append(full);
      }
    }
    if (notices.length) {
      const list=el('ul');
      list.append(...notices.map(item=>el('li',item)));
      checklist.append(list);
    }
    acknowledgment.field.hidden=!notices.length;
    updateButtons();
  }

  function mountGeometry() {
    const system=el('select');
    const coordinates=checkbox('坐标与原子种类',true), cell=checkbox('晶胞向量'), fixed=checkbox('同步工作台固定轴');
    const confirmed=checkbox('我已核对输入和工作台结构的原子顺序');
    const replaceTemplate=checkbox('换入不同结构并重新生成固定编号');
    const projectName=input({maxLength:64});
    const top=el('div','','cp2k-project-field-row');
    const switches=el('div','','cp2k-project-actions');
    switches.append(coordinates.field,cell.field,fixed.field);
    top.append(field('目标 SUBSYS',system),switches);
    const kindRows=[],fixedRows=[],collectiveRows=[];
    const group=el('select'), action=el('select'), axes=el('select');
    choose(group,[['','选择原子组'],...teamGroups.map((row,i)=>[String(i),row.name+' · '+row.indices.length+' 个原子'])]);
    choose(action,[['fixed','固定轴'],['kind','分配新 KIND'],['DISTANCE','距离约束'],['ANGLE','键角约束'],['TORSION','二面角约束']]);
    choose(axes,['XYZ','X','Y','Z','XY','XZ','YZ'].map(axis=>[axis,axis]));
    const baseKind=el('select'), kindName=input({placeholder:'例如 Fe_surface',maxLength:40});
    const magnetization=input({type:'number',step:'any'}), u=input({type:'number',step:'any'}), orbital=el('select');
    choose(orbital,[['2','d · 2'],['3','f · 3'],['1','p · 1'],['0','s · 0']]);
    const measureAtoms=input({placeholder:'例如 3 5 8'});
    const measureTarget=input({type:'number',step:'any'}), spring=input({type:'number',min:0,step:'any'});
    const canvas=el('canvas','','cp2k-builder-canvas');
    canvas.setAttribute('aria-label','当前结构和所选原子组的三维预览');
    canvas.tabIndex=0;
    const viewport=mountViewport(canvas,{onPick:i=>{
      if (i<0 || !colvarTypes[action.value]) return;
      const selected=readIndices();
      const at=selected.indexOf(i);
      if (at>=0) selected.splice(at,1);
      else if (selected.length<colvarTypes[action.value]) selected.push(i);
      measureAtoms.value=selected.map(index=>index+1).join(' ');
      measureValue();preview();
    }});
    function preview() {
      const row=group.value==='' ? undefined : teamGroups[+group.value];
      const atoms=colvarTypes[action.value] ? readIndices().filter(i=>structure.frame.atoms[i]) : row?.indices ?? [];
      const picked=atoms.at(-1) ?? -1;
      viewport.update(structure.frame,picked,[],{renderMode:'atoms',projection:'orthographic',overlays:true,selectionHighlight:new Set(atoms)});
    }
    const left=el('div','','cp2k-project-field-row');left.append(field('工作台原子组',group),field('应用方式',action));
    const fixedFields=el('div','','cp2k-project-field-row');fixedFields.append(field('固定的晶格轴',axes));
    const kindFields=el('div','','cp2k-project-field-row');kindFields.append(field('新种类名称',kindName),field('从已有 KIND 继承',baseKind),
      field('初始磁化（可选）',magnetization),field('U−J（eV，可选）',u),field('轨道 L',orbital));
    const measureFields=el('div','','cp2k-project-field-row');measureFields.append(
      field('原子编号（按选取顺序）',measureAtoms),field('目标值（Å 或 °）',measureTarget),field('谐和常数 K（可选）',spring));
    const groupPanel=el('details','','cp2k-builder-block');
    groupPanel.open=teamGroups.length>0;
    const groupList=el('div','','cp2k-project-group-list');
    const groupNote=el('p',teamGroups.length ? '为选中的原子组添加固定、KIND 或几何约束。' :
      '可先在结构图或原子表选择原子，再打开此项目。几何约束也可直接填写编号。','cp2k-builder-subtle');
    const add=button('加入本次结构改动',()=>{
      try {
        const picked=group.value==='' ? undefined : teamGroups[+group.value];
        if (action.value==='kind' || action.value==='fixed') {
          if (!picked?.indices.length || picked.missing) throw Error('请选择在当前帧完整匹配的原子组。');
          const row={indices:picked.indices.slice(),title:picked.name};
          if (action.value==='kind') {
            if (!baseKind.value || !kindName.value.trim()) throw Error('请填写新 KIND 名称并选择继承设置。');
            kindRows.push({...row,kind:kindName.value.trim(),baseKind:baseKind.value,magnetization:magnetization.value,
              u:u.value,orbital:orbital.value});coordinates.box.checked=true;
          } else fixedRows.push({...row,axes:axes.value});
        } else {
          const indices=readIndices();
          cp2kMeasure(structure.frame,action.value,indices);
          if (measureTarget.value==='') throw Error('请填写目标值。');
          collectiveRows.push({type:action.value,indices,target:measureTarget.value,spring:spring.value,title:action.value});
          coordinates.box.checked=true;
        }
        showGroups();note('原子组改动已加入。');
      } catch(error) {note(error.message,true);}
    });
    groupPanel.append(el('summary','原子组、原子种类与约束'),groupNote,left,fixedFields,kindFields,measureFields,add,groupList);
    const apply=button('预览并暂存结构改动',()=>void run(async()=>{
      if (rawDirty) throw Error('请先暂存原文改动。');
      const target=index?.systems.find(node=>node.id===system.value);
      if (!target) throw Error('请先选择目标 SUBSYS。');
      const report=await stageCp2kGeometry({project:{...current,documents:currentFiles},index,system:target,frame:structure.frame,
        baseline:structure.baseline,read,groups:kindRows,fixedGroups:fixedRows,collective:collectiveRows,
        options:{coordinates:coordinates.box.checked,cell:cell.box.checked,fixed:fixed.box.checked,confirmed:confirmed.box.checked,
          projectName:projectName.value,replaceTemplate:Boolean(template && replaceTemplate.box.checked),
          precision:structure.precision,constraintBasis:structure.constraintBasis}});
      await stage(report.files,{stageNotices:[...new Set([...notices,...report.warnings])],report});
      kindRows.length=fixedRows.length=collectiveRows.length=0;showGroups();
      tabs.reveal(review);
    }),'primary');
    const setup=el('div','','cp2k-project-sync-controls');
    setup.append(top,field('新的 PROJECT 名称（可选）',projectName),confirmed.field,
      ...(template ? [replaceTemplate.field] : []),groupPanel,el('div','','cp2k-project-actions'));setup.lastChild.append(apply);
    const viewer=el('aside','','cp2k-project-sync-preview');
    viewer.append(canvas,el('p','拖动旋转。定义几何约束时，可按顺序点选原子。','cp2k-builder-subtle'));
    const syncLayout=el('div','','cp2k-project-sync-layout');syncLayout.append(setup,viewer);
    geometry.append(el('p','结构来源 · '+structure.label+' · '+structure.frame.atoms.length+' 个原子','cp2k-builder-subtle'),syncLayout);
    function readIndices() {
      return measureAtoms.value.trim().split(/[\s,，]+/).filter(Boolean).map(item=>Number(item)-1);
    }
    function refreshChoice() {
      const measure=Boolean(colvarTypes[action.value]);
      fixedFields.hidden=action.value!=='fixed';kindFields.hidden=action.value!=='kind';measureFields.hidden=!measure;
      if (measure) {
        const row=group.value==='' ? undefined : teamGroups[+group.value];
        measureAtoms.value=row?.indices.length===colvarTypes[action.value] ? row.indices.map(i=>i+1).join(' ') : '';
        measureValue();
      }
      preview();
    }
    function measureValue() {
      try {measureTarget.value=decimalFormatter(7)(cp2kMeasure(structure.frame,action.value,readIndices()));}
      catch {measureTarget.value='';}
    }
    function showGroups() {
      groupList.replaceChildren(...[kindRows,fixedRows,collectiveRows].flatMap(rows=>rows.map((row,i)=>{
        const line=el('div','','cp2k-project-group-row');
        line.append(el('span',row.title+' · '+(row.kind ? row.kind : row.axes ? '固定 '+row.axes : row.indices.map(j=>j+1).join('–'))),
          button('移除',()=>{rows.splice(i,1);showGroups();}));
        return line;
      })));
    }
    function refreshKinds() {
      const node=index?.systems.find(section=>section.id===system.value);
      choose(baseKind,[['','选择 KIND'],...(node?.children.filter(child=>child.key==='KIND')
        .map(child=>[child.args[0],child.args[0]]) ?? [])]);
    }
    system.addEventListener('change',refreshKinds);
    action.addEventListener('change',refreshChoice);group.addEventListener('change',refreshChoice);
    measureAtoms.addEventListener('change',()=>{measureValue();preview();});refreshChoice();
    viewport.fit();
    return {
      refresh() {
        choose(system,(index?.systems ?? []).map(node=>[node.id,cp2kSectionCaption(node)]));
        refreshKinds();
      },
      set disabled(value) {apply.disabled=value;},
      dispose:()=>viewport.dispose()
    };
  }

  search.addEventListener('input',()=>{keywordName=undefined;renderParameters();});
  target.addEventListener('change',renderOccurrences);
  occurrence.addEventListener('change',fillParameter);
  suggestion.addEventListener('change',()=>{if (suggestion.value) value.value=suggestion.value;});
  value.addEventListener('keydown',event=>{if (event.key==='Enter') {event.preventDefault();void writeKeyword();}});
  rawFile.addEventListener('change',()=>updateScopes());
  rawScope.addEventListener('change',()=>showSource());
  rawText.addEventListener('input',()=>{rawDirty=true;updateButtons();});
  dialog.addEventListener('close',()=>{disposed=true;generation++;syncing?.dispose();dialog.remove();},{once:true});
  try {index=indexCp2kProject(current);} catch(error) {current.error=error.message;}
  dialog.showModal();renderAll();
  if (!index) tabs.reveal(raw);
  else if (structure) tabs.reveal(geometry);
  void loadSchema().then(data=>{if (!disposed) {schema=data;renderParameters();}}).catch(error=>{if (!disposed) note(error.message,true);});
  return ()=>{if (dialog.open) dialog.close();};
}
