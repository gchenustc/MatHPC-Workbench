import {compareMdIntervals,intervalSummaryDat,intervalCurvesDat} from './vasp-md-diagnostics.mjs';
import {paintOutcarPlot} from './vasp-output-plot.mjs';
import {mountFigureExport} from './analysis-figure.mjs';
import {mountAnalysisLayout} from './analysis-layout.mjs';

const domains=[['temperature','温度','K'],['pressure','原文压力',null],['volume','晶胞体积','Å³'],['forceMax','最大力模长','eV/Å']];
const names={etotal:'ETOTAL 扩展体系能量',toten:'TOTEN 自由能'};
const style={A:{line:'#2874bd',shade:'#3f8be122'},B:{line:'#be6b34',shade:'#de8a4228'}};
const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(7))) : '—';

export function mountMdDiagnostics(root,{el,button,input,field,options,getContext,exportData,saveChart}) {
    const doc=root.ownerDocument;
    const dialog=el('dialog','vout-dialog vout-md-dialog');
    const heading=el('header','vout-chart-head');
    heading.append(el('h2','','MD 区间对比与能量漂移'),button('关闭区间对比',()=>dialog.close()));
    const note=el('p','vout-caption'),status=el('p','vout-caption');
    status.setAttribute('role','status');
    const controls=el('div','vout-actions');
    const energy=el('select');
    const compare=input('checkbox',{checked:true});
    controls.append(field('拟合能量',energy,'ETOTAL 与 TOTEN 是不同的物理量。TOTEN 可用来观察自由能趋势。'),
        field('对比第二个区间',compare));
    const intervals=['A','B'].map(key=>{
        const row=el('div','vout-actions vout-interval');
        const start=input('number',{min:0,step:'any'}),end=input('number',{min:0,step:'any'});
        const swatch=el('i'); swatch.style.background=style[key].line;
        const label=el('strong','vout-interval-label'); label.append(swatch,'区间 '+key);
        row.append(label,field(key+' 起点 (ps)',start),field(key+' 终点 (ps)',end),
            button('用当前图范围填入 '+key,()=>{
                const visible=getContext().visible, axis=context.axis;
                if (!visible.length) {status.textContent='当前图没有可用的记录。';return;}
                start.value=String(axis.value(visible[0]));end.value=String(axis.value(visible.at(-1)));
                compute();
            }));
        for (const control of [start,end]) control.addEventListener('change',compute);
        return {key,row,start,end};
    });
    const chart=el('canvas','vout-plot'); chart.setAttribute('aria-label','能量曲线与区间 A、B 的漂移拟合');
    const results=el('div','vout-table vout-md-results');
    const display=el('div','vout-actions');
    const saveSummary=button('导出区间统计 DAT',()=>void save(false),true);
    const saveFit=button('导出能量与拟合曲线 DAT',()=>void save(true));
    display.append(saveSummary,saveFit);
    const figure=mountFigureExport(doc,()=>{
        if (!computed.length) return;
        const {rows,axis}=context,baseline=readEnergy(rows.find(row=>Number.isFinite(readEnergy(row))) || {data:{}});
        return {kind:'vasp-md-drift',title:'MD 能量漂移 · '+names[energyKey],xLabel:'时间 (ps)',yLabel:'ΔE (eV)',
            note:computed.map(row=>row.key+' '+row.start+'–'+row.end+' ps').join(' · '),curves:[
                {label:'能量',color:'#5c718f',x:rows.map(axis.value),y:rows.map(row=>readEnergy(row)-baseline),
                    gaps:rows.map((row,i)=>i>0 && row.step!==rows[i-1].step+1)},
                ...computed.flatMap(({key,fit})=>fit ? [{label:'区间 '+key+' 拟合',color:style[key].line,dash:true,
                    x:[fit.first,fit.last],y:[fit.firstFit-baseline,fit.lastFit-baseline]}] : [])]};
    },saveChart);
    mountAnalysisLayout(dialog,{heading,chart:[chart,note],sidebar:[results],footer:[display,figure,status],
        controls:[controls,...intervals.map(row=>row.row)],controlsName:'拟合能量与区间',controlsOpen:true});
    root.append(dialog);
    let context,computed=[],energyKey,working=false,disposed=false;
    const readEnergy=row=>row.data[energyKey] ?? row.supplement?.[energyKey];

    function fillDefault(source) {
        const {rows,axis}=source, last=rows.length-1, split=Math.floor(last/2);
        intervals[0].start.value=String(axis.value(rows[0]));
        intervals[0].end.value=String(axis.value(rows[split]));
        intervals[1].start.value=String(axis.value(rows[Math.min(last,split+1)]));
        intervals[1].end.value=String(axis.value(rows[last]));
    }
    function draw() {
        if (!dialog.open || !computed.length || disposed) return;
        const {axis,rows}=context;
        const baseline=readEnergy(rows.find(row=>Number.isFinite(readEnergy(row))) || {data:{}});
        paintOutcarPlot(chart,{rows,axis,curves:[{unit:'ΔE (eV)',color:'#5c718f',value:row=>readEnergy(row)-baseline}],
            bands:computed.map(item=>({start:item.start,end:item.end,color:style[item.key].shade})),
            fits:computed.flatMap(item=>item.fit ? [{...item.fit,color:style[item.key].line,
                firstFit:item.fit.firstFit-baseline,lastFit:item.fit.lastFit-baseline}] : [])});
    }
    function renderResults() {
        const table=el('table'),head=el('thead'),body=el('tbody'),header=el('tr');
        header.append(el('th','','指标'),...computed.map(row=>el('th','','区间 '+row.key+' · '+row.samples+' 条记录')));
        head.append(header);
        const data=domains.map(([key,label,unit])=>[
            label+' · 均值 ± 标准差',
            ...computed.map(row=>{
                const sample=row.stats[key];
                return sample ? fmt(sample.mean)+' ± '+fmt(sample.std)+' '+(unit || row.pressureUnit)+' ('+sample.n+' 点)' : '—';
            })
        ]);
        data.push(['能量拟合样本',...computed.map(row=>row.energySamples+' 点')],
            ['能量斜率 (eV/ps)',...computed.map(row=>fmt(row.fit?.slope))],
            ['每原子斜率 (meV/原子/ps)',...computed.map(row=>fmt(row.slopePerAtom))],
            ['拟合 R²',...computed.map(row=>fmt(row.fit?.rSquared))],
            ['首末能量差 (eV)',...computed.map(row=>fmt(row.fit?.delta))]);
        for (const [label,...values] of data) {
            const tr=el('tr');
            tr.append(el('th','',label),...values.map(value=>el('td','',value)));
            body.append(tr);
        }
        table.append(head,body); results.replaceChildren(table);
    }
    function compute() {
        if (!dialog.open || disposed) return;
        const selected=compare.checked ? intervals : intervals.slice(0,1);
        intervals[1].row.hidden=!compare.checked;
        energyKey=energy.value;
        status.textContent='';
        try {
            computed=compareMdIntervals(context.rows,{axis:context.axis,pressureUnit:context.pressureUnit,
                atomCount:context.run.settings.NIONS,energyKey,
                intervals:selected.map(({key,start,end})=>({key,start:start.valueAsNumber,end:end.valueAsNumber}))});
            const reasons=[];
            if (computed.some(row=>!row.samples)) reasons.push('空区间以空白结果表示。');
            if (computed.some(row=>!row.fit)) reasons.push('拟合至少需要 3 个能量采样点。');
            if (computed.length===2 && computed[0].start<=computed[1].end && computed[1].start<=computed[0].end)
                reasons.push('区间重叠，重叠记录计入两组。');
            status.textContent=reasons.join(' ');
            renderResults(); draw();
        } catch (error) {
            computed=[];results.replaceChildren();chart.width=chart.width;status.textContent=error.message;
        }
        saveSummary.disabled=working || !computed.length;
        saveFit.disabled=working || !computed.some(row=>row.fit);
    }
    async function save(fit) {
        if (working || !computed.length) return;
        const chosen=computed,key=energyKey,source=context;
        working=true;saveSummary.disabled=saveFit.disabled=true;
        try {
            const result=await exportData(fit ? 'vasp-md-drift' : 'vasp-md-intervals',fit
                ? intervalCurvesDat(source.rows,source.axis,chosen,key) : intervalSummaryDat(chosen));
            if (!disposed) status.textContent=result?.cancelled ? '已取消保存。' : '已保存 DAT。';
        } catch (error) {if (!disposed) status.textContent=error.message;}
        finally {working=false;saveSummary.disabled=!computed.length;saveFit.disabled=!computed.some(row=>row.fit);}
    }
    energy.addEventListener('change',compute);compare.addEventListener('change',compute);
    const observer=new ResizeObserver(draw);observer.observe(chart);
    let lastRun;
    return {
        open() {
            if (dialog.open || disposed) return;
            context=getContext();
            if (!context.rows.length || !context.axis.dt) return;
            const s=context.run.settings,details=['MDALGO','SMASS','ISIF'].filter(key=>Number.isFinite(s[key])).map(key=>key+'='+s[key]);
            note.textContent=['能量图以首个有效值为零点，DAT 保存绝对能量','按可用采样点等权拟合，结合系综解读斜率',...details].join(' · ');
            const energies=Object.entries(names).filter(([key])=>context.rows.some(row=>Number.isFinite(row.data[key] ?? row.supplement?.[key])));
            options(energy,energies,lastRun===context.run.id && energy.value || energies[0]?.[0]);
            if (lastRun!==context.run.id) {
                compare.checked=context.rows.length>1;fillDefault(context);lastRun=context.run.id;
            }
            dialog.showModal();compute();
        },
        dispose(){disposed=true;observer.disconnect();if (dialog.open) dialog.close();}
    };
}
