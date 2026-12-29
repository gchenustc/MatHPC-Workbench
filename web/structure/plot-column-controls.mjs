import {plotTableCurves} from './plot-data.mjs';
import {pickSeries,usesSeriesPicker} from './plot-series-picker.mjs';
import {caption} from './plot-column-labels.mjs';

export {caption};

export function displayColumns(curves){
    for(const c of curves){
        c.label=caption(c.label,c.unit);
        c.xLabel=caption(c.xLabel,c.xUnit);
    }
    return curves;
}

// A selected Y may be temporarily unavailable as X. Keep column IDs, never
// the slot a curve happens to occupy or copies of the numeric samples.
function choices(curves){
    return curves.map(c=>[c.sourceIndex,c.visible!==false]);
}

export function projectColumnChoices(curves,current,xIndex,previous){
    const active=choices(curves);
    // Clearing or adding a curve, including via the error-bar editor, counts
    // as a new selection. A rename, line style or connection edit does not.
    const unchanged=previous&&previous.shown.length===active.length&&
        active.every(([id,on],i)=>previous.shown[i][0]===id&&previous.shown[i][1]===on);
    const requested=unchanged?previous.requested:active;
    const visible=new Map(current===xIndex?active:requested);
    const selected=visible.get(xIndex);
    visible.delete(xIndex);
    const swap=!!selected&&![...visible.values()].some(Boolean);
    // Leave a selectable row even if the only chosen wide-table curve was hidden.
    if(swap||!visible.size)visible.set(current,swap);
    const replaced=active.some(([,on])=>on)&&!active.some(([id,on])=>on&&visible.get(id));
    return {requested,visible,swap,replaced};
}

// The reader and these controls stay local to this numeric-table dialog.
// Saving a figure passes only the selected projected series to the plot writer.
export function columnControls(ui,table,{grid,channels,getCurves,onChange}){
    const {el,ref,select,tr,field}=ui;
    const box=ref(el('details','rs-more rs-table-columns'),'table-columns');
    const name=i=>caption((table.plotNames??table.names)[i],table.units[i]);
    const derived=i=>i===table.centerIndex||table.indexDerived&&i===table.xIndex;
    const axis=select('table-axis',table.axes.map(i=>[i,(derived(i)||table.qualifiedColumns?.has(i)?'':(i+1)+' · ')+name(i)]),table.xIndex);
    if(table.engine||table.qualifiedColumns)for(const option of axis.options)option.title=table.names[Number(option.value)];
    const connect=select('table-connect',[
        ['auto',tr('自动分段','Auto breaks')],['rows',tr('按行连接','Row order')]
    ]);
    const reason=ref(el('p','rs-sub'),'table-lock');
    const summary=el('summary','',tr('数据列与连线','Columns and lines'));
    const info=el('span','rs-table-current');
    summary.append(info);
    box.append(summary,grid(field(tr('横坐标列','X column'),axis,
        table.centerIndex===undefined?tr('切换 X 会重置横轴范围。用作 X 的曲线切回后会恢复，重新选曲线则以新选择为准。','Changing X resets its limits. A series used as X returns when you switch back, unless you change the selection.'):
            tr('分块中心取首尾横坐标的中点。也可切换到第 3 列起点或第 4 列终点。','The block center is halfway between the first and last X values. Choose column 3 for the start or 4 for the end.')),
        field(tr('连线方式','Connect'),connect,tr('自动分段在 X 折返处断开，连续两个反向步即可识别回扫。要连起往返曲线，选「按行连接」。两种方式都保留空行、缺测和文件断点。',
            'Auto breaks at X reversals. Two consecutive reverse steps establish a return sweep. Choose Row order to join both directions. Both modes preserve blank lines, missing values and file breaks.'))),reason);
    if(table.skipped.length){
        const omitted=el('span','rs-sub',tr('无有效值，已略过 ','Skipped empty columns ')+table.skipped.join(' · '));
        box.append(omitted);
    }
    channels.querySelector('.rs-series').before(box);
    if(table.thermo)box.append(el('p','rs-sub',tr(
        '优先用步号。缺少可用步号时用记录序号。来源行号可用于定位原日志。',
        'X uses Step when available or the record number otherwise. Source lines point to the original log.')));
    else if(table.engine==='LAMMPS')box.append(el('p','rs-sub',tr(
        '原表的来源行号和原因码不参与绘图。缺测处保留空缺。',
        'Source lines and reason codes stay in the original table. Missing values leave gaps.')));
    if(table.velocityConflict)box.after(ref(el('p','rs-note',tr(
        '速度单位冲突，已跳过速率列。请按相同单位分段导出。','Speed columns skipped due to conflicting units. Export segments with matching units.')),'table-speed-warning'));
    if(table.indexDerived)box.append(el('p','rs-sub',tr(
        '原表没有完整且能区分记录的时间或步号。record_index 从 1 起按数据行编号。',
        'No complete, varying time or step column. record_index counts data rows from 1.')));
    let current=table.xIndex,mode=table.connect,selection;
    const history=new Map();
    const choose=usesSeriesPicker(table)&&ui.btn(tr('选择曲线','Choose series'),'table-choose',async()=>{
        if(locked())return;
        const curves=getCurves();
        const projected=displayColumns(plotTableCurves(table,{xIndex:current,connect:mode}));
        const initial=curves.filter(c=>c.visible!==false).map(c=>c.sourceIndex);
        const ids=await pickSeries(ui,table,projected,initial,channels.closest('dialog'));
        if(!ids||!choose.isConnected||locked()||curves!==getCurves())return;
        for(const c of curves)history.set(c.sourceIndex,c);
        const next=projected.filter(raw=>ids.includes(raw.sourceIndex)).map(raw=>recover(raw,true));
        selection=undefined;
        onChange(next,{chosen:true,xIndex:current});
    },'plain');
    if(choose){
        choose.dataset.glyph='chart';
        channels.querySelector('.rs-series').before(choose);
    }
    function recover(raw,visible){
        const last=history.get(raw.sourceIndex);
        return {...(last||raw),visible,imported:false,
            x:raw.x,xLabel:raw.xLabel,xUnit:raw.xUnit,gaps:raw.gaps,sourceGaps:raw.sourceGaps};
    }
    function locked(){
        return getCurves().some(c=>c.imported||c.errors);
    }
    function sync(){
        axis.value=String(current);connect.value=mode;
        const limit=locked();
        if(choose){
            choose.disabled=limit;
            choose.textContent=tr('选择曲线','Choose series')+' · '+getCurves().filter(c=>!c.imported).length+' / '+(table.primary.length+table.other.length);
        }
        axis.disabled=limit||table.axes.length<2;
        connect.disabled=limit;
        axis.title=axis.selectedOptions[0].textContent;
        info.textContent=(table.engine?table.engine+' · ':'')+'X · '+name(current);
        info.title=table.engine?table.names[current]:axis.title;
        reason.hidden=!limit&&table.axes.length>=2;
        reason.textContent=limit?tr('先移除叠加与均值曲线，并清除误差棒，再切换数据列或连线。','Remove overlays, means and error bars before changing columns or lines.'):
            tr('只有这一列数值完整。','Only this column has complete values.');
    }
    function reset(){
        history.clear();selection=undefined;current=table.xIndex;mode=table.connect;sync();
    }
    axis.onchange=connect.onchange=()=>{
        const xIndex=Number(axis.value),changed=current!==xIndex;
        if(locked()||!table.axes.includes(xIndex)||!['rows','auto'].includes(connect.value)){sync();return;}
        if(!changed&&mode===connect.value)return;
        const curves=getCurves();
        for(const c of curves)history.set(c.sourceIndex,c);
        const projected=displayColumns(plotTableCurves(table,{xIndex,connect:connect.value}));
        const {requested,visible,swap,replaced}=projectColumnChoices(curves,current,xIndex,selection);
        const next=projected.filter(raw=>!choose||visible.has(raw.sourceIndex))
            .map(raw=>recover(raw,!!visible.get(raw.sourceIndex)));
        selection={requested,shown:choices(next)};
        current=xIndex;mode=connect.value;
        onChange(next,{changed,swap,replaced,xIndex});
    };
    return {box,reset,sync,snapshot:()=>({current,mode,selection}),cached:()=>[...history.values()],
        restore(saved,cached){
            current=saved.current;mode=saved.mode;selection=saved.selection;
            history.clear();
            for(const c of cached)history.set(c.sourceIndex,c);
        }};
}
