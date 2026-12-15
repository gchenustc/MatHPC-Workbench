import {projectLibrary,stableRef,reviewedResult,verifySnapshot,limits} from './case-projects.mjs';
import {calculationSource} from './calculation-source.mjs';
import {caseKey,loadCases} from './case-overview.mjs';
import {proofCard} from './case-proof.mjs';
import {caseHistory} from './case-ledger.mjs';
import {researchUI,setNote,resultLabels,resultStatus} from './research-ui.mjs';

export function showCaseProjects(doc,api) {
    const {btn,el,field,input,select,row,dialog,tr,ref,win}=researchUI(doc);
    const {server,storage,folders=[],rows=[],metric}=api;
    const {panel,main,signal}=dialog('rs-case-projects',tr('算例项目库','Case projects'),
        tr('仅保存在本机 · 按服务器 ID 和绝对目录区分 · 不自动扫描','Local only · Distinct server IDs and absolute folders · No automatic scans'));
    const labels=resultLabels(tr);
    const note=ref(el('p','rs-note'),'project-status');
    note.setAttribute('role','status');main.append(note);
    let library;
    try {library=projectLibrary(storage);}
    catch {
        setNote(note,tr('本机项目库不可读或格式异常，原记录未被改写。','Local project data is unavailable or invalid. No records changed.'),true);
        panel.showModal();return;
    }

    const current=()=>library.projects.find(p=>p.id===picker.value);
    const location=r=>(api.serverName(r.server) || tr('服务器不可用','Unavailable server'))+' ['+r.server+'] · '+r.path;
    const key=r=>caseKey(r.server,r.path);
    const candidates=new Map();
    const offer=(server,path)=>{
        if(stableRef(server,path) && api.hasServer(server))candidates.set(caseKey(server,path),{server,path});
    };
    for(const path of folders)offer(server,path);
    for(const r of rows)offer(server,r.folder);
    for(const r of loadCases(storage))offer(r.server,r.path);
    const historyCounts=new Map();
    const values=rows.map(r=>reviewedResult(server,r,metric)).filter(Boolean);
    const picker=select('project-select',[]),name=input('text','project-name',{maxLength:80}),
        tags=input('text','project-tags',{maxLength:408,placeholder:tr('用逗号分隔','Comma separated')}),
        search=input('search','project-search',{placeholder:tr('项目、标签、服务器或路径','Project, tag, server or path')});
    const creator=btn(tr('新建项目','Create project'),'project-create',()=>update(true),'primary');
    const save=btn(tr('保存更名和标签','Save name and tags'),'project-update',()=>update(false));
    const remove=btn(tr('删除项目','Delete project'),'project-delete',()=>{
        const p=current();
        if(!p || job || !win.confirm(tr('只删除本机项目、引用及所有冻结，无法恢复。继续？','Delete this local project, its references and all frozen results? This cannot be undone.')+'\n'+p.name))return;
        run(()=>{library.delete(p.id);return library.projects[0]?.id;});
    },'plain danger');
    const hits=ref(el('div','rs-row'),'project-hits');
    const fields=el('section','rs-card');
    fields.append(row(field(tr('当前项目','Project'),picker),field(tr('项目名称','Project name'),name),
        field(tr('标签','Tags'),tags),creator,save,remove),row(field(tr('搜索项目和算例','Find projects and cases'),search),hits));
    const reviewed=input('checkbox','project-reviewed');
    const memo=input('text','project-note',{maxLength:240,placeholder:tr('可选，限 240 字','Optional, up to 240 characters')});
    const freeze=btn(tr('冻结结果','Freeze results'),'project-freeze',()=>{
        const p=current();
        if(!p || !reviewed.checked || job || !values.length)return;
        run(()=>{library.freeze(p.id,values,memo.value);memo.value='';return p.id;},
            tr('已新增只读冻结，以前的冻结保持不变。','Added a read-only snapshot. Older snapshots are unchanged.'));
    },'primary');
    const preview=ref(el('section','rs-card'),'project-preview');
    const snapshots=ref(el('section','rs-card'),'project-snapshots');
    const members=ref(el('section','rs-card'),'project-members');
    const offers=ref(el('section','rs-card'),'project-candidates');
    const lists=el('div','rs-project-lists');lists.append(members,offers);
    main.append(fields,preview,lists,snapshots);
    let job;
    signal.addEventListener('abort',()=>job?.abort(),{once:true});

    function update(create) {
        if(!job)run(()=>library.save(create ? null : picker.value,name.value,tags.value));
    }
    function run(fn,message=tr('已保存在本机。','Saved locally.')) {
        if(job)return;
        try {
            const active=fn();
            refresh(active);setNote(note,message);
        } catch(e) {
            const errors={
                stale:tr('另一窗口已修改项目库。请重新打开后再操作。','Projects changed in another window. Close and reopen the library.'),
                full:tr('已达项目库容量上限，未覆盖旧数据。','Project capacity reached. No existing data was overwritten.'),
                name:tr('请填写项目名；标签最多 12 个，每个最多 32 字。','Enter a project name. Use up to 12 tags of 32 characters each.'),
                duplicate:tr('该项目名已存在。','Project name already exists.')
            };
            setNote(note,errors[e.message] || tr('无法写入，请检查本机存储空间和输入。未改变旧数据。','Could not save. Check local storage and input. Existing data was not changed.'),true);
        }
    }
    function refresh(active) {
        picker.replaceChildren(...library.projects.map(p=>el('option','',p.name)));
        library.projects.forEach((p,i)=>picker.options[i].value=p.id);
        if(active)picker.value=active;
        const p=current();
        picker.disabled=!p;save.disabled=remove.disabled=!p;
        name.value=p?.name ?? '';tags.value=p?.tags.join(', ') ?? '';
        reviewed.checked=false;reviewed.disabled=!p;freeze.disabled=true;
        showLists();showSnapshots();
    }
    picker.onchange=()=>{setNote(note,'');memo.value='';refresh(picker.value);};
    search.oninput=showLists;
    reviewed.onchange=()=>{freeze.disabled=!reviewed.checked || !current() || !values.length || values.length>limits.results;};

    function showLists() {
        const p=current(),query=search.value.trim().toLowerCase();
        const matches=text=>text.toLowerCase().includes(query);
        const title=p=>p.name+' '+p.tags.join(' ');
        hits.replaceChildren();
        if(query)for(const x of library.projects) {
            if(!matches(title(x)) && !x.refs.some(r=>matches(location(r))))continue;
            const b=btn(x.name,'project-hit',()=>{memo.value='';refresh(x.id);});
            b.disabled=x===p;hits.append(b);
        }
        const linked=new Set(p?.refs.map(key));
        const show=(box,caption,refs,member)=>{
            const shown=refs.filter(r=>member && matches(title(p)) || matches(location(r)));
            box.replaceChildren(el('h3','',caption+' · '+shown.length+' / '+refs.length));
            const list=el('div','rs-project-list');
            for(const r of shown) {
                const used=linked.has(key(r));
                const action=member ? btn(tr('移除引用','Remove reference'),'project-remove',
                    ()=>run(()=>{library.remove(p.id,r);return p.id;}),'plain') :
                    btn(used ? tr('已加入','Added') : tr('加入','Add'),'project-add',
                        ()=>run(()=>{library.add(p.id,r);return p.id;}));
                action.disabled=!p || !member && used;
                const item=row(el('span','',location(r)),action);item.dataset.caseKey=key(r);
                if(member) {
                    if(!historyCounts.has(key(r)))historyCounts.set(key(r),caseHistory(storage,r.server,r.path).length);
                    item.insertBefore(el('small','',tr('本机事件 ','Local events ')+historyCounts.get(key(r))),action);
                }
                list.append(item);
            }
            box.append(list);
        };
        show(members,tr('已加入 · 移除不删除冻结','Members · Removal keeps snapshots'),p?.refs || [],true);
        show(offers,tr('当前或最近的稳定目录','Current or recent stable folders'),[...candidates.values()],false);
        if(!p)members.append(el('p','rs-sub',tr('填写名称并新建项目，再逐项加入目录。','Enter a name and create a project, then add folders individually.')));
    }

    const scalar=r=>r.quantity+' = '+r.value+' '+r.unit;
    const summary=r=>[r.engine,labels.segment+' '+r.segment,labels.step+' '+(r.step ?? '—'),r.mode,
        'SCF: '+(labels[r.scf] || '—'),labels.optimization+': '+(labels[r.optimization] || '—'),labels[resultStatus(r)],
        r.partial && tr('不完整','Partial'),(r.conflictingHeader || r.outside) && tr('存在其他异常','Additional warnings'),
        r.atoms && 'N='+r.atoms,r.unitStyle,r.normalization,r.dimension && r.dimension+'D'].filter(Boolean).join(' · ');
    function entries(results) {
        const box=el('div','rs-project-values');
        for(const r of results) {
            const item=ref(el('div'),'project-result');
            const info=el('details'),where=el('summary','rs-sub',location(r)+(r.path==='/'?'':'/')+r.name);
            info.append(where,el('p','rs-sub',tr('文件大小','File size')+' '+(r.size ?? '—')+' B · mtime '+(r.mtime ?? '—')+
                ' · '+tr('汇总分块签名（非整文件 SHA 保证）','Summary block signature (not necessarily a whole-file SHA)')+': '+
                (r.signature || tr('不可用','Unavailable'))));
            item.append(row(el('strong','',scalar(r)),el('span','rs-sub',summary(r))),info);
            if(results===values && api.proofs?.has(r.path))item.append(proofCard(doc,api.proofs.get(r.path),r));
            box.append(item);
        }
        return box;
    }
    function showPreview() {
        const caption=el('h3','',tr('待核对的汇总值','Review selected values')+' · '+(labels[metric] || '—')+' · '+values.length+' / '+rows.length);
        preview.append(caption);
        if(!values.length || values.length>limits.results) {
            preview.append(el('p','rs-note',values.length ? tr('单次最多 100 条，请缩小汇总勾选范围。','Select at most 100 results in the summary.') :
                tr('请在多算例汇总中勾选包含当前指标数值的行，再打开项目库。缺失值不能冻结。','Open this library from Case summary with checked values for the chosen metric. Missing values cannot be frozen.')));
            return;
        }
        preview.append(el('p','rs-note',tr('仅冻结当前筛选且勾选的现有数值，并加入对应目录；不重读文件。请核对单位、运行段及收敛，冻结不代表结果有效。',
            'Saves only checked and filtered values and adds their folders, without rereading files. Verify units, runs and convergence. Freezing does not validate results.')));
        if(rows.length!==values.length)preview.append(el('p','rs-note rs-problem',tr('缺值或来源无效，已排除：','Missing values or invalid sources excluded: ')+(rows.length-values.length)));
        preview.append(entries(values),row(field(tr('冻结备注','Snapshot note'),memo),field(tr('已核对以上数值及来源','I reviewed these values and sources'),reviewed),freeze));
    }
    function showSnapshots() {
        const items=current()?.snapshots || [];
        snapshots.replaceChildren(el('h3','',tr('只读冻结','Read-only snapshots')+' · '+items.length));
        snapshots.append(el('p','rs-note',tr('按需重读仅检查原服务器、文件和运行段，不改写冻结。重读失败时请核对连接和文件。','Reread checks the original server, files and runs only. Snapshots never change. Check connection and files if unavailable.')));
        for(const snapshot of items) {
            const card=ref(el('article','rs-project-card'),'project-snapshot');
            const result=ref(el('div','rs-note'),'project-difference');
            result.setAttribute('role','status');
            const start=btn(tr('重读并对比','Reread and compare'),'project-reread',()=>verify(snapshot,result,cancel));
            const cancel=btn(tr('停止','Stop'),'project-stop',()=>job?.abort(),'plain');cancel.hidden=true;
            card.append(row(el('strong','',new Date(snapshot.at).toLocaleString()),el('span','rs-count',snapshot.results.length),
                el('span','',snapshot.note),start,cancel),result,entries(snapshot.results));
            snapshots.append(card);
        }
    }
    const reasons={
        missing:tr('缺少原程序或运行段','Original engine or run unavailable'),
        unavailable:tr('原指标缺失','Metric unavailable'),
        unverified:tr('缺少签名，无法确认来源一致','Missing signature; source not verified'),
        signature:tr('来源签名已变化','Source signature changed'),
        file:tr('文件大小或修改时间已变化','Size or modification time changed'),
        basis:tr('物理量、单位或基准已变化，不可比较','Quantity, unit or basis changed; not comparable'),
        unknown:tr('单位未知，无法核对数值','Unknown unit; value cannot be verified'),
        value:tr('数值已变化','Value changed'),run:tr('步号、记录数或模式已变化','Step, record count or mode changed'),
        status:tr('结束、收敛或异常状态已变化','Termination, convergence or warning status changed'),
        offline:tr('无法读取，请检查服务器、连接和原文件','Unavailable; check server, connection and file')
    };
    async function verify(snapshot,node,cancel) {
        if(job)return;
        job=new AbortController();cancel.hidden=false;
        fields.inert=preview.inert=lists.inert=true;
        const buttons=snapshots.querySelectorAll('[data-rs=project-reread]');
        buttons.forEach(b=>b.disabled=true);
        try {
            const report=await verifySnapshot(snapshot,{hasServer:api.hasServer,reader:server=>calculationSource({...api,server})},
                job.signal,(i,n,path,name)=>setNote(node,tr('重读中 ','Reading ')+i+' / '+n+' · '+path+' · '+name));
            job.signal.throwIfAborted();
            node.replaceChildren(el('strong','',tr('本次核对 · ','Checked · ')+new Date().toLocaleString()));
            report.forEach(({current,changes},i)=>{
                const old=snapshot.results[i];
                const message=changes.length ? changes.map(k=>reasons[k]).join(' · ') : tr('未发现变化','No changes detected');
                const line=el('p',changes.length?'rs-problem':'',location(old)+' · '+old.name+' · '+labels.segment+' '+old.segment+
                    ' · '+message+' · '+scalar(old)+(current ? ' → '+scalar(current)+' · '+summary(current) : ''));
                line.dataset.changes=changes.join(' ');node.append(line);
            });
        } catch {
            setNote(node,job.signal.aborted ? tr('已停止，冻结未改变。','Stopped. Snapshot unchanged.') :
                tr('无法核对，冻结未改变。','Verification failed. Snapshot unchanged.'),true);
        } finally {
            fields.inert=preview.inert=lists.inert=false;
            buttons.forEach(b=>b.disabled=false);cancel.hidden=true;job=undefined;
        }
    }

    showPreview();refresh(library.projects[0]?.id);panel.showModal();
}
