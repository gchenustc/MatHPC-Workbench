import {researchUI} from './research-ui.mjs';
import {duplicateGroups,vaspIdentity} from './vasp-duplicate.mjs';

// Only this transient view owns the comparison-only sample. It never joins
// prepared tasks, their receipts or the list of files to write.
export function vaspDuplicateReview(doc,api,entries,signal,approve,send){
    const targets=entries.map(t=>t.vasp).filter(Boolean);
    if(!targets.length)return;
    const {tr,el,ref,input,field,row,btn}=researchUI(doc);
    const panel=ref(el('section','rs-card'),'vasp-duplicate-review');
    panel.style.overflowWrap='anywhere';panel.style.flex='none';
    const summary=el('p','rs-sub'),results=el('div');
    summary.setAttribute('role','status');results.tabIndex=0;
    results.style.cssText='max-height:min(26dvh,18rem);overflow:auto;overscroll-behavior:contain';
    const folder=input('text','vasp-compare-directory',{placeholder:'/work/previous',maxLength:3500,autocomplete:'off'});
    const extra=input('text','vasp-compare-files',{placeholder:'custom.dat',maxLength:2048,autocomplete:'off'});
    const add=btn(tr('只读对比','Compare read-only'),'vasp-compare-add',compare,'plain');
    const clear=btn(tr('移除对比','Clear comparison'),'vasp-compare-clear',reset,'plain');
    const path=field(tr('旧算例绝对目录（可选，仅对比）','Prior folder (optional, compare only)'),folder);
    path.style.flex='1 1 16rem';folder.style.width='100%';
    const names=field(tr('旧算例的额外输入文件名（逗号分隔，可选）','Extra input names in prior folder (optional, comma-separated)'),extra);
    const box=row(path,names,add,clear);
    const note=text=>el('p','rs-sub',text);
    const reasons={
        folder:tr('无法核验目录，请用同服务器的完整绝对路径','Folder not verified. Use an absolute path on this server'),
        names:tr('请核对额外输入文件名（最多 24 项）','Check extra input names (up to 24)'),
        missing:tr('缺少文件','Missing file'),file:tr('不是有效普通文件、超限或摘要不可用','Not a valid regular file, over limit or digest unavailable'),
        settings:tr('无法确定依赖或续算设置','Unknown dependency or restart settings'),
        dependency:tr('依赖产物未核验','Dependency output not verified')
    };
    let pending;
    function render(prior){
        const items=prior?[...targets,prior]:targets;
        const {duplicates,single,unverified}=duplicateGroups(items);
        const label=item=>(item===prior?tr('仅对比：','Compare only: '):tr('拟提交：','To submit: '))+item.folder;
        summary.textContent=items.length===1?tr('当前只有一个目录。可添加旧算例进行对比。','One folder only. Add a prior case for comparison.'):
            tr('本次目录：','Folders: ')+items.length+tr(' · 可能重复组：',' · Possible duplicate groups: ')+duplicates.length+
            tr(' · 未核验：',' · Unverified: ')+unverified.length;
        results.replaceChildren();results.scrollTop=0;
        function line(state,title,group){
            const block=el('div');
            block.dataset.duplicateStatus=state;
            block.append(el('strong',state==='different'?'rs-sub':'rs-alert',title));
            for(const item of group)block.append(note(label(item)));
            results.append(block);
        }
        for(const group of duplicates){
            const sample=group[0],files=[...sample.names,...sample.products];
            line('duplicate',tr('可能重复计算：下列目录的输入字节完全相同','Possible duplicate: byte-identical inputs')+' · '+files.join(', '),group);
        }
        for(const item of unverified)line('unverified',tr('未核验：','Unverified: ')+(reasons[item.reason]||reasons.folder)+
            (item.file?' · '+item.file:''),[item]);
        if(single.length)line('different',tr('其他已核验输入（仅限本次对比）','Other verified inputs (only this comparison)'),single);
    }
    function edit(){
        pending?.abort();pending=undefined;
        approve.disabled=approve.checked=false;send.disabled=true;
        add.disabled=!folder.value.trim();clear.disabled=!folder.value&&!extra.value;
        render();
    }
    function reset(){folder.value=extra.value='';edit();}
    async function compare(){
        if(pending || signal.aborted || !panel.isConnected)return;
        edit();
        const directory=folder.value.trim().replace(/\/+$/,'');
        if(!directory || entries.some(t=>t.folder===directory)){
            summary.textContent=tr('请指定拟提交目录以外的旧算例目录。','Choose a prior folder outside the submission list.');
            return;
        }
        const job=pending=new AbortController();
        const extras=extra.value.split(',').map(s=>s.trim()).filter(Boolean);
        approve.disabled=add.disabled=true;
        summary.textContent=tr('正在核对旧算例的输入…','Checking prior inputs…');
        try{
            const sample=await vaspIdentity({...api,folder:directory},job.signal,{extras});
            if(pending===job && panel.isConnected)render(sample);
        }catch(error){
            if(!job.signal.aborted)render({folder:directory,server:api.server,reason:'folder'});
        }finally{
            if(pending===job){pending=undefined;approve.disabled=add.disabled=false;}
        }
    }
    const stop=()=>pending?.abort();
    signal.addEventListener('abort',stop,{once:true});
    folder.oninput=extra.oninput=edit;
    panel.append(el('h3','',tr('VASP 重复计算核对','VASP duplicate check')),
        note(tr('按 SHA-256 比较 INCAR、POSCAR、POTCAR、KPOINTS（可用 KSPACING 替代）、声明输入、依赖产物及已识别的续算文件。仅核对字节，不判断内容可用性、脚本、环境或旧结果。不会自动跳过或提交。',
            'Compare SHA-256 for INCAR, POSCAR, POTCAR, KPOINTS (or KSPACING in INCAR), declared inputs, prerequisites and recognized restart files. Byte checks do not verify usability, scripts, environment or prior results. No automatic skip or submission.')),
        summary,results,box);
    edit();
    return {panel,dispose(){stop();signal.removeEventListener('abort',stop);}};
}
