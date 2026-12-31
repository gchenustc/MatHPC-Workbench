import {areaProfile,areaUnit,areaDat} from './plot-area.mjs';

export function areaHelp(tr){
    return {label:tr('区间积分','Integration'),text:tr(
        '选择一个连续段，按实际 X 间距从小到大累加梯形面积。与测峰共用基线。曲线穿过基线时，用相邻点间的线性交点拆分正负面积。负面积带负号，净面积为两者之和，绝对面积为两者的绝对值之和。累计曲线只连实测节点的积分值。DAT 按原表行序输出，反向扫描的累计值从末行向首行累加。',
        'Integrate one run from low X to high X with trapezoids at the measured spacing. The baseline is shared with peak measurement. Linear crossings split positive and negative lobes. Net area adds the signed areas. Absolute area adds their magnitudes. The cumulative line joins values at the measured nodes. DAT preserves row order, so a descending scan accumulates from the last row to the first.')};
}
export function areaControls(ui,changed,{number,range},baseline){
    const {el,ref,row,select,field,tr}=ui;
    const view=select('area-view',[['area',tr('面积填色','Shaded area')],['cumulative',tr('累计曲线','Cumulative')]],'area');
    const controls=row(field(tr('显示','View'),view));controls.classList.add('rs-measure-controls');
    const summary=el('div','rs-card rs-interval-summary rs-area-summary');
    const metrics=el('div','rs-peak-readout');
    const limits=ref(el('div','rs-sub'),'area-limits');
    const direction=ref(el('div','rs-sub'),'area-direction');
    const warning=ref(el('div','rd-caution'),'area-warning');warning.setAttribute('role','status');
    const issues={
        split:tr('请先选「逐段查看」。不跨断点或扫描折返积分。','Choose Inspect runs. Integration stops at gaps and scan reversals.'),
        short:tr('至少需要两个 X 不同的连续点。','Choose two or more consecutive points with distinct X.'),
        empty:tr('区间内没有有效采样点。','No samples in this interval.'),
        precision:tr('数值超出精度，无法完整积分。','Numeric precision is insufficient for this integral.'),
        baseline:tr('请输入有限的基线值。','Enter a finite baseline value.')
    };
    const title=el('strong','',tr('积分范围','Integration range'));
    summary.append(metrics,title,limits,direction,warning);
    let result;
    function reset(){result=null;view.value='area';}
    function metric(key,label){
        const val=result[key],item=el('div','rs-area-'+key);
        const value=ref(el('strong','',number(val)),'area-'+key);
        value.title=val==null?tr('超出数值范围','Out of range'):String(val);
        item.append(el('span','rs-sub',label),value);metrics.append(item);
    }
    function refresh(stats,clear=false){
        if(clear)reset();
        result=areaProfile(stats,baseline.read());
        const {reason}=result;
        metrics.replaceChildren();warning.hidden=!reason;
        warning.textContent=issues[reason]||'';
        title.hidden=limits.hidden=metrics.hidden=direction.hidden=!!reason;
        limits.textContent=direction.textContent='';
        if(!reason){
            const {xmin,xmax,n,index:{curve}}=stats;
            const units=areaUnit(curve);
            metric('net',tr('净面积','Net area')+(units?' ('+units+')':''));
            metric('positive',tr('正面积','Positive'));
            metric('negative',tr('负面积','Negative'));
            metric('absolute',tr('绝对面积','Absolute area'));
            limits.textContent=range(xmin,xmax)+(curve.xUnit?' '+curve.xUnit:'')+' · '+n+tr(' 个实测点',' samples');
            const reverse=result.base.sample(0)>result.base.sample(n-1);
            direction.textContent=reverse?tr('从小到大积分。原表为降序，累计值从末行开始。','Integrated from low to high X. This descending table starts accumulating at the last row.'):
                tr('按 X 递增积分，只到首末实测点。','Low to high X, bounded by the sampled endpoints.');
            if(!units)direction.textContent+=tr(' 面积单位为 Y 单位 × X 单位。',' Area units are Y units × X units.');
        }
        changed();
    }
    function graph(){
        if(!result?.base)return {curves:[]};
        const {base:{stats,left,right,at},net,cumulative}=result;
        const {xmin,xmax,index:{curve}}=stats;
        const description=tr('净面积 ','Net area ')+number(net)+' '+areaUnit(curve)+'   ·   '+baseline.label();
        if(view.value==='cumulative')return {
            description,valueAt:cumulative,label:tr('累计积分','Cumulative area'),unit:areaUnit(curve),
            curves:[{x:[xmin,xmax],y:[0,0],lineStyle:'dashed',color:'#617790',label:tr('零线','Zero')}]
        };
        return {description,areaBaseline:at,relativeAt:result.base.corrected,curves:[{
            x:[xmin,xmax],y:[left,right],lineStyle:'dashed',label:tr('基线','Baseline'),color:'#5d6177',strokeWidth:4
        }]};
    }
    view.onchange=changed;
    return {id:'area',controls,summary,refresh,reset,graph,get ready(){return !!result?.base;},
        get formatName(){return view.value;},dat:()=>areaDat(result)};
}
