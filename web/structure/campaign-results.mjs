import {campaignUI} from './campaign-ui.mjs';
import {vaspDuplicateReview} from './vasp-duplicate-view.mjs';
import {assessCampaign,campaignCurves,campaignTable,manifestName} from './campaign.mjs';
import {collectCampaign,dispatchCampaign,dispatchRecord,dispatchSnapshot,forgetDispatch,prepareDispatch,readCampaign} from './campaign-io.mjs';
import {prettyNumber,setNote} from './research-ui.mjs';
import {recordCase} from './case-ledger.mjs';
import {showFigureStudio} from './figure-studio.mjs';

export function showCampaignResults(doc,api){
    const ui=campaignUI(doc,'rs-batch-results',doc.documentElement.lang.startsWith('en')?'Batch results':'批量结果',api.title+' · '+api.folder);
    const {win,el,tr,ref,btn,input,field,row,select,table,actions,panel,main,costs,feedback,note,labels,signal,update,withBusy,busy}=ui;
    const tol=input('number','batch-tolerance',{min:1e-12,step:'any',value:1,required:true});
    const refresh=btn(tr('重新汇总','Refresh results'),'batch-refresh',()=>scan(false),'primary');
    const auto=input('checkbox','batch-auto');
    const save=btn(tr('导出 DAT','Save DAT'),'batch-dat',saveData);
    const chart=btn(tr('绘制能量差','Plot ΔE'),'batch-plot',plot);
    const review=btn(tr('核对所选任务…','Review selection…'),'batch-review',prepare);
    review.hidden=api.local;
    const metrics=el('div','rs-row');
    const tools=row(field(tr('容差 (meV/原子)','Tolerance (meV/atom)'),tol),field(tr('每分钟刷新','Refresh every minute'),auto),review);
    const rule=el('details','batch-group');
    rule.append(el('summary','',tr('如何判定？','How is convergence tested?')),
        el('p','rs-sub',tr('仅比较同一候选的静态能量。ΔE 为每原子能量减去最高截断能的参考值。候选点与所有更高点的差均须在容差内，并至少有两个更高点通过核对。推荐值是满足条件的最低点。',
            'Each variant is tested independently, using static energies. ΔE is per atom relative to the highest cutoff. The lowest point within tolerance of all higher points is suggested only if at least two higher points exist and all are verified.')),
        el('p','rs-sub',tr('以同一候选最高的已核实扫描点分组。除扫描量外，报告的关键设置须一致；压力同来源，极差不超过 0.01 GPa。未报压力时，仅允许输入摘要一致且未设置压力的固定晶胞静态扫描，不视为零压。',
            'Group by the highest verified setting per variant. Other reported settings and pressure sources must match; pressure span ≤ 0.01 GPa. Missing pressure is allowed only for identical, digest-checked static cells without a pressure tag. It is not zero pressure.')),
        el('p','rs-sub',tr('自动汇总单份输出最多 32 MiB，合计 64 MiB。手动汇总可读取更大输出。对输入做摘要核对，请另行核实运行环境、外部基组、势文件和参数适用性。',
            'Automatic reads allow 32 MiB per output, 64 MiB total. Refresh manually for larger outputs. Input digests are checked. Verify the launch environment, external bases, potentials and settings separately.')),
        el('p','rs-sub',tr('核对输出中的原子数、截断能和同组程序版本。CP2K 还会核对项目名、运行类型和 REL_CUTOFF。建议用 PRINT_LEVEL MEDIUM 或更高。未报告或输出精度不足的点保留在表中，不参与推荐。',
            'The checks include atom count, cutoff and code version within each group. CP2K also checks project, run type and REL_CUTOFF. Use PRINT_LEVEL MEDIUM or higher. Missing or ambiguous evidence stays in the table and is excluded from recommendations.')));
    const info=el('section','rs-card batch-rules');
    info.append(metrics,tools,rule);
    const summary=ref(el('div','rs-row'),'batch-recommendations');
    const box=el('div','batch-result-box'),checks=ref(el('section','rs-card batch-checks'),'batch-checks');
    const status=ref(el('span','rs-sub'),'batch-timestamp');checks.hidden=true;
    const explanation=el('p','rs-sub');
    actions.prepend(refresh,chart,save);
    main.append(info,feedback,summary,checks,box,explanation,status);
    let manifest,rows=[],assessed=[],pending,loop,complete=false,revision;
    const selected=new Set();
    const selectedTasks=()=>manifest?.tasks.filter(t=>selected.has(t.id)) || [];
    const canRun=t=>t.files.some(f=>f.name==='run.sh') && !dispatchRecord(api,t);
    let duplicates;
    const clearCheck=()=>{duplicates?.dispose();duplicates=undefined;checks.replaceChildren();checks.hidden=true;pending=undefined;};
    function lock(value=busy()){
        refresh.disabled=value;tol.disabled=value || !complete;
        review.disabled=value || !selected.size;
        chart.disabled=value || !assessed.some(r=>!r.issues.length && Number.isFinite(r.delta));
        save.disabled=value || !complete || !assessed.length;
        box.inert=value;checks.inert=value;
    }
    function clearAttempt(task,seen){
        const confirm=()=>win.confirm(tr('请先核实队列和历史作业。确认调度器从未接收此任务，再解除本机防重复保护。该操作不会取消任何作业。',
            'Check live and past jobs first. Clear this local guard only if the scheduler did not accept the job. This does not cancel jobs.')+'\n'+task.id);
        return withBusy(tr('正在核对本机提交记录…','Checking the local submission record…'),async s=>{
            const outcome=await forgetDispatch(api,task,seen,confirm,s);
            if(signal.aborted)return;
            if(outcome==='cancelled'){setNote(note,'');return;}
            clearCheck();draw();
            if(outcome==='busy')setNote(note,tr('该任务正在提交，未解除保护。请稍后重新汇总并核对回执。',
                'Submission still in progress. Guard retained. Refresh results later and check the receipt.'),true);
            else if(outcome==='changed')setNote(note,tr('提交记录已变化，未解除保护。请核对最新记录。',
                'Submission record changed. Guard not cleared. Review the latest record.'),true);
            else setNote(note,tr('已解除本次待核实标记，未提交任务。','Cleared this pending guard. No job submitted.'));
        },lock);
    }
    function draw(){
        if(!manifest || !complete && !busy())return;
        let invalid=false;
        try{assessed=assessCampaign(rows,tol.valueAsNumber);}
        catch(e){invalid=true;assessed=[];setNote(note,ui.message(e),true);}
        const m=manifest;
        const before=box.firstChild;
        const scroll=before && [before.scrollTop,before.scrollLeft];
        const selectAll=input('checkbox','batch-all');selectAll.setAttribute('aria-label',tr('选择可提交的任务','Select eligible tasks'));
        const headings=[tr('任务','Task'),tr('候选','Variant'),m.axis+' / '+m.unit,tr('状态与证据','Status and evidence'),
            'ΔE (meV/atom)',tr('最大差值','Max |Δ|'),m.engine==='VASP'?'TOTEN (eV)':'Epot (Ha)',tr('结构','Structure')];
        const grid=table(api.local?headings:[selectAll,...headings],'batch-results');
        const offered=new Map();
        const selectedSync=()=>{
            selectAll.disabled=!offered.size;
            const n=[...offered.keys()].filter(id=>selected.has(id)).length;
            selectAll.checked=!!n && n===offered.size;
            selectAll.indeterminate=n>0 && n<offered.size;
            review.textContent=tr('核对所选任务…','Review selection…')+' ('+n+')';
            review.disabled=!n || busy();
        };
        selectAll.onchange=()=>{
            clearCheck();
            for(const [id,ctrl] of offered){
                if(selectAll.checked)selected.add(id);else selected.delete(id);
                ctrl.checked=selectAll.checked;
            }
            selectedSync();
        };
        for(const item of assessed){
            const {task,folder,output,issues}=item;
            const seen=api.local?null:dispatchSnapshot(api,task),rec=seen?.record;
            const open=btn(task.id,'batch-case',()=>api.timeline(folder,{name:task.output,engine:m.engine}),'plain');
            open.title=tr('查看算例时间线','Open case timeline');
            const state=el('div','batch-state');
            const mark=issues.length?issues.map(key=>labels[key] || key).join(' · '):labels[item.status];
            state.append(el('span',issues.length?'batch-flag':item.recommended?'batch-good':'',mark));
            const p=item.pressure;
            if(p)state.append(el('p','rs-sub',(p.source==='Pulay'?'Pulay':labels[p.source==='target'?'targetPressure':p.source])+
                (Number.isFinite(p.value)?' '+prettyNumber(p.value)+' GPa':'')));
            if(item.error)state.append(el('p','rs-sub',ui.text(item.error)));
            const links=row(open);
            if(rec?.job){
                const job=api.job?btn('#'+rec.job,'batch-job',()=>{panel.close();api.job(rec.scheduler,rec.job);},'plain'):el('span','rs-sub','#'+rec.job);
                links.append(job);
            }else if(rec?.uncertain)state.append(btn(tr('提交待核实…','Submission unconfirmed…'),'batch-uncertain',()=>clearAttempt(task,seen)));
            if(output)links.append(btn(tr('分析','Analyze'),'batch-open',()=>{panel.close();api.open(m.engine,api.join(folder,task.output));},'plain'));
            const columns=[links,String(task.variant)+' · '+task.label,task.value,state,prettyNumber(item.delta,6),
                prettyNumber(item.worst,6),prettyNumber(output?.metrics?.energy?.value,13),task.formula];
            if(!api.local){
                const choose=input('checkbox','batch-select');
                choose.setAttribute('aria-label',task.id);
                choose.disabled=!canRun(task) || !!output || !issues.includes('missing');
                if(choose.disabled)selected.delete(task.id);else offered.set(task.id,choose);
                choose.checked=selected.has(task.id);
                choose.onchange=()=>{clearCheck();if(choose.checked)selected.add(task.id);else selected.delete(task.id);selectedSync();};
                columns.unshift(choose);
            }
            const node=grid.add(...columns);
            if(item.recommended)node.dataset.recommended='true';
        }
        const good=assessed.filter(r=>!r.issues.length);
        const best=good.filter(r=>r.recommended);
        summary.replaceChildren(el('strong','',good.length+' / '+m.tasks.length+tr(' 个可用点',' verified points')),
            ...best.map(r=>el('span','rs-count','#'+r.task.variant+' · '+tr('建议','Suggested')+' '+r.task.value+' '+m.unit)));
        if(!best.length)summary.append(el('span','rs-sub',tr('暂无符合条件的推荐值','No eligible setting yet')));
        box.replaceChildren(grid.wrap);
        if(scroll){grid.wrap.scrollTop=scroll[0];grid.wrap.scrollLeft=scroll[1];}
        if(!invalid)selectedSync();else{selected.clear();clearCheck();}
        lock();
    }
    tol.addEventListener('input',()=>{if(!busy()){setNote(note,'');draw();}});
    function schedule(){
        win.clearTimeout(loop);
        if(auto.checked && !signal.aborted)loop=win.setTimeout(()=>{
            if(!busy() && !pending && !doc.hidden && !doc.querySelector('.rs-batch-results dialog[open]'))scan(true);
            else schedule();
        },60000);
    }
    auto.onchange=schedule;
    signal.addEventListener('abort',()=>win.clearTimeout(loop),{once:true});
    async function scan(automatic){
        if(busy())return;
        clearCheck();complete=false;
        await withBusy(tr('正在核对输入、输出与作业记录…','Checking inputs, outputs and job records…'),async s=>{
            const current=await readCampaign(api,s),next=JSON.stringify(current);
            if(revision!==next){selected.clear();revision=next;}
            manifest=current;
            const m=current;
            metrics.replaceChildren(el('h3','',m.name+' · '+m.engine+' · '+m.axis),
                ...costs(m.resources,m.tasks.length).map(v=>el('span','rs-count',v)));
            review.hidden=api.local || !m.tasks.some(t=>t.files.some(f=>f.name==='run.sh'));
            explanation.textContent=tr('点击任务名返回算例时间线。','Click a task name to see its timeline.')+
                (api.local?'':review.hidden?' '+labels.disabled:tr(' 只允许选择输入核对通过、尚无输出和提交记录的任务。',' Select tasks only after inputs verify and before any output or attempt exists.'));
            rows=[];assessed=[];box.replaceChildren();summary.replaceChildren();status.textContent='';
            try{
                await collectCampaign(api,current,{signal:s,automatic,onResult:(item,n)=>{
                    rows.push(item);update(n,m.tasks.length);
                    if(n===1 || n%8===0)setNote(note,tr('正在汇总 ','Reading ')+n+' / '+m.tasks.length);
                }});
                complete=true;
                status.textContent=tr('上次核对 ','Last checked ')+new Date().toLocaleString(ui.english?'en-US':'zh-CN');
                setNote(note,'');
            }finally{if(!signal.aborted)draw();}
        },lock);
        if(!complete){selected.clear();assessed=[];summary.replaceChildren();box.replaceChildren();status.textContent='';auto.checked=false;review.disabled=chart.disabled=save.disabled=true;box.inert=true;}
        schedule();
    }
    function saveData(){
        if(!complete || !assessed.length)return;
        withBusy(tr('正在保存…','Saving…'),async()=>{
            const name=manifest.name+'-summary.dat';
            const response=await api.save(name,campaignTable(manifest,assessed,tol.valueAsNumber));
            if(response?.cancelled)return setNote(note,tr('已取消保存。','Save cancelled.'));
            recordCase(api.storage,api.server,api.folder,{type:'data',artifact:name,name:manifestName,engine:manifest.engine});
            setNote(note,tr('已导出汇总表。未核实的行会标为 verified = 0。','Summary exported. Unverified rows carry verified = 0.'));
        },lock);
    }
    function plot(){
        const curves=campaignCurves(assessed,manifest.unit);
        if(!curves.length || !complete)return;
        if(curves.length>64)return setNote(note,tr('最多 64 组曲线。请导出数据分组绘图。','At most 64 curves. Save the table to plot groups separately.'),true);
        showFigureStudio(doc,{kind:'campaign',title:manifest.name,xLabel:manifest.axis+' ('+manifest.unit+')',yLabel:'ΔE (meV/atom)',curves},
            async graphic=>{
                const reply=await api.saveChart(graphic);
                if(!reply?.cancelled)recordCase(api.storage,api.server,api.folder,{type:graphic.kind==='plot-interval'?'data':'figure',artifact:manifest.name+'.'+graphic.format,
                    name:manifestName,engine:manifest.engine});
                return reply;
            },panel);
    }
    async function fresh(s){
        if(JSON.stringify(await readCampaign(api,s))!==revision)throw Object.assign(Error('manifest'),{campaign:'manifest'});
    }
    function prepare(){
        if(!complete || !selected.size || api.local)return;
        clearCheck();
        withBusy(tr('正在核对远程输入文件和脚本…','Checking remote inputs and scripts…'),async s=>{
            await fresh(s);
            const items=selectedTasks();
            pending=await prepareDispatch(api,manifest,items,s,update);
            s.throwIfAborted();
            const script=ref(el('pre','batch-code'),'batch-script');script.tabIndex=0;
            const choose=select('batch-job-script',items.map(t=>[t.id,t.id]));
            const viewScript=()=>{script.textContent=pending.records.find(r=>r.task.id===choose.value).script;};
            choose.onchange=viewScript;viewScript();
            const approve=input('checkbox','batch-approve');
            const send=btn(tr('确认提交所选任务','Submit selected jobs'),'batch-submit',submit,'primary');
            send.disabled=true;approve.onchange=()=>{send.disabled=approve.disabled||!approve.checked;};
            duplicates=vaspDuplicateReview(doc,api,pending.records,signal,approve,send);
            checks.replaceChildren(el('h3','',api.title+' · '+api.folder+' · '+manifest.resources.scheduler),
                el('p','',costs(manifest.resources,items.length).join(' · ')),
                el('p','rs-sub',items.map(t=>t.id).join(', ')),
                ...(duplicates?[duplicates.panel]:[]),
                field(tr('核对逐项脚本','Inspect each job script'),choose),script,
                field(tr('已核对脚本、资源、启动命令及外部依赖，允许在此服务器提交。','I reviewed the scripts, resources, commands and dependencies and approve submission on this server.'),approve),
                row(send,btn(tr('返回','Back'),'batch-reject',clearCheck)));
            checks.hidden=false;checks.scrollIntoView({block:'nearest'});
            setNote(note,tr('请确认目录和脚本。即将提交的命令来自远程文件。','Check the directory and scripts. The commands come from remote files.'));
        },lock);
    }
    async function submit(){
        if(!pending || busy() || !checks.querySelector('[data-rs=batch-approve]:enabled')?.checked)return;
        const plan=pending;clearCheck();
        let n=0;
        await withBusy(tr('正在提交，停止操作不会取消已提交的作业。','Submitting. Stopping will not cancel submitted jobs.'),async s=>{
            await fresh(s);
            await dispatchCampaign(api,manifest,plan,{signal:s,onResult:task=>{
                selected.delete(task.id);update(++n,plan.records.length);
            }});
            setNote(note,n+tr(' 个任务已提交。',' jobs submitted.'));
        },lock);
        if(!signal.aborted){
            draw();
            if(plan.records.some(({task})=>dispatchRecord(api,task)?.uncertain))setNote(note,labels.uncertain,true);
        }
    }
    panel.showModal();void scan(true);
    return panel;
}
