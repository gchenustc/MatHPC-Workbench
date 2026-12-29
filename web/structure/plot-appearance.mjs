// This is the shared allowlist for editable styles, not a copy of the analysis
// model. A plot template must never contain labels, source paths or samples.
export const strokes=['solid','dashed','dotted','dashdot'];
export const symbols=['circle','square','diamond','triangle','cross'];
export const defaultAppearance={
    frameColor:'#18283e',frameWidth:1.4,frameStyle:'solid',
    frameLeft:true,frameRight:true,frameBottom:true,frameTop:true,
    tickLeft:true,tickRight:false,tickBottom:true,tickTop:false,tickDirection:'out',
    tickLength:'',minorLength:'',xMinor:0,yMinor:0,
    gridX:true,gridY:true,gridColor:'#dae1ea',gridWidth:1,gridStyle:'solid',
    minorGridX:false,minorGridY:false,minorGridColor:'#e4e9f0',minorGridWidth:.75,minorGridStyle:'dotted',
    legendColumns:0,legendBorder:false,legendBorderColor:'#94a3b8',legendBorderWidth:1,
    legendColor:'#18283e',legendSize:'',legendBold:false
};
const fail=code=>{throw Error(code);};
const hex=value=>typeof value==='string' && /^#[a-f\d]{6}$/i.test(value);
const choice=(value,values)=>values.includes(value)?value:fail('style');
const bounded=(v,lo,hi,code,integer=false)=>Number.isFinite(v)&&v>=lo&&v<=hi&&(!integer||Number.isInteger(v))?v:fail(code);
const color=c=>hex(c)?c:fail('style');
const flag=v=>typeof v==='boolean'?v:fail('style');
const optional=(v,lo,hi,code)=>v===''?'':bounded(v,lo,hi,code);

export function plotAppearance(raw){
    const o={...defaultAppearance};
    for(const k of Object.keys(o)){
        if(raw[k]===undefined)continue;
        const v=raw[k];
        if(typeof o[k]==='boolean')o[k]=flag(v);
        else if(k.endsWith('Color'))o[k]=color(v);
        else if(k.endsWith('Style'))o[k]=choice(v,strokes);
        else if(k.endsWith('Width'))o[k]=bounded(v,.25,24,'sizes');
        else if(k==='tickDirection')o[k]=choice(v,['in','out','both']);
        else if(k==='xMinor'||k==='yMinor')o[k]=bounded(v,0,9,'minorTicks',true);
        else if(k==='tickLength'||k==='minorLength')o[k]=optional(v,0,40,'minorTicks');
        else if(k==='legendColumns')o[k]=bounded(v,0,8,'legendStyle',true);
        else if(k==='legendSize')o[k]=optional(v,8,80,'legendStyle');
    }
    return o;
}

export function seriesStyle(c){
    const lineStyle=choice(c.lineStyle??(c.dash?'dashed':'solid'),[...strokes,'none']);
    return {
        lineStyle,dash:lineStyle==='dashed',strokeWidth:optional(c.strokeWidth??'',.25,24,'sizes'),
        // Markers is the preference for connected lines. Scatter always draws
        // symbols, even when this preference is off.
        markers:c.markers===true,
        pointSize:optional(c.pointSize??'',1,64,'symbolStyle'),
        pointShape:choice(c.pointShape??'circle',symbols),
        pointFill:choice(c.pointFill??'auto',['auto','series','none','white','custom']),
        pointFillColor:color(c.pointFillColor??'#ffffff'),
        pointStroke:choice(c.pointStroke??'auto',['auto','series','custom']),
        pointStrokeColor:color(c.pointStrokeColor??'#18283e'),
        pointStrokeWidth:optional(c.pointStrokeWidth??'',.25,12,'symbolStyle'),
        pointStride:bounded(c.pointStride??1,1,1000000,'symbolStyle',true),
        legendRank:bounded(c.legendRank??0,0,1000000,'legendStyle',true)
    };
}
export const symbolsOnly=c=>c.pointsOnly===true||c.lineStyle==='none';

// The counter and the action must agree even after a series is hidden or
// changes mode. Automatic diameters can differ across marker types.
export function sizeSyncPlan(curves,source,key){
    const line=key==='strokeWidth';
    const usesSize=c=>c.visible!==false&&(line?!symbolsOnly(c):
        key==='pointSize'&&!c.radii&&(symbolsOnly(c)||c.markers===true));
    if(!source||!curves.includes(source)||!usesSize(source))return {available:false,explicit:false,targets:[]};
    const peers=curves.filter(c=>c!==source&&usesSize(c));
    const value=source[key];
    const explicit=Number.isFinite(value)&&(line?value>=.25&&value<=24:value>=1&&value<=64);
    return {available:peers.length>0,explicit,targets:explicit?peers.filter(c=>c[key]!==value):[]};
}

export function legendOrder(curves){
    return curves.map((_,i)=>i).sort((a,b)=>(curves[a].legendRank||0)-(curves[b].legendRank||0)||a-b);
}
export function dashAttr(style){
    const dash=style==='dashed'?'7 5':style==='dotted'?'2 4':style==='dashdot'?'9 4 2 4':'';
    return dash?' stroke-dasharray="'+dash+'"':'';
}
// The size of a weighted dot carries physical information. Do not replace it
// with a fixed template diameter or draw it at all when its weight is zero.
export function pointSymbol(c,x,y,r,ink,k){
    if(!Number.isFinite(r)||r<=0||!Number.isFinite(x)||!Number.isFinite(y))return '';
    const open=c.pointFill==='none'||(c.pointFill==='auto'&&c.pointsOnly&&c.hollow);
    const fill=open?'none':c.pointFill==='custom'?c.pointFillColor:c.pointFill==='white'?'white':ink;
    const outline=c.pointStroke==='custom'?c.pointStrokeColor:ink;
    const stroke=open||c.pointShape==='cross'||c.pointStroke!=='auto'||fill!==ink||c.pointStrokeWidth!=='';
    const thickness=c.pointStrokeWidth||((open?1.65:1)*k).toFixed(3);
    const attrs=' fill="'+fill+'"'+(stroke?' stroke="'+outline+'" stroke-width="'+thickness+'" stroke-linejoin="round"':'')+'/>';
    const fmt=n=>n.toFixed(3),cx=x.toFixed(2),cy=y.toFixed(2);
    if(c.pointShape==='square')return '<rect x="'+fmt(x-r)+'" y="'+fmt(y-r)+'" width="'+fmt(2*r)+'" height="'+fmt(2*r)+'"'+attrs;
    if(c.pointShape==='cross')return '<path d="M'+fmt(x-r)+' '+cy+'h'+fmt(2*r)+' M'+cx+' '+fmt(y-r)+'v'+fmt(2*r)+'"'+attrs;
    if(c.pointShape==='diamond'||c.pointShape==='triangle'){
        const p=c.pointShape==='diamond'?[[0,-1],[1,0],[0,1],[-1,0]]:[[0,-1],[1,1],[-1,1]];
        return '<polygon points="'+p.map(([dx,dy])=>fmt(x+dx*r)+','+fmt(y+dy*r)).join(' ')+'"'+attrs;
    }
    return '<circle cx="'+cx+'" cy="'+cy+'" r="'+fmt(r)+'"'+attrs;
}
