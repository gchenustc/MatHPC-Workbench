// Evidence from the selected run only. An unfinished log can still be growing.
export function reviewResults(engine,{run={},previous,rows=run.rows || [],priorRows=previous?.rows,
    diagnostics=[],linked,reading=false,mainLog=true,segment=run.id,frameStatus},english=false) {
    const t=(zh,en)=>english ? en : zh;
    const checks=[];
    const add=(label,note,status='info')=>checks.push({label,note,status});
    const vasp=engine==='VASP',cp=engine==='CP2K',lam=engine==='LAMMPS';
    const failed=run.failed || diagnostics.some(d=>/^ERROR(?:\s+on\s+proc\s+\d+)?\s*:/i.test(d.message));
    const ended=vasp ? run.finished : cp ? run.ended : run.complete;
    add(t('运行状态','Run status'),failed ? t('发现异常终止标记，请检查日志原文。','Failure marker found. Inspect the log.') :
        !mainLog ? t('配套文件无法证明主程序是否结束。','A companion file cannot establish termination.') :
        ended ? lam ? t('本段有结束记录。','End of segment recorded.') : t('记录了程序结束。','Program exit recorded.') :
        t('未见结束标记，可能仍在计算或输出不完整。','No end marker. The run may still be active or incomplete.'),
        failed ? 'error' : ended && mainLog ? 'ok' : 'info');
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
        const evals=run.evaluations || [],reported=evals.filter(r=>typeof r.scfOK==='boolean');
        const bad=reported.filter(r=>!r.scfOK).length;
        add('SCF',run.scfFailures>bad ? t('日志中的 SCF 未收敛标记次数 ','SCF failure markers ')+run.scfFailures+
            t('，部分标记未能对应完整力评估。',' · Some markers lack a complete force evaluation.') :
            reported.length ? t('未收敛的力评估 ','Unconverged force evaluations ')+bad+' / '+reported.length+
            t('，未报告 ',' · Unreported ')+(evals.length-reported.length) :
            t('没有明确的 SCF 记录，请检查输出级别。','No explicit SCF result. Check print settings.'),
            bad || run.scfFailures ? 'error' : reported.length && reported.length===evals.length ? 'ok' : 'info');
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
        lam && frameStatus,
        !vasp && !linked && !frameStatus && t('尚无可核对的轨迹匹配结果。','No verified trajectory match yet.'),
        t('输出间隔不等于丢帧，请结合写出设置判断。','Check output cadence before inferring frame loss.')];
    add(t('记录与结构帧','Records and frames'),frames.filter(Boolean).join(' · '),
        incomplete || run.missingSteps || linked?.unmatched || vasp && positions>0 && positions<count ? 'warn' : 'info');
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
    const head=el('header','');head.append(title,close);
    dialog.append(head,el('p',(english ? 'Run ' : '运行段 ')+(segment || '—')+
        (reading ? (english ? ' · Reading in progress' : ' · 正在读取') : '')+
        (english ? ' · Snapshot of reported evidence. Verify scientific validity independently.' : ' · 基于打开此窗口时的已读记录。计算是否可信仍需结合模型和收敛测试判断。')));
    for (const {label,note,status} of checks) {
        const row=el('div','');row.dataset.status=status;
        const labels=english ? {info:'Info',ok:'Recorded',warn:'Review',error:'Error'} : {info:'说明',ok:'已确认',warn:'请核对',error:'异常'};
        row.append(el('small',labels[status]),el('strong',label),el('span',note));dialog.append(row);
    }
    dialog.onclose=()=>dialog.remove();root.append(dialog);dialog.showModal();
}
