import {paintChart,bindCurveReadout,curveLegend,seriesColor} from './msd-panel.mjs';
import {rdfThirds,rdfSegmentStats,rdfWindowNotes,withWindowNotes,comparisonTable} from './analysis-windows.mjs';
import {researchUI} from './research-ui.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {mountFigureExport} from './analysis-figure.mjs';
import {rdfRecord,analysisNote,withAnalysisNote,analysisReceipt,displayReceipt} from './analysis-record.mjs';
import {mountAnalysisLayout} from './analysis-layout.mjs';
import {mountAnalysisPresets,captureFields,applyFields} from './analysis-presets.mjs';
import {advancedControls,canPresentResult,cardStatus,resultContext} from './panel-controls.mjs';
import {rdfData,rdfFirstShell,rdfRadiusLimit,rdfRadiusSettings} from './rdf.mjs';
import {lammpsAtomGroup} from './lammps-columns.mjs';

const modes={bulk:'三维周期 RDF',plane:'二维平面投影 RDF',counts:'每个中心的距离计数'};

export function mountRdfPanel({doc,el,button,field,input,choices,onSubmit,help,run,cancel,save,saveChart,sourceName,currentUnit=()=>'',selection,frame,originalLabel,lammps=false}) {
    const ui=researchUI(doc),{tr}=ui;
    const panel = el('details','swb-rdf');
    const title = el('summary','','径向分布与配位统计 (RDF)');
    const badge = cardStatus(title,el);
    help.add(title,lammps ? '按中心和邻居的元素或 LAMMPS 类型统计距离分布与配位数，可对所选帧取平均。'
        : '按中心元素和邻居元素统计距离分布及配位数，可对所选帧取平均。');
    const form = el('form','swb-form');
    const start = input('number',{min:1,step:1,required:true,value:'1'});
    const end = input('number',{min:1,step:1,required:true,value:'1'});
    const stride = input('number',{min:1,step:1,required:true,value:'1'});
    const pairs = input('text',{placeholder:'Li-O, Li-Li',maxLength:120,required:true});
    const basis=lammps ? choices([['element','按元素'],['type','按类型']]) : null;
    const typePairs=lammps ? input('text',{placeholder:'1/2, 1/1',maxLength:512,required:true}) : null;
    const range = input('number',{min:0,step:'any',required:true,value:'4'});
    const bins = input('number',{min:8,max:1000,step:1,required:true,value:'100'});
    const cutoff = input('number',{min:0,step:'any',required:true,value:'3'});
    const mode = choices(Object.entries(modes));
    const windows = Object.assign(el('textarea'),{rows:2,maxLength:230,placeholder:'升温: 1-50\n平衡: 51-100'});
    const thirds=input('checkbox');
    thirds.dataset.rs='rdf-thirds';
    const thirdsField=field('全程与前、中、后段对照',thirds);
    const thirdPreview=el('p','swb-hint');
    thirdsField.dataset.rdtVerbatim=thirdPreview.dataset.rdtVerbatim='';
    const phases=()=>[tr('全程','Overall'),tr('前段','Early'),tr('中段','Middle'),tr('后段','Late')];
    // Stable identifiers keep selections and DAT headers independent of UI language.
    const phaseIds=['Overall','Early','Middle','Late'];
    const sampledThirds=()=>rdfThirds(start.valueAsNumber-1,end.valueAsNumber-1,stride.valueAsNumber,phaseIds);
    const tooShort=()=>tr('样本不足：三分段至少需要 3 个采样帧。请减小采样间隔或取消分段。',
        'Insufficient samples: thirds require at least 3 sampled frames. Reduce the stride or turn off thirds.');
    const settingsFields = {start,end,stride,pairs,...(lammps && {basis,typePairs}),range,bins,cutoff,mode,windows,thirds};
    const frameFields = el('div','swb-toolbar');
    frameFields.append(field('RDF 起始帧',start),field('RDF 结束帧',end),field('采样间隔 (帧)',stride,'每隔指定帧数取一帧。'));
    const controls = el('div','swb-toolbar');
    const elementField=field('元素对（中心–邻居）',pairs,'例如 Li-O, O-Li。前者统计 Li 周围的 O，后者以 O 为中心。');
    const typeField=lammps && field('类型对（中心/邻居）',typePairs,'例如 1/2, 1/1。使用 dump 中的 type 或 typelabel，标签区分大小写。');
    if (lammps) controls.append(field('分组依据',basis),typeField);
    controls.append(elementField,
        field('最大半径',range,()=>tr('长度采用当前结构单位。半径不能超过最短周期晶面间距的一半。变胞轨迹取所选帧中最小的上限。',
            'Use the current length unit. The radius may be at most half the shortest periodic plane spacing. For variable cells the smallest limit across selected frames applies.')),
        field('分箱数',bins,'将半径范围划分成等宽小段。'),
        field('配位截断',cutoff,'按此半径统计每个中心的配位数。'),
        field('统计方式',mode,'三维 RDF 适用于三个周期方向的体相；二维 RDF 在两个周期轴张成的平面上投影距离。距离计数适用于团簇或需保留三维距离的薄膜。'));
    const actions = el('div','swb-toolbar');
    const radiusHint = el('p','swb-hint swb-rdf-radius');
    const useRadius = button('采用当前帧半径上限',() => {
        const limit = currentLimit();
        if (!limit) return;
        const adjusted = rdfRadiusSettings(limit,cutoff.valueAsNumber);
        range.value = String(adjusted.range);
        if (Number.isFinite(adjusted.cutoff)) cutoff.value = String(adjusted.cutoff);
        refreshRadius(); context.update();
    });
    const calculate = el('button','swb-primary','计算 RDF'); calculate.type = 'submit';
    const suggested = button('使用当前元素',() => {
        const options = selection();
        if (options.length) pairs.value = options.length === 1 ? options[0]+'-'+options[0] : options.slice(0,2).join('-');
        context.update();
    });
    const suggestedTypes=button('使用当前类型',()=>{
        const types=[...new Set((frame()?.atoms || []).map(atom=>lammpsAtomGroup(atom,'type')).filter(Boolean))];
        if (types.length) typePairs.value=types.length===1 ? types[0]+' / '+types[0] : types.slice(0,2).join(' / ');
        else {status.textContent='当前帧没有可用的类型或分子编号。';}
        context.update();
    });
    const stop = button('取消 RDF',() => { stop.disabled = true; status.textContent = '正在取消 RDF…'; void cancel?.().catch(() => {}); });
    const show = button('查看 RDF 图表',openChart);
    stop.hidden = show.hidden = true;
    actions.append(calculate,stop,show);
    const helpers=el('div','swb-toolbar');
    helpers.append(suggested,suggestedTypes,useRadius);
    const windowField = field('比较的帧区间（可选）',windows,
        '每行填“名称: 起始帧-结束帧”，最多六段。填写后将这些区间叠加绘图，并对每段分别统计配位。');
    const receipt=analysisReceipt(el);
    const retry=button('',()=>form.requestSubmit());
    retry.hidden=true;
    retry.dataset.rdtVerbatim='';
    actions.classList.add('swb-analysis-commands');
    const requestInfo=el('p','swb-hint swb-analysis-source');
    function requestCaption() {
        const source=originalLabel?.() ?? '原始轨迹';
        windows.disabled=thirds.checked;
        thirdPreview.hidden=!thirds.checked;
        if (thirds.checked) {
            const parts=sampledThirds();
            thirdPreview.textContent=(parts ? parts.slice(1).map((w,i)=>phases()[i+1]+' '+(w.start+1)+'–'+(w.end+1)).join(' · ') : tooShort())+
                (windows.value.trim() ? tr(' · 暂不使用手填区间',' · Custom windows paused') : '');
        }
        const frameRange=!thirds.checked && windows.value.trim() ? '采用指定的帧区间' : `第 ${start.value || '—'}–${end.value || '—'} 帧`;
        const basisField=basis?.value==='type' ? typePairs : pairs;
        const chosenPairs=basisField.value.trim() || '请填写原子对';
        const unit=frame?.()?.units==='angstrom' ? 'Å' : '原始长度单位';
        const caption=[source,frameRange,chosenPairs,unit].join(' · ');
        if (requestInfo.dataset.caption!==caption) {requestInfo.textContent=caption;requestInfo.dataset.caption=caption;}
    }
    form.append(actions,frameFields,controls,helpers,radiusHint,thirdsField,thirdPreview,requestInfo,advancedControls(el,windowField));
    form.addEventListener('input',requestCaption);
    form.addEventListener('change',requestCaption);
    range.addEventListener('input',refreshRadius);
    onSubmit(form,compute);
    const status = el('p','swb-measure'); status.setAttribute('role','status');
    const progress = el('progress','swb-msd-progress'); progress.hidden = true;
    progress.setAttribute('aria-label','RDF 计算进度');
    const dialog = el('dialog','swb-result-dialog');
    const heading = el('header','swb-toolbar');
    heading.append(el('h3','','RDF 与配位统计'),button('关闭 RDF 图表',() => dialog.close()));
    help.add(heading.firstElementChild,()=>tr('可点图选择新的配位截断距离，或使用第一谷。','Click the plot to select a coordination cutoff or use the first minimum.'));
    const plot = el('canvas','swb-msd-chart'); plot.setAttribute('aria-label','径向分布曲线');
    const legend = el('div','swb-msd-selection');
    const conditions = el('p','swb-hint'), readings = el('p','swb-hint swb-msd-readout');
    const contextStatus = el('p','swb-result-context'), chartContext = el('p','swb-result-context');
    const summary = el('div','swb-fit-result');
    const comparison=el('div');
    comparison.dataset.rs='rdf-segment-stats';
    comparison.dataset.rdtVerbatim='';
    comparison.hidden=true;
    let comparing=false;
    const seriesLabel=row=>comparing ? phases()[phaseIds.indexOf(row.window)]+row.label.slice(row.window.length) : row.label;
    function renderLabels() {
        const previous=shellCurve.value;
        shellCurve.replaceChildren(...result.series.map(row=>{
            const option=el('option','',seriesLabel(row)); option.value=row.label; return option;
        }));
        if (result.series.some(row=>row.label===previous)) shellCurve.value=previous;
        legend.replaceChildren(...curveLegend({el,input,field},result.series.map(row=>({key:row.label,label:seriesLabel(row)})),selected,repaint));
        summary.replaceChildren(...result.series.map(row=>el('p','',seriesLabel(row)+' · '+tr('平均配位数 ','Mean CN ')+row.average.toPrecision(4)+
            ' · '+row.centers+tr(' 个中心样本 · 截断 ',' centers · Cutoff ')+result.cutoff+' '+result.units)));
    }
    function renderComparison() {
        comparison.hidden=!comparing;
        comparison.replaceChildren();
        if (!comparing) return;
        const note=value=>el('p','swb-hint',value);
        comparison.append(note(tr('n 为分布/配位有效帧数。段间极差仅描述波动，不是独立样本误差。',
            'n counts valid distribution/CN frames. Segment spans describe variation, not independent-sample errors.')));
        for (const row of result.series) {
            if (row.window!==result.windows[0].name) continue;
            const stats=rdfSegmentStats(result,row);
            const name=row.a+(result.basis==='type' ? ' / ' : '–')+row.b;
            const label=stats.firstShell ? tr('第一壳配位：全程第一谷','First-shell CN: overall first minimum')
                : result.mode==='counts' ? tr('距离计数，按设定截断','Counts at user cutoff')
                : tr('无清晰第一谷，按设定截断','No clear first minimum; user cutoff');
            const title=name+' · '+label+' '+number(stats.cutoff)+' '+result.units;
            const names=phases();
            const table=comparisonTable(el,title,[tr('分段','Phase'),'n',tr('第一峰','Peak')+' ('+result.units+')',tr('配位数','CN')],
                stats.rows.map((part,i)=>[names[i],part.samples+'/'+part.coordSamples,
                    part.peak==null ? '—' : number(part.peak),number(part.cn)]));
            comparison.append(table,note(stats.enough
                ? tr('三段配位极差 ','Segment CN span ')+number(stats.cnSpan)+(stats.peakSpan==null ? ''
                    : tr(' · 峰位极差 ',' · Peak span ')+number(stats.peakSpan)+' '+result.units)
                : tr('样本不足：每段至少需 2 个有效采样帧才显示极差。','Insufficient samples: spans need ≥2 valid frames per segment.')));
        }
    }
    const graph = choices([['rdf','径向分布'],['integral','累计配位数']]);
    const chartRadii = () => graph.value === 'integral' ? result.coordinationRadii : result.radii;
    graph.addEventListener('change',repaint);
    const shellCurve = choices([]);
    shellCurve.addEventListener('change',repaint);
    const shellStatus = el('p','swb-hint'); shellStatus.setAttribute('role','status');
    const cutoffStatus = el('p','swb-hint');
    const kernel=el('span','swb-hint');
    kernel.dataset.rdfKernel=kernel.dataset.rdtVerbatim='';
    kernel.tabIndex=0;
    function showKernel() {
        const stats=result?.distances;
        kernel.hidden=!stats?.total;
        if (kernel.hidden) {
            kernel.textContent=kernel.title=kernel.dataset.rdfKernel='';
            kernel.removeAttribute('aria-label');
            return;
        }
        kernel.dataset.rdfKernel=stats.classified?'wasm':'js';
        kernel.textContent=tr('分箱 · ','Binning · ')+(stats.classified?'Rust/Wasm':'JS');
        kernel.title=stats.classified ?
            tr('Rust 批量判定的原子对候选 ','Pair candidates classified by Rust ')+stats.classified+' / '+stats.total+
                tr('。分箱边界、截断附近及不适用的晶胞逐对精算。',
                    '. Pairs near bin edges or the cutoff and those in unsupported cells are checked individually.') :
            tr('本次逐对精算距离、分箱和配位数。','Distances, bins and coordination were checked pair by pair.');
        kernel.setAttribute('aria-label',kernel.textContent+' · '+kernel.title);
    }
    const useValley = button('用第一谷重新统计',() => {
        const series = result?.series.find(row => row.label === shellCurve.value);
        const shell = series && rdfFirstShell(result,series);
        if (shell?.valley == null) return;
        cutoff.value = String(shell.valley);
        void compute();
    });
    const shellActions = el('div','swb-toolbar');
    shellActions.append(field('峰谷参考曲线',shellCurve),useValley,button('按选定截断重算',compute));
    const dataActions = el('div','swb-toolbar');
    const distribution=button('导出 RDF DAT',() => write(false));
    const coordination=button('导出配位统计 DAT',() => write(true));
    distribution.dataset.rs='rdf-dat'; coordination.dataset.rs='coordination-dat';
    dataActions.append(distribution,coordination);
    dataActions.hidden=!save;
    const exportStatus = el('p','swb-hint');
    const tableSave=tableSaveFeedback(ui,exportStatus);
    legend.addEventListener('change',tableSave.edited);
    const figure=mountFigureExport(doc,()=>{
        if (!result) return;
        const integral=graph.value==='integral',row=result.series.find(item=>item.label===shellCurve.value);
        const shell=!integral && row ? rdfFirstShell(result,row) : null;
        return {kind:integral ? 'coordination' : 'rdf',title:integral ? '累计配位数' : '径向分布函数 (RDF)',
            xLabel:'距离 ('+result.units+')',yLabel:integral ? '累计配位数' : result.mode==='counts' ? '每中心的邻居数 / 箱' : 'g(r)',
            analysisRecord:true,note:analysisNote(record,integral ? {normalization:'cumulative neighbors/center · '+result.mode} : {}),guides:[{x:result.cutoff,color:'#92a0b5'},
                {x:shell?.peak,color:'#de8134'},{x:shell?.valley,color:'#39b79e'}],
            curves:result.series.flatMap((item,i)=>selected.has(item.label) ? [{label:seriesLabel(item),color:seriesColor(i),
                x:chartRadii(),y:integral ? item.integral : item.values}] : [])};
    },saveChart);
    mountAnalysisLayout(dialog,{heading,chart:[field('图表内容',graph),plot,readings,legend,conditions,chartContext],
        sidebar:[comparison,summary,cutoffStatus,kernel,shellStatus],footer:[dataActions,figure,exportStatus],
        controls:[shellActions],controlsName:'配位截断与峰谷参考'});
    panel.append(title,form,progress,status,retry,contextStatus,receipt,dialog);
    const win = doc.defaultView;
    const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(repaint) : null;
    observer?.observe(plot);
    win.addEventListener('rdt-language-change',repaint);
    let record, count = 0, running = false, disposed = false, manualEnd = false, result, geometry;
    let selected = new Set(), chartSeries = [], template;
    const recipes=mountAnalysisPresets(doc,'rdf',{currentUnit,capture:()=>({fields:captureFields(settingsFields),lengthUnit:currentUnit() || '',graph:graph.value,selected:[...selected]}),
        restore:value=>{applyFields(settingsFields,{thirds:false,...value.fields});template=value;restoreInputs();refreshRadius();}});
    panel.append(recipes);
    function localizeRecord() {
        tableSave.refresh();
        showKernel();
        recipes.refreshRecipeLanguage?.();
        thirdsField.firstElementChild.textContent=tr('全程与前、中、后段对照','Compare overall, early, middle and late');
        requestCaption(); renderComparison();
        if (comparing) renderLabels();
        retry.textContent=tr('重试 RDF','Retry RDF');
        displayReceipt(receipt,record,tr);
        context.update();
    }
    win.addEventListener('rdt-language-change',localizeRecord);
    const context = resultContext([contextStatus,chartContext],Object.values(settingsFields),()=>Boolean(result),undefined,
        (text,note)=>note===text ? text : tr('未按当前设置重算，以下为上一次计算的结果。','Not recalculated for current settings. Showing the previous result.'));
    localizeRecord();
    basis?.addEventListener('change',syncBasis);
    syncBasis();
    form.addEventListener('input',context.update);
    form.addEventListener('change',context.update);
    bindCurveReadout(plot,readings,()=>result && ({geometry,x:chartRadii(),xUnit:result.units,
        yUnit:graph.value === 'integral' ? '个' : result.mode === 'counts' ? '个/箱' : '',series:chartSeries,selected}));
    end.addEventListener('input',() => { manualEnd = true; });
    const number = value => Number(value.toPrecision(5));
    function syncBasis() {
        const types=basis?.value==='type';
        elementField.hidden=suggested.hidden=pairs.disabled=types;
        suggestedTypes.hidden=!types;
        if (typeField) typeField.hidden=typePairs.disabled=!types;
        context.update();
    }
    function currentLimit() {
        try { return rdfRadiusLimit(frame?.()); } catch { return null; }
    }
    function refreshRadius() {
        const limit = currentLimit();
        useRadius.disabled = !limit || running;
        if (!limit) {
            radiusHint.textContent = frame?.() ? '当前帧没有可用于估算半径上限的周期轴。请先确认周期边界。' : '';
            return;
        }
        radiusHint.replaceChildren(el('span','','当前帧上限'),' '+number(limit)+' ',el('span','',frame().units === 'angstrom' ? 'Å' : '原始长度单位'));
        if (range.valueAsNumber > limit) radiusHint.append(el('span','',' · 输入半径超过当前帧上限。'));
    }
    plot.addEventListener('click',event => {
        if (!geometry || !result || running) return;
        const x = (event.clientX-plot.getBoundingClientRect().left-geometry.left)*result.range/geometry.plotWidth;
        if (x <= 0 || x > result.range) return;
        cutoff.value = String(number(x)); context.update();
        cutoffStatus.textContent = '已选择 '+cutoff.value+' '+result.units+'，重新计算后会更新配位统计。';
    });
    function repaint() {
        if (!dialog.open || !result) return;
        distribution.disabled=coordination.disabled=!selected.size;
        const integral = graph.value === 'integral';
        const row = result.series.find(row => row.label === shellCurve.value);
        const shell = row && rdfFirstShell(result,row);
        shellStatus.textContent = shell ? '第一峰 '+number(shell.peak)+' '+result.units+
            (shell.valley === null ? ' · 未找到清晰的第一谷' : ' · 第一谷 '+number(shell.valley)+' '+result.units)
            : '所选曲线未找到清晰的第一峰。';
        useValley.disabled = shell?.valley == null || running;
        const guides = [{value:result.cutoff,color:'#92a0b5'}];
        if (shell && !integral) guides.push({value:shell.peak,color:'#de8134'});
        if (shell?.valley != null && !integral) guides.push({value:shell.valley,color:'#39b79e'});
        chartSeries = result.series.map(row=>({key:row.label,label:seriesLabel(row),values:integral ? row.integral : row.values}));
        geometry = paintChart(plot,{times:chartRadii(),xMax:result.range,xLabel:'距离 ('+result.units+')',guides,
            yLabel:integral ? '累计配位数' : result.mode === 'counts' ? '每中心的邻居数 / 箱' : 'g(r)',channels:chartSeries},selected,win);
    }
    function openChart() {
        if (!result || dialog.open) return;
        dialog.showModal(); repaint();
    }
    async function compute() {
        if (!run || !count || running || !form.reportValidity()) return;
        running = true; calculate.disabled = true; stop.hidden = false; stop.disabled = false;
        tableSave.reset();
        if (dialog.open) dialog.close();
        retry.hidden=true;
        const snapshot = context.start(), source=sourceName?.();
        let succeeded=false;
        let completed = false;
        progress.hidden = false; progress.value = 0; progress.max = 1;
        status.textContent = '正在计算 RDF…';
        try {
            const types=basis?.value==='type';
            const parsed=types ? typePairs.value.trim().split(/[,，;；]+/).map(part=>{
                const pair=part.trim();
                return /\s\/\s/.test(pair) ? pair.split(/\s+\/\s+/) : pair.split('/').map(label=>label.trim());
            }) : pairs.value.trim().split(/[,\uFF0C;\uFF1B\s]+/).map(pair=>pair.split(/[-–:]/)
                .map(element=>element.charAt(0).toUpperCase()+element.slice(1).toLowerCase()));
            const split=thirds.checked;
            const segments = split ? sampledThirds() : windows.value.trim().split('\n').filter(line => line.trim()).map(line => {
                const match = /^\s*([^:：]+)\s*[:：]\s*(\d+)\s*[-–]\s*(\d+)\s*$/.exec(line);
                if (!match) throw Error('比较区间格式应为“名称: 起始帧-结束帧”。');
                return {name:match[1].trim(),start:Number(match[2])-1,end:Number(match[3])-1};
            });
            if (!segments) throw Error(tooShort());
            const computed = await run({start:start.valueAsNumber-1,end:end.valueAsNumber-1,stride:stride.valueAsNumber,
                range:range.valueAsNumber,bins:bins.valueAsNumber,cutoff:cutoff.valueAsNumber,mode:mode.value,pairs:parsed,
                basis:types ? 'type' : 'element',windows:segments},({done,total}) => {
                if (disposed || stop.disabled) return;
                progress.max = total; progress.value = done; status.textContent = '已统计 '+done+' / '+total+' 帧';
            });
            if (disposed) return;
            if (stop.disabled) { status.textContent = '已取消计算。'+(result ? ' 保留上一次 RDF 结果。' : ''); return; }
            tableSave.reset();
            result = computed; completed = true;
            showKernel();
            comparing=split && result.windows?.length===4;
            renderComparison();
            record=rdfRecord(source,result);
            displayReceipt(receipt,record,tr);
            succeeded=true;
            context.complete(snapshot);
            const chosen=result.series.map(row=>row.label).filter(label=>template?.selected?.includes(label));
            selected=new Set(chosen.length ? chosen : result.series.map(row=>row.label));
            if (template?.graph==='integral' || template?.graph==='rdf') graph.value=template.graph;
            template=null;
            renderLabels();
            cutoffStatus.replaceChildren(el('span','','配位截断'),' '+number(result.cutoff)+' '+result.units);
            conditions.textContent = (originalLabel?.() ?? '原始轨迹')+' · 第 '+(result.start+1)+'–'+(result.end+1)+' 帧 · 每 '+result.stride+' 帧采样 · '+modes[result.mode]+
                ' · 最大半径 '+number(result.range)+' '+result.units+' · '+result.bins+' 箱 · 截断 '+number(result.cutoff)+' '+result.units;
            if (types) conditions.textContent+=' · 按类型';
            if (record.source) conditions.prepend(Object.assign(el('span','',record.source+' · '),{dir:'auto'}));
            badge(result.series.length+' 条曲线');
            readings.textContent = '';
            status.textContent = result.series.length+' 条曲线 · 实际读取 '+result.uniqueFrames+' 帧'+
                (!comparing && result.total !== result.uniqueFrames ? ' · 分段样本 '+result.total+' 帧' : ''); show.hidden = false;
        } catch (error) { if (!disposed) status.textContent = (stop.disabled ? '已取消计算。' : error.message)+
            (result ? ' 保留上一次 RDF 结果。' : ''); }
        finally {
            retry.hidden=succeeded;
            running = false; calculate.disabled = !count; progress.hidden = stop.hidden = true; refreshRadius();
            if (completed && !disposed && canPresentResult(show)) openChart();
        }
    }
    function write(coordination) {
        if (disposed || !result || !save || !selected.size) return;
        return tableSave.write(()=>{
            const series = result.series.filter(row => selected.has(row.label));
            const data=withWindowNotes(rdfData({...result,series},coordination),comparing ? rdfWindowNotes(result,selected) : []);
            return save(coordination ? 'coordination' : 'rdf',withAnalysisNote(data,
                analysisNote(record,coordination ? {normalization:'coordination histogram / center samples · '+result.mode} : {})));
        });
    }
    function restoreInputs() {manualEnd=end.value!==String(count);syncBasis();requestCaption();}
    return {panel,settingsFields,restore(value){thirds.checked=value===true;restoreInputs();},
        sourceChanged(note){tableSave.reset();context.sourceChanged(note); if (running) stop.click();},update(available) {
        refreshRadius();
        if (count === available) {requestCaption();return;}
        count = available;
        start.max = end.max = Math.max(1,count);
        if (!manualEnd) end.value = String(Math.max(1,count));
        context.update();
        calculate.disabled = !count || !run || running;
        requestCaption();
    },dispose(){disposed = true; tableSave.reset(); win.removeEventListener('rdt-language-change',localizeRecord); win.removeEventListener('rdt-language-change',repaint); observer?.disconnect(); if (dialog.open) dialog.close();}};
}
