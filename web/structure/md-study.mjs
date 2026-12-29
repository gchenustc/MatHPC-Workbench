import {researchUI,setQuantityOptions,prettyNumber as fmt,setNote} from './research-ui.mjs';
import {fileSaveMessage} from './save-receipt.mjs';
import {paintCanvas,plotBounds,strokeSeries,atPosition,axisValue} from './evolution-chart.mjs';
import {axisTitle} from './evolution-data.mjs';
import {runStatistics} from './evolution-runner.mjs';
import {showFigureStudio} from './figure-studio.mjs';
import {blockMidpoint} from './plot-data.mjs';

const unitName=c=>c.label+(c.unit?' ('+c.unit+')':'');
const col=n=>Number.isFinite(n)?String(n):'NaN';
const clean=s=>String(s).replace(/[\r\n\t]/g,' ');
function fittedValue({avg,trend},x){
    const dx=trend.origin===undefined?x-trend.center:x-trend.origin-trend.offset;
    return trend.ref===undefined?avg+dx*trend.slope:trend.ref+(trend.shift+dx*trend.slope);
}

// Use fewer full labels when the usual six digits hide the whole interval.
// A diagnostic can have just one complete block between discontinuities.
function samplesBetween(start,end,n){
    return [...new Set(Array.from({length:n+1},(_,i)=>i===n?end:start+(end-start)*(i/n)))];
}
function timeTicks(ctx,start,end,intervals,px){
    if(start===end)return [{value:start,label:String(start),align:'center'}];
    for(let n=intervals;n>=1;n--){
        const values=samplesBetween(start,end,n);
        const ticks=values.map((value,k)=>({value,label:axisValue(values,k,6),align:k===values.length-1?'right':k?'center':'left'}));
        let edge=-Infinity;
        if(n===1||ticks.every(({value,label,align})=>{
            const width=ctx.measureText(label).width;
            const left=px(value)-(align==='right'?width:align==='left'?0:width/2);
            const fits=left>=edge+6;
            edge=left+width;
            return fits;
        }))return ticks;
    }
}

function companionCount(series,result){
    const lines=series.oszicarLines;
    if(!lines)return 0;
    let count=0;
    for(let i=result.start;i<=result.stop;i++)if(lines[i]>0)count++;
    return count;
}
export function statisticsDat({result:r,series,axis,source,view}){
    const lines=['# MatHPC | '+clean(source),'# observable='+clean(unitName(series))+' axis='+axis.basis+' unit='+axis.unit,
        '# sample_range='+(r.start+1)+'..'+(r.stop+1)+' valid='+r.n+' skipped='+r.missing+' interruptions='+(r.interruptions??0),
        '# mean='+col(r.avg)+' sample_sd='+col(r.sd)+' slope='+col(r.trend.slope)+' change='+col(r.change),
        '# rolling_width='+r.width+' block_size='+r.length+' complete_blocks='+r.blocks.length+
        ' block_sem='+col(r.sem)+' remaining='+r.remainder,
        '# lag_dt='+col(r.dt)+' statistical_inefficiency='+col(r.g)+' effective_count='+col(r.effective)+' tau_int='+col(r.tau),
        '# recommendation='+(r.candidate?(r.candidate.start+1)+'..'+(r.candidate.stop+1):r.reason||'none')+
        ' (diagnostic only, not proof of equilibrium)'];
    if(series.metadata)lines.push('# '+clean(series.metadata));
    if(view!=='acf'&&series.unit)lines.push('# value_unit='+clean(series.unit));
    if(axis.dtFs)lines.push('# step_fs='+col(axis.dtFs)+' source='+(axis.basis==='manualStep'?'manual':'POTIM'));
    if(series.oszicarLines)lines.push('# OSZICAR_samples='+companionCount(series,r)+' (positive = verified OSZICAR line, 0 = OUTCAR, NaN = missing)');
    const refs=[['source_frame',series.frames],['source_step',series.steps],['mapped_step',series.mappedSteps],['archive_frame',series.archiveFrames]].filter(([,a])=>a);
    if(view==='acf'){
        lines.push('# lag_samples\tlag['+axis.unit+']\tautocorrelation');
        r.acf?.forEach((v,i)=>lines.push([i,col(i*r.dt),col(v)].join('\t')));
    }else if(view==='blocks'){
        lines.push('# first_sample\tlast_sample\tfirst_x\tlast_x\tblock_mean\tbreak_before'+
            refs.map(([key])=>'\tfirst_'+key+'\tlast_'+key).join(''));
        for(const b of r.blocks)lines.push([b.from+1,b.to+1,col(axis.x[b.from]),col(axis.x[b.to]),col(b.avg),
            +!!b.breakBefore,...refs.flatMap(([,a])=>[a[b.from],a[b.to]])].join('\t'));
    }else{
        lines.push('# sample\tx['+axis.unit+']\tvalue\ttrailing_mean\tdrift_fit'+
            '\tbreak_before'+refs.map(([key])=>'\t'+key).join('')+(series.oszicarLines?'\toszicar_line':''));
        let j=0;
        for(let i=r.start;i<=r.stop;i++){
            const x=axis.x[i],present=i===r.slots[j];
            const row=[i+1,col(x),col(series.y[i]),col(present?r.rolling[j++]:NaN),
                col(present?fittedValue(r,x):NaN)];
            row.push(+!!series.gaps?.[i]);
            for(const [,a] of refs)row.push(a[i]);
            if(series.oszicarLines)row.push(present?series.oszicarLines[i]:NaN);
            lines.push(row.join('\t'));
        }
    }
    return lines.join('\n')+'\n';
}
function plotData(s,c,axis,view,tr){
    const p='#3677e4',q='#139479',r='#e08233';
    const x=axis.x;
    if(view==='acf')return [{x:Float64Array.from(s.acf,(_,k)=>k*s.dt),y:s.acf,label:tr('自相关','Autocorrelation'),color:p}];
    if(view==='blocks')return [{x:Float64Array.from(s.blocks,b=>blockMidpoint(x[b.from],x[b.to])),
        y:Float64Array.from(s.blocks,b=>b.avg),gaps:Uint8Array.from(s.blocks,b=>b.breakBefore),markers:true,label:tr('分块均值','Block means'),color:q}];
    const raw=c.y.slice(s.start,s.stop+1),xs=x.slice(s.start,s.stop+1),gaps=c.gaps?.slice(s.start,s.stop+1);
    const trend=new Float64Array(raw.length).fill(NaN),rolling=trend.slice();
    s.slots.forEach((j,k)=>{
        rolling[j-s.start]=s.rolling[k];trend[j-s.start]=fittedValue(s,x[j]);
    });
    return [{x:xs,y:raw,gaps,label:c.label,color:p},{x:xs,y:rolling,gaps,label:tr('滑动平均','Rolling mean'),color:q},
        {x:xs,y:trend,gaps,label:tr('线性漂移','Linear drift'),color:r,dash:true}];
}
export function showMdStudy(doc,{source,axis,channels,initial,read,save,saveChart,locate,describe,notes=[],initialRange,sections,frameAt,driven=false,parent=doc.body,signal:owner}){
    const ui=researchUI(doc),{el,ref,btn,field,input,select,dialog,tr,row,win,text}=ui;
    const {panel,main,actions,signal}=dialog('ne-study',tr('MD 平衡性检查','MD equilibration checks'),source,parent);
    if(owner?.aborted){panel.remove();return;}
    let n=axis.x.length;
    const tip=s=>el('p','rs-sub',s);
    const channel=select('md-channel',[]);
    const setChannels=(list,id)=>setQuantityOptions(channel,list.map(c=>[c.id,unitName(c),list.length>12?c.group:null]),id);
    setChannels(channels,initial);
    const view=select('md-view',[['raw',tr('曲线与漂移','Series and drift')],['blocks',tr('分块均值','Block means')],['acf',tr('自相关','Autocorrelation')]]);
    const num=(id,value)=>input('number',id,{min:1,max:n,step:1,value,placeholder:tr('自动','Auto')});
    const [from,to]=initialRange??[0,n-1];
    const first=num('md-first',from+1),last=num('md-last',to+1),block=num('md-block',''),windowSize=num('md-window','');
    const chart=ref(el('canvas','ne-study-plot'),'md-chart');
    chart.setAttribute('aria-label',tr('统计结果曲线','Diagnostic plot'));
    const status=ref(tip(''),'md-status');status.setAttribute('role','status');
    const info=ref(el('div','ne-decision'),'md-notice');
    const summary=ref(el('div','ne-stats'),'md-summary');
    const explain=el('details','ne-method');
    explain.append(el('summary','',tr('这些指标如何使用？','How do I interpret the numbers?')),
        tip(tr('先查看温度、压力、能量等不同物理量。升温和相变区间应分开分析，单条曲线平稳不能证明整个体系平衡。',
            'Cross-check temperature, pressure and energy. Separate ramps and transitions. One stationary series cannot establish equilibrium.')),
        tip(tr('起止序号从 1 开始，按图中采样顺序计。窗口和分块按连续有效点计，留空默认约 √N。遇到缺值或断点重新开始，滑动平均只画完整的后向窗口。至少两个完整块才计算标准误。均值和漂移使用全部有效点。',
            'Sample numbers start at 1. Windows and blocks count consecutive valid records and default to about √N. Both restart at gaps. Rolling means need complete trailing windows. SEM requires two complete blocks. Mean and drift use all finite samples.')),
        tip(tr('自相关取正值初段积分。g = 1 + 2Σρ，τ = gΔt/2，有效样本数为 N/g。分块太短会低估误差，请改变块长观察标准误是否稳定。',
            'Integrate the initial positive autocorrelation. g = 1 + 2Σρ, τ = gΔt/2 and effective samples = N/g. Short blocks can underestimate uncertainty. Check SEM across multiple block lengths.')),
        tip(tr('候选区间以保留更多有效独立样本为目标，在等间隔连续数据中检查多个后缀。至少保留 32 点、原区间四分之一和 12 个有效样本，并筛查线性漂移和前后半段均值差。此建议仅用于初筛。',
            'The search compares regularly spaced tails and favors a high effective count. Retain at least 32 observations, one quarter of the interval and 12 effective samples. A drift and split-mean screen filters the candidates. Review each suggestion.')));
    const go=btn(tr('计算','Calculate'),'md-run',compute,'primary');
    const cancel=btn(tr('取消计算','Cancel'),'md-cancel',()=>job?.abort());
    const reset=btn(tr('全区间','Full range'),'md-reset',()=>{first.value=1;last.value=n;compute();});
    const adopt=btn(tr('使用候选区间','Use candidate'),'md-use',()=>{
        const c=result?.candidate;
        if(!c)return;
        first.value=c.start+1;last.value=c.stop+1;compute();
    });
    const focus=btn(tr('定位起点','Go to start'),'md-locate',()=>{
        if(!locate || !result)return;
        const sample=result.start;
        panel.close();locate(frameAt?frameAt(sample):sample);
    });
    const dat=btn(tr('导出 DAT','Export DAT'),'md-dat',async()=>{
        if(!result)return;
        const saved=result;
        try{
            dat.disabled=true;
            const key=view.value;
            const suffix=series.fileSuffix?'-'+series.fileSuffix:'';
            const reply=await save('md-'+key+suffix,statisticsDat({series,result,axis,view:key,source}));
            if(result===saved&&!signal.aborted)setNote(status,fileSaveMessage(reply,tr,{cancelled:tr('已取消保存。','Save cancelled.')}));
        }catch(e){if(result===saved&&!signal.aborted&&e.name!=='AbortError')setNote(status,text(e.message),true);}
        finally{if(result===saved)dat.disabled=!result;}
    });
    const studio=btn(tr('科研绘图','Plot studio'),'md-plot',()=>{
        if(result)showFigureStudio(doc,{title:[series.plotTitle,series.label].filter(Boolean).join(' · '),kind:'md-statistics',
            curves:curves.map(c=>({...c,xUnit:axis.unit,unit:view.value==='acf'?'':series.unit})),xLabel:xName(),yLabel:yName()},saveChart,panel);
    });
    function xName(){return view.value==='acf'?tr('滞后','Lag')+' ('+axis.unit+')':axisTitle(axis,tr);}
    function yName(){return view.value==='acf'?tr('自相关','Autocorrelation'):unitName(series);}
    const legend=el('div','ne-legend'),coords=el('div','ne-tooltip'),sheet=el('section','ne-sheet');
    const form=el('section','ne-study-form'),controls=el('div','ne-study-grid');
    const config=el('div','ne-study-settings');
    controls.append(field(tr('起始采样序号','First sample'),first),field(tr('结束采样序号','Last sample'),last),
        field(tr('滑动窗口','Rolling window'),windowSize),field(tr('每块点数','Block size'),block));
    const range=tip('');range.dataset.rs='md-range';
    if(sections){
        const pick=select('md-section',sections.options,sections.selected);
        pick.onchange=()=>{
            const next=sections.select(pick.value,channel.value);
            ({source,axis,read,frameAt,describe,notes,driven}=next);
            panel.querySelector('.rs-heading .rs-sub').textContent=source;
            setChannels(next.channels,next.initial);
            n=axis.x.length;
            for(const f of [first,last,windowSize,block])f.max=n;
            first.value=1;last.value=n;windowSize.value=block.value='';
            compute();
        };
        config.append(field(tr('动力学阶段','Dynamics stage'),pick));
    }
    config.append(field(tr('物理量','Quantity'),channel),controls,range);
    form.append(config,row(go,cancel,reset),status,info,row(adopt,focus),explain);
    sheet.append(row(view,legend),chart,coords,summary);
    main.append(sheet,form);
    actions.prepend(studio,dat);
    const keys={cumulative:tr('累计热量随历程变化，仅展示趋势和分块均值。','Cumulative heat depends on the path. Only trends and block means are shown.'),
        driven:tr('目标温度或压力在变化。仅显示趋势和分块均值，不估算平衡区间、相关时间或标准误。',
            'The target temperature or pressure changes. Only trends and block means are shown. No equilibrium window, correlation time or standard error.'),
        irregular:tr('有效点间隔不均，未估算相关时间和候选区间。','Irregular sample spacing. No correlation time or candidate.'),
        gap:tr('区间有缺失值或运行断点，请缩小范围后复查。','Missing samples or a run boundary interrupt this range. Choose a shorter range.'),
        short:tr('有效点不足 32 个，仅报告可计算的统计量。','Fewer than 32 valid samples. Only available statistics are shown.'),
        constant:tr('数值恒定，无法从此量估计自相关或判断平衡。','This constant series cannot diagnose equilibration.'),
        unresolved:tr('正自相关尚未充分衰减，请增加采样长度。','Autocorrelation has not sufficiently decayed. Collect a longer series.'),
        unstable:tr('未找到符合条件的候选区间。请检查漂移、自相关和有效样本数。','No qualifying window. Check drift, autocorrelation and effective sample count.')};
    let job,result,series,curves,geometry;
    function clear(){
        result=geometry=curves=undefined;
        info.hidden=adopt.hidden=focus.hidden=chart.hidden=summary.hidden=true;
        studio.disabled=dat.disabled=true;legend.replaceChildren();coords.textContent='';
    }
    function repaint(){
        if(!curves || signal.aborted)return;
        paintCanvas(chart,(ctx,w,h,ink)=>{
            const x=curves[0].x,[lo,hi]=plotBounds(curves.map(c=>c.y));
            const ticks=w<440?2:4,ys=samplesBetween(lo,hi,ticks);
            const labels=ys.map((v,i)=>axisValue(ys,i,8));
            const needed=10+Math.max(...labels.map(s=>ctx.measureText(s).width));
            const L=Math.min(w*.4,Math.max(w<420?64:86,needed)),R=w-14,T=25,B=h-33;
            const span=x.at(-1)-x[0];
            const px=v=>span?L+(R-L)*((v-x[0])/span):(L+R)/2;
            const py=v=>B-(v-lo)*(B-T)/(hi-lo);
            geometry={left:L,right:R,x};
            ctx.fillStyle=ink;ctx.textAlign='left';ctx.fillText(yName(),6,10,w-12);
            if(result.candidate && view.value==='raw'){
                const x0=px(axis.x[result.candidate.start]);
                ctx.fillStyle='rgba(26,168,127,.11)';ctx.fillRect(x0,T,px(axis.x[result.candidate.stop])-x0,B-T);
            }
            for(let k=0;k<ys.length;k++){
                const y=ys[k];
                ctx.fillStyle=ink;ctx.globalAlpha=.14;
                ctx.fillRect(L,Math.round(py(y)),R-L,1);
                ctx.globalAlpha=1;ctx.textAlign='right';ctx.fillText(labels[k],L-6,py(y),Math.max(1,L-9));
            }
            for(const tick of timeTicks(ctx,x[0],x.at(-1),ticks,px)){
                const p=px(tick.value);
                ctx.globalAlpha=.14;ctx.fillRect(Math.round(p),T,1,B-T);
                ctx.globalAlpha=1;ctx.textAlign=tick.align;
                ctx.fillText(tick.label,p,B+11,Math.max(1,(R-L)*.48));
            }
            ctx.textAlign='center';ctx.fillText(xName(),(L+R)/2,h-6,w-10);
            for(const c of curves)strokeSeries(ctx,x,c.y,c.gaps,px,py,c.color,1.65,c.dash?[6,4]:[]);
        });
    }
    function showPlot(){
        if(!result)return;
        curves=plotData(result,series,axis,view.value,tr);
        legend.replaceChildren(...curves.map(c=>{
            const key=el('span','ne-key'),dot=el('i');dot.style.background=c.color;key.append(dot,c.label);return key;
        }));
        coords.textContent=tr('移动鼠标查看数值','Hover over the plot to read values');
        repaint();
    }
    chart.onpointermove=e=>{
        if(!geometry)return;
        const {left,right,x}=geometry;
        const k=atPosition(x,x[0]+(x.at(-1)-x[0])*(e.offsetX-left)/(right-left));
        coords.textContent=[xName()+' '+axisValue(x,k,6),...curves.map(c=>c.label+' '+axisValue(c.y,k,9))].join('  ·  ');
    };
    function report(){
        const s=result,c=s.candidate;
        info.hidden=chart.hidden=summary.hidden=false;
        focus.hidden=!locate;adopt.hidden=!c || c.start===s.start && c.stop===s.stop;
        studio.disabled=!saveChart;dat.disabled=!save;
        const labels=[
            [tr('有效 / 缺失','Valid / missing'),s.n+' / '+s.missing],
            [tr('均值','Mean'),fmt(s.avg,8)],[tr('样本标准差','Sample SD'),fmt(s.sd,6)],
            [tr('漂移斜率','Slope')+' / '+axis.unit,fmt(s.trend.slope,5)],
            [tr('分块标准误','Block SEM'),fmt(s.sem,5)],[tr('有效样本数','Effective N'),fmt(s.effective,5)],
            ['τ · '+axis.unit,fmt(s.tau,5)],[tr('窗口 / 块长','Window / block'),s.width+' / '+s.length]];
        summary.replaceChildren(...labels.map(([a,b])=>{const item=el('div');item.append(el('span','',a),el('strong','',b));return item;}));
        info.replaceChildren(el('strong','',c?tr('候选统计区间','Candidate window'):driven?tr('变温或变压','Changing setpoint'):tr('需要核实','Review required')));
        info.classList.toggle('is-candidate',!!c);
        const reason=s.reason==='cumulative'&&series.trendNote?series.trendNote:keys[s.reason];
        info.append(el('p','',c?describe(c.start)+' → '+describe(c.stop)+' · '+tr('有效样本约 ','Effective N ≈ ')+fmt(c.effective,5):reason));
        info.append(tip(tr('完整块 ','Full blocks ')+s.blocks.length+tr('，余下点数 ','. Remaining samples ')+s.remainder+
            (s.g && s.length<s.g?tr('。块长较短，标准误可能偏小。','. Short blocks may underestimate SEM.'):'')+
            (c?tr('。请用其他物理量复核。','. Verify against other quantities.'):'') ));
        const paired=companionCount(series,s);
        if(paired)info.append(tip(tr('已核对的 OSZICAR 补值 ','Verified OSZICAR samples ')+paired+' / '+s.n));
        if(series.note)info.append(tip(series.note));
        if(notes.length)info.append(tip(notes.join(' · ')));
        const blocks=view.querySelector('[value=blocks]');
        blocks.disabled=!s.blocks.length;
        if(blocks.disabled && view.value==='blocks')view.value='raw';
        if(s.interruptions)info.append(tip(tr('窗口和分块在缺口处重新起算，缺口数 ','Windows and blocks restart at gaps. Gaps ')+s.interruptions));
        const acf=view.querySelector('[value=acf]');
        acf.disabled=!s.acf || !!s.constant;
        if(acf.disabled && view.value==='acf')view.value='raw';
        showPlot();
    }
    function rangeText(){
        const lo=first.valueAsNumber-1,hi=last.valueAsNumber-1;
        range.textContent=[lo,hi].every(i=>Number.isInteger(i) && i>=0 && i<n)?describe(lo)+' → '+describe(hi):'';
    }
    async function compute(){
        if(signal.aborted || job)return;
        clear();rangeText();
        const task=job=new AbortController();
        config.inert=reset.disabled=go.disabled=true;cancel.hidden=false;
        setNote(status,tr('计算统计量…','Computing diagnostics…'));
        try{
            const width=x=>x.validity.badInput?NaN:x.value===''?0:x.valueAsNumber>0?x.valueAsNumber:NaN;
            series=read(channel.value);
            const stats=await runStatistics(task.signal,{x:axis.x,y:series.y,gaps:series.gaps},
                {start:first.valueAsNumber-1,stop:last.valueAsNumber-1,window:width(windowSize),block:width(block),driven,cumulative:series.cumulative},
                p=>setNote(status,tr('检查候选区间 ','Testing candidate windows ')+Math.round(100*p)+'%'));
            task.signal.throwIfAborted();result=stats;setNote(status,'');report();
        }catch(e){setNote(status,task.signal.aborted?tr('已取消。','Cancelled.'):text(e.message),!task.signal.aborted);}
        finally{job=undefined;config.inert=go.disabled=reset.disabled=false;cancel.hidden=true;}
    }
    for(const f of [first,last,windowSize,block])f.oninput=()=>{clear();rangeText();setNote(status,'');};
    channel.onchange=compute;view.onchange=showPlot;
    controls.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();compute();}});
    const watch=new win.ResizeObserver(repaint);watch.observe(chart);
    owner?.addEventListener('abort',()=>panel.close(),{once:true,signal});
    signal.addEventListener('abort',()=>{job?.abort();watch.disconnect();},{once:true});
    panel.showModal();compute();
    return panel;
}
