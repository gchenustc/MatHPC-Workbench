// Read scheduler stdout separately from diagnostics. Rows with an unknown
// layout are shown verbatim; only recognized parent jobs enter totals.
(() => {
    'use strict';
    const slurmId=/^\d+(?:_\d+)?$/;
    const pbsId=/^\d+(?:\[\d*\])?(?:\.[\w-]+)*$/;
    const terminal=/^(?:COMPLETED|CANCELLED|TIMEOUT|FAILED|NODE_FAIL|BOOT_FAIL|OUT_OF_MEMORY|PREEMPTED|REVOKED|DEADLINE|SPECIAL_EXIT)(?:\b|\+)/;
    const waiting=/^(?:PENDING|REQUEUED|REQUEUE_FED|REQUEUE_HOLD|RESV_DEL_HOLD|HOLD|HELD|PD)$/;
    const allocated=/^(?:RUNNING|R|CONFIGURING|CF|COMPLETING|CG|RESIZING|SIGNALING|STAGE_OUT|STOPPED)$/;
    function status(scheduler,raw){
        const s=String(raw || '').trim().toUpperCase(),pbs=scheduler==='pbs';
        const ended=pbs ? /^[CFMX]$/.test(s) : terminal.test(s);
        const queued=pbs ? /^[QHWT]$/.test(s) : waiting.test(s);
        const occupied=pbs ? s==='R' : allocated.test(s);
        const paused=pbs ? /^[SU]$/.test(s) : /^(?:SUSPENDED|S)$/.test(s);
        const color=ended ? (pbs?'closed':s.startsWith('COMPLETED')?'ok':'issue') :
            queued || paused ? 'waiting' : occupied ? 'ok':'unknown';
        const cancel=!ended && (queued || paused || occupied || (pbs && s==='B')) && !/^(?:COMPLETING|CG|STAGE_OUT)$/.test(s);
        return {ended,queued,occupied,paused,color,cancel};
    }
    function slurmLine(line,width){
        const data=line.trim().split('|'),id=data[0].trim();
        if(/^\d+(?:_\d+)?\.(?:batch|extern|interactive|\d+)$/.test(id))return 'step';
        // sacct -P omits the final delimiter but local wrappers sometimes add it.
        if(data.length>width && data.at(-1)==='' && /^(?:\d+-)?\d+:\d\d(?::\d\d)?$/.test(data.at(-2)))data.pop();
        if(data.length<width || !/^\d+(?:_(?:\d+|\[[\d,:\-%]+\])|\+\d+)?$/.test(id))return;
        const row=[id,data.slice(1,data.length-width+2).join('|').trim(),...data.slice(2-width).map(v=>v.trim())];
        if(!/^[A-Za-z_][A-Za-z_+]*(?:\s+by\s+\d+)?$/i.test(row[2]))return;
        return row;
    }
    function pbsLine(line){
        const a=line.trim().split(/\s+/);
        if(!pbsId.test(a[0]))return;
        // qstat -u (user, queue, name, session, nodes, tasks, memory,
        // requested time, state, elapsed), plus the compact six-column form.
        if(a.length>=11 && /^[A-Z]$/.test(a[9]))return [a[0],a[3],a[1],a[10],a[9],a[2]];
        if(a.length>=6 && /^[A-Z]$/.test(a[4]))return a.slice(0,6);
    }
    function parse(text,scheduler,width=9){
        const pbs=scheduler==='pbs',rows=[],notes=[];
        const lines=String(text ?? '').split(/\r?\n/);
        let truncated=false;
        for(const [i,line] of lines.entries()){
            if(!line.trim())continue;
            // At the 4 MiB SSH limit the last line may be cut inside any field.
            if(lines[i+1]?.includes('输出超过 4 MB，已截断') || line.includes('输出超过 4 MB，已截断')){
                truncated=true;notes.push(line);continue;
            }
            const row=pbs?pbsLine(line):slurmLine(line,width);
            if(row==='step')continue;
            if(row)rows.push(row);
            else if(!pbs || !/^(?:[-\s]+|Job\s+(?:id|ID)\b.*|\s*(?:Req'd|Reqd|Req\.?).*|[\w.-]+:\s*)$/i.test(line.trim()))notes.push(line);
        }
        return {rows,notes,truncated};
    }
    const actionable=(scheduler,id)=>(scheduler==='pbs'?pbsId:slurmId).test(String(id));
    // A watch may have an optimistic submission state but no scheduler observation yet.
    function watchEvidence(w,connected,now=Date.now(),english=false){
        const tr=(zh,en)=>english?en:zh;
        const stamp=Number.isSafeInteger(w.verifiedAt)&&w.verifiedAt>0&&w.verifiedAt<=now?w.verifiedAt:0;
        const terminal=!!w.outcome&&w.outcome!=='ended';
        const expiresAt=stamp&&!terminal?stamp+90000:Infinity;
        const problem=(!terminal&&(!connected||w.server!==connected)?'offline':w.checkIssue)||
            (now>=expiresAt?'expired':'');
        const reason=({
            offline:tr('连接中断或未连接','Disconnected or not connected'),
            permission:tr('无查询权限','Permission denied'),
            missing:tr('未找到可核实的调度记录','No verified scheduler record'),
            expired:tr('核实已过期','Check overdue'),
            error:tr('检查失败','Check failed')
        })[problem] || (problem?tr('检查失败','Check failed'):'');
        const verified=!!stamp&&!!w.state&&!reason;
        const label=verified?tr('已核实','Verified'):stamp&&w.state?tr('旧值','Last known'):tr('未核实','Unverified');
        const at=stamp?new Date(stamp).toLocaleString(english?'en-GB':'zh-CN',{hour12:false}):tr('暂无','None');
        const missing=!w.state?tr('缺少状态','State missing'):
            w.outcome&&!w.exit?tr('缺少退出码','Exit code missing'):'';
        return {verified,expiresAt:verified?expiresAt:Infinity,label,detail:[reason,missing,tr('上次核实：','Last verified: ')+at].filter(Boolean).join(' · ')};
    }
    window.rdtScheduler=Object.freeze({status,parse,actionable,watchEvidence});
})();
