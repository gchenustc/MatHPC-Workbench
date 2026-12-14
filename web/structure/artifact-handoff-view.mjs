import {researchUI,setNote} from './research-ui.mjs';
import {artifactRoutes,previewArtifactHandoff,exportArtifactHandoff} from './artifact-handoff.mjs';
import {handoffAuditButton} from './handoff-audit-view.mjs';

// The only capability needed from the host is its local, no-overwrite ZIP saver.
export function showArtifactHandoff(doc,{saveZip}={}){
    const {tr,english,dialog,el,ref,row,select,field,input,btn}=researchUI(doc);
    const {panel,main,signal,actions}=dialog('rs-artifact-handoff',tr('算例产物交接','Calculation file handoff'),
        tr('只读取你选择的本机文件。确认后另存 ZIP，不覆盖原文件、不连接服务器、不提交作业。',
           'Reads only the local files you choose. Save a new ZIP after review. No overwriting, server access or job submission.'));
    panel.style.width='min(820px, 96vw)';
    actions.prepend(handoffAuditButton(doc));
    panel.style.height='min(750px, 92vh)';
    main.style.overflowWrap='anywhere';
    const mapping=select('artifact-route',[
        ['relax-static',tr('优化 → 静态计算 · CONTCAR → POSCAR','Relaxation → static · CONTCAR → POSCAR')],
        ['scf-dos','SCF → DOS · CHGCAR → CHGCAR']
    ],'relax-static');
    const folder=input('text','artifact-folder',{maxLength:48,autoComplete:'off'});
    const source=input('file','artifact-source'),reference=input('file','artifact-reference');
    const sourceLabel=field('',source),refLabel=field('',reference);
    const hint=el('p','rs-sub'),note=ref(el('p','rs-note'),'artifact-status');
    note.setAttribute('role','status');
    const preview=ref(el('section','rs-card'),'artifact-preview');
    const confirm=input('checkbox','artifact-confirm');
    const previewButton=btn(tr('核对并预览','Check and preview'),'artifact-check',check,'plain');
    const saveButton=btn(tr('另存本机 ZIP','Save local ZIP'),'artifact-save',save,'primary');
    const form=el('section','rs-card');
    form.style.display='grid';form.style.gap='12px';
    const files=el('div','rs-cell-grid');
    files.append(sourceLabel,refLabel);
    for(const control of [mapping,source,reference,folder])control.style.maxWidth='100%';
    form.append(row(field(tr('交接步骤','Handoff step'),mapping),field(tr('ZIP 内目标文件夹','Destination folder in ZIP'),folder)),files,hint,row(previewButton));
    const deliver=row(field(tr('已核对来源、参照与目标，确认打包','I reviewed the source, reference and destination'),confirm),saveButton);
    main.append(form,preview,deliver,note);
    for(const block of main.children)block.style.flexShrink='0';
    let result=null,busy=false;
    const message=(s,err=false)=>setNote(note,s,err);
    function update(){
        for(const control of [mapping,folder,source,reference])control.disabled=busy;
        previewButton.disabled=busy||!source.files.length||!reference.files.length||!folder.value;
        confirm.disabled=busy||!result;
        saveButton.disabled=busy||!result||!confirm.checked||typeof saveZip!=='function';
    }
    function clear(){
        result=null;confirm.checked=false;
        preview.replaceChildren();preview.hidden=true;
        message('');update();
    }
    function choose(){
        const route=artifactRoutes[mapping.value];
        const charge=route.source==='CHGCAR';
        source.value='';reference.value='';folder.value=route.folder;
        sourceLabel.firstChild.textContent=tr('来源：','Source: ')+route.source+(charge?' (≤ 63 MiB)':' (≤ 8 MiB)');
        refLabel.firstChild.textContent=(charge?tr('DOS 目标 POSCAR','DOS target POSCAR'):tr('元素顺序参照 POSCAR','Reference POSCAR for species order'))+' (≤ 8 MiB)';
        hint.textContent=charge
            ?tr('逐项核对元素、晶胞和原子坐标（容差 0.00001 Å），检查电荷网格。仍需自行核实 SCF 收敛、赝势和 DOS 输入。','Checks species, cell, atom positions (0.00001 Å tolerance) and charge grids. Verify SCF convergence, potentials and DOS settings separately.')
            :tr('可选优化前的 POSCAR 作参照。只比对元素顺序和数量，允许弛豫改变晶胞与坐标。请另核实优化收敛及赝势顺序。','Use the original POSCAR as the reference. Only species order and counts must match; the relaxed geometry may differ. Check convergence and potential order separately.');
        clear();
    }
    function render(p){
        preview.replaceChildren(el('strong','',p.source.name+' → '+p.targetPath));
        const line=(label,value)=>{
            const item=el('p','rs-sub');
            item.append(el('strong','',label+'  '),el('span','',value));preview.append(item);
        };
        line(tr('来源与参照一致','Matching species'),p.order+' · '+p.atoms+tr(' 个原子',' atoms'));
        if(p.grid)line(tr('电荷网格','Charge grid'),p.grid+' · '+p.blocks+tr(' 组',' block(s)'));
        const bytes=n=>n.toLocaleString(english?'en-US':'zh-CN')+' B';
        line(tr('源文件与目标逐字节相同','Byte-identical source and target'),bytes(p.size)+' · SHA-256: '+p.sha256);
        line(tr('参照 POSCAR（不打包）','Reference POSCAR (not included)'),bytes(p.reference.size)+' · SHA-256: '+p.reference.sha256);
        line(tr('本机 ZIP','Local ZIP'),p.archiveName+' · '+p.targetPath+' + handoff.json');
        preview.append(el('p','rs-sub',tr('保留源文件全部内容（包括标题、注释和附加数据）。仅在本机保存，请勿直接解压覆盖已有输入。',
            'Includes the entire source file, including title, comments and extra data. Save locally and extract to an empty folder.')));
        preview.hidden=false;
    }
    function report(e){
        if(signal.aborted)return;
        clear();
        message(e.handoff?(english?e.english:e.message):tr('读取或另存失败。请检查文件是否可读，使用新的 ZIP 文件名。','Could not read or save. Check file access and choose a new ZIP filename.'),true);
    }
    async function check(){
        if(busy)return;
        clear();busy=true;update();
        message(tr('正在核对结构和 SHA-256…','Checking structures and SHA-256…'));
        try{
            const p=await previewArtifactHandoff({mapping:mapping.value,folder:folder.value,source:source.files[0],reference:reference.files[0],signal});
            if(!panel.open||signal.aborted)return;
            result=p;render(p);
            if(typeof saveZip==='function')message(tr('已核对，尚未写入文件。','Checked. No files written.'));
            else message(tr('当前窗口仅支持预览。','This window supports preview only.'));
            preview.scrollIntoView({block:'nearest'});
        }catch(e){report(e);}
        finally{busy=false;update();}
    }
    async function save(){
        if(busy||!result||!confirm.checked||typeof saveZip!=='function')return;
        busy=true;update();message(tr('正在重新核对文件…','Rechecking both files…'));
        try{
            const outcome=await exportArtifactHandoff(result,{confirmed:confirm.checked,signal,saveZip:(name,blob)=>
                panel.open&&!signal.aborted?saveZip(name,blob):{cancelled:true}});
            if(signal.aborted)return;
            confirm.checked=false;
            if(outcome?.cancelled)message(tr('已取消，未保存。','Cancelled. No ZIP saved.'));
            else{
                result=null;
                message(outcome?.path?tr('本机已另存：','Saved locally: ')+outcome.path:tr('已请求下载 ZIP。','ZIP download requested.'));
            }
        }catch(e){report(e);}
        finally{busy=false;update();}
    }
    mapping.onchange=choose;
    source.onchange=reference.onchange=folder.oninput=clear;
    confirm.onchange=update;
    choose();panel.showModal();
    return panel;
}
