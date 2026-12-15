import {actionIcon} from './analysis-ui.mjs';
import {readAnalysisState} from './analysis-presets.mjs';

const storageKey='rdt.cases.v1';
export const caseKey=(server,path)=>JSON.stringify([server,path]);
export function loadCases(storage) {
    try {return JSON.parse(storage.getItem(storageKey) || '[]').filter(row=>row?.server && row?.path);}
    catch {return [];}
}
export function rememberCase(storage,server,path,patch={}) {
    if (!server || !path) return;
    const key=caseKey(server,path), rows=loadCases(storage),previous=rows.find(row=>row.key===key);
    const next={...previous,server,path,key,updated:Date.now(),...patch};
    try {storage.setItem(storageKey,JSON.stringify([next,...rows.filter(row=>row.key!==key)]
        .sort((a,b)=>Number(b.pinned===true)-Number(a.pinned===true) || b.updated-a.updated).slice(0,100)));}
    catch { /* The calculation still opens when local storage is unavailable. */ }
    return next;
}

export function caseLastAnalysis(storage,row) {
    if (!row?.lastPath) return '';
    const state=readAnalysisState(storage,'rdt.vasp-session.v1:'+JSON.stringify([row.server,row.lastPath]));
    const file=row.lastPath.split('/').at(-1);
    return [file,Number.isSafeInteger(state?.step) ? '上次选中第 '+state.step+' 步' : row.summary].filter(Boolean).join(' · ');
}

import {classifyCaseItem} from './case-ledger.mjs';
const kinds=[
    ['计算输出',/^(OUTCAR|OSZICAR|DOSCAR|EIGENVAL|PROCAR|LOCPOT|CHG|CHGCAR)(?:[._-].+)?$|\.(?:cub|cube)$/i],
    ['结构与轨迹',/^(POSCAR|CONTCAR|XDATCAR)(?:[._-].+)?$/i],
    ['输入参数',/^(INCAR|KPOINTS|POTCAR)(?:[._-].+)?$/i],
    ['作业与日志',/^(?:slurm-\d+\.(?:out|err)|.*\.(?:pbs|sbatch|slurm|log)|stdout|stderr|vasp\.out)$/i]
];
export function classifyCaseFiles(entries) {
    const buckets=kinds.map(([name])=>({name,files:[]}));
    for (const entry of entries) {
        if (entry.dir || entry.link) continue;
        let i=kinds.findIndex(([,pattern])=>pattern.test(entry.name));
        if(i<0)i=({output:0,structure:1,input:2,restart:2,script:3})[classifyCaseItem(entry.name)] ?? -1;
        if (i>=0) buckets[i].files.push(entry);
    }
    for (const {files} of buckets) files.sort((a,b)=>Number(!/^(OUTCAR|CONTCAR|XDATCAR|INCAR)$/.test(a.name))-
        Number(!/^(OUTCAR|CONTCAR|XDATCAR|INCAR)$/.test(b.name)) || (b.modified || 0)-(a.modified || 0) || a.name.localeCompare(b.name));
    return buckets;
}

export function mountCaseOverview(container,{title,path,buckets,current,actions,formatDate,formatSize}) {
    const doc=container.ownerDocument;
    const element=(tag,className,text)=>{
        const node=doc.createElement(tag);if (className) node.className=className;if (text) node.textContent=text;return node;
    };
    function button(name,run,className) {
        const node=element('button',className,name);node.type='button';node.onclick=run;return actionIcon(node,name);
    }
    const root=element('section','vout rdt-case');
    const top=element('div','vout-header'),head=element('div','vout-file'),controls=element('div','vout-actions');
    const location=element('p','vout-path',path);location.title=path;
    const name=element('h1','',title);name.dataset.rdtVerbatim='';
    head.append(name,location);
    const pin=button(current?.pinned ? '取消首页置顶' : '置顶到首页',()=>{
        current=actions.pin(!current?.pinned);
        pin.textContent=current?.pinned ? '取消首页置顶' : '置顶到首页';
        pin.setAttribute('aria-pressed',String(!!current?.pinned));
    });
    pin.setAttribute('aria-pressed',String(!!current?.pinned));
    controls.append(pin,button('刷新算例',actions.refresh),button('打开远程目录',actions.files));
    if (actions.timeline) controls.append(button('算例时间线',actions.timeline,'rs-open-timeline'));
    if (actions.summary) controls.append(button('多算例汇总',actions.summary,'case-summary-open'));
    if (actions.projects) {
        const projects=button('项目库',actions.projects);projects.dataset.rs='case-projects';controls.append(projects);
    }
    top.append(head,controls);
    root.append(top);
    const main=element('section','vout-panel rdt-case-continue');
    const status=element('div','rdt-case-summary');
    status.append(element('h2','',current?.lastPath ? '继续工作' : '快速打开'));
    const last=caseLastAnalysis(doc.defaultView.localStorage,current);
    if (last) status.append(element('strong','',last));
    if (current?.summary && current.summary!==last) status.append(element('p','vout-caption',current.summary));
    const quick=element('div','vout-actions');
    if (current?.lastPath) quick.append(button('继续上次分析',()=>actions.resume(current.lastPath),'primary'));
    const best=buckets[0].files.find(row=>/^OUTCAR$/i.test(row.name)) || buckets[0].files.find(row=>/^OUTCAR[._-]/i.test(row.name));
    const bestFrame=buckets[1].files.find(row=>/^XDATCAR$/i.test(row.name)) || buckets[1].files.find(row=>/^CONTCAR$/i.test(row.name));
    if (best) quick.append(actionIcon(button('分析 '+best.name,()=>actions.open(best.name,true)),'plot'));
    const electronic=buckets[0].files.find(row=>/^(EIGENVAL|DOSCAR|LOCPOT)$/i.test(row.name));
    if (electronic) quick.append(button('能带与态密度',()=>actions.open(electronic.name)));
    if (bestFrame) {
        const view=actionIcon(button('查看 ',()=>actions.open(bestFrame.name)),'open-frame');
        const filename=element('span','',bestFrame.name);filename.dataset.rdtVerbatim='';
        view.append(filename);quick.append(view);
    }
    quick.append(button('查看作业',actions.jobs));
    main.append(status,quick);root.append(main);

    const grid=element('div','rdt-case-grid');
    for (const [index,group] of buckets.entries()) {
        const card=element('section','vout-panel'),list=element('div','rdt-case-rows');
        const heading=element('h2','',group.name);
        const level=element('span','rdt-case-count',String(group.files.length));
        heading.dataset.glyph=['chart','cube','sliders','jobs'][index] || 'files';
        heading.append(level);
        card.append(heading,list);
        if (!group.files.length) list.append(element('p','vout-caption','此目录尚无相关文件。'));
        function fileRow(entry) {
            const row=button('',()=>actions.open(entry.name),'rdt-case-row');
            row.dataset.rdtVerbatim='';
            row.title=entry.name;
            row.append(element('strong','',entry.name),
                element('span','vout-caption',[formatSize(entry.size),entry.modified ? formatDate(entry.modified) : ''].filter(Boolean).join(' · ')));
            return row;
        }
        list.append(...group.files.slice(0,3).map(fileRow));
        if (group.files.length>3) {
            const extra=element('details','rdt-case-extra');
            extra.append(element('summary','','其余 '+(group.files.length-3)+' 个文件'),...group.files.slice(3).map(fileRow));
            list.append(extra);
        }
        grid.append(card);
    }
    root.append(grid);container.replaceChildren(root);
}
