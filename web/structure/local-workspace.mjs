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
function preview(container,name,value) {
    const dialog=node('dialog',null,'local-preview'),bar=node('header',null,'row between');
    bar.append(raw('strong',name),button('关闭',()=>dialog.close(),'small','close'));
    dialog.append(bar);
    if (value.truncated) dialog.append(node('p','仅预览文件开头的 256 KiB。','muted'));
    dialog.append(raw('pre',value.text));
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
    const refresh=button('刷新',()=>load(state.folder),'plain','refresh');
    const clear=button('关闭工作区',()=>choose('close'),'plain','close');
    tools.append(files,folder,refresh,clear);
    const helper=node('p','选择目录可同时读取配套文件。只在本机打开，原文件保持不变。','muted local-help');
    helper.dataset.glyph='shield';
    const status=node('p','','local-status');
    status.setAttribute('role','status');
    const desk=node('section',null,'local-desk');
    root.append(tools,helper,status,desk);
    container.append(root);
    let busy=false,request=0;
    function lock(value) {
        busy=value;
        for (const b of [files,folder,refresh,clear]) b.disabled=value;
        desk.inert=value;
        desk.setAttribute('aria-busy',String(value));
    }
    function report(text,error=false) {
        status.hidden=!text;status.textContent=text;status.classList.toggle('issue',error);
    }
    function start(intent) {
        const empty=!state.room;
        clear.hidden=refresh.hidden=empty;
        desk.classList.toggle('empty',empty);
        if (!empty) return load(state.folder,intent);
        report('');
        const intro=node('div',null,'local-intro');
        for (const [icon,title,body,format,kind] of [
            ['cube','结构与轨迹','打开 POSCAR、CIF、XYZ、PDB 或 LAMMPS 结构，编辑工作副本并另存。','POSCAR · CIF · XYZ','files'],
            ['pulse','计算结果','选择 OUTCAR、CP2K 输出或 LAMMPS 日志。可手动指定分析方式。','VASP · CP2K · LAMMPS','files'],
            ['folderOpen','输入与配套文件','多选同一目录内的输入和坐标文件，或打开目录以关联轨迹与重启文件。','INP · INC · RESTART','folder'],
            ['chart','科研绘图','选择数值表后，核对数据列、绘制曲线并导出图像。','DAT · CSV · TSV · .mathpc.zip','table']
        ]) {
            if(kind==='table' && !api.saveChart)continue;
            const card=button('',()=>choose(kind==='table'?'files':kind,kind),'local-launch');
            const mark=node('i');mark.dataset.glyph=icon;mark.setAttribute('aria-hidden','true');
            const guide=node('div');
            guide.append(raw('small',format),node('strong',title),node('p',body,'muted'));
            const arrow=node('i');arrow.dataset.glyph='right';arrow.setAttribute('aria-hidden','true');
            card.dataset.action=icon;
            const art=window.rdtDesk?.illustration?.(({cube:'files',pulse:'folder',folderOpen:'input',chart:'plot'})[icon]);
            if(art)guide.insertAdjacentHTML('afterbegin',art);
            card.append(mark,guide,arrow);intro.append(card);
        }
        desk.replaceChildren(intro);
        if (!pick) report('请在桌面程序中选择本地文件。',true);
    }
    async function choose(kind,intent) {
        if (busy || !pick) return;
        lock(true);
        try {
            const next=await pick(kind);
            if (next?.cancelled || !next) return;
            if (next.error) throw Error(next.error);
            state.room=next.closed ? null : next;
            state.folder='/';state.filter='all';state.query='';state.choices.clear();
        } catch (e) {report(e.message,true);return;}
        finally {lock(false);}
        if (root.isConnected) start(intent);
    }
    async function load(dir,intent) {
        const room=state.room, current=++request;
        report('正在读取本地目录…');lock(true);
        try {
            const result=await rpc('list',{server:room.server,path:dir});
            if (!root.isConnected || state.room!==room || request!==current) return;
            if (dir!==state.folder) {state.query='';state.filter='all';}
            state.folder=dir;
            if(intent==='table' && room.kind==='files') {
                for(const item of result.entries) if(!item.dir && /\.(?:dat|csv|tsv|txt)$/i.test(item.name))
                    state.choices.set(api.join(dir,item.name),'table');
            }
            report(result.truncated ? '目录过大，仅列出前 20000 项。' :
                result.skipped ? '已跳过链接、缺失或无法读取的文件。' : '');
            draw(room,result.entries,result.truncated);
        } catch (e) {
            if (state.room===room && request===current) {desk.replaceChildren();report(e.message,true);}
        } finally {if (request===current) lock(false);}
    }
    async function launch(room,path,kind,size) {
        if (busy) return;
        lock(true);report('');
        try {
            if(kind==='package'){
                const {openLocalPlot}=await import('./plot-open.mjs');
                await openLocalPlot({doc:root.ownerDocument,rpc,server:room.server,path,save:api.saveChart,
                    active:()=>root.isConnected && state.room===room});
                return;
            }
            if (kind==='table') {
                const {showNumericTable}=await import('./figure-studio.mjs');
                if (!root.isConnected) return;
                const data=size>12*1024*1024 ? {size} : await rpc('structureRead',{server:room.server,path});
                if (root.isConnected && state.room===room) showNumericTable(root.ownerDocument,path.split('/').at(-1),data,api.saveChart);
                return;
            }
            if (kind==='preview' || kind==='detect') {
                const value=await rpc('localPreview',{server:room.server,path});
                if (!root.isConnected) return;
                if (kind==='detect') kind=detectLocalLog(value.text);
                if (kind==='preview') return preview(root,path.split('/').at(-1),value);
            }
            await api.open(kind,room.server,path);
        } catch (e) {report(e.message,true);}
        finally {lock(false);}
    }
    function draw(room,entries,truncated) {
        const head=node('div',null,'local-head');
        const trail=node('nav',null,'local-trail');
        const home=button(room.label,()=>load('/'),'plain small','folderOpen');
        home.dataset.rdtVerbatim='';trail.append(home);
        let path='';
        for (const part of state.folder.slice(1).split('/').filter(Boolean)) {
            path+='/'+part;const dir=path;
            const crumb=button(part,()=>load(dir),'plain small');crumb.dataset.rdtVerbatim='';
            trail.append(raw('span','/'),crumb);
        }
        const badge=node('span',room.kind==='folder' ? '仅限所选目录' : '仅限所选文件','local-scope');
        head.append(trail,badge);
        const controls=node('div',null,'local-controls');
        const search=node('input');search.type='search';search.placeholder='筛选文件名';search.value=state.query;
        search.setAttribute('aria-label',search.placeholder);
        const filter=node('select');filter.setAttribute('aria-label','文件分类');
        for (const [value,text] of [['all','全部文件'],['geometry','结构与轨迹'],['analysis','计算结果'],['inputs','CP2K 输入']])
            filter.append(new Option(text,value));
        filter.value=state.filter;
        const count=raw('span','','muted');
        controls.append(search,filter,count);
        if(api.timeline)controls.append(button('算例时间线',()=>api.timeline(room.server,state.folder),'rs-open-timeline','history'));
        if(api.spectra)controls.append(button('材料分析',()=>api.spectra(room.server,state.folder),'rs-open-materials','chart'));
        if(api.campaign && entries.some(e=>!e.dir && !e.link && e.name==='mathpc-batch.json'))
            controls.append(button('批量结果',()=>api.campaign(room.server,state.folder),'rs-open-batch','chart'));
        if (api.summary) controls.append(button('多算例汇总',()=>api.summary(room.server,state.folder,entries,truncated),'case-summary-open','compare'));
        const rows=node('div',null,'local-list');
        const more=button('显示更多',()=>{limit+=100;update();},'plain');
        const guide=node('p','点击文件名打开，或在右侧更改打开方式。DAT、CSV 等数值表可选「科研绘图」。','muted local-guide');
        desk.replaceChildren(head,controls,rows,more,guide);
        let limit=100;
        const list=entries.map(e=>({...e,kind:e.dir ? 'dir' : classify(e.name,api)}))
            .sort((a,b)=>Number(b.dir)-Number(a.dir) || a.name.localeCompare(b.name,undefined,{numeric:true}));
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
                const open=()=>dir ? load(path) : launch(room,path,mode.value,size);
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
    start();
}
