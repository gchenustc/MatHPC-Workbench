import {publicationSvg,publicationRange,plotSettings} from './publication-plot.mjs';

const fail=code=>{throw Error(code);};
const xml=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replace(/[<>&'"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'})[c]);
const short=(s,n=200)=>String(s??'').slice(0,n);
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const array=a=>Float64Array.from(a,n=>Number.isFinite(n)?n:NaN);
const defaultGrid={layout:'1x2',font:'Arial',size:20,legend:'top',grid:true,width:1024,height:740,
    shareX:false,shareY:false,labels:'abc',transparent:false,notes:true,legendOrder:'panel'};
export const boardGrids=['1x1','1x2','2x1','2x2','1x3','3x1','2x3','3x2'];
export const blankBoard=()=>({panels:[],settings:{...defaultGrid}});
export function gridCount(layout){
    if(!boardGrids.includes(layout))fail('grid');
    return layout.split('x').reduce((v,d)=>v*Number(d),1);
}

// Preserve the full axis and series identity even when the drawn text needs shortening.
function labelText(s){
    const value=String(s??'');
    if(value.length>500)fail('labelLength');
    return value;
}
function annotations(source){
    const result={};
    for(const key of ['xTicks','vlines','hlines']){
        const values=source?.[key];
        if(!values?.length)continue;
        result[key]=values.filter(t=>Number.isFinite(t.value)).map(t=>key==='xTicks'?
            {value:t.value,label:labelText(t.label)}:{value:t.value,color:short(t.color,10)});
    }
    return Object.keys(result).length?{axisAnnotations:result}:{};
}

// Keep numerical series and displayed labels. Readers and file handles never go into the local draft.
export function plotPanel(data,config){
    const curves=[],read=[];
    let n=0;
    for(const [i,c] of data.curves.entries()){
        if(c.visible===false)continue;
        n+=c.x.length;
        if(!Number.isSafeInteger(n)||n>1e6||curves.length>=96||c.x.length!==c.y.length)fail('limit');
        const item={label:labelText(c.label),color:short(c.color,10),dash:!!c.dash,markers:!!c.markers,
            x:array(c.x),y:array(c.y),gaps:c.gaps?Uint8Array.from(c.gaps,Boolean):undefined};
        if(c.pointsOnly)item.pointsOnly=true;
        if(c.pointsOnly && c.hollow)item.hollow=true;
        if(c.radii){
            if(c.radii.length!==c.x.length)fail('markerSize');
            item.radii=array(c.radii);
        }
        if(c.errors){
            const e=item.errors={cap:c.errors.cap,stride:c.errors.stride};
            for(const k of ['x','y'])if(c.errors[k])e[k]={minus:array(c.errors[k].minus),plus:array(c.errors[k].plus)};
        }
        curves.push(item);read.push(c.imported?undefined:i);
    }
    const model={title:short(data.title,500),note:short(data.note,600),xLabel:labelText(data.xLabel),yLabel:labelText(data.yLabel),curves,
        ...annotations(data.axisAnnotations),
        guides:(data.guides||[]).map(({x,color})=>({x,color})),regions:(data.regions||[]).map(({lo,hi,color})=>({lo,hi,color}))};
    const panel={kind:'plot',model,config:plotSettings(config),insets:[]};
    const getFrame=data.boardFrame && ((ci,index,signal)=>read[ci]===undefined?undefined:data.boardFrame(read[ci],index,signal));
    return {panel,getFrame};
}
function position(plot,c,index){
    const x=c?.x[index],y=c?.y[index];
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<plot.xmin||x>plot.xmax||y<plot.ymin||y>plot.ymax)return;
    return [plot.px(x),plot.py(y)];
}
// A zero-weight point without a connecting line has no marker to pick.
const hiddenDot=(c,i)=>c.pointsOnly && c.radii && !(c.radii[i]>0);
export function nearestSample(panel,plot,x,y){
    let best,dist=Infinity;
    panel.model.curves.forEach((c,ci)=>{
        for(let i=0;i<c.x.length;i++){
            if(hiddenDot(c,i))continue;
            const p=position(plot,c,i);if(!p)continue;
            const d=(x-p[0])**2+(y-p[1])**2;
            if(d<dist){dist=d;best={curve:ci,index:i};}
        }
    });
    return best;
}
function picture(shot,x,y,w,h){
    if(typeof shot?.png!=='string'||shot.png.length>16*1024*1024||
        !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(shot.png))fail('image');
    return '<image x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" preserveAspectRatio="xMidYMid meet" href="'+shot.png+'"/>';
}
function words(s,x,y,f,limit,truncated){
    const chars=Array.from(String(s??''));
    const n=Math.max(1,Math.floor(limit/(chars.some(c=>c.charCodeAt(0)>255)?f:.61*f)));
    const label=chars.length<=n?chars.join(''):chars.slice(0,n-1).join('')+'…';
    if(chars.length>n) truncated?.();
    return '<text x="'+x+'" y="'+y+'" font-size="'+f+'" text-anchor="middle">'+xml(label)+'</text>';
}
function insetBounds(plot,a,f){
    if(!finite(a.x,0,100)||!finite(a.y,0,100)||!finite(a.size,12,65))fail('anchor');
    const w=Math.min(plot.w,plot.h*1.5)*a.size/100;
    const desired=Array.from(String(a.label??'')).reduce((n,c)=>n+(c.charCodeAt(0)>255?1.01:.6),0)*f*.84;
    const lines=desired>w-8?String(a.label).split(/\s+·\s+(?=[^·]+$)/):a.label?[a.label]:[];
    const cap=Math.min(f*.85,(w-6)/Math.max(1,...lines.map(s=>Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>255?1.02:.65),0))));
    const lineH=Math.min(plot.h*.2,cap*1.34);
    const h=Math.min(plot.h,.65*w+lines.length*lineH);
    const x=plot.left+(plot.w-w)*a.x/100,y=plot.top+(plot.h-h)*a.y/100;
    return {x,y,w,h,lines,lineH,cap};
}

// Use a bounded pixel grid to rank locations once on insertion. Never change
// a user's percentages while drawing, exporting or restoring a saved layout.
export function suggestInset(p,plot,item,f){
    const v=position(plot,p.model.curves[item.curve],item.index);
    if(!v)fail('point');
    const {w,h}=insetBounds(plot,{...item,x:0,y:0},f);
    const nx=96,ny=72,bits=new Uint8Array(nx*ny);
    const X=x=>(x-plot.left)/plot.w*(nx-1),Y=y=>(y-plot.top)/plot.h*(ny-1);
    const put=(x,y)=>{if(x>=0&&x<nx&&y>=0&&y<ny)bits[y*nx+x]=1;};
    function line(x,y,b,c){
        if(![x,y,b,c].every(Number.isFinite)||Math.max(x,b)<0||Math.max(y,c)<0||Math.min(x,b)>=nx||Math.min(y,c)>=ny)return;
        const dx=b-x,dy=c-y;
        let start=0,end=1;
        if(dx){start=Math.max(start,(dx>0?-x:nx-1-x)/dx);end=Math.min(end,(dx>0?nx-1-x:-x)/dx);}
        if(dy){start=Math.max(start,(dy>0?-y:ny-1-y)/dy);end=Math.min(end,(dy>0?ny-1-y:-y)/dy);}
        if(!(start<=end))return;
        const n=Math.min(nx,Math.max(1,Math.ceil((end-start)*Math.max(Math.abs(dx),Math.abs(dy)))));
        for(let j=0;j<=n;j++){
            const t=start+(end-start)*j/n;put(Math.round(x+t*dx),Math.round(y+t*dy));
        }
    }
    for(const c of p.model.curves){
        let prevX,prevY;
        for(let i=0;i<c.x.length;i++){
            const x=Math.round(X(plot.px(c.x[i]))),y=Math.round(Y(plot.py(c.y[i])));
            if(!Number.isFinite(x)||!Number.isFinite(y)){prevX=undefined;continue;}
            if(c.pointsOnly){if(!hiddenDot(c,i))put(x,y);}
            else if(prevX===undefined||c.gaps?.[i])put(x,y);
            else if(prevX!==x||prevY!==y)line(prevX,prevY,x,y);
            if(c.errors&&i%Math.max(1,c.errors.stride||1)===0){
                const {x:ax,y:ay}=c.errors;
                if(ay)line(x,Y(plot.py(c.y[i]-ay.minus[i])),x,Y(plot.py(c.y[i]+ay.plus[i])));
                if(ax)line(X(plot.px(c.x[i]-ax.minus[i])),y,X(plot.px(c.x[i]+ax.plus[i])),y);
            }
            prevX=x;prevY=y;
        }
    }
    const blocks=plot.legendBox?[plot.legendBox]:[],anchors=[v];
    for(const a of p.insets){
        if(a===item)continue;
        blocks.push(insetBounds(plot,a,f));
        const anchor=position(plot,p.model.curves[a.curve],a.index);
        if(anchor)anchors.push(anchor);
    }
    let best,score=Infinity;
    for(const u of [5,95,50,27,73])for(const t of [6,94,50,28,72]){
        const x=plot.left+(plot.w-w)*u/100,y=plot.top+(plot.h-h)*t/100;
        const dist=([a,b])=>Math.hypot(Math.max(x-a,0,a-x-w),Math.max(y-b,0,b-y-h));
        let n=Math.abs(dist(v)-Math.min(plot.w,plot.h)*.17)/Math.max(plot.w,plot.h);
        for(const point of anchors)if(dist(point)<f*.85)n+=1e6;
        for(const b of blocks){
            const ow=Math.min(x+w,b.x+b.w)-Math.max(x,b.x)+f*.55;
            const oh=Math.min(y+h,b.y+b.h)-Math.max(y,b.y)+f*.55;
            if(ow>0&&oh>0)n+=1e4*(1+ow*oh/(w*h));
        }
        for(let k=Math.max(0,Math.floor(Y(y)-1));k<=Math.min(ny-1,Math.ceil(Y(y+h)+1));k++)
            for(let j=Math.max(0,Math.floor(X(x)-1));j<=Math.min(nx-1,Math.ceil(X(x+w)+1));j++)n+=bits[k*nx+j];
        if(n<score){score=n;best={x:u,y:t};}
    }
    return best;
}

function callout(p,plot,a,f,box){
    const v=position(plot,p.model.curves[a.curve],a.index);
    if(!v||!Number.isInteger(a.index)||!Number.isInteger(a.curve))fail('point');
    const {x,y,w,h,lines,lineH,cap}=box;
    const [px,py]=v,tx=Math.max(x,Math.min(px,x+w)),ty=Math.max(y,Math.min(py,y+h));
    const id='<title>'+xml(p.model.curves[a.curve].label+' ['+(a.index+1)+'] · '+a.label)+'</title>';
    return '<g>'+id+'<path d="M'+px+' '+py+'L'+tx+' '+ty+'" stroke="#465a6a" stroke-width="1.8" stroke-dasharray="5 4"/>'+
        '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="6" fill="white" fill-opacity=".94" stroke="#b6c4ce"/>'+
        picture(a.shot,x+2,y+2,w-4,h-4-lines.length*lineH)+
        lines.map((s,j)=>'<text x="'+(x+w/2)+'" y="'+(y+h-(lines.length-j-.72)*lineH)+'" font-size="'+cap+'" text-anchor="middle">'+xml(s)+'</text>').join('')+
        '<circle cx="'+px+'" cy="'+py+'" r="'+Math.max(3,f*.26)+'" stroke="#164556" fill="white" stroke-width="2.2"/></g>';
}
export function composeBoard({panels,settings:s},{preview=false}={}){
    const count=gridCount(s.layout),[rows,cols]=s.layout.split('x').map(Number);
    if(!panels.length||panels.length>count)fail('capacity');
    const cfg=plotSettings({size:s.size,font:s.font,width:s.width,height:s.height,legend:s.legend,grid:s.grid,transparent:s.transparent});
    const gap=Math.round(cfg.size*.8),width=cols*cfg.width+(cols-1)*gap,height=rows*cfg.height+(rows-1)*gap;
    if(width>5000||height>5000||width*height>16e6)fail('dimensions');
    const plots=panels.filter(p=>p.kind==='plot');
    const ranges=plots.map(p=>publicationRange(p.model,p.config));
    const common={};
    for(const k of ['x','y']){
        if(!s['share'+k.toUpperCase()]||plots.length<2)continue;
        const labels=new Set(plots.map(p=>p.model[k+'Label'].trim()));
        if(labels.size!==1||labels.has(''))fail(k+'Label');
        common[k+'min']=Math.min(...ranges.map(r=>r[k+'min']));
        common[k+'max']=Math.max(...ranges.map(r=>r[k+'max']));common[k+'step']='';
    }
    const f=cfg.size,positions=[],preflight=[];
    // Compatibility normalization collapses distinct scientific names such as x₂ and x².
    const matches=label=>String(label??'').trim().normalize('NFC');
    const legendRanks=new Map();
    if(s.legendOrder==='shared') for(const p of plots) for(const c of p.model.curves) {
        const label=matches(c.label);
        if (c.visible!==false && label && !legendRanks.has(label)) legendRanks.set(label,legendRanks.size);
    }
    const rank=label=>legendRanks.get(matches(label))??Infinity;
    let svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'">'+
        (cfg.transparent?'':'<rect width="100%" height="100%" fill="white"/>')+
        '<g font-family="'+cfg.font+',Microsoft YaHei,sans-serif" fill="#14263b">';
    for(let i=0;i<count;i++){
        const left=i%cols*(cfg.width+gap),top=Math.floor(i/cols)*(cfg.height+gap);
        const p=panels[i],rec={left,top,w:cfg.width,h:cfg.height};
        positions.push(rec);
        if(!p){
            if(preview)svg+='<rect x="'+(left+2)+'" y="'+(top+2)+'" width="'+(cfg.width-4)+'" height="'+(cfg.height-4)+'" stroke="#c2ced9" stroke-width="3" rx="8" stroke-dasharray="8 8" fill="#f4f7f9"/>';
            continue;
        }
        svg+='<g transform="translate('+left+' '+top+')">';
        if(p.kind==='plot'){
            const config={...p.config,width:cfg.width,height:cfg.height,font:cfg.font,size:f,
                legend:cfg.legend,grid:cfg.grid,transparent:true,...common};
            const plotted=p.model.curves.filter(c=>c.visible!==false);
            const legendIndices=s.legendOrder==='shared' ? plotted.map((_,j)=>j)
                .sort((a,b)=>(rank(plotted[a].label)-rank(plotted[b].label))||a-b) : undefined;
            const warnings=new Map();
            const chart=publicationSvg({...p.model,note:s.notes?p.model.note:''},config,plot=>rec.plot=plot,{
                legendIndices,warning:(code,count=1)=>warnings.set(code,(warnings.get(code)??0)+count)
            });
            for (const [code,count] of warnings) preflight.push({panel:i,code,count});
            svg+=chart.replace('id="plot"','id="plot-'+i+'"').replaceAll('url(#plot)','url(#plot-'+i+')');
            if(p.insets.length>8)fail('limit');
            rec.boxes=p.insets.map(a=>insetBounds(rec.plot,a,f));
            for(const [j,a] of p.insets.entries())svg+=callout(p,rec.plot,a,f,rec.boxes[j]);
        }else if(p.kind==='structure'){
            const title=p.shot.label;
            svg+=picture(p.shot,0,title?2.3*f:0,cfg.width,cfg.height-(title?2.3*f:0));
            if(title)svg+=words(title,cfg.width/2,f*1.55,f*1.25,cfg.width-6*f,()=>preflight.push({panel:i,code:'title',count:1}));
        }else fail('image');
        if(s.labels!=='none'){
            const a=s.labels==='123'?i+1:String.fromCharCode(97+i);
            svg+='<text x="'+f*.36+'" y="'+f*1.45+'" font-size="'+f*1.22+'" font-weight="bold" style="paint-order:stroke" stroke="white" stroke-width="3">('+a+')</text>';
        }
        svg+='</g>';
        if(svg.length>20*1024*1024)fail('limit');
    }
    return {svg:svg+'</g></svg>',width,height,positions,preflight};
}

// Only an explicit save writes the draft. An empty revisioned record prevents stale windows from resurrecting it.
export function draftBoard(db,write){
    return new Promise((resolve,reject)=>{
        const op=db.open('mathpc-figure-board',1);
        op.onupgradeneeded=()=>op.result.createObjectStore('draft');
        op.onerror=()=>reject(Error('storage'));
        op.onsuccess=()=>{
            const store=op.result,tx=store.transaction('draft',write?'readwrite':'readonly');
            const table=tx.objectStore('draft'),request=table.get(1);
            let value,error;
            request.onsuccess=()=>{
                value=request.result||{revision:0};
                if(!write)return;
                if(value.revision!==write.revision){error=Error('stale');tx.abort();return;}
                value={revision:value.revision+1,board:write.board};
                try{table.put(value,1);}catch{tx.abort();}
            };
            tx.onabort=()=>{store.close();reject(error||Error('storage'));};
            tx.oncomplete=()=>{store.close();resolve(value);};
        };
    });
}
