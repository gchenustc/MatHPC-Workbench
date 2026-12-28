// An explicit SCF result can precede an incomplete force evaluation. Count
// messages and paired evaluations independently without creating a fake step.
export function cp2kScfEvidence(run) {
    const evaluations=run.evaluations ?? [];
    let paired=0,bad=0;
    for (const item of evaluations) {
        if (typeof item.scfOK!=='boolean') continue;
        paired++;
        if (!item.scfOK) bad++;
    }
    const failed=Math.max(bad,run.scfFailures ?? 0);
    const total=Math.max(paired+failed-bad,run.scfReports ?? 0);
    return {total,failed,unpaired:total-paired,unreported:evaluations.length-paired};
}

// Run-level evidence. A run can contain several initial guesses, so an
// explicit fallback must remain visible even if a later read was attempted.
export function cp2kWavefunction(ev,english=false) {
    if (!ev) return;
    const t=(zh,en)=>english ? en : zh;
    const {requested,read,fallback,fallbacks}=ev;
    const note=[];
    if (requested) note.push(t('本段请求用已有波函数作为初猜。','This run requested a wavefunction restart.'));
    if (fallback) note.push(t('程序明确改用原子初猜。请检查重启文件名和路径。',
        'CP2K fell back to an atomic guess. Check the restart filename and path.')+
        (fallbacks>1 ? t(' 本段回退次数 ',' Fallbacks in this run ')+fallbacks : ''));
    if (read) note.push(t('计时表记录的读取调用次数 ','Read calls in the timing table ')+read.calls+
        t('。仅凭调用次数无法确认波函数已被采用。','. This alone cannot confirm that a wavefunction was used.'));
    if (!read && !fallback && requested)
        note.push(t('未见读取或回退记录。','No read or fallback was recorded.'));
    if (!note.length) return;
    return {title:fallback ? t('已改用原子初猜','Fell back to an atomic guess') :
        read ? t('已记录波函数读取调用','Wavefunction read call recorded') :
        t('仅见波函数重启请求','Wavefunction restart requested'),
        status:fallback ? 'warn' : 'info',note:note.join(english ? ' ' : '')};
}

export function cp2kWavefunctionDat(ev) {
    const {requested,read,fallback,fallbacks}=ev ?? {};
    return [
        requested && 'WFN run evidence restart_requested line '+requested.line,
        fallback && 'WFN run evidence atomic_fallback first lines '+fallback.line+'-'+fallback.lastLine+' count '+fallbacks,
        read && 'WFN run evidence read_mo_set_from_restart line '+read.line+' calls '+read.calls+' (use unconfirmed)'
    ].filter(Boolean);
}

// Evidence from the selected run only. An unfinished log can still be growing.
export function reviewResults(engine,{run={},previous,rows=run.rows || [],priorRows=previous?.rows,
    diagnostics=[],linked,reading=false,mainLog=true,segment=run.id,frameStatus,frameProblem=false,failedWithoutSteps=[],unassignedFailureLines=[]},english=false) {
    const t=(zh,en)=>english ? en : zh;
    const checks=[];
    const add=(label,note,status='info')=>checks.push({label,note,status});
    const vasp=engine==='VASP',cp=engine==='CP2K',lam=engine==='LAMMPS';
    const logError=diagnostics.find(d=>/^ERROR(?:\s+on\s+proc\s+\d+)?\s*:/i.test(d.message));
    const failed=run.failed || logError;
    const failureLine=run.failureLine || logError?.line;
    const ended=vasp ? run.finished : cp ? run.ended : run.complete;
    add(t('运行状态','Run status'),failed ? t('发现异常终止标记，请检查日志原文。','Failure marker found. Inspect the log.')+
        (failureLine ? t('原文行号 ',' Source line ')+failureLine : '') :
        !mainLog ? t('配套文件无法证明主程序是否结束。','A companion file cannot establish termination.') :
        ended ? lam ? t('本段有结束记录。','End of segment recorded.') : t('记录了程序结束。','Program exit recorded.') :
        t('未见结束标记，可能仍在计算或输出不完整。','No end marker. The run may still be active or incomplete.'),
        failed ? 'error' : ended && mainLog ? 'ok' : 'info');
    if (failedWithoutSteps.length)
        add(t('其他计算段','Other runs'),t('以下段有异常标记但没有完整离子步，请检查原文。段号 ',
            'Failure before a complete ionic step. Inspect the log for run numbers ')+failedWithoutSteps.join(', '),'error');
    if (unassignedFailureLines.length)
        add(t('段外错误','Errors outside tables'),t('以下错误无法归入某个热力学段，请核对原文行号 ',
            'These errors cannot be assigned to a thermo segment. Check source lines ')+
            unassignedFailureLines.slice(0,8).join(', ')+(unassignedFailureLines.length>8 ? ' …' : ''),'error');
    const meta=run.settings || run.meta || run;
    let count=0,repeats=0,backwards=0,gaps=0,first,last,stride,unavailable=0;
    let scf=0,limit=0,positions=0;
    // Non-increasing LAMMPS records already split the run. Avoid an unbounded
    // step set when a single thermo table contains millions of records.
    const seen=lam ? null : new Set();
    for (const row of rows) {
        count++;
        if (vasp) {
            if (row.scfConverged) scf++;
            else if (meta.NELM>0 && row.data?.scfCount>=meta.NELM) limit++;
            if (row.tables?.includes?.('force') || row.tables?.force) positions++;
        }
        const n=row.step;
        if (!Number.isSafeInteger(n)) {unavailable++;continue;}
        if (seen?.has(n) || lam && last===n) repeats++;
        seen?.add(n);
        first??=n;
        if (last!=null) {
            const delta=n-last;
            if (delta<0) backwards++;
            if (delta>0) {
                if (stride && delta!==stride) gaps++;
                stride=delta;
            }
        }
        last=n;
    }
    if (vasp) {
        add('SCF',t('有 EDIFF 收敛标记的离子步 ','Ionic steps with an EDIFF marker ')+scf+' / '+count+
            (limit ? t('。达到 NELM 且未见标记的步数 ',' · At NELM without a marker ')+limit : '')+
            (scf<count ? t('。缺少标记的步需核对电子迭代。',' · Check the electronic iterations for unmarked steps.') : ''),
            limit ? 'warn' : count && scf===count ? 'ok' : 'info');
    } else if (cp && mainLog) {
        const {total,failed,unpaired,unreported}=cp2kScfEvidence(run);
        add('SCF',total ? [t('未收敛次数 ','Unconverged SCF results ')+failed+' / '+total,
            unpaired && t('尚未匹配到完整力评估的 SCF 记录 ','SCF records without a complete force evaluation ')+unpaired,
            unreported && t('未报告 SCF 的力评估 ','Force evaluations without an SCF result ')+unreported].filter(Boolean).join(' · ') :
            t('没有明确的 SCF 记录，请检查输出级别。','No explicit SCF result. Check print settings.'),
            failed ? 'error' : total && !unreported && !unpaired ? 'ok' : 'info');
        const wfn=cp2kWavefunction(meta.wavefunction,english);
        if (wfn) add(t('波函数重启','Wavefunction restart'),wfn.note,wfn.status);
    }
    if (run.kind==='relaxation' || /^(GEO_OPT|CELL_OPT)$/i.test(meta.type)) {
        const ok=run.ionicConverged || run.optimization==='converged';
        const exhausted=run.optimization==='limit' || vasp && ended && meta.NSW>0 && last>=meta.NSW;
        add(t('结构优化','Optimization'),ok ? t('有收敛标记。','Convergence recorded.') :
            exhausted ? t('已达到步数上限，未确认收敛。','Step limit reached without confirmed convergence.') :
            t('未见收敛标记，请核对最终力和停止条件。','No convergence marker. Check final forces and stopping criteria.'),
            ok ? 'ok' : exhausted || ended ? 'warn' : 'info');
    } else if (lam && run.kind==='minimize') {
        const reason=run.summary?.find(x=>/^Stopping criterion$/i.test(x.name))?.value;
        add(t('最小化停止条件','Minimization stop'),reason || t('未报告。','Not reported.'),
            /maximum|maxiter|maxeval|zero|failed/i.test(reason || '') ? 'warn' : 'info');
    }
    const prior=priorRows?.at(-1)?.step;
    const restart=first!=null && Number.isSafeInteger(prior) && first<=prior;
    const stepNotes=[t('记录 ','Records ')+count,first!=null && t('步号 ','Steps ')+first+' → '+last,
        unavailable && t('无步号 ','No step ')+unavailable,repeats && t('重复 ','Repeated ')+repeats,
        backwards && t('回退 ','Reversed ')+backwards,restart && t('与上一段步号重叠或重置，分段核对。','Step overlap or reset across runs. Check separately.'),
        gaps && t('输出间隔有变化，请核对写出频率。','Spacing varies. Check print intervals.')];
    add(t('步号连续性','Step sequence'),stepNotes.filter(Boolean).join(' · '),repeats || backwards || restart ? 'warn' : 'info');
    const incomplete=run.partial || meta.incompleteSummaries || diagnostics.some(d=>/incomplete|invalid numeric|omitted|malformed/i.test(d.message));
    const frames=[run.missingSteps && t('缺少离子步 ','Missing ionic steps ')+run.missingSteps,
        incomplete && t('有不完整或跳过的记录。','Incomplete or skipped records.'),
        vasp && t('有坐标与力表的记录 ','Records with positions and forces ')+positions+' / '+count,
        cp && linked && t('已配对的轨迹帧 ','Matched trajectory frames ')+linked.matched+' / '+(linked.unmatched+linked.matched),
        cp && linked?.seriesCount>0 && t('主序列中有匹配坐标的记录 ','Series records with matched coordinates ')+linked.covered+' / '+linked.seriesCount,
        lam && frameStatus,
        !vasp && !linked && !frameStatus && t('尚无可核对的轨迹匹配结果。','No verified trajectory match yet.'),
        t('输出间隔不等于丢帧，请结合写出设置判断。','Check output cadence before inferring frame loss.')];
    add(t('记录与结构帧','Records and frames'),frames.filter(Boolean).join(' · '),
        incomplete || run.missingSteps || linked?.unmatched || frameProblem || vasp && positions>0 && positions<count ? 'warn' : 'info');
    const before=previous?.settings || previous?.meta || previous;
    const keys=vasp ? [...new Set([...Object.keys(meta),'kmesh'])] :
        cp ? ['type','ensemble','timestep','targetPressure','printLevel','outputStride'] : ['kind','units','dimension','normalization','style','columns'];
    const field=(part,props,k)=>k==='columns' ? part.columns?.map(c=>c.name).join(', ') : k==='kmesh' ? part.kmesh : props[k];
    const changes=[];
    let compared=0;
    if (before) for (const k of keys) {
        const a=field(previous,before,k),b=field(run,meta,k);
        if (a==null || b==null) continue;
        compared++;
        const format=v=>typeof v==='object' ? JSON.stringify(v,Object.keys(v).sort()) : String(v);
        if (format(a)!==format(b)) changes.push(k+' '+format(a)+' → '+format(b));
    }
    add(t('与上一段相比','Compared with previous run'),changes.length ? changes.join(' · ') :
        compared ? t('共同报告的参数未发现变化。','No changes among shared parameters.') :
        t('没有上一段或缺少共同参数。','No previous run or comparable parameters.'),changes.length ? 'warn' : 'info');
    return {engine,segment,reading,checks};
}

export function showReview(root,engine,options) {
    const doc=root.ownerDocument;
    const english=(doc.defaultView.rdtLocale?.language || doc.documentElement.lang).startsWith('en');
    const {checks,segment,reading}=reviewResults(engine,options,english);
    const el=(tag,text)=>Object.assign(doc.createElement(tag),{textContent:text});
    const dialog=el('dialog','');dialog.className='result-review';dialog.dataset.rdtVerbatim='';
    const title=el('h2',engine+(english ? ' · Result checks' : ' · 结果可信度检查'));
    dialog.setAttribute('aria-label',title.textContent);
    const close=el('button',english ? 'Close' : '关闭');close.onclick=()=>dialog.close();
    title.dataset.glyph='shield';close.dataset.glyph='close';
    const head=el('header','');head.append(title,close);
    dialog.append(head,el('p',(english ? 'Run ' : '运行段 ')+(segment || '—')+
        (reading ? (english ? ' · Reading in progress' : ' · 正在读取') : '')+
        (english ? ' · Snapshot of reported evidence. Verify scientific validity independently.' : ' · 基于打开此窗口时的已读记录。计算是否可信仍需结合模型和收敛测试判断。')));
    for (const {label,note,status} of checks) {
        const row=el('div','');row.dataset.status=status;
        const labels=english ? {info:'Info',ok:'Recorded',warn:'Review',error:'Error'} : {info:'说明',ok:'已确认',warn:'请核对',error:'异常'};
        const badge=el('small',labels[status]);
        badge.dataset.glyph=({info:'info',ok:'check',warn:'alert',error:'alert'})[status] || 'info';
        row.append(badge,el('strong',label),el('span',note));dialog.append(row);
    }
    dialog.onclose=()=>dialog.remove();root.append(dialog);dialog.showModal();
}
