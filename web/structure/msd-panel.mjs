import {MSD_DIRECTIONS, fitDiffusion, msdData, suggestDiffusionRange, fitRecommendedDiffusion} from './msd.mjs';
import {compareMsdWindows,comparisonTable,msdWindowNotes,withWindowNotes} from './analysis-windows.mjs';
import {researchUI} from './research-ui.mjs';
import {tableSaveFeedback} from './save-receipt.mjs';
import {advancedControls,cardStatus,resultContext} from './panel-controls.mjs';
import {mountFigureExport} from './analysis-figure.mjs';
import {msdRecord,analysisNote,withAnalysisNote,analysisReceipt,displayReceipt} from './analysis-record.mjs';
import {mountAnalysisLayout} from './analysis-layout.mjs';
import {mountAnalysisPresets,captureFields,applyFields} from './analysis-presets.mjs';

const COLORS = ['#4c83e6','#e26d56','#20a17d','#a46de4','#bf8c24','#218fb1','#d05d9e','#7b9a43'];
const readable = n => Number(n.toPrecision(5)).toString();
const split = s => [...new Set(s.trim().split(/[\s,，;；]+/).filter(Boolean))];
const MODES = {mic:'逐帧最小镜像',raw:'原始笛卡尔坐标',unwrapped:'文件解缠坐标或镜像标志'};
const DRIFT = {none:'保留整体位移',mean:'去除整体平均位移',mass:'去除整体质心位移'};
export const seriesColor = i => COLORS[i] ?? `hsl(${(i*137.508)%360} 66% 48%)`;
const linePattern = i => [[],[7,4],[2,4]][Math.floor(i/8)%3];

export function paintChart(canvas, result, selected, win, fit) {
    const ctx = canvas.getContext('2d');
    if (!ctx || !result || !canvas.clientWidth || !canvas.clientHeight) return;
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2,win.devicePixelRatio || 1);
    canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    const style = win.getComputedStyle(canvas);
    const ink = style.getPropertyValue('--ink').trim() || '#17243a', grid = style.getPropertyValue('--line').trim() || '#d9e1ec';
    const active = result.channels.filter(channel => selected.has(channel.key));
    const left = 83, top = 24, plotWidth = Math.max(1,w-left-24), plotHeight = Math.max(1,h-top-54);
    const maxTime = result.xMax ?? result.times.at(-1);
    let max = 0;
    for (const {values} of active) for (const value of values) max = Math.max(max,value);
    max = max || 1;
    const plotX = i => left + plotWidth*result.times[i]/maxTime;
    const plotY = value => top + plotHeight*(1-value/max);
    ctx.font = '12px system-ui'; ctx.fillStyle = ink; ctx.strokeStyle = grid;
    for (let i=0;i<=4;i++) {
        const x = left + plotWidth*i/4, y = top + plotHeight*i/4;
        ctx.beginPath(); ctx.moveTo(left,y); ctx.lineTo(left+plotWidth,y); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x,top); ctx.lineTo(x,top+plotHeight); ctx.stroke();
        ctx.textAlign = 'right'; ctx.fillText(readable(max*(1-i/4)),left-7,y+4);
        ctx.textAlign = 'center'; ctx.fillText(readable(maxTime*i/4),x,top+plotHeight+18);
    }
    ctx.strokeStyle = ink; ctx.beginPath(); ctx.moveTo(left,top);
    ctx.lineTo(left,top+plotHeight); ctx.lineTo(left+plotWidth,top+plotHeight); ctx.stroke();
    const local=value=>win.rdtLocale?.text(value) ?? value;
    ctx.fillText(local(result.xLabel || '时间 (fs)'),left+plotWidth/2,h-7);
    ctx.save(); ctx.translate(18,top+plotHeight/2); ctx.rotate(-Math.PI/2);
    ctx.fillText(local(result.yLabel || `MSD (${result.unit})`),0,0); ctx.restore();
    const stride = Math.max(1,Math.floor(result.times.length/(plotWidth*2)));
    for (const channel of active) {
        const idx = result.channels.indexOf(channel);
        ctx.strokeStyle = seriesColor(idx); ctx.setLineDash(linePattern(idx)); ctx.lineWidth = 1.8; ctx.beginPath();
        ctx.moveTo(plotX(0),plotY(channel.values[0]));
        for (let start=1;start<result.times.length;start+=stride) {
            const end = Math.min(result.times.length,start+stride);
            let low=start, high=start;
            for (let i=start+1;i<end;i++) {
                if (channel.values[i]<channel.values[low]) low=i;
                if (channel.values[i]>channel.values[high]) high=i;
            }
            for (const i of low===high ? [low] : low<high ? [low,high] : [high,low]) ctx.lineTo(plotX(i),plotY(channel.values[i]));
        }
        ctx.lineTo(plotX(result.times.length-1),plotY(channel.values.at(-1)));
        ctx.stroke();
    }
    ctx.setLineDash([]);
    if (result.guides?.length) {
        ctx.save(); ctx.setLineDash([4,4]);
        for (const {value,color} of result.guides) {
            if (value < 0 || value > maxTime) continue;
            const x = left+plotWidth*value/maxTime;
            ctx.strokeStyle = color || ink; ctx.beginPath(); ctx.moveTo(x,top); ctx.lineTo(x,top+plotHeight); ctx.stroke();
        }
        ctx.restore();
    }
    if (fit) {
        const x = t => left+plotWidth*t/maxTime;
        ctx.save(); ctx.beginPath(); ctx.rect(left,top,plotWidth,plotHeight); ctx.clip();
        if (!fit.perCurve) {
            ctx.fillStyle = 'rgba(70,126,218,.12)'; ctx.fillRect(x(fit.start),top,x(fit.end)-x(fit.start),plotHeight);
        }
        for (const row of fit.fits) {
            const {start,end}=fit.perCurve ? row : fit;
            ctx.strokeStyle = seriesColor(result.channels.findIndex(channel => channel.key === row.key));
            ctx.lineWidth=fit.perCurve ? 3.5 : 1.8;
            ctx.setLineDash([5,3]); ctx.beginPath();
            ctx.moveTo(x(start),plotY(row.intercept+row.slope*start));
            ctx.lineTo(x(end),plotY(row.intercept+row.slope*end)); ctx.stroke();
        }
        ctx.restore();
    }
    return {left,top,plotWidth,plotHeight,maxTime};
}

export function curveLegend({el,input,field},rows,selected,change) {
    return rows.map(({key,label},i) => {
        const control = input('checkbox',{checked:selected.has(key)});
        const item = field(label,control);
        const swatch = el('i','swb-msd-swatch');
        swatch.setAttribute('aria-hidden','true');
        swatch.style.borderColor = seriesColor(i);
        swatch.style.borderTopStyle = ['solid','dashed','dotted'][Math.floor(i/8)%3];
        item.prepend(swatch);
        control.addEventListener('change',() => {
            if (control.checked) selected.add(key); else selected.delete(key);
            change();
        });
        return item;
    });
}

export function bindCurveReadout(plot,readout,data) {
    plot.addEventListener('pointerleave',()=>{readout.textContent = '';});
    plot.addEventListener('pointermove',event => {
        const info = data();
        if (!info?.geometry || !info.x.length) return;
        const {left,top,plotWidth,plotHeight,maxTime} = info.geometry, rect = plot.getBoundingClientRect();
        const x = event.clientX-rect.left-left, y = event.clientY-rect.top-top;
        if (x < 0 || x > plotWidth || y < 0 || y > plotHeight) { readout.textContent = ''; return; }
        const target = x*maxTime/plotWidth;
        let lo=0, hi=info.x.length-1;
        while (lo<hi) {const mid=Math.floor((lo+hi)/2); if (info.x[mid]<target) lo=mid+1; else hi=mid;}
        const i = lo > 0 && Math.abs(info.x[lo-1]-target) <= Math.abs(info.x[lo]-target) ? lo-1 : lo;
        const visible = info.series.filter(row=>info.selected.has(row.key));
        const topCurves = visible.slice(0,5).map(row=>row.label+' '+readable(row.values[i])+(info.yUnit ? ' '+info.yUnit : ''));
        if (visible.length > topCurves.length) topCurves.push('另有 '+(visible.length-topCurves.length)+' 条曲线');
        readout.textContent = [readable(info.x[i])+' '+info.xUnit,info.sampleInfo?.(i),...topCurves].filter(Boolean).join(' · ');
    });
}

export function mountMsdPanel({doc,el,button,field,input,choices,onSubmit,help,run,cancel,save,saveChart,sourceName,currentUnit=()=>'',lengthUnit,lammps=false}) {
    const {tr,text}=researchUI(doc);
    const panel = el('details','swb-bond-settings swb-msd');
    panel.append(el('summary','','均方位移 (MSD)'));
    const badge = cardStatus(panel.firstElementChild,el);
    help.add(panel.firstElementChild,'比较各帧和参考帧之间的位移平方。可按元素、原子和方向画曲线，选中曲线后导出 DAT。 · '+
        '用逗号分隔多个元素或 ID。MSD 以起始帧为参考，方向按笛卡尔坐标。逐帧最小镜像要求相邻帧位移落在最近镜像内。');
    const form = el('form','swb-form swb-msd-form');
    const frames = el('div','swb-toolbar'), time = el('div','swb-toolbar'), filters = el('div','swb-toolbar');
    frames.classList.add('swb-msd-frames');time.classList.add('swb-msd-clock');filters.classList.add('swb-msd-filters');
    const start = input('number',{min:1,step:1,value:'1',required:true});
    const end = input('number',{min:2,step:1,value:'2',required:true});
    const dt = input('number',{step:'any',placeholder:lammps ? '确认后填写' : '默认 1'});
    const timeBasis = choices([['auto','优先使用实际时间'],...(lammps ? [['log','用已核对的日志时间']] : []),
        ['steps','用步号和恒定步长'],['frames','按帧间隔']]);
    const timeStyle=lammps ? choices([['','采用已确认的单位制'],...['real','metal','lj','si','cgs','electron','micro','nano'].map(unit=>[unit,unit])]) : null;
    const interval = input('number',{min:1,step:1,value:'1',required:true});
    const elements = input('text',{placeholder:'全部元素',maxLength:256});
    const ids = input('text',{placeholder:'全部原子',maxLength:1024});
    const types = lammps ? input('text',{placeholder:'全部类型',maxLength:256}) : null;
    const molecules = lammps ? input('text',{placeholder:'全部分子',maxLength:256}) : null;
    const coordinates = choices([['auto','自动解缠'],['raw','使用原始坐标'],['mic','逐帧最小镜像']]);
    const drift = choices(Object.entries(DRIFT).map(([key,label]) => [key,label]));
    const assumeOrder = input('checkbox');
    const averageOrigins = input('checkbox');
    frames.append(field('起始帧',start,'此帧是位移参考，图上的时间和 MSD 在这里从零开始。'),
        field('结束帧',end,'计算包含结束帧。可先选一小段已索引的轨迹。'));
    time.append(field('时间依据',timeBasis,lammps ? '自动优先用 dump 的 ITEM: TIME，其次用匹配日志的 Time。约化时间仍使用 τ。'
            : '优先读取 ExtXYZ 的 time_fs 或 CP2K 记录时间。从起始帧归零。没有记录时按步号或帧间隔换算。'),
        field('步长 (fs/step)',dt,lammps ? '用文件或已匹配日志的时间时可留空。确认步长恒定后可填写飞秒每步。'
            : '只在按步号或帧间隔换算时使用。留空按 1 fs/step 估算，拟合扩散系数前请核实。'),
        field('每帧步数',interval,'例如每 100 个模拟步保存一帧，就填 100。'));
    if (timeStyle) time.append(field('轨迹时间单位制',timeStyle,'仅在 dump 未提供单位制时使用。请选择该段实际采用的 LAMMPS 单位制。'));
    filters.append(field('元素筛选',elements,'只计算指定元素的曲线，多个元素用逗号分隔。'),
        field('原子 ID 筛选',ids,'只计算指定 ID 的曲线，可同时筛选元素。ID 使用文件中的原子编号。'),
        field('坐标',coordinates,'解缠用于还原跨周期的连续轨迹。自动模式优先使用文件中的解缠坐标或镜像标志；固定晶胞缺少这些数据时，按相邻帧的最小镜像还原。原始坐标适合已解缠或非周期轨迹。'),
        field('整体漂移修正',drift,'去除整体平均位移时所有原子等权；去除质心位移时按质量加权，优先使用文件中的质量。两种方式都用整个体系估计漂移，再计算筛选后的曲线。'));
    if (lammps) filters.append(field('类型筛选',types,'使用 dump 的 type 或 typelabel，多个值用逗号分隔，标签区分大小写。'),
        field('分子 ID 筛选',molecules,'使用 dump 中非零的 mol 编号，可与其它筛选组合。按类型或分子计算 MSD 时，组成员须全程保持归属。'));
    const optionSet = (title, entries) => {
        const set = el('fieldset','swb-msd-options');
        set.append(el('legend','',title));
        help.add(set.firstElementChild,title === '分组' ? '整体曲线平均所有选中的原子；按元素或按原子还可生成单独曲线。'
            : 'X、Y、Z 是笛卡尔位移的分量；总 MSD 为三个分量平方的和。');
        const controls = new Map(entries.map(([key,label,checked]) => {
            const control = input('checkbox',{checked}); set.append(field(label,control)); return [key,control];
        }));
        return {set,controls,chosen:() => [...controls].filter(([,node]) => node.checked).map(([key]) => key)};
    };
    const groups = optionSet('分组',[['all','整体',true],['element','按元素',false],['atom','按原子',false],
        ...(lammps ? [['type','按类型',false],['molecule','按分子',false]] : [])]);
    const directions = optionSet('方向',Object.entries(MSD_DIRECTIONS).map(([key,label]) => [key,label,key==='total']));
    const submit = el('button','swb-primary','计算 MSD'); submit.type = 'submit';
    const stop = button('取消计算', () => { stop.disabled = true; status.textContent = '正在取消 MSD…'; void cancel?.().catch(() => {}); });
    stop.hidden = true;
    const contextStatus = el('p','swb-result-context'), chartContext = el('p','swb-result-context');
    const actions = el('div','swb-toolbar');
    const view = button('查看曲线',openChart), exportButton = button('导出 DAT',exportData);
    view.hidden = exportButton.hidden = true;
    actions.append(submit,stop,view,exportButton);
    const receipt=analysisReceipt(el);
    const retry=button('',()=>form.requestSubmit());
    retry.hidden=true;
    retry.dataset.rdtVerbatim='';
    actions.classList.add('swb-analysis-commands');
    const requestInfo=el('p','swb-hint swb-analysis-source');
    function requestCaption() {
        const frameRange=`第 ${start.value || '—'}–${end.value || '—'} 帧`;
        const filters=[['元素筛选',elements],['原子 ID 筛选',ids],['类型筛选',types],['分子 ID 筛选',molecules]]
            .filter(([,input])=>input?.value.trim()).map(([label,input])=>[label,input.value.trim()].join(' '));
        const unit=lengthUnit?.();
        const caption=['原始轨迹',frameRange,...(filters.length ? filters : ['全部原子']),...(unit ? [unit] : [])].join(' · ');
        if (requestInfo.dataset.caption!==caption) {requestInfo.textContent=caption;requestInfo.dataset.caption=caption;}
    }
    const status = el('p','swb-measure swb-msd-status'); status.setAttribute('role','status');
    const progress = el('progress','swb-msd-progress');
    progress.setAttribute('aria-label','MSD 计算进度'); progress.hidden = true;
    form.append(actions,frames,time,filters,groups.set,directions.set,requestInfo,
        advancedControls(el,field('确认各帧原子顺序一致（无显式 ID 时）',assumeOrder,
            '缺少显式 ID 时，只能按行顺序追踪原子。确认保存时没有重新排序再启用。'),
        field('多时间起点平均',averageOrigins,'在相同的时间间隔下，把多个起始帧得到的位移平方一起平均。需要等间隔轨迹。')));
    onSubmit(form,calculate);
    form.addEventListener('input',requestCaption);
    form.addEventListener('change',requestCaption);
    panel.append(form,progress,status,retry,contextStatus,receipt);

    const dialog = el('dialog','swb-msd-dialog'), head = el('header','swb-toolbar');
    const chartTitle = el('h3','','均方位移 (MSD)');
    head.append(chartTitle,button('关闭图表',() => dialog.close()));
    chartTitle.id = 'swb-msd-chart-title'; dialog.setAttribute('aria-labelledby',chartTitle.id);
    const plot = el('canvas','swb-msd-chart');
    plot.setAttribute('aria-label','均方位移随时间的曲线');
    const summary = el('p','swb-hint'), readings = el('p','swb-hint swb-msd-readout');
    const selection = el('div','swb-msd-selection');
    const saveStatus = el('p','swb-hint'), panelSave = el('p','swb-hint');
    const tableSave = tableSaveFeedback({tr,text},saveStatus,panelSave);
    panel.append(panelSave);
    const dialogExport = button('导出选中曲线 DAT',exportData,'swb-primary');
    const fitControls = el('form','swb-toolbar swb-fit-controls');
    const lower = input('number',{min:0,step:'any',required:true});
    const upper = input('number',{min:0,step:'any',required:true});
    const fitButton = el('button','swb-primary','拟合扩散系数'); fitButton.type = 'submit';
    const fitFrom=field('拟合起点 (fs)',lower,'也可以在图上拖选时间区间。请选择近似线性的扩散阶段。');
    const fitTo=field('拟合终点 (fs)',upper);
    const autoFit=button(tr('逐条推荐并拟合','Fit each curve automatically'),()=>applyFit(true));
    autoFit.dataset.rs='msd-fit-individual';
    fitControls.append(fitFrom,fitTo,fitButton,button('推荐拟合区间',suggestFit),autoFit,button('清除拟合',clearFit));
    onSubmit(fitControls,()=>applyFit());
    for (const node of [lower,upper]) node.addEventListener('input',clearFit);
    const fitStatus = el('div','swb-fit-result'); fitStatus.setAttribute('role','status');
    const fitHint = el('p','swb-hint'); fitHint.setAttribute('role','status');
    const comparison=el('details','rdt-result-settings');
    comparison.dataset.rs='msd-windows';
    comparison.dataset.rdtVerbatim='';
    const compareTitle=el('summary'), compareHint=el('p','swb-hint');
    const compareForm=el('form','swb-toolbar');
    const otherWindows=['B','C'].map(name=>{
        const bounds=['start','end'].map(edge=>{
            const node=input('number',{min:0,step:'any'});
            node.dataset.rs='msd-'+name+'-'+edge;
            node.addEventListener('input',clearComparison);
            compareForm.append(field(name+' '+edge,node));
            return node;
        });
        return bounds;
    });
    const compareButton=el('button','swb-primary');
    compareButton.type='submit';
    compareForm.append(compareButton);
    const comparisonResult=el('div');
    comparisonResult.dataset.rs='msd-window-stats';
    comparisonResult.setAttribute('role','status');
    comparison.append(compareTitle,compareHint,compareForm,comparisonResult);
    let report;
    function clearComparison() {
        tableSave.edited();
        report=null;
        comparisonResult.replaceChildren();
    }
    function renderComparison() {
        compareTitle.textContent=tr('手选拟合窗口对照','Compare manual fit windows');
        compareButton.textContent=tr('比较斜率和残差','Compare slopes and residuals');
        compareHint.textContent=tr('A 用上方的拟合起止值，另填 B，C 可选。每窗至少 3 点。比较会替换原拟合，不选最佳窗口，也不推断扩散系数。',
            'A uses the fit limits above. Enter B and optionally C (≥3 points each). Comparison replaces the fit; it neither ranks windows nor estimates diffusivity.');
        const unit=result?.timeUnit ?? 'fs';
        otherWindows.forEach((bounds,i)=>bounds.forEach((node,j)=>{
            node.parentElement.firstElementChild.textContent='BC'[i]+(j ? tr(' 终点',' end') : tr(' 起点',' start'))+' ('+unit+')';
        }));
        comparisonResult.replaceChildren();
        if (!report) return;
        const hint=value=>el('p','swb-hint',value);
        if (report.error) {
            const errors={
                selection:tr('请至少选择一条曲线。','Select at least one curve.'),
                bounds:tr('请在当前曲线范围内填写递增的起止时间。','Enter increasing limits within the curve.'),
                short:tr('样本不足，每个窗口至少需要 3 个点。','Insufficient samples: each window needs ≥3 points.'),
                duplicate:tr('与前窗覆盖相同的采样点，请调整范围。','Same samples as a previous window. Adjust the limits.'),
                overflow:tr('拟合超出数值范围。','Fit outside the numeric range.')
            };
            comparisonResult.append(hint((report.window ? report.window+': ' : '')+errors[report.error]));
            return;
        }
        const {rows}=report.curves[0];
        const labels=rows.map(row=>row.window+' '+row.start+'–'+row.end+' '+unit+
            (result.averageOrigins ? tr(' · 起点数 ',' · origins ')+row.origins.join('–') : ''));
        comparisonResult.append(hint(labels.join(' / ')));
        for (const curve of report.curves) {
            const table=comparisonTable(el,text(curve.label),[tr('窗口','Window'),'n',tr('斜率','Slope')+' ('+result.unit+'/'+unit+')',
                'RMSE ('+result.unit+')'],curve.rows.map(row=>[row.window,row.points,readable(row.slope),readable(row.rmse)]));
            const flagged=curve.rows.filter(row=>row.review).map(row=>row.window);
            const span=tr('斜率极差 ','Slope span ')+readable(curve.span)+' '+result.unit+'/'+unit;
            comparisonResult.append(table,hint(span+(curve.relative==null ? '' : ' ('+readable(curve.relative*100)+'%)')+
                (curve.relative>=.1 ? tr(' · 对窗口敏感',' · Window-sensitive') : '')+
                (flagged.length ? ' · '+flagged.join('/')+tr(' 请核对线性与增长趋势',' check linearity and growth') : '')));
        }
        comparisonResult.append(hint(tr('RMSE 为残差均方根。极差达到最大绝对斜率的 10% 时提示敏感，仅供比较，不代表统计显著性。',
            'RMSE is the root mean squared residual. A span ≥10% of the largest absolute slope is flagged for review, not statistical significance.')));
    }
    onSubmit(compareForm,()=>{
        if (!result) return;
        const windows=[[lower.valueAsNumber,upper.valueAsNumber],...otherWindows.filter((bounds,i)=>!i || bounds.some(n=>n.value!==''))
            .map(bounds=>bounds.map(n=>n.valueAsNumber))];
        tableSave.edited();
        report=compareMsdWindows(result,selected,windows);
        if (!report.error) {fit=null;fitHint.textContent=fitStatus.textContent='';refreshPlot();}
        renderComparison();
    });
    const figure=mountFigureExport(doc,()=>{
        if (!result) return;
        const curves=result.channels.flatMap((row,i)=>selected.has(row.key) ? [{label:row.label,color:seriesColor(i),x:result.times,y:row.values}] : []);
        if (fit) for (const line of fit.fits) if (selected.has(line.key)) {
            const color=seriesColor(result.channels.findIndex(row=>row.key===line.key));
            const {start,end}=fit.perCurve ? line : fit;
            curves.push({label:line.label+tr(' 拟合',' fit'),color,dash:true,x:[start,end],
                y:[line.intercept+line.slope*start,line.intercept+line.slope*end]});
        }
        return {kind:'msd',title:'均方位移 (MSD)',xLabel:'时间 ('+result.timeUnit+')',yLabel:'MSD ('+result.unit+')',analysisRecord:true,note:analysisNote(record),curves};
    },saveChart);
    mountAnalysisLayout(dialog,{heading:head,chart:[summary,plot,readings,selection,chartContext],sidebar:[fitHint,fitStatus,comparison],
        footer:[dialogExport,figure,saveStatus],controls:[fitControls],controlsName:'扩散系数拟合',controlsOpen:true});
    panel.append(dialog);
    const win = doc.defaultView;
    let record, result, selected = new Set(), count = 0, running = false, disposed = false, customEnd = false, plotGeometry, fit, rangeStart, template;
    const context = resultContext([contextStatus,chartContext],[...form.querySelectorAll('input,select')],()=>Boolean(result),undefined,
        (text,note)=>note===text ? text : tr('未按当前设置重算，以下为上一次计算的结果。','Not recalculated for current settings. Showing the previous result.'));
    form.addEventListener('input',context.update);
    form.addEventListener('change',context.update);
    function clearFit() {
        clearComparison();fit=null;fitHint.textContent='';fitStatus.textContent='';refreshPlot();
    }
    function suggestFit() {
        if (!result) return;
        clearFit();
        const proposed=suggestDiffusionRange(result,selected);
        if (!proposed) {
            fitHint.textContent=selected.size>1 ? tr('未找到对所有曲线都适用的共同区间。可逐条推荐并拟合。','No shared window passed for every curve. Try fitting each curve separately.')
                : tr('未找到足够长的近线性区间。请核对曲线后手动选择。','No long, nearly linear window. Review the curve before choosing a range.');
            return;
        }
        lower.value=String(proposed.start);upper.value=String(proposed.end);
        fitHint.textContent=(proposed.label ? text(proposed.label) : tr('全部所选曲线','All selected curves'))+
            tr(' · 已填入候选区间，请核对后拟合。',' · Review the proposed window before fitting.');
    }
    function applyFit(perCurve=false) {
        if (!result) return;
        clearComparison();
        fitHint.textContent='';
        try {
            fit=perCurve ? fitRecommendedDiffusion(result,selected)
                : fitDiffusion(result,selected,lower.valueAsNumber,upper.valueAsNumber);
            const describe=range=>readable(range.start)+'–'+readable(range.end)+' '+result.timeUnit+' · '+
                range.points+tr(' 点 · 每点时间起点数 ',' points · Origins per point ')+range.origins.join('–');
            fitHint.textContent=perCurve ? tr('逐条拟合，虚线只覆盖各自的候选区间。请核对是否为扩散阶段。上方起止值只用于共同拟合。',
                'Each dashed fit covers its own suggested window. Check for diffusive motion. Manual limits apply only to a shared fit.') : describe(fit);
            fitStatus.replaceChildren(...fit.fits.map(row=>el('p','',[
                text(row.label),perCurve && describe(row),'D = '+readable(row.diffusion)+' '+result.unit+'/'+result.timeUnit+
                (row.cmSquaredPerSecond===null ? '' : ' ('+readable(row.cmSquaredPerSecond)+' cm²/s)'),
                'R² '+(row.rSquared===null ? '—' : readable(row.rSquared)),
                row.sensitivity && tr('邻近区间 D ','Nearby D ')+row.sensitivity.map(readable).join('–'),
                row.review && (row.diffusion<0 ? tr('斜率为负，请检查拟合区间','Negative slope. Review the fit window.')
                    : tr('不宜直接解释为扩散系数，请核对线性与增长趋势。','Check linearity and growth before interpreting D.'))
            ].filter(Boolean).join(' · '))),
            ...(fit.skipped ?? []).map(row=>el('p','swb-hint',text(row.label)+' · '+(row.reason==='short'
                ? tr('未拟合：自动推荐至少需要 9 个点。','Not fitted: automatic windows require at least 9 samples.')
                : tr('未拟合：没有通过增长和线性检查的区间。','Not fitted: no window passed the growth and linearity checks.')))));
        } catch (error) {
            fit=null;
            fitStatus.textContent=error instanceof RangeError ? tr('MSD 拟合超出数值范围。','MSD fit outside the numeric range.') : text(error.message);
        }
        refreshPlot();
    }
    end.addEventListener('input',() => {customEnd = true;});
    const refreshPlot = () => {
        if (dialog.open) plotGeometry = paintChart(plot,result,selected,win,fit);
        exportButton.disabled = dialogExport.disabled = !selected.size || !save;
    };
    const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(refreshPlot) : null;
    observer?.observe(plot);
    function openChart() {
        if (!result || dialog.open) return;
        dialog.showModal(); refreshPlot();
    }
    const cursorTime = event => {
        const {left,plotWidth,maxTime} = plotGeometry;
        return Math.max(0,Math.min(maxTime,(event.clientX-plot.getBoundingClientRect().left-left)*maxTime/plotWidth));
    };
    plot.addEventListener('pointerdown',event => {
        if (!plotGeometry || event.button !== 0) return;
        rangeStart = {x:event.clientX,time:cursorTime(event)}; plot.setPointerCapture?.(event.pointerId);
    });
    plot.addEventListener('pointercancel',() => { rangeStart = null; });
    plot.addEventListener('pointerup',event => {
        if (!rangeStart || !plotGeometry) return;
        const from = rangeStart; rangeStart = null;
        if (Math.abs(from.x-event.clientX) < 6) return;
        const to = cursorTime(event); lower.value = String(Math.min(from.time,to)); upper.value = String(Math.max(from.time,to));
        applyFit();
    });
    bindCurveReadout(plot,readings,()=>result && ({
        geometry:plotGeometry,x:result.times,xUnit:result.timeUnit,yUnit:result.unit,series:result.channels,selected,
        sampleInfo:i=> (result.averageOrigins ? result.times.length-i : 1)+' 个时间起点'
    }));
    function renderSummary() {
        if (!result) return;
        const time = result.fileClock ? result.fileClock.origin+' · t₀ = '+result.fileClock.startFs+' fs'
            : result.timeSource==='dump' ? tr('采用 dump 的 ITEM: TIME','Dump ITEM: TIME')
            : result.timeSource==='log' ? tr('采用已核对的日志时间','Matched log time')
            : result.withSteps ? tr('采用原始步号','Original steps') : tr('按每帧 '+result.stepsPerFrame+' 步计时',result.stepsPerFrame+' steps/frame');
        const clock=result.timeStyle ? result.timeUnit : result.fileClock ? result.fileClock.origin+' · fs'
            : (result.defaultDt ? tr('默认 ','Default ') : '')+result.dt+' fs/step';
        const reference = result.averageOrigins ? tr('多时间起点平均','Multiple time origins') : tr('参考第 '+(result.start+1)+' 帧','Reference frame '+(result.start+1));
        const population = result.selection.elements.map(([label,count])=>label+' × '+count).join(', ');
        const range=(result.start+1)+'–'+(result.end+1);
        summary.textContent = [tr('原始轨迹','Source trajectory'),tr('第 '+range+' 帧','Frames '+range),reference,
            ...(!result.fileClock ? [clock] : []),time,text(MODES[result.positions]),text(DRIFT[result.drift]),result.unit,
            tr('参与 MSD 计算的原子','MSD atoms'),result.selection.atoms+' ('+population+')'].join(' · ');
        if (result.positions==='mic' || result.fft) {
            const {classified=0,total=0}=result.images ?? {};
            const label=el('span','swb-msd-kernel',classified || result.fft?'Rust/Wasm':'JS');
            const details=[];
            if (result.positions==='mic') details.push(classified ? tr(
                'Rust 确认了 '+classified+' / '+total+' 次短位移的最近镜像。其余位移逐一精算。',
                'Rust confirmed the nearest image for '+classified+' / '+total+' short steps. Other steps were solved individually.'
            ) : tr('逐一求解最近镜像。','Nearest images were solved individually.'));
            if (result.fft) {
                const count=result.fft.accelerated+' / '+result.fft.total;
                details.push(tr('多时间起点平均中，Rust FFT 处理了 '+count+' 个原子坐标分量。',
                    'Rust FFT processed '+count+' atomic coordinate components for the multi-origin average.'));
            }
            label.title=details.join(' ');
            label.setAttribute('aria-label',label.textContent+' · '+label.title);
            summary.append(' · ',label);
        }
        if (record.source) summary.prepend(Object.assign(el('span','',record.source+' · '),{dir:'auto'}));
        return clock;
    }
    async function calculate() {
        if (running || count<2 || !run) return;
        const settings = {start:start.valueAsNumber-1,end:end.valueAsNumber-1,dt:dt.value === '' && !lammps ? 1 : dt.valueAsNumber,
            stepsPerFrame:interval.valueAsNumber,timeBasis:timeBasis.value,lammpsTimeStyle:timeStyle?.value || undefined,groups:groups.chosen(),directions:directions.chosen(),
            elements:split(elements.value),ids:split(ids.value),...(lammps && {types:split(types.value),molecules:split(molecules.value)}),
            coordinates:coordinates.value,drift:drift.value,assumeOrder:assumeOrder.checked,
            defaultDt:dt.value === '',averageOrigins:averageOrigins.checked};
        running = true; submit.disabled = true; stop.disabled = false; stop.hidden = false;
        retry.hidden=true;
        tableSave.reset();
        const snapshot = context.start(), source=sourceName?.();
        let succeeded=false;
        progress.hidden = false; progress.max = Math.max(1,settings.end-settings.start+1); progress.value = 0;
        status.textContent = '正在读取参考帧…';
        try {
            const computed = await run(settings,({done,total}) => {
                if (disposed || stop.disabled) return;
                progress.max = total; progress.value = done; status.textContent = `计算进度 ${done} / ${total}`;
            });
            if (disposed) return;
            if (stop.disabled) { status.textContent = '已取消计算。'+(result ? ' 保留上一次 MSD 结果。' : ''); return; }
            tableSave.reset();
            result = computed; fit = null; fitStatus.textContent = fitHint.textContent = '';
            for (const node of otherWindows.flat()) node.value='';
            clearComparison();renderComparison();
            const chosen=result.channels.map(c=>c.key).filter(key=>template?.selected?.includes(key));
            selected=new Set(chosen.length ? chosen : result.channels.map(c=>c.key));
            record=msdRecord(source,result);
            displayReceipt(receipt,record,tr);
            succeeded=true;
            context.complete(snapshot);
            const clock=renderSummary();
            result.xLabel=`时间 (${result.timeUnit})`;
            fitFrom.firstElementChild.textContent=`拟合起点 (${result.timeUnit})`;
            fitTo.firstElementChild.textContent=`拟合终点 (${result.timeUnit})`;
            lower.value = template?.lower || '0'; upper.value = template?.upper || String(result.times.at(-1));
            template=null;
            status.textContent = `${result.channels.length} 条曲线 · ${result.times.length} 帧 · ${clock}`;
            readings.textContent = '';
            view.hidden = false; exportButton.hidden = !save;
            badge(result.channels.length+' 条曲线');
            selection.replaceChildren(...curveLegend({el,input,field},result.channels.map(channel=>({
                key:channel.key,label:channel.label+' ('+channel.atoms+')'
            })),selected,()=>{ if (fit && selected.size) applyFit(!!fit.perCurve); else clearFit(); }));
            refreshPlot();
        } catch (error) {
            if (!disposed) status.textContent = (stop.disabled ? '已取消计算。' : error.message || String(error))+
                (result ? ' · 保留上一次 MSD 结果。' : '');
        } finally {
            retry.hidden=succeeded;
            running = false; progress.hidden = true; stop.hidden = true; submit.disabled = count<2 || !run;
        }
    }
    async function exportData() {
        if (disposed || !save || !result || !selected.size) return;
        return tableSave.write(()=>{
            const data=withWindowNotes(msdData(result,selected,fit),msdWindowNotes(result,report));
            return save(withAnalysisNote(data,analysisNote(record)));
        });
    }
    const settingsFields = {start,end,dt,timeBasis,...(timeStyle && {timeStyle}),interval,elements,ids,...(lammps && {types,molecules}),
        coordinates,drift,assumeOrder,averageOrigins};
    for (const [id,control] of [...groups.controls,...directions.controls]) settingsFields['option-'+id] = control;
    const recipes=mountAnalysisPresets(doc,'msd',{currentUnit,capture:()=>({fields:captureFields(settingsFields),lengthUnit:currentUnit() || '',lower:lower.value,upper:upper.value,selected:[...selected]}),
        restore:value=>{applyFields(settingsFields,value.fields);template=value;restoreInputs();}});
    panel.append(recipes);
    function localizeRecord() {
        tableSave.refresh();
        recipes.refreshRecipeLanguage?.();
        renderSummary();
        renderComparison();
        retry.textContent=tr('重试 MSD','Retry MSD');
        displayReceipt(receipt,record,tr);
        context.update();
    }
    win.addEventListener('rdt-language-change',localizeRecord);
    function restoreInputs() {customEnd=end.value!==String(Math.max(2,count));context.update();requestCaption();}
    localizeRecord();
    return {panel,settingsFields,restore:restoreInputs,
        sourceChanged(note){tableSave.reset();context.sourceChanged(note); if (running) stop.click();},update(available) {
        if (count === available) {requestCaption();return;}
        count = available;
        start.max = Math.max(1,count-1); end.max = Math.max(2,count);
        if (!customEnd) end.value = String(Math.max(2,count));
        context.update();
        submit.disabled = running || count<2 || !run;
        requestCaption();
        if (count<2 && !running) status.textContent = '至少需要两帧轨迹。';
        else if (!running && !result) status.textContent = '';
    },dispose() {
        tableSave.reset();
        disposed = true; win.removeEventListener('rdt-language-change',localizeRecord); observer?.disconnect(); if (dialog.open) dialog.close();
    }};
}
