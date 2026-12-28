import {researchUI,resultLabels,convergenceText,prettyNumber} from './research-ui.mjs';
import {caseHistory,pointQuantity,recordCase,caseName,clearCaseHistory,timelineRows,inputSummary,changedParameters,runWarnings} from './case-ledger.mjs';
import {caseProof,proofCard} from './case-proof.mjs';
import {showRestartChain} from './restart-chain-view.mjs';
import {jobEpoch,readEvidence,engineFor,restartChecks,diagnoseText,diagnosticLabels} from './case-evidence.mjs';
import {calculationSource} from './calculation-source.mjs';
import {metricIdentity,metricNames} from './calculation-summary.mjs';
import {showCaseTrace} from './case-trace.mjs';
import {showResearchHandoff} from './research-handoff-view.mjs';

export function showCaseTimeline(doc,api,initial={}){
    const ui=researchUI(doc);
    const {tr,win,el,row,field,btn,input,select,ref,text,dialog}=ui;
    const {server,folder,storage}=api;
    const labels=resultLabels(tr),diags=diagnosticLabels(tr);
    const names={
        file:tr('目录文件','Files'),input:tr('输入','Input'),script:tr('作业脚本','Job script'),structure:tr('结构','Structure'),
        submitted:tr('提交','Submitted'),observed:tr('作业状态','Job status'),restart:tr('续算','Restart'),
        output:tr('输出','Output'),point:tr('标记','Bookmark'),figure:tr('图片','Figure'),data:tr('数据','Data'),
        batch:tr('批量任务','Batch'),model:tr('候选结构','Candidate')
    };
    const groups={source:['input','script','structure','model'],jobs:['submitted','observed','batch','restart'],
        results:['output','point'],exports:['figure','data']};
    const {panel,main,actions,signal}=dialog('rs-timeline',tr('算例时间线','Case timeline'),[api.title,folder].filter(Boolean).join(' · '));
    const reader=calculationSource(api);
    const list=ref(el('div','rs-event-list'),'timeline-items');
    const detail=ref(el('section','rs-event-detail rs-card'),'timeline-details');
    const left=el('aside','rs-card rs-events'),layout=el('div','rs-timeline-grid');
    const filter=select('timeline-filter',[['',tr('全部记录','All events')],['source',tr('输入与结构','Inputs and structures')],
        ['jobs',tr('作业与续算','Jobs and restarts')],['results',tr('输出与标记','Outputs and bookmarks')],['exports',tr('导出','Exports')]]);
    const query=input('search','timeline-search',{placeholder:tr('文件或作业号','Filename or job ID')});
    query.setAttribute('aria-label',query.placeholder);filter.setAttribute('aria-label',tr('记录类型','Event type'));
    const search=row(filter,query);search.classList.add('rs-event-search');
    const feedback=ref(el('p','rs-note'),'timeline-status');feedback.setAttribute('role','status');
    const progress=ref(el('progress'),'timeline-progress'),cancel=btn(tr('停止','Stop'),'timeline-stop',()=>pending?.abort(),'plain');
    const status=row(feedback,progress,cancel);status.classList.add('rs-event-notice');
    progress.hidden=cancel.hidden=true;
    const engine=select('timeline-engine',[['',tr('自动识别','Auto detect')],['VASP','VASP'],['CP2K','CP2K'],['LAMMPS','LAMMPS']]);
    const file=input('text','timeline-file',{maxLength:255,placeholder:tr('可填任意日志文件名','Any output filename')});
    const scan=btn(tr('读取运行段','Read runs'),'timeline-read',()=>readRuns(),'primary');
    const open=btn(tr('详细分析','Full analysis'),'timeline-open',()=>launch(engine.value || engineFor(file.value,'')));
    const inspect=btn(tr('检查异常与续算','Check run and restart'),'timeline-evidence',check);
    const tools=el('div','rs-source-form');
    tools.append(field(tr('当前目录中的文件','File in this folder'),file),field(tr('程序','Engine'),engine),scan);
    const sourceTitle=el('strong','rs-source-title');
    const sourceToggle=btn(tr('更改来源','Change source'),'timeline-change',()=>{
        const expanding=tools.hidden;
        tools.hidden=!expanding;
        sourceToggle.setAttribute('aria-expanded',String(expanding));
        sourceToggle.textContent=expanding?tr('收起来源','Hide source'):tr('更改来源','Change source');
        if(expanding)file.focus();
    },'plain');
    const restart=btn(tr('续算预演','Restart preview'),'timeline-restart-preview',async()=>{
        if(!api.restartPreview || !valid())return;
        try{
            await api.restartPreview({name:file.value,engine:engine.value || engineFor(file.value,''),
                entries,truncated,active:()=>panel.isConnected});
        }catch(e){if(!signal.aborted)note(text(e.message),true);}
    });
    restart.hidden=!api.restartPreview;
    const toolbar=row(sourceTitle,sourceToggle,inspect,restart,open);toolbar.classList.add('rs-source-actions');
    sourceTitle.hidden=sourceToggle.hidden=true;
    sourceToggle.dataset.glyph='edit';
    const preview=el('div','rs-preview');
    const historyLabel=el('p','rs-sub',tr('文件时间为修改时间，作业状态取自查询时刻。两者均不代表提交时间。','File times show modification. Job status is timestamped at query time. Only a submitted event records submission.'));
    const count=el('span','rs-sub'),reset=btn(tr('清除本机记录','Clear local history'),'timeline-clear',clear,'plain');
    left.append(search,list,row(count,reset),historyLabel);
    const evidence=el('div','rs-sub');
    detail.append(preview,tools,toolbar,evidence,status);
    const content=ref(el('div','rs-event-content'),'timeline-content');detail.append(content);
    layout.append(left,detail);main.append(layout);
    const refresh=btn(tr('刷新','Refresh'),'timeline-refresh',load);
    const summary=btn(tr('多算例汇总','Case summary'),'timeline-summary',()=>api.summary(folder,entries,truncated));
    const campaign=btn(tr('批量结果','Batch results'),'timeline-batch',()=>api.campaign(folder));
    campaign.hidden=true;
    const handoff=btn(tr('科研交接包','Research handoff'),'timeline-handoff',()=>{
        if(!api.archive || !api.active())return note(tr('请重新选择原目录。','Select the original folder again.'),true);
        showResearchHandoff(doc,{entries,truncated,records:caseHistory(storage,server,folder),runs:currentRuns},api.archive);
    });
    handoff.hidden=!api.archive;
    actions.prepend(refresh,summary,campaign,handoff);
    let currentRuns=[];
    let entries=[],choicesCache=[],truncated=false,local=[],selected,pending,selectionSignal=new AbortController(),limit=100;
    const write=record=>recordCase(storage,server,folder,record);
    const stamp=n=>n?new Date(n).toLocaleString(ui.english?'en-GB':'zh-CN',{hour12:false}):'—';
    const exists=name=>entries.find(e=>!e.dir && !e.link && e.name===name);
    function note(value='',error=false){feedback.textContent=value;feedback.classList.toggle('rs-alert',!!error);}
    function resetDetails(){
        currentRuns=[];
        selectionSignal.abort();selectionSignal=new AbortController();
        content.replaceChildren();note();
        sourceTitle.hidden=sourceToggle.hidden=true;tools.hidden=preview.hidden=false;
        detail.classList.remove('rs-loaded');detail.scrollTop=0;
    }
    function setWorking(working){
        progress.hidden=cancel.hidden=!working;
        for(const control of [file,engine,sourceToggle,scan,open,inspect,restart,refresh,summary,handoff,reset,filter,query])control.disabled=working;
        list.inert=working;preview.inert=working;
    }
    async function run(task){
        if(pending || signal.aborted)return;
        if(!api.active())return note(tr('请重新选择原目录。','Select the original folder again.'),true);
        const ctrl=pending=new AbortController();
        const active=AbortSignal.any([ctrl.signal,signal]);
        progress.removeAttribute('value');setWorking(true);note();
        try{await task(active);}
        catch(e){
            if(!signal.aborted)note(active.aborted?tr('已停止。','Stopped.'):e.sourceChanged?
                tr('文件已变化。请重新读取运行段。','Source changed. Read the runs again.'):text(e.message),true);
        }finally{
            reader.stop();pending=undefined;setWorking(false);
        }
    }
    function clear(){
        if(!win.confirm(tr('仅清除此目录的本机操作记录？源文件、图片和作业都将保留。','Clear history for this folder on this device? Files, exports and jobs will remain.')))return;
        try{clearCaseHistory(storage,server,folder);selected=null;redraw();choose(choices()[0]);}
        catch(e){note(e.message,true);}
    }
    function choices(){
        const term=query.value.toLowerCase().trim(),kinds=groups[filter.value];
        return timelineRows(entries,local).filter(r=>(!kinds || kinds.includes(r.type)) &&
            (!term || [r.name,r.artifact,r.job,r.engine,r.state].some(v=>v?.toLowerCase().includes(term))));
    }
    const same=(a,b)=>a && b && (a.id ? a.id===b.id : a.file && b.file && a.name===b.name);
    function caption(r){
        return [r.artifact || r.name || (r.job?'#'+r.job:''),r.job && r.name?'#'+r.job:'',r.state].filter(Boolean).join(' · ');
    }
    function location(r){
        const p=r.point ?? r;
        return [p.engine,p.run!=null?labels.segment+' '+p.run:'',p.step!=null?labels.step+' '+p.step:'',
            p.value!=null?prettyNumber(p.value):'',p.frame!=null?tr('帧 ','Frame ')+p.frame:''].filter(Boolean).join(' · ');
    }
    function redraw(){
        local=caseHistory(storage,server,folder);
        const rows=choicesCache=choices();
        count.textContent=rows.length+' '+tr('条记录','events');
        reset.hidden=!local.length;
        list.replaceChildren();
        for(const r of rows.slice(0,limit)){
            const b=btn('','timeline-event',()=>choose(r),'rs-event');
            b.dataset.event=r.type;b.dataset.source=r.name || '';
            b.setAttribute('aria-pressed',String(!!same(r,selected)));
            const badge=el('span','rs-event-kind',names[r.type]);
            const time=el('time','',stamp(r.at));
            const heading=el('strong','',caption(r));heading.title=caption(r);
            b.append(row(badge,time),heading);
            const info=[r.file?tr('文件修改','Modified'):location(r),r.size!=null?api.formatSize(r.size):''].filter(Boolean).join(' · ');
            if(info)b.append(el('small','',info));
            list.append(b);
        }
        if(rows.length>limit)list.append(btn(tr('更多记录','Show more'),'timeline-more',()=>{limit+=100;redraw();}));
        if(!rows.length)list.append(el('p','rs-sub',tr('无匹配记录。可在右侧输入任意日志文件名。','No matching records. Enter a custom output filename.')));
    }
    function recordActions(point){
        const go=action=>launch(point.engine,{...point,action});
        return row(btn(tr('定位记录','Locate record'),'locate-point',()=>go(),'primary'),
            btn(tr('核对原文','View source'),'locate-source',()=>go('raw')),
            btn(tr('定位结构','Locate structure'),'locate-frame',()=>go('frame')));
    }
    function choose(entry){
        resetDetails();
        const r=selected=entry;
        for(const [i,b] of Array.from(list.querySelectorAll('button.rs-event')).entries())b.setAttribute('aria-pressed',String(!!same(choicesCache[i],entry)));
        preview.replaceChildren();
        file.value=r?.name ?? '';engine.value=r?.engine || r?.point?.engine || engineFor(file.value,'');
        if(!r){
            preview.append(el('h3','',tr('选择记录或指定日志','Choose an event or a log')));
            return;
        }
        const heading=el('h3','',caption(r));
        const meta=[names[r.type],location(r),stamp(r.at)].filter(Boolean).join(' · ');
        preview.append(heading,el('p','rs-sub',meta));
        const sub=r.name && (r.type==='batch' || r.type==='submitted') && entries.find(e=>e.dir && !e.link && e.name===r.name);
        if(sub){
            file.value='';
            const path=api.join(folder,r.name);
            if(r.type==='batch' && api.campaign)preview.append(btn(tr('批量结果','Batch results'),'timeline-child-batch',()=>api.campaign(path)));
            else if(api.timeline)preview.append(btn(tr('打开任务时间线','Open task timeline'),'timeline-child-case',()=>api.timeline(path)));
        }
        if(r.artifact && r.name)preview.append(el('p','rs-sub',tr('导出来源 · ','Exported from · ')+r.name));
        if(!r.file && !sub && r.name && !exists(r.name))preview.append(el('p','rs-alert',tr('当前列表未找到原文件。请确认来源。','The original file is absent from the current listing. Check the source.')));
        if(r.job && api.job)preview.append(btn(tr('查看作业','View job'),'timeline-job',()=>{panel.close();api.job(r.scheduler,r.job);}));
        if(r.point)preview.append(recordActions(r.point));
        if(r.type==='input' || r.type==='restart' || r.type==='script'){
            preview.append(btn(tr('提取输入参数','Inspect input parameters'),'timeline-input',parameters));
            if(r.params)renderParameters(r.params,r);
        }
        if(r.type==='structure' && api.structure)preview.append(btn(tr('打开结构','Open structure'),'timeline-structure',()=>{
            panel.close();api.structure(api.join(folder,r.name));
        },'primary'));
        if(r.incomplete || r.failed)preview.append(el('p','rs-alert',tr('记录有异常或信息不完整。','The record is incomplete or contains an error.')));
        detail.scrollTop=0;
    }
    function renderParameters(params,entry){
        const prev=local.find(r=>r.name===entry.name && r.params && r.at<entry.at);
        const changes=prev?changedParameters(prev.params,params):[];
        const dl=el('dl','rs-meta');
        for(const [k,v] of Object.entries(params))dl.append(el('dt','',k),el('dd','',v));
        if(dl.children.length)content.append(dl);
        if(changes.length){
            content.append(el('h3','',tr('与上次记录的差异','Changes since previous snapshot')));
            for(const c of changes)content.append(el('p','rs-change',c.key+'   '+(c.before || '—')+'  →  '+(c.after || '—')));
        }
        content.append(el('p','rs-sub',tr('仅摘录文件中直接写出的常用设置。含变量、重复区块或引用文件时请核对原文。','Common literal settings only. Check variables, repeated sections and includes in the input.')));
    }
    function parameters(){
        if(!valid())return;
        run(async s=>{
            resetDetails();
            const name=file.value;
            const snapshot=await readEvidence(api,name,s);
            s.throwIfAborted();
            if(snapshot.binary)return note(tr('二进制文件，请用原计算程序核对。','Use the simulation engine to verify binary files.'),true);
            const info=inputSummary(snapshot.text);
            const r={type:info.continuation?'restart':'input',at:Date.now(),name,engine:engine.value,
                params:info.params,continuation:info.continuation,size:snapshot.size,
                incomplete:snapshot.partial || info.includes || info.unfinished || !!info.repeated.length};
            renderParameters(info.params,r);
            const any=Object.keys(info.params).length;
            if(any){write(r);redraw();}
            note(!any?tr('未读到常用参数。','No recognized parameters.'):
                (r.continuation?tr('发现续算设置。','Restart settings found. '):'')+
                (r.incomplete?tr('只显示片段或遇到重复、引用、变量。','Partial input, duplicates, includes or variables.'):
                    tr('已提取参数。','Parameters read.')),r.incomplete || !any);
        });
    }
    function valid(){
        if(!caseName(file.value)){note(tr('请填写当前目录中的单个文件名。','Enter one filename in the current folder.'),true);return false;}
        if(!api.active()){note(tr('本地目录已切换。','The local folder has changed.'),true);return false;}
        return true;
    }
    function launch(kind,point){
        if(!valid())return;
        if(!kind){note(tr('请选择程序，或先读取运行段。','Choose an engine or read the runs first.'),true);return;}
        const path=api.join(folder,file.value);
        panel.close();api.open(kind,path,point);
    }

    function check(){
        if(!valid())return;
        run(async s=>{
            resetDetails();
            const name=file.value;
            const top=await readEvidence(api,name,s,{max:65536});
            const tail=top.partial && !top.binary ? await readEvidence(api,name,s,{tail:true}):top;
            s.throwIfAborted();
            if(top.size!==tail.size || top.mtime!==tail.mtime)return note(tr('文件正在变化，请重新检查。','The file changed. Check again.'),true);
            const kind=engine.value || engineFor(name,top.text);
            engine.value=kind;
            const hits=diagnoseText(tail.text,{tail:tail.partial});
            content.append(el('h3','',tr('异常证据','Diagnostic evidence')));
            const size=tail.partial?tr('仅检查末尾 256 KiB。','Checked the final 256 KiB only. '):'';
            content.append(el('p','rs-sub',size+(tail.binary?tr('二进制文件未作文本诊断。','Binary content was skipped.'):
                hits.length?tr('以下是原文匹配，需结合运行段确认。','Matched text requires review in the relevant run.'):
                tr('未匹配到已知报错。仍需核对结束标志和收敛情况。','No known error matched. Verify termination and convergence.'))));
            for(const hit of hits){
                const label=hit.line?tr('行 ','Line ')+hit.line+' · ':'';
                content.append(el('strong','rs-alert',label+diags[hit.kind]),el('pre','rs-evidence-line',hit.text));
            }
            content.append(el('h3','',tr('续算前核对','Restart checks')));
            const time=jobEpoch(tail.mtime);
            for(const {kind:key,latest,status,found} of restartChecks(kind,entries,{modified:time})){
                const item=el('div','rs-restart-row');
                const label=kind==='VASP'&&key==='wave'?'WAVECAR':diags[key];
                const optional=kind==='VASP'&&key!=='coordinates'&&status==='missing';
                item.append(el('strong','',label),el('span',status==='candidate'||optional?'rs-sub':'rs-alert',diags[status]));
                if(latest)item.append(el('span','rs-sub',[latest.name,api.formatSize(latest.size),stamp(latest.modified)].join(' · ')));
                if(found.length>1){
                    const more=el('details');more.append(el('summary','',tr('其他候选','Other candidates')+' · '+(found.length-1)));
                    for(const f of found.slice(1,31))more.append(el('p','rs-sub',[f.name,api.formatSize(f.size),stamp(f.modified)].join(' · ')));
                    item.append(more);
                }
                content.append(item);
            }
            content.append(el('p','rs-sub',kind==='CP2K' ?
                tr('核对 RESTART 的 STEP_START_VAL、时间、晶胞和粒子数。日志末步与坐标末帧可能不同，勿按行号拼接。','Check STEP_START_VAL, time, cell and atom count in the restart file. Do not join log and trajectory by row number.'):
                kind==='LAMMPS'?tr('核对 restart 对应的步号、单位、势函数和重设步号。dump 不能完整代替二进制重启文件。','Verify the saved step, units, potential and step resets. A dump may lack restart state.'):
                kind==='VASP'?tr('核对 CONTCAR、元素顺序、赝势和 k 点。续算文件按目录列出，点「续算预演 → 读取输入证据」检查 INCAR 所需文件。','Check CONTCAR, species order, potentials and k points. To check which files INCAR requires, choose Restart preview → Read input evidence.'):
                tr('请确认程序和重启文件的对应关系。','Verify the engine and restart file.')));
            content.append(el('p','rs-sub',tr('候选仅依据文件名、大小和修改时间。缺少可选文件并不表示计算失败。','Candidates use filename, size and time. Missing optional files do not establish failure.')));
        });
    }
    const warningText={
        empty:tr('无完整记录','No complete records'),open:tr('未见结束标记','No end marker'),
        failed:tr('异常记录','Error reported'),partial:tr('有未写完的记录','Incomplete record'),
        scf:tr('SCF 异常或未对齐','SCF issue or unpaired evidence'),relax:tr('结构优化未确认收敛','Relaxation unconfirmed'),
        overlap:tr('步号重叠，分段查看','Overlapping steps. Runs shown separately.')
    };
    function readRuns(metric,expected,activeRun,retained){
        if(!valid())return;
        run(async s=>{
            resetDetails();
            const name=file.value;
            const wanted=retained ?? (selected?.name===name?selected.point:undefined);
            metric??=pointQuantity(wanted);
            note(tr('正在核对所选日志…','Checking the selected log…'));
            const runs=await reader.read({folder,name,engine:engine.value,signature:expected},s,
                {trace:{segment:'all',metric,locate:true},progress:({loaded,total})=>{
                    if(total>0 && !s.aborted){progress.max=total;progress.value=loaded;}
                }});
            s.throwIfAborted();
            if(!runs.length)return note(tr('未找到可识别的计算记录。请核对文件和程序。','No recognized runs. Verify the file and engine.'),true);
            currentRuns=runs;
            engine.value=runs[0].engine;
            for(const [i,r] of runs.entries()){
                if(!expected && i>=runs.length-24)write({type:'output',name,engine:r.engine,run:r.segment,size:r.size,
                    count:r.count,step:r.step,mtime:r.mtime,failed:r.failed,ended:r.ended,incomplete:r.partial || !r.ended});
            }
            redraw();
            sourceTitle.textContent=sourceTitle.title=engine.value+' · '+name;
            sourceTitle.hidden=sourceToggle.hidden=false;tools.hidden=preview.hidden=true;
            sourceToggle.textContent=tr('更改来源','Change source');sourceToggle.setAttribute('aria-expanded','false');
            detail.classList.add('rs-loaded');detail.scrollTop=0;
            note();
            const segments=select('timeline-runs',runs.map(r=>[String(r.segment),labels.segment+' '+r.segment+' · '+r.mode+' · '+r.count]),
                String(activeRun || wanted?.run || (selected?.name===name && selected.run) || runs.length));
            if(!segments.value){
                segments.value=String(runs.length);
                if(wanted)note(tr('未找到书签记录的运行段，已显示最后一段。','The bookmarked run is unavailable. Showing the final run.'),true);
            }
            const trace=el('div','rs-trace-wrap');
            const quantity=select('timeline-measure',metricNames.map(k=>[k,labels[k]]));
            let currentPoint;
            const chart=btn(tr('读取曲线','Read curve'),'timeline-curve',
                ()=>readRuns(quantity.value,runs[0].signature,+segments.value,currentPoint?.()));
            chart.dataset.glyph='chart';
            const chain=btn(tr('重启链','Restart chain'),'timeline-chain',()=>{
                if(runs.some(r=>r.curve && r.curve.name!==quantity.value))
                    return note(tr('请先读取所选物理量的曲线。','Read the selected curve first.'),true);
                showRestartChain(doc,runs,quantity.value,api.save);
            },'plain');
            chain.hidden=runs.length<2;
            const options=row(field(labels.segment,segments),field(tr('物理量','Quantity'),quantity),chart,chain);
            options.classList.add('rs-runs');
            content.append(options,trace);
            function selectRun(){
                selectionSignal.abort();selectionSignal=new AbortController();trace.replaceChildren();
                const r=runs[+segments.value-1];
                const warnings=runWarnings(r,runs[+segments.value-2]);
                quantity.value=r.curve?.name || metric || 'energy';
                currentPoint=undefined;
                chart.classList.remove('primary');
                quantity.onchange=()=>chart.classList.toggle('primary',quantity.value!==r.curve?.name);
                if(warnings.length)trace.append(el('p','rs-alert',warnings.map(w=>warningText[w]).join(' · ')));
                const vals=el('dl','rs-meta');
                for(const [key,value] of [[labels.step,[r.firstStep,r.step].map(n=>n ?? '—').join(' → ')],
                    [labels.termination,r.failed ? labels.error:r.ended ? labels.end:labels.open],
                    ...(r.scf?[[labels.scf,convergenceText(r,labels)]]:[]),
                    ...Object.values(r.metrics).map(v=>[metricIdentity(v),prettyNumber(v.value)])])
                    vals.append(el('dt','',key),el('dd','',value));
                const metadata=ref(el('details','rs-step-summary'),'timeline-last');
                const button=el('summary','',tr('末条记录','Final record')+' · '+labels.step+' '+(r.step ?? '—')+
                    ' · '+(r.failed?labels.error:r.ended?labels.end:labels.open)+(r.scf?' · '+labels.scf+' '+convergenceText(r,labels):''));
                metadata.append(button,vals);metadata.open=!r.curve;
                trace.append(metadata);
                if(!r.curve)trace.append(el('p','rs-sub',tr('本段未报告所选量，可换一个物理量再读取。','The selected quantity was not reported. Choose another one.')));
                else currentPoint=showCaseTrace(ui,trace,r,{initial:wanted,signal:selectionSignal.signal,
                    open:point=>launch(r.engine,point),mark:point=>{
                        const ok=write({name,engine:r.engine,type:'point',point});redraw();return ok;
                    }});
            }
            segments.onchange=selectRun;selectRun();
        });
    }
    let requestedCheck=!!initial.diagnose;
    function load(){
        run(async s=>{
            resetDetails();
            note(tr('读取算例目录…','Reading case folder…'));
            const listing=await reader.list(folder,s);
            s.throwIfAborted();entries=listing.entries || [];truncated=!!listing.truncated;
            evidence.replaceChildren(proofCard(doc,caseProof(entries,truncated)));
            campaign.hidden=!api.campaign || !exists('mathpc-batch.json');
            redraw();
            const focus=selected?.name || initial.name;
            const first=choicesCache.find(r=>same(selected,r)) || choicesCache.find(r=>r.name===focus) ||
                choicesCache.find(r=>r.type==='output' && engineFor(r.name,'')) || choicesCache[0];
            choose(!selected && initial.point?{type:'point',at:Date.now(),...initial}:first);
            if(truncated)note(tr('目录列表已截断。可在当前目录中指定完整文件名。','Listing truncated. Enter the full filename.'),true);
            if(requestedCheck && initial.name && exists(initial.name)){requestedCheck=false;file.value=initial.name;engine.value=initial.engine || '';win.setTimeout(check,0);}
        });
    }
    filter.onchange=query.oninput=()=>{limit=100;redraw();list.scrollTop=0;};
    file.oninput=()=>{resetDetails();preview.replaceChildren();selected=null;engine.value=engineFor(file.value,'');};
    engine.onchange=resetDetails;
    win.addEventListener('storage',e=>{if(!pending && (!e.key || e.key.startsWith('rdt.case.events.v1:')))redraw();},{signal});
    signal.addEventListener('abort',()=>{pending?.abort();selectionSignal.abort();reader.stop();},{once:true});
    panel.showModal();load();
    return panel;
}
