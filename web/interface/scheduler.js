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
    window.rdtScheduler=Object.freeze({status,parse,actionable});
})();
