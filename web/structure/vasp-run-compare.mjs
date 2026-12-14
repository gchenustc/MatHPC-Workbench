import {figureSvg,mountFigureExport} from './analysis-figure.mjs';
import {mountAnalysisLayout} from './analysis-layout.mjs';
import {getAxis,summarize} from './vasp-output-series.mjs';
import {plotColors} from './vasp-output-plot.mjs';
import {jointConvergenceMap,jointConvergenceDat} from './vasp-convergence-map.mjs';
import {renderConvergenceMap} from './vasp-convergence-map-view.mjs';
import {changedConvergenceAxes,convergenceDat,convergenceMetrics,convergenceSeries,convergenceThresholds} from './vasp-convergence.mjs';

export const compareMetrics={
    temperature:['瞬时温度','K','temperature_K'],etotal:['MD 扩展体系能量 ETOTAL','eV','ETOTAL_eV'],
    toten:['自由能 TOTEN','eV','TOTEN_eV'],forceMax:['最大力模长','eV/Å','max_force_eV_A'],
    pressure:['原文压力','kbar','pressure_kbar'],volume:['晶胞体积','Å³','volume_A3'],
    scfCount:['SCF 迭代次数','次','scf_iterations'],magTotal:['总磁矩','μB','total_moment_muB']
};
const cell=value=>Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '—';
const val=(row,key)=>row.data[key] ?? row.supplement?.[key];
const titleOf=path=>path.split('/').filter(Boolean).slice(-2).join('/');

export function comparisonSeries(items,{metric,alignment='step',normalize=false,relative=false}) {
    const [title,baseUnit,column]=compareMetrics[metric] || compareMetrics.toten;
    const energy=baseUnit==='eV';
    const perAtom=normalize && energy,delta=relative && energy;
    const rows=items.map(({path,run,records,manual},i)=>{
        const first=records[0]?.step;
        const axis=getAxis(run,alignment,first,manual);
        const sample=records.find(row=>Number.isFinite(val(row,metric)));
        const scale=perAtom ? (run.settings.NIONS>0 ? 1/run.settings.NIONS : undefined) : 1;
        const zero=delta && sample ? val(sample,metric) : 0;
        const x=records.map(row=>alignment==='step' || axis.time ? axis.value(row) : undefined);
        const y=records.map(row=>Number.isFinite(val(row,metric)) && Number.isFinite(scale) ? (val(row,metric)-zero)*scale : undefined);
        const gaps=records.map((row,k)=>k>0 && row.step!==records[k-1].step+1);
        const usable=x.some((item,k)=>Number.isFinite(item) && Number.isFinite(y[k]));
        return {label:titleOf(path)+' · 段 '+run.id,color:plotColors[i%plotColors.length],path,run,x,y,gaps,
            steps:records.map(row=>row.step),stats:summarize(y.filter((n,k)=>Number.isFinite(x[k]))),usable,
            reason:usable ? '' : alignment!=='step' && (!axis.time || !axis.dt) ? '此运行段缺少 MD 时间轴'
                : perAtom && !Number.isFinite(scale) ? '缺少原子数' : '此运行段没有相应指标'};
    });
    return {kind:'vasp-comparison',title:'算例对比 · '+(delta ? '相对首个有效值的' : '')+title,
        xLabel:alignment==='step' ? '原始离子步' : '相对首步时间 (ps)',yLabel:perAtom ? 'eV/atom' : baseUnit,
        col:column+(perAtom ? '_per_atom' : '')+(delta ? '_relative' : ''),axisKey:alignment==='step' ? 'plotted_step' : 'time_ps',
        curves:rows.filter(row=>row.usable),rows};
}
export function comparisonDat(model) {
    const text=[['case','run','ionic_step',model.axisKey,model.col].join('\t')];
    for (const row of model.curves) for (const [i,x] of row.x.entries()) if (Number.isFinite(x)) {
        text.push([row.path.replace(/[\t\r\n]/g,' '),row.run.id,row.steps[i],x,Number.isFinite(row.y[i]) ? row.y[i] : ''].join('\t'));
    }
    return text.join('\n')+'\n';
}

export function mountCaseCompare(root,{el,input,options,field,button,load,findCases,browseCases,current,exportData,saveChart,readInputs,scanCases}) {
    const doc=root.ownerDocument;
    const dialog=el('dialog','vout-dialog vout-compare');
    const head=el('header','vout-chart-head');
    head.append(el('h2','','多算例曲线对比'),button('关闭算例对比',()=>dialog.close()));
    const targets=el('section','vout-compare-targets');
    const picked=el('div','vout-compare-picked'),suggestions=el('div','vout-compare-choices');
    const targetStatus=el('p','vout-caption');targetStatus.setAttribute('role','status');
    const loadPaths=button('读取对比算例',read,true);
    const paths=el('textarea');paths.rows=2;paths.placeholder='/work/run-B/OUTCAR';
    const advanced=el('details','vout-compare-picker');
    advanced.append(el('summary','','手动输入路径'),field('其他算例的 OUTCAR 路径（每行一个，最多 11 个）',paths));
    const recent=el('details','vout-compare-picker');recent.open=true;recent.hidden=!findCases;
    recent.append(el('summary','','置顶与最近算例'),suggestions);
    const browser=el('details','vout-compare-picker');browser.hidden=!browseCases;
    const directory=el('p','vout-path'),files=el('div','vout-compare-choices'),filter=input('search',{placeholder:'筛选目录或 OUTCAR'});
    const back=button('上一级',()=>{if (listing?.parent) void browse(listing.parent);});
    const browseBar=el('div','vout-actions');browseBar.append(back,directory);
    browser.append(el('summary','','浏览远程目录'),browseBar,field('筛选文件',filter),files);
    browser.addEventListener('toggle',()=>{
        if (!browser.open) {browseRequest?.abort();return;}
        if (!listing && dialog.open) void browse();
    });
    filter.addEventListener('input',renderBrowser);
    targets.append(picked,loadPaths,targetStatus,recent,browser,advanced);

    const metric=el('select'),time=el('select'),norm=input('checkbox'),relative=input('checkbox');
    options(metric,Object.entries(compareMetrics).map(([id,[label]])=>[id,label]),'toten');
    options(time,[['step','原始离子步'],['ps','相对首步时间 (ps)']],'step');
    const controls=el('div','vout-compare-controls');
    const analysis=el('select'),parameter=el('select'),quantity=el('select'),reference=el('select');
    const threshold=input('number',{min:0,step:'any',value:'1'});
    const thresholdField=field('收敛阈值 (meV/原子)',threshold,'以各算例末步相对基准的差值绝对值判定。');
    const scanFolder=input('text',{maxLength:4096,placeholder:'默认使用主算例的上一级目录'});
    const startScan=button('扫描目录并读取算例',()=>void scanAndRead());
    const scanStop=button('取消扫描',()=>scanJob?.abort());
    scanStop.hidden=true;
    const scanControls=el('div','vout-actions');scanControls.hidden=!scanCases;
    scanControls.append(field('参数扫描目录',scanFolder),startScan,scanStop);
    options(analysis,[['time','随步数或时间'],['convergence','参数收敛测试'],['joint','ENCUT × k 网格联合收敛']],'time');
    const joint=el('div','vout-convergence-fields vout-joint-fields'),energy=el('select');
    options(energy,['sigma0','toten'].map(key=>[key,convergenceMetrics[key][0]]),'sigma0');
    const tolerance=(value='')=>input('number',{min:0,step:'any',value,placeholder:'留空只显示'});
    const eLimit=tolerance('1'),fLimit=tolerance(),pLimit=tolerance();
    eLimit.required=true;eLimit.placeholder='';
    joint.append(field('能量定义',energy),field('ΔE 阈值 (meV/原子)',eLimit),
        field('ΔFmax 阈值 (eV/Å)',fLimit),field('Δp 阈值 (kbar)',pLimit));
    options(parameter,[['encut','ENCUT'],['mesh','k 点网格']],'encut');
    options(quantity,Object.entries(convergenceMetrics).map(([key,[label]])=>[key,label]),'sigma0');
    const timeControls=el('div','vout-convergence-fields'), convergenceControls=el('div','vout-convergence-fields');
    timeControls.append(field('指标',metric),field('对齐方式',time,'物理时间从每个 MD 计算段的首个输出步起算。'),
        field('能量按每原子归一化',norm),field('各段能量以首值为零点',relative));
    const parameterField=field('扫描参数',parameter),quantityField=field('收敛指标',quantity);
    convergenceControls.append(parameterField,quantityField,field('基准算例',reference),thresholdField,joint,scanControls);
    controls.append(field('比较模式',analysis),timeControls,convergenceControls);
    const segments=el('div','vout-compare-segments');
    const summary=el('div','vout-table vout-compare-summary'),image=el('img','vout-comparison-plot');
    image.alt='多算例指标对比图';
    const info=el('p','vout-caption'),status=el('p','vout-caption');status.setAttribute('role','status');
    const dat=button('导出对比 DAT',async()=>{
        try {
            if (model?.kind==='vasp-convergence-map') {
                const result=await exportData('vasp-convergence-map',jointConvergenceDat(model));
                status.textContent=result?.cancelled ? '已取消保存。' : '已保存联合收敛 DAT。';
                return;
            }
            const converging=model?.kind==='vasp-convergence';
            const result=await exportData(converging ? 'vasp-convergence' : 'vasp-comparison',
                converging ? convergenceDat(model) : comparisonDat(model));
            status.textContent=result?.cancelled ? '已取消保存。' : converging ? '已保存收敛 DAT。' : '已保存对比 DAT。';
        } catch (error) {status.textContent=error.message;}
    });
    const figure=mountFigureExport(doc,()=>model?.kind==='vasp-convergence-map' ? undefined : model,saveChart);
    mountAnalysisLayout(dialog,{heading:head,chart:[segments,image,info,summary],sidebar:[targets],
        controls:[controls],controlsName:'对齐与归一化',controlsOpen:true,footer:[dat,figure,status]});
    root.append(dialog);

    const picks=new Map(),enabled=new Map();
    const metadata=new Map();
    let entries=[],selectors=[],descriptions=[],model,url,job,listing,browseRequest,inputJob,scanJob,detected=[],autoAxis=false;
    function releaseImage() {if (url) URL.revokeObjectURL(url);url=undefined;}
    function drawSelections() {
        picked.replaceChildren(...[...picks].map(([path,name])=>{
            const remove=button(name+' ×',()=>{picks.delete(path);drawSelections();});
            remove.title=path;remove.setAttribute('aria-label','移除 '+name);
            return remove;
        }));
        for (const row of dialog.querySelectorAll('button[data-compare-path]'))
            row.setAttribute('aria-pressed',String(picks.has(row.dataset.comparePath)));
    }
    function togglePick(path,name) {
        if (picks.has(path)) picks.delete(path);
        else if (picks.size>=11) {targetStatus.textContent='每次可加入最多 11 个其他算例。';return;}
        else picks.set(path,name);
        targetStatus.textContent='';
        drawSelections();
    }
    function sourceButton({path,name,detail}) {
        const node=button('',()=>togglePick(path,name));
        node.className='vout-compare-choice';
        node.dataset.comparePath=path;node.title=path;
        node.append(el('strong','',name));
        if (detail) node.append(el('small','',detail));
        return node;
    }
    function renderBrowser() {
        if (!listing) return;
        directory.textContent=directory.title=listing.folder;
        back.disabled=!listing.parent;
        const query=filter.value.trim().toLowerCase();
        const matches=listing.entries.filter(row=>row.name.toLowerCase().includes(query));
        files.replaceChildren(...matches.slice(0,120).map(row=>{
            if (!row.dir) return sourceButton(row);
            const open=button('打开 '+row.name,()=>void browse(row.path));open.title=row.path;return open;
        }));
        if (!matches.length) files.textContent='当前目录没有匹配项。';
        else if (matches.length>120) files.append(el('p','vout-caption','显示前 120 项，可按名称筛选。'));
        drawSelections();
    }
    async function browse(path) {
        if (!browseCases) return;
        browseRequest?.abort();
        const request=browseRequest=new AbortController();
        back.disabled=true;files.textContent='正在读取远程目录…';
        try {
            const result=await browseCases(path,request.signal);
            if (request.signal.aborted || !dialog.open) return;
            listing=result;filter.value='';renderBrowser();
        } catch (error) {
            if (!request.signal.aborted && dialog.open) {files.textContent=error.message;back.disabled=!listing?.parent;}
        }
    }
    function compareInput() {
        return entries.flatMap((entry,i)=>{
            const run=entry.runs.find(row=>row.id===Number(selectors[i].value));
            return run ? [{path:entry.path,run,records:entry.records.filter(row=>row.run===run.id),manual:entry.manual}] : [];
        });
    }
    function render() {
        if (!dialog.open || !entries.length) return;
        const mapping=analysis.value==='joint',converging=analysis.value!=='time';
        timeControls.hidden=converging;convergenceControls.hidden=!converging;
        parameterField.hidden=quantityField.hidden=thresholdField.hidden=mapping;
        figure.hidden=mapping || !saveChart;joint.hidden=!mapping;
        if (mapping) {renderJoint();return;}
        if (converging) {renderConvergence();return;}
        dat.textContent='导出对比 DAT';
        model=comparisonSeries(compareInput(),{metric:metric.value,alignment:time.value,normalize:norm.checked,relative:relative.checked});
        model.curves=model.curves.filter(row=>enabled.get(row.path)!==false);
        const energy=compareMetrics[metric.value][1]==='eV';
        norm.disabled=relative.disabled=!energy;
        releaseImage();image.hidden=!model.curves.length;dat.disabled=!model.curves.length;
        if (model.curves.length) {
            url=URL.createObjectURL(new Blob([figureSvg(model,{width:980,height:505})],{type:'image/svg+xml'}));
            image.src=url;
        }
        info.textContent=!model.curves.length ? '当前选项没有可绘制的曲线。' : entries.length<2 ? '选择另一个算例开始对比。' : '';
        const table=el('table'),head=el('thead'),header=el('tr'),body=el('tbody');
        for (const key of ['算例','VASP / 类型','原子数','ENCUT','SCF 阈值','均值 ± 标准差'])
            header.append(el('th','',key));
        head.append(header);
        for (const [i,row] of model.rows.entries()) {
            const tr=el('tr'),s=row.run.settings;
            descriptions[i].textContent=[s.POTIM>0 ? s.POTIM+' fs/step' : '',row.stats ? row.stats.n+' 个有效点' : row.reason]
                .filter(Boolean).join(' · ');
            for (const text of [row.label,(row.run.version || '未知')+' / '+row.run.kind,cell(s.NIONS),cell(s.ENCUT),
                cell(s.EDIFF),row.stats ? cell(row.stats.mean)+' ± '+cell(row.stats.std)+' '+model.yLabel : row.reason])
                tr.append(el('td','',text));
            body.append(tr);
        }
        table.append(head,body);summary.replaceChildren(table);
    }
    function renderJoint() {
        const optional=node=>node.value==='' && !node.validity.badInput ? undefined : node.valueAsNumber;
        const selected=compareInput().filter(row=>enabled.get(row.path)!==false);
        model=jointConvergenceMap(selected,{referencePath:reference.value,metadata,metric:energy.value,
            thresholds:{energy:eLimit.valueAsNumber,forceMax:optional(fLimit),pressure:optional(pLimit)}});
        releaseImage();image.hidden=true;
        dat.textContent='导出联合收敛 DAT';dat.disabled=!!inputJob || !!job || !model.rows.length || !model.thresholdsValid;
        renderConvergenceMap(el,model,info,summary,!!inputJob);
        for (const [i,entry] of entries.entries()) descriptions[i].textContent=
            model.rows.find(row=>row.path===entry.path)?.last ? '末个完整离子步' : '';
    }
    function renderConvergence() {
        model=convergenceSeries(compareInput().filter(row=>enabled.get(row.path)!==false),
            {axis:parameter.value,metric:quantity.value,referencePath:reference.value,metadata,threshold:threshold.valueAsNumber});
        releaseImage();image.hidden=!model.curves.length;dat.disabled=!model.curves.length;dat.textContent='导出收敛 DAT';
        if (model.curves.length) {
            url=URL.createObjectURL(new Blob([figureSvg(model,{width:980,height:505})],{type:'image/svg+xml'}));
            image.src=url;
        }
        thresholdField.firstElementChild.textContent='收敛阈值 ('+model.unit+')';
        info.textContent=[...(inputJob ? ['正在核对 KPOINTS 和结构…'] : []),
            ...(detected.length===2 ? ['检测到 ENCUT 和 k 网格都在变化，请核对每个算例。'] :
                detected.length===1 ? ['检测到 '+(detected[0]==='encut' ? 'ENCUT' : 'k 网格')+' 扫描。'] : []),
            ...(model.rows.length<2 ? ['加入其他静态算例后可比较参数。'] : []),...model.notes].join(' · ');
        const table=el('table'),head=el('thead'),header=el('tr'),body=el('tbody');
        for (const key of ['算例','末步','ENCUT (eV)','k 点网格',model.yLabel,'阈值判定','核对结果']) header.append(el('th','',key));
        head.append(header);
        for (const row of model.rows) {
            const tr=el('tr');
            for (const value of [row.label+(row===model.reference ? ' · 基准' : ''),String(row.last?.step ?? '—'),
                cell(row.run.settings.ENCUT),row.meshLabel,row.reasons.length ? '—' : cell(row.y),
                row===model.reference || row.reasons.length || row.within===undefined ? '—' : row.within ? '阈值内' : '超过阈值',
                [row.conflicts.length ? '多参数同时变化' : '',...row.reasons,...row.notes].filter(Boolean).join(' · ') || '—'])
                tr.append(el('td','',value));
            body.append(tr);
        }
        for (const [i,entry] of entries.entries()) descriptions[i].textContent=
            model.rows.find(row=>row.path===entry.path)?.last ? '末个完整离子步' : '';
        table.append(head,body);summary.replaceChildren(table);
    }
    async function readConvergenceInputs() {
        if (!readInputs || analysis.value==='time') return;
        inputJob?.abort();
        const request=inputJob=new AbortController(),{signal}=request;
        render();
        try {
            for (const {path} of compareInput().filter(row=>row.run.kind==='static')) {
                signal.throwIfAborted();
                if (!metadata.has(path)) {
                    const value=await readInputs(path,signal);
                    signal.throwIfAborted();metadata.set(path,value);
                }
            }
        } catch (error) {
            if (!signal.aborted) status.textContent=error.message;
        } finally {
            if (inputJob===request) {
                inputJob=null;
                if (!signal.aborted) {
                    detected=changedConvergenceAxes(compareInput(),metadata);
                    if (autoAxis && detected.length===1) parameter.value=detected[0];
                    autoAxis=false;
                }
                render();
            }
        }
    }
    function setEntries(items) {
        const selection=new Map(entries.map((entry,i)=>[entry.path,Number(selectors[i].value)]));
        entries=items;detected=[];
        const refs=items.map(row=>[row.path,titleOf(row.path)]);
        if (analysis.value==='joint' && reference.options.length && !refs.some(([path])=>path===reference.value))
            refs.unshift(['','—']);
        options(reference,refs,reference.value || refs[0]?.[0]);
        selectors=[];descriptions=[];
        segments.replaceChildren(...items.map((entry,i)=>{
            const card=el('div','vout-compare-segment');card.title=entry.path;
            const name=titleOf(entry.path),select=el('select'),note=el('p','vout-caption');
            const visible=input('checkbox',{checked:enabled.get(entry.path)!==false});
            const toggle=field(name,visible,'勾选的曲线会写入图表和 DAT。');
            toggle.classList.add('vout-compare-toggle');
            const color=el('i');color.style.background=plotColors[i%plotColors.length];toggle.prepend(color);
            options(select,entry.runs.map(run=>[run.id,'第 '+run.id+' 段 · '+run.count+' 步']),selection.get(entry.path) ?? entry.selected);
            select.setAttribute('aria-label',name+' 的计算段');
            select.addEventListener('change',()=>{render();void readConvergenceInputs();});
            visible.addEventListener('change',()=>{enabled.set(entry.path,visible.checked);render();});
            selectors.push(select);descriptions.push(note);
            card.append(toggle,select,note);
            return card;
        }));
        render();void readConvergenceInputs();
    }
    async function read() {
        if (job && !job.signal.aborted) return;
        const specified=[...new Set([...picks.keys(),...paths.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)])];
        if (specified.length>11) {targetStatus.textContent='每次可加入最多 11 个其他算例。';return;}
        await readSpecified(specified);
    }
    async function scanAndRead() {
        if (!scanCases || scanJob || job) return;
        const request=scanJob=new AbortController(),{signal}=request;
        startScan.disabled=loadPaths.disabled=true;scanStop.hidden=false;
        targetStatus.textContent='正在查找目录及一级子目录中的 OUTCAR…';
        try {
            const result=await scanCases(scanFolder.value.trim(),signal);
            signal.throwIfAborted();
            if (!result.paths.length) {targetStatus.textContent='扫描范围内未找到其他 OUTCAR。';return;}
            paths.value=result.paths.join('\n');
            autoAxis=true;
            await readSpecified(result.paths,request,result.limited ? '已优先读取扫描到的前 11 个获得输出的算例。' : '');
        } catch (error) {if (dialog.open) targetStatus.textContent=signal.aborted ? '已取消扫描，保留上次结果。' : error.message;}
        finally {scanJob=null;scanStop.hidden=true;startScan.disabled=loadPaths.disabled=false;}
    }
    async function readSpecified(specified,request=new AbortController(),summary='') {
        job=request;
        loadPaths.disabled=true;targetStatus.textContent='正在读取所选算例…';
        if (analysis.value==='joint') dat.disabled=true;
        try {
            const result=await load(specified,request.signal);
            request.signal.throwIfAborted();
            if (dialog.open) {
                metadata.clear();setEntries([current(),...result.success]);
                targetStatus.textContent=[result.success.length+' 个对比算例已加载。',summary,...result.errors].filter(Boolean).join(' · ');
            }
        } catch (error) {if (dialog.open) targetStatus.textContent=request.signal.aborted ? '已取消读取，保留上次结果。' : error.message;}
        finally {if (job===request) {job=null;loadPaths.disabled=false;if (analysis.value==='joint') render();}}
    }
    for (const node of [metric,time,norm,relative,reference,threshold,energy]) node.addEventListener('change',render);
    for (const node of [eLimit,fLimit,pLimit]) node.addEventListener('input',render);
    parameter.addEventListener('change',()=>{autoAxis=false;render();});
    quantity.addEventListener('change',()=>{threshold.value=String(convergenceThresholds[quantity.value]);render();});
    analysis.addEventListener('change',()=>{render();void readConvergenceInputs();});
    const stop=()=>{job?.abort();scanJob?.abort();inputJob?.abort();browseRequest?.abort();releaseImage();};
    dialog.addEventListener('close',()=>{if (!dialog.open) stop();});
    return {open(){
        if (dialog.open) return;
        metadata.clear();dialog.showModal();setEntries([current(),...entries.slice(1)]);
        targetStatus.textContent=status.textContent='';
        if (browseCases && browser.open && !listing) void browse();
        if (findCases) void findCases().then(rows=>{
            if (!dialog.open) return;
            suggestions.replaceChildren(...rows.map(sourceButton));
            if (!rows.length) suggestions.textContent='从概览置顶算例，或浏览远程目录添加。';
            drawSelections();
        }).catch(error=>{if (dialog.open) suggestions.textContent=error.message;});
    },dispose(){stop();if (dialog.open) dialog.close();}};
}
