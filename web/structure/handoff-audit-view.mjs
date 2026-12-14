import {researchUI,setNote} from './research-ui.mjs';
import {auditHandoffZip} from './handoff-audit.mjs';

const labels={
    verified:['一致','Matched'],changed:['已改变','Changed'],missing:['缺失','Missing'],
    extra:['额外','Extra'],unverified:['未核实','Unverified']
};
const reason={
    match:['长度、CRC 和 SHA-256 一致','Size, CRC and SHA-256 match'],
    legacy:['清单没有 SHA-256，不能仅凭 CRC 判定一致','No SHA-256 in the manifest. CRC alone does not verify the contents.'],
    size:['文件字节数不符','Size mismatch'],sha256:['包内 SHA-256 记录不符','SHA-256 mismatch inside the ZIP'],
    crc:['ZIP 中的 CRC 不符','ZIP CRC mismatch'],absent:['应有的文件不在包内','Expected file not present'],
    unexpected:['不在清单中，请勿打开','Not listed. Do not open.']
};
const failures={
    select:['请一次选择一个本机 ZIP。','Choose a single local ZIP.'],
    read:['读取失败，文件可能已变更。请重新选择。','Read failed. The file may have changed. Select it again.'],
    limit:['文件过小或超限。最多 64 MiB、128 项，清单 1 MiB，校验表 16 KiB。','Invalid size or limit exceeded. Maximum: 64 MiB, 128 entries, 1 MiB manifest, 16 KiB checksums.'],
    schema:['需要本应用导出的算例产物或科研交接 ZIP，且只能有一份对应清单。','Select an original calculation or research handoff ZIP with exactly one supported manifest.'],
    manifest:['清单或 SHA256SUMS 格式有误，无法核实。','Invalid manifest or SHA256SUMS. Checks could not be completed.'],
    path:['包含不安全或不支持的路径。','Unsafe or unsupported path.'],
    duplicate:['发现重名、路径冲突或重复的清单字段。','Duplicate names, conflicting paths or repeated manifest fields.'],
    crc:['清单或 SHA256SUMS 的 CRC 错误。请索取完整副本。','Manifest or SHA256SUMS CRC failed. Request an intact copy.'],
    crypto:['当前环境无法验证 SHA-256。','SHA-256 verification is unavailable in this environment.'],
    unsupported:['不支持重压缩、加密、链接或特殊条目。请使用原始交接包。','Recompression, encryption, links and special entries are not supported. Use the original handoff.'],
    archive:['文件损坏或不是支持的原始 ZIP 格式。','This file is damaged or not in the original supported ZIP format.']
};

export function handoffAuditButton(doc){
    const {btn,tr}=researchUI(doc);
    const button=btn(tr('验收交接 ZIP','Check handoff ZIP'),'handoff-audit',()=>showHandoffAudit(doc),'plain');
    button.dataset.glyph='shield';
    return button;
}

// This view deliberately takes no host API. Never forward a drop to the
// workbook's upload handlers or render untrusted report/manifest contents.
export function showHandoffAudit(doc){
    const open=doc.querySelector('.rs-handoff-audit[open]');
    if(open)return open;
    const {tr,win,dialog,el,input,ref,field,row}=researchUI(doc);
    const {panel,main,signal}=dialog('rs-handoff-audit','','');
    panel.style.cssText='width:min(790px,96vw);height:min(680px,92dvh)';
    panel.querySelector('.rs-heading .rs-sub').style.whiteSpace='normal';
    const zone=ref(el('section','rs-card'),'audit-drop');
    zone.style.cssText='display:grid;gap:8px;border:2px dashed var(--green)';
    const file=input('file','audit-file',{accept:'.zip,application/zip'});
    const picker=field('',file),limits=el('p','rs-sub');
    zone.append(picker,limits);
    const note=ref(el('p','rs-note'),'audit-note'),scope=el('p','rs-sub');
    const retry=ref(el('p','rs-note'),'audit-retry');
    for(const line of [note,retry]){
        line.setAttribute('role','status');
        line.style.overflowWrap='anywhere';
    }
    const totals=ref(row(),'audit-counts'),entries=ref(el('div'),'audit-entries');
    entries.style.cssText='display:grid;gap:7px;overflow-wrap:anywhere;user-select:text';
    main.append(zone,scope,note,retry,totals,entries);
    for(const node of main.children)node.style.flexShrink='0';
    let busy=false,report=null,failure='',name='',skipped=null;
    function render(){
        const title=tr('验收交接 ZIP','Check handoff ZIP');
        panel.setAttribute('aria-label',title);
        panel.querySelector('h2').textContent=title;
        panel.querySelector('.rs-heading .rs-sub').textContent=tr('仅在本机内存核对。不解压到磁盘、不执行、不上传。','Checks run in local memory. No extraction to disk, execution or upload.');
        panel.querySelector('[data-rs=close]').textContent=tr('关闭','Close');
        picker.firstChild.textContent=tr('将一个交接 ZIP 拖到这里，或选择文件','Drop one handoff ZIP here or choose a file');
        limits.textContent=tr('仅支持原始“算例产物交接”和“科研交接包”，不可重新压缩。最多 64 MiB、128 项。','Original calculation and research handoff ZIPs only. Do not recompress. Up to 64 MiB and 128 entries.');
        scope.textContent=tr('只检查包内文件和清单是否一致。文件和校验值都可能被替换，不能证明来源、签名或科学结论。',
            'Checks internal consistency only. Files and checksums can both be replaced. This does not verify authorship, signatures or scientific results.');
        totals.replaceChildren();entries.replaceChildren();
        file.disabled=busy;
        note.dataset.state=busy?'checking':failure?'rejected':report?.status||'idle';
        // A second drop is not a queued audit. Keep its notice separate from
        // the current ZIP's result until the user selects or drops a file again.
        setNote(retry,skipped===null?'':(skipped||tr('本次选择','This selection'))+(busy?
            tr(' 未受理，不会排队。请在当前核对结束后重新拖入或选择。',' was not queued. Drop or choose it again after the current check.'):
            tr(' 未受理。请重新拖入或选择。',' was not accepted. Drop or choose it again.')),true);
        if(busy)return setNote(note,name+' · '+tr('正在核对 CRC 与 SHA-256…','Checking CRC and SHA-256…'));
        if(failure)return setNote(note,tr('未通过：','Rejected: ')+tr(...failures[failure]),true);
        if(!report)return setNote(note,'');
        const artifact=report.kind==='artifact';
        const status=report.status==='verified' ? tr('包内校验一致','Internal checks match') :
            report.status==='issues' ? tr('发现差异，请核查后再使用','Differences found. Review before use.') :
            tr('缺少摘要，无法核实','Missing digests. Cannot verify.');
        setNote(note,[name,artifact?tr('算例产物交接','Calculation file handoff'):tr('科研交接包','Research handoff'),status].join(' · '),report.status!=='verified');
        if(artifact)scope.textContent+=tr(' 参照 POSCAR 不随包提供，未核实。',' The reference POSCAR is not included and was not checked.');
        for(const [key,label] of Object.entries(labels)){
            const badge=el('span','rs-count',tr(...label)+' '+report.counts[key]);
            if(key!=='verified'&&report.counts[key])badge.style.color='var(--rdt-danger)';
            totals.append(badge);
        }
        for(const item of report.entries){
            const card=el('section','rs-card');
            card.dataset.status=item.status;
            const status=el('strong',item.status==='verified'?'':'rs-problem',tr(...labels[item.status]));
            const heading=row(status,el('bdi','',item.name));
            if(item.bytes!=null)heading.append(el('span','rs-sub',item.bytes+' B'));
            card.append(heading,el('p','rs-sub',tr(...reason[item.reason])));
            if(item.reason==='size'){
                if(item.expectedBytes!=null)card.append(el('p','rs-sub',tr('清单：','Manifest: ')+item.expectedBytes+' B'));
                if(item.sourceBytes!=null)card.append(el('p','rs-sub',tr('来源记录：','Source record: ')+item.sourceBytes+' B'));
            }
            if(item.sha256){
                const details=el('details','rs-sub');
                details.append(el('summary','','SHA-256'),el('p','',tr('实际：','Actual: ')+item.sha256));
                if(item.expectedHash)details.append(el('p','',tr('清单：','Manifest: ')+item.expectedHash));
                if(item.sourceHash)details.append(el('p','',tr('来源记录：','Source record: ')+item.sourceHash));
                if(item.sumsHash)details.append(el('p','','SHA256SUMS: '+item.sumsHash));
                details.open=item.reason==='sha256';
                card.append(details);
            }
            entries.append(card);
        }
    }
    async function check(list){
        if(signal.aborted||!panel.open)return;
        const zip=list?.length===1?list[0]:null;
        file.value='';
        if(busy){skipped=zip?.name||'';render();return;}
        skipped=null;failure='';report=null;name='';
        if(!zip){failure='select';render();return;}
        name=zip.name;busy=true;render();
        try{
            report=await auditHandoffZip(zip,{signal});
        }catch(e){
            failure=Object.hasOwn(failures,e.code)?e.code:'archive';
        }finally{
            busy=false;
            if(panel.open&&!signal.aborted)render();
        }
    }
    file.onchange=()=>check(file.files);
    for(const type of ['dragover','drop'])doc.addEventListener(type,e=>{
        if(!panel.open)return;
        e.preventDefault();e.stopPropagation();
        if(type==='drop'&&panel.contains(e.target))void check(e.dataTransfer?.files);
    },{capture:true,signal});
    win.addEventListener('rdt-language-change',render,{signal});
    render();panel.showModal();return panel;
}
