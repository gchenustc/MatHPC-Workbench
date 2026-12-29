import {zipCrc32} from './batch.mjs';
import {dashAttr,pointSymbol,seriesStyle,symbolsOnly} from './plot-appearance.mjs';
import {saveReceipt} from './save-receipt.mjs';

const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
const ink='#18283e',grid='#d8e1eb';
const safeColor=color=>/^(?:#[\da-f]{3,8}|hsl\([\d.\s%,-]+\))$/i.test(color || '') ? color : '#457ac0';

// Normalize before multiplying by the canvas size. For opposite-sign
// extremes the full span can overflow even though both endpoints are finite.
function fraction(value,start,end) {
    const span=end-start;
    return Number.isFinite(span)?(value-start)/span:(value/2-start/2)/(end/2-start/2);
}

function paddedRange(lo,hi,pad) {
    return [Math.max(-Number.MAX_VALUE,lo-pad),Math.min(Number.MAX_VALUE,hi+pad)];
}

// Each label must still describe its position after formatting. Keep the
// usual short labels where possible. Omit a subdivision when no double can
// represent it closely enough, for example between adjacent timestamps.
function gridLabels(start,end,single) {
    if(single!==undefined)return ['','',String(single),'',''];
    const span=end-start;
    return Array.from({length:5},(_,i)=>{
        const t=i/4;
        const v=!i?start:i===4?end:Number.isFinite(span)?start+span*t:start*(1-t)+end*t;
        const matches=x=>Math.abs(fraction(x,start,end)-t)<.001;
        if(!matches(v))return '';
        const rounded=Number(v.toPrecision(7));
        return String(matches(rounded)?rounded:v);
    });
}

export function figureGeometry({curves,note='',guides=[]},{width=1600,height=940}={}) {
    if (![width,height].every(n=>Number.isSafeInteger(n) && n>=400 && n<=5000) || width*height>16e6)
        throw Error('图表尺寸须为 400–5000 像素，总像素须在 1600 万以内。');
    let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
    for (const {x,y} of curves) for (let i=0;i<x.length;i++) if (Number.isFinite(x[i]) && Number.isFinite(y[i])) {
        xmin=Math.min(xmin,x[i]); xmax=Math.max(xmax,x[i]); ymin=Math.min(ymin,y[i]); ymax=Math.max(ymax,y[i]);
    }
    if (!Number.isFinite(xmin)) throw Error('当前没有可导出的曲线。');
    for (const {x} of guides) if (Number.isFinite(x)) {xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);}
    const xSingle=xmin===xmax ? xmin : undefined;
    if (xSingle!==undefined) {
        [xmin,xmax]=paddedRange(xmin,xmax,Math.max(.5,Math.abs(xSingle)*.01));
    }
    else if (curves.some(c=>c.pointsOnly && c.hollow)) {
        const margin=Number.isFinite(xmax-xmin)?(xmax-xmin)*.035:xmax*.035-xmin*.035;
        [xmin,xmax]=paddedRange(xmin,xmax,margin);
    }
    const pad=ymax===ymin?Math.max(Math.abs(ymax)*.025,.01):
        Number.isFinite(ymax-ymin)?(ymax-ymin)*.07:ymax*.07-ymin*.07;
    const ySingle=ymin===ymax&&!Number.isFinite(Math.abs(ymax)+pad)?ymax:undefined;
    [ymin,ymax]=paddedRange(ymin,ymax,pad);
    const k=Math.max(1,width/1050),font=Math.round(15*k),titleSize=Math.round(23*k);
    const yTicks=gridLabels(ymax,ymin,ySingle),xTicks=gridLabels(xmin,xmax,xSingle);
    const left=Math.max(90*k,Math.min(width*.46,Math.max(...yTicks.map(label=>label.length))*font*.62+38*k));
    const right=Math.max(24*k,Math.min(width*.2,xTicks[4].length*font*.31+5*k));
    const colCount=Math.max(1,Math.floor((width-38*k)/(220*k)));
    const columns=Math.min(colCount,Math.max(1,curves.length));
    const legendRows=Math.ceil(curves.length/columns),legendStart=49*k;
    const top=legendStart+(legendRows+1)*22*k,bottom=(note ? 74 : 52)*k;
    const w=width-left-right,h=height-top-bottom;
    if (w<100 || h<110) throw Error('曲线较多，请提高画布高度或减少勾选的曲线。');
    const px=x=>left+(x===xSingle ? .5 : fraction(x,xmin,xmax))*w;
    const py=y=>top+(y===ySingle ? .5 : fraction(y,ymax,ymin))*h;
    return {xmin,xmax,xSingle,ymin,ymax,k,font,titleSize,xTicks,yTicks,left,right,columns,legendStart,top,w,h,px,py};
}

export function figureSvg(model,{width=1600,height=940,transparent=false}={}) {
    const {title,xLabel,yLabel,curves,note='',guides=[],regions=[]}=model;
    const {xmin,xmax,xSingle,k,font,titleSize,xTicks,yTicks,left,columns,legendStart,top,w,h,px,py}=figureGeometry(model,{width,height});
    const text=(value,x,y,anchor='start',extra='')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" '+extra+'>'+esc(value)+'</text>';
    const items=['<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">',
        '<title>'+esc(title)+'</title><desc>'+esc(note)+'</desc>',
        transparent ? '' : '<rect width="100%" height="100%" fill="white"/>',
        '<defs><clipPath id="plot"><rect x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'"/></clipPath></defs>',
        '<g font-family="Arial,system-ui,sans-serif" font-size="'+font+'" fill="'+ink+'">',
        text(title,20*k,31*k,'start','font-size="'+titleSize+'" font-weight="bold"')];
    const tidy=(label,max)=>String(label).length>max ? String(label).slice(0,max-1)+'…' : String(label);
    for (const [i,curve] of curves.entries()) {
        const x=20*k+i%columns*((width-38*k)/columns),y=legendStart+Math.floor(i/columns)*22*k;
        items.push(curve.pointsOnly && curve.hollow ?
            ring(x+8*k,y,k,safeColor(curve.color)) : '<line x1="'+x+'" x2="'+(x+17*k)+'" y1="'+y+'" y2="'+y+'" stroke="'+safeColor(curve.color)+'" stroke-width="'+(2*k)+'"/>',
            text(tidy(curve.label,Math.max(12,Math.floor(((width-38*k)/columns-30*k)/(font*.68)))),x+23*k,y+5*k));
    }
    const fitLabel=(label,room)=>label.length*font*.6<=room?'':'textLength="'+room+'" lengthAdjust="spacingAndGlyphs"';
    const labelWidth=Math.max(...xTicks.map(label=>label.length*font*.6))+8*k;
    const stride=labelWidth<=w/4?1:labelWidth<=w/2?2:4;
    for (let i=0;i<=4;i++) {
        const x=left+w*i/4,y=top+h*i/4;
        items.push('<path d="M '+x+' '+top+' V '+(top+h)+' M '+left+' '+y+' H '+(left+w)+'" stroke="'+grid+'" fill="none"/>');
        if(yTicks[i])items.push(text(yTicks[i],left-8*k,y+5*k,'end',fitLabel(yTicks[i],left-34*k)));
        if(xTicks[i]&&(i%stride===0||xSingle!==undefined)){
            const room=Math.min(w*stride/4,2*Math.min(x,width-x))-6*k;
            items.push(text(xTicks[i],x,top+h+23*k,'middle',fitLabel(xTicks[i],room)));
        }
    }
    items.push(text(xLabel,left+w/2,top+h+41*k,'middle'),
        text(yLabel,17*k,top+h/2,'middle','transform="rotate(-90 '+17*k+' '+(top+h/2)+')"'),
        '<g clip-path="url(#plot)">');
    for (const region of regions) if (Number.isFinite(region.lo) && Number.isFinite(region.hi) && region.hi>region.lo){
        const a=Math.max(xmin,region.lo),b=Math.min(xmax,region.hi);
        if(b<=a)continue;
        items.push('<rect x="'+px(a)+'" y="'+top+'" width="'+(px(b)-px(a))+'" height="'+h+
            '" fill="'+safeColor(region.color)+'" fill-opacity=".12"/>');
    }
    for (const guide of guides) if (Number.isFinite(guide.x)) items.push('<path d="M '+px(guide.x)+' '+top+' V '+(top+h)+
        '" stroke="'+safeColor(guide.color)+'" stroke-dasharray="6 5" fill="none"/>');
    for (const curve of curves) items.push(curveSvg(curve,px,py,k));
    items.push('</g>');
    if (note) items.push(text(tidy(note,Math.floor((width-35*k)/(font*.66))),left,height-13*k));
    items.push('</g></svg>');
    return items.join('');
}

export function ring(x,y,k,color) {
    return '<circle cx="'+x+'" cy="'+y+'" r="'+(4*k).toFixed(3)+'" fill="none" stroke="'+safeColor(color)+'" stroke-width="'+(1.65*k).toFixed(3)+'"/>';
}

// Reduce only the polyline to the first, last and extreme samples per pixel
// column. Markers have an independent row interval, including every row.
export function walkCurve(curve,style,px,py,k,showPoints,clipWidth,vertex,symbol) {
    const {x,y,gaps}=curve;
    const dots=symbolsOnly(style);
    let bucket=[],col=-1,open=false,coincident=true,last;
    function keep(point) {
        const x=px(point.x),y=py(point.y);
        if(!Number.isFinite(x)||!Number.isFinite(y)){finish();return;}
        vertex(x,y,open);
        if(open&&(last.x!==point.x||last.y!==point.y))coincident=false;
        open=true;last=point;
    }
    function dot(p) {
        const r=curve.radii ? Math.min(32,curve.radii[p.i])*k :
            style.pointSize ? style.pointSize/2 : (curve.pointsOnly&&curve.hollow?4:2.6)*k;
        if(r>0&&Number.isFinite(r)){
            const x=px(p.x),y=py(p.y);
            if(Number.isFinite(x)&&Number.isFinite(y))symbol(x,y,r);
        }
    }
    function flush() {
        for (const p of [...new Set(bucket)].sort((a,b)=>a.i-b.i)) keep(p);
        bucket=[];
    }
    function finish() {
        // A lone vertex or an entire run at one location draws no line.
        // Respect explicitly requested marker intervals when present.
        if (open && coincident && !showPoints) dot(last);
        coincident=true;open=false;
    }
    // Scatter distributions must never gain a connecting line. Weighted points
    // are sampled per row, even for overlapping x coordinates.
    if(dots||showPoints){
        const pad=Math.max(40*k,40);
        for(let i=0;i<x.length;i+=style.pointStride){
            if(!Number.isFinite(x[i])||!Number.isFinite(y[i]))continue;
            if(clipWidth && (px(x[i]) < -pad || px(x[i]) > clipWidth+pad))continue;
            dot({x:x[i],y:y[i],i});
        }
        if(dots)return;
    }
    for (let i=0;i<x.length;i++) {
        if (!Number.isFinite(x[i]) || !Number.isFinite(y[i]) || gaps?.[i]) {
            flush();finish();
            if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) continue;
        }
        const column=Math.floor(px(x[i]));
        const next=clipWidth ? Math.max(-1,Math.min(clipWidth+1,column)) : column;
        if (next!==col) {flush();col=next;}
        const point={i,x:x[i],y:y[i]};
        if (!bucket.length) bucket=[point,point,point,point];
        else {
            if (point.y<bucket[1].y) bucket[1]=point;
            if (point.y>bucket[2].y) bucket[2]=point;
            bucket[3]=point;
        }
    }
    flush();finish();
}

export function curveSvg(curve,px,py,k,{lineWidth=1.65*k,markers:showPoints=false,clipWidth,trace}={}) {
    const color=safeColor(curve.color);
    const style={...seriesStyle(curve),hollow:curve.hollow,pointsOnly:curve.pointsOnly};
    lineWidth=style.strokeWidth||lineWidth;
    const parts=[],markers=[];
    walkCurve(curve,style,px,py,k,showPoints,clipWidth,
        (x,y,open)=>{trace?.vertex(x,y,open);parts.push((open?'L':'M')+x.toFixed(2)+' '+y.toFixed(2));},
        (x,y,r)=>{trace?.point(x,y);markers.push(pointSymbol(style,x,y,r,color,k));});
    if(symbolsOnly(style))return markers.join('');
    return '<path d="'+parts.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="'+lineWidth+'"'+
        dashAttr(style.lineStyle)+'/>'+markers.join('');
}

// The visible footer is intentionally abbreviated for small charts. Store its
// full UTF-8 text as a standard uncompressed PNG iTXt chunk before IEND.
export function annotatePng(blob,description) {
    const bytes=new TextEncoder().encode('iTXtDescription\0\0\0\0\0'+description);
    const size=new DataView(new ArrayBuffer(4)),crc=new DataView(new ArrayBuffer(4));
    size.setUint32(0,bytes.length-4);
    crc.setUint32(0,zipCrc32(bytes));
    return new Blob([blob.slice(0,-12),size,bytes,crc,blob.slice(-12)],{type:'image/png'});
}

export async function makeFigure(model,settings,doc=document) {
    const svg=model.renderSvg ? model.renderSvg(settings) : figureSvg(model,settings);
    if (settings.format==='pdf') return {format:'pdf',text:svg,width:settings.width,height:settings.height};
    if (settings.format==='svg') return {format:'svg',text:svg};
    const source=new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(source);
    try {
        const image=doc.createElement('img');
        await new Promise((resolve,reject)=>{
            image.onload=resolve;image.onerror=()=>reject(Error('无法生成图表。'));image.src=url;
        });
        const canvas=doc.createElement('canvas');canvas.width=settings.width;canvas.height=settings.height;
        canvas.getContext('2d').drawImage(image,0,0);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(result=>result ? resolve(result) : reject(Error('无法生成 PNG。')),'image/png'));
        return {format:'png',blob:model.analysisRecord && model.note ? annotatePng(blob,model.note) : blob};
    } finally {URL.revokeObjectURL(url);}
}

export function figureStudioButton(doc,model,save) {
    const caption=doc.defaultView.rdtLocale?.text?.('科研绘图') || '科研绘图';
    const button=Object.assign(doc.createElement('button'),{type:'button',textContent:caption,className:'rs-studio-open',hidden:!save});
    if(button.dataset)button.dataset.glyph='chart';
    let opening=false;
    button.onclick=async()=>{
        if (opening) return;
        opening=true;
        try {
            const {showFigureStudio}=await import('./figure-studio.mjs');
            if (button.isConnected && !button.disabled) showFigureStudio(doc,model(),save,button.closest('dialog') || doc.body);
        } finally {opening=false;}
    };
    return button;
}

// Older plot destinations use a negative cancellation flag to confirm saving.
export function figureSaveReceipt(reply,tr=zh=>zh) {
    const result=saveReceipt(reply,tr);
    if(result==='requested'&&(reply?.cancelled===false||reply?.canceled===false))return 'saved';
    return result;
}

export function figureSaveMessage(reply,tr=zh=>zh,{changed=false,provenance=false}={}) {
    const result=figureSaveReceipt(reply,tr);
    if(result==='cancelled')return provenance?
        tr('已取消来源记录导出。','Provenance save cancelled.'):tr('已取消保存。','Save cancelled.');
    let receipt;
    if(result==='download')receipt=tr('已请求下载，请在浏览器中确认。','Download requested. Check your browser.');
    else if(result==='requested')receipt=provenance?tr('已提交来源记录导出请求。','Provenance export requested.'):
        tr('已提交图表导出请求。','Plot export requested.');
    else receipt=provenance?tr('已保存来源记录。','Provenance saved.'):tr('已保存图表。','Plot saved.');
    return changed?receipt+tr('本次导出未包含后续修改。',' Later edits are not included.'):receipt;
}

export function mountFigureExport(doc,model,save,{studio=true,tr}={}) {
    const box=doc.createElement('details');box.className='rdt-figure-export';
    if (!save) {box.hidden=true;return box;}
    const formats=doc.defaultView.rdtNative?.saveAnalysisPdf ? ['PNG','SVG','PDF'] : ['PNG','SVG'];
    const title=doc.createElement('summary'),labels=[];
    function labelText(node,zh,en) {
        const refresh=()=>{node.textContent=tr ? tr(zh,en) : zh;};
        labels.push(refresh);refresh();
    }
    box.refreshFigureLanguage=()=>{for (const refresh of labels) refresh();};
    labelText(title,'导出图表 '+formats.join(' / '),'Export figure '+formats.join(' / '));
    const tools=doc.createElement('div');tools.className='rdt-figure-controls';
    const format=doc.createElement('select');
    for (const name of formats) format.append(Object.assign(doc.createElement('option'),{value:name.toLowerCase(),textContent:name}));
    const width=Object.assign(doc.createElement('input'),{type:'number',min:400,max:5000,value:'1600'});
    const height=Object.assign(doc.createElement('input'),{type:'number',min:400,max:5000,value:'940'});
    const transparent=Object.assign(doc.createElement('input'),{type:'checkbox'});
    function field(text,node,en) {
        const label=doc.createElement('label'),span=doc.createElement('span');
        labelText(span,text,en);label.append(span,node);return label;
    }
    const go=Object.assign(doc.createElement('button'),{type:'button'});
    labelText(go,'保存图表','Save figure');
    if(go.dataset)go.dataset.glyph='save';
    const status=doc.createElement('p');status.setAttribute('role','status');
    const options=()=>({format:format.value,width:width.valueAsNumber,height:height.valueAsNumber,transparent:transparent.checked});
    tools.oninput=()=>{status.textContent='';};
    go.onclick=async()=>{
        if(go.disabled||box.isConnected===false)return;
        go.disabled=true;status.textContent='';
        try {
            const data=model();
            if (!data) throw Error(tr ? tr('请先计算或勾选要导出的曲线。','Calculate or select curves before exporting.') : '请先计算或勾选要导出的曲线。');
            const initial=options(),kind=data.kind;
            const payload=await makeFigure(data,initial,doc);
            if(box.isConnected===false)return;
            const reply=await save({...payload,kind});
            if(box.isConnected===false)return;
            const current=options(),changed=Object.keys(initial).some(k=>initial[k]!==current[k]);
            status.textContent=figureSaveMessage(reply,tr,{changed});
        } catch (error) {if(box.isConnected!==false)status.textContent=error?.message||String(error);}
        finally {go.disabled=false;}
    };
    tools.append(field('图表格式',format,'Format'),field('宽度 (px)',width,'Width (px)'),
        field('高度 (px)',height,'Height (px)'),field('图表透明背景',transparent,'Transparent background'),go);
    if (studio) tools.append(figureStudioButton(doc,model,save));
    box.append(title,tools,status);return box;
}
