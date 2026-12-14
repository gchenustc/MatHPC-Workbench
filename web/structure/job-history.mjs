// Never pass an accounting snapshot to the live progress, cancellation or restart flows.
const terminal=new Set(['COMPLETED','FAILED','CANCELLED','TIMEOUT','OUT_OF_MEMORY','NODE_FAIL','PREEMPTED','BOOT_FAIL','DEADLINE','REVOKED']);
export function historicalPath(value){
    if(typeof value!=='string'||!value.startsWith('/')||value.length>3500||value.trim()!==value||
        /[\x00-\x1f\x7f%*$?\\|]/.test(value)||value.endsWith('+')||
        value.slice(1).split('/').some(part=>!part||part==='.'||part==='..'))return '';
    return value;
}
export function historicalRecord(reply,job){
    const h=reply?.accounting;
    if(reply?.source!=='sacct'||h?.job!==job||!terminal.has(h.state))return;
    return {...h,work:historicalPath(h.work),out:historicalPath(h.out)};
}
export function showSlurmHistory(doc,reply,job,{tr,folder,output}){
    const h=historicalRecord(reply,job);
    if(!h)throw Error(tr('无法核对作业历史。','Cannot verify historical job.'));
    const slot=id=>doc.getElementById(id);
    const card=doc.createElement('section');card.className='card';card.dataset.rdtVerbatim='';
    const line=(title,value)=>{
        const p=doc.createElement('p');p.style.overflowWrap='anywhere';
        p.textContent=title+' · '+(value||tr('未记录','Not recorded'));card.append(p);
    };
    const actions=slot('jobActions');actions.replaceChildren();
    const action=(label,key,run)=>{
        const b=doc.createElement('button');b.dataset.rs=key;b.textContent=label;b.onclick=run;actions.append(b);
    };
    const reasons={
        TIMEOUT:tr('达到时限','Time limit reached'),DEADLINE:tr('超过截止时间','Deadline exceeded'),
        OUT_OF_MEMORY:tr('内存不足','Out of memory'),CANCELLED:tr('已取消','Cancelled'),PREEMPTED:tr('被抢占','Preempted'),
        BOOT_FAIL:tr('启动失败','Boot failure'),NODE_FAIL:tr('节点故障','Node failure'),REVOKED:tr('已撤销','Revoked')
    };
    line(tr('终态','Final state'),h.state);
    line(tr('退出码 : 信号','Exit code : signal'),h.exit);
    line(tr('原因','Reason'),h.reason||reasons[h.state]);
    line(tr('开始','Start'),h.start);line(tr('结束','End'),h.end);line(tr('用时','Elapsed'),h.elapsed);
    line(tr('分配节点','Allocated nodes'),h.nodes);line(tr('分配核数','Allocated CPUs'),h.cores);
    line(tr('工作目录','Working directory'),h.work);line(tr('标准输出','Standard output'),h.out);
    if(h.work)action(tr('打开工作目录','Open working directory'),'history-folder',()=>folder(h.work));
    if(h.out)action(tr('查看输出','View output'),'history-output',()=>output(h.out));
    slot('jobGuidance').replaceChildren();slot('jobProgress').replaceChildren();
    const note=slot('jobSnapshot');note.style.color='';
    note.textContent=tr('历史记录 · sacct · 非实时。只显示可核实的路径；文件可能已移动。','History · sacct · Not live. Only verified paths are shown. Files may have moved.');
    slot('jobGrouped').replaceChildren(card);
    slot('jobRaw').textContent=reply.text||'';
}
