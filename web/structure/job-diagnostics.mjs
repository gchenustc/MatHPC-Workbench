// A scheduler allocation is not evidence of a running calculation. Keep just
// one observation in memory, scoped to the current job detail and log segment.
export function jobPhase(state) {
    const code=String(state || '').trim().toUpperCase();
    if (/^(?:PENDING|CONFIGURING|REQUEUED|REQUEUE_HOLD|SPECIAL_EXIT|SE|PD|CF|Q|H|W|T)$/.test(code)) return 'waiting';
    if (/^(?:RUNNING|R)$/.test(code)) return 'running';
    if (/^(?:COMPLETED|FAILED|CANCELLED|TIMEOUT|OUT_OF_MEMORY|NODE_FAIL|BOOT_FAIL|DEADLINE|PREEMPTED|REVOKED|CD|CA|TO|OOM|NF|BF|DL|PR|RV|C|F|X)$/.test(code)) return 'terminal';
    // COMPLETING/E, SUSPENDED/S and unrecognised states do not prove exit.
    return 'other';
}

export function readIssue(error) {
    const message=String(error?.message || error || '');
    if (/NEED_PASSWORD|auth(?:entication)? fail|认证失败|密码不正确|需要输入登录密码|已取消输入密码/i.test(message)) return 'auth';
    if (/failed to fetch|network ?error|timed? ?out|connection (?:lost|reset|refused|closed)|socket closed|session is down|channel is not opened|连接.*(?:中断|断开|超时)|网络.*(?:断开|错误)|无法解析服务器地址/i.test(message)) return 'disconnected';
    // Permission denied on an individual file is not a failed login.
    return 'unavailable';
}

const counter=n=>Number.isSafeInteger(n) && n>=0;
const validTime=t=>Number.isFinite(t) && t>0;

// Times are milliseconds on the desktop, except the log's mtime (Unix s).
// Compare observations, not the remote file clock to the desktop clock.
export function observeJob(job,run,{now,schedulerAt,previous,cached=false}) {
    const phase=jobPhase(job.state);
    if (phase==='waiting') return {kind:'waiting'};
    if (!run) return {kind:'unread'};
    if (run.age==='older') return {kind:'older'};
    const point={
        key:JSON.stringify([job.start,job.work,job.out,run.path,run.engine,run.segment,run.mode,run.firstStep]),
        now,readAt:cached ? previous?.readAt : now,path:run.path,engine:run.engine,
        modified:run.mtime*1000,size:run.size,signature:run.signature,
        // A pre-table error and CP2K force evaluations do not establish an MD step.
        segment:counter(run.segment) && run.segment>0 && run.count>0 && !run.evaluations ? run.segment : undefined,
        step:run.evaluations ? undefined : run.step,count:run.count,pending:run.pending?.step,cycles:run.pending?.cycles
    };
    if (run.trailingFailureLine) return {...point,kind:'failed',trailingFailureLine:run.trailingFailureLine};
    if (run.failed || run.error) return {...point,kind:'failed'};
    if (run.ended) return {...point,kind:'ended'};
    if (run.outside?.length || run.conflictingHeader || run.timing?.conflict) return {...point,kind:'conflict'};
    if (phase!=='running' || !validTime(schedulerAt)) return {...point,kind:'snapshot'};

    const base={...point,kind:'observing',since:now,samples:1};
    const p=previous;
    if (!p?.samples || p.key!==point.key || !validTime(p.now) || !(now>p.now) ||
        point.size<p.size || point.modified<p.modified || point.count<p.count ||
        point.step<p.step || point.pending<p.pending ||
        (point.pending===p.pending && point.cycles<p.cycles)) return base;

    if (counter(point.step) && (counter(p.step) ? point.step>p.step : point.step===p.pending))
        return {...base,kind:'advancing',from:p.step,to:point.step};
    if (counter(point.pending) && point.pending>(p.pending ?? p.step))
        return {...base,kind:'advancing',from:p.pending ?? p.step,to:point.pending};
    if (counter(point.pending) && point.pending===p.pending && counter(p.cycles) && point.cycles>p.cycles)
        return {...base,kind:'advancing',electronic:true,from:p.cycles,to:point.cycles};

    // A changed file without a new step may just contain warnings. Conversely,
    // an old timestamp alone, a failed read, or one slow step is not a hang.
    if (point.size!==p.size || point.modified!==p.modified || point.signature!==p.signature ||
        point.count!==p.count || point.step!==p.step || point.pending!==p.pending || point.cycles!==p.cycles)
        return {...base,kind:'changed'};
    const elapsed=(now-p.since)/1000;
    const stride=counter(run.firstStep) && run.count>1 ? Math.max(1,(run.step-run.firstStep)/(run.count-1)) : 1;
    const seconds=run.timing?.seconds;
    const threshold=Math.max(600,Number.isFinite(seconds) && seconds>0 ? 4*stride*seconds : 0);
    const samples=p.samples+1;
    const stalled=samples>=3 && elapsed>=threshold && schedulerAt>=p.since+threshold*1000 &&
        run.age==='possible' && validTime(job.start) && validTime(point.modified) &&
        counter(point.size) && point.size>0 && (counter(point.step) || counter(point.pending));
    return {...point,kind:stalled?'stalled':'unchanged',since:p.since,samples,elapsed,threshold};
}

export function diagnosticText(tr,observation,duration) {
    const d=observation;
    const names={
        waiting:tr('等待启动','Waiting to start'),unread:tr('未读取','Not read'),
        observing:tr('观察中','Observing'),snapshot:tr('日志快照','Snapshot'),
        advancing:tr('日志在推进','Log advancing'),changed:tr('文件有变化','File changed'),
        unchanged:tr('暂未见推进','No advance observed'),stalled:tr('疑似停滞','Possible stall'),
        failed:tr('程序报错','Program error'),ended:d.engine==='CP2K' || d.engine==='VASP' ?
            tr('程序结束标记','Program end marker') : tr('本段已结束','Run end marker'),
        conflict:tr('记录需核对','Check records'),older:tr('已排除旧日志','Older log excluded'),
        auth:tr('需重新认证','Authentication required'),disconnected:tr('连接中断','Connection lost'),
        unavailable:tr('无法读取','Unavailable'),empty:tr('暂无计算记录','No records'),
        manual:tr('等待手动读取','Manual read required')
    };
    let detail='';
    if (d.kind==='observing') detail=tr('单次读取不能确认推进，请稍后刷新。','Refresh later to compare samples.');
    if (d.kind==='advancing') {
        detail=d.from==null ? tr('已写出步号 ','Recorded step ')+d.to :
            (d.electronic ? 'SCF ' : tr('步号 ','Step '))+d.from+' → '+d.to;
    }
    if (d.kind==='changed') detail=tr('尚未确认步号增加。','No confirmed step advance.');
    if (d.kind==='unchanged' || d.kind==='stalled') {
        detail=d.samples+tr(' 次采样，',' samples, ')+duration(d.elapsed)+tr(' 未见更新。',' without change.');
        if (d.kind==='stalled') detail+=tr('请核对写出间隔与标准输出。',' Check the write interval and stdout.');
    }
    if (d.kind==='failed' || d.kind==='ended') detail=tr('仅指所选日志，不代表作业状态。','Log marker only, not scheduler status.');
    if (d.kind==='failed' && d.trailingFailureLine) detail=tr('最后一张热力学表之后出现错误，见 L','Error after the last thermo table at L')+d.trailingFailureLine+
        tr('。当前步未知，请核对调度状态。','. Current step unknown. Check scheduler status.');
    if (d.kind==='ended' && d.engine==='LAMMPS') detail=tr('一段计算结束，不一定是程序退出。','A run can end without exiting LAMMPS.');
    if (d.kind==='auth' || d.kind==='disconnected') detail=tr('请重新连接后刷新，不能据此判断程序退出。','Reconnect and refresh. This does not indicate program exit.');
    return {label:names[d.kind],detail};
}
