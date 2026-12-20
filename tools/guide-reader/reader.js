'use strict';
const book = JSON.parse(document.getElementById('guide').textContent);
const $ = id => document.getElementById(id);
const all = (selector, parent=document) => [...parent.querySelectorAll(selector)];
const el = (type, className, value) => {
    const node = document.createElement(type);
    if (className) node.className = className;
    if (value != null) node.textContent = value;
    return node;
};
let lang, current, pages, outline, position, active;
const zh = () => lang === 'zh';
const tr = (a,b) => zh() ? a : b;
const home = 'workbench-256';
const pinned = [
    [home,'开始使用','Get started'],
    ['control-first','准备计算输入','Prepare inputs'],
    ['choose-run-outputs','首次计算要输出什么','Choose your outputs'],
    ['energy-290','通用势 · 能量与力','Potentials · Energy & forces'],
    ['potential-checks','通用势实测','Model benchmarks'],
    ['lammps-units','LAMMPS 单位','LAMMPS units'],
    ['cp2k-convergence','CP2K 收敛对照','CP2K convergence'],
    ['upgrade','安装与升级','Install and update']
];
const topic = id => pages.find(p=>p.key===book.dest[id]);
const address = (id, locale=lang) => '#'+locale+'/'+id;
function link(id, value, cl='') {
    if (!Object.hasOwn(book.dest,id)) throw Error('Unknown topic '+id);
    const a = el('a',cl,value);
    a.href=address(id);
    if (id===active || id===current.key) a.setAttribute('aria-current','page');
    return a;
}
function localize() {
    document.documentElement.lang=tr('zh-CN','en');
    document.title=current.title+' · MatHPC Workbench';
    $('skip').textContent=tr('跳到正文','Skip to topic');
    $('edition').textContent=tr('图文手册','User guide')+'  /  '+book.version;
    $('menu').setAttribute('aria-label',tr('打开目录','Open contents'));
    $('lang').textContent=tr('English','简体中文');
    $('lang').lang=tr('en','zh-CN');
    $('print').textContent=tr('打印本节','Print topic');
    $('find').querySelector('span').textContent=tr('搜索手册','Search guide');
    $('find').setAttribute('aria-label',tr('搜索手册','Search guide'));
    $('searchTitle').textContent=tr('搜索全部章节','Search all topics');
    $('query').placeholder=tr('试试 DOSCAR、时间步、外压…','Try DOSCAR, time step, pressure…');
    $('query').setAttribute('aria-label',$('searchTitle').textContent);
    $('links').setAttribute('aria-label',tr('手册目录','Contents'));
    $('railnote').textContent=tr('正文和截图可离线查看。带 ↗ 的链接需联网。','Text and images work offline. Links marked ↗ need a connection.');
    $('foot').textContent='MatHPC Workbench  '+book.version+'   /   '+tr('图文操作手册','Illustrated user guide');
    all('button.close').forEach(b=>b.setAttribute('aria-label',tr('关闭','Close')));
    document.querySelector('.brand').href=address(home);
}
function navigation() {
    const nav=$('links');
    nav.replaceChildren(el('div','eyebrow',tr('常用任务','Quick access')));
    for (const [id,cn,en] of pinned) nav.append(link(id,tr(cn,en),'pin'));
    nav.append(el('div','eyebrow gap',tr('所有章节','All chapters')));
    const here=outline[position];
    let group;
    for (const p of pages) {
        if (p.level===2) {
            group=el('details','chapter');
            group.open=p===here;
            group.append(el('summary','',p.title));
            nav.append(group);
            group.append(link(p.key,tr('本章导览','Chapter overview'),'chapter-start'));
        } else group.append(link(p.key,p.title,'sub'+p.level));
    }
    const crumb=$('crumb');
    crumb.replaceChildren(link(home,tr('手册','Guide')));
    if (here!==current) crumb.append(el('span','','/'),link(here.key,here.title));
    if (here===current) crumb.append(el('span','','/'),el('span','',tr('章节导览','Overview')));
    crumb.append(el('span','counter',(position+1)+' / '+pages.length));
    const adjacent=$('next');
    adjacent.replaceChildren();
    for (const dir of [-1,1]) {
        const p=pages[position+dir];
        if (!p) continue;
        const a=link(p.key,null,dir<0?'prev':'forward');
        a.append(el('small','',dir<0?tr('← 上一节','← Previous'):tr('下一节 →','Next →')),el('b','',p.title));
        adjacent.append(a);
    }
    const item=nav.querySelector('[aria-current]');
    if (item) $('rail').scrollTop=item.classList.contains('pin')?0:Math.max(0,item.offsetTop-110);
}
function openTopic(focus=true) {
    const parts=location.hash.slice(1).split('/');
    lang=parts[0]==='zh'?'zh':'en';
    const key=parts.at(-1);
    active=Object.hasOwn(book.dest,key)?key:home;
    pages=book[lang];
    let h;
    outline=pages.map(p=>p.level===2?(h=p):h);
    current=topic(active);
    position=pages.indexOf(current);
    localize();
    navigation();
    const content=$('content');
    const title=el('h1','',current.title);
    const body=el('article','prose');
    body.innerHTML=current.html;
    content.replaceChildren(title,body);
    all('a[href^="#"]',body).forEach(a=>{
        const id=a.hash.slice(1);
        if (Object.hasOwn(book.dest,id)) a.href=address(id);
    });
    all('.scroll',body).forEach(sc=>{
        sc.setAttribute('tabindex','0');
        sc.setAttribute('role','region');
        sc.setAttribute('aria-label',all('th',sc).map(c=>c.textContent).join(' · ')||current.title);
    });
    all('.view',body).forEach(n=>n.title=tr('放大截图','Enlarge screenshot'));
    content.className=current.key===home?'landing':'';
    if (current.key===home) {
        const steps=body.querySelector('table');
        steps.classList.add('steps');
        all('tbody tr',steps).forEach((row,i)=>{
            const a=row.querySelector('a');
            const td=row.cells[0];
            td.replaceChildren(el('span','stepno',String(i+1).padStart(2,'0')),a);
        });
        const quick=el('div','quick');
        for(const [k,a,b] of [['cp2k-lab-290','CP2K 输入实验室','CP2K input lab'],
            ['vasp-files','VASP 输入','VASP inputs'],['lammps-workflow-290','LAMMPS 组合模拟','LAMMPS workflows'],
            ['task-finder','按任务查找 →','Find a task →']]) quick.append(link(k,tr(a,b)));
        body.append(quick);
    }
    if (current.key==='lammps-units') unitCheck(body);
    if (current.key==='potential-checks') benchmarks(body);
    if (current.key==='choose-run-outputs') {
        const table=body.querySelector('table');
        table.classList.add('choices');
        const titles=all('th',table).map(th=>th.textContent);
        for (const td of all('td',table)) td.dataset.column=titles[td.cellIndex];
    }
    const dest=active!==current.key?$(active):null;
    if (focus) $('current').focus({preventScroll:true});
    window.scrollTo(0,0);
    if (dest) dest.scrollIntoView({block:'start'});
    updateProgress();
}
function unitCheck(body) {
    const box=el('section','tool');
    box.append(el('h2','',tr('换个数值核对','Check another value')));
    const modeLabel=el('label','',tr('换算方向','Convert'));
    const mode=el('select');
    mode.append(el('option','',tr('脚本数值 → GPa','Script value → GPa')),
                el('option','',tr('GPa → 脚本数值','GPa → Script value')));
    modeLabel.append(mode);
    const label=el('label'), textLabel=el('span');
    label.append(textLabel);
    const labelText=()=>textLabel.textContent=mode.selectedIndex
        ?tr('目标压力 (GPa)','Target pressure (GPa)')
        :tr('在 NPT 脚本中输入的压力','Pressure value in the NPT script');
    labelText();
    const field=el('input');
    field.type='number';field.step='any';field.value='10000';field.id='pressure';
    label.append(field);
    const outputs=el('output','pair');
    outputs.setAttribute('for','pressure');
    function calculate() {
        outputs.replaceChildren();
        const val=field.valueAsNumber;
        if (!Number.isFinite(val)) {
            outputs.append(el('p','',tr('请输入有限的数值。','Enter a finite value.')));
            return;
        }
        for(const [name,unit,k] of [['metal','bar',0.0001],['real','atm',0.000101325]]) {
            const line=el('div');
            const reverse=mode.selectedIndex===1;
            const pressure=reverse?val/k:val*k;
            const text=!Number.isFinite(pressure)||val!==0&&pressure===0
                ?tr('超出显示范围','Out of range')
                :Number(pressure.toPrecision(10))+' '+(reverse?unit:'GPa');
            line.append(el('span','',name+' · '+val+' '+(reverse?'GPa':unit)),el('strong','',text));
            outputs.append(line);
        }
    }
    const entries=[field.value,'1'];
    field.addEventListener('input',()=>{
        entries[mode.selectedIndex]=field.value;
        calculate();
    });
    mode.addEventListener('change',()=>{
        labelText();
        field.value=entries[mode.selectedIndex];
        calculate();
    });
    box.append(modeLabel,label,outputs,el('small','',tr('仅供换算。不会改动脚本，lj 需另定尺度。','For comparison only. Your script stays unchanged. Reduced lj units need separate scales.')));
    calculate();
    body.querySelector('.scroll').after(box);
}
function benchmarks(body) {
    const table=body.querySelector('table');
    const rows=all('tbody tr',table).map(r=>Array.from(r.cells,c=>c.textContent.trim()));
    const chart=el('section','tool');
    const label=el('label','',tr('比较误差','Compare errors'));
    const metric=el('select');
    for(const th of all('th',table).slice(2)) metric.append(el('option','',th.textContent));
    const plot=el('div','bars');
    plot.setAttribute('aria-live','polite');
    function draw() {
        const i=2+metric.selectedIndex;
        printMetric.textContent=metric.selectedOptions[0].textContent;
        const max=Math.max(...rows.map(r=>Number(r[i])));
        plot.replaceChildren();
        let title;
        for(const r of rows) {
            if (r[0]!==title) {
                plot.append(el('h3','',r[0]));
                title=r[0];
            }
            const line=el('div','barline');
            const track=el('span','track');
            const bar=el('i');
            bar.style.width=(max?100*Number(r[i])/max:0)+'%';
            track.append(bar);
            line.append(el('b','',r[1]),track,el('span','',r[i]));
            plot.append(line);
        }
    }
    const printMetric=el('span','print-label');
    label.append(metric,printMetric);
    chart.append(label,plot,el('small','',tr('横条越短，平均误差越小。两组使用同一比例尺，样本组成不同。','Shorter bars indicate smaller errors. The two sets share a scale but contain different samples.')));
    metric.addEventListener('change',draw);
    draw();
    body.querySelector('.scroll').before(chart);
}

const index={};
function plain(s) {
    return s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
}
function search() {
    const query=plain($('query').value);
    const words=query.split(' ').filter(Boolean);
    const container=$('matches');
    container.replaceChildren();
    if(!words.length) {
        $('count').textContent=tr('常用任务','Quick access');
        for (const [id,cn,en] of pinned) container.append(link(id,tr(cn,en)));
        return;
    }
    if (!index[lang]) index[lang]=pages.map(p=>{
        const node=document.createElement('template');
        node.innerHTML=p.html;
        all('img',node.content).forEach(im=>im.remove());
        all('td,th',node.content).forEach(cell=>cell.append(' '));
        const text=node.content.textContent.replace(/\s+/g,' ').trim();
        return {p,title:plain(p.title),body:plain(text),text};
    });
    const hits=[];
    for (const {p,title,body,text} of index[lang]) {
        if(!words.every(w=>title.includes(w)||body.includes(w))) continue;
        const score=words.filter(w=>title.includes(w)).length+(title.includes(query)?4:0);
        const offset=Math.max(0,Math.max(...words.map(w=>body.indexOf(w)))-tr(19,43));
        hits.push({p,score,fragment:(offset>0?'…':'')+text.slice(offset,offset+tr(74,156))});
    }
    hits.sort((a,b)=>b.score-a.score);
    $('count').textContent=hits.length ? tr('找到 '+hits.length+' 节',hits.length+' matching topics')
        : tr('没有匹配内容。请试试文件名或更短的关键词。','No match. Try a filename or a shorter term.');
    for (const {p,fragment} of hits) {
        const a=link(p.key,p.title);
        a.append(el('small','',fragment));
        container.append(a);
    }
    container.scrollTop=0;
}
function showSearch() {
    toggleMenu(false);
    $('searchDialog').showModal();
    $('query').focus();
    $('query').select();
    search();
}
function toggleMenu(on) {
    $('menu').setAttribute('aria-expanded',String(on));
    $('rail').classList.toggle('open',on);
    $('shade').hidden=!on;
    document.body.classList.toggle('overlay',on);
    $('current').inert=on;
    $('menu').setAttribute('aria-label',on?tr('收起目录','Close contents'):tr('打开目录','Open contents'));
    if (on) {
        const a=$('links').querySelector('[aria-current]');
        a?.focus({preventScroll:true});
        if(a) $('rail').scrollTop=a.classList.contains('pin')?0:Math.max(0,a.offsetTop-90);
    }
}
function scaleImage(zoom) {
    $('viewport').classList.toggle('full',zoom);
    $('zoom').textContent=zoom?tr('适合窗口','Fit'):tr('原图','Actual size');
    $('viewport').scrollTo(0,0);
}
function showImage(button) {
    const img=button.querySelector('img');
    const title=img?img.alt:button.textContent;
    $('picture').alt=title;
    $('caption').textContent=title;
    $('picture').src=img?img.src:button.href;
    scaleImage(false);
    $('photoDialog').showModal();
}
function updateProgress() {
    const max=document.documentElement.scrollHeight-innerHeight;
    $('progress').style.width=(max<=1?100:Math.max(0,Math.min(100,100*scrollY/max)))+'%';
}
$('query').oninput=search;
$('query').onkeydown=e=>{
    const first=$('matches').querySelector('a');
    if (first && e.key==='Enter' && !e.isComposing) {
        e.preventDefault();
        first.click();
    }
};
$('searchDialog').addEventListener('keydown',e=>{
    if (e.isComposing) return;
    // A native search field can consume Escape to clear the query before closing.
    if (e.key==='Escape') {
        e.preventDefault();
        $('searchDialog').close();
        return;
    }
    if (e.key==='ArrowDown'||e.key==='ArrowUp') {
        e.preventDefault();
        const nodes=[$('query'),...all('#matches a')];
        const i=nodes.indexOf(document.activeElement);
        nodes[(i+nodes.length+(e.key==='ArrowUp'?-1:1))%nodes.length].focus();
    }
});
$('find').onclick=showSearch;
$('menu').onclick=()=>toggleMenu(!$('rail').classList.contains('open'));
$('shade').onclick=()=>{toggleMenu(false);$('menu').focus()};
$('lang').onclick=()=>{
    $('query').value='';
    location.hash=address(active,zh()?'en':'zh');
};
$('print').onclick=()=>{
    all('article img').forEach(img=>img.loading='eager');
    Promise.allSettled(all('article img').map(img=>img.decode())).then(()=>window.print());
};
$('zoom').onclick=$('picture').onclick=()=>scaleImage(!$('viewport').classList.contains('full'));
$('photoDialog').onclose=()=>$('picture').removeAttribute('src');
document.addEventListener('click',e=>{
    const dlg=e.target.closest('dialog');
    if (dlg && (e.target.closest('.close')||e.target===dlg && (e.clientX<dlg.getBoundingClientRect().left ||
            e.clientX>dlg.getBoundingClientRect().right || e.clientY<dlg.getBoundingClientRect().top ||
            e.clientY>dlg.getBoundingClientRect().bottom))) {
        dlg.close();
        return;
    }
    const image=e.target.closest('.view,.photo');
    if (image&&!e.ctrlKey&&!e.metaKey) {
        e.preventDefault();
        showImage(image);
        return;
    }
    const a=e.target.closest('a[href^="#"]');
    if(!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if(a.id==='skip') {
        e.preventDefault();
        toggleMenu(false);
        $('current').focus();
        return;
    }
    if (dlg) dlg.close();
    toggleMenu(false);
    if(a.hash===location.hash) {
        e.preventDefault();
        openTopic();
    }
});
document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]')||e.isComposing||e.altKey||e.ctrlKey||e.metaKey) return;
    if(e.key==='Escape' && !$('shade').hidden) $('shade').click();
    if(e.key==='/' && !e.target.closest('input,textarea,select')) {
        e.preventDefault();
        showSearch();
    }
});
window.addEventListener('hashchange',()=>{
    all('dialog[open]').forEach(d=>d.close());
    toggleMenu(false);
    openTopic();
});
window.addEventListener('resize',()=>{
    if(innerWidth>880) toggleMenu(false);
    updateProgress();
});
window.addEventListener('beforeprint',()=>{
    all('article img').forEach(img=>img.loading='eager');
});
window.addEventListener('scroll',updateProgress,{passive:true});
history.scrollRestoration='manual';
openTopic(false);
