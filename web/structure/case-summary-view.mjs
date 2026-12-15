import {calculationSource,outputCandidates,validBasename} from './calculation-source.mjs';
import {resultsDat,metricNames,metricIdentity} from './calculation-summary.mjs';
import {researchUI,metricText,resultStatus,convergenceText,resultLabels,setNote} from './research-ui.mjs';
import {plotColors} from './vasp-output-plot.mjs';
import {groupComparisons,groupDifferences,pressureTolerance} from './case-comparability.mjs';

import {caseProof,proofCard} from './case-proof.mjs';
import {chainAllowed} from './restart-chain.mjs';
import {chainHelp,showRestartChain} from './restart-chain-view.mjs';

const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
const base=path=>path.split('/').at(-1) || '/';
export function sortResults(rows,key,direction) {
    const get=r=>key==='termination' ? resultStatus(r) : key==='folder' ? r.label || r.folder : r[key];
    return [...rows].sort((a,b)=>{
        const metric=metricNames.includes(key);
        const x=metric ? a.metrics?.[key] : get(a),y=metric ? b.metrics?.[key] : get(b);
        if (x==null || y==null) return Number(x==null)-Number(y==null);
        if (metric) return collator.compare(metricIdentity(x),metricIdentity(y)) || direction*(x.value-y.value);
        return direction*(typeof x==='number' ? x-y : collator.compare(x,y));
    });
}

export function showCaseSummary(doc,api) {
    const {btn,el,field,input,select,row,dialog,tr,ref,text}=researchUI(doc);
    const labels=resultLabels(tr);
    const reader=calculationSource(api);
    const {panel,main,signal}=dialog('rs-cases',tr('多算例汇总','Case summary'),api.title+' · '+api.folder);
    const nameOf=path=>path===api.folder ? base(path) : path.substring(api.folder==='/' ? 1 : api.folder.length+1);
    const folderSet=new Map(),checked=new Set(),proofs=new Map();
    const current=api.folder;
    const layout=el('div','rs-cases-layout'),filters=el('aside','rs-card rs-case-folders'),right=el('section','rs-case-results');
    const folderTools=el('div','rs-folder-options'),folderList=el('div','rs-folder-list');
    const folderLabel=el('strong'),search=input('search','folder-filter',{placeholder:tr('筛选目录','Filter folders')});
    const format=select('engine',[['',tr('自动识别','Auto detect')],...['VASP','CP2K','LAMMPS'].map(k=>[k,k])]);
    const exact=input('text','exact-name',{placeholder:tr('自动查找，可指定文件名','Auto or exact filename'),maxLength:254});
    const checkAll=btn(tr('全选','All'),'all-folders',()=>toggleFolders(true),'plain');
    const checkNone=btn(tr('全不选','None'),'no-folders',()=>toggleFolders(false),'plain');
    const start=btn(tr('开始扫描','Scan folders'),'scan',scan,'primary');
    const cancel=btn(tr('停止','Stop'),'cancel',()=>job?.abort(),'plain');
    const progress=ref(el('progress'),'progress'),feedback=ref(el('p','rs-note'),'notice');
    feedback.setAttribute('role','status');progress.hidden=cancel.hidden=true;
    const allRuns=input('checkbox','all-runs');
    const filter=input('search','filter',{placeholder:tr('筛选目录、文件或程序','Filter folder, file or engine')});
    const exportData=btn(tr('导出 DAT','Export DAT'),'export',save);
    const metric=select('quantity',metricNames.map(k=>[k,labels[k]]));
    const projects=api.projects && btn(tr('项目库','Project library'),'case-projects',()=>{
        if(!job)api.projects({folders:[...checked],rows:selection(),metric:metric.value,proofs});
    });
    const units=select('metric-group',[]);
    const unitsLabel=field(tr('量与单位','Quantity and unit'),units);
    const groups=select('comparison-group',[]);
    groups.style.maxWidth='192px';
    const groupField=field(tr('可比组','Plot group'),groups);
    const reasons={
        record:tr('记录不完整、冲突或未收敛','Incomplete, conflicting or failed record'),
        metric:tr('物理量、单位或归一方式','Quantity, units or basis'),
        engine:tr('程序、版本或运行类型','Engine, version or mode'),
        atoms:tr('原子数','Atom count'),composition:tr('元素计数','Composition'),
        pressure:tr('压力或来源','Pressure or source'),settings:tr('计算参数','Calculation settings'),
        vasp:tr('截断能、泛函、赝势、网格或电子参数','Cutoff, functional, potentials, grid or electronic settings'),
        cp2k:tr('截断能、方法或系综','Cutoffs, method or ensemble'),
        lammps:tr('势参数、维数或归一方式','Pair model, dimensions or normalization'),
        timestep:tr('时间步长','Time step')
    };
    const pressureSource={target:tr('目标','target'),Pulay:'Pulay',measured:tr('末步','last')};
    let comparison=groupComparisons([],metric.value);
    const plotRows=rows=>groups.value ? rows.filter(r=>comparison.entries.get(r)?.group?.id===groups.value):rows;
    function groupName(group){
        const {formula,row,p}=group.first;
        return '#'+group.id+' · '+row.engine+' · '+formula+' · '+pressureSource[p.source]+' '+
            Number(group.min.toPrecision(7))+(group.max===group.min?'':'…'+Number(group.max.toPrecision(7)))+' GPa';
    }
    function conditionDetails(item){
        const {conditions:c,review:{differences,missing}}=item;
        const refRow=comparison.reference;
        const names={unit:tr('量与单位','Quantity/unit'),basis:tr('能量归一','Energy basis'),
            cell:tr('晶胞','Cell'),convergence:tr('收敛','Convergence')};
        const namesOf=keys=>keys.map(k=>names[k]).join(' / ');
        const basis={total:tr('总量','Total'),'per-atom':tr('每原子','Per atom')}[c.basis.energy];
        const details=ref(el('details'),'condition-review');
        const title=el('summary',differences.length?'rs-problem':'',[
            item.row===refRow?tr('对照基准','Reference'):'',
            differences.length?tr('差异：','Different: ')+namesOf(differences):'',
            missing.length?tr('待核实：','Unverified: ')+namesOf(missing):'',
            !missing.length && !differences.length?tr('条件匹配','Conditions match'):''
        ].filter(Boolean).join(' · '));
        title.style.cursor='pointer';
        const scope=[refRow.label,refRow.name,'#'+(refRow.segment??'—')].join(' / ');
        const settings=Object.entries(c.convergence).filter(([k,v])=>k!=='complete' && v!=null)
            .map(([k,v])=>k+'='+(labels[v] || v)).join(' · ');
        details.append(title,el('small','',tr('对照：','Reference: ')+scope));
        for(const [key,value] of [['unit',c.unit.raw],['basis',basis],
            ['cell',[c.cell.shape,c.cell.volume].filter(Boolean).join(' · ')],['convergence',settings]])
            details.append(el('div',differences.includes(key)?'rs-problem':'',names[key]+': '+(value || '—')));
        return details;
    }
    function comparisonCell(td,r){
        const item=comparison.entries.get(r),group=item.group;
        const anchor=comparison.groups.find(g=>g.id===groups.value) || comparison.groups[0];
        const differences=groupDifferences(item,anchor);
        const excluded=!group || !!groups.value && group!==anchor;
        const label=!group ? tr('无法核实','Unverified') : '#'+group.id+' · '+
            (excluded?tr('未选此组','Other group'):group.rows.length===1?tr('单条','Single'):tr('同组','Matched'));
        const detail=!group ? tr('缺失或异常：','Missing or invalid: ')+item.issues.map(k=>reasons[k]).join(' · ') :
            differences.length ? tr('与 #','vs #')+anchor.id+': '+differences.map(k=>reasons[k]).join(' · '):
                groupName(group).split(' · ').slice(2).join(' · ');
        ref(td,'comparison-state');td.className='rs-state';td.dataset.state=!group?'limit':excluded?'other':'checked';
        td.append(el('strong','',label),el('small','',detail),conditionDetails(item));
        td.title=[label,detail,group && groupName(group),item.metric?.label,
            r.cutoff && (r.engine==='VASP'?'ENCUT ':'CUTOFF ')+r.cutoff,r.phaseData?.method,r.phaseData?.mesh].filter(Boolean).join('\n');
    }
    const overlay=btn(tr('叠加曲线','Overlay curves'),'plot',()=>plot(),'primary');
    const chain=btn(tr('重启链','Restart chain'),'case-chain',()=>plot(true),'plain');
    chain.title=chainHelp(tr);
    const count=el('strong','rs-count');
    const phases=btn(tr('高压相稳定性','Phase stability'),'phases',async()=>{
        try{
            const {showPhaseStudy}=await import('./phase-view.mjs');
            if(!signal.aborted)showPhaseStudy(doc,{...api,navigate:(r,detail,study)=>{
                detail.close();study.close();panel.close();api.open(r.engine,r.path);
            }},selection(),panel);
        }catch(e){note(text(e.message),true);}
    });
    const adsEnergy=btn(tr('吸附能与位点排序','Adsorption energies'),'adsorption-energy',async()=>{
        try{
            const {showAdsorptionEnergy}=await import('./adsorption-energy-view.mjs');
            if(!signal.aborted)showAdsorptionEnergy(doc,api,selection(),panel);
        }catch(e){note(text(e.message),true);}
    });
    const reaction=btn(tr('自定义反应自由能图','Custom reaction free-energy diagram'),'reaction-free-energy',async()=>{
        try{
            const {showReactionFreeEnergy}=await import('./reaction-free-energy-view.mjs');
            if(!signal.aborted)showReactionFreeEnergy(doc,{...api,rows:selection()},panel);
        }catch(e){note(text(e.message),true);}
    });
    const options=el('div','rs-case-actions');
    options.append(row(count,field(tr('所有运行段','All runs'),allRuns),filter,chain,exportData,...(projects?[projects]:[])),
        row(field(tr('对比量','Compare'),metric),unitsLabel,groupField,overlay,phases,adsEnergy,reaction));
    const tableHost=el('div','rs-table-box'),empty=el('div','rs-case-empty');
    const help=ref(el('details','rs-sub'),'case-guide'),next=ref(el('summary'),'case-next');
    next.style.cursor='pointer';
    help.append(next,
        el('p','',tr('① 勾选目录并扫描。默认只显示最后一段，若需早期结果，请打开「所有运行段」。点来源文件名可离开汇总、打开原始输出。',
            '① Check folders and scan. Use All runs for earlier segments. Click a source filename to leave this summary and open the output.')),
        el('p','',tr('② 核对 SCF、优化与结束状态。「—」为未报告，不是 0。筛选会隐藏记录，只有筛选后勾选的行会传入分析和 DAT。',
            '② Check SCF, relaxation and termination. A dash means unreported, not zero. Only checked rows matching the filters feed analyses and DAT.')),
        el('p','',tr('③ 看趋势选同组曲线。比较位点需选裸表面、单分子气相和吸附态；自由能图默认手填自定义路径；切到 CO₂RR 模板可从勾选的 VASP 算例取电子能。',
            '③ Overlay matching runs for trends. For sites select a clean slab, one gas molecule and adsorbed states. Enter a custom free-energy path manually. The CO₂RR template can link checked VASP energies.')));
    help.append(el('p','',tr('④ 「可比性」中按扫描原序对照首条有值的可见记录，排序不改变基准。逐项核对原始单位、能量归一、末步晶胞（a,b,c 和 α,β,γ）与收敛条件。仅体积相同不等于晶胞相同，同绘图组也不代表科学等价。',
        '④ Comparability checks the first visible value in scan order, independent of sorting. Review raw units, energy basis, final cell (a,b,c and α,β,γ) and convergence. Equal volume does not imply equal cells; a plot group does not establish scientific equivalence.')));
    const hint=el('p','rs-sub',tr('默认显示最后一段末步。仅叠加程序、原子数、组成、单位基准和关键设置一致的同组曲线。压力须同来源，组内极差 ≤ ',
        'Last run and record by default. Overlays require matching engine, atom counts, composition, basis and settings. Same pressure source, span ≤ ')+
        pressureTolerance+tr(' GPa。优先目标压力，其次末步实测值，不以 Pulay 修正作压力。选组仅影响绘图，DAT 保留勾选的原值。',
            ' GPa. Use target or last measured pressure, not Pulay corrections. Groups affect plots only; DAT retains checked raw values.'));
    const legend=el('p','rs-sub',tr('TOTEN 为自由能，Epot 为势能，Etot 为总能。Pext 为外压。max |Fᵢ| 是最大分量，max |F| 是最大原子力模。SCF 分数为 CP2K 明确报告的收敛次数 / 报告总数。',
        'TOTEN is free energy, Epot potential energy, Etot total energy and Pext external pressure. max |Fᵢ| is the largest force component and max |F| the largest atomic force magnitude. CP2K SCF fractions count converged results out of explicit reports.'));
    const pages=row();pages.classList.add('rs-pages');
    const status=row(progress,feedback,cancel);status.classList.add('rs-scan-status');
    const what=el('p','rs-sub',tr('自动查找 OUTCAR、log.lammps、*.log、*.out 和常用标准输出。自定义名称可直接填入。只读所选目录，不递归扫描。',
        'Searches for OUTCAR, log.lammps, *.log, *.out and common stdout files. Enter a custom name if needed. Only the checked folders are read, without recursion.'));
    folderTools.append(folderLabel,search,row(checkAll,checkNone));
    filters.append(folderTools,folderList,field(tr('文件名（可选）','Filename (optional)'),exact),
        field(tr('输出类型','Output type'),format),what,start);
    right.append(options,help,hint,status,empty,tableHost,pages,legend);
    layout.append(filters,right);main.append(layout);
    let results=[],job,sortKey='folder',direction=1,page=0,scanned=false,warning='';
    const picked=new Set(),pageSize=100;
    signal.addEventListener('abort',()=>{job?.abort();reader.stop();},{once:true});
    function busy(value) {
        filters.inert=value;
        cancel.hidden=!value;progress.hidden=!value;
        if (value) progress.removeAttribute('value');
        enable();
    }
    function note(value,err=false) {setNote(feedback,value,err);}
    function visibleFolders() {
        return [...folderSet.keys()].filter(p=>nameOf(p).toLowerCase().includes(search.value.trim().toLowerCase()));
    }
    function updateTitle() {
        folderLabel.textContent=tr('已选目录 ','Selected folders ')+checked.size+' / '+folderSet.size;
        start.disabled=!checked.size;
    }
    function toggleFolders(value) {
        for (const path of visibleFolders()) value ? checked.add(path) : checked.delete(path);
        folders();
    }
    let limit=120;
    function folders() {
        folderList.replaceChildren();
        const matching=visibleFolders();
        for (const path of matching.slice(0,limit)) {
            const box=input('checkbox','folder',{checked:checked.has(path)});
            const label=field(path===current ? tr('当前目录','Current folder') : nameOf(path),box,path);
            box.onchange=()=>{box.checked ? checked.add(path) : checked.delete(path);updateTitle();};
            const line=row(label);
            if (path!==current && !folderSet.get(path)) {
                const more=btn('+','expand',async()=>{
                    if (job) return;
                    job=new AbortController();busy(true);
                    try {
                        const data=await reader.list(path,job.signal);
                        job.signal.throwIfAborted();
                        const added=addFolders(path,data.entries || []);
                        folderSet.set(path,true);
                        note(added ? tr('新增子目录 ','Added subfolders ')+added : tr('没有其他子目录。','No other subfolders.'));
                        folders();
                    } catch(e){if (!job.signal.aborted) note(text(e.message),true);}
                    finally {job=null;busy(false);}
                },'plain');
                more.title=tr('列出此目录的下一层','List one level deeper');
                more.setAttribute('aria-label',more.title+' '+nameOf(path));
                line.append(more);
            }
            folderList.append(line);
        }
        if (matching.length>limit) folderList.append(btn(tr('显示更多','Show more'),'more',()=>{limit+=120;folders();}));
        updateTitle();
    }
    function addFolders(path,entries) {
        const start=folderSet.size;
        for (const d of entries.filter(e=>e.dir && !e.link && validBasename(e.name)).sort((a,b)=>collator.compare(a.name,b.name))) {
            const full=api.join(path,d.name);
            if (!folderSet.has(full)) folderSet.set(full,false);
        }
        return folderSet.size-start;
    }
    search.oninput=()=>{limit=120;folders();};
    function matchingRows() {
        const q=filter.value.trim().toLowerCase();
        return results.filter(r=>(allRuns.checked || r.last) &&
            (!q || [r.folder,r.name,r.engine,r.mode].some(x=>x?.toLowerCase().includes(q))));
    }
    function visibleRows() {
        return sortResults(matchingRows().filter(r=>!units.value || metricIdentity(r.metrics?.[metric.value])===units.value),sortKey,direction);
    }
    function updateGroups() {
        const selected=units.value;
        const ids=new Set(matchingRows().map(r=>metricIdentity(r.metrics?.[metric.value])));
        units.replaceChildren(new doc.defaultView.Option(tr('全部','All'),''));
        for (const id of [...ids].filter(Boolean).sort(collator.compare)) units.append(new doc.defaultView.Option(id,id));
        units.value=ids.has(selected) ? selected : '';
        unitsLabel.hidden=ids.size<2;
    }
    const selection=()=>visibleRows().filter(r=>picked.has(r));
    function enable() {
        const visible=visibleRows(),selected=visible.filter(r=>picked.has(r));
        count.textContent=selected.length+' / '+visible.length+tr(' 条',' rows');
        const vasp=selected.filter(r=>r.engine==='VASP').length;
        const advice=vasp>256 ? tr('请缩小范围：吸附能上限 256 条，CO₂RR 只列前 256 条','Narrow selection: adsorption allows 256; CO₂RR lists the first 256') :
            vasp<3 ? tr('吸附能至少需 3 条；CO₂RR 也可手填','Adsorption needs at least 3; manual CO₂RR input is available') :
                tr('核对参考态与收敛后再分析','Check references and convergence before analysis');
        next.textContent=tr('如何选择算例','How to select cases')+' · '+
            (results.length ? tr('已勾选 VASP ','Checked VASP: ')+vasp+' · '+advice :
                tr('扫描目录 → 核对结果 → 选择分析','Scan folders → review results → choose analysis'));
        exportData.disabled=Boolean(job) || !selected.length;
        if(projects)projects.disabled=Boolean(job);
        phases.disabled=adsEnergy.disabled=reaction.disabled=Boolean(job);
        overlay.disabled=Boolean(job) || !plotRows(selected).some(r=>r.metrics?.[metric.value]);
        chain.disabled=Boolean(job) || !selected.length;
        groups.disabled=Boolean(job);
        tableHost.querySelectorAll('button.rs-file').forEach(b=>b.disabled=Boolean(job));
    }
    function cell(r,key) {
        if (key==='scf') return convergenceText(r,labels);
        if (key==='termination') {
            if (r.error) return r.error;
            return [labels[resultStatus(r)],r.failureLine && 'L'+r.failureLine,r.outside && tr('段外错误 L','Outside table L')+r.outside.join(', '),
                r.partial && tr('部分记录不完整','Partial records')].filter(Boolean).join(' · ');
        }
        if (key==='optimization') return r.stop || labels[r.optimization] || '—';
        if (key==='folder') return r.label;
        if (key==='mode') return r.evaluations ? tr('力评估','Force evaluation') : labels[r.mode] || r.mode || '—';
        return r[key] ?? '—';
    }
    function paint() {
        updateGroups();
        const visible=visibleRows(),active=visible.filter(r=>picked.has(r));
        // Group in scan order, never in the current sort order. Do not let a
        // new group silently inherit a previous selection after filtering.
        const keep=comparison.groups.find(g=>g.id===groups.value)?.first.row;
        const displayed=new Set(visible);
        comparison=groupComparisons(results.filter(r=>displayed.has(r)),metric.value);
        groups.replaceChildren(new doc.defaultView.Option(tr('全部勾选项','All checked'),''));
        for(const group of comparison.groups)groups.append(new doc.defaultView.Option(groupName(group)+' ('+group.rows.length+')',group.id));
        groups.value=comparison.entries.get(keep)?.group?.id || '';
        groupField.hidden=!comparison.groups.length;
        enable();
        tableHost.replaceChildren();pages.replaceChildren();
        tableHost.hidden=legend.hidden=!visible.length;empty.hidden=!!visible.length;
        empty.textContent=visible.length ? '' : scanned ? tr('没有符合筛选条件的记录。','No matching rows.') :
            tr('选择左侧算例目录并开始扫描。可用 + 加入更深一层的目录。','Choose folders to scan. Use + to add another level of subfolders.');
        if (!visible.length) {
            if (scanned && !job && (filter.value || units.value)) {
                empty.append(el('br'),btn(tr('清除结果筛选','Clear result filters'),'clear-result-filters',()=>{
                    filter.value='';units.value='';page=0;paint();filter.focus();
                },'plain'));
            }
            return;
        }
        const table=ref(el('table','rs-table'),'results'),head=table.createTHead().insertRow();
        const all=input('checkbox','all-rows',{checked:active.length===visible.length,indeterminate:!!active.length && active.length<visible.length});
        all.setAttribute('aria-label',tr('选择所有筛选结果','Select all filtered rows'));
        all.onchange=()=>{for (const r of visible) all.checked ? picked.add(r) : picked.delete(r);paint();};
        const corner=el('th');corner.append(all);head.append(corner);
        const columns=['folder','name','engine','segment','mode','step',metric.value,'comparison','scf','optimization','termination',
            ...metricNames.filter(k=>k!==metric.value),'count'];
        for (const key of columns) {
            const th=el('th');
            if(key==='comparison'){th.textContent=tr('可比性','Comparability');head.append(th);continue;}
            const b=btn(labels[key]+(sortKey===key ? direction>0 ? ' ↑':' ↓' : ''),'sort-'+key,()=>{
                direction=key===sortKey ? -direction : 1;sortKey=key;page=0;paint();
            },'plain');
            th.setAttribute('aria-sort',sortKey!==key ? 'none' : direction>0 ? 'ascending':'descending');
            th.append(b);head.append(th);
        }
        const body=table.createTBody();
        page=Math.max(0,Math.min(page,Math.ceil(visible.length/pageSize)-1));
        for (const r of visible.slice(page*pageSize,(page+1)*pageSize)) {
            const line=body.insertRow(),cb=input('checkbox','case',{checked:picked.has(r)});
            cb.setAttribute('aria-label',r.label+' '+(r.name || '')+' '+(r.segment || ''));
            cb.onchange=()=>{
                cb.checked ? picked.add(r) : picked.delete(r);
                const n=visible.filter(x=>picked.has(x)).length;
                all.checked=n===visible.length;all.indeterminate=n>0 && n<visible.length;enable();
            };
            line.insertCell().append(cb);
            for (const key of columns) {
                const td=line.insertCell(),m=r.metrics?.[key];
                if(key==='folder' && proofs.has(r.folder)){
                    td.className='rs-state';td.title=r.folder;
                    td.append(el('strong','',r.label),proofCard(doc,proofs.get(r.folder),r.error?null:r));
                }else if(key==='comparison')comparisonCell(td,r);
                else if (key==='name' && r.path && !r.error) {
                    const open=btn(r.name,'open-file',()=>{panel.close();api.open(r.engine,r.path);},'rs-file plain');
                    open.disabled=Boolean(job);open.title=r.path;
                    open.setAttribute('aria-label',tr('打开输出：','Open output: ')+r.label+' / '+r.name+' #'+(r.segment??1));
                    td.append(open);
                } else if (m) {
                    td.append(el('strong','',metricText(m)),el('small','',m.quantity));td.title=m.quantity+' = '+m.value+' '+m.unit;
                } else {
                    const value=cell(r,key);
                    td.textContent=value;
                    td.title=key==='folder' ? r.folder : String(value);
                    if (key==='termination' || key==='scf' || key==='optimization') {
                        td.className='rs-state';
                        td.dataset.state=key==='termination' ? resultStatus(r) : r[key];
                    }
                }
            }
        }
        tableHost.append(table);
        if (visible.length>pageSize) {
            const prev=btn('‹','prev',()=>{page--;paint();}),next=btn('›','next',()=>{page++;paint();});
            prev.disabled=!page;next.disabled=(page+1)*pageSize>=visible.length;
            pages.append(prev,el('span','',String(page+1)+' / '+Math.ceil(visible.length/pageSize)),next);
        }
    }
    function push(rows) {
        for (const [i,r] of rows.entries()) {
            const item={...r,label:nameOf(r.folder),last:i===rows.length-1};
            results.push(item);picked.add(item);
        }
    }
    async function scan() {
        if (job || !checked.size) return;
        const filename=exact.value.trim(),engine=format.value;
        if (filename && !validBasename(filename)) return note(tr('文件名请勿包含目录。','Enter a filename without a path.'),true);
        const dirs=[...checked];
        results=[];proofs.clear();picked.clear();page=0;scanned=false;filter.value='';units.value='';
        job=new AbortController();
        const s=job.signal;
        busy(true);paint();
        let done=0,lastPaint=0,skipped=0;
        const missing=tr('未找到可识别的输出，请指定文件名或类型。','No recognized output. Specify a filename or type.');
        try {
            for (const folder of dirs) {
                const caption=String(done+1)+' / '+dirs.length+' · '+nameOf(folder);
                note(caption);
                progress.max=dirs.length;progress.value=done;
                const before=results.length;
                try {
                    const listing=await reader.list(folder,s);
                    s.throwIfAborted();
                    const entries=listing.entries || [];
                    proofs.set(folder,caseProof(entries,!!listing.truncated));
                    const files=filename ? entries.filter(e=>!e.dir && !e.link && e.name===filename) : outputCandidates(entries);
                    if (listing.truncated) skipped++;
                    if (filename && listing.truncated && !files.length) files.push({name:filename});
                    for (const [i,file] of files.entries()) {
                        const {name}=file;
                        note(caption+' / '+name);
                        try {
                            const rows=await reader.read({folder,name,engine:filename ? engine : ''},s,{progress:({loaded,total})=>{
                                progress.value=done+(i+loaded/total)/files.length;
                            }});
                            s.throwIfAborted();
                            if (rows.length && (!engine || rows[0].engine===engine)) push(rows);
                        } catch(e) {
                            s.throwIfAborted();
                            push([{folder,name,error:text(e.message)}]);
                        }
                    }
                    if (results.length===before) push([{folder,name:filename,error:missing}]);
                } catch(e) {
                    s.throwIfAborted();push([{folder,name:filename,error:text(e.message)}]);
                }
                done++;
                if (performance.now()-lastPaint>250) {paint();lastPaint=performance.now();}
            }
        } catch(e) {if (!s.aborted) note(text(e.message),true);}
        finally {
            reader.stop();job=null;scanned=true;busy(false);paint();
            if (!signal.aborted) {
                const errors=results.filter(r=>r.error).length;
                note([s.aborted ? tr('已停止，保留已读取的结果','Stopped. Results retained') : tr('已扫描','Scanned'),
                    done+' / '+dirs.length+tr(' 个目录',' folders'),
                    errors ? errors+tr(' 项未读取',' unread') : '',skipped ? tr('部分目录列表不完整','Some listings were truncated') : warning].filter(Boolean).join(' · '),!!errors || !!skipped);
            }
        }
    }
    async function save() {
        const rows=selection();if (!rows.length || job) return;
        exportData.disabled=true;
        try {
            const result=await api.save('case-summary.dat',resultsDat(rows,comparison));
            note(result?.cancelled ? tr('已取消保存。','Save canceled.') : tr('已导出 ','Exported ')+rows.length+tr(' 条记录。',' rows.'));
        } catch(e) {note(text(e.message),true);}
        finally {enable();}
    }
    async function plot(chainOnly=false) {
        if (job) return;
        const key=metric.value,selected=selection(),chosen=new Set(selected);
        const rows=chainOnly?results.filter(r=>chosen.has(r)):plotRows(selected);
        if(chainOnly && (!chainAllowed(rows) || rows.some(r=>r.error || !r.signature)))
            return note(chainHelp(tr)+tr(' 请排除未读取的日志。',' Exclude unread logs.'),true);
        if (!rows.length) return;
        const assessment=comparison.entries,first=assessment.get(rows[0]),multi=rows.length>1;
        if(!chainOnly && multi && (!first.group || rows.some(r=>assessment.get(r).group!==first.group)))
            return note(tr('不能混合不同组或未核实的记录。请检查单位和可比性列，再选一个可比组。',
                'Different groups or unverified rows cannot share a plot. Check units and comparability, then select a plot group.'),true);
        const unit=chainOnly?'':multi?first.metric.label:metricIdentity(rows[0].metrics[key]);
        if (!chainOnly && rows.length>24) return note(tr('一次最多叠加 24 条曲线。','Select up to 24 curves at a time.'),true);
        job=new AbortController();const s=job.signal;busy(true);
        const curves=[];let byStep;
        try {
            const files=new Map();
            for (const r of rows) {
                if (!files.has(r.path)) files.set(r.path,[]);
                files.get(r.path).push(r);
            }
            const traces=new Map();
            for (const group of files.values()) {
                const r=group[0];
                note(tr('核对曲线 ','Verifying series ')+r.label+' / '+r.name);
                const next=await reader.read(r,s,{trace:{metric:key,chain:chainOnly,segments:group.map(item=>item.segment)}});
                for (const row of group) traces.set(row,next.find(item=>item.segment===row.segment)?.curve);
            }
            if(chainOnly){
                s.throwIfAborted();
                showRestartChain(doc,rows.map(r=>({...r,curve:traces.get(r)})),key,api.save);note();return;
            }
            for (const r of rows) {
                const data=traces.get(r);
                if (!data) throw Error(tr('数据已更改，请重新扫描。','Data changed. Scan again.'));
                if (byStep!==undefined && data.byStep!==byStep)
                    throw Error(tr('步号和记录序号不能直接叠加。','Step and record indices cannot share an axis.'));
                byStep=data.byStep;
                const factor=multi?assessment.get(r).metric.factor:1;
                const y=factor===1?data.y:data.y.map(v=>v*factor);
                curves.push({...data,y,label:r.label+' / '+r.name+' #'+r.segment,color:plotColors[curves.length%plotColors.length]});
            }
            const {showFigureStudio}=await import('./figure-studio.mjs');
            s.throwIfAborted();
            showFigureStudio(doc,{title:labels[key],xLabel:byStep ? labels.step:tr('记录序号','Record'),yLabel:unit,
                kind:'case-comparison',curves},api.saveChart,panel);
            note(rows.length<selected.length ? tr('本组已绘制 ','Plotted ')+rows.length+' / '+selected.length+
                tr(' 条。其他记录保留在表中。',' checked rows. Other rows remain in the table.') : '');
        } catch(e) {
            note(s.aborted ? tr('已停止。','Stopped.') : e.sourceChanged ? tr('输出文件已变化，请重新扫描。','A source changed. Scan again.') : text(e.message),true);
        } finally {reader.stop();job=null;busy(false);}
    }
    for (const node of [allRuns,filter]) node.oninput=()=>{page=0;paint();};
    groups.onchange=()=>{note('');paint();};
    metric.onchange=()=>{groups.value='';units.value='';page=0;paint();};
    units.onchange=()=>{page=0;paint();};
    panel.showModal();
    folderSet.set(current,true);addFolders(current,api.entries);
    const pre=api.selected || new Set();
    for (const path of folderSet.keys()) if (pre.has(path)) checked.add(path);
    if (!checked.size) {
        if (outputCandidates(api.entries).length || folderSet.size===1) checked.add(current);
        for (const path of folderSet.keys()) if (path!==current && !base(path).startsWith('.') && checked.size<20) checked.add(path);
    }
    if (api.truncated) warning=tr('本目录列表不完整，可进入子目录重试。','Listing truncated. Open a subfolder to narrow the scan.');
    folders();paint();
    if (warning) note(warning,true);
    return panel;
}
