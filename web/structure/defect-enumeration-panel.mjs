import {mountOperationPreflight} from './operation-preflight.mjs';
import {cardStatus} from './panel-controls.mjs';
import {researchUI} from './research-ui.mjs';
import {fileSaveMessage} from './save-receipt.mjs';

const kinds=[['vacancy','单空位'],['substitution','单原子替位']];
const names=new Map(kinds);
const tick=(index,item)=>String(index+1)+' · '+item.host+' #'+item.id+' · ×'+item.indices.length;

export function mountDefectEnumeration({el,button,input,field,choices,help,onSubmit,frame,editable,basis,
    run,precision,save,preview,invalidate}) {
    const panel=el('details','swb-defects'), title=el('summary','','不等价点缺陷');
    const badge=cardStatus(title,el);
    const {tr,win}=researchUI(panel.ownerDocument);
    help.add(title,()=>tr(
        '识别原晶胞的对称等价位点，每组取一个代表生成单空位或单原子替位。只改变工作副本，生成未弛豫的几何初态，不指定电荷态，不计算形成能。',
        'Generate one vacancy or substitution per group of symmetry-equivalent sites in the original cell. Working copy only. Unrelaxed geometries without assigned charge states or formation energies.'));
    const bar=(...nodes)=>{const row=el('div','swb-toolbar');row.append(...nodes);return row;};
    const select=(name,list)=>Object.assign(choices(list),{name});
    const kind=select('kind',kinds), host=select('host',[]);
    const dopant=input('text',{name:'dopant',maxLength:3,required:true,placeholder:'Al'});
    const dopantField=field('替位元素',dopant);
    const tolerance=input('number',{name:'tolerance',min:.00001,max:.2,step:'any',value:'.001',required:true});
    const submit=Object.assign(el('button','swb-primary','枚举不等价位点'),{type:'submit'});
    const status=el('p','swb-measure');status.setAttribute('role','status');
    const guide=el('p','swb-hint','请先将当前结构复制到工作副本。');
    const form=el('form','swb-form');
    form.append(bar(field('缺陷类型',kind),field('母体元素',host),dopantField),
        bar(field('识别容差 (Å)',tolerance),submit));
    const output=el('section','swb-doping-results'), candidate=select('candidate',[]);
    const show=button('查看所选构型',display);show.dataset.action='preview-defect';
    const summary=el('p','swb-hint');summary.dataset.defect='summary';
    const caution=el('p','swb-hint','约束方向或位点属性可能破坏几何对称性，已保守地逐位点列出，不合并。');
    const include=input('checkbox',{name:'includeCandidate'});
    const all=button('全选构型',()=>mark(true)),none=button('清空勾选',()=>mark(false));
    const picked=el('span','swb-hint');
    const format=select('format',[['poscar','VASP POSCAR'],['extxyz','ExtXYZ']]);
    const archive=button('导出缺陷 ZIP',write);archive.dataset.action='export-defects';
    const cancel=button('取消打包',()=>job?.abort());
    const report=el('p','swb-hint');report.setAttribute('role','status');
    const files=el('div');
    const requirement=el('p','swb-hint'),poscarWarning=el('p','swb-hint');
    function translate() {
        requirement.textContent=tr('仅用于三维周期晶体。','3D periodic crystals only.');
        poscarWarning.textContent=tr('POSCAR 按元素分组，请复核 POTCAR。','POSCAR groups atoms by species. Check POTCAR order.');
    }
    translate();
    win.addEventListener('rdt-language-change',translate);
    files.append(bar(field('导出此构型',include),all,none,picked),
        bar(field('构型格式',format,()=>tr('每个文件只含一个缺陷，清单记录原始 ID、等价位点与输出顺序。',
            'One defect per file. The manifest records original IDs, equivalent sites and output order.')),archive,cancel),
        poscarWarning,report);
    files.hidden=!save;
    output.append(caution,bar(field('代表原子 ID · 重数',candidate),show),summary,files);
    const checksBefore=mountOperationPreflight({doc:panel.ownerDocument,frame,owner:panel,options:()=>({target:kind.value})});
    panel.append(title,guide,requirement,checksBefore.panel,form,status,output);

    let source, result, api, job, disposed=false;
    const selection=new Set(),index=()=>Number(candidate.value);
    const current=()=>!disposed && result && result.source===frame() && editable();
    function sync() {
        checksBefore.update();
        const busy=Boolean(job);
        guide.hidden=editable();
        dopantField.hidden=dopant.disabled=kind.value!=='substitution';
        submit.disabled=busy || !editable() || !run || !host.value;
        output.hidden=!current();
        poscarWarning.hidden=format.value!=='poscar';
        show.disabled=include.disabled=all.disabled=none.disabled=format.disabled=candidate.disabled=busy || !current();
        include.checked=selection.has(index());
        archive.disabled=busy || !current() || !selection.size;
        picked.textContent='已选 '+selection.size+' 个';
        cancel.hidden=!busy || !result;
    }
    function reset() {
        job?.abort(); result=undefined;
        selection.clear();candidate.replaceChildren();
        badge(''); status.textContent=report.textContent='';
        sync();
    }
    function update() {
        const next=editable() ? frame() : undefined;
        if (next!==source) {
            reset();source=next;
            const before=host.value;
            const elements=[...new Set((source?.atoms ?? []).map(atom=>atom.element).filter(Boolean))];
            host.replaceChildren(...choices(elements.map(e=>[e,e])).options);
            if (elements.includes(before)) host.value=before;
        }
        sync();
    }
    function mark(enabled) {
        selection.clear();
        if (enabled) result?.candidates.forEach((_,i)=>selection.add(i));
        report.textContent='';sync();
    }
    function display() {
        if (!current()) return;
        const i=index(), item=result.candidates[i];
        if (!item) return;
        const values=item.indices.map(k=>source.atoms[k].id);
        const info=names.get(result.kind)+' · '+item.host+(result.dopant ? ' → '+result.dopant : '')+' · ID '+item.id;
        summary.replaceChildren(el('span','','等价位点 ID'),' '+values.join(', ')+' · '+item.position.map(v=>Number(v.toPrecision(6))).join(', ')+' Å');
        sync();
        preview(api.defectFrame(result,i),info,result.kind==='vacancy' ? [] : [item.index]);
    }
    async function generate() {
        if (submit.disabled || !form.reportValidity()) return;
        reset(); invalidate();
        const base=source, controller=job=new AbortController(), signal=controller.signal;
        const options={kind:kind.value,host:host.value,dopant:dopant.value.trim(),tolerance:tolerance.valueAsNumber};
        sync();status.textContent='正在识别空间群…';
        try {
            api=await import('./defect-enumeration.mjs');
            signal.throwIfAborted();
            const data=await api.enumerateDefects(base,options,{run,signal});
            if (disposed || signal.aborted || !editable() || base!==frame()) return;
            result=data;
            candidate.replaceChildren(...choices(data.candidates.map((item,i)=>[String(i),tick(i,item)])).options);
            candidate.value='0';caution.hidden=!result.conservative;
            format.value=basis()==='lattice' ? 'poscar' : 'extxyz';
            if (result.candidates.length<=100) mark(true); else selection.add(0);
            badge('×'+result.candidates.length);
            status.replaceChildren(el('span','',names.get(result.kind)),' · '+result.symmetry.symbol+
                ' (#'+result.symmetry.number+') · '+result.symmetry.tolerance+' Å · '+result.candidates.length+' / '+result.hostCount);
            display();
        } catch (error) {
            if (!disposed && !signal.aborted) status.textContent=error.message;
        } finally { job=undefined; if (!disposed) sync(); }
    }
    async function write() {
        if (!save || archive.disabled || !current()) return;
        const data=result, controller=job=new AbortController(), signal=controller.signal;
        sync();report.textContent='正在打包…';
        try {
            const indices=[...selection].sort((a,b)=>a-b);
            const {name,bytes}=await api.packDefects(data,indices,
                {format:format.value,constraintBasis:basis(),precision:precision?.(),signal});
            if (signal.aborted || !current() || data!==result) return;
            cancel.hidden=true;
            const saved=await save(name,bytes);
            if (current() && data===result) report.textContent=fileSaveMessage(saved,tr,{
                cancelled:tr('已取消导出。','Export cancelled.'),
                reminder:tr('共 '+indices.length+' 个构型。',' Models: '+indices.length+'.')
            });
        } catch (error) {
            if (current() && data===result) report.textContent=signal.aborted ? '已取消打包。' : error.message;
        } finally { job=undefined; if (!disposed) sync(); }
    }
    const changed=()=>{if (job || result) {reset();invalidate();} else sync();};
    form.addEventListener('input',changed);
    form.addEventListener('change',changed);
    onSubmit(form,generate);
    include.addEventListener('change',()=>{
        if (include.checked) selection.add(index()); else selection.delete(index());
        report.textContent='';sync();
    });
    candidate.addEventListener('change',display);
    format.addEventListener('change',()=>{report.textContent='';sync();});
    panel.addEventListener('toggle',update);
    sync();
    return {panel,update,dispose(){disposed=true;checksBefore.dispose();job?.abort();win.removeEventListener('rdt-language-change',translate);}};
}
