// Desktop chrome, common commands and the two states of the overview.
(() => {
    'use strict';
    const {glyph,logo}=window.rdtSymbols;
    const pages=[['home','概览'],['files','文件'],['local','本地'],['jobs','作业'],
        ['terminal','终端'],['transfers','传输'],['features','功能'],['settings','设置']];
    const railKey='rdt.sidebar.density';
    const narrow=matchMedia('(max-width: 1060px)');
    let disposeCrystal,active,previous;
    function releaseHome(){
        disposeCrystal?.();disposeCrystal=undefined;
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
        if(page!=='home')releaseHome();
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
    const tile=(key,art,icon,name,hint,action,tip='')=>'<button type="button" class="rdt-launch" data-start="'+key+'"'+
        (tip?' title="'+tip+'"':'')+'>'+illustration(art)+
        '<span class="rdt-launch-mark">'+glyph(icon)+'</span><strong>'+name+'</strong><span class="rdt-launch-hint">'+hint+'</span>'+
        '<span class="rdt-launch-go">'+action+glyph('right')+'</span></button>';
    function overview(ready){
        const lead=ready ? '计算工作区' : '材料计算工作台';
        const desc=ready ? '浏览远程文件、跟踪作业，或在本机查看计算结果。' : '在本机查看结构与轨迹、分析计算结果，或通过 SSH 连接计算集群。';
        const local='<button type="button" id="firstLocal">'+glyph('local')+'打开本地工作区</button>';
        const create='<button type="button" id="homeNewStructure">'+glyph('cube')+'新建结构</button>';
        const inputs='<button type="button" id="homeCalculationInputs" data-start="inputs-hub" title="从结构生成 CP2K、VASP 或 LAMMPS 输入，固定快照后比较 A → B 及差异行上下文。">'+glyph('fileCode')+'计算输入</button>';
        const remote=ready ? '<button type="button" id="resumeFiles">'+glyph('files')+'打开远程文件</button>' :
            '<button type="button" id="first">'+glyph('server')+'添加服务器</button>';
        return '<header class="rdt-home-title"><h1>概览</h1><div class="rdt-home-actions">'+
            '<button id="homeLanguage" type="button" title="切换界面语言">'+glyph('language')+'<span data-rdt-verbatim></span></button>'+
            '<button id="homeCustomize" type="button" title="调整顺序">'+glyph('sliders')+'<span>调整顺序</span></button>'+
            '<button id="homeFeatureFavorites" type="button" title="查看功能收藏，不会打开文件。">'+glyph('star')+'<span>功能收藏</span></button>'+
            '<button id="homeFeatureCompare" type="button" title="在功能页对照用途、使用条件与入口，不会打开文件。">'+glyph('compare')+'<span>功能并排对照</span></button>'+
            '<button id="homeFeatureViews" type="button" title="在功能页保存或应用筛选组合，不保存搜索词。">'+glyph('sliders')+'<span>筛选视图</span></button>'+
            '<button id="homeInputWorkflows" type="button" title="查看新输入工作流、适用条件和真实入口，不读取文件。">'+glyph('fileCode')+'<span>输入生成进阶功能</span></button>'+
            '<button id="add" type="button" class="primary" aria-label="添加服务器" title="添加服务器">'+glyph('plus')+'<span>添加服务器</span></button>'+
            '</div></header>'+
            '<section class="rdt-welcome '+(ready?'returning':'first-use')+'">'+
            '<div class="rdt-hero-copy"><h2>'+lead+'</h2><p>'+desc+'</p><div class="rdt-hero-actions">'+
            (ready ? remote+local+create+inputs : local+create+remote)+'</div></div>'+
            '<div class="rdt-model"><canvas id="welcomeCrystal" tabindex="0" aria-label="晶体示意图。拖动或用方向键旋转，双击或按 Home 复位。" title="拖动旋转，双击复位"></canvas>'+
            '<button type="button" id="modelSwitch" title="切换示意晶胞" aria-label="切换示意晶胞" aria-describedby="modelName">'+
            '<span id="modelName" data-rdt-verbatim aria-live="polite">ZnS</span>'+glyph('refresh')+'</button>'+
            '<span class="rdt-model-hint">'+glyph('rotate')+'拖动旋转</span></div></section>'+
            (ready?'':'<section class="rdt-starters"><div class="rdt-starter-title"><h2>快速开始</h2>'+
                '<button type="button" class="plain small" data-start="features">'+glyph('layers')+'全部功能</button>'+
                '<button type="button" class="plain small" data-start="settings">'+glyph('server')+'管理服务器</button></div><div class="rdt-launch-grid">'+
                tile('structure-hub','files','cube','结构与轨迹','新建晶胞、打开轨迹或生成 NEB 初始路径。','结构工具')+
                tile('results-hub','folder','pulse','计算结果','核对输出、对比算例、热修正与示例。','结果工具',
                    '打开 VASP、CP2K 或 LAMMPS 输出，查看结果并定位原文。')+
                tile('inputs-hub','input','folderOpen','输入与配套文件','生成 CP2K、VASP 或 LAMMPS 输入，比较快照或检查配套文件。','输入工具',
                    '从结构生成 CP2K、VASP 或 LAMMPS 输入，固定快照后比较 A → B 及差异行上下文。')+
                tile('plots-hub','plot','chart','科研绘图','导入数据表、打开图包或绘制反应自由能图。','绘图工具')+'</div></section>');
    }
    // Read only capability and selection booleans; do not inspect or connect to a server.
    function featureContext(){
        if(typeof db==='undefined' || !Array.isArray(db.servers))return {};
        return {remoteConfigured:db.servers.length>0,
            remoteSelected:typeof serverId!=='undefined' && Boolean(serverId) && db.servers.some(server=>server.id===serverId)};
    }
    function openFeatureCatalog(view){
        const owner=active;
        if(!owner || owner.page==='structure')return;
        void import('./feature-catalog.mjs').then(catalog=>{
            if(active!==owner)return;
            catalog.requestFeatureView(view);
            owner.navigate('features');
        }).catch(()=>{if(active===owner)owner.navigate('features');});
    }
    function languageLabel(){
        const label=document.querySelector('#homeLanguage span');
        if(label)label.textContent=document.documentElement.lang==='en'?'中文':'English';
    }
    window.addEventListener('rdt-language-change',languageLabel);
    function connectHome({ready,start,language}){
        releaseHome();
        const canvas=document.getElementById('welcomeCrystal');
        if(canvas)disposeCrystal=window.rdtCrystal.attach(canvas);
        document.getElementById('homeLanguage').onclick=language;
        document.getElementById('homeFeatureFavorites').onclick=()=>openFeatureCatalog('favorites');
        document.getElementById('homeFeatureCompare').onclick=()=>openFeatureCatalog('catalog-compare');
        document.getElementById('homeFeatureViews').onclick=()=>openFeatureCatalog('catalog-views');
        document.getElementById('homeInputWorkflows').onclick=()=>openFeatureCatalog('input-workflows');
        languageLabel();
        for(const btn of document.querySelectorAll('[data-start]')) btn.onclick=()=>start(btn.dataset.start);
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
