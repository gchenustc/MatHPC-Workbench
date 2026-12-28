export const plotColors = ['#417fdb','#d7763e','#228f75','#a364c9','#bb5a75','#748e24'];
const fmt = n => Number(n.toPrecision(6)).toString();
// Keep distinct, nearly equal time or energy labels distinguishable on screen.
// Formatting never changes the data range, nearest-record search or DAT export.
export {labels as distinctTickLabels};
function labels(values) {
    const count=new Set(values).size;
    for (const precision of [6,8,10,12,15,17]) {
        const formatted=values.map(n=>Number(n.toPrecision(precision)).toString());
        if (new Set(formatted).size===count)return formatted;
    }
    return values.map(String);
}

export function paintOutcarPlot(canvas,{rows,axis,curves,active,activeRow,alignLeft=0,brush,warning,guide,bands=[],fits=[],breakBefore},paper) {
    const width=paper?.width ?? canvas.clientWidth,height=paper?.height ?? canvas.clientHeight;
    const dpr=paper ? 2 : Math.min(2,globalThis.devicePixelRatio || 1);
    if (!width || !height) return;
    canvas.width=Math.round(width*dpr); canvas.height=Math.round(height*dpr);
    const ctx=canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
    const style=paper ? {getPropertyValue:()=>''} : getComputedStyle(canvas);
    const ink=style.getPropertyValue('--ink').trim() || '#19253a';
    const grid=style.getPropertyValue('--vout-grid').trim() || '#d2dfed';
    const top=16,h=Math.max(1,height-top-49);
    const xs=rows.map(axis.value);
    let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
    for (const x of xs) if (Number.isFinite(x)) {xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);}
    for (const curve of curves) for (const row of curve.rows ?? rows) {
        const y=curve.value(row);
        if (Number.isFinite(y)) { ymin=Math.min(ymin,y); ymax=Math.max(ymax,y); }
    }
    ctx.fillStyle=ink;ctx.font='12px "Segoe UI",system-ui,sans-serif';
    ctx.lineCap='round';ctx.lineJoin='round';
    if (!Number.isFinite(xmin) || !Number.isFinite(ymin)) {
        const message='当前范围没有可绘制的数据。';
        ctx.textAlign='center'; ctx.fillText(globalThis.rdtLocale?.text(message) ?? message,width/2,height/2);
        return;
    }
    const singleX=xmin===xmax ? xmin : undefined;
    if (singleX!==undefined) { xmin-=.5; xmax+=.5; }
    for (const {firstFit,lastFit} of fits) {
        ymin=Math.min(ymin,firstFit,lastFit); ymax=Math.max(ymax,firstFit,lastFit);
    }
    if (Number.isFinite(guide)) { ymin=Math.min(ymin,guide); ymax=Math.max(ymax,guide); }
    const padding=(ymax-ymin)*.08 || Math.max(Math.abs(ymax)*.035,.01);
    ymin-=padding; ymax+=padding;
    const yTicks=labels(Array.from({length:5},(_,i)=>ymax-(ymax-ymin)*i/4));
    const labelWidth=Math.max(...yTicks.map(label=>ctx.measureText(label).width));
    const left=Math.min(Math.max(48,width*.37),Math.max(70,alignLeft,Math.ceil(labelWidth)+31));
    const xTicks=labels(Array.from({length:5},(_,i)=>xmin+(xmax-xmin)*i/4));
    const tickWidth=Math.max(...xTicks.map(label=>ctx.measureText(label).width));
    const right=Math.min(.16*width,Math.max(23,Math.ceil(ctx.measureText(xTicks[4]).width/2)+5));
    const w=Math.max(1,width-left-right);
    const stride=w>=(tickWidth+14)*4?1:w>=(tickWidth+14)*2?2:4;
    const plotX=v=>left+w*(v-xmin)/(xmax-xmin),plotY=v=>top+h*(ymax-v)/(ymax-ymin);
    ctx.strokeStyle=grid; ctx.lineWidth=1;
    for (let i=0;i<=4;i++) {
        const x=left+w*i/4,y=top+h*i/4;
        ctx.beginPath(); ctx.moveTo(x,top); ctx.lineTo(x,top+h); ctx.moveTo(left,y); ctx.lineTo(left+w,y); ctx.stroke();
        ctx.textAlign='right'; ctx.fillText(yTicks[i],left-8,y+4,Math.max(left-27,1));
        ctx.textAlign='center';
        if(singleX!==undefined) {
            if(i===2)ctx.fillText(String(singleX),x,top+h+18,w);
        } else if(i%stride===0) {
            const max=Math.max(1,w*stride/4-9);
            const half=Math.min(ctx.measureText(xTicks[i]).width,max)/2;
            ctx.fillText(xTicks[i],Math.min(width-half-2,Math.max(half+2,x)),top+h+18,max);
        }
    }
    ctx.fillText(globalThis.rdtLocale?.text(axis.label) ?? axis.label,left+w/2,height-6,w);
    if (curves[0]?.unit) {
        ctx.save(); ctx.translate(11,top+h/2); ctx.rotate(-Math.PI/2); ctx.fillText(curves[0].unit,0,0); ctx.restore();
    }
    ctx.save();
    // Clip to the data viewport, leaving room for the radius of end markers.
    ctx.beginPath();ctx.rect(left-8,top,w+16,h);ctx.clip();
    for (const {start,end,color} of bands) {
        ctx.fillStyle=color;
        ctx.fillRect(plotX(start),top,Math.max(1,plotX(end)-plotX(start)),h);
    }
    if (brush) {
        const a=plotX(brush[0]),b=plotX(brush[1]); ctx.fillStyle='#6395d333';
        ctx.fillRect(Math.min(a,b),top,Math.abs(a-b),h);
    }
    if (Number.isFinite(active)) {
        const x=plotX(active);
        ctx.strokeStyle=ink; ctx.setLineDash([4,4]); ctx.beginPath(); ctx.moveTo(x,top); ctx.lineTo(x,top+h); ctx.stroke();
        ctx.setLineDash([]);
    }
    if (Number.isFinite(guide)) {
        const y=plotY(guide);
        ctx.strokeStyle='#bc6f34';ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(left+w,y);ctx.stroke();ctx.setLineDash([]);
    }
    for (const curve of curves) {
        const markers=curve.pointsOnly;
        const color=markers ? style.getPropertyValue('--vout-event').trim() || curve.color : curve.color;
        ctx.strokeStyle=color; ctx.fillStyle=color; ctx.lineWidth=1.85;
        const sequence=curve.rows ?? rows, split=curve.breakBefore ?? breakBefore;
        const starts=[], sparse=sequence.length<=Math.min(48,w/12);
        let selected;
        let previous, previousRow, pending=[], pixel=-1;
        ctx.beginPath();
        function emit(point) {
            if (markers) {starts.push(point);return;}
            if (previous) ctx.lineTo(point.x,point.y);
            else {
                if(!sparse)starts.push(point);
                ctx.moveTo(point.x,point.y);
            }
            previous=point;
        }
        function flush() {
            for (const point of [...new Set(pending)].sort((a,b)=>a.i-b.i)) emit(point);
            pending=[];
        }
        for (const [i,row] of sequence.entries()) {
            const value=curve.value(row);
            const x=sequence===rows ? xs[i] : axis.value(row);
            const valid=Number.isFinite(x) && Number.isFinite(value);
            // Events are independent samples. Keep the pixel envelope even across empty steps.
            if (markers && !valid) continue;
            if (!valid || !markers && previousRow && (split ? split(row,previousRow) :
                previousRow.step!==undefined && row.step!==previousRow.step+1)) { flush(); previous=undefined; }
            previousRow=row;
            if (!valid) continue;
            const point={x:plotX(x),y:plotY(value),i};
            if(sparse && !markers)starts.push(point);
            if(activeRow ? row===activeRow : x===active)selected=point;
            if (sequence.length<=w*2) { emit(point); continue; }
            const column=Math.floor(point.x);
            if (column!==pixel) { flush(); pixel=column; }
            if (!pending.length) pending=[point,point,point,point];
            else {
                if (point.y<pending[1].y) pending[1]=point;
                if (point.y>pending[2].y) pending[2]=point;
                pending[3]=point;
            }
        }
        flush();
        if (!markers) ctx.stroke();
        if (starts.length) {
            const radius=markers ? (starts.length<=w/12 ? 5 : 1.8) : 2.25;
            ctx.beginPath();
            for (const {x,y} of starts) {
                ctx.moveTo(x+radius,y);
                ctx.arc(x,y,radius,0,Math.PI*2);
            }
            if (markers) ctx.stroke();
            else ctx.fill();
        }
        if (markers) {
            if (selected) {
                ctx.beginPath();ctx.arc(selected.x,selected.y,6.5,0,Math.PI*2);ctx.stroke();
            }
            continue;
        }
        // Starting the highlight path before stroking the series discards
        // every line segment when the active record lies on the curve.
        if (selected) {
            ctx.beginPath();ctx.arc(selected.x,selected.y,3.6,0,Math.PI*2);
            ctx.fill();
            ctx.strokeStyle=style.getPropertyValue('--card').trim() || '#fff';
            ctx.lineWidth=1.3;ctx.stroke();
        }
    }
    for (const {first,last,firstFit,lastFit,color} of fits) {
        ctx.strokeStyle=color; ctx.lineWidth=2.2; ctx.setLineDash([7,4]);
        ctx.beginPath(); ctx.moveTo(plotX(first),plotY(firstFit)); ctx.lineTo(plotX(last),plotY(lastFit)); ctx.stroke();
    }
    ctx.setLineDash([]);
    if (warning) {
        ctx.fillStyle='#c36532';
        ctx.beginPath();
        for (const [i,row] of rows.entries()) if (Number.isFinite(xs[i]) && warning(row)) {
            const x=plotX(xs[i]);ctx.moveTo(x,top+1);ctx.lineTo(x-4,top+8);ctx.lineTo(x+4,top+8);ctx.closePath();
        }
        ctx.fill();
    }
    ctx.restore();
    return {left,top,w,h,xmin,xmax,ymin,ymax,xs};
}

export function paintOutcarHistogram(canvas,values,stats) {
    if (!stats || !canvas.clientWidth) return;
    const width=canvas.clientWidth,height=canvas.clientHeight,bins=new Uint32Array(24);
    const dpr=Math.min(2,globalThis.devicePixelRatio||1);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    const ctx=canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(canvas.width/width,0,0,canvas.height/Math.max(1,height),0,0);
    for (const value of values) if (Number.isFinite(value)) {
        const i=stats.hi>stats.lo ? Math.min(23,Math.floor(24*(value-stats.lo)/(stats.hi-stats.lo))) : 11;
        bins[i]++;
    }
    const max=Math.max(1,...bins),bw=(width-22)/bins.length;
    ctx.fillStyle=plotColors[0];
    for (const [i,n] of bins.entries()) ctx.fillRect(11+i*bw,height-22-(height-27)*n/max,bw-2,(height-27)*n/max);
    ctx.fillStyle=getComputedStyle(canvas).getPropertyValue('--ink').trim() || '#19253a';
    ctx.font='11px system-ui'; ctx.fillText(fmt(stats.lo)+' K',11,height-4);
    ctx.textAlign='right'; ctx.fillText(fmt(stats.hi)+' K',width-11,height-4);
}
