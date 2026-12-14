import {researchUI,setNote} from './research-ui.mjs';
import {handoffPreview} from './research-handoff.mjs';
import {handoffAuditButton} from './handoff-audit-view.mjs';

// This dialog receives only already loaded observations and a local ZIP saver.
// Opening it must never trigger directory traversal, queue queries or file reads.
export function showResearchHandoff(doc,source,archive){
    const {el,ref,field,input,row,btn,tr,dialog,english}=researchUI(doc);
    const {panel,main,actions,signal}=dialog('rs-handoff',tr('科研交接包','Research handoff'),
        tr('只打包已查看的摘要和目录分类，不读取原文件、不上传。','Uses existing summaries and file counts. No source reads or uploads.'));
    panel.style.maxWidth='min(960px,97vw)';
    const labels={
        evidence:tr('证据与图表来源','Evidence and figure links'),
        status:tr('作业与运行状态','Job and run status'),
        settings:tr('参数摘录','Settings excerpts'),
        tables:tr('运行段末步表','Last records'),
        followups:tr('待核对事项','Follow-up checks')
    };
    const choices={},legend={},controls=row(),options=el('section','rs-card');
    options.style.flexShrink='0';
    for(const key of Object.keys(labels)){
        const control=choices[key]=input('checkbox','handoff-'+key,{checked:!['settings','tables'].includes(key)});
        control.onchange=render;
        const item=field(labels[key],control);
        legend[key]=item.lastElementChild;
        controls.append(item);
    }
    const note=ref(el('p','rs-sub'),'handoff-omissions');
    const details=el('p','rs-sub',tr(
        '仅保留匿名编号和允许的字段。排除账号、主机、绝对路径、文件名、作业号、密钥、脚本、原文、图片与自由文本。数值本身可能敏感，请逐项核对。',
        'Only anonymous IDs and approved fields. Accounts, hosts, paths, filenames, job IDs, keys, scripts, source text, images and notes are excluded. Review numerical data before sharing.'));
    const preview=ref(el('pre','rs-card'),'handoff-preview');
    preview.style.cssText='flex:1 0 170px;white-space:pre-wrap;overflow:auto;overflow-wrap:anywhere;tab-size:10;margin:0;user-select:text';
    preview.tabIndex=0;
    preview.setAttribute('aria-label',tr('交接报告预览','Handoff report preview'));
    const contents=ref(el('p','rs-sub'),'handoff-files');
    const feedback=ref(el('p','rs-note'),'handoff-feedback');
    feedback.setAttribute('role','status');
    options.append(controls,details,note);
    const save=btn(tr('保存到本机','Save locally'),'handoff-save',saveZip,'primary');
    actions.prepend(handoffAuditButton(doc),save);
    main.append(options,row(el('h3','',tr('报告预览','Report preview')),contents),preview,feedback);
    let draft,busy=false;
    function render(){
        if(busy)return;
        const include=Object.fromEntries(Object.entries(choices).map(([key,c])=>[key,c.checked]));
        draft=handoffPreview(source,include,english);
        const {counts,rejected,skippedMetrics,empty,text}=draft;
        for(const [key,c] of Object.entries(choices)){
            c.disabled=!counts[key];
            legend[key].textContent=labels[key]+' ('+counts[key]+')';
        }
        const hints=[];
        if(!counts.settings)hints.push(tr('先在时间线检查输入参数，才能加入参数。','Inspect input parameters in the timeline to include settings.'));
        if(!counts.tables)hints.push(tr('先读取运行段，才能加入当前日志末步表。','Read runs to include final records from the current output.'));
        if(rejected)hints.push(tr('省略非标准参数值：','Unsupported parameter values omitted: ')+rejected);
        if(skippedMetrics)hints.push(tr('省略未知物理量或单位：','Unsupported quantities or units omitted: ')+skippedMetrics);
        note.textContent=hints.join(' ');
        contents.textContent=empty?'':['report.txt',include.tables && counts.tables?'results.tsv':'','manifest.json','SHA256SUMS'].filter(Boolean).join(' · ');
        preview.textContent=empty?tr('请选择至少一项有记录的内容。','Select at least one available section.'):text;
        preview.scrollTop=0;
        setNote(feedback,'');
        save.disabled=empty;
    }
    async function saveZip(){
        if(busy || draft.empty || signal.aborted)return;
        busy=save.disabled=true;controls.inert=true;
        setNote(feedback,tr('正在计算文件校验值…','Computing file digests…'));
        try{
            const files=await draft.files();
            if(signal.aborted || !panel.open)return;
            const result=await archive('mathpc-handoff.zip',files,'handoff');
            if(result?.error)throw Error();
            if(!signal.aborted)setNote(feedback,result?.cancelled?tr('已取消保存。','Save canceled.'):
                tr('已请求本机保存。未上传或分享。','Local save requested. Nothing uploaded or shared.'));
        }catch{
            if(!signal.aborted)setNote(feedback,tr('无法生成校验值或保存 ZIP，请检查本机保存权限。','Could not compute checksums or save the ZIP. Check local save access.'),true);
        }finally{
            busy=save.disabled=controls.inert=false;
        }
    }
    render();
    panel.showModal();
}
