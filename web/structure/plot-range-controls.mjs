import {rangeProjection} from './plot-range.mjs';

// The drag guide lives above the image only while armed. The exported SVG,
// ordinary click-to-edit and keyboard navigation keep their own semantics.
export function rangeControls(ui,{panel,image,holder,counts,signal,view,create,zoomX,onArm}){
    const {win,doc,el,ref,btn,tr}=ui;
    const label=tr('拖选区间','Select X range'),cancel=tr('取消拖选','Cancel selection');
    const help=tr('在图内横向拖动，松开查看统计。边界会对齐 1 像素内的实测点，按住 Alt 取消对齐。也可在「参考线与区间」填写精确上下限。',
        'Drag horizontally to see statistics. Edges snap to samples within 1 px. Hold Alt to skip snapping. For exact bounds, use Reference lines and bands.');
    const start=tr('横向拖选 X 区间 · 松开查看统计 · Alt 不吸附 · Esc 取消',
        'Drag across X for statistics · Alt skips snapping · Esc cancels');
    const zoomLabel=tr('放大 X','Zoom X');
    const zoomHelp=tr('横向拖动只改变 X 范围，保留两侧 Y 轴和原始数据。不添加区间底色。',
        'Drag to change X limits only. Keep both Y axes and all data. No band is added.');
    const zoomStart=tr('横向拖选放大 X · Alt 不吸附 · Esc 取消',
        'Drag to zoom X · Alt skips snapping · Esc cancels');
    const button=btn(label,'plot-range',()=>arm(button,create));
    const zoom=btn(zoomLabel,'zoom-x',()=>arm(zoom,zoomX));
    const hint=ref(el('span','rs-sub rs-range-hint'),'range-hint');
    const layer=ref(el('div','rs-range-layer'),'range-layer');
    const band=el('div','rs-range-guide'),values=ref(el('span','rs-range-readout'),'range-values');
    hint.setAttribute('role','status');hint.title=help;
    layer.setAttribute('aria-hidden','true');layer.append(band,values);
    holder.classList.add('rs-range-host');holder.append(layer);counts.before(hint);
    let apply,source,drag,full=false;
    const prompt=()=>source===zoom?zoomStart:start;
    function release(){
        const id=drag?.id;
        drag=undefined;
        band.hidden=values.hidden=true;
        if(id!==undefined&&layer.hasPointerCapture(id))layer.releasePointerCapture(id);
    }
    function stop(){
        release();
        source?.setAttribute('aria-pressed','false');
        source=apply=undefined;
        layer.hidden=hint.hidden=true;counts.hidden=false;
        button.textContent=label;button.setAttribute('aria-pressed','false');
        button.title=full?tr('已满 16 项，可在原区间重选。','Limit of 16. Reselect an existing band.'):help;
        button.disabled=full||!view();
        zoom.textContent=zoomLabel;zoom.title=zoomHelp;zoom.disabled=!view();
        zoom.setAttribute('aria-pressed','false');
    }
    function sync(ready,atLimit=full){
        full=atLimit;
        stop();
        if(!ready)button.disabled=zoom.disabled=true;
    }
    function arm(trigger,commit){
        const active=trigger===source||(trigger===button&&source&&source!==zoom);
        stop();
        if(active||!view()||trigger.disabled)return;
        onArm?.();
        apply=commit;source=trigger;
        source.setAttribute('aria-pressed','true');
        const control=trigger===zoom?zoom:button;
        control.disabled=false;control.setAttribute('aria-pressed','true');
        control.textContent=cancel;control.title=tr('放弃本次拖选，保留原设置。','Cancel without changing the plot.');
        hint.title=trigger===zoom?zoomHelp:help;
        hint.textContent=prompt();counts.hidden=true;layer.hidden=hint.hidden=false;
    }
    function paint(x){
        const {map,rect,from}=drag;
        const to=map.clamp(x),lo=Math.min(from,to),width=Math.abs(to-from);
        const y=map.top-rect.top;
        band.hidden=false;
        Object.assign(band.style,{top:y+'px',left:(lo-rect.left)+'px',width:width+'px',height:(map.bottom-map.top)+'px'});
        const bounds=map.range(from,to);
        values.hidden=!bounds;
        if(!bounds)return;
        const short=n=>Number(n.toPrecision(7)).toString();
        const fmt=short(bounds.lo)===short(bounds.hi)?String:short;
        values.textContent='X  '+fmt(bounds.lo)+' … '+fmt(bounds.hi);
        values.style.top=Math.max(3,y-32)+'px';
        values.style.left=Math.max(3,Math.min(rect.width-values.offsetWidth-3,lo+width/2-rect.left-values.offsetWidth/2))+'px';
    }
    layer.onpointerdown=event=>{
        if(drag||event.button!==0||!event.isPrimary||!apply||!image.complete||!image.naturalWidth)return;
        const state=view(),rect=layer.getBoundingClientRect();
        const map=state&&rangeProjection(state,rect);
        if(!map?.contains(event.clientX,event.clientY)){
            hint.textContent=tr('请从坐标框内开始拖选 · Esc 取消','Start inside the axes · Esc cancels');
            return;
        }
        event.preventDefault();
        layer.setPointerCapture(event.pointerId);
        drag={id:event.pointerId,state,map,rect,from:event.clientX};
        hint.textContent=prompt();paint(drag.from);
    };
    layer.onpointermove=event=>{
        if(event.pointerId===drag?.id)paint(event.clientX);
    };
    layer.onpointerup=event=>{
        if(event.pointerId!==drag?.id)return;
        const {state,map,rect,from}=drag;
        const now=layer.getBoundingClientRect();
        if(view()!==state||['top','left','width','height'].some(k=>rect[k]!==now[k]))return stop();
        const to=map.clamp(event.clientX);
        release();
        const bounds=Math.abs(to-from)>=4&&(event.altKey?map.range(from,to):map.measuredRange(from,to,state.data.curves));
        if(!bounds){
            hint.textContent=tr('请横向拖宽一点 · Esc 取消','Drag a wider interval · Esc cancels');
            return;
        }
        const commit=apply;
        stop();commit(bounds);
    };
    layer.onlostpointercapture=layer.onpointercancel=event=>{
        if(event.pointerId===drag?.id)stop();
    };
    function escape(event){
        if(!apply||event.defaultPrevented||event.isComposing||event.keyCode===229||event.target?.closest?.('dialog')!==panel)return;
        event.preventDefault();event.stopPropagation();
        const origin=source;
        stop();origin?.focus({preventScroll:true});
    }
    panel.addEventListener('keydown',e=>{if(e.key==='Escape')escape(e);},{capture:true,signal});
    panel.addEventListener('cancel',escape,{signal});
    panel.addEventListener('pointerdown',e=>{
        if(apply&&!layer.contains(e.target)&&!button.contains(e.target)&&!source.contains(e.target))stop();
    },{capture:true,signal});
    for(const name of ['resize','blur'])win.addEventListener(name,()=>{if(apply)stop();},{signal});
    signal.addEventListener('abort',stop,{once:true});
    sync(false);
    return {button,zoom,sync,arm};
}
