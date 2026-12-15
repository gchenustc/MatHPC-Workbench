import {caseName,classifyCaseItem} from './case-ledger.mjs';
import {jobEpoch} from './case-evidence.mjs';
import {researchUI} from './research-ui.mjs';

// A current-folder listing is evidence of a co-location, not of provenance.
// Normalize the listing (ms) and SFTP stat (seconds) independently. Do not
// assign a timezone to unzoned strings or turn missing timestamps into 1970.
const stamp=value=>jobEpoch(value);
const role=name=>{
    const kind=classifyCaseItem(name);
    if(kind==='input' || /^(?:POSCAR)(?:[._-]|$)/i.test(name))return 'input';
    if(/^(?:OUTCAR|OSZICAR|log\.lammps|stdout|stderr|output)(?:[._-]|$)|\.(?:out|err|log|stdout|o\d+|e\d+)$/i.test(name))return 'log';
    if(kind==='output' || /^CONTCAR(?:[._-]|$)|^XDATCAR(?:[._-]|$)|\.(?:dump|lammpstrj|dcd|traj)$/i.test(name))return 'result';
};
export function caseProof(entries,truncated=false){
    const groups={input:[],log:[],result:[]};
    for(const f of entries){
        if(f.dir || f.link || !caseName(f.name))continue;
        const key=role(f.name);
        if(key)groups[key].push({name:f.name,modified:stamp(f.modified),size:f.size});
    }
    for(const files of Object.values(groups))files.sort((a,b)=>(b.modified||0)-(a.modified||0));
    const latest=groups.input[0],outputs=groups.log.concat(groups.result);
    const incomplete=!!truncated || !latest || !outputs.length || groups.input.some(f=>!f.modified) ||
        outputs.some(f=>!f.modified || !(f.size>0));
    const older=outputs.filter(f=>f.modified<latest?.modified);
    return {groups,latest,older,incomplete,truncated,outputs:new Map(outputs.map(f=>[f.name,f]))};
}

export function proofCard(doc,proof,run){
    const {el,tr,ref,btn}=researchUI(doc);
    const {groups,latest,older,incomplete,truncated}=proof;
    const card=ref(el('details'),'case-evidence-card');
    const selected=run?.name && proof.outputs.get(run.name);
    const modified=stamp(run?.mtime);
    const changed=!!run && (!selected || selected.size!==run.size || !modified || selected.modified!==modified);
    const stale=latest?.modified>modified;
    const message=stale?tr('输入比当前日志新','Input newer than this log'):
        older.length?tr('输入较新，需复核 ','Newer input; check ')+older.length+tr(' 个文件',' files'):
        changed || incomplete?tr('时间或来源待核对','Time or source unverified'):tr('未发现较新的输入','No newer input identified');
    card.dataset.state=stale || older.length?'older':changed || incomplete?'unknown':'checked';
    const title=el('summary',card.dataset.state==='older'?'rs-problem':'',tr('算例证据 · ','Case evidence · ')+message);
    title.style.cursor='pointer';card.append(title);
    card.ontoggle=()=>{
        if(!card.open || card.childElementCount>1)return;
        const when=t=>t?new Date(t).toISOString():tr('时间未知','Time unknown');
        const info=f=>f.name+' · '+when(f.modified)+' · '+(f.size ?? '—')+' B';
        const body=el('div','rs-sub');
        body.style.maxHeight='220px';body.style.overflow='auto';
        body.style.minWidth='min(45vw, 210px)';body.style.whiteSpace='normal';body.style.overflowWrap='anywhere';
        body.append(el('p','',tr('同目录候选，按修改时间（UTC）排列，不代表生成时间或实际依赖。复制、时钟差或同秒写入可能影响判断。',
            'Same-folder candidates by modification time (UTC), not creation times or verified dependencies. Copies, clock skew and same-second writes may obscure changes.')));
        if(truncated)body.append(el('p','rs-problem',tr('目录已截断，证据不全。','Listing truncated; evidence incomplete.')));
        if(run){
            body.append(el('p','',tr('读取的日志：','Read log: ')+info({...run,modified})+' → #'+run.segment+' · '+tr('末步 ','Last step ')+(run.step??'—')));
            if(changed)body.append(el('p','rs-problem',tr('日志与目录快照不一致或信息不全，请刷新。','Listing and read snapshot differ or are incomplete. Refresh.')));
        }
        if(latest)body.append(el('p','',tr('最近输入候选：','Latest input candidate: ')+info(latest)));
        const labels={input:tr('输入','Inputs'),log:tr('日志','Logs'),result:tr('结果','Results')};
        for(const [key,files] of Object.entries(groups)){
            body.append(el('strong','',labels[key]+' · '+files.length));
            if(!files.length)body.append(el('p','',tr('未识别','Not identified')));
            let offset=0;
            const more=btn(tr('显示更多','Show more'),'case-proof-more',append,'plain');
            const list=el('div');
            function append(){
                for(const f of files.slice(offset,offset+30)){
                    const old=key!=='input' && f.modified<latest?.modified;
                    list.append(el('div',old?'rs-problem':'',info(f)+(old?tr(' · 早于输入',' · Older than input'):'')));
                }
                offset+=30;more.hidden=offset>=files.length;
            }
            append();body.append(list,more);
        }
        card.append(body);
    };
    return card;
}
