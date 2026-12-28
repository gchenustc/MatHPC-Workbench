'use strict';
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
    ['task-atlas','任务图鉴','Task atlas'],
    ['control-first','准备计算输入','Prepare inputs'],
    ['choose-run-outputs','首次计算要输出什么','Choose your outputs'],
    ['energy-290','通用势计算工作台','ML potential workbench'],
    ['potential-checks','通用势实测','Model benchmarks'],
    ['lammps-units','LAMMPS 单位','LAMMPS units'],
    ['cp2k-convergence','CP2K 收敛对照','CP2K convergence'],
    ['upgrade','安装与升级','Install and update']
];

const book={version:document.querySelector('meta[name="guide-version"]').content,dest:Object.create(null)};
for(const locale of ['en','zh']) {
    const sections=$('topics-'+locale).content.children;
    book[locale]=Array.from(sections,section=>{
        const heading=section.firstElementChild;
        const key=section.id;
        for(const name of [key,...(section.dataset.aliases||'').split(' '),...all('[id]',section).map(x=>x.id)]) {
            if(name) book.dest[name]=key;
        }
        heading.remove();
        return {key,level:Number(heading.tagName[1]),title:heading.textContent,section};
    });
}
const topic = id => pages.find(p=>p.key===book.dest[id]);
const address = (id, locale=lang) => '#'+locale+'/'+id;
const isAtlas=()=>current.key===home || current.key==='task-atlas';
function link(id, value, cl='') {
    if (!Object.hasOwn(book.dest,id) && id!=='gallery') throw Error('Unknown topic '+id);
    const a=el('a',cl,value);
    a.href=address(id);
    if (id===active || id===current.key) a.setAttribute('aria-current','page');
    return a;
}
function control(label,cl,fn) {
    const button=el('button',cl,label);
    button.onclick=fn;
    return button;
}
function localize() {
    document.documentElement.lang=tr('zh-CN','en');
    document.title=(isAtlas()?tr('操作图鉴','Illustrated guide'):current.title)+' · MatHPC Workbench';
    $('skip').textContent=tr('跳到正文','Skip to topic');
    $('tabs').setAttribute('aria-label',tr('阅读方式','Browse the guide'));
    $('home').textContent=tr('任务图鉴','Task atlas');
    $('home').href=document.querySelector('.brand').href=address(home);
    $('menu').textContent=tr('章节目录','Contents');
    $('gallery').textContent=tr('截图集','Screenshots');
    $('gallery').href=address('gallery');
    for(const tab of $('tabs').children) tab.removeAttribute('aria-current');
    $(isAtlas()?'home':active==='gallery'?'gallery':'menu').setAttribute('aria-current','page');
    $('catalogTitle').textContent=tr('全部章节','Table of contents')+'  ·  '+pages.length;
    $('lang').textContent=tr('English','简体中文');
    $('lang').lang=tr('en','zh-CN');
    $('print').textContent=tr('打印本页','Print page');
    $('print').hidden=active==='gallery';
    $('top').setAttribute('aria-label',tr('回到顶部','Back to top'));
    $('find').querySelector('span').textContent=tr('搜索图鉴','Search');
    $('find').setAttribute('aria-label',tr('搜索图鉴','Search the guide'));
    $('searchTitle').textContent=tr('搜索全部章节','Search all topics');
    $('query').placeholder=tr('输入功能、参数或文件名，如 DOSCAR','Try a tool, parameter or filename such as DOSCAR');
    $('query').setAttribute('aria-label',$('searchTitle').textContent);
    $('chapters').setAttribute('aria-label',tr('章','Chapters'));
    $('links').setAttribute('aria-label',tr('节','Topics'));
    $('next').setAttribute('aria-label',tr('翻页','Turn the page'));
    $('before').setAttribute('aria-label',tr('上一张','Previous image'));
    $('after').setAttribute('aria-label',tr('下一张','Next image'));
    $('foot').textContent='MatHPC Workbench  '+book.version+'   /   '+tr('图文操作手册','Illustrated guide');
    all('button.close').forEach(b=>b.setAttribute('aria-label',tr('关闭','Close')));
}
function showCatalog() {
    const chapters=$('chapters'), links=$('links');
    chapters.replaceChildren();
    const groups=pages.filter(p=>p.level===2);
    const start=outline[position]||pages[0];
    function showGroup(group) {
        Array.from(chapters.children,(btn,i)=>btn.setAttribute('aria-pressed',groups[i]===group));
        links.replaceChildren();
        for (let i=pages.indexOf(group); i<pages.length && outline[i]===group; i++) {
            const p=pages[i];
            const a=link(p.key,p.title,'sub'+p.level);
            a.append(el('span','page-num',String(i+1).padStart(3,'0')));
            links.append(a);
        }
        links.scrollTop=0;
    }
    for(const group of groups) chapters.append(control(group.title,'',()=>showGroup(group)));
    showGroup(start);
    $('catalog').showModal();
    chapters.querySelector('[aria-pressed="true"]').scrollIntoView({block:'nearest'});
    const a=links.querySelector('[aria-current]')||links.firstElementChild;
    a.focus({preventScroll:true});
    a.scrollIntoView({block:'nearest'});
}
function navigation() {
    const crumb=$('crumb'),adjacent=$('next');
    crumb.replaceChildren();
    adjacent.replaceChildren();
    if(isAtlas() || active==='gallery')return;
    const here=outline[position];
    crumb.append(link(home,tr('任务图鉴','Task atlas')),el('span','','›'));
    if (here!==current) crumb.append(link(here.key,here.title));
    else crumb.append(control(tr('章节目录','Contents'),'',showCatalog));
    crumb.append(el('span','counter',(position+1)+' / '+pages.length));
    for (const dir of [-1,1]) {
        const p=pages[position+dir];
        if (!p) continue;
        const a=link(p.key,null,dir<0?'prev':'forward');
        a.append(el('small','',dir<0?tr('← 上一节','← Previous'):tr('下一节 →','Next →')),el('b','',p.title));
        adjacent.append(a);
    }
}
const taskGlyphs = {
    'calculation-input-builders':'<path d="M4 10 21 3l19 7-18 8zM4 17l18 8 18-8M4 24l18 8 18-8"/><path class="high" d="M4 31l18 8 18-8M13 10l8-3 9 3-8 4z"/>',
    'energy-290':'<path d="m8 26 13-15 14 8-9 16zM8 26l27-7M21 11l5 24"/><g class="node"><circle cx="8" cy="26" r="4"/><circle cx="21" cy="11" r="5"/><circle cx="26" cy="35" r="4"/></g><circle class="high node" cx="35" cy="19" r="5"/>',
    compare:'<path d="m5 13 11-6 11 6v13l-11 6-11-6ZM5 13l11 6 11-6m-11 6v13"/><path class="high" d="m17 19 11-6 11 6v13l-11 6-11-6zM17 19l11 6 11-6M28 25v13"/>',
    view:'<circle cx="22" cy="22" r="16" stroke-dasharray="3 4"/><path d="M6 32l16-10V3m-4 5 4-5 4 5M7 25l-1 7 7 1"/><path class="high" d="m22 22 16 9-1-7m1 7-7 2"/><circle class="node" cx="22" cy="22" r="3.5"/>',
    'calculation-review-281':'<path d="M5 6v30h35M9 28l7-11 6 6 14-14"/><path class="high" d="M9 32l8-6 6 4 14-11"/><circle class="node high" cx="37" cy="19" r="3"/>',
    terminal:'<rect x="4" y="8" width="36" height="28" rx="3"/><path d="M4 15h36M9 11.5h2m3 0h2"/><path class="high" d="m11 21 5 5-5 5m10-1h10"/>'
};

// A thumbnail may come from a step in the target chapter.
const covers={
    'calculation-input-builders':['calculation-input-builders',5],
    'energy-290':['potential-md-guide',1],
    compare:['compare',1], view:['view',3],
    'calculation-review-281':['vasp-dos-grid-check',0], terminal:['terminal',0]
};
function thumbnail(img) {
    const copy=img.cloneNode();
    copy.alt='';
    copy.loading='eager';
    return copy;
}
function taskAtlas(content,body) {
    const hero=el('div','atlas-hero'),copy=el('div','atlas-copy');
    const backdrop=el('img','coast');
    backdrop.src='images/guide-crystal-coast.png';
    backdrop.alt='';
    backdrop.fetchPriority='high';
    const start=control(tr('快速上手','Quick start'),'gold',()=>{
        const steps=$('firstSteps');
        steps.focus({preventScroll:true});
        steps.scrollIntoView({block:'start'});
    });
    const actions=el('div','hero-actions');
    actions.append(start,link('upgrade',tr('安装与升级','Install & update'),'aqua'));
    copy.append(el('span','edition','MatHPC Workbench   ·   v'+book.version),
        el('h1','',tr('材料计算操作图鉴','Materials simulation guide')),actions);
    hero.append(backdrop,copy);
    const bar=el('div','shelf');
    bar.append(el('h2','',tr('常用任务','Popular tasks')),
        link('task-finder',tr('按任务查找 →','Find more tasks →')));
    const grid=el('div','atlas-cards');
    const rows=all('tbody tr',topic('task-atlas').section);
    for(const [i,row] of rows.entries()) {
        const [task,lead,check]=row.cells;
        const anchor=task.querySelector('a'),id=anchor.getAttribute('href').slice(1);
        const card=el('section','atlas-card'), go=link(id,null,'atlas-go');
        const [step,n]=covers[id];
        const screen=all('img',topic(step).section)[n];
        const cover=el('div','cover');
        cover.append(thumbnail(screen),el('span','atlas-no',String(i+1).padStart(2,'0')));
        const head=el('div','atlas-head');
        head.innerHTML='<svg viewBox="0 0 44 44" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">'+taskGlyphs[id]+'</svg>';
        head.append(el('b','',anchor.textContent),el('span','arrow','›'));
        go.append(cover,head,el('span','atlas-lead',lead.textContent));
        const details=el('details','atlas-check'),label=el('summary','',tr('如何核对','Check your work'));
        label.setAttribute('aria-label',anchor.textContent+' · '+label.textContent);
        const info=el('div');
        info.append(...check.cloneNode(true).childNodes);
        details.append(label,info);
        card.append(go,details);
        grid.append(card);
    }
    // Quick start and task atlas share the landing page, including the four steps.
    const intro=el('section','intro');
    intro.id='firstSteps';
    intro.tabIndex=-1;
    const quick=el('nav','quick');
    for(const [k,a,b] of [['cp2k-lab-290','CP2K 输入实验室','CP2K input lab'],
        ['vasp-files','VASP 输入','VASP inputs'],['lammps-workflow-290','LAMMPS 组合模拟','LAMMPS workflows'],
        ['potential-checks','通用势实测','Model benchmarks'],['help','常见故障','Troubleshooting']]) {
        quick.append(link(k,tr(a,b)));
    }
    // Opening links and the edition are already present in the navigation and masthead.
    for(const p of all('.guide-nav',body)) p.remove();
    const steps=body.querySelector('table');
    steps.classList.add('steps');
    all('tbody tr',steps).forEach((row,i)=>{
        const a=row.querySelector('a');
        row.cells[0].replaceChildren(el('span','stepno',String(i+1).padStart(2,'0')),a);
    });
    intro.append(el('h2','',topic(home).title),body,quick);
    content.replaceChildren(hero,bar,grid,intro);
}

const galleries={},galleryFilters={};
let photos=[],photoIndex=0;
function screenshots() {
    if(!galleries[lang]) {
        const seen=new Set(),list=[];
        for (const [i,p] of pages.entries()) {
            for (const node of all('img,.photo',p.section)) {
                const src=node.getAttribute('src')||node.getAttribute('href');
                if(seen.has(src))continue;
                seen.add(src);
                list.push({src,alt:node.alt||node.textContent.trim(),p,chapter:outline[i]});
            }
        }
        galleries[lang]=list;
    }
    return galleries[lang];
}
function gallery(content) {
    const photos=screenshots();
    const picker=el('select');
    picker.setAttribute('aria-label',tr('按章筛选','Filter by chapter'));
    const groups=[...new Set(photos.map(x=>x.chapter))];
    const title=el('h1','',tr('截图集','Screenshots'));
    const header=el('div','shelf'),items=el('div','gallery-grid');
    const total=el('span','total');
    total.setAttribute('role','status');
    const field=el('input');
    field.type='search';
    field.placeholder=tr('搜索图注或章节','Search captions or topics');
    field.setAttribute('aria-label',field.placeholder);
    picker.append(new Option(tr('全部章节','All chapters'),''));
    for(const g of groups) picker.append(new Option(g.title,g.key));
    // Returning from an illustration's chapter should keep the same results.
    const filters=galleryFilters[lang]??={group:'',query:''};
    picker.value=filters.group;
    field.value=filters.query;
    header.append(title,total,picker,field);
    function draw() {
        filters.group=picker.value;
        filters.query=field.value;
        items.replaceChildren();
        const words=plain(field.value).split(' ');
        const matches=photos.filter(x=>(!picker.value || x.chapter.key===picker.value) &&
            words.every(w=>plain(x.alt+' '+x.p.title+' '+x.chapter.title).includes(w)));
        total.textContent=tr(matches.length+' 张',matches.length+' images');
        if(!matches.length) items.append(el('p','empty',tr('未找到截图，请更换章节或关键词。','Try a different chapter or keyword.')));
        for (const x of matches) {
            const tile=el('section','tile');
            const show=el('button','view'),img=el('img');
            img.alt=x.alt;
            img.loading='lazy';
            img.decoding='async';
            img.src=x.src;
            show.setAttribute('aria-haspopup','dialog');
            show.title=tr('放大截图','Enlarge screenshot');
            show.append(img,el('span','',x.alt));
            tile.append(show,link(x.p.key,x.p.title+' →'));
            items.append(tile);
        }
    }
    field.oninput=picker.onchange=draw;
    content.replaceChildren(header,items);
    draw();
}
function openTopic(focus=true) {
    const parts=location.hash.slice(1).split('/');
    lang=parts[0]==='zh'?'zh':'en';
    const key=parts.at(-1);
    active=Object.hasOwn(book.dest,key)||key==='gallery'?key:home;
    pages=book[lang];
    let h;
    outline=pages.map(p=>p.level===2?(h=p):h);
    current=active==='gallery'?{key:active,title:tr('截图集','Screenshots')}:topic(active);
    position=pages.indexOf(current);
    localize();
    navigation();
    const content=$('content');
    content.className=isAtlas()?'landing':active==='gallery'?'gallery':'topic';
    if(active==='gallery') gallery(content);
    else {
        const body=el('article','prose');
        body.append(...(isAtlas()?topic(home):current).section.cloneNode(true).childNodes);
        if(isAtlas()) taskAtlas(content,body);
        else content.replaceChildren(el('h1','',current.title),body);
        all('a[href^="#"]',content).forEach(a=>{
            const id=a.hash.slice(1);
            if (Object.hasOwn(book.dest,id)) a.href=address(id);
        });
        all('.scroll',body).forEach(sc=>{
            sc.setAttribute('tabindex','0');
            sc.setAttribute('role','region');
            sc.setAttribute('aria-label',all('th',sc).map(c=>c.textContent).join(' · ')||current.title);
        });
        all('figure .view',body).forEach(n=>{
            n.title=tr('放大截图','Enlarge screenshot');
            const zoom=control('+','enlarge',()=>showImage(n));
            zoom.setAttribute('aria-label',n.title+' · '+n.querySelector('img').alt);
            zoom.setAttribute('aria-haspopup','dialog');
            n.nextElementSibling.prepend(zoom);
        });
        if (current.key==='lammps-units') unitCheck(body);
        if (current.key==='potential-checks') benchmarks(body);
        if (current.key==='choose-run-outputs') {
            const table=body.querySelector('table');
            table.classList.add('choices');
            const titles=all('th',table).map(th=>th.textContent);
            for (const td of all('td',table)) td.dataset.column=titles[td.cellIndex];
        }
    }
    if (focus) $('current').focus({preventScroll:true});
    window.scrollTo(0,0);
    if(active!==current.key) $(active)?.scrollIntoView({block:'start'});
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
        const node=p.section.cloneNode(true);
        all('td,th',node).forEach(cell=>cell.append(' '));
        const text=node.textContent.replace(/\s+/g,' ').trim();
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
    $('searchDialog').showModal();
    $('query').focus();
    $('query').select();
    search();
}
function scaleImage(zoom) {
    $('viewport').classList.toggle('full',zoom);
    $('zoom').textContent=zoom?tr('适合窗口','Fit'):tr('原图','Actual size');
    $('viewport').scrollTo(0,0);
}
function moveImage(step) {
    photoIndex=(photoIndex+step+photos.length)%photos.length;
    const item=photos[photoIndex];
    $('picture').alt=$('caption').textContent=item.alt;
    $('picture').src=item.src;
    $('imageCount').textContent=(photoIndex+1)+' / '+photos.length;
    $('before').disabled=$('after').disabled=photos.length===1;
    $('source').hidden=active!=='gallery';
    $('source').href=address(item.p.key);
    $('source').textContent=tr('查看本节 →','Read topic →');
    scaleImage(false);
}
function showImage(button) {
    const buttons=all('#content .view,#content .photo');
    const bySrc=new Map(screenshots().map(item=>[item.src,item]));
    photos=buttons.map(n=>{
        const img=n.querySelector('img');
        const src=img?img.getAttribute('src'):n.getAttribute('href');
        return {src,alt:img?img.alt:n.textContent,p:bySrc.get(src).p};
    });
    photoIndex=buttons.indexOf(button);
    moveImage(0);
    $('photoDialog').showModal();
}
$('before').onclick=()=>moveImage(-1);
$('after').onclick=()=>moveImage(1);
$('photoDialog').onkeydown=e=>{
    if($('viewport').classList.contains('full'))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight') {
        e.preventDefault();
        moveImage(e.key==='ArrowLeft'?-1:1);
    }
};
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
$('menu').onclick=showCatalog;
$('top').onclick=()=>{window.scrollTo(0,0);$('current').focus({preventScroll:true})};
$('lang').onclick=()=>{
    $('query').value='';
    location.hash=address(active,zh()?'en':'zh');
};
$('print').onclick=()=>{
    all('main img').forEach(img=>img.loading='eager');
    Promise.allSettled(all('main img').map(img=>img.decode())).then(()=>window.print());
};
$('zoom').onclick=$('picture').onclick=()=>scaleImage(!$('viewport').classList.contains('full'));
$('photoDialog').onclose=()=>{
    // A queued close event from the previous image can arrive after reopening.
    if (!$('photoDialog').open) $('picture').removeAttribute('src');
};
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
        $('current').focus();
        return;
    }
    if (dlg) dlg.close();
    if(a.hash===location.hash) {
        e.preventDefault();
        openTopic();
    }
});
document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]')||e.isComposing||e.altKey||e.ctrlKey||e.metaKey) return;
    if(e.key==='/' && !e.target.closest('input,textarea,select')) {
        e.preventDefault();
        showSearch();
    }
});
window.addEventListener('hashchange',()=>{
    all('dialog[open]').forEach(d=>d.close());
    openTopic();
});
window.addEventListener('resize',()=>{
    updateProgress();
});
window.addEventListener('beforeprint',()=>{
    all('article img').forEach(img=>img.loading='eager');
});
window.addEventListener('scroll',updateProgress,{passive:true});
history.scrollRestoration='manual';
openTopic(false);
