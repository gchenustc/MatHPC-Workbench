// Desktop chrome, common commands and the two states of the overview.
(() => {
    'use strict';
    const {glyph,logo}=window.rdtSymbols;
    const pages=[['home','概览'],['files','文件'],['local','本地'],['jobs','作业'],
        ['terminal','终端'],['transfers','传输'],['features','功能'],['settings','设置']];
    const railKey='rdt.sidebar.density';
    const narrow=matchMedia('(max-width: 1060px)');
    let disposeCrystal,homeListeners,active,previous,homeModel,homeModelRequest;
    let homeGroup='structure',homeManageOpen=false,homeReturn,homeRefreshFocus,catalogEpoch=0;
    function releaseHome(){
        disposeCrystal?.();disposeCrystal=undefined;
        homeListeners?.abort();homeListeners=undefined;
    }
    function rail(){
        const sidebar=document.createElement('nav');
        sidebar.id='sidebar';
        sidebar.setAttribute('aria-label','主导航');
        sidebar.innerHTML='<div class="brand"><img alt="" width="35" height="35" src="'+logo+'">'+
            '<span>MatHPC Workbench<small>SSH · 结构 · 作业 · 分析</small></span></div>'+
            '<button id="quickAccess" type="button" aria-label="快速前往" title="快速前往">'+glyph('search')+'<span>快速前往</span><kbd>Ctrl K</kbd></button>'+
            '<div class="rdt-rail-pages"></div><div class="rdt-rail-tools">'+
            '<button type="button" class="theme-toggle"></button>'+
            '<button type="button" id="railToggle"></button></div>'+
            '<div class="foot">'+glyph('shield')+'<div><span data-rdt-verbatim></span><span>本地运行 · 数据仅存本机</span></div></div>';
        sidebar.querySelector('#quickAccess').onclick=window.rdtQuick.open;
        const list=sidebar.querySelector('.rdt-rail-pages');
        for (const [id,label] of pages) {
            const entry=document.createElement('button');
            entry.type='button';entry.dataset.nav=id;
            entry.title=label;
            entry.innerHTML=glyph(id==='features'?'layers':id)+'<span>'+label+'</span>';
            entry.onclick=()=>active.navigate(id);
            list.append(entry);
        }
        const toggle=sidebar.querySelector('#railToggle');
        let density;
        try {density=localStorage.getItem(railKey);} catch {}
        function sync(){
            const compact=density ? density==='compact' : narrow.matches;
            document.body.classList.toggle('rdt-rail-compact',compact);
            const label=compact ? '展开侧栏' : '收起侧栏';
            toggle.innerHTML=glyph(compact ? 'expandRail':'panel')+'<span>'+label+'</span>';
            toggle.title=label;toggle.setAttribute('aria-label',label);
            toggle.setAttribute('aria-expanded',String(!compact));
        }
        narrow.addEventListener('change',sync);
        toggle.onclick=()=>{
            density=document.body.classList.contains('rdt-rail-compact') ? 'wide' : 'compact';
            try {localStorage.setItem(railKey,density);} catch {}
            sync();
        };
        sync();
        document.body.append(sidebar);
        return sidebar;
    }
    function navigate(config){
        active=config;
        window.rdtQuick.update(config);
        const {page,version,dark,toggleTheme}=config;
        if(page!=='home'){
            releaseHome();homeRefreshFocus=undefined;
            if (page!=='features') homeReturn=undefined;
        } else if (previous==='home') {
            const focus=document.activeElement;
            if(focus?.closest('#homeWorkspaceTools')) homeRefreshFocus=focus.id;
        }
        const sidebar=document.getElementById('sidebar') || rail();
        const screen=document.getElementById('app');
        document.body.dataset.workspace=page;
        const quick=sidebar.querySelector('#quickAccess');
        quick.hidden=page==='structure';
        quick.querySelector('kbd').hidden=page==='terminal';
        const selected=page==='downloads'?'transfers':page;
        for(const b of sidebar.querySelectorAll('[data-nav]')){
            const chosen=b.dataset.nav===selected;
            b.classList.toggle('active',chosen);
            if(chosen)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
        }
        const theme=sidebar.querySelector('.theme-toggle');
        if(theme.dataset.mode!==String(dark)){
            const label=dark ? '浅色模式' : '夜间模式';
            theme.title=label;theme.dataset.mode=String(dark);
            theme.innerHTML=glyph(dark?'sun':'moon')+'<span>'+label+'</span>';
        }
        theme.onclick=toggleTheme;
        sidebar.querySelector('.foot [data-rdt-verbatim]').textContent=version ? 'v'+version+' · ' : '';
        if(page!==previous && !window.rdtQuick.limited() && !['structure','reader','terminal'].includes(page))
            screen.animate([{opacity:.68},{opacity:1}],{duration:155,easing:'ease-out'});
        previous=page;
    }
    // Decorative sketches, never populated with a user's measurements.
    const diagrams={
        files:'<path d="M8 31 30 18 51 30 73 17 95 29 117 16M30 18V4M51 30V45L72 57M73 17V3M95 29V44L117 56M8 31V46L29 57"/>'+
            '<g fill="currentColor"><circle cx="8" cy="31" r="3"/><circle cx="30" cy="18" r="4"/><circle cx="51" cy="30" r="5"/><circle cx="73" cy="17" r="3.5"/><circle cx="95" cy="29" r="3"/><circle cx="117" cy="16" r="3"/></g>',
        folder:'<path opacity=".3" d="M12 10H122M12 26H122M12 42H122M23 8V48M51 8V48M79 8V48M107 8V48"/>'+
            '<path opacity=".53" d="M4 39C14 39 25 16 35 27S43 34 51 30C70 20 71 41 83 40S97 25 104 32 115 40 127 40"/>'+
            '<path d="M4 44C18 44 16 40 23 40S30 25 36 25 42 40 48 40C55 40 57 6 64 6S73 39 80 39 87 18 94 18 98 43 126 43"/><circle cx="64" cy="6" r="2.6" fill="currentColor"/>',
        input:'<path d="M9 17H34L41 8H105L115 18V52H9Z M9 25H115 M21 34H44M21 42H51 M64 35H88M64 42H100"/>'+
            '<path d="M54 17H92" stroke-width="3" opacity=".53"/>',
        plot:'<path opacity=".34" d="M8 11H123 M8 28H123 M8 45H123 M22 8V51 M57 8V51 M93 8V51"/>'+
            '<path d="M9 41C23 40 22 18 36 21S56 44 67 37 77 12 92 12 105 34 123 37"/>'+
            '<g fill="currentColor"><circle cx="21" cy="33" r="2.5"/><circle cx="36" cy="21" r="2.5"/><circle cx="67" cy="37" r="2.5"/><circle cx="92" cy="12" r="2.5"/><circle cx="115" cy="34" r="2.5"/></g>',
        settings:'<path d="M4 18H21L35 32H53M19 45H29L42 32M35 10H65L80 25H101M67 32H82L95 45H121M101 25H122"/>'+
            '<g fill="currentColor"><rect x="5" y="15" width="13" height="6" rx="2"/><rect x="35" y="7" width="23" height="6" rx="2"/>'+
            '<rect x="50" y="26" width="22" height="12" rx="3"/><rect x="103" y="22" width="19" height="6" rx="2"/><circle cx="17" cy="45" r="3"/></g>'
    };
    function illustration(key){
        return '<svg aria-hidden="true" class="rdt-launch-art" viewBox="0 0 130 60" fill="none" stroke-linejoin="round" stroke="currentColor" stroke-width="1.4">'+diagrams[key]+'</svg>';
    }
    // Only the entry points already offered from Overview appear here. Full catalog organization is shared.
    const homeGroups=['structure','inputs','results','visuals','jobs','help'];
    const homeStrings=Object.freeze({
        tools:['工作台工具','Workbench tools'],
        choose:['任务分类','Task categories'], catalog:['全部功能','All features'],
        manage:['查找与管理','Find and manage features'],
        structure:['结构与轨迹','Structures & trajectories'],inputs:['计算输入','Calculation inputs'],
        results:['计算结果','Calculation results'],visuals:['科研绘图','Plotting'],
        jobs:['作业与远程','Jobs & remote'],help:['帮助与检查','Help & checks'],
        'structure-intro':['建模、查看轨迹或用通用势试算。','Build a structure, view a trajectory or try an ML potential.'],
        'inputs-main':['计算输入','Calculation inputs'],
        'inputs-intro':['查看进阶输入选项；常用的「计算输入」入口保留在上方。','Browse advanced input workflows. The main calculation inputs shortcut stays above.'],
        'results-intro':['查看输出、对比算例或计算热修正。','Review outputs, compare cases or calculate thermal corrections.'],
        'visuals-intro':['选横坐标、加误差棒，每条曲线可分到左或右 Y 轴。点预览调整样式。','Choose X and add error bars. Assign each curve to the left or right Y axis. Click the preview to edit styles.'],
        'jobs-intro':['浏览作业与远程工具；查看分类不会连接服务器。','Browse job and remote tools. Viewing the category does not connect to a server.'],
        'help-intro':['查找使用说明、离线示例和检查工具。','Find usage guidance, offline examples, and audit tools.'],
        'open-group':['查看此类全部功能','See all tools in this category'],
        'structure-hub':['结构工具','Structure tools'],'results-hub':['结果工具','Result tools'],
        'potential-main':['通用势计算','ML potentials'],
        'plots-hub':['绘图工具','Plotting tools'], settings:['管理服务器','Manage servers'],
        'input-workflows':['输入生成进阶功能','Advanced input workflows'],
        receipt:['从输入核对结果','Check results against input'],
        'receipt-unavailable':['选择本地文件或目录需要桌面程序。','Choose local files or folders in the desktop app.'],
        'output-checks':['输出核查','Output checks'],
        'compare-runs':['跨目录批量对照结果','Compare output across directories'],
        favorites:['功能收藏','Feature favorites'],'catalog-compare':['功能并排对照','Compare features'],
        'catalog-views':['筛选视图','Filter views']
    });
    const homeHints=Object.freeze({
        'potential-main':['选择结构，可扩胞、配对初速度或补选路径终点。用扩展 XYZ 配对时需有速度列与单位。','Choose a structure, build a supercell, attach velocities or add a path endpoint. An ExtXYZ velocity file needs velocity columns and units.'],
        'structure-hub':['新建晶胞、打开轨迹、生成 NEB 初始路径，或打开通用势计算工作台；可先进入工作台再选择结构。','Build a cell, open a trajectory, prepare an initial NEB path, or open the ML potential workbench and choose a structure there.'],
        'results-hub':['查看 VASP、CP2K、LAMMPS 输出和通用势结果，核对动力学阶段、温压曲线与 HILLS 自由能。','Review VASP, CP2K, LAMMPS and ML potential results, MD stages, thermal curves and HILLS free energies.'],
        'plots-hub':['可粘贴数据表、撤销或重做。图例可单独起名，图外数据可按轴恢复显示，组图可「检查范围」。刻度报错可单轴调整。路径标签可切换为数字刻度。分析表自动选轴，支持数字列名、双 Y 轴、参考线和区间底色。「读点」可查坐标或测两点差值。「放大 X」查看局部。「拖选区间」选定 X 区间后，可在「区间统计」查看拟合原点、「峰位与半高宽」或「区间积分」的净面积。','Paste data tables, undo or redo. Edit legend labels separately. Fit clipped data by axis. In layouts, use Review limits. Fix tick errors per axis. Switch path labels to numbers. Analysis tables suggest X. Import numeric headers and add dual Y axes, reference lines or shaded bands. Read point shows coordinates and two-point deltas. Zoom X magnifies a region. Select X range opens Interval stats. Check the fit origin, Peak position & FWHM or net area under Integrate.'],
        'input-workflows':['按任务查看 CP2K、VASP 和 LAMMPS 输入设置，可查「PDOS 输出语法」「默认输出名」「续算文件」「TAUCAR」「阶段草稿」「续算检查」。多段 LAMMPS 请添加结构后选「组合模拟」。','Browse CP2K, VASP and LAMMPS inputs by task. Search for PDOS syntax, default output names, restart files, TAUCAR, stage drafts or resume checks. For multiple LAMMPS stages, add a structure and select Workflow.'],
        favorites:['查看功能收藏，不会打开文件。','View saved features without opening any files.'],
        'catalog-compare':['在功能页对照用途、使用条件与入口，不会打开文件。','Compare purposes, requirements, and entry points without opening files.'],
        'catalog-views':['在功能页保存或应用筛选组合，不保存搜索词。','Save or apply filter views without storing search text.']
    });
    const overviewText=key=>'<span data-rdt-verbatim data-home-copy="'+key+'">'+homeStrings[key][0]+'</span>';
    const overviewButton=(id,icon,label,attributes='')=>'<button id="'+id+'" type="button" class="workspace-tool-action"'+
        (homeHints[label]?' data-home-tip="'+label+'" title="'+homeHints[label][0]+'"':'')+
        attributes+'>'+glyph(icon)+overviewText(label)+'</button>';
    function toolStrip(){
        const shortcuts={
            structure:overviewButton('homeStructureHub','cube','structure-hub',' data-start="structure-hub"'),
            inputs:overviewButton('homeInputWorkflows','fileCode','input-workflows'),
            results:overviewButton('homeResultsHub','pulse','results-hub',' data-start="results-hub" aria-describedby="homeResultsHint"')+
                overviewButton('homeRunReceipt','shield','receipt',' data-start="wb11-result-audit"')+overviewButton('homeCompareRuns','compare','compare-runs')+
                overviewButton('homeOutputChecks','pulse','output-checks',' data-start="output-checks"'),
            visuals:overviewButton('homePlotsHub','chart','plots-hub',' data-start="plots-hub"'),
            jobs:overviewButton('homeManageServers','server','settings',' data-start="settings"'), help:''
        };
        const selected=homeGroups.includes(homeGroup)?homeGroup:'structure';
        const tabs=homeGroups.map(id=>'<button type="button" id="home-tool-tab-'+id+'" role="tab" data-home-tool-group="'+id+
            '" aria-controls="home-tool-panel-'+id+'" aria-selected="'+(id===selected)+'" tabindex="'+(id===selected?0:-1)+'">'+overviewText(id)+'</button>').join('');
        const panels=homeGroups.map(id=>'<section role="tabpanel" id="home-tool-panel-'+id+
            '" class="workspace-tools-group" aria-labelledby="home-tool-tab-'+id+'"'+(id===selected?'':' hidden')+'>'+
            '<p class="workspace-tools-intro"'+(id==='results'?' id="homeResultsHint"':'')+'>'+overviewText(id+'-intro')+
            '</p><div class="workspace-tools-list">'+shortcuts[id]+
            overviewButton('home-tool-open-'+id,'layers','open-group',' data-home-workspace="'+id+'"')+'</div>'+
            (id==='results'?'<p id="homeReceiptUnavailable" class="workspace-tools-intro" hidden>'+overviewText('receipt-unavailable')+'</p>':'')+
            '</section>').join('');
        return '<section id="homeWorkspaceTools" class="rdt-starters workspace-tools workspace-tools-home" aria-labelledby="home-workspace-title">'+
            '<div class="rdt-starter-title workspace-tools-summary"><h2 id="home-workspace-title">'+overviewText('tools')+'</h2>'+
            overviewButton('homeAllFeatures','layers','catalog',' data-start="features"')+'</div>'+
            '<div class="workspace-tools-nav" role="tablist" data-home-aria="choose" aria-label="任务分类">'+tabs+'</div>'+panels+
            '<details id="homeCatalogTools" class="workspace-tools-management"'+(homeManageOpen?' open':'')+'><summary id="homeCatalogToggle">'+overviewText('manage')+'</summary>'+
            '<div class="workspace-tools-list">'+overviewButton('homeFeatureFavorites','star','favorites')+
            overviewButton('homeFeatureCompare','compare','catalog-compare')+
            overviewButton('homeFeatureViews','sliders','catalog-views')+'</div></details></section>';
    }
    function overview(ready){
        const lead=ready ? '计算工作区' : '材料计算工作台';
        const desc=ready ? '浏览远程文件、跟踪作业，或在本机查看计算结果。' : '在本机查看结构与轨迹、分析计算结果，或通过 SSH 连接计算集群。';
        const local='<button type="button" id="firstLocal">'+glyph('local')+'打开本地工作区</button>';
        const create='<button type="button" id="homeNewStructure">'+glyph('cube')+'新建结构</button>';
        const potential='<button type="button" id="homePotential" data-start="potential-hub" data-home-tip="potential-main" title="'+homeHints['potential-main'][0]+'">'+glyph('layers')+overviewText('potential-main')+'</button>';
        const inputs='<button type="button" id="homeCalculationInputs" data-start="inputs-hub" title="选择 CP2K、VASP 或 LAMMPS，再按任务调整参数。可先导出控制文件，或添加结构打开完整生成器。">'+glyph('fileCode')+overviewText('inputs-main')+'</button>';
        const remote=ready ? '<button type="button" id="resumeFiles">'+glyph('files')+'打开远程文件</button>' :
            '<button type="button" id="first">'+glyph('server')+'添加服务器</button>';
        return '<header class="rdt-home-title"><h1>概览</h1><div class="rdt-home-actions">'+
            '<button id="homeLanguage" type="button" title="切换界面语言">'+glyph('language')+'<span data-rdt-verbatim></span></button>'+
            '<button id="homeCustomize" type="button" title="调整顺序">'+glyph('sliders')+'<span>调整顺序</span></button>'+
            (ready?'<button id="add" type="button" class="primary" aria-label="添加服务器" title="添加服务器">'+glyph('plus')+'<span>添加服务器</span></button>':'')+
            '</div></header>'+
            '<section class="rdt-welcome '+(ready?'returning':'first-use')+'">'+
            '<div class="rdt-hero-copy"><h2>'+lead+'</h2><p>'+desc+'</p><div class="rdt-hero-actions">'+
            (ready ? remote+local+create+inputs+potential : local+create+inputs+potential+remote)+'</div></div>'+
            '<div class="rdt-model"><canvas id="welcomeCrystal" tabindex="0" aria-label="晶体示意图。拖动或用方向键旋转，双击或按 Home 复位。" title="拖动旋转，双击复位"></canvas>'+
            '<button type="button" id="modelSwitch" title="切换示意晶胞" aria-label="切换示意晶胞" aria-describedby="modelName">'+
            '<span id="modelName" data-rdt-verbatim aria-live="polite">ZnS</span>'+glyph('refresh')+'</button>'+
            '<span class="rdt-model-hint">'+glyph('rotate')+'拖动旋转</span></div></section>'+toolStrip();
    }
    // Read only capability and selection booleans; do not inspect or connect to a server.
    function featureContext(){
        if(typeof db==='undefined' || !Array.isArray(db.servers))return {};
        return {remoteConfigured:db.servers.length>0,
            remoteSelected:typeof serverId!=='undefined' && Boolean(serverId) && db.servers.some(server=>server.id===serverId)};
    }
    function loadHomeModel(){
        homeModelRequest ??= import('./workspace-tool-groups.mjs').then(workspace=>{
                // Only group definitions are needed on Overview; do not load the full catalog before a request.
                const model=workspace.buildWorkspaceToolGroups([],{inputAxis:'task'});
                homeModel={model,build:workspace.buildWorkspaceToolGroups,select:workspace.selectWorkspaceToolGroup};
                if (active?.page==='home')languageLabel();
                return homeModel;
            }).catch(()=>{homeModelRequest=undefined;});
        return homeModelRequest;
    }
    function requestCatalog({view,selection,trigger}){
        const owner=active,ticket=++catalogEpoch;
        if(!owner || owner.page==='structure')return;
        function navigate(){
            if(active!==owner || ticket!==catalogEpoch)return;
            if (owner.page==='home') homeReturn={group:homeGroup,trigger:trigger?.id};
            owner.navigate('features');
        }
        void import('./feature-catalog.mjs').then(catalog=>{
            if(active!==owner || ticket!==catalogEpoch)return;
            if (selection) {
                const inputAxis=selection.inputAxis==='engine'?'engine':'task';
                const model=homeModel && (inputAxis==='engine' ? homeModel.build([],{inputAxis}) : homeModel.model);
                const resolved=model && homeModel.select(model,selection);
                catalog.requestFeatureWorkspaceView?.({group:resolved?.group ?? selection.group,
                    subgroup:resolved?.subgroup ?? selection.subgroup ?? 'all',inputAxis});
            } else catalog.requestFeatureView(view);
            navigate();
        }).catch(()=>navigate());
    }
    function openFeatureCatalog(view,trigger){
        if(view && typeof view==='object')requestCatalog({selection:view,trigger});else requestCatalog({view,trigger});
    }
    function receiptAvailable(){
        const available=typeof window.rdtNative?.pickLocal==='function';
        const trigger=document.getElementById('homeRunReceipt'),hint=document.getElementById('homeReceiptUnavailable');
        if(trigger && hint){
            hint.hidden=available;
            if(available){
                trigger.removeAttribute('aria-disabled');trigger.removeAttribute('aria-describedby');
            }else{
                trigger.setAttribute('aria-disabled','true');trigger.setAttribute('aria-describedby',hint.id);
            }
        }
        return available;
    }
    function languageLabel(){
        const label=document.querySelector('#homeLanguage span');
        const en=document.documentElement.lang==='en';
        if(label)label.textContent=en?'中文':'English';
        const root=document.getElementById('homeWorkspaceTools');
        if(!root)return;
        // Hero shortcuts and tool tabs share the same verbatim bilingual labels.
        for(const node of root.parentElement.querySelectorAll('[data-home-copy]')){
            const id=node.dataset.homeCopy;
            const copy=node.closest('[data-home-tool-group]') ? homeModel?.model.groups.find(group=>group.id===id)?.title : undefined;
            node.textContent=(copy ?? homeStrings[id])[+en];
        }
        for(const node of root.querySelectorAll('[data-home-aria]'))node.setAttribute('aria-label',homeStrings[node.dataset.homeAria][+en]);
        for(const node of root.parentElement.querySelectorAll('[data-home-tip]'))node.title=homeHints[node.dataset.homeTip][+en];
        receiptAvailable();
    }
    window.addEventListener('rdt-language-change',languageLabel);
    function connectHome({ready,start,language}){
        releaseHome();
        const signal=(homeListeners=new AbortController()).signal;
        const root=document.getElementById('homeWorkspaceTools');
        const tabs=[...root.querySelectorAll('[data-home-tool-group]')];
        const management=root.querySelector('#homeCatalogTools');
        management.addEventListener('toggle',()=>{homeManageOpen=management.open;},{signal});
        function choose(group,focus=false){
            const selected=tabs.find(tab=>tab.dataset.homeToolGroup===group) ?? tabs[0];
            homeGroup=selected.dataset.homeToolGroup;
            for(const tab of tabs){
                const current=tab===selected;
                tab.setAttribute('aria-selected',String(current));tab.tabIndex=current?0:-1;
                document.getElementById(tab.getAttribute('aria-controls')).hidden=!current;
            }
            if(focus)selected.focus();
            return selected;
        }
        for(const [index,tab] of tabs.entries()){
            tab.addEventListener('click',()=>{catalogEpoch++;choose(tab.dataset.homeToolGroup);},{signal});
            tab.addEventListener('keydown',event=>{
                if(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented || event.isComposing)return;
                const next=({ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1})[event.key];
                if(!Number.isInteger(next))return;
                event.preventDefault();catalogEpoch++;choose(tabs[next].dataset.homeToolGroup,true);
            },{signal});
        }
        const receipt=homeReturn;
        homeReturn=undefined;
        const remembered=choose(receipt?.group ?? homeGroup);
        if(receipt || homeRefreshFocus){
            const target=document.getElementById(receipt?.trigger ?? homeRefreshFocus);
            if(target?.closest('#homeCatalogTools'))document.getElementById('homeCatalogTools').open=true;
            const focus=target?.closest('#homeWorkspaceTools') && !target.closest('[hidden]') ? target : remembered;
            queueMicrotask(()=>{if(root.isConnected && active?.page==='home')focus.focus();});
        }
        homeRefreshFocus=undefined;
        const canvas=document.getElementById('welcomeCrystal');
        if(canvas)disposeCrystal=window.rdtCrystal.attach(canvas);
        document.getElementById('homeLanguage').onclick=language;
        const legacy={
            homeFeatureFavorites:'favorites',homeFeatureCompare:'catalog-compare',homeFeatureViews:'catalog-views',
            homeInputWorkflows:'input-workflows',homeCompareRuns:'wb11-case-batch'
        };
        for(const [id,view] of Object.entries(legacy)){
            document.getElementById(id).onclick=event=>openFeatureCatalog(view,event.currentTarget);
        }
        languageLabel();
        void loadHomeModel();
        for(const btn of root.querySelectorAll('[data-home-workspace]'))
            btn.onclick=()=>openFeatureCatalog({group:btn.dataset.homeWorkspace},btn);
        for(const btn of document.querySelectorAll('#app [data-start]')) btn.onclick=()=>{
            if(btn.dataset.start==='features')openFeatureCatalog({group:'all'},btn);
            else if(btn.dataset.start!=='wb11-result-audit' || receiptAvailable())start(btn.dataset.start);
        };
        if(ready) document.getElementById('resumeFiles').onclick=()=>active.navigate('files');
    }
    // Names are only used to choose a decorative glyph. Keep the real
    // opening, parsing and file validation decisions in the file browser.
    function fileIcon(name,folder,linked){
        if(linked)return 'link';
        if(folder)return 'folder';
        if(/^(?:POSCAR|CONTCAR|XDATCAR|CHGCAR|CHG)(?:$|[._-])|\.(?:ext?xyz|xyz|cif|pdb|vasp|xdatcar|lammpstrj|data|cube|cub)$/i.test(name))return 'cube';
        if(/^(?:DOSCAR|EIGENVAL|PROCAR|OUTCAR|OSZICAR|vasprun\.xml|log\.lammps)(?:$|[._-])|\.(?:log|out|ener|dos|pdos)$/i.test(name))return 'chart';
        if(/^(?:INCAR|KPOINTS)(?:$|[._-])|\.(?:inp|inc|sh|py|json|xml|pbs|slurm|in|job)$/i.test(name))return 'fileCode';
        if(/\.(?:txt|csv|tsv|dat|xlsx?)$/i.test(name))return 'table';
        if(/\.(?:tiff?|png|webp|svg|jpg|jpeg|gif|bmp)$/i.test(name))return 'image';
        if(/\.(?:zip|gz|xz|tgz|tar|7z|bz2)$/i.test(name))return 'archive';
        return 'file';
    }
    function focusDialog(box){
        // Callers may set focus on an input synchronously after creating the sheet.
        queueMicrotask(()=>{
            if(box.isConnected && !box.contains(document.activeElement))box.focus({preventScroll:true});
        });
    }
    // A command can disable its own button while saving, returning focus to
    // the document. Keep Escape and Tab available even in that state. A native
    // child dialog, such as Plot studio, always owns the keyboard while open.
    window.addEventListener('keydown',event=>{
        if(event.defaultPrevented || event.isComposing || !['Escape','Tab'].includes(event.key))return;
        const box=document.querySelector('#modal .sheet');
        if(!box || document.querySelector('dialog[open]'))return;
        if(event.key==='Escape'){
            event.preventDefault();box.querySelector('#closeSheet')?.click();return;
        }
        const items=Array.from(box.querySelectorAll('button,input,select,textarea,[tabindex],a[href]'))
            .filter(e=>e.tabIndex>=0 && !e.matches(':disabled') && e.getClientRects().length);
        const i=items.indexOf(document.activeElement);
        if(!items.length || i===-1 || (event.shiftKey ? i===0 : i===items.length-1)){
                event.preventDefault();(items[event.shiftKey?items.length-1:0]||box).focus();
            }
    });
    function capsHint(input) {
        const note=document.createElement('span');
        note.className='rdt-caps';note.setAttribute('role','status');
        note.hidden=true;note.textContent='大写锁定已开启';
        input.after(note);
        const update=event=>{note.hidden=!event.getModifierState?.('CapsLock');};
        input.addEventListener('keyup',update);input.addEventListener('keydown',update);
        input.addEventListener('blur',()=>{note.hidden=true;});
    }
    window.rdtDesk=Object.freeze({navigate,overview,illustration,connectHome,releaseHome,fileIcon,focusDialog,capsHint,featureContext,openFeatureCatalog});
})();
