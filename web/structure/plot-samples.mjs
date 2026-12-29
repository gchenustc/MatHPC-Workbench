import {ordinate,withinPlot} from './publication-plot.mjs';
import {symbolsOnly} from './plot-appearance.mjs';

// A line retains all its samples, independently of the display stride.
// For a scatter series there is nothing to read at a missing marker.
export const hiddenDot=(c,i)=>symbolsOnly(c)&&(i%(c.pointStride||1)!==0||c.radii&&!(c.radii[i]>0));

export function samplePosition(g,c,i){
    const x=c?.x[i],y=c?.y[i];
    if(!withinPlot(g,c,x,y))return;
    return [g.px(x),ordinate(g,c)(y)];
}

export function readableRow(g,c,i){
    return !!c&&c.visible!==false&&Number.isInteger(i)&&i>=0&&i<c.x.length&&
        !hiddenDot(c,i)&&withinPlot(g,c,c.x[i],c.y[i]);
}

// No sorting: duplicate X, return sweeps and samples after an explicit
// break retain their own one-based row in the UI.
export function adjacentRow(g,c,start,step){
    if(!c||c.visible===false||!Number.isInteger(start)||![-1,1].includes(step))return;
    for(let i=start+step;i>=0&&i<c.x.length;i+=step)if(readableRow(g,c,i))return i;
}

// One scan per committed click, with no point arrays or cache of screen
// coordinates. Distances must be measured in plot pixels on each Y axis.
export function closestSample(curves,g,x,y,scope,limit=Infinity){
    if(!Number.isFinite(x)||!Number.isFinite(y)||!(limit>=0))return;
    let curve,index,dist=limit**2;
    for(let ci=0;ci<curves.length;ci++){
        const c=curves[ci];
        if(c.visible===false||scope!=null&&scope!==ci)continue;
        const py=ordinate(g,c),dots=symbolsOnly(c);
        const step=dots&&Number.isSafeInteger(c.pointStride)&&c.pointStride>0?c.pointStride:1;
        const xs=c.x,ys=c.y;
        for(let i=0;i<xs.length;i+=step){
            if(dots&&c.radii&&!(c.radii[i]>0)||!withinPlot(g,c,xs[i],ys[i]))continue;
            const dx=x-g.px(xs[i]),dx2=dx*dx;
            if(dx2>dist)continue;
            const dy=y-py(ys[i]),d=dx2+dy*dy;
            if(d<dist||index===undefined&&d===dist&&Number.isFinite(d)){
                dist=d;curve=ci;index=i;
                if(!d)return {curve,index};
            }
        }
    }
    if(index!==undefined)return {curve,index};
}

// The bitmap is letterboxed by object-fit:contain. The guide uses local
// CSS pixels, while closestSample accepts coordinates in SVG viewBox units.
export function sampleMap({config:cfg,geometry:g,data},box){
    const scale=Math.min(box.width/cfg.width,box.height/cfg.height);
    if(!Number.isFinite(scale)||!(scale>0))return;
    const ox=(box.width-scale*cfg.width)/2,oy=(box.height-scale*cfg.height)/2;
    function pick(clientX,clientY,scope,radius=12){
        const x=(clientX-box.left-ox)/scale,y=(clientY-box.top-oy)/scale;
        // A click on the frame can be rounded to the nearest CSS pixel.
        const pad=.5/scale;
        if(x<g.left-pad||y<g.top-pad||x>g.left+g.w+pad||y>g.top+g.h+pad)return;
        return closestSample(data.curves,g,x,y,scope,radius/scale);
    }
    function guide({curve,index}){
        const c=data.curves[curve];
        if(!readableRow(g,c,index))return;
        const [x,y]=samplePosition(g,c,index);
        return {x:ox+scale*x,y:oy+scale*y,left:ox+scale*g.left,top:oy+scale*g.top,w:scale*g.w,h:scale*g.h};
    }
    return {pick,guide};
}
