import {peakProfile,measurePeak,peakDat,nearestPeak} from './plot-peak.mjs';

export function peakHelp(tr){
    return [
        {label:tr('峰位与半高宽','Peak position & FWHM'),text:tr(
            '只在一个连续段内测量。按 X 从小到大编号，默认选择扣除基线后最高的峰或最深的谷。等高时先选 X 较小的一个。平顶给出实测范围。未平滑、拟合或分峰。',
            'Measure one continuous run at a time. Peaks are numbered by increasing X. The tallest peak or deepest valley after baseline correction is selected first. Ties start at the lowest X. Flat tops show the sampled range. No smoothing, fitting or deconvolution.')},
        {label:tr('基线与交点','Baseline and crossings'),text:tr(
            '基线可为零、固定 Y 或首末实测点连线。半高线随基线变化，谷底按深度计算。左右交点按原始 X 查找，落在两个采样点之间时线性插值。半高宽等于右交点 X 减左交点 X。交点不唯一、重叠或越界时不报宽度。DAT 把交点和样本编号写入注释，不新增采样点。',
            'Choose zero, a fixed Y, or the line between the first and last measured samples. The half-height level follows this baseline. Valleys use depth. FWHM is right X minus left X, with linear interpolation between adjacent samples only. Ambiguous, overlapping or missing crossings leave width blank. DAT comments record crossings and sample numbers without adding data rows.')}
    ];
}

export function peakControls(ui,changed,{number,range},baseline){
    const {el,ref,btn,row,select,input,field,tr}=ui;
    const polarity=select('peak-polarity',[['peak',tr('正峰','Peak')],['valley',tr('负峰（谷）','Valley')]],'peak');
    const controls=row(field(tr('方向','Feature'),polarity));
    controls.classList.add('rs-measure-controls');
    const summary=el('div','rs-card rs-interval-summary rs-peak-summary');
    const prev=btn('‹','peak-prev',()=>pick(current.pick-1),'plain');
    const next=btn('›','peak-next',()=>pick(current.pick+1),'plain');
    prev.setAttribute('aria-label',tr('上一个峰或谷','Previous feature'));
    next.setAttribute('aria-label',tr('下一个峰或谷','Next feature'));
    const index=input('number','peak-index',{step:1,min:1});
    const total=el('span','rs-sub');
    const name=el('strong');
    const page=row(name,row(prev,index,total,next));page.classList.add('rs-peak-page');
    const readout=el('div','rs-peak-readout');
    const notice=ref(el('div','rd-caution'),'peak-warning');notice.setAttribute('role','status');
    const sampleNote=ref(el('div','rs-sub'),'peak-samples');
    summary.append(page,readout,notice,sampleNote);
    const issues={
        short:tr('至少需要 3 个连续采样点。','At least three consecutive samples are needed.'),
        split:tr('区间中有多段数据。请先选「逐段查看」。','Choose Inspect runs to measure a single run.'),
        empty:tr('区间内没有有效采样点。','No finite samples in this interval.'),
        none:tr('没有找到符合方向的内部极值。请检查基线、方向或 X 范围。','No interior feature found. Check the baseline, direction or X range.'),
        baseline:tr('请输入有限的基线值。','Enter a finite baseline value.'),
        precision:tr('超出数值精度。','Beyond numeric precision.'),
        overlap:tr('峰重叠或肩部回升','Overlap or shoulder'),
        shelf:tr('半高处有平台','Flat at half height'),
        missing:tr('未到半高','Outside sampled range')
    };
    let stats,profile,current,anchor;
    function reset(){
        stats=profile=current=null;
        anchor=undefined;
        polarity.value='peak';
    }
    function refresh(s,clear=false){
        if(clear)reset();
        if(s!==stats)anchor=undefined;
        stats=s;
        profile=peakProfile(stats,{...baseline.read(),polarity:polarity.value});
        const candidate=nearestPeak(profile,anchor);
        if(candidate!=null){
            const {peaks,base:{sample}}=profile;
            const x=stats.index.curve.x;
            if(x[sample(peaks[2*candidate])]<=anchor&&anchor<=x[sample(peaks[2*candidate+1])]){
                pick(candidate);return;
            }
        }
        pick(profile.preferred);
    }
    function metric(key,title,v,unit,tip,method){
        const label=el('span','rs-sub',title);
        const content=ref(el('strong','',v+(unit?' '+unit:'')),'peak-'+key);
        if(tip)content.title=tip;
        const item=el('div','rs-peak-'+key);
        item.append(label,content);
        if(method)item.append(ref(el('span','rs-sub',method),'peak-'+key+'-method'));
        readout.append(item);
    }
    function pick(i){
        current=measurePeak(profile,i);
        const {reason,x1,x2,first,last,width,height,left,right}=current;
        const valley=polarity.value==='valley';
        const {xUnit,unit}=stats.index.curve;
        readout.replaceChildren();
        readout.hidden=page.hidden=!!reason;
        sampleNote.textContent='';
        notice.textContent='';notice.hidden=true;
        if(reason){
            notice.textContent=issues[reason];notice.hidden=false;changed();return;
        }
        anchor=x1;
        name.textContent=valley?tr('谷编号','Valley'):tr('峰编号','Peak');
        index.setAttribute('aria-label',name.textContent);
        index.max=profile.count;index.value=i+1;total.textContent='/ '+profile.count;
        prev.disabled=i<1;next.disabled=i+1>=profile.count;
        metric('width',tr('半高宽','FWHM'),number(width),width!=null?xUnit:'',width!=null?String(width):'');
        metric('position',valley?tr('谷底 X','Valley X'):tr('峰位 X','Peak X'),range(x1,x2),xUnit,x1===x2?String(x1):x1+' – '+x2);
        metric('height',valley?tr('谷深','Depth'):tr('峰高','Height'),number(height),unit,String(height));
        for(const [key,label,c] of [['left',tr('左交点','Left X'),left],['right',tr('右交点','Right X'),right]]){
            const how=c.reason?issues[c.reason]:c.method==='sample'?tr('实测点','Measured'):tr('线性插值','Interpolated');
            const tip=c.i?String(c.x)+' · #'+c.i+(c.j?' ↔ #'+c.j:''):'';
            metric(key,label,number(c.x),c.i?xUnit:'',tip,how);
        }
        const messages=[];
        if(width==null)messages.push(tr('两侧交点未能唯一确定，暂不报告宽度。','Width needs two unambiguous crossings.'));
        if(profile.ties>1&&height===profile.best)messages.push(tr('有同高极值，可切换编号。','Tied extrema. Use the arrows to compare.'));
        notice.textContent=messages.join(' ');notice.hidden=!messages.length;
        sampleNote.textContent=(first===last?tr('样本','Sample')+' #'+(first+1):
            tr('平台范围','Plateau')+' #'+(first+1)+' – #'+(last+1))+' · '+stats.n+tr(' 个采样点',' samples');
        changed();
    }
    function graph(){
        if(!current?.profile)return {curves:[],keep:[]};
        const {first,last,half,left,right}=current;
        const {xmin,xmax,index:{curve:{x,y}}}=stats;
        const {base:{left:y0,right:y1,at}}=profile;
        const curves=[{x:[xmin,xmax],y:[y0,y1],lineStyle:'dashed',label:tr('基线','Baseline'),color:'#63758f'}];
        const top=first===last?[first]:[first,last];
        curves.push({x:top.map(i=>x[i]),y:top.map(i=>y[i]),label:profile.sign===1?tr('峰顶','Peak'):tr('谷底','Valley'),
            markers:true,pointShape:'diamond',pointFill:'series',pointSize:21,strokeWidth:4,color:'#087961'});
        const keep=[...top];
        const xs=[];
        for(const c of [left,right])if(c.i){
            keep.push(c.i-1);
            if(c.j)keep.push(c.j-1);
            xs.push(c.x);
        }
        if(xs.length)curves.push({x:xs,y:xs.map(v=>at(v)+half),label:tr('半高交点','Half height'),
            markers:true,pointSize:16,pointFill:'series',color:'#d54c0a',strokeWidth:4});
        const unit=stats.index.curve.xUnit||'';
        const feature=profile.sign>0?tr('峰位','Peak'):tr('谷底','Valley');
        const description=feature+' '+range(current.x1,current.x2)+' '+unit+'   ·   FWHM '+
            (current.width==null?tr('未确定','unresolved'):number(current.width)+' '+unit)+
            '   ·   '+baseline.label();
        return {curves,keep,description,select:profile.count>1?(position,project)=>pick(nearestPeak(profile,position,project)):null};
    }
    polarity.onchange=()=>{anchor=undefined;refresh(stats);};
    index.onchange=()=>index.value&&index.validity.valid?pick(index.valueAsNumber-1):index.value=current.pick+1;
    return {id:'peak',controls,summary,refresh,reset,graph,get ready(){return !!current?.profile;},dat:()=>peakDat(current)};
}
