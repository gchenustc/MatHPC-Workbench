import {indexInterval,intervalStart,intervalStats,intervalDat,previousTurnSample} from './plot-interval.mjs';
import {figureSaveReceipt} from './analysis-figure.mjs';
import {publicationSvg} from './publication-plot.mjs';
import {caption} from './plot-column-controls.mjs';
import {peakControls,peakHelp} from './plot-peak-controls.mjs';
import {areaControls,areaHelp} from './plot-area-controls.mjs';

const number=v=>Number.isFinite(v)?String(Number(v.toPrecision(7))):'—';
function range(lo,hi){
    const a=number(lo),b=number(hi);
    if(lo===hi)return a;
    return (a===b?lo:a)+' – '+(a===b?hi:b);
}
const units=value=>value?' ('+value+')':'';

// Keep extrema in acquisition order. Only join samples within a single run.
// Selected measured extrema and brackets survive display thinning. Stats
// and numeric exports always use the full data.
export function intervalPreview(stats,residual=false,keep=[],valueAt,relativeAt){
    const {index:{curve,spans},start,end,n,fit}=stats;
    // A signed-area bucket keeps at most four raw extrema and two
    // baseline-relative extrema with their neighbours. Bound both previews.
    const x=[],y=[],size=n<=4096?1:Math.ceil(n/(relativeAt?409:1024));
    let count=0,lowX,highX,lowY,highY,minY,maxY,below,above,lo,hi;
    const extra=[];
    // Preserve the ends of every constant-offset stretch when they fit.
    // Count actual vertices, so a long plateau cannot displace short peaks.
    let corners=size>1&&relativeAt&&end-start===2?[]:null,previous;
    function emit(){
        const indices=new Set([lowX,highX,lowY,highY,...extra]);
        if(relativeAt&&size>1){
            const start=Math.min(lowX,highX),end=Math.max(lowX,highX);
            for(const i of [below,above]){
                if(i==null)continue;
                if(i>start)indices.add(i-1);
                indices.add(i);
                if(i<end)indices.add(i+1);
            }
        }
        for(const i of [...indices].sort((a,b)=>a-b)){
            x.push(curve.x[i]);y.push(value(i));
        }
        count=0;extra.length=0;
    }
    function value(i){return valueAt?valueAt(i):residual?fit.residualAt(i):curve.y[i];}
    for(let j=start;j<end;j+=2){
        for(let i=intervalStart(stats,j);i<spans[j+1];i++){
            const v=value(i);
            if(!Number.isFinite(v))throw Error('intervalPreview');
            if(!count){lowX=highX=lowY=highY=i;minY=maxY=v;}
            else{
                if(curve.x[i]<curve.x[lowX])lowX=i;
                if(curve.x[i]>curve.x[highX])highX=i;
                if(v<minY){minY=v;lowY=i;}
                if(v>maxY){maxY=v;highY=i;}
            }
            if(size>1&&relativeAt){
                if(!count){lo=hi=0;below=above=undefined;}
                const delta=relativeAt(i);
                if(!Number.isFinite(delta))throw Error('intervalPreview');
                if(corners){
                    if(previous!==undefined&&delta!==previous){
                        if(corners.at(-1)!==i-1)corners.push(i-1);
                        corners.push(i);
                        if(corners.length>4096)corners=null;
                    }
                    previous=delta;
                }
                if(delta<lo){lo=delta;below=i;}
                if(delta>hi){hi=delta;above=i;}
            }
            if(size>1&&keep.length&&keep.includes(i))extra.push(i);
            if(++count===size)emit();
        }
    }
    if(count)emit();
    if(corners?.length){
        const a=intervalStart(stats,start),b=spans[start+1]-1;
        const rows=new Set([a,b,...corners,...keep.filter(i=>Number.isInteger(i)&&i>=a&&i<=b)]);
        if(rows.size<=4096){
            x.length=y.length=0;
            for(const i of [...rows].sort((a,b)=>a-b)){
                x.push(curve.x[i]);y.push(value(i));
            }
        }
    }
    return {x,y,thinned:x.length<n};
}

export function showPlotInterval(ui,parent,data,lo,hi,save,parentSignal,zoomX){
    const {el,ref,btn,row,select,input,field,tr}=ui;
    const choices=data.curves.filter(c=>c.visible!==false);
    if(!choices.length)return;
    const {panel,actions,main,signal}=ui.dialog('rs-interval',tr('区间统计','Interval stats'),{
        label:tr('计算说明','Method'),
        summary:tr('按原始坐标统计，包含两端。','Original coordinates, both endpoints included.'),
        sections:[
            {label:tr('采样点','Samples'),text:tr('仅取所选曲线在 X 区间内的有限数值对。未插值或加权。忽略主图裁剪、轴方向、对数显示和误差棒。标准差用 n − 1 作分母。','Only finite pairs from the selected series in the X interval. No interpolation or weighting. Axis limits, direction, log display and error bars do not affect the data. Sample SD uses n − 1.')},
            {label:tr('如何分段','Runs'),text:tr('断点、缺值、离开区间、X 重复或折返时分段。折返点默认归前一段。连续回扫时可在图下勾选计入该点，统计、拟合、峰宽与积分都使用它。切段后恢复默认，汇总始终只计一次。','Gaps, missing values, leaving the interval, repeated X and reversals start new runs. A turn belongs to the earlier run by default. On a continuous return, include it below the plot for statistics, fits, peak width and area. Switching runs resets this choice. All runs counts each sample once.')},
            {label:tr('线性趋势','Linear trend'),text:tr('至少 3 个连续点才做普通最小二乘拟合。斜率单位为 Y 单位除以 X 单位。残差为观测值减拟合值。常数序列的 R² 无定义。','Ordinary least squares needs at least three points in one run here. Slope units are Y per X. Residuals are measured minus fitted. R² is undefined for a constant series.')},
            {label:tr('拟合误差','Fit errors'),text:tr('残差先在中心化坐标中计算，避免大基数吞掉小差值。均方根误差用 n 作分母，残差标准差用 n − 2，二者均用 Y 的单位。斜率标准误假定误差独立且方差相同，相关轨迹可能低估不确定度。','Residuals use centered coordinates before the fitted values are rounded. RMSE uses n and residual SD uses n − 2. Both use Y units. Slope SE assumes independent errors with equal variance. It can understate uncertainty for correlated trajectories.')},
            {label:tr('最大绝对残差','Largest absolute residual'),text:tr('在残差图下按绝对值定位采样点，显示原 X、Y 和带符号的残差。舍入精度内并列的点可按采样顺序切换。标记随 SVG 和 DAT 导出，点仍参与拟合。','Find the largest magnitude on the residual plot and read the original X, Y and signed residual. Cycle through ties within rounding precision in sample order. SVG and DAT include the selection. The point stays in the fit.')},
            ...peakHelp(tr),
            areaHelp(tr),
            {label:tr('导出 DAT','Export DAT'),text:tr('导出当前曲线、范围与分析的原始点和结果。样本序号和段号从 1 起。趋势页附可用的拟合值和残差。','Export original samples and results for this analysis, series and scope. Sample and run numbers start at 1. The trend view includes fitted values and residuals when available.')}
        ]
    },parent);
    const selector=select('interval-series',choices.map((c,i)=>[i,(i+1)+' · '+caption(c.label||'Y',c.unit)]),0);
    const side=ref(el('strong','rs-interval-side'),'interval-side');
    const limits=ref(el('span','rs-interval-limits'),'interval-limits');
    const pick=field(tr('曲线','Series'),selector);
    const scope=btn('','interval-scope',()=>switchRun(stats.run?0:1),'plain');
    const prev=btn('‹','interval-prev',()=>switchRun(stats.run-1),'plain');
    const next=btn('›','interval-next',()=>switchRun(stats.run+1),'plain');
    prev.setAttribute('aria-label',tr('上一段','Previous run'));next.setAttribute('aria-label',tr('下一段','Next run'));
    const run=input('number','interval-run',{min:1,step:1});
    run.setAttribute('aria-label',tr('段号','Run number'));
    const total=el('span','rs-sub');
    const pages=row(prev,run,total,next);
    const bar=row(pick,side,limits,scope,pages);
    bar.classList.add('rs-interval-bar');
    const metrics=el('div','rs-interval-metrics');
    const cells={};
    for(const [key,title] of Object.entries({n:tr('采样点','Samples'),mean:tr('平均值','Mean'),
        min:tr('最小值','Minimum'),max:tr('最大值','Maximum'),sd:tr('样本标准差','Sample SD'),runs:tr('段数','Runs')})){
        const cell=el('div');
        cells[key]=ref(el('strong'),'interval-'+key);
        cell.append(el('span','rs-sub',title),cells[key]);metrics.append(cell);
    }
    const image=ref(el('img'),'interval-chart'),message=ref(el('p','rs-note'),'interval-message');
    const sheet=el('div','rs-plot-sheet');sheet.append(image,message);
    const mode=btn(tr('查看残差','View residuals'),'interval-residual',()=>{
        residual=!residual;marked=null;redraw();
    },'plain');
    let marked=null,ordinal=0;
    const locate=btn(tr('最大 |残差|','Max |residual|'),'interval-locate',()=>{
        marked=marked==null?stats.fit.maxResidual?.index??null:null;
        ordinal=1;redraw();
    },'plain');
    locate.title=tr('按绝对值定位偏差最大的采样点，标记随图和 DAT 导出。','Mark the largest deviation on the plot and in DAT.');
    const cycle=btn('','interval-tie',()=>{
        const peak=stats.fit.maxResidual;
        marked=peak.next(marked);ordinal=ordinal%peak.count+1;redraw();
    },'plain');
    cycle.title=tr('按采样顺序查看下一个并列点','Next tied sample in acquisition order');
    const details=ref(el('div','rs-residual-readout'),'interval-point');
    const point=ref(el('div','rs-row'),'interval-values');
    point.setAttribute('role','status');
    details.append(point,cycle);
    const note=ref(el('span','rs-sub'),'interval-sampling');
    const share=input('checkbox','interval-share-turn');
    const turnChoice=field('',share);
    share.onchange=()=>switchRun(stats.run,false,share.checked);
    const chart=el('div','rs-interval-chart');chart.append(sheet,row(turnChoice,note,row(locate,mode)),details);
    const title=el('strong','',tr('线性趋势','Linear trend'));
    const fit=ref(el('div','rs-interval-fit'),'interval-fit');
    const formula=ref(el('div','rs-sub'),'interval-formula');
    const errorDetails=ref(el('details','rs-fit-errors'),'interval-errors');
    const errorRows=el('div','rs-interval-fit');
    const assumptions=el('div','rs-sub',tr('斜率标准误假定误差独立、方差相同。','Slope SE assumes independent errors with equal variance.'));
    errorDetails.append(ref(el('summary','',tr('拟合误差','Fit errors')),'interval-errors-toggle'),errorRows,assumptions);
    errorDetails.ontoggle=renderErrors;
    const hint=ref(el('div','rd-caution'),'interval-reason');
    const observed=ref(el('div','rs-sub'),'interval-observed');
    const summary=el('div','rs-card rs-interval-summary');
    summary.append(metrics,observed,title,fit,formula,hint,errorDetails);
    const layout=el('div','rs-interval-layout');layout.append(chart,summary);
    const status=ref(el('p','rs-note'),'interval-status');status.setAttribute('role','status');status.hidden=true;
    const write=btn(tr('导出 DAT','Export DAT'),'interval-save',()=>exportView(false),'primary');
    const vector=btn(tr('保存 SVG','Save SVG'),'interval-svg',()=>exportView(true),'plain');
    const zoom=zoomX&&btn(tr('主图放大此区间','Zoom main plot'),'interval-zoom',()=>{
        if(busy||signal.aborted)return;
        const error=zoomX({lo,hi});
        if(!error){panel.close();return;}
        status.textContent=error;status.hidden=false;
    },'plain');
    if(zoom)zoom.title=tr('在主图中查看整个所选 X 区间，保留两侧 Y 轴与区间底色。',
        'Show the full selected X interval on the main plot. Both Y axes and the band stay unchanged.');
    let index,stats,residual=false,url,busy=false,revision=0,tool=null,graphic;
    const tabs=row();tabs.classList.add('rs-interval-modes');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label',tr('分析方式','Analysis'));
    const options=row(tabs);options.classList.add('rs-interval-options');
    const method=select('measure-baseline',[['zero',tr('零线','Zero')],['fixed',tr('固定值','Fixed Y')],['ends',tr('首末点连线','Join endpoints')]],'zero');
    const fixed=input('number','measure-value',{step:'any',required:true,value:'0'});
    const entry=field('Y',fixed);
    const baselineBar=row(field(tr('基线','Baseline'),method),entry);
    baselineBar.classList.add('rs-measure-controls');
    const baseline={
        read:()=>({baseline:method.value,value:fixed.valueAsNumber}),
        label:()=>tr('基线','Baseline')+' '+method.selectedOptions[0].text+(method.value==='fixed'?' '+fixed.value:'')
    };
    function refreshBaseline(){
        entry.hidden=method.value!=='fixed';
        fixed.setAttribute('aria-invalid',String(!entry.hidden&&!Number.isFinite(fixed.valueAsNumber)));
        if(tool)tool.refresh(stats);
    }
    method.onchange=fixed.oninput=refreshBaseline;
    const extra=row();extra.classList.add('rs-measure-tools');options.append(extra);
    const tools=new Map();
    function register(id,label,analysis){
        const button=btn(label,'interval-'+id,()=>choose(analysis),'plain');
        tabs.append(button);tools.set(button,analysis);
        if(analysis){layout.append(analysis.summary);extra.append(analysis.controls);}
    }
    function choose(active){
        tool=active;
        for(const [b,item] of tools){
            b.setAttribute('aria-pressed',String(item===active));
            if(item)item.summary.hidden=item.controls.hidden=item!==active;
        }
        summary.hidden=!!active;
        extra.hidden=!active;
        if(!stats)return;
        if(tool)refreshBaseline();
        else redraw();
    }
    function canSave(){return save&&stats.n&&(!tool||tool.ready);}
    function buttons(){
        if(zoom)zoom.disabled=busy;
        write.disabled=busy||!canSave();
        vector.disabled=write.disabled||!graphic;
    }
    function redraw(){
        revision++;status.hidden=true;
        paint();
        buttons();
    }
    register('stats',tr('统计与趋势','Statistics & trend'),null);
    register('peak',tr('峰位与半高宽','Peak position & FWHM'),peakControls(ui,redraw,{number,range},baseline));
    register('area',tr('区间积分','Integrate'),areaControls(ui,redraw,{number,range},baseline));
    extra.append(baselineBar);
    actions.prepend(vector,write);if(zoom)actions.prepend(zoom);
    main.append(bar,options,layout,status);
    choose(null);
    function clearImage(){
        graphic=null;
        if(url){URL.revokeObjectURL(url);url=null;}
        image.onclick=null;image.style.cursor='';image.removeAttribute('title');
        image.removeAttribute('src');image.hidden=true;
    }
    function paint(){
        clearImage();
        const {n,fit,index:{curve},xmin,xmax}=stats;
        const errors=!tool&&residual;
        const peak=errors&&fit?.maxResidual;
        const highlight=peak&&peak.has(marked);
        locate.hidden=!peak;
        locate.setAttribute('aria-pressed',String(!!highlight));
        details.hidden=!highlight;
        point.replaceChildren();
        mode.hidden=!!tool||!fit;
        mode.textContent=residual?tr('查看拟合','View fit'):tr('查看残差','View residuals');
        mode.setAttribute('aria-pressed',String(residual));
        message.hidden=false;note.textContent='';
        if(!n){
            message.textContent=tr('区间内没有有效采样点，请调整 X 上下限。','No finite samples here. Adjust the X bounds.');return;
        }
        try{
            const overlay=tool?.graph();
            const {x,y,thinned}=intervalPreview(stats,errors,highlight?[marked]:overlay?.keep,overlay?.valueAt,overlay?.relativeAt);
            const label=overlay?.label||(errors?tr('残差','Residual'):tr('采样点','Samples'));
            const connected=!!tool&&stats.end-stats.start===2&&n>1;
            const curves=[{x,y,label,lineStyle:connected?'solid':'none',markers:n<=200,pointSize:n>200?5:10,pointFill:'series',color:'#126da3'}];
            if(overlay)curves.push(...overlay.curves);
            if(!tool&&fit&&!errors)curves.push({x:[xmin,xmax],y:[fit.at(xmin),fit.at(xmax)],
                color:'#d74910',strokeWidth:3.5,label:tr('线性拟合','Linear fit')});
            if(errors)curves.push({x:[xmin,xmax],y:[0,0],label:tr('零线','Zero'),color:'#d74910',lineStyle:'dashed'});
            if(highlight){
                const value=fit.residualAt(marked);
                const sample=tr('样本 #','Sample #')+(marked+1);
                curves.push({x:[curve.x[marked]],y:[value],label:sample,lineStyle:'none',
                    markers:true,pointShape:'diamond',pointFill:'series',pointSize:24,strokeWidth:4,color:'#8539ac'});
                const signed=(value>0?'+':'')+number(value);
                const delta=el('strong','',tr('残差 ','Residual ')+signed+units(curve.unit));
                delta.title=String(value);
                point.append(el('strong','',sample),el('span','','X  '+curve.x[marked]+units(curve.xUnit)),
                    el('span','','Y  '+curve.y[marked]+units(curve.unit)),delta);
                cycle.hidden=peak.count<2;
                cycle.textContent=tr('并列 ','Tie ')+ordinal+'/'+peak.count+' ›';
            }
            const xTitle=curve.xLabel||data.xLabel||'X';
            const yTitle=overlay?.label||(errors?tr('残差','Residual'):curve.label||'Y');
            const width=1260,height=730;
            let graph;
            const description=overlay?.description||(!tool&&fit?(errors?tr('残差','Residuals'):
                tr('斜率 ','Slope ')+number(fit.slope)+'   ·   R² '+number(fit.r2)):'');
            const annotation=[description,'n = '+n,turnNotice(),thinned?tr('显示抽样极值','Extrema preview'):''].filter(Boolean).join('   ·   ');
            const svg=publicationSvg({curves,note:annotation,xLabel:caption(xTitle.length<44?xTitle:'X',curve.xUnit),
                yLabel:caption(yTitle.length<32?yTitle:'Y',overlay?.unit??curve.unit)},
                {width,height,size:26,legend:'top'},g=>graph=g,{areaBaseline:overlay?.areaBaseline});
            const blob=new Blob([svg],{type:'image/svg+xml;charset=utf-8'});
            url=URL.createObjectURL(blob);
            graphic={kind:'plot-'+(tool?.formatName||tool?.id||(errors?'residual':'trend')),format:'svg',text:svg,blob,width,height};
            image.alt=selector.selectedOptions[0].text+' · '+label;
            image.src=url;image.hidden=false;message.hidden=true;
            note.textContent=thinned?tr('仅预览抽取极值，统计和导出保留全部点。','Preview shows extrema. Statistics and DAT use all samples.'):
                tr('线性坐标 · 原始单位','Linear axes · Original units');
            if(overlay?.select){
                image.style.cursor='crosshair';
                image.title=tr('点击图内切换到 X 最近的峰或谷','Click to select the closest peak or valley along X');
                note.textContent=tr('点击图内切换峰或谷','Click the plot to switch peaks or valleys')+' · '+note.textContent;
                image.onclick=event=>{
                    const box=image.getBoundingClientRect();
                    const scale=Math.min(box.width/width,box.height/height);
                    const x=(event.clientX-box.left-box.width/2)/scale+width/2;
                    const y=(event.clientY-box.top-box.height/2)/scale+height/2;
                    if(x>=graph.left&&x<=graph.left+graph.w&&y>=graph.top&&y<=graph.top+graph.h)
                        overlay.select(x,graph.px);
                };
            }
        }catch{
            message.textContent=tr('当前数值跨度无法预览。统计仍可查看。','Cannot draw this range. Statistics are still available.');
        }
    }
    function turnNotice(){
        return stats.sharedTurn==null?'':tr('含折返点 #','Includes turn #')+(stats.sharedTurn+1);
    }
    function fitRow(parent,key,label,v,suffix='',undefinedHint){
        const val=ref(el('strong','',v==null?'—':number(v)+suffix),'interval-'+key);
        val.title=v==null?(undefinedHint||tr('超出数值范围','Out of numeric range')):String(v);
        parent.append(row(el('span','',label),val));
    }
    function slopeUnit({unit,xUnit}){
        return unit&&xUnit?' '+unit+' / '+xUnit:'';
    }
    function renderErrors(){
        errorRows.replaceChildren();
        if(!errorDetails.open||!stats?.fit)return;
        const {df,rmse,residualSD,slopeSE}=stats.fit.errors;
        const c=stats.index.curve,u=c.unit?' '+c.unit:'';
        fitRow(errorRows,'rmse',tr('均方根误差','RMSE'),rmse,u);
        fitRow(errorRows,'residual-sd',tr('残差标准差','Residual SD'),residualSD,u);
        fitRow(errorRows,'slope-se',tr('斜率标准误','Slope SE'),slopeSE,slopeUnit(c));
        fitRow(errorRows,'df',tr('残差自由度','Residual df'),df);
    }
    function switchRun(value,reset=false,shareTurn=false){
        if(!Number.isSafeInteger(value)||value<0||value>index.runs){run.value=stats.run;return;}
        stats=intervalStats(index,value,{shareTurn});
        const turn=previousTurnSample(index,value);
        turnChoice.hidden=turn===null;
        share.checked=stats.sharedTurn!==null;
        if(turn!==null){
            turnChoice.lastElementChild.textContent=tr('计入折返点 #','Include turn #')+(turn+1);
            turnChoice.title=tr('该点默认归前一段。勾选后也用于当前段，汇总不重复计数。',
                'This sample belongs to the previous run. Include it here too without duplicating it in the total.');
        }
        residual=false;marked=null;status.hidden=true;
        const {n,xmin,xmax,reason}=stats;
        scope.hidden=index.runs<=1;
        scope.textContent=value?tr('返回汇总','All runs'):tr('逐段查看','Inspect runs');
        pages.hidden=!value;
        run.max=index.runs;run.value=value||1;total.textContent='/ '+index.runs;
        prev.disabled=value<=1;next.disabled=value>=index.runs;
        for(const [key,cell] of Object.entries(cells)){
            const v=key==='runs'?(value?1:index.runs):stats[key];
            cell.textContent=number(v);cell.title=v==null?'':String(v);
        }
        observed.textContent=n?[tr('实际 X 范围   ','Sampled X   ')+range(xmin,xmax)+units(index.curve.xUnit),turnNotice()].filter(Boolean).join(' · '):'';
        observed.title=n?xmin+' – '+xmax:'';
        hint.hidden=!!stats.fit;formula.hidden=fit.hidden=errorDetails.hidden=!stats.fit;
        if(!stats.fit)errorDetails.open=false;
        renderErrors();
        fit.replaceChildren();formula.textContent='';hint.textContent='';
        if(stats.fit){
            const {slope,r2,intercept,origin}=stats.fit;
            const c=index.curve;
            fitRow(fit,'slope',tr('斜率','Slope'),slope,slopeUnit(c));
            fitRow(fit,'r2','R²',r2,'',tr('常数序列的 R² 无定义','R² is undefined for a constant series'));
            formula.textContent='Y ≈ '+number(intercept)+(slope<0?' − ':' + ')+number(Math.abs(slope))+
                ' × (X '+(origin<0?'+ ':'− ')+Math.abs(origin)+')';
        }else hint.textContent=({
            split:tr('检测到多段数据。选择「逐段查看」后分别拟合。','Multiple runs. Choose Inspect runs to fit each separately.'),
            short:tr('单段至少需要 3 个点。','A fit requires at least three points in one run.'),
            empty:tr('无可用数据。','No data.'),
            precision:tr('数值超出精度范围。','Fit exceeds numeric precision.')
        })[reason];
        if(reset)for(const item of tools.values())if(item&&item!==tool)item.reset?.();
        if(tool)tool.refresh(stats,reset);
        else redraw();
    }
    function changeSeries(){
        method.value='zero';fixed.value='0';entry.hidden=true;fixed.setAttribute('aria-invalid','false');
        const curve=choices[Number(selector.value)];
        side.textContent=curve.yAxis==='right'?tr('右轴','Right Y'):tr('左轴','Left Y');
        limits.textContent='X  '+range(lo,hi)+units(curve.xUnit);limits.title=lo+' – '+hi;
        index=indexInterval(curve,lo,hi);switchRun(0,true);
    }
    async function exportView(svg){
        const active=()=>panel.open&&panel.isConnected&&!signal.aborted;
        if(busy||!active()||!canSave()||(svg&&!graphic))return;
        const pending=revision;
        busy=true;buttons();status.hidden=true;
        try{
            let payload=graphic;
            if(!svg){
                const text=tool?tool.dat():intervalDat(stats,marked);
                payload={kind:'plot-interval',analysis:tool?.id||'stats',format:'dat',text,blob:new Blob([text],{type:'text/plain;charset=utf-8'})};
            }
            const reply=await save(payload);
            if(!active()||pending!==revision)return;
            const messages={
                cancelled:tr('已取消。','Cancelled.'),
                download:tr('已请求下载，请在浏览器中确认。','Download requested. Check your browser.'),
                saved:svg?tr('已保存区间图。','Interval figure saved.'):tr('已保存区间数据。','Interval data saved.'),
                requested:svg?tr('已提交区间图导出。','Interval figure export requested.'):tr('已提交区间数据导出。','Interval data export requested.')
            };
            status.textContent=messages[figureSaveReceipt(reply,tr)];
        }catch(e){
            if(!active()||pending!==revision)return;
            status.textContent=e?.message==='fileSize'?tr('超过 12 MiB，请缩小 X 范围或逐段导出。','Over 12 MiB. Narrow X or export one run.'):
                tr('导出失败，请检查保存位置。','Export failed. Check the destination.');
        }finally{
            busy=false;
            if(active()){buttons();if(pending===revision)status.hidden=false;}
        }
    }
    run.onchange=()=>{
        if(!run.validity.valid||!run.value||run.valueAsNumber===stats.run){run.value=stats.run||1;return;}
        switchRun(run.valueAsNumber);
    };
    selector.onchange=changeSeries;
    parentSignal?.addEventListener('abort',()=>panel.close(),{once:true,signal});
    signal.addEventListener('abort',clearImage,{once:true});
    changeSeries();panel.showModal();selector.focus();
    return panel;
}
