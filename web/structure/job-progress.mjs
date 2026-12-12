import {calculationSource,outputCandidates,validBasename} from './calculation-source.mjs';
import {logAge} from './case-evidence.mjs';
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
export function jobPhase(state) {
    if (/^(?:PENDING|CONFIGURING|REQUEUED|Q|H|W|T)$/i.test(state)) return 'waiting';
    if (/^(?:RUNNING|R)$/i.test(state)) return 'running';
    return 'other';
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
    const caption=el('p','rs-sub');
    root.append(header,sourceLine,customBox,summary,scale,footer,notice,caption);
    let current,result,timer,sources=[],job=api.initial,closed=false,chosen='',lastStamp='';
    const note=(msg,bad=false)=>setNote(notice,msg,bad);
    function schedule() {
        win.clearTimeout(timer);
        if (closed || !auto.checked || current) return;
        timer=win.setTimeout(()=>{if (doc.hidden) schedule();else void update(true,true);},30000);
    }
    function dispose() {closed=true;win.clearTimeout(timer);current?.abort();reader.stop();}
    function reset() {
        result=null;open.hidden=true;summary.replaceChildren();
        scale.hidden=footer.hidden=true;caption.textContent='';
    }
    function showEstimate() {
        if (!result) return;
        const active=jobPhase(job.state)==='running';
        const manual=active && !result.ended && !result.failed && !result.timing?.conflict && !['static','relaxation','minimize','GEO_OPT','CELL_OPT','ENERGY','ENERGY_FORCE'].includes(result.mode) &&
            Number.isSafeInteger(result.step);
        const info=active ? estimateProgress(result,manual ? target.value : undefined) : {};
        estimate.hidden=!manual;
        footer.hidden=false;
        scale.hidden=!info.target;
        if (info.target) { scale.max=info.target;scale.value=result.step; }
        let line;
        if (info.invalid || target.validity.badInput) line=tr('请填写不小于当前步的正整数。','Use an integer at least as large as the current step.');
        else if (!active) line=tr('仅运行中的作业估算剩余时间。','Estimates apply only to running jobs.');
        else if (result.failed || result.ended) line=tr('本段有终止标记。','This segment has a termination marker.');
        else if (result.timing?.conflict) line=tr('运行参数和记录类型不一致，无法估时。','The run parameters and record type disagree. No time estimate.');
        else if (!manual && info.eta==null) line=tr('没有明确的目标步数，不估算结束时间。','No definite step target. Completion time is unknown.');
        else {
            const targetNote=info.target ? tr('还需 ','Remaining ')+info.left+tr(' 步',' steps')+
                ' · '+(info.source==='manual' ? tr('手动目标','Manual target') : info.source)+' '+info.target : '';
            const seconds=info.reported ? tr('日志报告的剩余时间','Time left reported in log') :
                result.timing?.seconds ? tr('最近 ','Last ')+result.timing.samples+tr(' 个计时样本的中位数 ',' timing samples, median ')+
                    Number(result.timing.seconds.toPrecision(4))+' s/step' : '';
            line=[targetNote,seconds,info.eta!=null ? tr('估计剩余 ','Estimated time left ')+duration(info.eta,english) :
                !info.target ? tr('缺少目标步号，可手动填写。','Enter a final step for an estimate.') :
                    tr('没有可靠的每步计时。','No reliable timing per step.')].filter(Boolean).join(' · ');
        }
        eta.textContent=line;
        eta.classList.toggle('rs-problem',!!info.invalid);
    }
    function draw(r) {
        reset();result=r;open.hidden=false;
        const add=(label,value,hint='')=>{
            const box=el('div');
            box.append(el('span','',label),el('strong','',value));
            if (hint) box.append(el('small','',hint));summary.append(box);
        };
        const step=r.pending?.step ?? r.step;
        add(tr('当前步','Current step'),step ?? '—',r.pending ? tr('电子迭代中','Electronic iteration') :
            labels.segment+' '+r.segment+' · '+(labels[r.mode] || r.mode));
        add(labels.energy,metricText(r.metrics.energy),r.metrics.energy?.quantity);
        add(labels.temperature,metricText(r.metrics.temperature));
        if (r.metrics.force) add(labels.force,metricText(r.metrics.force),r.metrics.force.quantity);
        if (r.metrics.moment) add(labels.moment,metricText(r.metrics.moment),r.metrics.moment.quantity);
        if (r.scf) add('SCF',convergenceText(r,labels),r.scfReports ? tr('本段收敛 / 已报告','Converged / reported in run') : '');
        if (r.optimization) add(labels.optimization,labels[r.optimization],r.stop);
        add(labels.termination,labels[resultStatus(r)],r.failureLine && 'L'+r.failureLine);
        const warnings=[r.pending && tr('能量等取自上个已写出记录。','Metrics refer to the last recorded step.'),
            r.partial && tr('末尾或中间有不完整记录。','Some records are incomplete.'),
            r.evaluations && tr('仅有力评估，无法确认 MD 步。','Force evaluations only. MD steps are unconfirmed.'),
            r.outside && tr('段外错误 L','Errors outside tables L')+r.outside.join(', '),
            r.age==='unknown' && tr('未核实文件与本次作业的时间关系。','File timing could not be verified against the job start.'),
            !r.stdout && tr('按工作目录选择，请核对该文件属于此作业。','Selected from the working directory. Verify that it belongs to this job.')];
        caption.textContent=[job.state,r.engine,r.path,new Date().toLocaleTimeString(english?'en-GB':'zh-CN')].filter(Boolean).join(' · ');
        note(warnings.filter(Boolean).join(' '),Boolean(r.failed || r.outside));
        showEstimate();
    }
    function sync() {
        stop.hidden=!current;refresh.disabled=file.disabled=engine.disabled=custom.disabled=read.disabled=!!current;
        open.disabled=!!current;
        customBox.hidden=file.value!=='custom';
        read.disabled=!!current || !file.value || file.value==='custom' && !validBasename(custom.value.trim());
        inspect.disabled=read.disabled;
    }
    function changeSource() {
        auto.checked=false;win.clearTimeout(timer);
        chosen=file.value;target.value='';lastStamp='';reset();sync();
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
        win.clearTimeout(timer);sync();
        note(tr('正在核对作业与输出…','Checking job and output…'));
        try {
            if (checkScheduler) {
                const next=await api.refresh(s);
                s.throwIfAborted();
                if (next.start!==job.start || next.work!==job.work || next.out!==job.out) {
                    chosen='';lastStamp='';target.value='';custom.value='';reset();
                }
                job=next;
            }
            if (jobPhase(job.state)==='waiting') {
                reset();sourceLine.hidden=true;file.replaceChildren();chosen='';lastStamp='';target.value='';
                note(tr('作业尚未开始，暂不读取目录中的旧输出。','Waiting to start. Earlier output in the folder has been ignored.'));
                return;
            }
            sourceLine.hidden=false;
            if (!absolute(job.work) && !absolute(job.out)) {
                reset();sourceLine.hidden=true;file.replaceChildren();
                note(tr('调度器没有返回可用的作业目录或输出路径。','No working directory or output path was reported.'));
                return;
            }
            if (!explicit) {
                let listing={};
                if (absolute(job.work)) {
                    try {listing=await reader.list(job.work,s);}
                    catch(e) {s.throwIfAborted();if (!absolute(job.out)) throw e;}
                }
                s.throwIfAborted();
                const files=progressSources(job.work,job.out,listing.entries || [],api.join);
                choices(files);
                if (chosen && !file.value) {
                    chosen='';lastStamp='';target.value='';reset();
                    note(tr('所选文件已不在目录中，请重新选择。','The selected file is no longer listed. Choose another.'),true);
                    return;
                }
                if (!file.value) {
                    if (files.length===1 && !listing.truncated) file.value=files[0].path;
                    else {
                        reset();note(files.length ? tr('发现多个候选，选择属于此作业的输出。','Several candidates found. Choose the output for this job.') :
                            tr('未发现常用日志名，可选择其他文件名。','No standard output found. Enter another filename.'));
                        if (!files.length && absolute(job.work)) file.value='custom';
                        return;
                    }
                }
            }
            const f=file.value==='custom' ? {name:custom.value.trim(),folder:job.work,engine:engine.value} :
                sources.find(d=>d.path===file.value);
            if (!f || !validBasename(f.name)) return;
            const ignoreOlder=()=>{
                reset();auto.checked=false;lastStamp='';
                note(tr('输出早于作业启动时间，已排除旧日志。请选择其他文件。','This output predates the job start. It was excluded. Choose a different file.'),true);
            };
            if(!explicit && logAge(job,f)==='older')return ignoreOlder();
            const stamp=JSON.stringify([f.path,f.size,f.modified]);
            if (polling && result && f.modified && stamp===lastStamp) {draw(result);return;}
            const rows=await reader.read(f,s,{autoLimit:explicit ? 0 : 32*1024*1024,
                progress:({loaded,total})=>note(tr('正在读取 ','Reading ')+f.name+' · '+Math.floor(100*loaded/total)+'%')});
            s.throwIfAborted();
            if (!rows.length) {
                reset();note(tr('尚未识别到计算记录。可选择其他输出。','No calculation records recognized. Try another output.'));return;
            }
            const last=rows.at(-1);
            const age=logAge(job,{modified:last.mtime*1000});
            if(age==='older')return ignoreOlder();
            chosen=file.value;lastStamp=stamp;
            draw({...last,age,stdout:f.stdout});
            if (jobPhase(job.state)==='other') auto.checked=false;
        } catch(e) {
            if (closed) return;
            if (e.large) {
                reset();auto.checked=false;
                note(tr('输出超过 32 MiB，请点击「读取」手动扫描。','Output exceeds 32 MiB. Click Read for a manual scan.'));
                return;
            }
            reset();note(s.aborted ? tr('已停止读取。','Read stopped.') : text(e.message),!s.aborted);
        } finally {
            reader.stop();current=null;
            if (!closed) {sync();schedule();}
        }
    }
    file.onchange=changeSource;engine.onchange=changeSource;custom.oninput=changeSource;
    target.oninput=showEstimate;auto.onchange=schedule;
    reset();void update();
    return dispose;
}
