import {dashAttr,strokes} from './plot-appearance.mjs';

export const referenceLimit=16;
const fail=code=>{throw Error(code);};

// These are user annotations in original axis units. Keep them out of the
// source ranges, imported numerical columns, reusable styles and curve list.
export function plotReferences(raw=[]){
    if(!Array.isArray(raw)||raw.length>referenceLimit)fail('referenceLimit');
    return Array.from(raw,item=>{
        if(!item||!['x','y','r'].includes(item.axis)||!['line','band'].includes(item.kind))fail('reference');
        const {axis,kind,label='',color=kind==='line'?'#be4b28':'#238c83'}=item;
        if(typeof label!=='string'||label.length>72||/[\x00-\x1f\ufffe\uffff\ud800-\udfff]/u.test(label)||
            typeof color!=='string'||!/^#[\da-f]{6}$/i.test(color))fail('reference');
        if(kind==='line'){
            const {value,width=2,lineStyle='dashed'}=item;
            if(!Number.isFinite(value))fail('referenceValue');
            if(!Number.isFinite(width)||width<.25||width>24||!strokes.includes(lineStyle))fail('referenceStroke');
            return {kind,axis,value,label,color,width,lineStyle};
        }
        const {lo,hi,opacity=15}=item;
        if(!Number.isFinite(lo)||!Number.isFinite(hi)||!(lo<hi))fail('referenceRange');
        if(!Number.isInteger(opacity)||opacity<1||opacity>100)fail('referenceOpacity');
        return {kind,axis,lo,hi,label,color,opacity};
    });
}

// Clip in source units *before* projection. A band may cross zero on a
// log axis. Reversed axes still require numerically increasing endpoints.
export function projectReferences(raw,geometry){
    return plotReferences(raw).map((item,index)=>{
        const {axis,kind}=item,lo=geometry[axis+'min'],hi=geometry[axis+'max'];
        const project=geometry['p'+axis];
        if(!project)fail('reference');
        if(kind==='line'){
            if(item.value<lo||item.value>hi)return {index,outside:true};
            const at=project(item.value);
            return {index,item,from:at,to:at};
        }
        if(item.hi<=lo||item.lo>=hi)return {index,outside:true};
        const a=project(Math.max(lo,item.lo)),b=project(Math.min(hi,item.hi));
        return {index,item,from:Math.min(a,b),to:Math.max(a,b),cut:item.lo<lo||item.hi>hi};
    });
}

function intersects(a,b){
    return a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
}

// A small density map of the actual plotted vertices, built as SVG paths
// are emitted. Avoid rescanning whole trajectories for individual labels.
export function referenceTrace(g){
    if(!g.references.some(e=>e.item?.label))return;
    const w=192,h=120,cells=new Uint8Array(w*h);
    const col=x=>(x-g.left)*w/g.w,row=y=>(y-g.top)*h/g.h;
    let lastX,lastY;
    function mark(x,y){
        if(x>=0&&x<w&&y>=0&&y<h)cells[Math.floor(y)*w+Math.floor(x)]=1;
    }
    function vertex(x,y,open){
        const u=col(x),v=row(y);
        if(open){
            const n=Math.min(32,Math.ceil(Math.max(Math.abs(lastX-u),Math.abs(lastY-v))));
            for(let i=1;i<n;i++)mark(lastX+(u-lastX)*i/n,lastY+(v-lastY)*i/n);
        }
        mark(u,v);lastX=u;lastY=v;
    }
    function overlap(b){
        let hits=0;
        const l=Math.max(0,Math.floor(col(b.x))-1),r=Math.min(w,Math.ceil(col(b.x+b.w))+1);
        const t=Math.max(0,Math.floor(row(b.y))-1),d=Math.min(h,Math.ceil(row(b.y+b.h))+1);
        for(let y=t;y<d;y++)for(let x=l;x<r;x++)hits+=cells[y*w+x];
        return hits;
    }
    return {vertex,point:(x,y)=>mark(col(x),row(y)),overlap};
}

// Try either end of a reference, then move along it. Labels never cross
// the frame or the inside legend. Keep their original text for re-editing.
function place(entry,g,occupied,size,width,trace){
    const {from,to,item:{axis,kind}}=entry,mid=(from+to)/2;
    const pad=size*.38,height=1.25*size;
    const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
    const left=g.left+pad,right=g.left+g.w-pad-width,top=g.top+pad,bottom=g.top+g.h-pad-height;
    if(left>right||top>bottom)return;
    const locations=kind==='band'?[clamp(mid-(axis==='x'?width:height)/2,axis==='x'?left:top,axis==='x'?right:bottom)]:
        axis==='x'?[mid+pad,mid-width-pad]:[mid-height-pad,mid+pad];
    let best,score=Infinity;
    for(const t of [0,1,.125,.875,.25,.75,.375,.625,.5])for(const at of locations){
        const box={x:axis==='x'?at:right-(right-left)*t,
            y:axis==='x'?top+(bottom-top)*t:at,w:width,h:height};
        if(box.x<left-1e-6||box.x>right+1e-6||box.y<top-1e-6||box.y>bottom+1e-6||occupied.some(b=>intersects(box,b)))continue;
        const hits=trace.overlap(box);
        if(hits<score){score=hits;best=box;}
        if(!hits){occupied.push(box);return box;}
    }
    if(best)occupied.push(best);
    return best;
}

export function referenceSvg(g,cfg,{measure,fit,label,report,trace}){
    const bands=[],lines=[],labels=[],occupied=g.legendBox?[g.legendBox]:[];
    const size=.89*cfg.size;
    for(const e of g.references){
        if(e.outside){report?.('referenceOutside');continue;}
        if(e.cut)report?.('referenceCut');
        const {from,to,item}=e,x=item.axis==='x';
        const left=x?from:g.left,top=x?g.top:from;
        if(item.kind==='band'){
            bands.push('<rect x="'+left+'" y="'+top+'" width="'+(x?to-from:g.w)+'" height="'+(x?g.h:to-from)+
                '" fill="'+item.color+'" fill-opacity="'+item.opacity/100+'"/>');
        }else{
            lines.push('<path d="M'+left+' '+top+(x?'v'+g.h:'h'+g.w)+'" stroke="'+item.color+
                '" stroke-width="'+item.width+'"'+dashAttr(item.lineStyle)+'/>');
        }
        if(!item.label)continue;
        const text=fit(item.label,g.w*.46,size);
        const box=place(e,g,occupied,size,measure(text,size)+.52*size,trace);
        if(!box||text!==item.label){
            e.labelIssue=box?'referenceShort':'referenceHidden';
            report?.(e.labelIssue);
        }
        if(box){
            e.labelBox=box;
            const halo=cfg.transparent?'':' paint-order="stroke" stroke="white" stroke-width="'+size*.2+'" stroke-linejoin="round"';
            labels.push(label(text,box.x+box.w/2,box.y+size*.94,'middle','font-size="'+size+'" fill="'+item.color+'"'+halo));
        }
    }
    return {under:bands.join('')+lines.join(''),over:labels.join('')};
}

export function pickReference(entries,x,y,tol,labelsOnly=false){
    let best=tol,picked,band;
    for(const e of entries){
        if(e.outside)continue;
        const {item,from,to,labelBox:b,index}=e;
        if(b&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h)return index;
        if(labelsOnly)continue;
        const at=item.axis==='x'?x:y;
        if(item.kind==='band'){
            if(at>=from&&at<=to)band=index;
        }else{
            const diff=Math.abs(at-from)-item.width/2;
            if(diff<=best){picked=index;best=diff;}
        }
    }
    return picked??band;
}
