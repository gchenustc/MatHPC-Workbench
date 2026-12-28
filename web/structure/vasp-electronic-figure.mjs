import {dosValue,dosOffset} from './vasp-electronic-series.mjs';
import {referenceComments,referenceWarning} from './vasp-reference-health.mjs';
import {orbitalLabel,projectionInk} from './orbital-map.mjs';

const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
const fmt=n=>Number.isFinite(n) ? String(Number(n.toPrecision(9))) : '';
const xml=n=>Number(n.toFixed(2));
const color=(value,fallback='#2472b8')=>/^#[a-f0-9]{6}$/i.test(value) ? value : fallback;
const palette=['#2472b8','#e07636','#267f70','#a05db5','#aa4f68'];
const tick=n=>String(Number(n.toPrecision(5)));
const tidy=(s,n)=>String(s || '').length>n ? String(s).slice(0,n-1)+'…' : String(s || '');
const clean=s=>String(s ?? '').replace(/[\r\n\t]/g,' ');
const glyphWidth=char=>/^[ilI1 .·|/-]$/.test(char) ? .34 : /^[mwMW@]$/.test(char) ? 1 :
    /^[\x20-\x7e]$/.test(char) ? .69 : 1;

function fitLegend(label,width,font) {
    const chars=Array.from(label),limit=width/font;
    const size=chars.reduce((total,char)=>total+glyphWidth(char),0);
    if (size<=limit) return label;
    let prefix='',suffix='',remaining=limit-1,index=chars.length-1;
    const suffixLimit=Math.max(0,remaining*.62);
    let suffixWidth=0;
    while (index>=0 && suffixWidth+glyphWidth(chars[index])<=suffixLimit) {
        const char=chars[index--];
        suffix=char+suffix;
        suffixWidth+=glyphWidth(char);
    }
    remaining-=suffixWidth;
    for (const char of chars.slice(0,index+1)) {
        remaining-=glyphWidth(char);
        if (remaining<0) break;
        prefix+=char;
    }
    return prefix.trimEnd()+'…'+suffix.trimStart();
}
const spinName=(s,count)=>count===2 ? (s ? 'down' : 'up') : 'total';

// Sample the plotted quantity, not every Nth row. Keep a bucket's ends and
// both extrema in source order. A clipped band also needs the extrema still
// inside the window, which can be hidden by a much larger off-screen peak.
function sampleTrace(first,end,span,value,emit,{gaps,lo=-Infinity,hi=Infinity,weight}={}) {
    if (span===1) {
        for (let i=first;i<end;i++) emit(i);
        return;
    }
    const keep=[];
    for (let i=first;i<end;) {
        const until=Math.min(end,i+span);
        let j=i,min=i,max=i,low=-1,high=-1,peak=-1,strength=.001;
        for (;j<until && (j===i || !gaps?.[j]);j++) {
            const v=value(j);
            if (v<value(min)) min=j;
            if (v>value(max)) max=j;
            if (v<lo || v>hi) continue;
            if (low<0 || v<value(low)) low=j;
            if (high<0 || v>value(high)) high=j;
            if (weight && weight(j)>strength) {peak=j;strength=weight(j);}
        }
        keep.length=0;
        keep.push(i,j-1,min,max,low,high,peak);
        keep.sort((a,b)=>a-b);
        for (let p=0;p<keep.length;p++) if (keep[p]>=0 && keep[p]!==keep[p-1]) emit(keep[p]);
        i=j;
    }
}

function bandSampler({band,path,reference},s,lo,hi,projection) {
    const {nk,nb}=band,values=band.energies[s],offset=reference.offset;
    let count=nk*nb,visible;
    // Allocate the per-spin plot budget to bands that can reach the crop.
    if (count>115000) {
        visible=new Uint8Array(nb);
        for (let i=0;i<values.length;i++) {
            const e=values[i]-offset;
            visible[i%nb]|=e<lo ? 1 : e>hi ? 2 : 3;
        }
        count=nk*visible.reduce((n,mask)=>n+(mask===3),0);
    }
    const span=count>115000 ? Math.ceil(4*count/115000) : 1;
    const gaps=path.kind==='line' ? path.gaps : undefined;
    const a=projection?.weights[s],other=projection?.other?.weights[s];
    return (b,draw)=>{
        if (visible && visible[b]!==3) return;
        const weight=a ? k=>a[k*nb+b]+(other?.[k*nb+b] || 0) : undefined;
        sampleTrace(0,nk,span,k=>values[k*nb+b]-offset,draw,{gaps,lo,hi,weight});
    };
}

export function electronicPlotGeometry(model,width,height) {
    const activeBand=Boolean(model.band),activeDos=model.dos.length>0;
    const {energy:[lo,hi]}=model;
    const ratio=Math.max(.7,Math.min(4,width/1050,height/630));
    const left=103*ratio,right=36*ratio,w=width-left-right,top=95*ratio;
    const legendsPerRow=Math.max(2,Math.min(5,Math.floor(w/(132*ratio))));
    const legendCount=model.dos.length+(activeBand ? (model.style.spin==='all' ? model.band.spin : 1) : 0)+
        (model.bandOverlay ? (model.style.spin==='all' ? model.bandOverlay.band.spin : 1) : 0);
    const bottom=(88+Math.max(0,Math.ceil(legendCount/legendsPerRow)-1)*16)*ratio,h=height-top-bottom;
    const spacing=activeBand && activeDos ? 29*ratio : 0;
    const bandWidth=activeBand ? (activeDos ? (w-spacing)*.68 : w) : 0;
    const dosX=left+bandWidth+spacing,dosWidth=w-bandWidth-spacing;
    const y=energy=>top+h*(hi-energy)/(hi-lo);
    const energyAt=screenY=>hi-(screenY-top)*(hi-lo)/h;
    const ks=model.path?.positions,first=ks?.[0],last=ks?.at(-1);
    const bandX=value=>last===first ? left+bandWidth/2 : left+bandWidth*(value-first)/(last-first);
    const kAt=screenX=>first+(last-first)*(screenX-left)/bandWidth;
    let min=0,max=0;
    for (const row of model.dos) for (let i=0;i<row.energy.length;i++) {
        const offset=dosOffset(row,model),e=row.energy[i]-offset;
        if (e<lo && (i===row.energy.length-1 || row.energy[i+1]-offset<lo) ||
            e>hi && (!i || row.energy[i-1]-offset>hi)) continue;
        const v=dosValue(row,i);min=Math.min(min,v);max=Math.max(max,v);
    }
    if (max===min) max=min+1;
    // Flat traces at either extreme otherwise coincide with the plot frame.
    // Inset coordinates only, so labels, sample values and DAT keep their scale.
    const inset=Math.min(dosWidth*.08,Math.max((3+(model.style.line || 1.5)/2)*ratio,dosWidth*.015));
    const densityX=value=>dosX+inset+(dosWidth-2*inset)*(value-min)/(max-min);
    return {activeBand,activeDos,ratio,top,left,w,h,bandWidth,dosX,dosWidth,legendsPerRow,y,energyAt,kAt,bandX,
        densityX,densityMin:min,densityMax:max};
}

export function electronicFigure(model,{width=1600,height=940,transparent=false}={}) {
    if (![width,height].every(n=>Number.isSafeInteger(n)&&n>=400&&n<=5000)||width*height>16000000)
        throw Error('图表尺寸须为 400–5000 像素，总像素须在 1600 万以内。');
    const {band,path,dos,reference,energy:[lo,hi],style,projection,edges}=model;
    const {activeBand,activeDos,ratio,top,left,w,h,bandWidth,dosX,dosWidth,legendsPerRow,y,bandX,
        densityX,densityMin,densityMax}=electronicPlotGeometry(model,width,height);
    if (!activeBand && !activeDos) throw Error('请先读取能带或 DOS 数据。');
    if (h<100 || w<100) throw Error('曲线较多，请增加图表高度或减少显示的曲线。');
    const font=(style.font||15)*ratio,stroke=style.line*ratio,ink='#17283c',muted='#52667d',grid='#d9e3ed';
    const text=(s,x,y,anchor='start',size=font,extra='')=>'<text x="'+xml(x)+'" y="'+xml(y)+'" text-anchor="'+anchor+'" font-size="'+xml(size)+'" '+extra+'>'+esc(s)+'</text>';
    const line=(x1,y1,x2,y2,c,weight=ratio,dash='')=>'<path d="M '+xml(x1)+' '+xml(y1)+' L '+xml(x2)+' '+xml(y2)+'" fill="none" stroke="'+c+'" stroke-width="'+xml(weight)+'"'+(dash ? ' stroke-dasharray="'+dash+'"' : '')+'/>';
    const rect=(x,y,w,h,c)=>'<rect x="'+xml(x)+'" y="'+xml(y)+'" width="'+xml(w)+'" height="'+xml(h)+'" fill="'+c+'"/>';
    const comparisonZero=model.bandOverlay?.reference;
    const tr=value=>globalThis.rdtLocale?.text?.(value) ?? value;
    const projected=activeBand && projectionInk(projection,style);
    const zeroText=referenceWarning(model,String(globalThis.rdtLocale?.language||'').startsWith('en'))+
        (model.alignmentLabel || (reference.source ? tr('零点')+' '+fmt(reference.offset)+' eV · '+reference.source : tr('原始能量 (eV)')))+
        (comparisonZero?.source ? ' · '+tr('对比零点')+' '+fmt(comparisonZero.offset)+' eV · '+comparisonZero.source : '')+
        (projection && activeBand ? ' · PROCAR '+orbitalLabel(projection)+(projection.other?'  /  '+orbitalLabel(projection.other):'') : '');
    const referenceDetails=[...(model.alignmentLabel && activeBand ? [tr('能带')+' '+fmt(reference.offset)+' eV · '+reference.source] : []),
        ...dos.filter(row=>row.reference).map(row=>row.label+' '+fmt(row.reference.offset)+' eV · '+row.reference.source)];
    const description=[zeroText,...referenceDetails,...referenceComments(model)].join('\n');
    const items=['<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">',
        '<title>'+esc(style.title)+'</title><desc>'+esc(description)+'</desc>',
        transparent ? '' : rect(0,0,width,height,'#ffffff'),
        '<defs><clipPath id="eb">'+rect(left,top,bandWidth,h,'#fff')+'</clipPath><clipPath id="ed">'+rect(dosX,top,dosWidth,h,'#fff')+'</clipPath></defs>',
        '<g font-family="Arial,Microsoft YaHei,sans-serif" fill="'+ink+'">',
        text(fitLegend(style.title,(projected?width*.5:width)-36*ratio,font*1.55),24*ratio,34*ratio,'start',font*1.55,'font-weight="bold"'),
        text(tidy(zeroText,Math.floor(width/(font*.75))),24*ratio,61*ratio,'start',font*.81,'fill="'+muted+'"')];
    if(projected){
        const span=Math.min(width*.15,177*ratio),mid=width*.735,barY=31*ratio;
        const a=orbitalLabel(projection),b=projected.pair?orbitalLabel(projection.other):'0';
        const room=(width*.42-span)/2-9*ratio;
        items.push('<defs><linearGradient id="ew"><stop offset="0" stop-color="'+projected.low+'"/><stop offset="1" stop-color="'+projected.high+'"/></linearGradient></defs>',
            rect(mid-span/2,barY-8*ratio,span,9*ratio,'url(#ew)'),
            text(fitLegend(b,room,font*.82),mid-span/2-8*ratio,barY,'end',font*.82),
            text(fitLegend(a+(projected.pair?'':'  1'),room,font*.82),mid+span/2+8*ratio,barY,'start',font*.82));
    }
    const panels=[...(activeBand ? [[left,bandWidth,tr('能带')]] : []),...(activeDos ? [[dosX,dosWidth,model.dosKind==='integral' ? tr('积分 DOS') : tr('态密度')]] : [])];
    const tickCount=Math.max(3,Math.min(9,style.ticks || 5));
    for (let i=0;i<tickCount;i++) {
        const at=lo+(hi-lo)*i/(tickCount-1),yy=y(at);
        for (const [x,span] of panels) items.push(line(x,yy,x+span,yy,grid));
        items.push(text(tick(at),left-10*ratio,yy+font*.36,'end',font*.88));
    }
    for (const [x,span,title] of panels) {
        const bottomY=top+h;
        items.push(line(x,top,x+span,top,grid),line(x+span,top,x+span,bottomY,grid),
            line(x,bottomY,x+span,bottomY,ink),line(x,top,x,bottomY,ink),
            text(title,x+span/2,top-10*ratio,'middle',font*.90));
        if ((reference.source || model.alignmentLabel) && lo<0 && hi>0) items.push(line(x,y(0),x+span,y(0),'#73859b',ratio,'6 4'));
    }
    items.push(text(reference.source || model.alignmentLabel ? 'E − E₀ (eV)' : 'E (eV)',23*ratio,top+h/2,'middle',font,
        ' transform="rotate(-90 '+xml(23*ratio)+' '+xml(top+h/2)+')"'));
    const caption=[];
    if (activeBand) {
        const x=bandX;
        const axisTicks=path.ticks.length ? path.ticks : Array.from({length:Math.min(5,band.nk)},(_,i)=>{
            const q=Math.round(i*(band.nk-1)/Math.max(1,Math.min(5,band.nk)-1));return {x:path.positions[q],label:q+1};
        });
        for (const tick of axisTicks) {
            const xx=x(tick.x);
            items.push(line(xx,top,xx,top+h,grid),text(tick.label,xx,top+h+23*ratio,'middle',font*.85));
        }
        items.push(text(tr(path.axis),left+bandWidth/2,top+h+47*ratio,'middle',font*.90),'<g clip-path="url(#eb)">');
        for (let s=0;s<band.spin;s++) {
            const sample=bandSampler(model,s,lo,hi,projection);
            if (style.spin!=='all' && style.spin!==spinName(s,band.spin) && band.spin===2) continue;
            const shade=s ? color(style.secondary,palette[1]) : color(style.primary,palette[0]);
            const name=model.bandLabel || tr('能带');
            caption.push({label:band.spin===2 ? name+(s ? ' ↓' : ' ↑') : name,shade,dash:Boolean(s)});
            const fragments=[],dots=[];
            for (let b=0;b<band.nb;b++) {
                let preceding;
                sample(b,k=>{
                    if (path.gaps[k]) preceding=undefined;
                    const i=k*band.nb+b, energy=band.energies[s][i]-reference.offset;
                    const current={x:x(path.positions[k]),energy};
                    if (preceding && !path.gaps[k] && Math.max(energy,preceding.energy)>=lo && Math.min(energy,preceding.energy)<=hi)
                        fragments.push('M'+xml(preceding.x)+' '+xml(y(preceding.energy))+'L'+xml(current.x)+' '+xml(y(energy)));
                    const a=projection?.weights[s][i]||0,bWeight=projection?.other?.weights[s][i]||0;
                    const weight=a+(projected?.pair?bWeight:0);
                    if (energy>=lo && energy<=hi && (weight>0.001 || path.kind!=='line')) {
                        const r=weight>0.001 ? (1.0+3.1*Math.sqrt(Math.min(1,weight)))*ratio : 1.7*ratio;
                        dots.push('<circle cx="'+xml(current.x)+'" cy="'+xml(y(energy))+'" r="'+xml(r)+'"'+(projected?' fill="'+projected.shade(a,bWeight)+'"':'')+'/>');
                    }
                    preceding=current;
                });
            }
            items.push('<path d="'+fragments.join('')+'" fill="none" stroke="'+shade+'" stroke-width="'+xml(stroke)+'"'+(s ? ' stroke-dasharray="5 3"' : '')+'/>',
                '<g fill="'+shade+'" fill-opacity="'+(projected?'.95':'.65')+'">'+dots.join('')+'</g>');
        }
        if (model.bandOverlay) {
            const peer=model.bandOverlay;
            for (let s=0;s<peer.band.spin;s++) {
                if (peer.band.spin===2 && style.spin!=='all' && style.spin!==spinName(s,peer.band.spin)) continue;
                const sample=bandSampler(peer,s,lo,hi);
                const shade=s ? '#a05db5' : '#267f70', dash=s ? '2 4' : '8 4', parts=[];
                const spin=peer.band.spin===2 ? (s ? ' ↓' : ' ↑') : '';
                caption.push({label:peer.label+spin,shade,dash:true});
                for (let b=0;b<peer.band.nb;b++) {
                    let last;
                    sample(b,k=>{
                        if (peer.path.gaps[k]) last=undefined;
                        const e=peer.band.energies[s][k*peer.band.nb+b]-peer.reference.offset;
                        const at=x(peer.path.positions[k]);
                        if (last && Math.max(e,last.e)>=lo && Math.min(e,last.e)<=hi)
                            parts.push('M'+xml(last.x)+' '+xml(y(last.e))+'L'+xml(at)+' '+xml(y(e)));
                        last={e,x:at};
                    });
                }
                items.push('<path d="'+parts.join('')+'" fill="none" stroke="'+shade+'" stroke-width="'+xml(stroke)+'"'+
                    ' stroke-dasharray="'+dash+'"/>');
            }
        }
        for (const entry of [model,model.bandOverlay].filter(Boolean)) for (const pin of entry.bandPins || []) {
            const e=pin.index.energy-entry.reference.offset,xx=x(entry.path.positions[pin.index.k-1]);
            if (e<lo || e>hi) continue;
            items.push('<circle cx="'+xml(xx)+'" cy="'+xml(y(e))+'" r="'+xml((entry===model ? 6 : 9)*ratio)+
                '" fill="none" stroke="'+color(pin.color)+'" stroke-width="'+xml(2*ratio)+'" data-band-pick="true"/>');
        }
        if (style.showEdges && Number.isFinite(edges?.gap)) {
            for (const [name,edge,index] of [['VBM',edges.vbm,edges.vIndex],['CBM',edges.cbm,edges.cIndex]]) {
                const e=edge-reference.offset;
                if (e<lo || e>hi || band.spin===2 && style.spin!=='all' && spinName(index.spin,band.spin)!==style.spin) continue;
                const xx=x(path.positions[index.k-1]),yy=y(e);
                items.push('<circle cx="'+xml(xx)+'" cy="'+xml(yy)+'" r="'+xml(4*ratio)+'" fill="#ffffff" stroke="'+ink+'"/>',
                    text(name,Math.min(xx+7*ratio,left+bandWidth-30*ratio),yy-5*ratio,'start',font*.75));
            }
        }
        items.push('</g>');
    }
    if (activeDos) {
        const min=densityMin,max=densityMax,x=densityX;
        for (let i=0;i<4;i++) {
            const at=min+(max-min)*i/3,xx=x(at);
            items.push(line(xx,top,xx,top+h,grid),text(tick(at),xx,top+h+23*ratio,'middle',font*.78));
        }
        items.push(text(tr(model.dosUnit || (model.dosKind==='integral' ? '态数' : '态 / eV')),dosX+dosWidth/2,top+h+47*ratio,'middle',font*.90),
            '<g clip-path="url(#ed)">');
        if (min<0) items.push(line(x(0),top,x(0),top+h,'#8ca0b8'));
        for (const row of dos) {
            const parts=[],offset=dosOffset(row,model),energyAt=i=>row.energy[i]-offset;
            let first=0,end=row.energy.length,prev;
            while (first<end && energyAt(first)<lo) first++;
            while (end>first && energyAt(end-1)>hi) end--;
            const draw=i=>{
                const energy=energyAt(i),value=dosValue(row,i);
                if (prev && energy>=lo && prev[1]<=hi)
                    parts.push('M'+xml(x(prev[0]))+' '+xml(y(prev[1]))+'L'+xml(x(value))+' '+xml(y(energy)));
                prev=[value,energy];
            };
            // Keep one bracketing sample outside each edge for SVG clipping.
            if (first) draw(first-1);
            const span=end-first>13000 ? Math.ceil(4*(end-first)/13000) : 1;
            sampleTrace(first,end,span,i=>dosValue(row,i),draw);
            if (end<row.energy.length) draw(end);
            const fallback=row.spin==='down' && !row.caseIndex ? color(style.secondary,palette[1]) :
                row.caseIndex ? palette[(row.caseIndex+1)%palette.length] : color(style.primary,palette[0]);
            const c=color(row.color,fallback);
            caption.push({label:row.label,shade:c,dash:row.spin==='down'});
            items.push('<path d="'+parts.join('')+'" fill="none" stroke="'+c+'" stroke-width="'+xml(stroke)+'"'+(row.spin==='down' ? ' stroke-dasharray="5 3"' : '')+'/>');
        }
        items.push('</g>');
    }
    const legendWidth=w/legendsPerRow;
    for (const [i,{label,shade,dash}] of caption.entries()) {
        const x=left+i%legendsPerRow*legendWidth;
        const yy=height-13*ratio-(Math.ceil(caption.length/legendsPerRow)-1-Math.floor(i/legendsPerRow))*15*ratio;
        const legendFont=font*.77;
        items.push('<g><title>'+esc(label)+'</title>',
            line(x,yy-4*ratio,x+15*ratio,yy-4*ratio,shade,stroke,dash ? '5 3' : ''),
            text(fitLegend(label,legendWidth-27*ratio,legendFont),x+20*ratio,yy,'start',legendFont),'</g>');
    }
    items.push('</g></svg>');
    return items.join('');
}

export function electronicDat(type,model) {
    const {band,path,dos,reference,projection,sources,style,edges}=model;
    const lines=['# energy_reference_eV='+fmt(reference.offset)+'; source='+clean(reference.source || 'unshifted'),
        ...referenceComments(model),
        '# band_source='+clean(sources.band || '')+'; kpoints_source='+clean(sources.kpoints || ''),
        '# dos_kind='+model.dosKind+'; dos_selection='+clean(model.selection || ''),
        '# mode='+model.mode+'; energy_window_eV='+model.energy.map(fmt).join(',')+'; spin='+style.spin+
            '; mirror_spin_down='+String(style.mirror)+'; gap_scope='+clean(edges?.scope || ''),
        ...(model.alignmentLabel ? ['# alignment='+clean(model.alignmentLabel)] : [])];
    const [lo,hi]=model.energy;
    const decimal=n=>Number.isFinite(n) ? String(n) : '';
    function append(cells) {
        if (lines.length>=420000) throw Error('导出点数过多。请缩小能量范围或选择单一自旋后重试。');
        lines.push(cells.join('\t'));
    }
    if (type==='dos') {
        lines.push('source\tseries\tspin\tenergy_raw_eV\tenergy_aligned_eV\tvalue\tvalue_plotted\tdos_kind\tselection\tnormalization\tdivisor\tunit\tvalue_normalized\treference_eV\treference_source\treference_type');
        for (const row of dos) for (const [i,e] of row.energy.entries()) {
            const aligned=e-dosOffset(row,model);
            if (aligned<lo || aligned>hi) continue;
            append([clean(row.source),clean(row.label),row.spin,decimal(e),decimal(aligned),decimal(row.values[i]),decimal(dosValue(row,i)),
                row.kind || model.dosKind,clean(row.filter),row.basis || 'cell',row.divisor ?? 1,clean(row.unit || model.dosUnit),
                decimal(row.values[i]/(row.divisor ?? 1)),decimal(dosOffset(row,model)),clean(row.reference?.source || reference.source),
                clean(row.reference?.kind || reference.kind)]);
        }
    } else {
        if (edges?.gap) lines.push('# gap_eV='+decimal(edges.gap)+'; gap_type='+edges.kind+
            '; direct_gap_eV='+decimal(edges.direct?.gap)+'; VBM_k='+edges.vIndex.k+'; CBM_k='+edges.cIndex.k);
        lines.push('# path_kind='+path.kind+'; projection_source='+clean(projection ? sources.procar : '')+
            '; projection_orbital='+clean(projection?.orbital || '')+'; projection_ions='+clean(projection?.ions.join(',') || '')+
            (projection?.other?' | B_orbital='+clean(projection.other.orbital)+' B_ions='+clean(projection.other.ions.join(',')):''),
            'k_index\tpath_x\tsegment_start\tkx\tky\tkz\tspin\tband\tenergy_raw_eV\tenergy_aligned_eV\toccupation\tweight'+(projection?.other?'\tweight_B\tA_fraction':''));
        for (let s=0;s<band.spin;s++) {
            const spin=spinName(s,band.spin);
            if (band.spin===2 && style.spin!=='all' && style.spin!==spin) continue;
            for (let k=0;k<band.nk;k++) for (let b=0;b<band.nb;b++) {
                const i=k*band.nb+b,e=band.energies[s][i];
                const aligned=e-reference.offset;
                if (aligned<lo || aligned>hi) continue;
                append([k+1,decimal(path.positions[k]),path.gaps[k] ? 1 : 0,...band.points[k].slice(0,3).map(decimal),spin,b+1,
                    decimal(e),decimal(aligned),decimal(band.occupations[s][i]),decimal(projection?.weights[s][i]),
                    ...(projection?.other?[decimal(projection.other.weights[s][i]),
                        decimal(projection.weights[s][i]/(projection.weights[s][i]+projection.other.weights[s][i]))]:[])]);
            }
        }
    }
    return lines.join('\n')+'\n';
}
