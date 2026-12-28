import {curveSvg,ring} from './analysis-figure.mjs';
import {validateErrors,extents,uncertaintySvg} from './plot-uncertainty.mjs';

export const plotFonts=['Arial','Times New Roman','Georgia','Segoe UI','Microsoft YaHei','Calibri','Consolas'];
export const plotLegends=['top','bottom','upper-left','upper-right','none'];
export const defaultPlot={width:1440,height:900,font:'Arial',size:22,lineWidth:3,legend:'top',grid:true,transparent:false,
    xmin:'',xmax:'',xstep:'',ymin:'',ymax:'',ystep:''};
export const plotPalette=['#17649c','#db6734','#158071','#8a4ca3','#b38310','#c04561','#3049a2','#529641'];
const escapeXml=s=>String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
const hex=c=>/^#[\da-f]{6}$/i.test(c || '');
const fail=code=>{throw Error(code);};
const real=s=>typeof s==='number' ? s : /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)$/i.test(String(s).trim()) ? Number(s) : NaN;
const optional=s=>s==null || String(s).trim()==='' ? undefined : real(s);
const rangeKeys=['xmin','xmax','xstep','ymin','ymax','ystep'];

export function plotSettings(raw={}) {
    const input={...defaultPlot,...raw};
    const {width,height,font,legend,size,lineWidth,transparent,grid}=input;
    if (![width,height].every(n=>Number.isSafeInteger(n) && n>=400 && n<=5000) || width*height>16e6) fail('dimensions');
    if (!(Number.isFinite(size) && size>=8 && size<=80) || !(Number.isFinite(lineWidth) && lineWidth>=.25 && lineWidth<=24)) fail('sizes');
    if (!plotFonts.includes(font) || !plotLegends.includes(legend)) fail('style');
    const settings={width,height,font,legend,size,lineWidth,grid:grid===true,transparent:transparent===true};
    for (const key of rangeKeys) {
        const n=optional(input[key]);
        if (n!==undefined && (!Number.isFinite(n) || key.endsWith('step') && n<=0)) fail('range');
        settings[key]=n ?? '';
    }
    for (const a of ['x','y']) if (settings[a+'min']!=='' && settings[a+'max']!=='' && settings[a+'min']>=settings[a+'max']) fail('range');
    return settings;
}

// A style contains no curve names, source paths, coordinates or data.
export function plotStyle(raw,curves=[],includeRange=false) {
    const settings=plotSettings(raw);
    if (!includeRange) for (const key of rangeKeys) delete settings[key];
    return {settings,includeRange:!!includeRange,series:curves.slice(0,64).map(({color,dash,markers},i)=>({
        color:hex(color) ? color : plotPalette[i%plotPalette.length],dash:dash===true,markers:markers===true
    }))};
}
function ticks(lo,hi,step,count,manualLower) {
    const span=hi-lo;
    if (!(span>0 && Number.isFinite(span))) fail('range');
    if (!step) {
        const rough=span/count,p=10**Math.floor(Math.log10(rough));
        step=([1,2,2.5,5,10].find(n=>n*p>=rough) || 10)*p;
    }
    if (!step || span/step>60 || lo+step===lo) fail('ticks');
    const first=manualLower ? lo : Math.ceil(lo/step-1e-10)*step;
    const values=[];
    for (let i=0;i<=60;i++) {
        const value=first+i*step;
        if (value>hi+step*1e-9) break;
        if (value>=lo-step*1e-9) values.push(Math.abs(value)<step*1e-10 ? 0 : value);
    }
    if (!values.length) values.push(lo);
    let labels;
    for (let n=6;n<=17;n++) {
        labels=values.map(v=>String(Number(v.toPrecision(n))));
        if (new Set(labels).size===values.length && values.every((v,i)=>Math.abs(Number(labels[i])-v)<step*.0001)) break;
    }
    return values.map((value,i)=>({value,label:labels[i]}));
}
const measure=(s,size)=>Array.from(String(s)).reduce((n,ch)=>n+(/[^\x00-\xff]/.test(ch) ? 1.04 : .608),0)*size;
function fit(s,space,size) {
    s=String(s ?? '');
    if (measure(s,size)<=space) return s;
    const chars=Array.from(s).slice(0,Math.max(0,Math.floor(space/(.6*size))));
    while (chars.length && measure(chars.join('')+'…',size)>space) chars.pop();
    return chars.join('')+'…';
}
export function publicationRange(model,raw={}) {
    const cfg=plotSettings(raw);
    const {guides=[]}=model;
    const curves=model.curves.filter(c=>c.visible!==false);
    if (!curves.length) fail('empty');
    if(curves.reduce((n,c)=>n+validateErrors(c),0)>50000)fail('errorLimit');
    // Empty slots in a sparsely sampled event series produce no SVG nodes.
    let markers=0;
    let lowX=Infinity,highX=-Infinity,lowY=Infinity,highY=-Infinity;
    for (const c of curves) for (let i=0;i<c.x.length;i++) {
        const x=c.x[i],y=c.y[i];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if ((c.pointsOnly || c.radii && c.markers) && ++markers>120000) fail('packageSize');
        const [xa,xb]=c.errors?.x?extents(c,'x',i):[x,x];
        const [ya,yb]=c.errors?.y?extents(c,'y',i):[y,y];
        lowX=Math.min(xa,lowX);highX=Math.max(xb,highX);lowY=Math.min(ya,lowY);highY=Math.max(yb,highY);
    }
    if (lowX===Infinity) fail('empty');
    for (const g of guides) if (Number.isFinite(g.x)) {lowX=Math.min(lowX,g.x);highX=Math.max(highX,g.x);}
    const xpad=highX===lowX ? Math.max(.5,Math.abs(lowX)*.01) : curves.some(c=>c.errors||c.pointsOnly) ? .035*(highX-lowX) : 0;
    const ypad=(highY-lowY)*.07 || Math.max(.01,Math.abs(lowY)*.025);
    const xmin=optional(cfg.xmin) ?? lowX-xpad,xmax=optional(cfg.xmax) ?? highX+xpad;
    const ymin=optional(cfg.ymin) ?? lowY-ypad,ymax=optional(cfg.ymax) ?? highY+ypad;
    if (xmin>highX || xmax<lowX || ymin>highY || ymax<lowY) fail('outside');
    return {curves,xmin,xmax,ymin,ymax};
}
export function publicationSvg(model,raw={},onGeometry,options={}) {
    const cfg=plotSettings(raw);
    const {width,height,size:f,font,lineWidth,legend}=cfg;
    const {title='',note='',xLabel='',yLabel='',guides=[],regions=[]}=model;
    const {curves,xmin,xmax,ymin,ymax}=publicationRange(model,cfg);
    const yt=ticks(ymin,ymax,cfg.ystep,Math.min(10,Math.max(2,Math.floor(height/(f*5)))),cfg.ymin!=='');
    const left=(yLabel ? 2.7 : 1.1)*f+Math.max(...yt.map(t=>measure(t.label,f)));
    const pathTicks=!cfg.xstep && model.axisAnnotations?.xTicks?.filter(t=>Number.isFinite(t.value)&&t.value>=xmin&&t.value<=xmax);
    const xt=pathTicks?.length?pathTicks:ticks(xmin,xmax,cfg.xstep,Math.min(10,Math.max(2,Math.floor((width-left)/(f*6)))),cfg.xmin!=='');
    const right=Math.max(f*1.1,measure(xt.at(-1).label,f)/2+.5*f);
    const w=width-left-right;
    const inside=legend.startsWith('upper-');
    const maxName=Math.max(...curves.map(c=>measure(c.label,f)));
    const columns=inside ? 1 : Math.min(curves.length,Math.max(1,Math.floor(w/Math.max(8*f,maxName+3.6*f))));
    const col=inside ? Math.min(w*.66,maxName+3.8*f) : w/columns;
    const legendH=legend==='none' ? 0 : (Math.ceil(curves.length/columns)*1.46+.42)*f;
    const top=(title ? 2.6 : 1.1)*f+(legend==='top' ? legendH : 0);
    const bottom=(2.45+(xLabel ? 1.42 : 0)+(note ? 1.45 : 0))*f+(legend==='bottom' ? legendH : 0);
    const h=height-top-bottom;
    if (w<Math.max(100,5*f) || h<Math.max(110,4*f) || inside && legendH>h-.5*f) fail('space');
    const px=x=>left+(x-xmin)/(xmax-xmin)*w,py=y=>top+(ymax-y)/(ymax-ymin)*h;
    const legendX=legend==='upper-right' ? left+w-col-.28*f : left+(inside ? .28*f : 0);
    const legendY=legend==='top' ? top-legendH-.38*f : legend==='bottom' ? top+h+bottom-legendH-(note ? 1.7 : .35)*f : top+.25*f;
    onGeometry?.({left,top,w,h,xmin,xmax,ymin,ymax,px,py,
        ...(inside?{legendBox:{x:legendX,y:legendY,w:col,h:legendH}}:{})});
    if (yt.length>1 && py(yt[0].value)-py(yt[1].value)<1.15*f ||
        xt.some((t,i)=>i && px(t.value)-px(xt[i-1].value)<(measure(t.label,f)+measure(xt[i-1].label,f))/2+f*.36)) fail('ticks');
    const report=options.warning;
    const display=(kind,s,space,size)=>{
        const visible=fit(s,space,size);
        if (report && visible!==String(s??'')) report(kind);
        return visible;
    };
    if (report) {
        let samples=0,bars=0;
        for (const c of curves) for (let i=0;i<c.x.length;i++) {
            const x=c.x[i],y=c.y[i];
            if (!Number.isFinite(x)||!Number.isFinite(y)) continue;
            if (x<xmin||x>xmax||y<ymin||y>ymax) {samples++;continue;}
            if (!c.errors || i%Math.max(1,c.errors.stride||1)) continue;
            const [xa,xb]=c.errors.x?extents(c,'x',i):[x,x], [ya,yb]=c.errors.y?extents(c,'y',i):[y,y];
            if (xa<xmin||xb>xmax||ya<ymin||yb>ymax) bars++;
        }
        if(samples) report('samples',samples);
        if(bars) report('bars',bars);
    }
    const label=(s,x,y,a='middle',attr='')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+a+'" '+attr+'>'+escapeXml(s)+'</text>';
    const ink='#18283e';
    const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">',
        '<title>'+escapeXml(title)+'</title><desc>'+escapeXml(note)+'</desc>',
        cfg.transparent ? '' : '<rect width="100%" height="100%" fill="white"/>',
        '<defs><clipPath id="plot"><rect x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'"/></clipPath></defs>',
        '<g font-family="'+font+',Microsoft YaHei,sans-serif" font-size="'+f+'" fill="'+ink+'">'];
    if (title) svg.push(label(display('title',title,width-f*2,1.3*f),width/2,1.55*f,'middle','font-size="'+(f*1.3)+'" font-weight="bold"'));
    for (const t of yt) {
        const y=py(t.value);
        if (cfg.grid) svg.push('<path stroke="#dae1ea" d="M'+left+' '+y+'h'+w+'"/>');
        svg.push('<path stroke="'+ink+'" d="M'+left+' '+y+'h-'+f*.3+'"/>',label(t.label,left-f*.55,y+f*.34,'end'));
    }
    for (const t of xt) {
        const x=px(t.value);
        if (cfg.grid) svg.push('<path stroke="#dae1ea" d="M'+x+' '+top+'v'+h+'"/>');
        svg.push('<path stroke="'+ink+'" d="M'+x+' '+(top+h)+'v'+f*.3+'"/>',label(t.label,x,top+h+f*1.43));
    }
    svg.push('<rect x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'" fill="none" stroke="'+ink+'" stroke-width="1.4"/>',
        label(display('xLabel',xLabel,w,f),left+w/2,top+h+f*2.97),
        label(display('yLabel',yLabel,h,f),f*1.22,top+h/2,'middle','transform="rotate(-90 '+f*1.22+' '+(top+h/2)+')"'),
        '<g clip-path="url(#plot)">');
    for (const r of regions) if (Number.isFinite(r.lo) && Number.isFinite(r.hi) && r.hi>r.lo) {
        svg.push('<rect x="'+px(r.lo)+'" y="'+top+'" width="'+(px(r.hi)-px(r.lo))+'" height="'+h+'" fill="'+(hex(r.color) ? r.color : '#498ba5')+'" fill-opacity=".13"/>');
    }
    for (const g of guides) if (Number.isFinite(g.x)) svg.push('<path d="M'+px(g.x)+' '+top+'v'+h+'" stroke="'+(hex(g.color) ? g.color : '#8195ab')+'" stroke-dasharray="6 5"/>');
    for(const {value,color} of model.axisAnnotations?.vlines||[])if(Number.isFinite(value)&&value>=xmin&&value<=xmax)
        svg.push('<path d="M'+px(value)+' '+top+'v'+h+'" stroke="'+(hex(color)?color:'#687b94')+'" stroke-width="1.6" stroke-dasharray="7 6"/>');
    for(const {value,color} of model.axisAnnotations?.hlines||[])if(Number.isFinite(value)&&value>=ymin&&value<=ymax)
        svg.push('<path d="M'+left+' '+py(value)+'h'+w+'" stroke="'+(hex(color)?color:'#687b94')+'" stroke-width="1.6" stroke-dasharray="7 6"/>');
    const color=(c,i)=>hex(c.color) ? c.color : plotPalette[i%plotPalette.length];
    curves.forEach((c,i)=>svg.push(uncertaintySvg(c,px,py,color(c,i),lineWidth)));
    curves.forEach((c,i)=>svg.push(curveSvg({...c,color:color(c,i)},px,py,Math.max(.6,f/15),{lineWidth,markers:c.markers,clipWidth:width})));
    svg.push('</g>');
    if (legend!=='none') {
        const origin=legendY,start=legendX;
        if (inside) svg.push('<rect x="'+start+'" y="'+origin+'" width="'+col+'" height="'+legendH+'" fill="white" fill-opacity=".89" rx="4"/>');
        // The board can provide an order for legend entries only. Curve order,
        // colors, inset references and numerical samples remain untouched.
        const defaultOrder=curves.map((_,i)=>i);
        const requested=options.legendIndices;
        const legendIndices=Array.isArray(requested) && requested.length===curves.length &&
            new Set(requested).size===curves.length && requested.every(i=>Number.isInteger(i)&&i>=0&&i<curves.length)
            ? requested : defaultOrder;
        legendIndices.forEach((i,slot)=>{
            const c=curves[i], x=start+col*(slot%columns)+f*.38,y=origin+(1+Math.floor(slot/columns)*1.46)*f;
            if(!c.pointsOnly)svg.push('<path d="M'+x+' '+(y-f*.3)+'h'+f*1.9+'" stroke="'+color(c,i)+'" stroke-width="'+lineWidth+'"'+(c.dash ? ' stroke-dasharray="7 5"' : '')+'/>');
                svg.push(label(display('legend',c.label,col-3.1*f,f),x+f*2.4,y,'start'));
            const center=x+.95*f,mid=y-.3*f,r=f*.42;
            if(c.errors?.y)svg.push('<path d="M'+center+' '+(mid-r)+'v'+r*2+' M'+(center-r/2)+' '+(mid-r)+'h'+r+' M'+(center-r/2)+' '+(mid+r)+'h'+r+'" stroke="'+color(c,i)+'" stroke-width="'+Math.max(.7,lineWidth*.7)+'"/>');
            if(c.errors?.x)svg.push('<path d="M'+(center-r)+' '+(mid-r/2)+'v'+r+' M'+(center+r)+' '+(mid-r/2)+'v'+r+'" stroke="'+color(c,i)+'" stroke-width="'+Math.max(.7,lineWidth*.7)+'"/>');
            if(c.pointsOnly&&c.hollow)svg.push(ring(center,mid,Math.max(.6,f/15),color(c,i)));
            else if(c.markers||c.pointsOnly)svg.push('<circle cx="'+center+'" cy="'+mid+'" r="'+Math.max(2,f*.16)+'" fill="'+color(c,i)+'"/>');
        });
    }
    if (note) svg.push(label(display('note',note,width-2*f,f*.86),width/2,height-.6*f,'middle','font-size="'+f*.86+'" fill="#50667e"'));
    svg.push('</g></svg>');
    return svg.join('');
}
