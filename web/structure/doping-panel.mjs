import {advancedControls,cardStatus} from './panel-controls.mjs';
import {canDeduplicateDoping,dopingElements,substituteSites} from './doping.mjs';
import {normalizeElementSymbol} from './md.mjs';
import {researchUI} from './research-ui.mjs';
import {fileSaveMessage} from './save-receipt.mjs';

const readLimit=12*1024*1024;
const percent=(n,d)=>d ? +(100*n/d).toPrecision(4) : 0;

export function mountDopingPanel({el,button,input,field,choices,onSubmit,help,frame,editable,picked,basis,precision,run,cancel,
    preview,invalidate,pack,cancelPack,save,onCampaign}) {
    const panel=el('details','swb-doping');
    const {tr}=researchUI(panel.ownerDocument);
    const title=el('summary','','替位掺杂');
    const badge=cardStatus(title,el);
    help.add(title,'用指定元素替换选中的位点，或生成不同分布的候选。选择方案可在画布预览，并可应用到工作副本。');
    const guidance=el('p','swb-hint','请先复制当前轨迹帧，再编辑掺杂结构。');
    const form=el('form','swb-form');
    const mode=choices([['auto','生成候选方案'],['manual','替换选中位点']]);
    const host=choices([]);
    const dopant=input('text',{maxLength:2,required:true,placeholder:'Fe'});
    const count=input('number',{min:1,step:1,required:true,value:'1'});
    const requested=input('number',{min:1,max:100,step:1,required:true,value:'10'});
    const seed=input('number',{min:0,max:4294967295,step:1,required:true,value:'1'});
    const restrict=input('checkbox');
    const symmetry=input('checkbox');
    const tolerance=input('number',{min:.00001,max:.2,step:'any',required:true,value:'0.001'});
    const references=input('file',{multiple:true});
    const inputRow=el('div','swb-toolbar');
    inputRow.append(field('掺杂方式',mode),field('待替换元素',host),field('掺杂元素',dopant,'使用元素符号，例如 Fe。沿用被替换位点的坐标、原子编号和约束。'));
    const auto=el('div','swb-toolbar');
    auto.append(field('替换位点数',count),field('生成方案数',requested),
        field('仅在选中位点中生成',restrict,'以画布和原子表中选中的同种元素作为候选位点。'));
    const hints=el('p','swb-hint');
    const advanced=el('div','swb-toolbar');
    advanced.append(field('晶体对称去重',symmetry,'使用当前晶胞中可核对的对称操作识别等价分布。部分固定方向和原子类型也参与核对。'),
        field('位点匹配容差 (Å)',tolerance),field('随机种子',seed,'使用相同模板和参数时，种子可复现候选生成顺序。'));
    const comparison=field('排除已有结构（本机文件）',references,'可以多选未弛豫的单帧结构。文件须使用同样的晶胞基矢、周期边界和位点。');
    const submit=el('button','swb-primary','生成掺杂预览'); submit.type='submit';
    const stop=button('取消掺杂计算',cancelGeneration);
    const actions=el('div','swb-toolbar'); actions.append(submit,stop);
    const status=el('p','swb-measure'); status.setAttribute('role','status');
    const progress=el('progress','swb-msd-progress'); progress.setAttribute('aria-label','掺杂生成进度');
    form.append(inputRow,auto,hints,advancedControls(el,advanced,comparison),actions,progress,status);

    const results=el('section','swb-doping-results');
    const row=el('div','swb-toolbar');
    const candidate=choices([]);
    const cursor=input('range',{min:1,max:1,step:1,value:'1'});
    const position=el('span','swb-doping-position');
    const previous=button('上一方案',()=>go(cursor.valueAsNumber-1));
    const next=button('下一方案',()=>go(cursor.valueAsNumber+1));
    const summary=el('p','swb-hint');
    row.append(field('掺杂方案',candidate),button('在画布预览',show));
    const timeline=el('div','swb-frames swb-doping-timeline');
    timeline.append(previous,field('掺杂方案滑条',cursor),next,position);
    const formats=choices([['poscar','VASP POSCAR'],['extxyz','ExtXYZ']]);
    const prefix=input('text',{value:'doped',maxLength:56});
    const first=input('number',{value:'1',min:0,max:999999,step:1});
    const archive=button('导出方案 ZIP',write);
    archive.dataset.action='export-doping';
    const stopArchive=button('取消打包',cancelArchive);
    const archiveProgress=el('progress','swb-msd-progress'); archiveProgress.setAttribute('aria-label','掺杂方案打包进度');
    const exportRow=el('div','swb-toolbar'); exportRow.hidden=!pack || !save;
    exportRow.append(field('方案文件名前缀',prefix),field('起始编号',first),field('结构格式',formats),archive,stopArchive);
    if(onCampaign)exportRow.append(button('掺杂方案批量计算',()=>{
        const data=result,source=base;
        if(!data?.variants?.length || !source || operation || archiveJob)return;
        onCampaign({kind:'doping',base:source,count:data.variants.length,basis:basis(),variant:i=>{
            const sites=data.variants[i],ids=sites.slice(0,14).map(j=>source.atoms[j].id).join(', ');
            return {frame:substituteSites(source,data.from,data.to,sites),
                label:data.from+' → '+data.to+' · ID '+ids+(sites.length>14?' …':'')};
        }});
    }));
    const exportStatus=el('p','swb-hint'); exportStatus.setAttribute('role','status');
    results.append(timeline,row,summary,exportRow,archiveProgress,exportStatus);
    panel.append(title,guidance,form,results);
    stop.hidden=progress.hidden=results.hidden=stopArchive.hidden=archiveProgress.hidden=true;
    formats.value=basis()==='lattice' ? 'poscar' : 'extxyz';

    let base, result, operation, archiveJob, boundSites, canUseSymmetry, touchedSymmetry=false, disposed=false;
    let lastActive,previewFrame,previewTick;
    let appliedFrames=new WeakMap();
    const win=form.ownerDocument.defaultView;
    const counts=new Map();
    panel.addEventListener('toggle',()=>{if (panel.open) update();});
    symmetry.addEventListener('change',()=>{touchedSymmetry=true;});
    form.addEventListener('input',event=>{
        if (event.target===references) return;
        invalidateSettings();
    });
    references.addEventListener('change',invalidateSettings);
    candidate.addEventListener('change',show);
    cursor.addEventListener('input',()=>{
        candidate.value=String(cursor.valueAsNumber-1);syncTimeline();
        previewTick ??=win.requestAnimationFrame(()=>{previewTick=undefined;show();});
    });
    onSubmit(form,generate);
    function cancelGeneration() {
        if (!operation || operation.signal.aborted) return;
        operation.abort();stop.disabled=true;
        status.textContent='正在取消掺杂计算…';
        void cancel().catch(()=>{});
    }
    function cancelArchive() {
        if (!archiveJob || archiveJob.signal.aborted) return;
        archiveJob.abort();stopArchive.disabled=true;
        if (!stopArchive.hidden) {
            exportStatus.textContent='正在取消打包…';
            void cancelPack().catch(()=>{});
        }
    }
    function clear() {
        cancelArchive();
        if (previewTick!==undefined) win.cancelAnimationFrame(previewTick);
        previewTick=previewFrame=undefined;
        boundSites=result=undefined; results.hidden=true; badge(''); status.textContent=''; exportStatus.textContent='';
        status.classList.remove('swb-doping-shortfall');
        invalidate?.();
    }
    function syncTimeline() {
        const count=result?.variants.length ?? 0, current=Number(candidate.value)+1;
        cursor.max=String(Math.max(1,count));cursor.value=String(current);
        cursor.disabled=count<2;
        previous.disabled=current<=1;
        next.disabled=current>=count;
        position.textContent=`${current} / ${count}`;
        cursor.setAttribute('aria-valuetext',position.textContent);
    }
    function go(number) {candidate.value=String(number-1);show();}
    function invalidateSettings() {
        cancelGeneration();
        clear();sync();
    }
    function selectedHostSites() {
        const selected=[];
        for (const i of picked()) if (base?.atoms[i]?.element===host.value) selected.push(i);
        return selected;
    }
    function sync(chosen=selectedHostSites().length) {
        const manual=mode.value==='manual';
        auto.hidden=manual;
        count.disabled=requested.disabled=restrict.disabled=manual;
        const eligible=counts.get(host.value) ?? 0;
        const available=manual || restrict.checked ? chosen : eligible;
        guidance.hidden=!base || editable();
        count.max=Math.max(1,available);
        submit.disabled=!editable() || !available || Boolean(operation || archiveJob);
        archive.disabled=!editable() || Boolean(archiveJob);
        symmetry.disabled=!canUseSymmetry || manual;
        if (!host.value) hints.textContent='当前结构没有已识别的可替换元素。';
        else hints.textContent=`${host.value} 位点共 ${eligible} 个，已选 ${chosen} 个。`;
    }
    async function generate() {
        if (submit.disabled || !form.reportValidity()) return;
        const source=base, startedOn=frame(), selected=selectedHostSites(), controller=operation=new AbortController();
        clear();
        if (mode.value==='manual' || restrict.checked) boundSites=new Set(selected);
        sync(selected.length);stop.hidden=progress.hidden=stop.disabled=false;
        progress.removeAttribute('value'); status.textContent='正在生成掺杂方案…';
        try {
            const {from,to}=dopingElements(host.value,dopant.value);
            const files=Array.from(references.files);
            if (files.length>40 || files.reduce((n,file)=>n+file.size,0)>readLimit)
                throw Error('对照文件最多 40 个，合计大小须低于 12 MiB。');
            const settings={from,to,mode:mode.value,count:count.valueAsNumber,requested:mode.value==='manual' ? 1 : requested.valueAsNumber,
                seed:seed.valueAsNumber,restrict:restrict.checked,selected,symmetry:symmetry.checked && !symmetry.disabled,
                tolerance:tolerance.valueAsNumber,basis:basis()};
            settings.references=await Promise.all(files.map(async file=>({name:file.name,text:await file.text()})));
            controller.signal.throwIfAborted();
            const data=await run(source,settings,({done,total})=>{
                if (!controller.signal.aborted) {progress.max=total;progress.value=done;}
            },controller.signal);
            controller.signal.throwIfAborted();
            if (disposed || startedOn!==frame() || !editable()) return;
            result=data;
            status.replaceChildren(el('span','',`生成 ${data.variants.length} / ${data.requested} 个方案。`));
            if (data.excluded) status.append(' ',el('span','',`已排除 ${data.excluded} 种已有分布。`));
            if (data.variants.length<data.requested) {
                const why=data.exhausted
                    ? data.symmetry ? '已检查全部位点组合。按晶体对称性合并等价分布后，可用方案少于请求数量。'
                        : '已检查全部位点组合。可用方案少于请求数量。'
                    : '已达到本次搜索上限，可能仍有未找到的方案。';
                status.classList.add('swb-doping-shortfall');
                status.append(el('strong','',why));
            }
            badge(`${data.variants.length} 个方案`);
            if (!data.variants.length) return;
            candidate.replaceChildren(...choices(data.variants.map((_,index)=>[String(index),`方案 ${index+1}`])).options);
            results.hidden=false;show();
        } catch (error) {if (!disposed && startedOn===frame()) status.textContent=controller.signal.aborted ? '已取消掺杂计算。' : error.message;}
        finally {operation=undefined;stop.hidden=progress.hidden=true;if (!disposed) sync();}
    }
    function show() {
        const sites=result?.variants[Number(candidate.value)];
        if (!sites || !editable()) return;
        syncTimeline();
        const {from,to,replacements,hostCount,atomCount}=result;
        const ids=sites.slice(0,12).map(i=>base.atoms[i].id).join(', ')+(sites.length>12 ? ' …' : '');
        const report=`${from} → ${to} · ${replacements} / ${hostCount} 原元素位点 (${percent(replacements,hostCount)}%) · ${percent(replacements,atomCount)}% 占全结构`;
        summary.textContent=`原子 ID ${ids}`;
        previewFrame=substituteSites(base,from,to,sites);
        preview(previewFrame,report,sites);
    }
    async function write() {
        if (!result?.variants.length || !pack || !save || archive.disabled) return;
        if (!first.reportValidity()) return;
        const data=result, source=base, startedOn=frame();
        const controller=archiveJob=new AbortController();
        sync();stopArchive.hidden=stopArchive.disabled=archiveProgress.hidden=false;
        archiveProgress.removeAttribute('value');
        exportStatus.textContent='正在打包掺杂方案…';
        try {
            const options={prefix:prefix.value,start:first.valueAsNumber,format:formats.value,precision:precision(),constraintBasis:basis()};
            const {name,bytes}=await pack(source,data,options,({done,total})=>{
                if (!controller.signal.aborted) {archiveProgress.max=total;archiveProgress.value=done;}
            },controller.signal);
            controller.signal.throwIfAborted();
            if (disposed || frame()!==startedOn || result!==data || !editable()) return;
            stopArchive.hidden=archiveProgress.hidden=true;
            exportStatus.textContent='请选择 ZIP 保存位置。';
            const saved=await save(name,bytes);
            if (result===data && !disposed) exportStatus.textContent=fileSaveMessage(saved,tr,{cancelled:tr('已取消导出。','Export cancelled.')});
        } catch (error) {
            if (result===data && !disposed) exportStatus.textContent=controller.signal.aborted ? '已取消打包。' : error.message;
        } finally {
            archiveJob=undefined;
            stopArchive.hidden=archiveProgress.hidden=true;
            if (!disposed) sync();
        }
    }
    function update() {
        if (!panel.open && !result && !operation && !archiveJob) return;
        if (!editable()) {cancelGeneration();cancelArchive();}
        const current=frame();
        const applied=appliedFrames.get(current);
        if (lastActive!==current) {lastActive=current;cancelArchive();}
        if (base!==current && !applied) {
            cancelGeneration();
            appliedFrames=new WeakMap();
            base=current;clear();
            const currentHost=host.value;
            counts.clear();
            for (const {element} of base?.atoms ?? []) counts.set(element,(counts.get(element) ?? 0)+1);
            const elements=[...counts.keys()].filter(normalizeElementSymbol);
            host.replaceChildren(...choices(elements.map(element=>[element,element])).options);
            if (elements.includes(currentHost)) host.value=currentHost;
            canUseSymmetry=canDeduplicateDoping(base);
            if (!touchedSymmetry) symmetry.checked=canUseSymmetry;
        }
        const selected=selectedHostSites();
        if (boundSites && (boundSites.size!==selected.length || selected.some(i=>!boundSites.has(i)))) {
            invalidateSettings();return;
        }
        sync(selected.length);
    }
    return {panel,previewAnchor:summary,update,applied(model){
        if (model!==previewFrame) return;
        appliedFrames.set(model,true);
        boundSites=undefined;
    },dispose(){disposed=true;cancelGeneration();cancelArchive();if (previewTick!==undefined) win.cancelAnimationFrame(previewTick);}};
}
