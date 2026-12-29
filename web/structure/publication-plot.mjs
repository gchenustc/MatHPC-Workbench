import {axisSettings,checkAxis,defaultAxes,defaultRightAxis,axisBounds,axisFraction,axisTicks,minorPosition,tickError} from './plot-axis.mjs';
import {curveSvg,walkCurve} from './analysis-figure.mjs';
import {signedAreaSvg} from './plot-signed-fill.mjs';
import {defaultAppearance,plotAppearance,seriesStyle,dashAttr,pointSymbol,symbolsOnly,legendOrder} from './plot-appearance.mjs';
import {validateErrors,extents,uncertaintySvg} from './plot-uncertainty.mjs';
import {projectReferences,referenceSvg,referenceTrace,pickReference} from './plot-references.mjs';

export const plotFonts=['Arial','Times New Roman','Georgia','Segoe UI','Microsoft YaHei','Calibri','Consolas'];
export const plotLegends=['top','bottom','upper-left','upper-right','none'];
export const defaultPlot={...defaultAppearance,...defaultAxes,width:1440,height:900,font:'Arial',size:22,lineWidth:3,legend:'top',grid:true,transparent:false,
    xmin:'',xmax:'',xstep:'',ymin:'',ymax:'',ystep:'',...defaultRightAxis};
export const plotPalette=['#17649c','#db6734','#158071','#8a4ca3','#b38310','#c04561','#3049a2','#529641'];
const escapeXml=s=>String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
const hex=c=>/^#[\da-f]{6}$/i.test(c || '');
const fail=code=>{throw Error(code);};
const real=s=>typeof s==='number' ? s : /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)$/i.test(String(s).trim()) ? Number(s) : NaN;
const optional=s=>s==null || String(s).trim()==='' ? undefined : real(s);
const rangeKeys=['xmin','xmax','xstep','ymin','ymax','ystep','rmin','rmax','rstep'];

export function plotSettings(raw={}) {
    const input={...defaultPlot,...raw};
    const {width,height,font,legend,size,lineWidth,transparent,grid}=input;
    if (![width,height].every(n=>Number.isSafeInteger(n) && n>=400 && n<=5000) || width*height>16e6) fail('dimensions');
    if (!(Number.isFinite(size) && size>=8 && size<=80) || !(Number.isFinite(lineWidth) && lineWidth>=.25 && lineWidth<=24)) fail('sizes');
    if (!plotFonts.includes(font) || !plotLegends.includes(legend)) fail('style');
    const settings={...plotAppearance(input),...axisSettings(input),width,height,font,legend,size,lineWidth,grid:grid===true,transparent:transparent===true};
    // The source is retained for re-editing. A manual interval takes
    // precedence without changing this choice when the interval is cleared.
    if(input.xTickMode!==undefined&&!['source','numeric'].includes(input.xTickMode))fail('axisStyle');
    if(input.xTickMode==='numeric')settings.xTickMode='numeric';
    for (const key of rangeKeys) {
        const n=optional(input[key]);
        if(n!==undefined&&key.endsWith('step')&&(!Number.isFinite(n)||n<=0))throw tickError(key[0],'range');
        if(n!==undefined&&!Number.isFinite(n))fail('range');
        settings[key]=n ?? '';
    }
    for(const a of ['x','y','r'])checkAxis(settings,a);
    return settings;
}

// A style contains no curve names, source paths, coordinates or data.
export function plotStyle(raw,curves=[],includeRange=false) {
    const settings=plotSettings(raw);
    delete settings.xTickMode;
    if (!includeRange) for (const key of rangeKeys) delete settings[key];
    return {settings,includeRange:!!includeRange,series:curves.slice(0,64).map((c,i)=>({
        color:hex(c.color) ? c.color : plotPalette[i%plotPalette.length],...seriesStyle(c)
    }))};
}
function ticks(lo,hi,step,count,manualLower,axis) {
    const span=hi-lo;
    if (!(span>0 && Number.isFinite(span))) fail('range');
    const automatic=!step;
    const endpoints=()=>[lo,hi].map(value=>({value,label:String(value)}));
    if (automatic) {
        const rough=span/count,p=10**Math.floor(Math.log10(rough));
        step=([1,2,2.5,5,10].find(n=>n*p>=rough) || 10)*p;
        // The requested grid can be finer than the representable times at
        // this origin. Use actual distinct bounds rather than duplicate ticks.
        if(count===1||!step||!Number.isFinite(step)||lo+step===lo||hi-step===hi)return endpoints();
    }
    if (!step || span/step>60 || lo+step===lo) throw tickError(axis,'ticks');
    // The interval may dwarf the displayed range. Bound roundoff by
    // both scales so even a very coarse step cannot put a tick off-frame.
    const unit=Math.min(step,span);
    const tolerance=unit*1e-9;
    const first=manualLower ? lo : Math.ceil(lo/step-1e-10)*step;
    const values=[];
    for (let i=0;i<=60;i++) {
        let value=first+i*step;
        if (!Number.isFinite(value)||value-hi>tolerance) break;
        if (lo-value>tolerance)continue;
        if(i&&lo<=0&&hi>=0&&Math.abs(value)<=2*Number.EPSILON*Math.abs(first))value=0;
        values.push(Math.max(lo,Math.min(hi,value)));
    }
    if(automatic&&(values.length<2||values.some((v,i)=>i&&v<=values[i-1])))return endpoints();
    if (!values.length) values.push(lo);
    let labels;
    for (let n=6;n<=17;n++) {
        labels=values.map(v=>String(Number(v.toPrecision(n))));
        if (new Set(labels).size===values.length && values.every((v,i)=>Math.abs(Number(labels[i])-v)<=unit*.0001)) break;
    }
    return values.map((value,i)=>({value,label:labels[i]}));
}
const measure=(s,size)=>Array.from(String(s)).reduce((n,ch)=>n+(/[^\x00-\xff]/.test(ch) ? 1.04 : .608),0)*size;
function overlapsX(a,b,pixels,fraction,f){
    return Math.abs(fraction(a.value)-fraction(b.value))*pixels<
        (measure(a.label,f)+measure(b.label,f))/2+f*.36;
}
function crowdedX(ticks,pixels,fraction,f){
    return ticks.some((t,i)=>i&&overlapsX(t,ticks[i-1],pixels,fraction,f));
}
// Legend, captions and symbol padding consume space after the first tick
// estimate. Thin the automatic grid at a regular stride in display space,
// keeping the original formatter, margins and origin where possible.
function fitVertical(entries,project,minGap,axis,manual){
    const crowded=list=>list.some((t,i)=>i&&Math.abs(project(list[i-1].value)-project(t.value))<minGap);
    if(!crowded(entries))return;
    if(manual)throw tickError(axis,'ticks');
    const zero=entries.findIndex(t=>t.value===0);
    for(let stride=2;stride<entries.length;stride++){
        const first=zero<0?0:zero%stride;
        for(const start of first?[first,0]:[0]){
            const kept=entries.filter((_,i)=>i%stride===start);
            if(kept.length<2||crowded(kept))continue;
            entries.splice(0,entries.length,...kept);
            return;
        }
    }
    fail('space');
}
function fit(s,space,size) {
    s=String(s ?? '');
    if (measure(s,size)<=space) return s;
    const chars=Array.from(s).slice(0,Math.max(0,Math.floor(space/(.6*size))));
    while (chars.length && measure(chars.join('')+'…',size)>space) chars.pop();
    return chars.join('')+'…';
}
// Geometry stays in source units on each side. Do not convert or rescale a
// series to imitate the other ordinate, even when only one side is visible.
export function ordinate(g,c){
    return c.yAxis==='right'?g.pr:g.py;
}
export function withinPlot(g,c,x,y){
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<g.xmin||x>g.xmax)return false;
    return c.yAxis==='right'?y>=g.rmin&&y<=g.rmax:y>=g.ymin&&y<=g.ymax;
}
const markerLimit=120000;
function markerOverflow(model,cfg,curve,count,largest){
    const error=Object.assign(Error('packageSize'),{reason:'markerLimit',
        markerSeries:model.curves.indexOf(curve),markerCount:count,seriesMarkers:largest});
    // Scatter and weighted symbols are data in their own right. A shortcut
    // may only thin decorations on one connected line, never alter the data.
    const room=markerLimit-(count-largest);
    if(room<2||symbolsOnly(curve)||curve.radii)return error;
    const style=seriesStyle(curve),k=Math.max(.6,cfg.size/15);
    const diameter=(style.pointSize||5.2*k)+(style.pointStrokeWidth||1.65*k);
    const target=Math.min(room,Math.max(2,Math.floor(cfg.width/diameter)));
    // Use a multiple of the existing interval so previously skipped rows
    // stay skipped. Check missing rows before offering the one-click action.
    const stride=style.pointStride*Math.ceil(curve.x.length/style.pointStride/target);
    if(stride<=style.pointStride||stride>1000000)return error;
    let usable=0;
    for(let i=0;i<curve.x.length;i+=stride){
        if(Number.isFinite(curve.x[i])&&Number.isFinite(curve.y[i]))usable++;
    }
    if(usable>=2&&usable<=room)error.suggestedStride=stride;
    return error;
}

export function publicationRange(model,raw={},review) {
    const cfg=plotSettings(raw);
    const {guides=[]}=model;
    const curves=model.curves.filter(c=>c.visible!==false);
    if (!curves.length) fail('empty');
    if(curves.reduce((n,c)=>n+validateErrors(c),0)>50000)fail('errorLimit');
    // Empty slots in a sparsely sampled event series produce no SVG nodes.
    let markers=0,markerPad=0,lowX=Infinity,highX=-Infinity,largest=0,densest;
    const missed=[];
    const sides={};
    for (const [index,c] of curves.entries()) {
      if(c.yAxis!==undefined&&c.yAxis!=='left'&&c.yAxis!=='right')fail('ordinate');
      const key=c.yAxis==='right'?'r':'y';
      const side=sides[key]??={low:Infinity,high:-Infinity,pad:0};
      const style=seriesStyle(c),drawPoints=symbolsOnly(c)||style.markers;
      const x0=cfg.xmin===''?-Infinity:cfg.xmin,x1=cfg.xmax===''?Infinity:cfg.xmax;
      const y0=cfg[key+'min']===''?-Infinity:cfg[key+'min'],y1=cfg[key+'max']===''?Infinity:cfg[key+'max'];
      const inspect=review&&(x0!==-Infinity||x1!==Infinity||y0!==-Infinity||y1!==Infinity);
      const stride=c.errors?.stride??1;
      let total=0,samples=0,bars=0,clipX=false,clipY=false;
      // A row interval can miss every valid event, including after zooming.
      // Keep the full-series count for the restore budget, even outside the view.
      const checkScatter=review&&style.pointStride>1&&symbolsOnly(c);
      let count=0,eligible=0,inside=0,markedInside=false;
      const k=Math.max(.6,cfg.size/15),radius=style.pointSize?style.pointSize/2:(c.pointsOnly&&c.hollow?4:2.6)*k;
      const outline=(style.pointStrokeWidth||1.65*k)/2;
      if(drawPoints&&!c.radii)side.pad=Math.max(side.pad,radius+outline);
      for (let i=0;i<c.x.length;i++) {
        const x=c.x[i],y=c.y[i];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if(drawPoints&&(!c.radii||c.radii[i]>0)){
            const marked=i%style.pointStride===0;
            if(marked){
                count++;
                if(c.radii)side.pad=Math.max(side.pad,Math.min(32,c.radii[i])*k+outline);
            }
            if(checkScatter&&!markedInside){
                eligible++;
                if(x>=x0&&x<=x1&&y>=y0&&y<=y1){
                    inside++;
                    markedInside=marked;
                }
            }
        }
        const [xa,xb]=c.errors?.x?extents(c,'x',i):[x,x];
        const [ya,yb]=c.errors?.y?extents(c,'y',i):[y,y];
        if(inspect){
            // Automatic limits contain the complete extents. Only a manual
            // endpoint can crop data. Count during the existing bounds scan.
            total++;
            const outsideX=x<x0||x>x1,outsideY=y<y0||y>y1;
            const drawn=!!c.errors&&i%stride===0;
            const edgeX=drawn&&(xa<x0||xb>x1),edgeY=drawn&&(ya<y0||yb>y1);
            if(outsideX||outsideY)samples++;
            else if(edgeX||edgeY)bars++;
            if(outsideX||edgeX)clipX=true;
            if(outsideY||edgeY)clipY=true;
        }
        lowX=Math.min(xa,lowX);highX=Math.max(xb,highX);
        side.low=Math.min(ya,side.low);side.high=Math.max(yb,side.high);
      }
      markers+=count;
      if(inside&&!markedInside)missed.push({index:model.curves.indexOf(c),inside,extra:eligible-count});
      if(count>largest){largest=count;densest=c;}
      if(samples||bars){
          const axes=[...(clipX?['x']:[]),...(clipY?[key]:[])];
          review.push({index,label:c.label,alias:c.legendLabel,color:hex(c.color)?c.color:plotPalette[index%plotPalette.length],total,samples,bars,axes});
      }
      markerPad=Math.max(markerPad,side.pad);
    }
    if(markers>markerLimit)throw markerOverflow(model,cfg,densest,markers,largest);
    if (lowX===Infinity) fail('empty');
    for (const g of guides) if (Number.isFinite(g.x)&&(cfg.xScale!=='log10'||g.x>0)) {
        lowX=Math.min(lowX,g.x);highX=Math.max(highX,g.x);
    }
    const xbounds=axisBounds(cfg,'x',lowX,highX,
        curves.some(c=>c.errors||symbolsOnly(c)) ? .035 : 0,Math.max(.5,Math.abs(lowX)*.01));
    // Keep limits in data units independent of the marker size. Allow ink
    // overhang inside the frame only at an automatically chosen endpoint.
    const insets={},limits={};
    function add(key,bounds,span,pad){
        limits[key+'min']=bounds.min;
        limits[key+'max']=bounds.max;
        for(const [end,gap] of [['min',bounds.start],['max',bounds.end]])
            insets[key+end]=cfg[key+end]===''?Math.max(0,pad-gap*span*.4):0;
    }
    add('x',xbounds,cfg.width,markerPad);
    for(const [key,{low,high,pad}] of Object.entries(sides)){
        if(low===Infinity)fail(key==='r'?'rEmpty':'empty');
        add(key,axisBounds(cfg,key,low,high,.07,Math.max(.01,Math.abs(low)*.025)),cfg.height,pad);
    }
    const result={curves,...limits,insets};
    if(missed.length)result.skippedMarkers=missed.map(({index,inside,extra})=>({index,inside,canRestore:markers+extra<=markerLimit}));
    return result;
}
function axesSvg(cfg,g,xt,yt,rt,label){
    const {px,py,pr,left,top,w,h,extra}=g;
    const f=cfg.size,right=left+w,bottom=top+h,grids=[],marks=[],numbers=[],edges=[];
    const stroke=(kind,line=true)=>' stroke="'+cfg[kind+'Color']+'" stroke-width="'+cfg[kind+'Width']+'"'+(line?dashAttr(cfg[kind+'Style']):'');
    const path=(d,kind,dash=true)=>'<path d="'+d+'"'+stroke(kind,dash)+'/>';
    const grid=(pos,x,minor)=>{
        const kind=minor?'minorGrid':'grid';
        if(!cfg.grid||!cfg[kind+(x?'X':'Y')])return;
        grids.push(path(x?'M'+pos+' '+top+'v'+h:'M'+left+' '+pos+'h'+w,kind));
    };
    function tick(pos,axis,minor){
        const x=axis==='x';
        // Draw a single horizontal grid. The left scale takes precedence.
        if(axis!=='r'||!py)grid(pos,x,minor);
        const raw=minor?cfg.minorLength:cfg.tickLength;
        const len=raw===''?f*(minor ? .16 : .3):raw;
        if(!len)return;
        for(const [side,base,sign] of x?[['Bottom',bottom,1],['Top',top,-1]]:[['Left',left,-1],['Right',right,1]]){
            if(!x&&pr&&((axis==='r')!==(side==='Right')))continue;
            if(!cfg['tick'+side])continue;
            const from=base-(cfg.tickDirection==='out'?0:sign*len);
            const to=base+(cfg.tickDirection==='in'?0:sign*len);
            marks.push(path(x?'M'+pos+' '+from+'V'+to:'M'+from+' '+pos+'H'+to,'frame',false));
        }
    }
    for(const [axis,entries,project] of [['y',yt,py],['r',rt,pr],['x',xt,px]]){
        if(!project)continue;
        const x=axis==='x',n=cfg[axis+'Minor'];
        // Interpolate between actual adjacent tick marks, including a custom
        // high-symmetry path. Never invent labels at intermediate locations.
        if(n)for(let i=1;i<entries.length;i++){
            const a=project(entries[i-1].value),b=project(entries[i].value);
            const log=cfg[axis+'Scale']==='log10';
            for(let j=1;j<=n;j++)tick(a+(b-a)*minorPosition(log,entries[i-1].value,entries[i].value,j,n),axis,true);
        }
        for(const t of entries){
            const p=project(t.value);
            tick(p,axis,false);
            numbers.push(x?label(t.label,p,bottom+f*1.43+extra.bottom):
                axis==='r'?label(t.label,right+f*.55+extra.right,p+f*.34,'start'):
                label(t.label,left-f*.55-extra.left,p+f*.34,'end'));
        }
    }
    for(const [side,d] of [['Left','M'+left+' '+top+'v'+h],['Right','M'+right+' '+top+'v'+h],
        ['Top','M'+left+' '+top+'h'+w],['Bottom','M'+left+' '+bottom+'h'+w]]){
        if(cfg['frame'+side])edges.push(path(d,'frame'));
    }
    return grids.join('')+marks.join('')+edges.join('')+numbers.join('');
}
export function publicationSvg(model,raw={},onGeometry,options={}) {
    const cfg=plotSettings(raw);
    const {width,height,size:f,font,lineWidth,legend}=cfg;
    const {title='',note='',xLabel='',yLabel='',rLabel='',guides=[],regions=[]}=model;
    const review=onGeometry||options.warning?[]:undefined;
    const {curves,insets,skippedMarkers,...limits}=publicationRange(model,cfg,review);
    const {xmin,xmax,ymin,ymax,rmin,rmax}=limits;
    const fx=axisFraction(cfg,'x',xmin,xmax);
    const yCount=Math.min(10,Math.max(2,Math.floor(height/(f*5))));
    const yt=ymin===undefined?[]:axisTicks(cfg,'y',ymin,ymax,yCount,ticks);
    const rt=rmin===undefined?[]:axisTicks(cfg,'r',rmin,rmax,yCount,ticks);
    const major=cfg.tickLength===''?f*.3:cfg.tickLength,minor=cfg.minorLength===''?f*.16:cfg.minorLength;
    const extension=(active,sub)=>active&&cfg.tickDirection!=='in'?Math.max(0,major-.3*f,sub?minor-.3*f:0):0;
    const extra={left:extension(cfg.tickLeft&&yt.length,cfg.yMinor),right:extension(cfg.tickRight,rt.length?cfg.rMinor:cfg.yMinor),
        bottom:extension(cfg.tickBottom,cfg.xMinor),top:extension(cfg.tickTop,cfg.xMinor)};
    const margin=(entries,caption,space)=>(entries.length&&caption?2.7:1.1)*f+Math.max(0,...entries.map(t=>measure(t.label,f)))+space;
    const yMargin=margin(yt,yLabel,extra.left),rMargin=margin(rt,rLabel,extra.right);
    // Work on a copy. Margins, collision checks and minor ticks require
    // neighbours along the axis, independently of acquisition order.
    const pathTicks=!cfg.xstep && cfg.xTickMode!=='numeric' && model.axisAnnotations?.xTicks
        ?.filter(t=>Number.isFinite(t.value)&&t.value>=xmin&&t.value<=xmax)
        .sort((a,b)=>a.value-b.value);
    const lone=pathTicks?.length===1?pathTicks[0]:undefined;
    const nameMargin=lone?measure(lone.label,f)/2+.5*f:0;
    const pad={...insets,...options.sharedInsets};
    let xt,left,w;
    // Fit automatic numeric labels at their actual precision. Explicit steps
    // and high-symmetry path labels must never be silently changed or dropped.
    for(let count=Math.min(10,Math.max(2,Math.floor((width-yMargin-(rt.length?rMargin:0))/(f*6))));count>=1;count--){
        // A lone name (e.g. Γ on a partially labelled phonon path) is
        // a landmark, not a scale. Add automatic numbers where they fit.
        try{
            xt=pathTicks?.length>1?pathTicks:axisTicks(cfg,'x',xmin,xmax,count,ticks);
        }catch(e){
            // A pre-existing named axis may use a coarse number format.
            // Do not lose its only name if no numbers are distinguishable.
            if(!lone||e.message!=='xPrecision')throw e;
            if(count>1)continue;
            xt=[];
        }
        if(lone)xt=[...xt,lone].sort((a,b)=>a.value-b.value);
        left=Math.max(yMargin,nameMargin,measure((cfg.xReverse?xt.at(-1):xt[0]).label,f)/2+.5*f);
        const right=Math.max(rMargin,nameMargin,measure((cfg.xReverse?xt[0]:xt.at(-1)).label,f)/2+.5*f);
        w=width-left-right;
        const pixels=w-pad.xmin-pad.xmax;
        if(lone){
            xt=xt.filter(t=>t===lone||!overlapsX(t,lone,pixels,fx,f));
            if(xt.length===1&&count>1)continue;
        }
        if(cfg.xstep||pathTicks?.length>1||!crowdedX(xt,pixels,fx,f))break;
    }
    const inside=legend.startsWith('upper-');
    const lf=cfg.legendSize||f;
    const heading=typeof model.legendTitle==='string'?model.legendTitle.trim():'';
    const headingH=heading?lf*1.32:0;
    const names=curves.map(c=>{
        const prefix=rt.length&&yt.length?(c.yAxis==='right'?'→ ':'← '):'';
        const alias=typeof c.legendLabel==='string'?c.legendLabel.trim():'';
        return prefix+(alias||c.label||'');
    });
    const maxName=Math.max(...names.map(name=>measure(name,lf)));
    const automatic=Math.max(1,Math.floor(w/Math.max(8*lf,maxName+3.6*lf)));
    const header=(title ? 2.6 : 1.1)*f+extra.top;
    const footer=(2.45+(xLabel ? 1.42 : 0)+(note ? 1.45 : 0))*f+extra.bottom;
    const legendHeight=n=>(Math.ceil(curves.length/n)*1.46+.42)*lf+headingH;
    const available=height-header-footer;
    const minFrame=Math.max(110,4*f);
    let outsideColumns=Math.min(curves.length,automatic);
    if(legend!=='none'){
        // Reserve room for the estimated tick rows before shortening names
        // in an outside legend. Never override a chosen column count.
        const needed=(a,entries)=>{
            if(!entries.length)return 0;
            const padding=pad[a+'min']+pad[a+'max'];
            return Math.max(2*padding,padding+Math.min(entries.length-1,yCount)*1.15*f);
        };
        const minimum=Math.max(minFrame,needed('y',yt),needed('r',rt));
        if(available-legendHeight(outsideColumns)<minimum){
            const limit=Math.min(curves.length,Math.floor(w/(8*lf)));
            while(outsideColumns<limit&&available-legendHeight(outsideColumns)<Math.max(minimum,available/2))outsideColumns++;
        }
    }
    const columns=Math.min(curves.length,cfg.legendColumns||(inside?1:outsideColumns));
    const col=inside ? Math.min(w*(columns===1 ? .66 : .94)/columns,Math.max(maxName+3.8*lf,heading?(measure(heading,lf)+lf)/columns:0)) : w/columns;
    const legendW=col*columns;
    const legendH=legend==='none' ? 0 : legendHeight(columns);
    const top=header+(legend==='top' ? legendH : 0);
    const bottom=footer+(legend==='bottom' ? legendH : 0);
    const h=height-top-bottom;
    if(w<Math.max(100,5*f))fail('space');
    if(h<minFrame||inside&&legendH>h-.5*f||legend!=='none'&&col<3.6*lf){
        if((inside||cfg.legendColumns)&&legend!=='none'&&available-legendHeight(outsideColumns)>=minFrame&&w/outsideColumns>=3.6*lf)
            throw Object.assign(Error('space'),{legendRecovery:inside?'above':'columns'});
        fail('space');
    }
    const dataW=w-pad.xmin-pad.xmax;
    if(dataW<.5*w)fail('space');
    const x0=left+(cfg.xReverse?pad.xmax:pad.xmin);
    const px=x=>x0+fx(x)*dataW;
    function vertical(a,lo,hi,entries){
        if(lo===undefined)return;
        const min=pad[a+'min'],max=pad[a+'max'],dataH=h-min-max;
        if(dataH<.5*h)fail('space');
        const start=top+(cfg[a+'Reverse']?min:max),fraction=axisFraction(cfg,a,lo,hi);
        const project=v=>start+fraction(v)*dataH;
        fitVertical(entries,project,1.15*f,a,cfg[a+'step']);
        return project;
    }
    const py=vertical('y',ymin,ymax,yt),pr=vertical('r',rmin,rmax,rt);
    const legendX=legend==='upper-right' ? left+w-legendW-.28*f : left+(inside ? .28*f : 0);
    const legendY=legend==='top' ? top-extra.top-legendH-.38*f : legend==='bottom' ? height-legendH-(note ? 1.7 : .35)*f : top+.25*f;
    const keyBox={x:legendX,y:legendY,w:legendW,h:legendH,columns};
    const geometry={left,top,w,h,...limits,px,...(py?{py}:{}),...(pr?{pr}:{}),extra,
        ...(legend!=='none'?{keyBox}:{}),...(inside?{legendBox:keyBox}:{})};
    if (crowdedX(xt,dataW,fx,f)){
        const error=tickError('x','ticks');
        if(pathTicks?.length)error.reason='pathTicks';
        throw error;
    }
    const report=options.warning;
    const display=(kind,s,space,size)=>{
        const visible=fit(s,space,size);
        if (report && visible!==String(s??'')) report(kind);
        return visible;
    };
    const drawnNames=legend==='none'?[]:names.map(name=>display('legend',name,col-3.1*lf,lf));
    const drawnTitle=heading&&legend!=='none'?display('legendTitle',heading,legendW-.88*lf,lf):'';
    if(legend!=='none'){
        // Compare what is actually printed, keeping the left/right axis arrows.
        const seen=new Map(),shortened=[],duplicates=new Set();
        drawnNames.forEach((value,i)=>{
            if(value!==names[i])shortened.push(i);
            const key=value.trim().replace(/\s+/g,' ').normalize('NFC');
            if(seen.has(key))duplicates.add(seen.get(key)).add(i);
            else seen.set(key,i);
        });
        if(duplicates.size)report?.('legendDuplicate',duplicates.size);
        if(drawnTitle!==heading||shortened.length||duplicates.size)
            geometry.legendIssues={title:drawnTitle!==heading,shortened,duplicates:[...duplicates]};
    }
    if(skippedMarkers){
        geometry.skippedMarkers=skippedMarkers;
        report?.('skippedMarkers',skippedMarkers.length);
    }
    if(review?.length){
        const axes=['x','y','r'].filter(a=>review.some(row=>row.axes.includes(a)));
        const samples=review.reduce((n,row)=>n+row.samples,0),bars=review.reduce((n,row)=>n+row.bars,0);
        geometry.clipping={samples,bars,axes,series:review,dual:!!py&&!!pr};
        if(samples)report?.('samples',samples);
        if(bars)report?.('bars',bars);
    }
    const label=(s,x,y,a='middle',attr='')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+a+'" '+attr+'>'+escapeXml(s)+'</text>';
    geometry.references=projectReferences(model.references,geometry);
    const trace=referenceTrace(geometry);
    const color=(c,i)=>hex(c.color) ? c.color : plotPalette[i%plotPalette.length];
    const styles=curves.map(seriesStyle);
    const paths=curves.map((c,i)=>curveSvg({...c,color:color(c,i)},px,ordinate(geometry,c),Math.max(.6,f/15),
        {lineWidth,markers:styles[i].markers,clipWidth:width,trace}));
    const refs=referenceSvg(geometry,cfg,{measure,fit,label,report,trace});
    onGeometry?.(geometry);
    const ink='#18283e';
    const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">',
        '<title>'+escapeXml(title)+'</title><desc>'+escapeXml(note)+'</desc>',
        cfg.transparent ? '' : '<rect width="100%" height="100%" fill="white"/>',
        '<defs><clipPath id="plot"><rect x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'"/></clipPath></defs>',
        '<g font-family="'+font+',Microsoft YaHei,sans-serif" font-size="'+f+'" fill="'+ink+'">'];
    if (title) svg.push(label(display('title',title,width-f*2,1.3*f),width/2,1.55*f,'middle','font-size="'+(f*1.3)+'" font-weight="bold"'));
    svg.push(axesSvg(cfg,geometry,xt,yt,rt,label),
        label(display('xLabel',xLabel,w,f),left+w/2,top+h+f*2.97+extra.bottom),
        py?label(display('yLabel',yLabel,h,f),f*1.22,top+h/2,'middle','transform="rotate(-90 '+f*1.22+' '+(top+h/2)+')"'):'',
        pr?label(display('rLabel',rLabel,h,f),width-f*1.22,top+h/2,'middle','transform="rotate(90 '+(width-f*1.22)+' '+(top+h/2)+')"'):'',
        '<g clip-path="url(#plot)">',refs.under);
    if(options.areaBaseline)svg.push(signedAreaSvg(curves[0],options.areaBaseline,geometry));
    for (const r of regions) if (Number.isFinite(r.lo) && Number.isFinite(r.hi) && r.hi>r.lo) {
        if(r.hi<=xmin||r.lo>=xmax)continue;
        const a=px(Math.max(r.lo,xmin)),b=px(Math.min(r.hi,xmax));
        svg.push('<rect x="'+Math.min(a,b)+'" y="'+top+'" width="'+Math.abs(b-a)+'" height="'+h+'" fill="'+(hex(r.color) ? r.color : '#498ba5')+'" fill-opacity=".13"/>');
    }
    for (const g of guides) if (Number.isFinite(g.x)&&g.x>=xmin&&g.x<=xmax) svg.push('<path d="M'+px(g.x)+' '+top+'v'+h+'" stroke="'+(hex(g.color) ? g.color : '#8195ab')+'" stroke-dasharray="6 5"/>');
    for(const {value,color} of model.axisAnnotations?.vlines||[])if(Number.isFinite(value)&&value>=xmin&&value<=xmax)
        svg.push('<path d="M'+px(value)+' '+top+'v'+h+'" stroke="'+(hex(color)?color:'#687b94')+'" stroke-width="1.6" stroke-dasharray="7 6"/>');
    // Intrinsic guides (e.g. a band plot's Fermi level) follow the side
    // occupied by the original analysis, never a separate table overlay.
    if(model.axisAnnotations?.hlines?.length){
        const source=curves.filter(c=>!c.imported&&!c.overlay);
        const side=source.some(c=>c.yAxis!=='right')?'y':'r';
        const project=geometry['p'+side];
        if(source.length)for(const {value,color} of model.axisAnnotations.hlines){
            if(!Number.isFinite(value)||value<geometry[side+'min']||value>geometry[side+'max'])continue;
            svg.push('<path d="M'+left+' '+project(value)+'h'+w+'" stroke="'+(hex(color)?color:'#687b94')+'" stroke-width="1.6" stroke-dasharray="7 6"/>');
        }
    }
    curves.forEach((c,i)=>svg.push(uncertaintySvg(c,px,ordinate(geometry,c),color(c,i),styles[i].strokeWidth||lineWidth)));
    svg.push(...paths,refs.over,'</g>');
    if (legend!=='none') {
        const origin=legendY,start=legendX;
        if (inside||cfg.legendBorder) svg.push('<rect x="'+start+'" y="'+origin+'" width="'+legendW+'" height="'+legendH+
            '" fill="'+(inside?'white':'none')+'" fill-opacity=".89" rx="4"'+
            (cfg.legendBorder?' stroke="'+cfg.legendBorderColor+'" stroke-width="'+cfg.legendBorderWidth+'"':'')+'/>');
        if(drawnTitle)svg.push(label(drawnTitle,start+legendW/2,origin+lf,'middle',
            'fill="'+cfg.legendColor+'" font-size="'+lf+'" font-weight="bold"'));
        // The board can override only the ordering of legend entries. Keep
        // original curve indices for colors, data files and inset anchors.
        const requested=options.legendIndices;
        const legendIndices=Array.isArray(requested) && requested.length===curves.length &&
            new Set(requested).size===curves.length && requested.every(i=>Number.isInteger(i)&&i>=0&&i<curves.length)
            ? requested : legendOrder(curves);
        legendIndices.forEach((i,slot)=>{
            const c=curves[i],style=styles[i],x=start+col*(slot%columns)+lf*.38,y=origin+headingH+(1+Math.floor(slot/columns)*1.46)*lf;
            const width=style.strokeWidth||lineWidth;
            if(!symbolsOnly(c))svg.push('<path d="M'+x+' '+(y-lf*.3)+'h'+lf*1.9+'" stroke="'+color(c,i)+'" stroke-width="'+width+'"'+dashAttr(style.lineStyle)+'/>');
            svg.push(label(drawnNames[i],x+lf*2.4,y,'start',
                'fill="'+cfg.legendColor+'" font-size="'+lf+'"'+(cfg.legendBold?' font-weight="bold"':'')));
            const center=x+.95*lf,mid=y-.3*lf,r=lf*.42;
            if(c.errors?.y)svg.push('<path d="M'+center+' '+(mid-r)+'v'+r*2+' M'+(center-r/2)+' '+(mid-r)+'h'+r+' M'+(center-r/2)+' '+(mid+r)+'h'+r+'" stroke="'+color(c,i)+'" stroke-width="'+Math.max(.7,width*.7)+'"/>');
            if(c.errors?.x)svg.push('<path d="M'+(center-r)+' '+(mid-r/2)+'v'+r+' M'+(center+r)+' '+(mid-r/2)+'v'+r+'" stroke="'+color(c,i)+'" stroke-width="'+Math.max(.7,width*.7)+'"/>');
            if(style.markers||symbolsOnly(c)){
                const k=Math.max(.6,lf/15),symbolRadius=style.pointSize&&!c.radii?style.pointSize/2:
                    c.pointsOnly&&c.hollow?4*k:Math.max(2,lf*.16);
                svg.push(pointSymbol({...style,pointsOnly:c.pointsOnly,hollow:c.hollow},center,mid,Math.min(.52*lf,symbolRadius),color(c,i),k));
            }
        });
    }
    if (note) svg.push(label(display('note',note,width-2*f,f*.86),width/2,height-.6*f,'middle','font-size="'+f*.86+'" fill="#50667e"'));
    svg.push('</g></svg>');
    return svg.join('');
}

// The preview is an inert, contained image. Pick from the same clipped
// vertices and visible markers as the renderer, never from imported SVG.
export function pickPlotSetting({data,config:cfg,geometry:g},rect,clientX,clientY) {
    const scale=Math.min(rect.width/cfg.width,rect.height/cfg.height);
    if(!(scale>0))return;
    const x=(clientX-rect.left-rect.width/2)/scale+cfg.width/2;
    const y=(clientY-rect.top-rect.height/2)/scale+cfg.height/2;
    if(x<0||x>cfg.width||y<0||y>cfg.height)return;
    const {left,top,w,h,keyBox:b,px}=g;
    if(b&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h)return 'legend';
    const tol=6/scale,right=left+w,bottom=top+h;
    if(x>=left-tol&&x<=right+tol&&y>=top-tol&&y<=bottom+tol){
        if(Math.min(Math.abs(x-left),Math.abs(x-right),Math.abs(y-top),Math.abs(y-bottom))<=tol)return 'frameColor';
    }
    if(y<top)return data.title&&y<=2.1*cfg.size?'title':g.py?'ystep':'rstep';
    if(y>bottom){
        if(data.note&&y>=cfg.height-1.55*cfg.size)return 'note';
        return data.xLabel&&y>bottom+cfg.size*2+g.extra.bottom?'xLabel':'xstep';
    }
    if(x>right&&g.pr)return data.rLabel&&x>cfg.width-2.1*cfg.size?'rLabel':'rstep';
    if(x<left||x>right)return g.py?(data.yLabel&&x<2.1*cfg.size?'yLabel':'ystep'):'rstep';
    const tag=pickReference(g.references||[],x,y,tol,true);
    if(tag!==undefined)return 'reference-'+tag;
    let target='xmin',best=tol;
    for(const c of data.curves){
        if(c.visible===false)continue;
        const style={...seriesStyle(c),pointsOnly:c.pointsOnly,hollow:c.hollow};
        const half=(style.strokeWidth||cfg.lineWidth)/2;
        let prevX,prevY;
        const closer=(cx,cy,r)=>{
            const distance=Math.hypot(cx-x,cy-y)-r;
            if(distance<=best){best=distance;target=c;}
        };
        const vertex=(cx,cy,line)=>{
            if(line&&x>=Math.min(prevX,cx)-tol-half&&x<=Math.max(prevX,cx)+tol+half){
                const a=cx-prevX,b=cy-prevY,len=a*a+b*b;
                const t=len?Math.max(0,Math.min(1,((x-prevX)*a+(y-prevY)*b)/len)):0;
                closer(prevX+t*a,prevY+t*b,half);
            }
            prevX=cx;prevY=cy;
        };
        walkCurve(c,style,px,ordinate(g,c),Math.max(.6,cfg.size/15),style.markers,cfg.width,vertex,closer);
    }
    if(target==='xmin'){
        const hit=pickReference(g.references||[],x,y,tol);
        if(hit!==undefined)return 'reference-'+hit;
    }
    return target;
}
