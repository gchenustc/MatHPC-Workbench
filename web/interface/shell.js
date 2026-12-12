// Desktop chrome, common commands and the two states of the overview.
(() => {
    'use strict';
    const {glyph,logo}=window.rdtSymbols;
    const pages=[['home','概览'],['files','文件'],['local','本地'],['jobs','作业'],
        ['terminal','终端'],['transfers','传输'],['settings','设置']];
    const railKey='rdt.sidebar.density';
    const narrow=matchMedia('(max-width: 1060px)');
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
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
            '<div class="rdt-rail-pages"></div><div class="rdt-rail-tools">'+
            '<button type="button" class="theme-toggle"></button>'+
            '<button type="button" id="railToggle"></button></div>'+
            '<div class="foot">'+glyph('shield')+'<div><span data-rdt-verbatim></span><span>本地运行 · 数据仅存本机</span></div></div>';
        const list=sidebar.querySelector('.rdt-rail-pages');
        for (const [id,label] of pages) {
            const entry=document.createElement('button');
            entry.type='button';entry.dataset.nav=id;
            entry.title=label;
            entry.innerHTML=glyph(id)+'<span>'+label+'</span>';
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
        const {page,version,dark,toggleTheme}=config;
        if(page!=='home')releaseHome();
        const sidebar=document.getElementById('sidebar') || rail();
        const screen=document.getElementById('app');
        document.body.dataset.workspace=page;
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
        if(page!==previous && !motion.matches && !['structure','reader','terminal'].includes(page))
            screen.animate([{opacity:.68},{opacity:1}],{duration:155,easing:'ease-out'});
        previous=page;
    }
    const tile=(key,icon,name,hint,action)=>'<button type="button" class="rdt-launch" data-start="'+key+'">'+
        '<span class="rdt-launch-mark">'+glyph(icon)+'</span><strong>'+name+'</strong><span class="rdt-launch-hint">'+hint+'</span>'+
        '<span class="rdt-launch-go">'+action+glyph('right')+'</span></button>';
    function overview(ready){
        const lead=ready ? '计算工作区' : '材料计算工作台';
        const desc=ready ? '浏览远程文件、跟踪作业，或在本机查看计算结果。' : '在本机查看结构与轨迹、分析计算结果，或通过 SSH 连接计算集群。';
        const local='<button type="button" id="firstLocal">'+glyph('local')+'打开本地工作区</button>';
        const remote=ready ? '<button type="button" id="resumeFiles">'+glyph('files')+'打开远程文件</button>' :
            '<button type="button" id="first">'+glyph('server')+'添加服务器</button>';
        return '<header class="rdt-home-title"><h1>概览</h1><div class="rdt-home-actions">'+
            '<button id="homeLanguage" type="button" title="切换界面语言">'+glyph('language')+'<span data-rdt-verbatim></span></button>'+
            '<button id="homeCustomize" type="button" title="调整顺序">'+glyph('sliders')+'<span>调整顺序</span></button>'+
            '<button id="add" type="button" class="primary" aria-label="添加服务器" title="添加服务器">'+glyph('plus')+'<span>添加服务器</span></button>'+
            '</div></header>'+
            '<section class="rdt-welcome '+(ready?'returning':'first-use')+'">'+
            '<div class="rdt-hero-copy"><h2>'+lead+'</h2><p>'+desc+'</p><div class="rdt-hero-actions">'+
            (ready ? remote+local : local+remote)+'</div></div>'+
            '<div class="rdt-model"><canvas id="welcomeCrystal" tabindex="0" aria-label="晶体示意图。拖动或用方向键旋转，双击或按 Home 复位。" title="拖动旋转，双击复位"></canvas>'+
            '<span class="rdt-model-hint">'+glyph('rotate')+'拖动旋转</span></div></section>'+
            (ready?'':'<section class="rdt-starters"><h2>快速开始</h2><div class="rdt-launch-grid">'+
                tile('files','cube','结构与轨迹','旋转晶胞、检查原子，或从轨迹中选择一帧。','选择本地文件')+
                tile('folder','chart','计算结果与绘图','打开 VASP、CP2K 或 LAMMPS 算例，关联日志和轨迹。','选择算例目录')+
                tile('settings','server','服务器与作业','设置 SSH 登录方式和默认目录，在作业页选择调度器。','管理服务器')+'</div></section>');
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
        languageLabel();
        for(const btn of document.querySelectorAll('[data-start]')) btn.onclick=()=>start(btn.dataset.start);
        if(ready) document.getElementById('resumeFiles').onclick=()=>active.navigate('files');
    }
    // Names are only used to choose a decorative glyph. Keep the real
    // opening, parsing and file validation decisions in the file browser.
    function fileIcon(name,folder,linked){
        if(linked)return 'link';
        if(folder)return 'folder';
        if(/^(?:POSCAR|CONTCAR|XDATCAR)(?:$|[._-])|\.(?:ext?xyz|xyz|cif|pdb|vasp|xdatcar|lammpstrj|data|cube)$/i.test(name))return 'cube';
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
    window.rdtDesk=Object.freeze({navigate,overview,connectHome,releaseHome,fileIcon,focusDialog,capsHint});
})();
