import {electronicPlotGeometry} from './vasp-electronic-figure.mjs';
import {dosValue,dosOffset} from './vasp-electronic-series.mjs';

export const electronicPreviewSize={width:1100,height:700};
const fmt=value=>Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '—';
const span=(value,min,max)=>Math.max(min,Math.min(max,value));
function lowerBound(array,value) {
    let lo=0,hi=array.length;
    while (lo<hi) {
        const mid=(lo+hi)>>>1;
        if (array[mid]<value) lo=mid+1; else hi=mid;
    }
    return lo;
}
export function nearestIndex(array,value) {
    if (!array.length) return -1;
    const i=Math.min(array.length-1,lowerBound(array,value));
    return i>0 && value-array[i-1]<=array[i]-value ? i-1 : i;
}

function bandSample(model,geometry,k,bandNumber,spinIndex) {
    const {band,path,projection,reference}=model, i=(k-1)*band.nb+bandNumber-1;
    const energy=band.energies[spinIndex][i]-reference.offset;
    const spin=band.spin===2 ? (spinIndex ? 'down' : 'up') : 'total';
    return {k,band:bandNumber,spin,coords:band.points[k-1].slice(0,3),raw:band.energies[spinIndex][i],energy,
        occupation:band.occupations[spinIndex][i],weight:projection?.weights[spinIndex][i],
        otherWeight:projection?.other?.weights[spinIndex][i],spinIndex,
        sx:geometry.bandX(path.positions[k-1]),sy:geometry.y(energy)};
}

export function pickBandSample(model,geometry,x,y) {
    if (!model.band || x<geometry.left || x>geometry.left+geometry.bandWidth) return;
    const {band,path,style,reference}=model, positions=path.positions;
    const probe=geometry.kAt(x);
    const index=nearestIndex(positions,probe);
    if (index<0) return;
    const start=Math.max(0,index-2),end=Math.min(band.nk-1,index+2);
    let closest,dist=Infinity;
    for (let k=start;k<=end;k++) for (let s=0;s<band.spin;s++) {
        const spin=band.spin===2 ? (s ? 'down' : 'up') : 'total';
        if (band.spin===2 && style.spin!=='all' && style.spin!==spin) continue;
        const sx=geometry.bandX(positions[k]);
        if (Math.abs(sx-x)>24) continue;
        for (let b=0;b<band.nb;b++) {
            const i=k*band.nb+b,raw=band.energies[s][i],energy=raw-reference.offset;
            if (energy<model.energy[0] || energy>model.energy[1]) continue;
            const sy=geometry.y(energy),error=Math.hypot(sx-x,sy-y);
            if (error>=dist || error>24) continue;
            dist=error;closest=bandSample(model,geometry,k+1,b+1,s);
        }
    }
    return closest;
}

// Interpolate between adjacent DOS bins only. Keep the signed plotted
// coordinate separate from the physical value shown to the user.
export function dosAtEnergy(model,energy){
    if(!Number.isFinite(energy))return [];
    return (model.dos||[]).flatMap(row=>{
        const grid=row.energy,raw=energy+dosOffset(row,model);
        if(!grid.length || raw<grid[0] || raw>grid.at(-1))return [];
        const i=lowerBound(grid,raw);
        if(i>=grid.length)return [];
        const j=grid[i]===raw ? i : i-1;
        const f=j===i?0:(raw-grid[j])/(grid[i]-grid[j]);
        const plotted=dosValue(row,j)*(1-f)+dosValue(row,i)*f;
        return Number.isFinite(plotted)?[{row,plotted,value:plotted/(row.sign??1),interpolated:i!==j}]:[];
    });
}

// A horizontal slice through sampled bands. Never connect explicit grids,
// segment endpoints, different spins, or different band numbers.
export function bandIntersections({band,path,style,reference},energy,limit=256){
    const results=[];
    if(!band||!path||!Number.isFinite(energy))return {results,more:false};
    for(let s=0;s<band.spin;s++){
        if(band.spin===2 && style.spin!=='all' && style.spin!==(s?'down':'up'))continue;
        for(let b=0;b<band.nb;b++){
            let last;
            for(let i=0;i<band.nk;i++){
                const e=band.energies[s][i*band.nb+b]-reference.offset-energy;
                if(path.gaps[i])last=undefined;
                const x=path.positions[i],exact=Math.abs(e)<1e-10;
                if(exact || path.kind==='line' && last!=null && last*e<0 && Math.abs(last)>1e-10){
                    if(results.length>=limit)return {results,more:true};
                    const t=exact?1:-last/(e-last);
                    results.push({x:exact?x:path.positions[i-1]+t*(x-path.positions[i-1]),spin:s,
                        band:b+1,k:t<.5?i:i+1,interpolated:!exact});
                }
                last=e;
            }
        }
    }
    return {results,more:false};
}
export function mountElectronicInteraction({doc,plot,figure,hoverStatus,selectionStatus,onRange}) {
    const {width,height}=electronicPreviewSize;
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    svg.setAttribute('aria-hidden','true');
    svg.classList.add('electronic-overlay');
    function shape(tag,cls) {
        const item=doc.createElementNS(svg.namespaceURI,tag);
        item.classList.add(cls);
        item.setAttribute('visibility','hidden');svg.append(item);
        return item;
    }
    const range=shape('rect','electronic-brush'),cross=shape('line','electronic-crosshair'),pin=shape('circle','electronic-pick');
    const linked=shape('g','electronic-linked');
    const tr=(zh,en)=>(doc.defaultView.rdtLocale?.language || doc.documentElement.lang || '').startsWith('en')?en:zh;
    function linkedItem(tag,attrs){
        const node=doc.createElementNS(svg.namespaceURI,tag);attributes(node,attrs);linked.append(node);
    }
    function linkEnergy(energy,includeBands=false){
        linked.replaceChildren();linked.setAttribute('visibility','visible');
        const y=geometry.y(energy),dots=dosAtEnergy(model,energy);
        linkedItem('line',{x1:geometry.left,x2:geometry.left+geometry.w,y1:y,y2:y,stroke:'#ce6a18','stroke-width':1.5,'stroke-dasharray':'6 4'});
        for(const d of dots)linkedItem('circle',{cx:geometry.densityX(d.plotted),cy:y,r:4.4,
            stroke:'#fff','stroke-width':1.3,fill:/^#[0-9a-f]{6}$/i.test(d.row.color)?d.row.color:'#d36c1e'});
        const entries=dots.slice(0,5).map(d=>d.row.label+' '+(d.interpolated?'≈ ':'')+fmt(d.value)+' '+(d.row.unit||model.dosUnit||''));
        if(dots.length>5)entries.push('+'+(dots.length-5));
        if(includeBands && model.band){
            const {results,more}=bandIntersections(model,energy);
            for(const hit of results)linkedItem('circle',{cx:geometry.bandX(hit.x),cy:y,r:4.6,
                fill:'#fff','stroke-width':2.2,stroke:hit.spin?'#b85c23':'#126ca0'});
            entries.push(tr('能带交点 ','Band intersections ')+results.length+(more?'+':'')+
                (model.path.kind==='line'?tr('（分段线性插值）',' (piecewise linear)'):tr('（仅相同能量的采样点）',' (exact samples only)')));
        }
        return entries;
    }
    function attributes(node,items) {
        for (const [key,value] of Object.entries(items)) node.setAttribute(key,String(value));
    }
    // Native image dragging cancels the pointer stream during a range selection.
    figure.draggable=false;
    plot.append(figure,svg);
    plot.tabIndex=0;
    plot.setAttribute('aria-label','电子结构交互图。移动鼠标或用上下键查看能量，点击能带读取采样点，点击 DOS 查看交点，左右键切换 k 点，拖动选择能量范围。');
    let model,geometry,drag,keyboardY,picked;
    function locate(event) {
        const box=svg.getBoundingClientRect();
        return {x:(event.clientX-box.left)*width/box.width,y:(event.clientY-box.top)*height/box.height};
    }
    function inside(x,y) {
        return Boolean(geometry) && x>=geometry.left && x<=geometry.left+geometry.w &&
            y>=geometry.top && y<=geometry.top+geometry.h;
    }
    function clearCrosshair() {
        cross.setAttribute('visibility','hidden');
        hoverStatus.textContent='';
    }
    function clearSelection() {
        picked=undefined;pin.setAttribute('visibility','hidden');selectionStatus.textContent='';
        linked.replaceChildren();linked.setAttribute('visibility','hidden');
    }
    function showCrosshair(y) {
        const energy=geometry.energyAt(y);
        attributes(cross,{x1:geometry.left,x2:geometry.left+geometry.w,y1:y,y2:y,visibility:'visible'});
        const dos=model.dos.flatMap(row=>{
            const offset=dosOffset(row,model),raw=energy+offset;
            if (raw<row.energy[0] || raw>row.energy.at(-1)) return [];
            const i=nearestIndex(row.energy,raw);
            const sign=row.sign ?? 1, value=dosValue(row,i)/sign;
            return [row.label+' '+fmt(value)+' '+(row.unit || model.dosUnit || '态 / eV')+
                '（采样 '+fmt(row.energy[i]-offset)+' eV）'];
        });
        hoverStatus.textContent=['光标能量 '+fmt(energy)+' eV',...dos.slice(0,4),...(dos.length>4 ? ['另有 '+(dos.length-4)+' 条曲线'] : [])].join(' · ');
    }
    function drawRange(a,b) {
        attributes(range,{x:geometry.left,y:Math.min(a,b),width:geometry.w,height:Math.abs(b-a),visibility:'visible'});
    }
    function updatePick(sample) {
        picked={...sample};
        attributes(pin,{cx:sample.sx,cy:sample.sy,r:5,visibility:'visible'});
        const spin=sample.spin==='total' ? '总自旋' : sample.spin==='up' ? '自旋上' : '自旋下';
        selectionStatus.textContent=[
            '选中采样点 · 第 '+sample.k+' 个 k 点 ('+sample.coords.map(fmt).join(', ')+')',
            '第 '+sample.band+' 条带 · '+spin,'能量 '+fmt(sample.energy)+' eV（原始 '+fmt(sample.raw)+' eV）',
            '占据数 '+fmt(sample.occupation),...(Number.isFinite(sample.weight) ? ['投影权重 '+fmt(sample.weight)] : []),
            ...(Number.isFinite(sample.otherWeight)?[tr('对比权重 ','Second weight ')+fmt(sample.otherWeight)]:[]),
            ...linkEnergy(sample.energy)
        ].join(' · ');
    }
    plot.addEventListener('pointerdown',event=>{
        if (event.button!==0) return;
        const point=locate(event);
        if (!inside(point.x,point.y)) return;
        drag={...point,clientY:event.clientY,id:event.pointerId};
        plot.setPointerCapture?.(event.pointerId);
        showCrosshair(point.y);
    });
    plot.addEventListener('pointermove',event=>{
        if (!geometry) return;
        const {x,y}=locate(event);
        if (!drag && !inside(x,y)) {clearCrosshair();return;}
        const current=span(y,geometry.top,geometry.top+geometry.h);
        if (drag) drawRange(drag.y,current);
        showCrosshair(current);
    });
    plot.addEventListener('pointerup',event=>{
        if (!drag || event.pointerId!==drag.id || !geometry) return;
        const start=drag;drag=undefined;range.setAttribute('visibility','hidden');
        const {x,y}=locate(event);
        if (Math.abs(event.clientY-start.clientY)>=8) {
            const a=geometry.energyAt(start.y),b=geometry.energyAt(span(y,geometry.top,geometry.top+geometry.h));
            if (Math.abs(a-b)>1e-8) onRange(Math.min(a,b),Math.max(a,b));
        } else {
            const sample=pickBandSample(model,geometry,x,y);
            if (sample) updatePick(sample);
            else if(geometry.activeDos && x>=geometry.dosX && x<=geometry.dosX+geometry.dosWidth && inside(x,y)){
                const energy=geometry.energyAt(y);
                clearSelection();
                selectionStatus.textContent=[tr('选中能量 ','Selected energy ')+fmt(energy)+' eV',...linkEnergy(energy,true)].join(' · ');
            }
        }
    });
    plot.addEventListener('pointerleave',()=>{if (!drag) clearCrosshair();});
    plot.addEventListener('lostpointercapture',()=>{drag=undefined;range.setAttribute('visibility','hidden');});
    plot.addEventListener('pointercancel',()=>{drag=undefined;range.setAttribute('visibility','hidden');clearCrosshair();});
    plot.addEventListener('keydown',event=>{
        if (!geometry) return;
        if (event.key==='Escape') {clearCrosshair();clearSelection();return;}
        if((event.key==='ArrowLeft'||event.key==='ArrowRight') && picked && model.band){
            event.preventDefault();
            const k=span(picked.k+(event.key==='ArrowRight'?1:-1),1,model.band.nk);
            const sample=bandSample(model,geometry,k,picked.band,picked.spinIndex);
            if(sample.energy>=model.energy[0] && sample.energy<=model.energy[1])updatePick(sample);
        }
        if (event.key==='ArrowUp' || event.key==='ArrowDown') {
            event.preventDefault();
            keyboardY=span((keyboardY ?? geometry.top+geometry.h/2)+(event.key==='ArrowUp' ? -1 : 1)*geometry.h/50,
                geometry.top,geometry.top+geometry.h);
            showCrosshair(keyboardY);
        }
    });
    return {
        picked:()=>picked&&{k:picked.k,band:picked.band,spin:picked.spinIndex},
        select({k,band,spin}) {
            if (!geometry || !model.band) return false;
            updatePick(bandSample(model,geometry,k,band,spin));
            return true;
        },
        set(next) {
            const previousBand=model?.band;
            model=next;geometry=next && electronicPlotGeometry(next,width,height);
            drag=undefined;keyboardY=undefined;
            range.setAttribute('visibility','hidden');clearCrosshair();
            const energy=picked && next ? picked.raw-next.reference.offset : undefined;
            if (!geometry || !next.band || previousBand!==next.band || !picked || energy<next.energy[0] || energy>next.energy[1]) clearSelection();
            else {
                const result=bandSample(next,geometry,picked.k,picked.band,picked.spin==='down' ? 1 : 0);
                if (next.style.spin==='all' || result.spin==='total' || result.spin===next.style.spin) updatePick(result);
                else clearSelection();
            }
        }
    };
}
