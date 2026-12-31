// The palette is a second entry point to existing navigation. No remote
// requests, history scan, clipboard reads or destructive commands on search.
(() => {
    'use strict';
    const {glyph}=window.rdtSymbols;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const key='rdt.motion.reduced';
    const limited=()=>reduced.matches || document.documentElement.dataset.motion==='reduce';
    function preference(){
        try{return localStorage.getItem(key)==='true';}catch{return false;}
    }
    function apply(reduce){
        const root=document.documentElement;
        if(reduce)root.dataset.motion='reduce';else delete root.dataset.motion;
        if(limited())for(const animation of document.getAnimations()){
            const node=animation.effect?.target;
            if(node?.matches?.('#app, #sidebar *, .rdt-welcome *, .rdt-starters *, .local-launch, .sheet, .rdt-quick'))animation.cancel();
        }
        window.dispatchEvent(new Event('rdt-motion-change'));
    }
    apply(preference());
    reduced.addEventListener('change',()=>apply(preference()));
    window.addEventListener('storage',e=>{if(e.key===key)apply(preference());});
    function settings(control){
        control.checked=preference();
        control.onchange=()=>{
            try{localStorage.setItem(key,String(control.checked));}catch{}
            apply(control.checked);
        };
    }
    const tr=(zh,en)=>(window.rdtLocale?.language || document.documentElement.lang).startsWith('en')?en:zh;
    function element(tag,cls,text){
        const node=document.createElement(tag);
        if(cls)node.className=cls;
        if(text!=null)node.textContent=text;
        return node;
    }
    // Basic navigation stays usable while the feature index loads.
    let normalize=value=>value.normalize('NFKC').toLowerCase().replace(/[\s_./‐‑‒–—−-]+/g,' ').trim();
    const descriptions={
        home:['算例、收藏与最近使用','Cases, favorites and recent items','概览 工作台 dashboard overview recent'],
        local:['结构、轨迹、计算输出和图包','Structures, trajectories, results and plots','local 本地 文件 晶体 工作台 结构 轨迹 计算结果 分析 绘图 数据 图包 CIF PDB xyz VASP CP2K LAMMPS table plot structure analysis charge CHGCAR'],
        files:['访问服务器目录和远程算例；复制目录、文件行或阅读器路径','Browse server folders and remote cases; copy paths from folders, file rows or readers','files 目录 文件 远程 收藏 文件夹 路径复制 copy path SFTP SSH remote browse cases'],
        jobs:['查看队列、历史与核时','Queue, history and core hours','作业 调度器 核时 时间 slurm pbs jobs queue'],
        terminal:['使用 SSH 命令行；最多 8 个终端标签，可保留同服多会话','SSH command line; up to 8 terminal tabs with multiple sessions per server','终端 命令行 shell terminal ssh 多会话 标签 单屏 双屏 多屏 平铺 独立窗口 multiple sessions eight tabs split tile pop out'],
        transfers:['跟踪传输与校验续传','Transfer activity and verified resume','上传 下载 传输 续传 校验 transfer transfers resume download upload'],
        features:['浏览功能简介和使用入口','Browse tools and where to start','功能 简介 指南 工具 features guide directory catalog'],
        settings:['服务器、主题、语言与缩放','Servers, theme, language and scaling','偏好 设置 添加服务器 登录 主题 语言 缩放 动画 备份 language server theme scale animation settings']
    };
    let config;
    // Share the catalog's immutable rows. Only show chooser shortcuts on a search;
    // a query never becomes an action, selector, path or IPC payload.
    const outputChecks=new Set(['vasp-output','lammps-output','bands','cp2k-output']);
    const catalog=import('./feature-catalog.mjs').then(module=>{
        normalize=module.normalizeFeatureQuery;
        return module;
    }).catch(()=>null);
    function entries(){
        const items=[];
        // Keep action identity and the original availability checks when a
        // language preference changes in another window.
        function append(symbol,zh,en,hintZh,hintEn,terms,action,section,link,local=false){
            items.push({symbol,action,local,page:link?.dataset.nav,haystack:normalize([zh,en,hintZh,hintEn,terms,link?.dataset.nav].join(' ')),
                get name(){return link ? link.textContent : tr(zh,en);},
                get description(){return tr(hintZh,hintEn);},
                get section(){return tr(...section);}});
        }
        const here=['当前页面','On this page'];
        if(typeof window.rdtDesk?.openFeatureCatalog==='function'){
            append('star','功能收藏','Feature favorites','打开收藏的功能目录','Show bookmarked entries in Features',
                '功能收藏 星标 favorites bookmarked features',()=>window.rdtDesk.openFeatureCatalog('favorites'),here);
            append('layers','按入口和使用条件筛选','Filter by route and access','在功能页按真实入口和现有条件筛选',
                'Filter Features by actual route and access requirements','入口 条件 route access availability filters',
                ()=>window.rdtDesk.openFeatureCatalog('filters'),here);
            append('compare','功能并排对照','Compare feature entries','在功能页勾选并比较 2–3 项，不打开文件',
                'Compare 2–3 features without opening files','比较 对照 工具区别 parallel comparison compare features',
                ()=>window.rdtDesk.openFeatureCatalog('catalog-compare'),here);
            append('sliders','命名筛选视图','Named filter views','打开本地筛选视图，可命名保存和应用',
                'Open local filter views to save and apply named filters','预设 筛选视图 保存 named views saved filters presets',
                ()=>window.rdtDesk.openFeatureCatalog('catalog-views'),here);
        }
        const selectors=[
            ['#filter,.local-controls input[type=search]','filter','筛选当前目录','Filter folder','定位到文件搜索框','Focus file search','filter search 筛选 名称'],
            ['#jump','jump','输入路径直达','Open remote path','输入远程文件或目录的绝对路径','Enter the absolute path to a file or folder','path 跳转 Go to path'],
            ['#logs .case-summary-open,.local-controls .case-summary-open','compare','多算例汇总','Compare cases','查看当前目录中的计算结果','Compare results in this folder','对比 汇总 analysis'],
            ['#logs .rs-open-timeline,.local-controls .rs-open-timeline','history','算例时间线','Case timeline','查看输入、作业、记录和导出','Review inputs, jobs, records and exports','诊断 重启 resume'],
            ['#logs .rs-open-batch,.local-controls .rs-open-batch','layers','批量结果','Batch results','核对批量计算与收敛','Review convergence and batch results','批量 收敛 convergence'],
            ['#logs .rdt-case-open','cube','打开算例主页','Open case','浏览该算例的文件','Browse this case','case 主页'],
            ['#localFiles','fileAdd','选择本地文件','Choose files','结构、输出、图包或数值表','Structure, output, plot package or data table','local plot .mathpc.zip'],
            ['#localFolder','folderOpen','选择算例目录','Choose a folder','同时读取配套文件','Open associated files together','folder 关联'],
            ['#localNewStructure,#homeNewStructure','cube','新建结构','New structure','从空白晶胞或模板开始','Start with a unit cell or template','晶体 晶胞 crystal create structure'],
            ['#localOpenStructureFiles','fileAdd','打开结构','Open structure','选择结构文件或轨迹','Choose a structure or trajectory','POSCAR CIF XYZ trajectory 打开轨迹'],
            ['#localOpenOutput','pulse','打开输出','Open output','打开 VASP、CP2K 或 LAMMPS 输出，查看结果并定位原文。','Open VASP, CP2K or LAMMPS outputs to review results and locate source lines.','VASP CP2K LAMMPS 日志'],
            ['#localOutputAudit','pulse','输出核查','Output checks','核对力、应力、电子迭代、电荷与分层数据。','Check forces, stress, SCF, populations and layer data.','VASP OSZICAR SCF CP2K BSSE LAMMPS chunk stress/atom 电荷 自旋 热图'],
            ['#localWb11ResultAudit','shield','从输入核对结果','Check results against input','选择运行清单和本地结果，核对格式和范围。','Choose a run receipt and local results to verify file formats and scope.','运行清单 receipt manifest'],
            ['#localWb11CaseBatch','compare','跨目录批量对照结果','Compare output across directories','选择本地目录，核对能量、力和耗时等报告量。','Choose local folders to compare reported energy, force and wall time.','多目录 batch comparison'],
            ['#localCompareCases','compare','选择目录汇总算例','Compare cases in a folder','选择包含多个算例的目录','Choose a folder of cases','多算例汇总 compare cases'],
            ['#localEditInput','fileAdd','编辑 CP2K 输入','Edit CP2K input','在输入实验室核对参数、比较试算或分析样本','Check parameters, compare trials or inspect samples in Input lab','INP INC RESTART CP2K 输入实验室 input lab SCF WHAM DeepMD AIMD 联合收敛 势函数验证'],
            ['#localImportTable','chart','导入数据表','Import data table','从分析表读入时间或步号，按列切换横轴','Read time or step from analysis tables. Change the X column.','DAT CSV TSV TXT 绘图 数据列与连线 横坐标列 自动分段 按行连接 往返扫描 断点 X column row order break_before 分块中心 分块均值 block center block means plot legend order frame line marker size 对数轴 反向坐标轴 坐标轴反向 科学计数 固定小数 主刻度 log10 log scale reverse axis scientific notation tick labels CP2K DAT VASP DAT OUTCAR DAT SCF DAT 分析表回读 分析表绘图 离子步 电子迭代 ionic step SCF iteration analysis table 宽表 选择曲线 搜索列 wide table choose series 参考线 区间底色 区间阴影 目标线 reference line shaded band reference band 双Y轴 双 Y 轴 双纵轴 右轴 次轴 dual y dual y-axis dual y axis secondary axis secondary y axis right y axis right axis 区间统计 线性趋势 区间拟合 拟合原点 interval stats linear trend interval fit fit origin 峰位 峰宽 半高宽 谷宽 峰谷 peak position peak width FWHM full width at half maximum valley width peak valley 区间积分 净面积 正负面积 绝对面积 累计积分 积分曲线 integrate interval integration net area signed area absolute area cumulative integral cumulative area 拖选区间 区间重选 框选范围 select X range drag X range reselect band 数字列名 数值表头 取点间隔 每 N 行取点 数据点间隔 numeric headers numeric column names marker interval marker stride every N rows 读点 数据读数 复制坐标 原始样本 read point data cursor copy coordinates sample readout 两点测量 两点差值 固定 A 割线斜率 复制差值 ΔX ΔY two point measurement pin A secant slope copy deltas'],
            ['#localOpenPlot','folderOpen','打开图包','Open plot package','继续编辑图包，并可保存绘图样式','Continue editing a plot package and save plot styles','mathpc.zip 绘图样式 plot style legend order'],
            ['#localPasteTable','chart','粘贴数据表','Paste data table','粘贴列数据，直接绘图','Paste columns to plot','粘贴绘图 表格 剪贴板 Excel Origin CSV TSV DAT spreadsheet clipboard paste plot data table'],
            ['#localVaspNeb','layers','VASP NEB 初始路径','VASP initial NEB path','从两个端点预览初始路径','Preview an initial path between endpoints','NEB elastic band images 构建 初态 末态 插值'],
            ['#localMultiwfn','pulse','Multiwfn 示例','Multiwfn examples','离线查看电荷、键级、拓扑和弱相互作用示例。','Explore charges, bond orders, topology and weak interactions offline.','Multiwfn examples demo 示例 电荷 键级 QTAIM 拓扑 NCI IGMH'],
            ['#localVaspThermal','pulse','VASP 热修正','VASP thermal corrections','查看振动热修正','Review vibrational thermal corrections','VASP thermal 振动 自由能 热力学 entropy ZPE'],
            ['#localHandoffAudit','shield','验收交接 ZIP','Check handoff ZIP','在本机核验交接包','Verify a handoff archive locally','audit verify check ZIP 验收 校验 归档'],
            ['#localReactionFreeEnergy','chart','自定义反应自由能图','Custom reaction free-energy diagram','自定义反应态、逐步 ΔG 和可选电位修正','Enter custom states and step energies, with optional CHE correction','CO2RR CHE Gibbs RHE 自由能'],
            ['#localStructureTools','cube','结构与轨迹','Structures and trajectories','新建或打开结构和轨迹，按需获取通用势模型','Create or open structures and trajectories. Get ML models as needed.','VESTA trajectory 固定晶胞 优化 NVE 电子性质 fixed cell optimization electronic properties'],
            ['#localResultsTools','pulse','计算结果','Calculation results','核对输出、对比算例、热修正与示例。','Compare cases, thermal corrections and examples.','outputs'],
            ['#localInputsTools','folderOpen','输入与配套文件','Inputs and supporting files','查看输入生成器、快照对比和交接工具','Browse input generators, preview comparison and handoff tools','inputs'],
            ['#localPlotsTools','chart','科研绘图','Plot studio','查看绘图工具与样式说明','Browse plotting tools and style options','plotting 科研绘图 误差棒 重复样本 单位检查 error bars replicates unit check 图例排序 画框线型 点大小 横坐标列 按行连接 X column row order legend order frame line marker size 对数轴 反向坐标轴 坐标轴反向 科学计数 固定小数 主刻度 自动间隔 自动格式 刻度重叠 刻度间隔 数字刻度 原标签 路径标签 路径刻度 numeric ticks source labels path labels use numbers tick spacing tick overlap auto interval auto format log10 log scale reverse axis scientific notation tick labels CP2K DAT VASP DAT OUTCAR DAT SCF DAT 分析表回读 分析表绘图 离子步 电子迭代 ionic step SCF iteration analysis table 宽表 选择曲线 搜索列 wide table choose series 参考线 区间底色 区间阴影 目标线 reference line shaded band reference band 双Y轴 双 Y 轴 双纵轴 右轴 次轴 dual y dual y-axis dual y axis secondary axis secondary y axis right y axis right axis 区间统计 线性趋势 区间拟合 拟合原点 interval stats linear trend interval fit fit origin 峰位 峰宽 半高宽 谷宽 峰谷 peak position peak width FWHM full width at half maximum valley width peak valley 区间积分 净面积 正负面积 绝对面积 累计积分 积分曲线 integrate interval integration net area signed area absolute area cumulative integral cumulative area 拖选区间 区间重选 框选范围 select X range drag X range reselect band 数字列名 数值表头 取点间隔 每 N 行取点 数据点间隔 numeric headers numeric column names marker interval marker stride every N rows 读点 数据读数 复制坐标 原始样本 read point data cursor copy coordinates sample readout 两点测量 两点差值 固定 A 割线斜率 复制差值 ΔX ΔY two point measurement pin A secant slope copy deltas 绘图撤销 撤销重置 重做 undo plot redo plot undo reset 图例标题 图例短名 图例别名 legend title legend label short label legend alias 科研组图 组图裁切 检查范围 共用轴 撤销范围调整 figure layout panel clipping review limits shared axes undo fit 图外点 坐标裁切 恢复范围 误差棒截断 clipped data clipped errors fit axes axis range 放大 X 放大区间 横轴放大 恢复 X zoom X fit X zoom interval'],
            ['#localArtifactHandoff','folderOpen','算例产物交接','Calculation file handoff','检查来源和结构后另存 ZIP','Check source and structure before saving a ZIP','产物 交接 CONTCAR CHGCAR POSCAR DOS'],
            ['#localTrajectoryStitch','layers','多段轨迹拼接','Stitch trajectories','预览接缝，保留原文件','Preview seams without touching source files','trajectory merge stitch 拼接'],
            ['#allFav','star','全部收藏','All favorites','查看已收藏的远程位置','View saved remote locations','常用目录 收藏'],
            ['#homeCustomize','sliders','调整概览顺序','Reorder overview','调整分组显示顺序','Change the section order','顺序'],
            ['#uiLanguage','language','界面语言','Language','简体中文和英文','Chinese and English','english 中文'],
            ['#uiScale','sliders','界面缩放','Interface scale','调整界面大小','Change display scale','dpi 缩放'],
            ['#searchText','search','文内查找','Find in file','定位到文本搜索框','Focus text search','查找']
        ];
        const visible=node=>node?.isConnected && !node.disabled && !node.closest('[inert],[hidden]') &&
            getComputedStyle(node).visibility==='visible' && node.getClientRects().length;
        // A closed category is searchable only while its visible launcher is
        // still in the active workspace. Recheck the same nodes on execution.
        const available=node=>{
            const hub=node?.closest('dialog.local-hub');
            if(!hub)return visible(node);
            const launcher=hub.parentElement?.querySelector(':scope > .local-launch');
            return node.matches('button.local-hub-action:enabled') && !node.closest('[inert],[hidden]') &&
                !hub.open && visible(launcher) && launcher.getAttribute('aria-controls')===hub.id;
        };
        for(const [selector,...args] of selectors){
            const node=document.getElementById('app')?.querySelector(selector);
            // Pasting creates an independent plot. Keep the active page and
            // its files intact. Local must still enforce its workspace guard.
            if(selector==='#localPasteTable'&&config.page!=='local'&&typeof config.pasteTable==='function'){
                const owner=config;
                append(...args,()=>{if(owner===config)owner.pasteTable();},['绘图','Plotting']);
                continue;
            }
            if(!available(node))continue;
            append(...args,()=>{
                if(!available(node))return;
                if(node.matches('button'))node.click();
                else {node.scrollIntoView({block:'nearest'});node.focus();node.select?.();}
            },here,null,true);
        }
        for(const id of ['home','local','files','jobs','terminal','transfers','features','settings']){
            if(config.page===id)continue;
            const entry=document.querySelector('#sidebar [data-nav="'+id+'"]');
            if(!entry)continue;
            const [zh,en,terms]=descriptions[id];
            append(id==='features'?'layers':id,entry.textContent,entry.textContent,zh,en,terms,()=>config.navigate(id),['前往','Go to'],entry);
        }
        return items;
    }
    function open(){
        if(!config || config.page==='structure' || document.body.classList.contains('rdt-structure-window') ||
           document.querySelector('#modal .sheet,dialog[open],body.term-fs'))return;
        const prev=document.activeElement,commands=entries(),owner=config;
        let tools=[],methodChoices=()=>[],isMethodQuery=()=>false;
        const methodItems=new Map();
        const panel=element('dialog','rdt-quick');
        panel.dataset.rdtVerbatim='';
        const top=element('div','rdt-quick-search');
        top.innerHTML=glyph('search');
        const input=element('input');input.type='text';input.autocomplete='off';input.spellcheck=false;
        input.setAttribute('role','combobox');
        input.setAttribute('aria-controls','quickOptions');input.setAttribute('aria-expanded','true');
        input.setAttribute('aria-autocomplete','list');
        const close=element('button','plain','Esc');
        close.onclick=()=>panel.close();
        top.append(input,close);
        const list=element('div','rdt-quick-list');list.setAttribute('role','listbox');list.id='quickOptions';
        const note=element('div','rdt-quick-hint');
        function localize(){
            panel.setAttribute('aria-label',tr('快速前往','Quick access'));
            input.placeholder=tr('搜索功能或跳转页面','Find a tool or page');
            input.setAttribute('aria-label',input.placeholder);
            close.setAttribute('aria-label',tr('关闭','Close'));
            note.textContent=tr('↑ ↓ 选择     Enter 打开     Esc 返回','↑ ↓ Select     Enter Open     Esc Return');
        }
        panel.append(top,list,note);
        let index=0,active=[],buttons=[],chosen,preferred;
        function highlight(n,scroll=true){
            if(!buttons.length)return;
            index=(n+buttons.length)%buttons.length;
            buttons.forEach((item,i)=>item.setAttribute('aria-selected',String(i===index)));
            input.setAttribute('aria-activedescendant',buttons[index].id);
            if(scroll)buttons[index].scrollIntoView({block:'nearest'});
        }
        // Only an explicit navigation choice should survive the catalog's
        // asynchronous re-sort. An automatic first result may still improve.
        function move(n,scroll=true){
            highlight(n,scroll);
            preferred=active[index];
        }
        function choose(i){
            if(!active[i] || chosen || !panel.open)return;
            chosen=active[i];panel.close();
        }
        function render(keep=preferred){
            const query=normalize(input.value),terms=query.split(' ').filter(Boolean);
            active=terms.length?commands.concat(tools).filter(item=>terms.every(s=>item.haystack.includes(s))):
                input.value.trim()?[]:commands;
            if(terms.length){
                // A page name should lead to that page even when the UI is in the other language.
                const score=item=>{
                    if(item.page===query)return 6;
                    const name=normalize(item.name);
                    // A complete multi-word alias outranks disconnected hits
                    // such as "per" inside "periodic" for per-atom queries.
                    const phrase=terms.length>1 && item.haystack.includes(query);
                    const relevance=name===query?4:phrase?3:name.includes(terms[0])?2:0;
                    return relevance+(item.local?1:0);
                };
                active.sort((a,b)=>score(b)-score(a));
                const picks=methodChoices(input.value);
                // XRD, NEB and many other names also have existing file tools.
                // Keep those shortcuts unless the user explicitly scoped the query.
                const scope=isMethodQuery(input.value);
                const at=scope?0:active.findIndex(item=>item.workbench);
                active.splice(at<0?active.length:at,0,...picks);
            }
            buttons=[];list.replaceChildren();list.scrollTop=0;
            if(!active.length){
                input.removeAttribute('aria-activedescendant');
                const empty=element('p','rdt-quick-empty',tr('没有匹配的功能。可试试“结构”或“作业”。','No match. Try “structure” or “jobs”.'));
                empty.setAttribute('role','status');list.append(empty);return;
            }
            let section;
            active.forEach((item,i)=>{
                if(section!==item.section && !terms.length){
                    section=item.section;list.append(element('div','rdt-quick-section',section));
                }
                const option=element('button','rdt-quick-item');
                option.tabIndex=-1;option.id='quick-'+i;option.setAttribute('role','option');
                option.innerHTML=glyph(item.symbol);
                if(item.method)option.dataset.potentialTask=item.method;
                const copy=element('span');copy.append(element('strong','',item.name),element('small','',item.description));
                option.append(copy,element('kbd','','Enter'));
                option.onclick=()=>choose(i);
                option.onpointermove=e=>{if(e.pointerType==='mouse' && (e.movementX||e.movementY))move(i,false);};
                buttons.push(option);list.append(option);
            });
            const kept=active.indexOf(keep);
            highlight(Math.max(0,kept),kept>=0);
        }
        if(owner.pickFeature)catalog.then(catalog=>{
            if(!catalog || !panel.open || owner!==config)return;
            const {featureGroups,calculationInputFeatures,featureAccess,featureContext}=catalog;
            const rows=featureGroups.flatMap(group=>group.items);
            const potential=rows.find(row=>row.potentialPage==='home');
            isMethodQuery=catalog.isMethodQuery;
            if(potential)methodChoices=query=>catalog.searchPotentialMethods(query).slice(0,4).map(method=>{
                if(!methodItems.has(method.id)){
                    const row=Object.freeze({...potential,potentialTask:method.id});
                    methodItems.set(method.id,{symbol:'pulse',method:method.id,
                        get name(){return tr(method.zh,method.en);},
                        get description(){return tr('通用势 · 打开任务设置','ML potentials · Open task settings');},
                        action:()=>{
                            if(owner!==config)return;
                            if(featureAccess(potential,featureContext(window),typeof owner.pickFeature==='function').ready)owner.pickFeature(row);
                            else window.rdtDesk?.openFeatureCatalog(potential.id);
                        }});
                }
                return methodItems.get(method.id);
            });
            tools=rows.filter(row=>row.capability || ['structure','trajectory','file','folder'].includes(row.target))
                .map(row=>{
                    if(row.capability) return {symbol:'fileCode',
                        haystack:normalize([...row.title,row.aliases,row.id].join(' ')),
                        get name(){return tr(...row.title);},
                        get description(){return tr('在功能中查看用法与真实入口，不读取文件。','Review requirements and the entry in Features without opening files.');},
                        action:()=>{if(owner===config)window.rdtDesk?.openFeatureCatalog(row.id);}};
                    const input=calculationInputFeatures.includes(row),folder=row.target==='folder';
                    const ready=()=>featureAccess(row,featureContext(window),typeof owner.pickFeature==='function').ready;
                    return {symbol:input?'fileCode':folder?'folderOpen':'fileAdd',workbench:row.potentialPage==='home',
                        haystack:normalize([...row.title,row.aliases,row.id].join(' ')),
                        get name(){return tr(...row.title);},
                        get description(){return !ready()?
                            tr('当前不能选择本地文件或目录 · 在功能页查看说明','Local file and folder pickers are unavailable here · Review in Features'):
                            row.potentialPage==='home'?tr('打开工作台 · 结构、超胞与初速度','Open workbench · Structure, supercell and velocities'):
                            row.potentialPage?tr(...row.steps):
                            input?tr(...row.pickerHint):
                            outputChecks.has(row.id)?tr('选择算例目录，再在本地打开输出','Choose a case folder, then open the output in Local'):
                            folder?tr('选择算例目录，查看下一步','Choose a folder for next steps'):
                            row.target==='file'?tr('选择本地文件，查看下一步','Choose files for next steps'):
                            tr('选择结构或轨迹，定位工具','Choose a structure or trajectory to find this tool');},
                        action:()=>{
                            if(owner!==config)return;
                            if(ready())owner.pickFeature(row);
                            else window.rdtDesk?.openFeatureCatalog(row.id);
                        }};
                }).filter(tool=>!commands.some(command=>command.name===tool.name));
            if(input.value)render();
        });
        input.oninput=()=>{preferred=undefined;render();};
        input.onkeydown=e=>{
            if(e.isComposing || e.keyCode===229)return;
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){
                e.preventDefault();move(index+(e.key==='ArrowDown'?1:-1));
            }else if(e.key==='Enter'){e.preventDefault();choose(index);}
        };
        function refreshLanguage(){
            if(!panel.open)return;
            localize();
            render(active[index]);
        }
        window.addEventListener('rdt-language-change',refreshLanguage);
        panel.addEventListener('close',()=>{
            window.removeEventListener('rdt-language-change',refreshLanguage);
            panel.remove();
            // close is queued. Do not take focus back from a later keyboard or pointer action.
            if(prev?.isConnected && (!document.activeElement || document.activeElement===document.body))
                prev.focus({preventScroll:true});
            chosen?.action();
        },{once:true});
        panel.addEventListener('click',e=>{
            if(e.target!==panel)return;
            const r=panel.getBoundingClientRect();
            if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)panel.close();
        });
        document.body.append(panel);localize();render();panel.showModal();input.focus();
    }
    document.addEventListener('keydown',e=>{
        if(!config || e.defaultPrevented || e.isComposing || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey ||
           e.key?.toLowerCase()!=='k' || ['terminal','structure'].includes(config.page) ||
           e.target.closest?.('textarea,input,select,[contenteditable=true],.xterm,dialog,#modal') ||
           document.querySelector('dialog[open],#modal .sheet'))return;
        e.preventDefault();open();
    });
    window.rdtQuick=Object.freeze({open,settings,limited,update(value){config=value;}});
})();
