import {calculationSource,outputCandidates,validBasename} from './calculation-source.mjs';
import {logAge} from './case-evidence.mjs';
import {jobPhase,observeJob,readIssue,diagnosticText} from './job-diagnostics.mjs';
import {walltimeAssessment} from './job-walltime.mjs';
export {jobPhase};
import {estimateProgress} from './calculation-summary.mjs';
import {researchUI,metricText,resultLabels,convergenceText,resultStatus,setNote} from './research-ui.mjs';

const folderName=path=>path.slice(0,path.lastIndexOf('/')) || '/';
const basename=path=>path.split('/').at(-1);
const absolute=p=>typeof p==='string' && p.startsWith('/') && !/[\r\n\0]/.test(p);
export function progressSources(work,out,entries,join) {
    const files=new Map();
    const stdout=absolute(out) && out!=='/dev/null' && !out.includes('%') && validBasename(basename(out)) ? out : null;
    if (stdout) files.set(out,{folder:folderName(out),name:basename(out),path:out,stdout:true});
    if (absolute(work)) for (const entry of outputCandidates(entries)) {
        const path=join(work,entry.name);
        files.set(path,{folder:work,name:entry.name,path,stdout:path===stdout,...entry});
    }
    return [...files.values()];
}
export function duration(seconds,english) {
    if (!Number.isFinite(seconds) || seconds<0) return '—';
    if (seconds<1) return '< 1 s';
    const n=Math.ceil(seconds);
    const data=[[Math.floor(n/86400),'d','天'],[Math.floor(n/3600)%24,'h','小时'],[Math.floor(n/60)%60,'min','分'],[n%60,'s','秒']];
    return data.filter(([v])=>v).slice(0,2).map(([v,en,zh])=>v+' '+(english ? en : zh)).join(' ');
}
export function mountJobProgress(root,api) {
    const {doc,win,tr,text,el,ref,btn,row,select,field,input,english}=researchUI(root.ownerDocument);
    const labels=resultLabels(tr),reader=calculationSource(api);
    root.className='rs-space rs-card rs-job';
    root.dataset.rdtVerbatim='';
    const refresh=btn(tr('刷新进度','Refresh progress'),'refresh-job',()=>update(true),'plain');
    const stop=btn(tr('停止读取','Stop reading'),'cancel',()=>{auto.checked=false;current?.abort();},'plain');
    const auto=input('checkbox','follow');
    const summary=el('div','rs-job-numbers');
    const file=select('job-file',[]);
    const custom=input('text','job-name',{maxLength:254,placeholder:tr('工作目录内文件名','File in working directory')});
    const engine=select('job-engine',[['',tr('自动识别','Auto detect')],...['VASP','CP2K','LAMMPS'].map(x=>[x,x])]);
    const target=input('number','target',{min:1,step:1,placeholder:tr('可选','Optional')});
    const eta=ref(el('p','rs-sub'),'eta');
    const customBox=row(custom,engine);
    const header=row(el('h3','',tr('计算进度','Calculation progress')),field(tr('每 30 秒更新','Every 30 s'),auto),refresh,stop);
    const source=field(tr('计算输出','Calculation output'),file);
    const read=btn(tr('读取','Read'),'read-job',()=>update(false,false,true),'primary');
    const open=btn(tr('打开分析','Open analysis'),'open-job',()=>api.open(result.engine,result.path));
    const inspect=btn(tr('异常与续算','Diagnostics and restart'),'inspect-job',()=>{
        const source=file.value==='custom'?{name:custom.value.trim(),folder:job.work,engine:engine.value}:sources.find(f=>f.path===file.value);
        if(source && validBasename(source.name))api.inspect?.(source);
    });
    inspect.hidden=!api.inspect;
    const sourceLine=row(source,read,open,inspect);
    const scale=ref(el('progress'),'job-progress');
    const estimate=field(tr('预计最终步号','Expected final step'),target,tr('续跑请填绝对步号。输入仅用于这次估算。','For restarts, use the absolute final step. This affects only the estimate.'));
    const footer=row(estimate,eta),notice=ref(el('p','rs-note'),'job-notice');
    notice.setAttribute('role','status');
    const cards=ref(el('div','rs-job-numbers'),'job-diagnostics');
    cards.setAttribute('aria-live','polite');
    const estimateCard=ref(el('div'),'job-eta'),remaining=el('strong'),basis=ref(el('small'),'job-eta-basis');
    estimateCard.append(el('span','',tr('日志估计剩余时间','Log time estimate')),remaining,basis);
    const caption=ref(el('p','rs-sub'),'job-source');
    const budgetBox=ref(el('div','rs-job-numbers'),'job-walltime');
    const budgetCard=el('div'),budgetLine=ref(el('span'),'job-walltime-values'),
        budgetNote=ref(el('strong'),'job-walltime-risk'),saved=ref(el('small'),'job-walltime-checkpoint');
    budgetBox.setAttribute('aria-live','polite');
    budgetCard.append(budgetLine,budgetNote,saved);
    budgetBox.append(budgetCard);
    root.append(header,cards,caption,sourceLine,customBox,summary,scale,footer,budgetBox,notice);
    let current,result,timer,sources=[],job=api.initial,closed=false,chosen='';
    let schedulerAt=Date.now(),schedulerIssue='',observation={kind:'unread'},workListing;
    const time=t=>Number.isFinite(t) && t>0 ? new Date(t).toLocaleString(english?'en-GB':'zh-CN',{hour12:false}) : '—';
    function estimateSummary(value,reason) {
        remaining.textContent=value || tr('暂不估时','No estimate');
        basis.textContent=reason;
    }
    function diagnose(kind,path,keep=false) {
        const phase=schedulerIssue?'unavailable':jobPhase(job.state);
        if (kind) observation=keep && observation.readAt && (!path || path===observation.path) ?
            {...observation,kind,samples:0,historical:true} : {kind,path};
        const d=observation;
        cards.dataset.phase=phase;
        cards.dataset.log=d.kind;
        cards.replaceChildren();
        const card=(id,title,value,detail,warning=false,parent=cards)=>{
            const node=ref(el('div'),id);
            node.append(el('span','',title),el('strong',warning?'rs-problem':'',value));
            if(detail) node.append(el('small','',detail));
            parent.append(node);
            return node;
        };
        const states={waiting:tr('排队中','Queued'),running:tr('运行中','Running'),terminal:tr('调度已结束','Job ended'),
            other:tr('调度状态','Scheduler state'),unavailable:tr('调度查询失败','Scheduler unavailable')};
        const provider=api.scheduler==='pbs'?'PBS':api.scheduler==='slurm'?'Slurm':'';
        const pending=schedulerIssue==='checking' ? tr('正在核对调度状态…','Checking scheduler…') :
            schedulerIssue==='cancelling' ? tr('正在等待取消回执。','Waiting for cancellation confirmation.') :
                schedulerIssue==='cancelUnknown' ? tr('取消结果未确认，请刷新进度。','Cancellation unconfirmed. Refresh progress.') :
                    schedulerIssue==='stopped' ? tr('核对已停止，状态未核实','Check stopped. State unverified.') : '';
        const state=pending || [states[phase],!schedulerIssue && job.state].filter(Boolean).join(' · ');
        const stamp=schedulerIssue ? tr('上次 ','Last ')+(job.state || '—')+' · ' : '';
        card('job-scheduler',[tr('调度状态','Scheduler'),provider,api.jobId].filter(Boolean).join(' · '),
            state,stamp+time(schedulerAt),!!schedulerIssue);
        const {label,detail}=diagnosticText(tr,d,s=>duration(s,english));
        const log=card('job-log',tr('日志进展','Log progress'),label,detail,
            ['stalled','failed','conflict','auth','disconnected','unavailable'].includes(d.kind));
        if (d.readAt) {
            const stepLabel=d.trailingFailureLine ? tr('前一张表的步号','Previous table step') :
                d.historical || schedulerIssue ? tr('上次记录步号','Previous step') : tr('最后写出步号','Last recorded step');
            const segment=d.segment ? tr('（日志段 ',' (Log segment ')+d.segment+tr('）',')') : '';
            card('job-last-step',stepLabel+segment,
                d.step ?? '—',tr('文件修改：','Modified: ')+time(d.modified),false,log);
        }
        cards.append(estimateCard);
        estimateSummary('',schedulerIssue ? tr('调度状态待核实','Scheduler state unconfirmed') :
            d.historical ? tr('仅有历史记录','Historical records only') :
            d.trailingFailureLine ? tr('后续运行报错，当前步未知','Later run failed; current step unknown') : label);
        caption.textContent=[d.engine,d.path,d.readAt && (d.historical?tr('上次读取：','Last read: '):tr('读取：','Read: '))+time(d.readAt),
            !d.historical && d.readAt && d.readAt!==d.now && tr('元数据核对：','Metadata checked: ')+time(d.now)].filter(Boolean).join(' · ');
        auto.disabled=phase==='terminal' || !!schedulerIssue;
        if (auto.disabled && schedulerIssue!=='checking') auto.checked=false;
        if (schedulerIssue && api.onCancelState) scale.hidden=footer.hidden=true;
        showBudget();
    }
    const note=(msg,bad=false)=>setNote(notice,msg,bad);
    function schedule() {
        win.clearTimeout(timer);
        if (closed || !auto.checked || current) return;
        timer=win.setTimeout(()=>{if (doc.hidden) schedule();else void update(true,true);},30000);
    }
    function dispose() {closed=true;win.clearTimeout(timer);current?.abort();reader.stop();}
    function reset() {
        result=null;open.hidden=true;summary.replaceChildren();
        scale.hidden=footer.hidden=true;
    }
    function showBudget(info={}) {
        const report=walltimeAssessment({job,scheduler:api.scheduler,jobId:api.jobId,run:result,
            observation,estimate:info,listing:workListing,schedulerAt:schedulerIssue?null:schedulerAt,now:Date.now()});
        const {status,budget,checkpoint}=report;
        const risk=status==='risk',unknown=tr('未知','Unknown');
        budgetBox.dataset.status=status;
        budgetBox.hidden=status==='inactive';
        budgetNote.classList.toggle('rs-problem',risk);
        budgetNote.textContent='';
        saved.textContent='';
        if (budgetBox.hidden) return;
        const limit=status==='unlimited'?tr('无限制','Unlimited'):budget?
            (budget.left===0?'0 s':duration(budget.left,english))+tr('（总时限 ',' (limit ')+duration(budget.limit,english)+tr('）',')'):unknown;
        const estimated=report.eta!=null?duration(report.eta,english):unknown;
        budgetLine.textContent=tr('调度剩余：','Scheduler time left: ')+limit+' · '+tr('日志估计还需：','Log estimate: ')+estimated;
        if (status==='unknown') {
            budgetNote.textContent=report.reason==='refresh'?tr('时间记录不一致或已过期，请刷新进度。','Stale or inconsistent timing. Refresh progress.') :
                report.reason==='scheduler'?tr('缺少可靠的调度时限或已用时间。','No reliable scheduler limit or elapsed time.') :
                    tr('日志或计时证据不足，无法判断超时风险。','Insufficient log or timing evidence to assess risk.');
        } else if (risk) {
            budgetNote.textContent=tr('有超时风险，预计超出约 ','Wall-time risk: estimate exceeds the limit by about ')+
                duration(report.extra,english)+tr('。请核对检查点。','. Review your checkpoint.');
            saved.textContent=checkpoint ? tr('最近检查点候选：','Latest checkpoint candidate: ')+checkpoint.name+' · '+
                time(checkpoint.modified)+' · '+checkpoint.size+' B'+tr('。仅核对文件信息，恢复步号及完整性未知。','. Metadata only; saved step and integrity unknown.') :
                tr('最近检查点：未知。请在「异常与续算」核对重启文件。','Latest checkpoint: unknown. Check restart files under Diagnostics and restart.');
        }
    }
    function showEstimate() {
        if (!result || result.trailingFailureLine || schedulerIssue && api.onCancelState) return;
        const stalled=observation.kind==='stalled';
        const conflict=observation.kind==='conflict';
        const active=!schedulerIssue && !stalled && !conflict && !result.evaluations && jobPhase(job.state)==='running';
        const manual=active && !result.ended && !result.failed && !result.timing?.conflict && !['static','relaxation','minimize','GEO_OPT','CELL_OPT','ENERGY','ENERGY_FORCE'].includes(result.mode) &&
            Number.isSafeInteger(result.step);
        const info=manual && target.validity.badInput ? {invalid:true} :
            active ? estimateProgress(result,manual ? target.value : undefined) : {};
        estimate.hidden=!manual;
        footer.hidden=false;
        scale.hidden=!info.target;
        if (info.target) { scale.max=info.target;scale.value=result.step; }
        let line,headline='',reason='';
        if (info.invalid) line=tr('请填写不小于当前步的正整数。','Use an integer at least as large as the current step.');
        else if (stalled) line=tr('日志疑似停滞，暂不估时。','Estimate paused while the log may be stalled.');
        else if (conflict) line=tr('运行记录存在冲突，请核对日志。','Conflicting run records. Check the log.');
        else if (result.evaluations) line=tr('仅有力评估，无法确认 MD 步。','Force evaluations only. MD steps are unconfirmed.');
        else if (!active) line=tr('仅运行中的作业估算剩余时间。','Estimates apply only to running jobs.');
        else if (result.failed || result.ended) line=tr('本段有终止标记。','This segment has a termination marker.');
        else if (info.left===0) line=tr('已达到目标步 ','Target step ')+info.target+
            tr('。这不代表整个作业已结束。',' reached. This does not confirm job completion.');
        else if (!manual && info.eta==null) line=tr('没有明确的目标步数，不估算结束时间。','No definite step target. Completion time is unknown.');
        else {
            const goal=info.target ? (info.source==='manual' ? tr('手动目标','Manual target') : info.source)+' '+info.target : '';
            const targetNote=goal ? tr('还需 ','Remaining ')+info.left+tr(' 步',' steps')+' · '+goal : '';
            const seconds=info.reported ? tr('日志报告的剩余时间','Time left reported in log') :
                result.timing?.seconds ? tr('最近 ','Last ')+result.timing.samples+tr(' 个计时样本的中位数 ',' timing samples, median ')+
                    Number(result.timing.seconds.toPrecision(4))+' s/step' : '';
            if (info.eta!=null) {
                headline=duration(info.eta,english);
                reason=[goal,info.reported ? tr('日志直接报告 CPULeft','Log-reported CPULeft') : seconds,
                    result.age==='unknown' && tr('文件时间未核实','File time unverified'),
                    result.partial && tr('记录不完整','Incomplete records')].filter(Boolean).join(' · ');
            }
            line=[targetNote,seconds,info.eta!=null ? tr('估计剩余 ','Estimated time left ')+headline :
                !info.target ? tr('缺少目标步号，可手动填写。','Enter a final step for an estimate.') :
                    tr('没有可靠的每步计时。','No reliable timing per step.')].filter(Boolean).join(' · ');
        }
        estimateSummary(headline,reason || line);
        eta.textContent=line;
        eta.classList.toggle('rs-problem',!!info.invalid);
        showBudget(info.invalid?{}:info);
    }
    function draw(r,cached=false) {
        reset();result=r;open.hidden=false;
        const previous=observation;
        observation=observeJob(job,r,{now:Date.now(),schedulerAt:schedulerIssue?null:schedulerAt,previous,cached});
        // Manual targets refer to one run only, not subsequent segments in the same file.
        if (previous.key!==observation.key || observation.step<previous.step) target.value='';
        diagnose();
        const add=(label,value,hint='')=>{
            const box=el('div');
            box.append(el('span','',label),el('strong','',value));
            if (hint) box.append(el('small','',hint));summary.append(box);
        };
        const warnings=[r.pending && tr('能量等取自上个已写出记录。','Metrics refer to the last recorded step.'),
            r.partial && tr('末尾或中间有不完整记录。','Some records are incomplete.'),
            r.evaluations && tr('仅有力评估，无法确认 MD 步。','Force evaluations only. MD steps are unconfirmed.'),
            r.outside && tr('段外错误 L','Errors outside tables L')+r.outside.join(', '),
            r.age==='unknown' && tr('未核实文件与本次作业的时间关系。','File timing could not be verified against the job start.'),
            !r.stdout && tr('按工作目录选择，请核对该文件属于此作业。','Selected from the working directory. Verify that it belongs to this job.')];
        note(warnings.filter(Boolean).join(' '),Boolean(r.failed || r.outside));
        if (r.trailingFailureLine) return;
        if (r.pending) add(tr('当前步','Current step'),r.pending.step ?? '—',tr('电子迭代中','Electronic iteration'));
        else if (observation.segment) add(tr('记录步号','Recorded step'),observation.step ?? '—',
            labels.segment+' '+observation.segment+' · '+(labels[r.mode] || r.mode));
        add(labels.energy,metricText(r.metrics.energy),r.metrics.energy?.quantity);
        add(labels.temperature,metricText(r.metrics.temperature));
        if (r.metrics.force) add(labels.force,metricText(r.metrics.force),r.metrics.force.quantity);
        if (r.metrics.moment) add(labels.moment,metricText(r.metrics.moment),r.metrics.moment.quantity);
        if (r.scf) add('SCF',convergenceText(r,labels),r.scfReports ? tr('本段收敛 / 已报告','Converged / reported in run') : '');
        if (r.optimization) add(labels.optimization,labels[r.optimization],r.stop);
        add(labels.termination,labels[resultStatus(r)],r.failureLine && 'L'+r.failureLine);
        showEstimate();
    }
    function sync() {
        stop.hidden=!current;refresh.disabled=file.disabled=engine.disabled=custom.disabled=read.disabled=!!current;
        if (schedulerIssue==='cancelling') refresh.disabled=true;
        open.disabled=!!current;
        customBox.hidden=file.value!=='custom';
        read.disabled=!!current || !file.value || file.value==='custom' && !validBasename(custom.value.trim());
        inspect.disabled=read.disabled;
    }
    function changeSource() {
        auto.checked=false;win.clearTimeout(timer);
        chosen=file.value;target.value='';reset();diagnose('unread',file.value==='custom'?'':file.value);sync();
        note(tr('请确认输出文件后读取。','Confirm the source and click Read.'));
    }
    function choices(files) {
        sources=files;
        const selected=chosen && (chosen==='custom' || files.some(d=>d.path===chosen)) ? chosen : '';
        file.replaceChildren(new win.Option(tr('选择输出文件','Choose output file'),''));
        for (const d of files) file.append(new win.Option((d.stdout ? tr('标准输出 · ','Standard output · ') : '')+d.name,d.path));
        if (absolute(job.work)) file.append(new win.Option(tr('其他文件名…','Other filename…'),'custom'));
        file.value=selected;
    }
    async function update(checkScheduler=false,polling=false,explicit=false) {
        if (closed || current) return;
        current=new AbortController();
        const s=current.signal;
        let querying=checkScheduler,path;
        win.clearTimeout(timer);sync();
        note(tr('正在核对作业与输出…','Checking job and output…'));
        budgetBox.hidden=true;
        if (!explicit) workListing=undefined;
        try {
            if (checkScheduler) {
                if (api.onCancelState) {schedulerIssue='checking';diagnose();}
                const next=await api.refresh(s);
                s.throwIfAborted();
                querying=false;schedulerIssue='';schedulerAt=Date.now();
                if (next.start!==job.start || next.work!==job.work || next.out!==job.out) {
                    chosen='';target.value='';custom.value='';reset();observation={kind:'unread'};
                }
                if (jobPhase(next.state)!==jobPhase(job.state)) {reset();observation={kind:'unread'};}
                job=next;
                diagnose();
            }
            if (jobPhase(job.state)==='waiting') {
                reset();sourceLine.hidden=true;file.replaceChildren();chosen='';target.value='';diagnose('waiting');
                note(tr('作业尚未开始，暂不读取目录中的旧输出。','Waiting to start. Earlier output in the folder has been ignored.'));
                return;
            }
            sourceLine.hidden=false;
            if (!absolute(job.work) && !absolute(job.out)) {
                reset();sourceLine.hidden=true;file.replaceChildren();diagnose('unavailable');
                note(tr('调度器没有返回可用的作业目录或输出路径。','No working directory or output path was reported.'));
                return;
            }
            if (!explicit) {
                let listing={};
                if (absolute(job.work)) {
                    try {listing=await reader.list(job.work,s);}
                    catch(e) {s.throwIfAborted();if (!absolute(job.out) || readIssue(e)!=='unavailable') throw e;}
                }
                s.throwIfAborted();
                workListing=listing;
                const files=progressSources(job.work,job.out,listing.entries || [],api.join);
                choices(files);
                if (chosen && !file.value) {
                    auto.checked=false;diagnose('unavailable',chosen,true);chosen='';target.value='';reset();
                    note(tr('所选文件已不在目录中，请重新选择。','The selected file is no longer listed. Choose another.'),true);
                    return;
                }
                if (!file.value) {
                    if (files.length===1 && !listing.truncated) file.value=files[0].path;
                    else {
                        reset();diagnose(files.length?'unread':'empty');note(files.length ? tr('发现多个候选，选择属于此作业的输出。','Several candidates found. Choose the output for this job.') :
                            tr('未发现常用日志名，可选择其他文件名。','No standard output found. Enter another filename.'));
                        if (!files.length && absolute(job.work)) file.value='custom';
                        return;
                    }
                }
            }
            const f=file.value==='custom' ? {name:custom.value.trim(),folder:job.work,engine:engine.value} :
                sources.find(d=>d.path===file.value);
            if (!f || !validBasename(f.name)) {diagnose('unread');return;}
            path=f.path || api.join(f.folder,f.name);
            const ignoreOlder=()=>{
                reset();auto.checked=false;diagnose('older',path);
                note(tr('输出早于作业启动时间，已排除旧日志。请选择其他文件。','This output predates the job start. It was excluded. Choose a different file.'),true);
            };
            if(!explicit && logAge(job,f)==='older')return ignoreOlder();
            if (polling && result && path===result.path && f.modified>0 &&
                f.modified===result.mtime*1000 && f.size===result.size) {draw(result,true);return;}
            const rows=await reader.read(f,s,{autoLimit:explicit ? 0 : 32*1024*1024,
                progress:({loaded,total})=>note(tr('正在读取 ','Reading ')+f.name+' · '+Math.floor(100*loaded/total)+'%')});
            s.throwIfAborted();
            if (!rows.length) {
                reset();diagnose('empty',path);note(tr('尚未识别到计算记录。可选择其他输出。','No calculation records recognized. Try another output.'));return;
            }
            const last=rows.at(-1);
            const age=logAge(job,{modified:last.mtime*1000});
            if(age==='older')return ignoreOlder();
            chosen=file.value;
            draw({...last,age,stdout:f.stdout});
            if (jobPhase(job.state)==='other') auto.checked=false;
        } catch(e) {
            if (closed) return;
            if (e.large) {
                reset();auto.checked=false;diagnose('manual',path);
                note(tr('输出超过 32 MiB，请点击「读取」手动扫描。','Output exceeds 32 MiB. Click Read for a manual scan.'));
                return;
            }
            const issue=s.aborted?'unread':readIssue(e);
            if (!s.aborted && querying) schedulerIssue=issue;
            else if (querying && schedulerIssue==='checking') schedulerIssue='stopped';
            if (issue==='auth' || issue==='disconnected') auto.checked=false;
            reset();diagnose(issue,path,!s.aborted);note(s.aborted ? tr('已停止读取。','Read stopped.') : text(e.message),!s.aborted);
        } finally {
            reader.stop();current=null;
            if (!closed) {sync();schedule();}
        }
    }
    file.onchange=changeSource;engine.onchange=changeSource;custom.oninput=changeSource;
    target.oninput=showEstimate;auto.onchange=schedule;
    reset();diagnose('unread');
    api.onCancelState?.(pending=>{
        if (closed) return;
        win.clearTimeout(timer);
        schedulerIssue=pending?'cancelling':'cancelUnknown';
        diagnose();sync();
    });
    void update();
    return dispose;
}
