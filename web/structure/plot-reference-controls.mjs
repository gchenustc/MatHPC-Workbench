import {referenceLimit,plotReferences} from './plot-references.mjs';
import {strokes} from './plot-appearance.mjs';

// Initial positions refer to the displayed domain, not the pixel rectangle.
// Retain precision when the axis has a large origin and a very small span.
export function initialReference(view,axis,band){
    const g=view?.geometry,min=g?.[axis+'min']??0,max=g?.[axis+'max']??1;
    const log=view?.config[axis+'Scale']==='log10';
    const at=t=>{
        const span=max-min;
        const v=!log?min+t*span:span/min<.5?min+min*Math.expm1(t*Math.log1p(span/min)):
            Math.exp((1-t)*Math.log(min)+t*Math.log(max));
        const rounded=Number(v.toPrecision(7));
        return rounded>min&&rounded<max&&Math.abs(rounded-v)<=span*1e-6?rounded:Math.max(min,Math.min(max,v));
    };
    const lo=at(.25),hi=at(.75);
    return band?(lo<hi?{lo,hi}:{lo:min,hi:max}):{value:at(.5)};
}

export function referenceControls(ui,{block,grid,render,view,context,interval,pickRange,active=axis=>axis!=='r'}){
    const {tr,el,ref,input,select,field,row,btn}=ui;
    const card=block(tr('参考线与区间','Reference lines and bands'),'references');
    const count=el('span','rs-table-current');
    card.querySelector('summary').append(count);
    const line=btn(tr('＋ 参考线','＋ Line'),'reference-add',()=>add(false),'plain');
    const band=btn(tr('＋ 区间底色','＋ Band'),'band-add',()=>add(true),'plain');
    const hint=el('span','rs-sub');
    const commands=grid(line,band);
    card.append(commands,hint);
    const issues={
        referenceOutside:tr('在图外','Outside plot'),referenceCut:tr('部分可见','Partly visible'),
        referenceShort:tr('标签缩略','Label shortened'),referenceHidden:tr('标签放不下','Label hidden'),
        inactive:tr('轴未显示','Axis hidden'),
        unchecked:tr('未显示','Hidden'),parked:tr('原列暂存','Other column'),invalid:tr('请检查','Check values')
    };
    const rows=[];
    let drawn=[];
    function add(isBand){
        if(rows.length>=referenceLimit)return;
        const axis=isBand?'x':active('y')?'y':'r',kind=isBand?'band':'line';
        const entry=create(plotReferences([{axis,kind,...initialReference(view(),axis,isBand)}])[0]);
        render();open(entry);
    }
    function addInterval(bounds){
        if(rows.length>=referenceLimit)return;
        const entry=create(plotReferences([{kind:'band',axis:'x',...bounds}])[0]);
        open(entry);entry.stats.click();
    }
    function open(entry){
        if(!entry)return;
        card.open=true;
        for(const item of rows)item.box.open=item===entry;
        entry.main.focus({preventScroll:true});
        entry.main.select();
        entry.box.scrollIntoView({block:'nearest'});
    }
    function create(item){
        const {kind}=item,isBand=kind==='band',box=ref(el('details','rs-more rs-ref'),'reference');
        const summary=el('summary'),caption=el('span','rs-ref-title'),swatch=el('span','rs-ref-swatch');
        const flag=ref(el('span','rd-caution'),'reference-issue');
        const axis=select('reference-axis',[['x',tr('X 轴 · 竖向','X · Vertical')],['y',tr('Y 轴 · 横向','Y · Horizontal')],
            ['r',tr('右 Y · 横向','Right Y · Horizontal')]],item.axis);
        const number=(key,value,options)=>input('number','reference-'+key,{step:'any',value,...options});
        const main=number(isBand?'lo':'value',isBand?item.lo:item.value);
        const end=isBand&&number('hi',item.hi);
        const name=input('text','reference-label',{maxLength:72,value:item.label,placeholder:tr('可选','Optional')});
        const enabled=input('checkbox','reference-show',{checked:item.enabled!==false});
        const color=input('color','reference-color',{value:item.color});
        const pen=el('div','rs-pen');
        const width=isBand?number('opacity',item.opacity,{min:1,max:100,step:1}):number('width',item.width,{min:.25,max:24});
        const names=tr(['实线','虚线','点线','点划线'],['Solid','Dashed','Dotted','Dash-dot']);
        const style=!isBand&&select('reference-style',strokes.map((s,i)=>[s,names[i]]),item.lineStyle);
        pen.append(field(tr('颜色','Color'),color));
        if(style)pen.append(field(tr('线型','Style'),style));
        pen.append(field(isBand?tr('不透明度 (%)','Opacity (%)'):tr('线宽 (px)','Width (px)'),width));
        const issue=key=>{flag.textContent=issues[key]||'';flag.hidden=!flag.textContent;};
        const parked=btn(tr('用于当前列','Use on current column'),'reference-reuse',()=>{
            source=context(axis.value);render();
        },'plain');
        const remove=btn(tr('移除','Remove'),'reference-remove',()=>{
            const index=rows.indexOf(entry);
            rows.splice(index,1);box.remove();render();
            (rows[Math.min(index,rows.length-1)]?.box.querySelector('summary')||line).focus();
        },'plain');
        const draw=field(tr('显示','Show'),enabled,tr('只导出勾选且属于当前坐标列的参考标记。','Only checked references on the current columns are exported.'));
        const stats=isBand&&interval&&btn(tr('区间统计','Interval stats'),'band-stats',()=>{
            const state=render();
            if(state&&!stats.hidden&&!stats.disabled)interval(state.data,main.valueAsNumber,end.valueAsNumber);
        });
        if(stats)stats.title=tr('查看原始点、拟合、峰宽与积分，或导出 DAT','Inspect samples, fits, peak widths and integrals, or export DAT');
        const reselect=stats&&pickRange&&btn(tr('重选','Reselect'),'band-reselect',()=>{
            pickRange(reselect,bounds=>{
                main.value=bounds.lo;end.value=bounds.hi;
                syncStats();open(entry);stats.click();
            });
        },'plain');
        if(reselect){
            reselect.title=tr('从预览重新拖选，保留颜色、标签和透明度。','Drag new bounds. Keep the color, label and opacity.');
            reselect.setAttribute('aria-pressed','false');
        }
        let source=item.source??context(item.axis),previous=item.axis;
        const positions=new Map(item.positions);
        axis.oninput=()=>{
            positions.set(previous,{value:main.value,hi:end?.value});
            previous=axis.value;source=context(previous);
            const saved=positions.get(previous),auto=initialReference(view(),previous,isBand);
            main.value=saved?saved.value:isBand?auto.lo:auto.value;
            if(end)end.value=saved?saved.hi:auto.hi;
        };
        // Reflect edits immediately, even while the SVG refresh is debounced.
        // The click handler still validates the complete figure synchronously.
        function syncStats(){
            if(!stats)return;
            stats.hidden=axis.value!=='x';
            stats.disabled=stats.hidden||!enabled.checked||source!==context('x')||
                !(main.valueAsNumber<end.valueAsNumber)||!width.validity.valid||!width.value;
            if(reselect)reselect.hidden=stats.disabled;
        }
        if(stats)box.addEventListener('input',syncStats);
        function read(){
            const missing=!active(axis.value),inactive=source!==context(axis.value);
            const dual=active('r');
            axis.options[1].textContent=dual?tr('左 Y · 横向','Left Y · Horizontal'):tr('Y 轴 · 横向','Y · Horizontal');
            for(const op of [axis.options[1],axis.options[2]]){
                op.disabled=!active(op.value);
                op.hidden=op.disabled&&!op.selected;
            }
            parked.hidden=missing||!inactive;
            syncStats();
            issue(missing?'inactive':inactive?'parked':enabled.checked?'':'unchecked');
            swatch.style.backgroundColor=color.value;
            const range=(main.value||'?')+(isBand?' – '+(end.value||'?'):'');
            const short=axis.value==='r'?tr('右 Y','Right Y'):axis.value==='y'&&dual?tr('左 Y','Left Y'):axis.value.toUpperCase();
            caption.textContent=short+' '+range+(name.value?' · '+name.value:'');
            summary.title=caption.textContent;
            if(missing||inactive||!enabled.checked)return;
            return {kind,axis:axis.value,color:color.value,label:name.value,...(isBand?
                {lo:main.valueAsNumber,hi:end.valueAsNumber,opacity:width.valueAsNumber}:
                {value:main.valueAsNumber,width:width.valueAsNumber,lineStyle:style.value})};
        }
        summary.append(swatch,caption,flag);
        const side=field(tr('坐标轴','Axis'),axis),title=field(tr('标签','Label'),name);
        if(isBand)box.append(summary,grid(side,title),grid(field(tr('下限','Lower'),main),field(tr('上限','Upper'),end)));
        else box.append(summary,grid(side,field(tr('位置','Position'),main)),title);
        const actions=row(draw,parked,remove);
        if(reselect)actions.insertBefore(reselect,remove);
        if(stats)actions.insertBefore(stats,remove);
        box.append(pen,actions);card.append(box);
        // A parked, hidden or incomplete reference must survive undo even
        // though it is deliberately excluded from the rendered figure.
        const snapshot=()=>({kind,axis:axis.value,color:color.value,label:name.value,
            enabled:enabled.checked,source,positions:[...positions],...(isBand?
                {lo:main.value,hi:end.value,opacity:width.value}:
                {value:main.value,width:width.value,lineStyle:style.value})});
        const entry={box,main,issue,read,stats,snapshot};
        rows.push(entry);return entry;
    }
    function read(){
        const refs=[];
        drawn=[];
        let failure;
        for(const entry of rows){
            const item=entry.read();
            if(!item)continue;
            try{
                refs.push(plotReferences([item])[0]);drawn.push(entry);
            }catch(e){entry.issue('invalid');failure??=e;}
        }
        count.textContent=rows.length?drawn.length+' / '+rows.length:'';
        line.disabled=band.disabled=rows.length>=referenceLimit;
        hint.textContent=line.disabled?tr('最多 16 项，移除后可继续添加。','Limit of 16. Remove one to add another.'):
            tr('用原坐标值，不改变数据范围。','In axis units. Limits stay unchanged.');
        if(failure)throw failure;
        return refs;
    }
    function feedback(entries){
        let warnings=0;
        for(const e of entries){
            const code=e.outside?'referenceOutside':e.labelIssue||(e.cut?'referenceCut':'');
            drawn[e.index].issue(code);
            if(code)warnings++;
        }
        if(warnings)count.textContent+=' · '+tr('检查 ','Check ')+warnings;
    }
    function reset(values){
        for(const entry of rows)entry.box.remove();
        rows.length=0;
        for(const item of plotReferences(values))create(item);
    }
    function restore(items){
        const opened=rows.map(row=>row.box.open);
        reset([]);
        items.forEach((item,i)=>{create(item).box.open=!!opened[i];});
    }
    return {read,reset,feedback,addInterval,restore,snapshot:()=>rows.map(row=>row.snapshot()),
        get full(){return rows.length>=referenceLimit;},focus:index=>open(drawn[index])};
}
