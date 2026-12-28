import {zipCrc32} from './batch.mjs';

const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
const number=n=>String(Number(n.toPrecision(7)));
const ink='#18283e',grid='#d8e1eb';
const safeColor=color=>/^(?:#[\da-f]{3,8}|hsl\([\d.\s%,-]+\))$/i.test(color || '') ? color : '#457ac0';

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
    if (xSingle!==undefined) {xmin-=.5;xmax+=.5;}
    else if (curves.some(c=>c.pointsOnly && c.hollow)) {
        const margin=(xmax-xmin)*.035;
        xmin-=margin;xmax+=margin;
    }
    const pad=(ymax-ymin)*.07 || Math.max(Math.abs(ymax)*.025,.01);
    ymin-=pad;ymax+=pad;
    const k=Math.max(1,width/1050),font=Math.round(15*k),titleSize=Math.round(23*k);
    const yTicks=Array.from({length:5},(_,i)=>number(ymax-(ymax-ymin)*i/4));
    const left=Math.max(90*k,Math.max(...yTicks.map(label=>label.length))*font*.62+38*k),right=24*k;
    const colCount=Math.max(1,Math.floor((width-38*k)/(220*k)));
    const columns=Math.min(colCount,Math.max(1,curves.length));
    const legendRows=Math.ceil(curves.length/columns),legendStart=49*k;
    const top=legendStart+(legendRows+1)*22*k,bottom=(note ? 74 : 52)*k;
    const w=width-left-right,h=height-top-bottom;
    if (w<100 || h<110) throw Error('曲线较多，请提高画布高度或减少勾选的曲线。');
    const px=x=>left+(x-xmin)*w/(xmax-xmin),py=y=>top+(ymax-y)*h/(ymax-ymin);
    return {xmin,xmax,xSingle,ymin,ymax,k,font,titleSize,yTicks,left,right,columns,legendStart,top,w,h,px,py};
}

export function figureSvg(model,{width=1600,height=940,transparent=false}={}) {
    const {title,xLabel,yLabel,curves,note='',guides=[],regions=[]}=model;
    const {xmin,xmax,xSingle,k,font,titleSize,yTicks,left,columns,legendStart,top,w,h,px,py}=figureGeometry(model,{width,height});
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
    for (let i=0;i<=4;i++) {
        const x=left+w*i/4,y=top+h*i/4;
        items.push('<path d="M '+x+' '+top+' V '+(top+h)+' M '+left+' '+y+' H '+(left+w)+'" stroke="'+grid+'" fill="none"/>',
            text(yTicks[i],left-8*k,y+5*k,'end'));
        if (xSingle===undefined || i===2) items.push(text(number(xSingle ?? xmin+(xmax-xmin)*i/4),x,top+h+20*k,'middle'));
    }
    items.push(text(xLabel,left+w/2,top+h+41*k,'middle'),
        text(yLabel,17*k,top+h/2,'middle','transform="rotate(-90 '+17*k+' '+(top+h/2)+')"'),
        '<g clip-path="url(#plot)">');
    for (const region of regions) if (Number.isFinite(region.lo) && Number.isFinite(region.hi) && region.hi>region.lo)
        items.push('<rect x="'+px(region.lo)+'" y="'+top+'" width="'+(px(region.hi)-px(region.lo))+'" height="'+h+
            '" fill="'+safeColor(region.color)+'" fill-opacity=".12"/>');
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

// Both the quick export and the studio preserve the first, last and extreme samples
// per pixel column, in source order. Never bridge a gap or discard a single point.
export function curveSvg(curve,px,py,k,{lineWidth=1.65*k,markers:showPoints=false,clipWidth}={}) {
    const {x,y,gaps}=curve,color=safeColor(curve.color);
    const parts=[],markers=[];
    let bucket=[],col=-1,open=false,segmentCount=0,last;
    function keep(point) {
        if(!Number.isFinite(px(point.x))||!Number.isFinite(py(point.y))){finish();return;}
        parts.push((open ? 'L' : 'M')+px(point.x).toFixed(2)+' '+py(point.y).toFixed(2));
        if (showPoints && !curve.radii) markers.push(dot(point));
        open=true;segmentCount++;last=point;
    }
    function dot(p) {
        if (curve.pointsOnly && curve.hollow) return ring(px(p.x).toFixed(2),py(p.y).toFixed(2),k,color);
        const size=curve.radii ? curve.radii[p.i] : 2.6;
        if(!Number.isFinite(size)||size<=0)return '';
        return '<circle cx="'+px(p.x).toFixed(2)+'" cy="'+py(p.y).toFixed(2)+'" r="'+(Math.min(32,size)*k).toFixed(3)+'" fill="'+color+'"/>';
    }
    function flush() {
        for (const p of [...new Set(bucket)].sort((a,b)=>a.i-b.i)) keep(p);
        bucket=[];
    }
    function finish() {
        if (segmentCount===1 && !showPoints) markers.push(dot(last));
        segmentCount=0;open=false;
    }
    // Scatter distributions must never gain a connecting line. Weighted points
    // are sampled per row, even for overlapping x coordinates.
    if(curve.pointsOnly || showPoints&&curve.radii){
        for(let i=0;i<x.length;i++){
            if(!Number.isFinite(x[i])||!Number.isFinite(y[i]))continue;
            if(clipWidth && (px(x[i]) < -40*k || px(x[i]) > clipWidth+40*k))continue;
            markers.push(dot({x:x[i],y:y[i],i}));
        }
        if(curve.pointsOnly)return markers.join('');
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
    return '<path d="'+parts.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="'+lineWidth+'"'+
        (curve.dash ? ' stroke-dasharray="7 5"' : '')+'/>'+markers.join('');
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
    go.onclick=async()=>{
        go.disabled=true;status.textContent='';
        try {
            const data=model();
            if (!data) throw Error(tr ? tr('请先计算或勾选要导出的曲线。','Calculate or select curves before exporting.') : '请先计算或勾选要导出的曲线。');
            const result=await save({...await makeFigure(data,{format:format.value,width:width.valueAsNumber,height:height.valueAsNumber,
                transparent:transparent.checked},doc),kind:data.kind});
            status.textContent=result?.cancelled ? (tr ? tr('已取消保存。','Save cancelled.') : '已取消保存。')
                : (tr ? tr('已保存图表。','Figure saved.') : '已保存图表。');
        } catch (error) {status.textContent=error.message;}
        finally {go.disabled=false;}
    };
    tools.append(field('图表格式',format,'Format'),field('宽度 (px)',width,'Width (px)'),
        field('高度 (px)',height,'Height (px)'),field('图表透明背景',transparent,'Transparent background'),go);
    if (studio) tools.append(figureStudioButton(doc,model,save));
    box.append(title,tools,status);return box;
}
