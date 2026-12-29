import {declaredUnit} from './plot-column-labels.mjs';

// Side assignment is part of each observation series, not a presentation
// preset. Never deduce a physical unit from a name or the scale of a value.
const right=c=>c.yAxis==='right';
const plotted=c=>c.visible!==false;
const unit=c=>typeof c.unit==='string'&&!/^(?:unknown|index|line|none|n\/a|[-—?])$/i.test(c.unit.trim())?c.unit.trim():'';
// Review the declarations that will actually share one scale. Missing units
// can be listed for context but never establish a mismatch by themselves.
export function xUnitGroups(curves){
    const groups=new Map();
    for(const c of curves){
        if(!plotted(c))continue;
        const key=declaredUnit(c.xUnit);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(c);
    }
    if(groups.size-Number(groups.has(''))>1)return groups;
}

function referenceCell(ui,{energyReference:r,yAxis}){
    const {tr,el}=ui;
    if(!r)return el('td','rs-no-unit',tr('无记录','Not recorded'));
    const axis=r.axis==='x'?'X':yAxis==='right'?tr('右 Y','Right Y'):'Y';
    const absolute=r.mode==='absolute',relative=r.mode==='relative',unshifted=r.mode==='unshifted';
    const action=absolute?tr('绘图时减 EF','EF subtracted here'):relative?tr('文件已减 EF','Already relative to EF'):
        unshifted?tr('原文件本征值，未平移','File eigenvalues, no shift'):tr('零点未确认','Zero unconfirmed');
    const td=el('td',r.mode==='unknown'?'rs-no-unit':'',axis+tr(' 轴 · ',' · ')+action);
    if(absolute)td.append(el('small','rs-sub','EF = '+r.shift+' eV'));
    if(r.headerEF!==undefined)td.append(el('small','rs-sub',tr('文件头 EF','Header EF')+' = '+r.headerEF+' eV'));
    td.append(el('small','rs-sub','ΔE = '+(r.shift<0?'+':'')+(-r.shift)+' eV'));
    if(r.pdos){
        const {iteration,headerLine,sigma,projection,spin,fileSpin}=r.pdos;
        const orbital=projection==='all'?tr('全部轨道','All orbitals'):projection.startsWith('shell:')?
            projection.slice(6)+tr(' 壳层',' shell'):tr('投影列 ','Projection column ')+projection.slice(7);
        const tag=spin==='NONE'?tr('自旋未分辨','Spin unresolved'):spin||tr('未标自旋','Spin unspecified');
        td.append(el('small','rs-sub','σ = '+sigma+' eV · i = '+iteration+' · '+tr('文件头行 ','Header line ')+headerLine),
            el('small','rs-sub',orbital+' · '+tag+(spin!==fileSpin?tr(' * 手动标记',' * Manual label'):'')));
        if(fileSpin&&fileSpin!==spin)td.append(el('small','rs-no-unit',tr('文件名标记 ','Filename tag ')+fileSpin));
    }
    return td;
}

export function reviewSeriesUnits(ui,parent,trigger,{title,hint,curves,locate,energy=false}){
    if(!parent.open||!trigger.isConnected)return;
    const {tr,el,btn,dialog}=ui;
    trigger.focus({preventScroll:true});
    const {panel,main,signal}=dialog('rs-unit-review rs-clip-review',title,hint,parent);
    if(energy)panel.classList.add('rs-energy-review');
    const scroll=el('div','rs-clip-scroll'),table=el('table','rs-clip-table');
    const head=el('thead'),row=el('tr'),body=el('tbody');
    const columns=[energy?tr('曲线与文件','Series and file'):tr('曲线','Series'),
        energy?tr('能量参考','Energy reference'):tr('X 轴单位','X unit')];
    if(locate)columns.push(tr('设置','Settings'));
    else columns.push(tr('读数侧','Side'),tr('Y 轴单位','Y unit'));
    for(const label of columns){
        const th=el('th','',label);th.scope='col';row.append(th);
    }
    function cell(value){
        const key=declaredUnit(value);
        return el('td',key?'':'rs-no-unit',key||tr('未声明','Not declared'));
    }
    for(const [i,c] of curves.entries()){
        if(!plotted(c))continue;
        const line=el('tr'),index=i+1;
        const name=el('th','',index+' · '+(c.label||tr('未命名','Untitled')));name.scope='row';
        const swatch=el('span','rs-clip-swatch');swatch.style.backgroundColor=c.color;name.prepend(swatch);
        if(c.legendLabel&&c.legendLabel!==c.label)name.append(el('small','rs-sub',tr('图例 · ','Legend · ')+c.legendLabel));
        if(energy&&c.energyReference)name.append(el('small','rs-energy-file',c.energyReference.file));
        line.append(name,energy?referenceCell(ui,c):cell(c.xUnit));
        if(locate){
            const action=el('td'),jump=btn(tr('定位','Locate'),energy?'energy-locate':'x-unit-locate',()=>{
                if(!panel.open)return;
                panel.close();
                if(parent.open&&trigger.isConnected)locate(c,'active');
            },'plain');
            jump.setAttribute('aria-label',tr('定位曲线 ','Locate series ')+index+' · '+c.label);
            action.append(jump);line.append(action);
        }else line.append(el('td','',right(c)?tr('右 Y','Right Y'):tr('左 Y','Left Y')),cell(c.unit));
        body.append(line);
    }
    head.append(row);table.append(head,body);scroll.append(table);main.append(scroll);
    parent.addEventListener('close',()=>panel.close(),{once:true,signal});
    panel.showModal();
}

export function energyReferenceButton(ui,parent,curves,locate){
    if(!curves.some(c=>plotted(c)&&c.energyReference))return;
    const {tr,btn}=ui,title=tr('能量参考','Energy reference');
    const hint=curves.some(c=>plotted(c)&&c.energyReference?.pdos)?
        tr('逐文件核对 EF 和平移量 ΔE。各自归零不代表绝对能量对齐。自旋标记不改变投影值。','Check EF and ΔE per file. Separate Fermi zeros do not align absolute energies. Spin labels do not change the values.'):
        tr('EF 表示费米能，ΔE 是绘图时的平移量。重开图包沿用已保存的数值。','EF is the Fermi energy. ΔE is the shift already applied to the saved values.');
    const trigger=btn(title,'energy-review',()=>{
        reviewSeriesUnits(ui,parent,trigger,{title,hint,curves,locate,energy:true});
    },'plain');
    trigger.title=tr('按曲线查看来源文件、能量轴和费米能。','Review the file, energy axis and Fermi reference for each series.');
    trigger.setAttribute('aria-haspopup','dialog');
    return trigger;
}

export function xUnitButton(ui,parent,curves,locate){
    const groups=xUnitGroups(curves);
    if(!groups)return;
    const {tr,btn}=ui;
    const units=[...groups.keys()].filter(Boolean);
    const names=units.join(' / ');
    const brief=units.length===2&&names.length<=22?names:tr(units.length+' 种',units.length+' units');
    const title=tr('X 轴单位不同','X units differ');
    const hint=tr('所有曲线共用 X 轴，数值未换算。定位后可取消勾选，暂时隐藏曲线。',
        'X values share one scale without conversion. Locate a series and uncheck it to hide it.');
    const trigger=btn(title+' · '+brief,'x-unit-review',()=>{
        reviewSeriesUnits(ui,parent,trigger,{title,hint,curves,locate});
    },'plain');
    trigger.title=hint;
    trigger.setAttribute('aria-haspopup','dialog');
    return trigger;
}

export function splitUnits(curves){
    const visible=curves.filter(plotted);
    const names=[...new Set(visible.map(unit))];
    if(names.length!==2||names.includes(''))return;
    const x=new Set(visible.map(c=>String(c.xUnit??'').trim()));
    // Mixed or partly known abscissa units need the user's judgement.
    if(x.size>1)return;
    return {left:names[0],right:names[1]};
}
export function sideCaption(curves,side){
    const lines=curves.filter(c=>plotted(c)&&right(c)===(side==='r'));
    if(lines.length===1)return lines[0].label;
    const names=new Set(lines.map(unit)),u=names.size===1&&unit(lines[0]);
    return u?'Y ('+u+')':'Y';
}
export function seriesAxes(curves){
    const on=curves.filter(plotted);
    return {left:on.some(c=>!right(c)),right:on.some(right)};
}

export function axisUnits(curves,side){
    const units=new Set(curves.filter(c=>plotted(c)&&right(c)===(side==='r')).map(unit));
    return units.size?JSON.stringify([...units].sort()):undefined;
}

// Use only visible series and declared column units. Source metadata applies
// to the original analysis series, never an imported overlay.
export function plotFilters(bounds,cfg,meta={}){
    const {curves}=bounds;
    const axis=(a,lines,source)=>{
        if(!lines.length)return null;
        const units=new Set(lines.map(c=>String((a==='x'?c.xUnit:c.unit)??(!c.imported?source?.unit:'')??'').trim()));
        return {basis:lines.every(c=>!c.imported)?source?.basis:null,unit:units.size===1?[...units][0]:null,
            scale:cfg[a+'Scale']??'linear',reverse:cfg[a+'Reverse']===true,
            range:{min:bounds[a+'min'],max:bounds[a+'max']}};
    };
    const y=axis('y',curves.filter(c=>!right(c)),meta.y),yRight=axis('r',curves.filter(right),meta.y);
    return {x:axis('x',curves,meta.x),y,visibleSeries:curves.length,
        ...(curves.some(c=>c.energyReference)?{energyReferences:curves.map(c=>c.energyReference)}:{}),
        ...(yRight?{yRight,seriesAxes:curves.map(c=>right(c)?'right':'left')}:{})};
}

export function ordinateControls(ui,{getCurves,change}){
    const {el,ref,btn,tr}=ui;
    const buttons=new Map();
    const bar=ref(el('div','rs-ordinate-bar'),'ordinates');
    const info=ref(el('span','rs-ordinate-info'),'ordinate-note');
    const split=btn(tr('按单位分轴','Split by unit'),'split-axes',()=>{
        const curves=getCurves(),units=splitUnits(curves);
        if(!units)return;
        for(const c of curves)if(plotted(c))set(c,unit(c)===units.right);
        update();change();
    },'plain');
    const reset=btn(tr('合并到左轴','All on left'),'merge-axes',()=>{
        for(const c of getCurves())set(c,false);
        update();change();
    },'plain');
    bar.append(info,split,reset);
    function set(c,r){
        if(r)c.yAxis='right';
        else delete c.yAxis;
    }
    function button(c,index){
        const b=btn('','series-axis',()=>{
            set(c,!right(c));update();change();
        },'plain');
        b.classList.add('rs-ordinate');
        buttons.set(c,{b,index});
        return b;
    }
    function update(){
        const curves=getCurves(),any=curves.some(right),single=curves.length<2&&!any;
        const units=splitUnits(curves),on=curves.filter(plotted);
        const combined=[false,true].some(r=>new Set(on.filter(c=>right(c)===r).map(unit).filter(Boolean)).size>1);
        const hasRight=on.some(right);
        const knownMatch=units&&on.every(c=>right(c)===(unit(c)===units.right));
        bar.hidden=single||(!any&&!combined&&!units);
        split.hidden=!units||knownMatch;
        reset.hidden=!any;
        if(units)split.title=tr('左 Y 为 ','Left Y uses ')+units.left+tr('，右 Y 为 ',' and right Y uses ')+units.right;
        info.textContent=combined?tr('同轴有不同单位','Mixed units on one axis'):
            hasRight&&on.every(right)?tr('仅显示右 Y 轴','Right Y axis only'):
            hasRight?tr('图例箭头指向读数侧','Legend arrows indicate the axis'):tr('右轴已隐藏','Right axis hidden');
        info.classList.toggle('rd-caution',combined);
        info.title=tr('两侧独立定标，不换算单位。双轴时横网格跟随左轴，曲线交点不表示数值相同。',
            'Each side has its own scale. No unit conversion. Horizontal grid lines follow the left axis. Intersections do not mean equal values.');
        for(const [c,{b,index}] of buttons){
            const r=right(c);
            b.hidden=single;
            b.textContent=r?tr('右 →','R →'):tr('← 左','← L');
            b.setAttribute('aria-pressed',String(r));
            b.setAttribute('aria-label',tr('曲线 ','Series ')+(index+1)+tr(' 使用右 Y 轴',' on right Y axis'));
            b.title=r?tr('当前读右 Y 轴。点击改用左 Y 轴。','Right Y axis. Click to move to the left.'):
                tr('当前读左 Y 轴。点击改用右 Y 轴。','Left Y axis. Click to move to the right.');
        }
    }
    return {bar,button,clear:()=>buttons.clear(),update};
}
