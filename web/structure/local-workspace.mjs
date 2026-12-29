import {pairingReview,pairMode} from './local-pairing.mjs';
import {showHandoffAudit} from './handoff-audit-view.mjs';
import {showRunReceiptAudit,showCaseBatch} from './wb11-result-flow-view.mjs';
import {calculationInputFeatures,featureEntryId} from '../interface/feature-catalog.mjs';

const labels={package:'打开可复现图包',volume:'三维场与差分电荷密度',structure:'结构工作台',input:'CP2K 结构',project:'编辑 CP2K 输入',vasp:'VASP 计算分析',
    spectra:'材料分析',phonon:'声子与动力学稳定性',electronic:'VASP 电子结构',cp2k:'CP2K 计算分析',lammps:'LAMMPS 计算分析',preview:'文本预览',detect:'识别日志',table:'科研绘图'};

export function detectLocalLog(text) {
    if (/^\s*(?:LAMMPS\s*\(|Step\s+(?:Time|Temp|PotEng|TotEng|Press)|thermo_style\s+|Loop time of )/im.test(text)) return 'lammps';
    if (/^\s*(?:CP2K\||GLOBAL\||MD\||ENERGY\|\s+Total FORCE_EVAL|\*+\s+PROGRAM STARTED AT)/im.test(text)) return 'cp2k';
    if (/^\s*(?:vasp\.\d|FREE ENERGIE OF THE ION-ELECTRON SYSTEM|POSITION\s+TOTAL-FORCE)/im.test(text)) return 'vasp';
    return 'preview';
}

function classify(name,api) {
    if(api.saveChart && /\.mathpc\.zip$/i.test(name))return 'package';
    if (api.spectraFamily?.(name)) return 'spectra';
    if (api.cp2kExtraKind(name)==='volume') return 'volume';
    if (/^log\.lammps(?:[._-]|$)/i.test(name)) return 'lammps';
    if (api.isVaspOutput(name)) return 'vasp';
    if (api.electronicSource(name)) return 'electronic';
    if (api.phononSource?.(name)) return 'phonon';
    if (api.isCp2kInput(name)) return 'input';
    if (api.structureFormat(name)) return 'structure';
    if (api.cp2kExtraKind(name) || /^scan\.json$/i.test(name) || /\.(ener|cell|stress|frc|hills|colvar)$/i.test(name)) return 'cp2k';
    return 'detect';
}

function node(tag,text,cls) {
    const el=document.createElement(tag);
    if (text!=null) el.textContent=text;
    if (cls) el.className=cls;
    return el;
}
function button(text,fn,cls='small',icon) {
    const el=node('button',text,cls);
    el.type='button';el.onclick=fn;
    if(icon)el.dataset.glyph=icon;
    return el;
}
function raw(tag,text,cls) {
    const el=node(tag,text,cls);el.dataset.rdtVerbatim='';return el;
}
const localText=(zh,en)=>(window.rdtLocale?.language||document.documentElement.lang||'').startsWith('en')?en:zh;

// Keep the failed structure and its retry controls behind the same bounded,
// read-only text dialog as the local file list. Never route it to remote read.
export async function previewLocalStructure({container,server,path,rpc,signal,active}) {
    if (!server.startsWith('local:') || signal.aborted || !active()) return;
    const read=(position,offset)=>rpc('localPreview',{server,path,position,offset},signal);
    try {
        const first=await read('start',0);
        if (!signal.aborted && active() && container.isConnected)
            preview(container,path.split('/').at(-1),first,read,localText);
    } catch (error) {
        if (!signal.aborted && active()) throw error;
    }
}
function preview(container,name,value,read,t) {
    const dialog=node('dialog',null,'local-preview local-log'),bar=node('header',null,'row between');
    dialog.dataset.rdtVerbatim='';dialog.setAttribute('aria-label',name);
    bar.append(raw('strong',name),button(t('关闭','Close'),()=>dialog.close(),'small','close'));
    const controls=node('div',null,'row'),meta=node('p','','muted'),status=node('p');
    const content=raw('pre',value.text),search=node('input'),searchBar=node('div',null,'row');
    const feedback=node('span','','muted'),results=()=>{feedback.textContent='';hit=0;};
    let busy=false,hit=0;
    meta.dataset.log='range';status.dataset.log='status';status.setAttribute('role','status');
    feedback.setAttribute('role','status');content.tabIndex=0;
    function control(action,zh,en){
        const b=button(t(zh,en),()=>go(action),'small plain');
        b.dataset.log=action;controls.append(b);return b;
    }
    const start=control('start','开头','Start'),previous=control('previous','前一段','Previous');
    const next=control('next','后一段','Next');control('end','末尾','End');control('refresh','刷新此段','Refresh segment');
    function update(){
        const {offset,length,size,pageOffset,hasNext}=value;
        meta.textContent=t('只读 · 字节 ','Read-only · bytes ')+(length?(offset+1).toLocaleString()+'–'+(offset+length).toLocaleString():'0')+
            ' / '+size.toLocaleString()+(value.truncated?t(' · 分段预览，每次最多 256 KiB',' · Segmented preview, up to 256 KiB'):'')+
            (value.partial?t(' · 等待末尾字符写完',' · Incomplete final character'):'');
        start.disabled=previous.disabled=!pageOffset;next.disabled=!hasNext;
        status.hidden=!status.textContent;
    }
    async function go(action){
        if(busy)return;
        busy=controls.inert=searchBar.inert=true;
        const position=['start','end'].includes(action)?action:'offset';
        const offset=action==='previous'?value.previousOffset:action==='next'?value.nextOffset:value.pageOffset;
        try{
            const result=await read(position,offset);
            if(!dialog.open||!dialog.isConnected)return;
            const replaced=result.fileId!==value.fileId;
            status.textContent=replaced?t('文件已替换。显示重新读取的片段。','File replaced. Showing a fresh segment.'):
                result.size<value.size?t('文件已截断。显示重新读取的片段。','File truncated. Showing a fresh segment.'):
                result.size===value.size&&(result.mtime!==value.mtime||result.offset===value.offset&&result.text!==value.text)?
                    t('文件可能已重写。显示重新读取的片段。','File may have changed. Showing a fresh segment.'):'';
            value=result;content.textContent=value.text;results();
            content.scrollTop=action==='end'?content.scrollHeight:0;content.scrollLeft=0;
        }catch(e){
            if(!dialog.open||!dialog.isConnected)return;
            status.textContent=t('读取失败。以下仍为上次片段：','Read failed. Still showing the previous segment: ')+
                (window.rdtLocale?.text?.(e.message)||e.message);
        }finally{
            busy=controls.inert=searchBar.inert=false;update();
        }
    }
    search.type='search';search.maxLength=512;search.placeholder=t('仅查找当前片段','Search this segment only');
    search.setAttribute('aria-label',search.placeholder);
    function find(){
        if(busy)return;
        const source=value.text,q=search.value;
        if(!q)return;
        const pattern=new RegExp(q.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&'),'giu');
        pattern.lastIndex=hit;
        let match=pattern.exec(source);
        const wrap=!match&&hit>0;
        if(wrap)match=pattern.exec(source);
        if(!match){feedback.textContent=t('本段未找到','No match in this segment');return;}
        hit=match.index+match[0].length;
        const mark=node('mark',match[0]);
        content.replaceChildren(source.slice(0,match.index),mark,source.slice(hit));
        mark.scrollIntoView({block:'center',inline:'center'});
        feedback.textContent=(wrap?t('已回到本段开头 · ','Wrapped · '):'')+t('本段字符位置 ','Position in segment ')+(match.index+1);
    }
    search.oninput=()=>{results();if(content.querySelector('mark'))content.textContent=value.text;};
    search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();find();}};
    const findNext=button(t('查找下一个','Find next'),find,'small');findNext.dataset.log='find';
    dialog.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();e.stopPropagation();search.focus();search.select();}};
    searchBar.append(search,findNext,feedback);
    dialog.append(bar,controls,meta,status,content,searchBar);update();
    dialog.onclose=()=>dialog.remove();
    container.append(dialog);dialog.showModal();
}

export function mountLocalWorkspace(container,api) {
    const {state,pick,rpc}=api;
    const root=node('section',null,'local-space');
    const tools=node('div',null,'local-toolbar');
    const files=button('选择本地文件',()=>choose('files'),'primary','fileAdd');
    files.id='localFiles';
    const folder=button('选择算例目录',()=>choose('folder'),'','folderOpen');
    folder.id='localFolder';
    // A failed first visit displays its own path. Keep the last successful
    // folder and filters in state until a new listing actually arrives.
    let displayedFolder=state.folder;
    const refresh=button('刷新',()=>load(displayedFolder),'plain','refresh');
    const clear=button('关闭工作区',()=>choose('close'),'plain','close');
    const t=localText;
    const fileActions=node('div',null,'local-file-actions');
    fileActions.setAttribute('role','group');
    fileActions.setAttribute('aria-label','打开与管理');
    const helper=node('p','仅在本机读取，原文件保持不变。','muted local-help');
    helper.dataset.glyph='shield';
    folder.title='选择目录可同时读取配套文件。只在本机打开，原文件保持不变。';
    fileActions.append(files,folder,helper,refresh,clear);

    // The card and its dialog share one command definition. Keep menu buttons
    // mounted so a shortcut can resolve the exact current workspace and action.
    const groups=node('div',null,'local-tool-groups local-intro');
    groups.setAttribute('role','group');
    groups.setAttribute('aria-label','本地工具');
    function tool(id,action,label,icon,hint,needsPicker=false,bilingual=null) {
        return action && {id,action,label,icon,hint,needsPicker,bilingual};
    }
    function picker(id,mode,intent,label,icon,hint) {
        return tool(id,()=>choose(mode,intent),label,icon,hint,true);
    }
    function glyph(name) {
        const icon=node('i');icon.dataset.glyph=name;icon.setAttribute('aria-hidden','true');return icon;
    }
    function task(kind,icon,artKey,title,format,description,main,more,tip='全部工具') {
        const group=node('section',null,'local-tool-group');
        group.dataset.task=kind;
        group.setAttribute('role','group');
        group.setAttribute('aria-label',title);
        const prefix='local'+kind[0].toUpperCase()+kind.slice(1);
        const hub=node('dialog',null,'local-hub');
        hub.id=prefix+'Hub';
        const launch=button('',()=>{
            if(busy || !root.isConnected || hub.open)return;
            hub.showModal();
            hub.querySelector('.local-hub-action:enabled')?.focus({preventScroll:true});
        },'local-launch');
        launch.id=prefix+'Tools';
        launch.dataset.action=icon;
        launch.setAttribute('aria-haspopup','dialog');
        launch.setAttribute('aria-controls',hub.id);
        const heading=node('strong',title);
        heading.id='local-title-'+kind;
        const hint=node('span',Array.isArray(description)?localText(...description):description,'local-task-hint');
        if(Array.isArray(description)){
            hint.dataset.rdtVerbatim='';
            const localize=()=>{if(root.isConnected)hint.textContent=localText(...description);};
            root.addEventListener('wb11-locale',localize);
        }
        hint.id='local-hint-'+kind;
        const guide=node('span',null,'local-task-info');
        guide.append(heading,raw('small',format));
        const art=window.rdtDesk?.illustration?.(artKey);
        if(art)guide.insertAdjacentHTML('beforeend',art);
        launch.setAttribute('aria-labelledby',heading.id);
        launch.setAttribute('aria-describedby',hint.id);
        launch.title=tip;
        launch.append(glyph(icon),guide,hint,glyph('right'));
        const header=node('header'),name=node('strong',title);
        name.id=hub.id+'Title';
        hub.setAttribute('aria-labelledby',name.id);
        header.append(glyph(icon),name,button('取消',()=>hub.close(),'plain small','close'));
        hub.append(header);
        if(kind==='results')hub.append(node('p','从计算输出查看能量、力和温度等随步数或时间的变化。','muted'));
        const row=node('div',null,'local-tool-actions');
        function addCommand(spec,direct) {
            if(!spec)return;
            const {id,action,label,icon,hint,needsPicker,bilingual}=spec;
            const run=()=>{
                if(busy || !root.isConnected || group.inert || groups.inert)return;
                if(hub.open)hub.close();
                return action();
            };
            const disabled=needsPicker && !pick;
            const info=disabled?'选择本地文件或目录需要桌面程序。':hint;
            if(direct) {
                const generator=id.startsWith('localGenerate');
                const shortcut=button(generator ? id.slice('localGenerate'.length).toUpperCase() : label,run,'small',generator ? null : icon);
                if(generator)shortcut.setAttribute('aria-label',label);
                shortcut.title=info;
                if(bilingual && !generator){
                    shortcut.dataset.rdtVerbatim='';
                    const localize=()=>{
                        if(!root.isConnected)return;
                        shortcut.textContent=t(label,bilingual[0]);
                        shortcut.title=disabled?t(info,'Choose local files or folders in the desktop app.'):t(hint,bilingual[1]);
                    };
                    localize();root.addEventListener('wb11-locale',localize);
                }
                shortcut.dataset.localDirect=id;shortcut.disabled=disabled;
                row.append(shortcut);
            }
            const entry=button('',run,'local-hub-action');
            entry.id=id;entry.disabled=disabled;
            if(id==='localOpenOutput' || id.startsWith('localGenerate'))entry.title=info;
            const text=node('span'),title=node('strong',label),detail=node('small',info);
            title.id=id+'Title';detail.id=id+'Hint';
            entry.setAttribute('aria-labelledby',title.id);
            entry.setAttribute('aria-describedby',detail.id);
            if(bilingual){
                title.dataset.rdtVerbatim=detail.dataset.rdtVerbatim='';
                const localize=()=>{
                    title.textContent=t(label,bilingual[0]);
                    detail.textContent=disabled?t(info,'Choose local files or folders in the desktop app.'):t(hint,bilingual[1]);
                };
                localize();root.addEventListener('wb11-locale',localize);
            }
            text.append(title,detail);
            entry.append(glyph(icon),text,glyph('right'));
            hub.append(entry);
        }
        for(const spec of main)addCommand(spec,true);
        for(const spec of more)addCommand(spec,false);
        if(kind==='structure' && window.rdtReading){
            const moreInfo=window.rdtReading.details('视角与通用势',['视角与通用势','Views and potentials'],[
                {label:['定向观察','View direction'],text:[
                    '结构 X 是坐标轴，晶胞 a 是第一条晶格矢量，屏幕 X 始终向右。指定观察侧和朝上投影后，可再调整画面转角。快捷按钮按屏幕方向转动。',
                    'Structure X is a Cartesian axis. Cell a is the first lattice vector. Screen X always points right. Set a viewing side, projected up direction and roll. Quick controls turn relative to the screen.']},
                {label:['通用势计算','ML potentials'],tone:'value',text:[
                    '先进入工作台再选结构。用「多势对比」分别运行相同任务。打开 .mhresult、对比 ZIP 和结果目录无需下载模型。',
                    'Choose structures inside the workbench. Use Compare models to run a task independently with each model. Open a .mhresult, comparison ZIP or folder without downloading models.']}
            ]);
            hub.append(moreInfo);
        }
        group.append(launch,row,hub);
        groups.append(group);
    }
    task('structure','cube','files','结构与轨迹','POSCAR · CIF · XYZ · XDATCAR',
        ['新建或编辑结构，选取轨迹帧做通用势计算。','Build a structure or run a potential on a trajectory frame.'],[
            tool('localNewStructure',api.newStructure,'新建结构','cube',typeof window.rdtNative?.codRequest==='function'
                ? '从空白晶胞、模板或 COD 条目开始，预览后送入工作台。':'从空白晶胞或模板开始，预览后送入工作台。'),
            picker('localOpenStructureFiles','files','structure','打开结构','fileAdd','单选结构或轨迹可直接打开，多选后从文件列表中选择。'),
            api.openPotential && tool('localPotentialWorkbench',()=>api.openPotential('home'),'通用势计算工作台','pulse',
                '可扩胞、配对速度，也可比较 2–16 个模型在同一任务和初态下的结果。',false,
                ['Open the ML potential workbench','Build a supercell, attach velocities or compare 2–16 models on the same task and initial state.'])
        ],[
            tool('localTrajectoryStitch',api.stitch,'多段轨迹拼接','layers','预览分段轨迹的接缝，再合并导出。'),
            tool('localVaspNeb',api.neb,'VASP NEB 初始路径','compare','从初态和末态结构生成中间构型。')
        ]);
    function wb11ReceiptAudit(){
        showRunReceiptAudit(root,{pick,rpc,join:api.join,
            onPick:room=>{
                state.room=room;state.folder='/';state.filter='all';state.query='';state.choices.clear();
            },onClose:()=>{if(root.isConnected)void start();},
            open:(kind,room,path)=>launch(room,path,kind)});
    }
    task('results','pulse','folder','计算结果','VASP · CP2K · LAMMPS',
        '查看输出、对比算例或计算热修正。',[
            picker('localOpenOutput','files','results','打开输出','fileAdd',
                '打开 VASP、CP2K 或 LAMMPS 输出，查看结果并定位原文。用 CP2K 原生 HILLS 估算自由能。未识别的日志可先预览。'),
            api.openPotential && tool('localPotentialResults',()=>api.openPotential('results'),'通用势结果','fileAdd',
                '打开 .mhresult 或完整对比包，按阶段看动力学数据，按温压看性质曲线。无需下载模型。',false,
                ['Open a .mhresult or a full comparison to inspect MD stages and thermal curves. No model download required.']),
            api.summary && picker('localCompareCases','folder','summary','多算例汇总','compare','选择包含多个算例的目录，对照各算例的计算结果。')
        ],[
            api.openOutputAudit && tool('localOutputAudit',api.openOutputAudit,'输出核查','pulse','核对同帧力、应力和电子迭代，也可查看电荷、BSSE 或分层热图。',false,
                ['Output checks','Compare forces and stress, trace SCF iterations or inspect charges, BSSE and layer heatmaps.']),
            tool('localWb11ResultAudit',wb11ReceiptAudit,'从输入核对结果','shield','选运行清单与本地结果，按已识别格式核对，不猜同源。',true,
                ['Check results against input','Choose a receipt and local outputs. Verify format without assuming common provenance.']),
            tool('localWb11CaseBatch',()=>void showCaseBatch(root),'跨目录批量对照结果','compare','逐个添加本地目录，对照已知设置、单位和报告量。',false,
                ['Compare output across directories','Add folders one by one. Compare known settings, units and reported measurements.']),
            tool('localVaspThermal',api.thermal,'VASP 热修正','pulse','从振动频率计算零点能和热修正。'),
            tool('localMultiwfn',api.multiwfnExamples,'Multiwfn 示例','pulse','离线查看电荷、键级、拓扑和弱相互作用示例。')
        ],'查看 VASP、CP2K、LAMMPS 输出和通用势结果，核对动力学阶段、温压曲线与 HILLS 自由能。');
    const inputMenu=[
        ['Cp2k','生成 CP2K 输入','可先导出 INP。单点可选原子受力，PDOS 可选语法版本，导入后可恢复默认输出名。'],
        ['Vasp','生成 VASP 输入','静态计算可选自洽或态密度。添加结构后可设能带，按版本核对续算文件。'],
        ['Lammps','生成 LAMMPS 输入','核对单位和积分方式。添加结构后可编排多段，切换模块保留阶段草稿。']
    ].map(([engine,label,hint])=>tool('localGenerate'+engine,()=>api.openInputs(engine.toLowerCase()),label,'fileCode',hint));
    task('inputs','fileCode','input','计算输入与算例','INP · INCAR · KPOINTS · in.workbench',
        ['先选任务，可稍后添加结构。','Choose a task first. Add a structure when ready.'],[
            ...inputMenu,
            picker('localEditInput','files','project','编辑 CP2K 输入','fileAdd','选择 CP2K 输入文件，核对参数和关联文件后另存。在「输入实验室」追踪变量、对照版本、预览修复或隔离试算。'),
            picker('localOpenCase','folder',null,'打开算例目录','folderOpen','在同一个工作区中读取所选目录及其配套文件。')
        ],[
            tool('localArtifactHandoff',api.artifactHandoff,'算例产物交接','folderOpen','核对来源与结构，将选定的产物另存为 ZIP。'),
            tool('localHandoffAudit',()=>showHandoffAudit(document),'验收交接 ZIP','shield','在本机核对交接包中的文件和校验值。')
        ],'直接打开 CP2K、VASP 或 LAMMPS 生成器。添加结构后可比较快照。也可编辑 CP2K 输入和核对算例。');
    if(api.saveChart)task('plots','chart','plot','科研绘图','DAT · CSV · TSV · .mathpc.zip',
        ['可粘贴数据表、撤销或重做。图例可单独起名，图外数据可按轴恢复显示，组图可「检查范围」。刻度报错可单轴调整。路径标签可切换为数字刻度。分析表自动选轴，支持数字列名、双 Y 轴、参考线和区间底色。「读点」可查坐标或测两点差值。「放大 X」查看局部。「拖选区间」选定 X 区间后，可在「区间统计」查看趋势、「峰位与半高宽」或「区间积分」。','Paste data tables, undo or redo. Edit legend labels separately. Fit clipped data by axis. In layouts, use Review limits. Fix tick errors per axis. Switch path labels to numbers. Analysis tables suggest X. Import numeric headers and add dual Y axes, reference lines or shaded bands. Read point shows coordinates and two-point deltas. Zoom X magnifies a region. Select X range opens Interval stats for trends, Peak position & FWHM or Integrate.'],[
            picker('localImportTable','files','table','导入数据表','chart','CP2K、VASP 分析 DAT 自动选轴，支持数字列名，宽表可搜索选列。MD 分块均值取分块中心，回扫可选「按行连接」。「读点」可复制坐标或「固定 A」测差值。「放大 X」只改横轴。「拖选区间」进入「区间统计」，可选「峰位与半高宽」或「区间积分」。'),
            picker('localOpenPlot','files','package','打开图包','folderOpen','打开 .mathpc.zip 继续编辑曲线、误差棒与样式，保留已记录的单位。组图提示截断时，点「检查范围」。')
        ],[
            tool('localPasteTable',api.pasteTable,'粘贴数据表','chart','从表格复制几列，粘贴后直接绘图。'),
            tool('localReactionFreeEnergy',api.reaction,'自定义反应自由能图','chart','输入反应态与各步自由能变化，绘制反应路径。')
        ]);

    const status=node('p','','local-status');
    status.setAttribute('role','status');
    status.hidden=true;
    const desk=node('section',null,'local-desk');
    tools.append(fileActions,status,groups);
    let discover;
    if(typeof window.rdtDesk?.openFeatureCatalog==='function'){
        discover=node('div',null,'local-tool-actions');
        for(const [id,view,label,icon,tip] of [
            ['localFeatureCatalog','filters','查看功能与使用条件','layers','按入口和当前条件查看功能，不会打开文件。'],
            ['localFeatureCompare','catalog-compare','功能并排对照','compare','在功能页对照用途、使用条件与入口，不会打开文件。'],
            ['localInputWorkflows','input-workflows','输入生成进阶功能','fileCode','查看新输入工作流、适用条件和真实入口，不读取文件。'],
            ['localFeatureViews','catalog-views','筛选视图','sliders','在功能页保存或应用筛选组合，不保存搜索词。']
        ]){
            const open=button(label,()=>window.rdtDesk.openFeatureCatalog(view),'plain small',icon);
            open.id=id;open.title=tip;discover.append(open);
        }
    }
    root.append(tools,...(discover?[discover]:[]),desk);
    container.append(root);
    let busy=false,request=0;
    function lock(value) {
        busy=value;
        files.disabled=folder.disabled=value||!pick;
        refresh.disabled=clear.disabled=value;
        desk.inert=value;
        groups.inert=value;
        desk.setAttribute('aria-busy',String(value));
    }
    lock(false);
    function report(text,error=false) {
        status.hidden=!text;status.textContent=text;status.classList.toggle('issue',error);
    }
    // Scope a shortcut to this chooser/listing. Never save it in localState or
    // infer it later from a filename, a previous tab or the search text.
    let clearHint=()=>{},relabelHint=()=>{};
    const hintLanguage=new AbortController();
    window.addEventListener('rdt-language-change',()=>{relabelHint();root.dispatchEvent(new Event('wb11-locale'));},{signal:hintLanguage.signal});
    const observeMount=new MutationObserver(()=>{
        if(!root.isConnected){hintLanguage.abort();observeMount.disconnect();}
    });
    observeMount.observe(container,{childList:true});
    function showHint(row) {
        const note=raw('p',null,'local-guide');
        note.setAttribute('role','status');note.dataset.localFeature=row.id;
        const title=raw('strong'),steps=document.createTextNode(''),guide=document.createTextNode('');
        const dismiss=button('',()=>clearHint(),'plain small','close');
        const create=calculationInputFeatures.some(engine=>engine.id===featureEntryId(row)) && api.newStructure ?
            button('',api.newStructure,'plain small','cube') : null;
        note.append(title,steps,guide,' ');
        if(create)note.append(create,' ');
        note.append(dismiss);
        relabelHint=()=>{
            title.textContent=t(...row.title)+' · ';
            steps.data=t(...row.steps);guide.data=row.guide?' '+t(...row.guide):'';
            dismiss.textContent=t('关闭提示','Dismiss');
            if(create)create.textContent=t('新建结构','New structure');
        };
        relabelHint();desk.before(note);
        clearHint=()=>{note.remove();clearHint=relabelHint=()=>{};};
        return note;
    }
    function start(intent) {
        const empty=!state.room;
        clear.hidden=refresh.hidden=empty;
        helper.hidden=!empty;
        groups.classList.toggle('local-intro',empty);
        desk.hidden=empty;
        if (!empty) return load(state.folder,intent);
        report('');
        desk.replaceChildren();
        if (!pick) report('请在桌面程序中选择本地文件。',true);
    }
    async function choose(kind,intent,initial=false) {
        if (busy || !pick) return;
        const trigger=root.contains(document.activeElement)?document.activeElement:null;
        clearHint();
        lock(true);
        let opened=false,failure;
        try {
            const next=await pick(kind);
            if (!root.isConnected || next?.cancelled || !next) return;
            if (next.error) throw Error(next.error);
            state.room=next.closed ? null : next;
            state.folder='/';state.filter='all';state.query='';state.choices.clear();opened=true;
        } catch (e) {failure=e.message;}
        finally {
            lock(false);
            if (root.isConnected && (opened || initial)) await start(opened ? intent : undefined);
            if (root.isConnected && failure) report(failure,true);
            // Disabling a picker or making its group inert can move keyboard
            // focus to the document. Do not steal focus from another dialog.
            if (root.isConnected && document.activeElement===document.body) {
                if (!opened) trigger?.focus({preventScroll:true});
                else if (kind==='close') files.focus({preventScroll:true});
            }
        }
    }
    async function load(dir,intent) {
        displayedFolder=dir;
        clearHint();
        const room=state.room, current=++request;
        report('正在读取本地目录…');lock(true);
        try {
            const result=await rpc('list',{server:room.server,path:dir});
            if (!root.isConnected || state.room!==room || request!==current) return;
            if (dir!==state.folder) {state.query='';state.filter='all';}
            state.folder=dir;
            const feature=intent && typeof intent==='object' ? intent : null;
            const structure=feature?.target==='structure'||feature?.target==='trajectory';
            const entry=featureEntryId(feature);
            const pendingFeature=entry==='cp2k-input' && feature.capability?.number>30 ? feature.id : entry;
            if(room.kind==='files') {
                for(const item of result.entries) {
                    if(item.dir || item.link)continue;
                    if((intent==='table'||feature?.id==='plots'||feature?.id==='panels') && /\.(?:dat|csv|tsv|txt)$/i.test(item.name))
                        state.choices.set(api.join(dir,item.name),'table');
                    if(intent==='project' && classify(item.name,api)==='input')
                        state.choices.set(api.join(dir,item.name),'project');
                }
            }
            report(result.truncated ? '目录过大，仅列出前 20000 项。' :
                result.skipped ? '已跳过链接、缺失或无法读取的文件。' : '');
            const hint=feature && showHint(feature);
            draw(room,result.entries,result.truncated,structure ? {hint,id:pendingFeature,feature} : null,result.unavailable||[]);
            // A partial listing can leave just one survivor of a multi-file choice.
            const complete=!result.truncated && !result.skipped && !result.unavailable?.length;
            if(complete && intent==='summary' && room.kind==='folder') {
                try { await api.summary(room.server,dir,result.entries,result.truncated); }
                catch(e) { if(root.isConnected && state.room===room && request===current)report(e.message,true); }
                return;
            }
            if(!complete || room.kind!=='files' || room.paired)return;
            if(intent==='structure'||structure){
                const row=result.entries.length===1?result.entries[0]:null;
                if(row&&!row.dir&&api.structureFormat(row.name)){
                    // Parsing may fail after the listing succeeded. Keep the file and its other open modes usable.
                    clearHint();
                    try {
                        const path=api.join(dir,row.name);
                        if(pendingFeature)await api.open('structure',room.server,path,pendingFeature);
                        else await api.open('structure',room.server,path);
                    }
                    catch(e) {
                        if(root.isConnected&&state.room===room&&request===current)
                            report((e?.message||t('结构未能打开。','Could not open the structure.'))+' '+t('可在下方重试，或改用「文本预览」检查文件。','Retry from the list or select Text preview to inspect the file.'),true);
                    }
                }else if(!result.entries.some(entry=>!entry.dir&&api.structureFormat(entry.name))){
                    report(result.entries.length?t('未识别到结构或轨迹。请检查文件名或选择「文本预览」。','No structure or trajectory recognized. Check the file name or select Text preview.'):
                        t('没有可用文件，请重新选择。','No files available. Choose files again.'),true);
                }
            }else if(['results','table','package','project'].includes(intent)||['cp2k-ldos-review','vasp-spin-output-check','vasp-strain-results','lammps-stage-audit','lammps-heat-audit'].includes(feature?.id)) {
                const mode=item=>{
                    if(item.dir || item.link)return null;
                    const kind=classify(item.name,api);
                    if(feature?.id==='cp2k-ldos-review')return /\.pdos$/i.test(item.name)&&kind==='cp2k'?'cp2k':null;
                    if(feature?.id==='vasp-spin-output-check')return kind==='electronic'?'electronic':null;
                    if(feature?.id==='vasp-strain-results')return kind==='vasp'?'vasp':null;
                    if(feature?.id==='lammps-stage-audit'||feature?.id==='lammps-heat-audit')return kind==='lammps'||kind==='detect'?kind:null;
                    if(intent==='results')
                        return ['vasp','cp2k','lammps','electronic','phonon','spectra','volume','detect'].includes(kind)?kind:null;
                    if(intent==='package')return kind==='package'?kind:null;
                    return state.choices.get(api.join(dir,item.name))===intent?intent:null;
                };
                const single=result.entries.length===1 && result.entries[0], kind=single && mode(single);
                if(kind) {
                    lock(false);
                    await launch(room,api.join(dir,single.name),kind,single.size);
                }else if(!result.entries.some(mode)){
                    report(t('没有匹配的文件。请检查文件类型，或从列表中指定打开方式。','No matching files. Check the file type or choose an opening mode in the list.'),true);
                }
            }
        } catch (e) {
            if (!root.isConnected || state.room!==room || request!==current) return;
            // Discard stale entries and their actions. Keep the failed path
            // navigable without silently switching the last successful folder.
            const recovery=node('div',null,'local-recovery');
            recovery.append(button('重试',()=>load(dir),'small','refresh'));
            desk.replaceChildren(folderHead(room,dir),recovery);
            report(e.message,true);
        } finally {if (request===current) lock(false);}
    }
    async function launch(room,path,kind,size,featureId) {
        if (busy) return;
        clearHint();
        lock(true);report('');
        try {
            if(kind==='package'){
                const {openLocalPlot}=await import('./plot-open.mjs');
                await openLocalPlot({doc:root.ownerDocument,rpc,server:room.server,path,save:api.saveChart,
                    active:()=>root.isConnected && state.room===room});
                return;
            }
            if (kind==='table') {
                const {openNumericTable}=await import('./figure-studio.mjs');
                if (!root.isConnected) return;
                const data=size>12*1024*1024 ? {size} : await rpc('structureRead',{server:room.server,path});
                const active=()=>root.isConnected&&state.room===room;
                if(active())await openNumericTable(root.ownerDocument,path.split('/').at(-1),data,api.saveChart,active);
                return;
            }
            if (kind==='preview' || kind==='detect') {
                const value=await rpc('localPreview',{server:room.server,path});
                if (!root.isConnected || state.room!==room) return;
                if (kind==='detect') kind=detectLocalLog(value.text);
                if (kind==='preview') return preview(root,path.split('/').at(-1),value,
                    (position,offset)=>rpc('localPreview',{server:room.server,path,position,offset}),t);
            }
            if(featureId && kind==='structure')await api.open(kind,room.server,path,featureId);
            else await api.open(kind,room.server,path);
        } catch (e) {report(e.message,true);}
        finally {lock(false);}
    }
    function folderHead(room,folderPath) {
        const head=node('div',null,'local-head');
        const trail=node('nav',null,'local-trail');
        const home=button(room.label,()=>load('/'),'plain small','folderOpen');
        home.dataset.rdtVerbatim='';trail.append(home);
        let path='';
        for (const part of folderPath.slice(1).split('/').filter(Boolean)) {
            path+='/'+part;const dir=path;
            const crumb=button(part,()=>load(dir),'plain small');crumb.dataset.rdtVerbatim='';
            trail.append(raw('span','/'),crumb);
        }
        const badge=node('span',room.kind==='folder' ? '仅限所选目录' : '仅限所选文件','local-scope');
        head.append(trail,badge);
        return head;
    }
    async function changePair(room,pair,hint) {
        if(busy || !pick || state.room!==room)return;
        lock(true);
        let changed=false;
        try {
            const next=await pick({server:room.server,pair:pair?.map(([name])=>name)??null});
            if(state.room!==room)return;
            if(!next?.server || next.kind!=='files')throw Error();
            if(pair){
                state.room={...next,paired:new Map(pair),beforePair:new Map(state.choices)};
                for(const [name,role] of pair){
                    const mode=pairMode(role);
                    if(mode)state.choices.set(api.join('/',name),mode);
                }
            }else{
                state.room=next;
                state.choices=room.beforePair;
            }
            state.query='';state.filter='all';changed=true;
        }catch{
            if(root.isConnected)report('未能变更配对，请刷新或重新选择。',true);
        }finally{
            lock(false);
            if(changed && root.isConnected)await load('/',hint?.hint.isConnected?hint.feature:null);
        }
    }
    function draw(room,entries,truncated,hint,unavailable) {
        const head=folderHead(room,state.folder);
        const controls=node('div',null,'local-controls');
        const filters=node('div',null,'local-filter-row');
        filters.setAttribute('role','search');
        filters.setAttribute('aria-label',room.kind==='folder' ? '筛选当前目录' : '筛选文件名');
        const search=node('input');search.type='search';search.placeholder='筛选文件名';search.value=state.query;
        search.setAttribute('aria-label',search.placeholder);
        const filter=node('select');filter.setAttribute('aria-label','文件分类');
        for (const [value,text] of [['all','全部文件'],['geometry','结构与轨迹'],['analysis','计算结果'],['inputs','CP2K 输入']])
            filter.append(new Option(text,value));
        filter.value=state.filter;
        const count=raw('span','','muted');
        filters.append(search,filter,count);
        controls.append(filters);
        const actions=node('div',null,'local-case-actions');
        if(api.timeline)actions.append(button('算例时间线',()=>api.timeline(room.server,state.folder),'rs-open-timeline','history'));
        if(api.spectra)actions.append(button('材料分析',()=>api.spectra(room.server,state.folder),'rs-open-materials','chart'));
        if(api.campaign && entries.some(e=>!e.dir && !e.link && e.name==='mathpc-batch.json'))
            actions.append(button('批量结果',()=>api.campaign(room.server,state.folder),'rs-open-batch','chart'));
        if (api.summary) actions.append(button('多算例汇总',()=>api.summary(room.server,state.folder,entries,truncated),'case-summary-open','compare'));
        if (actions.childElementCount) {
            const scope=node('strong',room.kind==='folder' ? '当前目录' : '分析','local-tool-heading');
            scope.id='local-group-scope';
            actions.setAttribute('role','group');
            actions.setAttribute('aria-labelledby',scope.id);
            actions.prepend(scope);
            controls.append(actions);
        }
        const rows=node('div',null,'local-list');
        const more=button('显示更多',()=>{limit+=100;update();},'plain');
        const guide=node('p','点击文件名打开，或在右侧更改打开方式。DAT、CSV 等数值表可选「科研绘图」。','muted local-guide');
        desk.replaceChildren(head,controls,rows,more,guide);
        let limit=100;
        const byName=new Intl.Collator(undefined,{numeric:true});
        const list=entries.map(e=>({...e,kind:e.dir ? 'dir' : classify(e.name,api)}))
            .sort((a,b)=>Number(b.dir)-Number(a.dir) || byName.compare(a.name,b.name));
        if(room.kind==='files' && (room.paired || list.length+unavailable.length>1 || unavailable.length)){
            controls.before(pairingReview({files:list,unavailable,paired:room.paired,format:api.structureFormat,
                change:pair=>changePair(room,pair,hint),node,button,raw}));
        }
        function update() {
            state.query=search.value;state.filter=filter.value;
            const needle=state.query.trim().toLowerCase();
            const visible=list.filter(e=>e.name.toLowerCase().includes(needle) && (e.dir || state.filter==='all' ||
                (e.kind==='input' ? 'inputs' : e.kind==='structure' ? 'geometry' : 'analysis')===state.filter));
            count.textContent=visible.length+' / '+entries.length;
            rows.replaceChildren();
            more.hidden=visible.length<=limit;
            if (!visible.length) rows.append(node('p',entries.length ? '没有匹配的文件。' : '当前目录没有可读取的文件。','muted'));
            for (const {dir,kind,name,size} of visible.slice(0,limit)) {
                const path=api.join(state.folder,name);
                const row=node('div',null,'local-row');
                const mode=node('select');
                const open=()=>dir ? load(path) : launch(room,path,mode.value,size,
                    hint?.hint.isConnected && mode.value==='structure' ? hint.id : undefined);
                const link=button('',open,'local-name plain',window.rdtDesk?.fileIcon(name,dir));
                const format=api.structureFormat(name);
                const type=dir ? 'DIR' : kind==='structure' ? ({'lammps-dump':'DUMP','lammps-data':'DATA'}[format] || format.toUpperCase()) :
                    ({spectra:({cohp:'COHP',thermal:'PH',vaspkit:'VK'})[api.spectraFamily?.(name)],phonon:'PH',package:'PLOT',volume:/\.cub(e)?$/i.test(name)?'CUBE':'CHG',input:'INP',cp2k:'CP2K',lammps:'LOG',vasp:'VASP',electronic:'VASP',detect:/\.(csv|tsv|dat)$/i.exec(name)?.[1].toUpperCase() || 'TXT'})[kind];
                link.append(raw('span',type,'local-type'),raw('span',name,'local-filename'));
                link.title=name;
                row.append(link,raw('span',dir ? '' : api.size(size),'local-size'));
                if (!dir) {
                    const options=new Set([kind,...(kind==='input' ? ['project'] : []),...(format ? ['structure'] : []),
                        'cp2k','lammps','vasp',...(api.phononSource ? ['phonon'] : []),...(api.spectraFamily ? ['spectra'] : []),...(api.saveChart ? ['table'] : []),'preview']);
                    for (const value of options) mode.append(new Option(labels[value],value));
                    mode.setAttribute('aria-label','打开方式');
                    if (options.has(state.choices.get(path))) mode.value=state.choices.get(path);
                    mode.onchange=()=>state.choices.set(path,mode.value);
                    row.append(mode);
                }
                row.append(button(dir ? '进入' : '打开',open,'small',dir?'right':'external'));
                rows.append(row);
            }
        }
        search.oninput=filter.onchange=()=>{limit=100;update();};
        update();
    }
    if (pick && ['files','folder'].includes(api.pickNow)) void choose(api.pickNow,api.feature,true);
    else {
        const started=start();
        const matchedFlow={'output-checks':'#localOutputAudit','wb11-result-audit':'#localWb11ResultAudit','wb11-case-batch':'#localWb11CaseBatch'}[api.pickNow];
        if(matchedFlow){
            const open=()=>{
                const trigger=groups.querySelector(matchedFlow);
                if(!root.isConnected || !trigger || trigger.disabled)return;
                // An explicit receipt shortcut opens a modal in the new Local page.
                // Establish a visible return target before showModal; Escape stays in Local.
                if(['wb11-result-audit','output-checks'].includes(api.pickNow)){
                    const returnTo=groups.querySelector('#localResultsTools');
                    if(returnTo?.isConnected && !returnTo.disabled && !returnTo.closest('[hidden],[inert]') && returnTo.getClientRects().length)
                        returnTo.focus({preventScroll:true});
                }
                trigger.click();
            };
            if(started)void started.then(open);else open();
        }
        if(['structure-hub','results-hub','inputs-hub','plots-hub'].includes(api.pickNow)){
            const kind=api.pickNow.split('-')[0];
            const open=()=>groups.querySelector('[data-task="'+kind+'"] .local-launch')?.click();
            if(started)void started.then(open);else open();
        }
        if(!pick && api.feature){
            showHint(api.feature);
            report(t('请在桌面程序中选择本地文件或目录。','Use the desktop app to choose local files or a folder.'),true);
        }
    }
}
