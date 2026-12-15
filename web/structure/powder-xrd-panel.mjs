import {mountXrdComparison} from './powder-xrd-comparison-panel.mjs';
import {simulatePowderXrd,parseXrdExperiment,xrdOverlay,xrdData,XRD_FILE_LIMIT} from './powder-xrd.mjs';
import {cardStatus} from './panel-controls.mjs';
import {mountFigureExport} from './analysis-figure.mjs';
import {mountAnalysisPresets,captureFields,applyFields} from './analysis-presets.mjs';
import {analysisBasename,xrdRecord,analysisNote,withAnalysisNote,analysisReceipt,displayReceipt} from './analysis-record.mjs';
import {researchUI} from './research-ui.mjs';
import {isAngstrom} from './periodic-distance.mjs';

const hkl=indices=>'('+indices.join(' ')+')';
const shown=n=>Number(n.toPrecision(5)).toString();
const pageSize=12, plotLeft=50, plotWidth=488, width=560;

// Preserve both narrow maxima and negative excursions; do not subsample at a
// stride that could make a well-resolved experimental peak disappear.
function compressed(points,project) {
    if (points.length<1300) return points;
    const result=[];
    let bucket,lo,hi;
    function flush() {
        if (!lo) return;
        if (lo===hi) result.push(lo);
        else result.push(...(lo[0]<hi[0] ? [lo,hi] : [hi,lo]));
    }
    for (const p of points) {
        const col=Math.floor(1.5*project(p[0]));
        if (col!==bucket) {flush();bucket=col;lo=hi=p;continue;}
        if (p[1]<lo[1]) lo=p;
        if (p[1]>hi[1]) hi=p;
    }
    flush();return result;
}

function graph(doc,node,result,overlay,selected,tr) {
    const make=(name,attrs={},text)=>{
        const item=doc.createElementNS('http://www.w3.org/2000/svg',name);
        for (const [key,value] of Object.entries(attrs)) item.setAttribute(key,value);
        if (text!=null) item.textContent=text;
        node.append(item);
        return item;
    };
    node.replaceChildren();
    const {min,max,peaks}=result;
    const lowest=overlay.reduce((a,p)=>Math.min(a,p[1]),0);
    const x=angle=>plotLeft+plotWidth*(angle-min)/(max-min);
    const y=n=>208-176*((n-lowest)/(100-lowest));
    const label=(a,b,value,attrs={})=>make('text',{x:a,y:b,fill:'#304454','font-size':15,'text-anchor':'middle',...attrs},value);
    make('rect',{width,height:268,fill:'#fbfcfe',rx:9});
    for (const value of [0,25,50,75,100]) {
        make('line',{x1:plotLeft,y1:y(value),x2:plotLeft+plotWidth,y2:y(value),stroke:'#d3dfe4'});
        label(plotLeft-7,y(value)+5,value,{'text-anchor':'end'});
    }
    for (let i=0;i<=5;i++) {
        const pos=min+(max-min)*i/5;
        label(x(pos),232,Number(pos.toFixed(2)));
    }
    label(width/2,258,'2θ (°)');
    label(13,113,'I (%)',{transform:'rotate(-90 13 113)'});
    const draw=(points,color,kind)=>make('polyline',{
        points:compressed(points,x).map(([a,b])=>x(a).toFixed(2)+','+y(b).toFixed(2)).join(' '),
        'data-trace':kind,fill:'none',stroke:color,'stroke-width':'1.8','stroke-linejoin':'round'
    });
    if (overlay.length) draw(overlay,'#cc5917','experimental');
    draw(result.profile,'#14659d','simulated');
    label(plotLeft,19,tr('模拟','Simulated'),{fill:'#14659d','text-anchor':'start','font-weight':'bold'});
    if (overlay.length) label(150,19,tr('实验','Experiment'),{fill:'#b64b0b','text-anchor':'start','font-weight':'bold'});
    const p=peaks[selected];
    if (p) {
        make('line',{x1:x(p.twoTheta),x2:x(p.twoTheta),y1:28,y2:208,stroke:'#41556c','stroke-dasharray':'4 4'});
        label(plotLeft+plotWidth,19,hkl(p.hkl)+'  '+p.twoTheta.toFixed(3)+'°',{'text-anchor':'end','font-weight':'bold'});
    }
}

export function mountPowderXrd({doc,el,input,field,button,help,frame,save,saveChart,sourceName,frameInfo}) {
    const {tr,win}=researchUI(doc);
    const panel=el('details','swb-powder-xrd');
    panel.dataset.rdtVerbatim='';
    const titleText=()=>tr('粉末 XRD 对比','Powder XRD comparison');
    const title=el('summary','',titleText()), badge=cardStatus(title,el),labels=[];
    function local(node,zh,en) {
        const refresh=()=>{node.textContent=tr(zh,en);};
        labels.push(refresh);refresh();return node;
    }
    const bar=(...nodes)=>{const row=el('div','swb-toolbar');row.append(...nodes);return row;};
    const hint=(zh,en)=>local(el('p','swb-hint'),zh,en);
    const number=(name,value,min,max)=>input('number',{name,value,min,max,step:'any',required:true});
    const wavelength=number('xrdWavelength',1.5406,.5,3), lower=number('xrdMin',10,0,178);
    const upper=number('xrdMax',90,1,179), fwhm=number('xrdFwhm',.15,.02,5),step=number('xrdStep',.02,.001,.2);
    const fields={wavelength,lower,upper,fwhm,step},parameters=Object.values(fields);
    const file=input('file',{name:'xrdExperiment',accept:'.txt,.csv,.tsv,.xy,.dat'});
    file.style.maxWidth='100%';
    const run=local(button('',simulate,'swb-primary'),'模拟粉末 XRD','Simulate powder XRD');
    run.dataset.action='simulate-xrd';
    const clear=local(button('',()=>{if (result) previous=null;resetExperiment();render();}),'移除实验谱','Remove trace');
    clear.dataset.action='remove-xrd';
    const status=el('p','swb-measure'),note=el('p','swb-hint'),assumptions=el('details','swb-advanced-controls');
    status.setAttribute('role','status');status.dataset.role='xrd-status';
    const example=el('pre','swb-hint','2theta [deg],intensity\n43.32,250\n50.45,110');
    example.dataset.role='xrd-example';
    help.add(title,()=>tr('打开三维周期结构（如 POSCAR 或 CIF），按实验光源设置波长，再模拟当前帧。默认 Cu Kα，λ = 1.5406 Å。',
        'Open a 3D periodic structure (e.g. POSCAR or CIF), match the wavelength to your source and simulate the active frame. Default: Cu Kα, λ = 1.5406 Å.'));
    const format=local(el('summary'),'实验谱示例与模型限制','Example trace and model limits');
    help.add(format,()=>tr('可选 TXT、CSV、TSV、XY 或 DAT 纯文本。每行一个点，用空格、逗号、分号或 Tab 分隔。2θ 在 0–180° 内，按升序或降序排列，不重复。',
        'Use plain TXT, CSV, TSV, XY or DAT. One point per line, separated by spaces, commas, semicolons or tabs. Keep 2θ within 0–180°, strictly increasing or decreasing.'));
    assumptions.append(format,example,
        hint('2θ 只接受度（°）。未标单位时按度读取，不自动换算弧度。','Use degrees (°) for 2θ. Unlabeled angles are read as degrees. Radians are not converted.'),
        hint('仅计窗口内峰中心。未计双线、热振动、织构、吸收、背景或反常散射。非精修、非自动鉴相。',
            'Only peaks centered in the window are included. No doublet, thermal motion, texture, absorption, background or anomalous scattering. No refinement or automatic phase ID.'),
        hint('限 2,048 原子，20,001 模拟点，3,000 合并峰；过大任务会停止。',
            'Max 2,048 atoms, 20,001 simulated samples, 3,000 lines; oversized calculations stop.'));
    const stage=el('div','swb-form'),fileField=field(tr('本地实验谱','Local experimental trace'),file);
    local(fileField.firstElementChild,'本地实验谱（可选）','Local experimental trace (optional)');
    help.add(fileField.firstElementChild,()=>tr('两列：2θ (°)、强度。范围内至少两点，至少一个强度为正。最多 2 MiB / 50,000 点；不上传。',
        'Two columns: 2θ (°), intensity. Include two or more points in range, at least one positive. Up to 2 MiB / 50,000 points. No upload.'));
    const widthHelp=()=>tr('FWHM 为固定的高斯峰半高宽，Δ2θ 为采样步长，不超过半高宽的一半。',
        'FWHM is the fixed Gaussian peak width at half maximum. Use a sampling step Δ2θ no larger than half that width.');
    const sourceHelp=()=>tr('按当前晶胞计算单色、随机取向粉末的运动学衍射。按占位率加权，采用未偏振 Lorentz–偏振因子 (1 + cos²2θ)/(sin²θ cosθ)。',
        'Kinematic diffraction of the current cell for monochromatic, randomly oriented powder. Occupancy weighted. Unpolarized Lorentz–polarization factor (1 + cos²2θ)/(sin²θ cosθ).');
    const settings=el('fieldset','swb-xrd-settings');
    settings.append(local(el('legend'),'模拟参数','Simulation settings'),
        bar(field('λ (Å)',wavelength,sourceHelp),field('2θ min (°)',lower),field('2θ max (°)',upper)),
        bar(field('FWHM (°)',fwhm,widthHelp),field('Δ2θ (°)',step,widthHelp)),
        hint('仅限三维周期晶胞（Å）。只作对照，不自动鉴相或精修。','3D periodic cells in Å only. For comparison, not automatic phase identification or refinement.'));
    const trace=el('section','swb-xrd-trace');
    trace.append(bar(fileField,clear),assumptions);
    const retry=local(button('',()=>file.click()),'重新选择实验谱','Choose trace again');
    retry.hidden=true;
    stage.append(settings,trace,status,retry);
    const results=el('section','swb-xrd-results'),plot=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    plot.setAttribute('viewBox','0 0 560 268');plot.setAttribute('role','img');
    Object.assign(plot.style,{width:'100%',display:'block',cursor:'crosshair'});
    const detail=el('p','swb-hint');detail.dataset.role='xrd-detail';
    Object.assign(detail.style,{maxHeight:'102px',overflow:'auto',overflowWrap:'anywhere'});
    const holder=el('div','swb-atom-table-scroll'),table=el('table'),thead=el('thead'),row=el('tr'),body=el('tbody');
    table.dataset.role='xrd-peaks';
    const indices=el('th','','h k l'),multiplicity=el('th','','m'),intensity=el('th','','I (%)');
    help.add(indices,()=>tr('点击曲线或峰表查看全部 hkl。导出曲线时，已载入的原始实验列一并另存。',
        'Select a peak to inspect all hkl. Trace export includes any loaded raw experimental columns.'));
    help.add(multiplicity,()=>tr('合并角差不超过 10⁻⁷° 的反射，包括正负 hkl。多重性为实际参与的反射条数，不一定仅含一个晶面族。',
        'Reflections within 10⁻⁷°, including Friedel mates, are summed. Multiplicity counts coincident contributions, not necessarily one symmetry family.'));
    help.add(intensity,()=>tr('峰表按积分权重归一；曲线按窗口内各自最大值归一为 100。实验数据不平移、不扣背景。采用部分中性原子的 IT92 四高斯散射因子，缺表时明确标注 f≈Z。',
        'Peak table: relative integrated weights. Each trace is normalized separately to 100 in range. No background removal or shift. IT92 neutral-atom form factors for selected elements. Any f≈Z fallback is listed.'));
    row.append(el('th','','2θ (°)'),indices,el('th','','d (Å)'),multiplicity,intensity);
    thead.append(row);table.append(thead,body);holder.append(table);
    const prev=local(button('',()=>{page--;renderTable();}),'上一页','Prev');
    const next=local(button('',()=>{page++;renderTable();}),'下一页','Next');
    const pageText=el('span','swb-hint'),pages=bar(prev,pageText,next);
    const exportPeaks=local(button('',()=>write('peaks')),'导出峰表 TSV','Export peaks TSV');
    const exportProfile=local(button('',()=>write('profile')),'导出曲线 TSV','Export traces TSV');
    exportPeaks.dataset.action='export-xrd';exportProfile.dataset.action='export-xrd-profile';
    const actions=bar(run,exportPeaks,exportProfile);
    actions.classList.add('swb-analysis-commands');
    exportPeaks.hidden=exportProfile.hidden=true;
    const receipt=analysisReceipt(el), oldReceipt=analysisReceipt(el);
    const archive=el('details','swb-xrd-previous');
    const oldPlot=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    oldPlot.setAttribute('viewBox','0 0 560 268');oldPlot.style.width='100%';
    archive.append(local(el('summary','swb-result-context'),'未按当前设置重算 · 查看上一次的图','Not recalculated for current settings · View previous plot'),oldReceipt,oldPlot);
    archive.hidden=true;
    archive.addEventListener('toggle',showPrevious);
    const figure=mountFigureExport(doc,()=>{
        if (!result || reading || source!==frame()) return;
        const curve=(points,label,color)=>({label,color,x:points.map(p=>p[0]),y:points.map(p=>p[1])});
        const curves=[curve(result.profile,tr('模拟','Simulated'),'#14659d')];
        if (overlay.length) curves.push(curve(overlay,tr('实验','Experiment'),'#cc5917'));
        return {kind:'powder-xrd',title:titleText(),xLabel:'2θ (°)',yLabel:'I (%)',curves,
            analysisRecord:true,note:analysisNote(record)};
    },saveChart,{tr,studio:false});
    figure.classList.add('swb-analysis-downloads');
    const recipes=mountAnalysisPresets(doc,'xrd',{currentUnit:()=>isAngstrom(frame()) ? 'angstrom' : '',
        capture:()=>({fields:captureFields(fields),lengthUnit:'angstrom'}),
        restore:value=>{applyFields(fields,value.fields);reset();}});
    const comparison=hint('蓝色为模拟谱，橙色为实验谱。图中两条曲线各自归一到 100，不代表物相含量。曲线 TSV 保留实验谱原始角度和强度，不重采样。',
        'Blue: simulated. Orange: measured. Each plotted trace peaks at 100. Compare relative intensities, not phase fractions. The trace TSV keeps raw experimental angles and intensities without resampling.');
    comparison.dataset.role='xrd-comparison';
    results.append(receipt,plot,comparison,figure,local(el('strong','swb-xrd-heading'),'衍射峰与晶面指数','Peaks and Miller indices'),
        detail,holder,pages,note);
    panel.append(title,actions,stage,archive,results,recipes);

    let source=Symbol('initial'),result,experiment=[],overlay=[],token=0,reading=false,saving=false,disposed=false;
    let selected=0,page=0,issue='',fileIssue='',record,experimentName='',previous;
    const stack=mountXrdComparison({doc,input,field,button,save,saveChart,
        current:()=>({result:source===frame() ? result : null,record,experiment,experimentName,reading})});
    panel.append(stack.panel);
    function remember() {
        if (result) previous={model:result,trace:overlay,record,selected,experimentName:overlay.length ? experimentName : ''};
    }
    function showPrevious() {
        archive.hidden=!previous;
        if (!previous || !archive.open) {oldPlot.replaceChildren();return;}
        displayReceipt(oldReceipt,previous.record,tr,previous.experimentName);
        graph(doc,oldPlot,previous.model,previous.trace,previous.selected,tr);
    }
    const available=active=>isAngstrom(active) && active.cell && active.atoms?.length &&
        [0,1,2].every(i=>active.pbc?.[i]===true && (!active.pbcKnown ? !active.lammps : active.pbcKnown[i]===true));
    function resetExperiment() {
        token++;reading=false;experimentName='';experiment=[];overlay=[];file.value='';fileIssue='';note.textContent='';
    }
    function renderTable() {
        const {peaks}=result;
        const total=Math.ceil(peaks.length/pageSize);
        page=Math.min(Math.max(0,total-1),Math.max(0,page));
        pages.hidden=total<=1;
        prev.disabled=page===0;next.disabled=page>=total-1;
        pageText.textContent=(page+1)+' / '+total;
        const offset=page*pageSize;
        body.replaceChildren(...peaks.slice(offset,offset+pageSize).map((peak,j)=>{
            const index=offset+j;
            const trNode=el('tr'), col=el('td');
            trNode.dataset.hkl=peak.hkl.join(',');
            const show=button(hkl(peak.hkl),()=>{
                const keepFocus=doc.activeElement===show;
                select(index);
                if(keepFocus)body.querySelector('button[aria-pressed="true"]')?.focus({preventScroll:true});
            });
            show.setAttribute('aria-pressed',String(index===selected));
            show.style.whiteSpace='nowrap';
            if (index===selected) trNode.style.background='var(--soft)';
            col.append(show);trNode.append(el('td','',peak.twoTheta.toFixed(3)),col,
                el('td','',peak.d.toFixed(4)),el('td','',String(peak.multiplicity)),el('td','',shown(peak.intensity)));
            trNode.addEventListener('click',event=>{if (!show.contains(event.target)) select(index);});
            return trNode;
        }));
    }
    function select(i) {
        if (!result) return;
        selected=i;page=Math.floor(i/pageSize);
        draw();
    }
    // Export, overlay changes and language refresh redraw the selected peak
    // without moving a user who is browsing another page of reflections.
    function draw() {
        const p=result.peaks[selected];
        detail.textContent=p ? '2θ '+p.twoTheta.toFixed(4)+'° · d '+p.d.toFixed(5)+' Å · m '+p.multiplicity+
            ' · hkl '+p.hkls.map(hkl).join(' ') : '';
        graph(doc,plot,result,overlay,selected,tr);
        renderTable();
    }
    function render() {
        if (disposed) return;
        stack.available();
        const enabled=available(frame());
        run.disabled=!enabled || saving;
        clear.disabled=!experiment.length && !fileIssue && !reading;
        file.disabled=saving;
        results.hidden=!result;
        retry.hidden=!fileIssue || reading || saving;
        exportPeaks.hidden=exportProfile.hidden=!save || !result;
        showPrevious();
        badge(result ? result.peaks.length+tr(' 个峰',' peaks') : '');
        const notes=[];
        if (!enabled) notes.push(tr('请打开以 Å 为单位、三个方向均为周期边界的晶胞。','Open a cell in Å with periodic boundaries along all three axes.'));
        if (issue) notes.push(issue);
        if (reading) notes.push(tr('正在本地读取实验谱…','Reading experimental trace locally…'));
        if (fileIssue) notes.push(fileIssue.labels ? tr(...fileIssue.labels) : fileIssue.message,
            tr('请按示例修正后重新选择文件。','Correct the file using the example, then select it again.'));
        if (result) {
            notes.push(result.peaks.length ? result.peaks.length+tr(' 个模拟峰',' simulated peaks') : tr('范围内没有非消光反射，请核对波长或扩大 2θ 范围后重新模拟。','No allowed reflections in range. Check the wavelength or widen the 2θ window and simulate again.'));
            overlay=[];
            if (experiment.length) {
                try {
                    overlay=xrdOverlay(experiment,result,tr);
                    notes.push(tr('实验谱叠加 ','Experimental overlay: ')+overlay.length+' / '+experiment.length+tr(' 点',' points'));
                } catch (err) {notes.push(err.message,tr('请核对 2θ 上下限后重新模拟。','Check both 2θ limits and simulate again.'));}
            }
            comparison.hidden=!overlay.length || !result.peaks.length;
            if (result.fallback.length) notes.push(tr('按 f≈Z 近似：','Approximate f≈Z: ')+result.fallback.join(', '));
            if (result.partial) notes.push(tr('部分占位按平均散射计算，不含漫散射。','Average partial occupancy, no diffuse scattering.'));
            exportPeaks.disabled=saving || !result.peaks.length;
            exportProfile.disabled=saving || reading;
            plot.setAttribute('aria-label',tr('模拟粉末衍射与实验谱对比','Calculated and experimental XRD'));
            displayReceipt(receipt,record,tr,experimentName);
            draw();
        } else if (experiment.length) {
            notes.push(tr('实验谱已读取：','Loaded samples: ')+experiment.length);
            if (enabled) notes.push(tr('点击「模拟粉末 XRD」叠加两条曲线。','Choose Simulate powder XRD to overlay both traces.'));
        }
        status.textContent=notes.join(' · ');
    }
    function reset() {
        remember();
        result=record=undefined;selected=page=0;issue='';note.textContent='';
        plot.replaceChildren();body.replaceChildren();detail.textContent='';render();
    }
    function update() {
        if (disposed) return;
        if (source!==frame()) {source=frame();reset();resetExperiment();render();}
    }
    function simulate() {
        update();
        if (run.disabled || disposed) return;
        reset();
        if (!parameters.every(p=>p.reportValidity())) return;
        try {
            result=simulatePowderXrd(source,{wavelength:wavelength.valueAsNumber,min:lower.valueAsNumber,
                max:upper.valueAsNumber,fwhm:fwhm.valueAsNumber,step:step.valueAsNumber,tr});
            record=xrdRecord(sourceName?.(),result,frameInfo?.());
            previous=null;
            selected=Math.max(0,result.peaks.findIndex(p=>p.intensity>=99.999999));
            page=Math.floor(selected/pageSize);
        } catch (err) {issue=err.message;}
        render();
    }
    async function load() {
        const chosen=file.files?.[0], id=++token;
        if (chosen && overlay.length) remember();
        experimentName='';experiment=[];overlay=[];fileIssue='';note.textContent='';reading=!!chosen;render();
        if (!chosen) return;
        try {
            if (chosen.size>XRD_FILE_LIMIT) throw Error(tr('实验谱文件超过 2 MiB。','File exceeds 2 MiB.'));
            const text=await chosen.text();
            if (disposed || id!==token) return;
            experiment=parseXrdExperiment(text,{tr});
            experimentName=analysisBasename(chosen.name);
            if (result) previous=null;
        } catch (error) {
            if (!disposed && id===token) {file.value='';fileIssue=error;}
        } finally {if (!disposed && token===id) {reading=false;render();}}
    }
    async function write(kind) {
        const model=result, version=token;
        if (!model || disposed || !save || saving || source!==frame()) return;
        saving=true;render();
        try {
            const info=kind==='peaks' ? {normalization:'integrated peak weights, max=100'} :
                {normalization:'simulated max=100 in range; experimental raw, original grid'};
            const bytes=new TextEncoder().encode(withAnalysisNote(xrdData(model,kind,experiment),analysisNote(record,info)));
            const saved=await save('powder-xrd-'+kind+'.tsv',bytes);
            if (!disposed && model===result && token===version) note.textContent=saved?.cancelled || saved===false ?
                tr('已取消保存。','Export cancelled.') : tr('已导出 TSV。','TSV saved.');
        } catch (err) {if (!disposed && model===result && token===version) note.textContent=err.message;}
        finally {saving=false;if (!disposed) render();}
    }
    plot.addEventListener('click',event=>{
        if (!result?.peaks.length) return;
        const rect=plot.getBoundingClientRect();
        const x=((event.clientX-rect.left)*width/rect.width-plotLeft)/plotWidth;
        const angle=result.min+x*(result.max-result.min);
        select(result.peaks.reduce((best,p,i)=>Math.abs(p.twoTheta-angle)<Math.abs(result.peaks[best].twoTheta-angle)?i:best,0));
    });
    function translate() {
        for (const refresh of labels) refresh();
        recipes.refreshRecipeLanguage?.();
        figure.refreshFigureLanguage?.();
        title.firstChild.textContent=titleText();title.dataset.panelTitle=titleText();
        render();
    }
    for (const node of parameters) for (const event of ['input','change']) node.addEventListener(event,reset);
    file.addEventListener('change',load);
    panel.addEventListener('toggle',update);
    win.addEventListener('rdt-language-change',translate);
    results.hidden=true;clear.disabled=true;
    return {panel,update,dispose(){disposed=true;token++;stack.dispose();win.removeEventListener('rdt-language-change',translate);}};
}
