import {paintCanvas,strokeSeries,plotBounds,axisValue} from './evolution-chart.mjs';
import {groupColor} from './evolution-data.mjs';
export const seriesColor=groupColor;
export function ticks(a,b,number=5){
    const step=(b-a)/number;
    if(!(b>a&&Number.isFinite(b-a)&&Number.isFinite(number)&&number>0))return [];
    const bounds=()=>[a,b].map(value=>({value,label:String(value)}));
    if(!step||a+step===a||b-step===b)return bounds();
    const base=10**Math.floor(Math.log10(step));
    const size=[1,2,2.5,5,10].find(n=>n*base>=step)*base;
    const from=Math.ceil(a/size-1e-9),values=[];
    for(let k=0;k<30;k++){
        const v=(from+k)*size;
        if(v>b)break;
        if(v>=a&&(!values.length||v>values.at(-1)))values.push(v);
    }
    if(values.length<2)return bounds();
    return values.map((value,i)=>({value,label:axisValue(values,i,7)}));
}
function expand(series,fraction){
    const [lo,hi]=plotBounds(series),extra=fraction*(hi-lo);
    return [lo-extra,hi+extra];
}
export function sciencePlot(ui,{onPick,onHover,navigate,key='science-chart',signal}={}){
    const {el,ref,win,tr}=ui;
    const box=el('section','sc-plot'),legend=el('div','ne-legend');
    const canvas=ref(el('canvas','sc-graph'),key);
    canvas.tabIndex=0;
    const caption=ref(el('div','sc-caption'),key+'-readout');
    box.append(legend,canvas,caption);
    let model,geom,hover,focus,scheduled=0;
    function paint(ctx,w,h,ink){
        if(!model)return;
        const {curves,xLabel='',yLabel='',vlines=[],hlines=[],xTicks}=model;
        const [xmin,xmax]=model.xlim||expand(curves.map(c=>c.x),.028);
        const [ymin,ymax]=model.ylim||expand(curves.map(c=>c.y),.075);
        const r=w-19,t=24,b=h-42;
        ctx.font='12px "Segoe UI","Microsoft YaHei UI",sans-serif';
        const yTicks=ticks(ymin,ymax,Math.min(7,Math.max(3,Math.floor((b-t)/45))));
        const l=Math.min(.4*w,Math.max(w>480?74:55,...yTicks.map(tick=>ctx.measureText(tick.label).width+10)));
        if(!(xmax>xmin && ymax>ymin && r>l && b>t))return;
        const px=x=>l+(x-xmin)/(xmax-xmin)*(r-l),py=y=>b-(y-ymin)/(ymax-ymin)*(b-t);
        const xx=x=>xmin+(x-l)/(r-l)*(xmax-xmin),yy=y=>ymin+(b-y)/(b-t)*(ymax-ymin);
        // Display grouped columns at integer ticks without shifting the exported x values.
        const step=model.groupedBars?Math.min(32,.78*(r-l)/((xmax-xmin)*curves.length)):0;
        const barWidth=step>=2.5?step:0,offset=i=>barWidth*(i-(curves.length-1)/2);
        geom={l,r,t,b,px,py,xx,yy,xmin,xmax,ymin,ymax,w,h,barWidth,offset};
        ctx.fillStyle=ink;ctx.fillText(yLabel,6,10,w-12);
        ctx.textAlign='center';ctx.fillText(xLabel,(l+r)/2,h-10,r-l);
        const vert=(x,col,alpha=1,dash=[])=>{
            ctx.save();ctx.strokeStyle=col;ctx.setLineDash(dash);ctx.globalAlpha=alpha;
            ctx.beginPath();ctx.moveTo(px(x),t);ctx.lineTo(px(x),b);ctx.stroke();ctx.restore();
        };
        const horiz=(y,col,alpha=1,dash=[])=>{
            ctx.save();ctx.strokeStyle=col;ctx.setLineDash(dash);ctx.globalAlpha=alpha;
            ctx.beginPath();ctx.moveTo(l,py(y));ctx.lineTo(r,py(y));ctx.stroke();ctx.restore();
        };
        const labels=xTicks||ticks(xmin,xmax,Math.max(2,Math.min(9,Math.floor((r-l)/75))));
        let last=-100;
        for(const {label,value} of labels)if(value>=xmin && value<=xmax){
            vert(value,ink,xTicks?.25:.13);
            const width=Math.min(xTicks?75:(r-l)*.48,ctx.measureText(label).width+3);
            const x=Math.max(width/2+3,Math.min(w-width/2-3,px(value)));
            if(x-width/2<last)continue;
            ctx.fillText(label,x,b+14,width);last=x+width/2+3;
        }
        ctx.textAlign='right';
        for(const {label,value} of yTicks){
            horiz(value,ink,.14);ctx.fillText(label,l-7,py(value),l-9);
        }
        ctx.strokeStyle=ink;ctx.beginPath();ctx.moveTo(l,t);ctx.lineTo(l,b);ctx.lineTo(r,b);ctx.globalAlpha=.55;ctx.stroke();ctx.globalAlpha=1;
        ctx.save();ctx.beginPath();ctx.rect(l,t,r-l,b-t);ctx.clip();
        for(const item of vlines)vert(item.value,item.color||ink,.75,[5,4]);
        for(const item of hlines)horiz(item.value,item.color||ink,.65,[5,4]);
        if(model.shade)for(const {a,b:to,color} of model.shade){
            ctx.fillStyle=color||'rgba(10,154,145,.12)';ctx.fillRect(px(a),t,px(to)-px(a),b-t);
        }
        for(const [i,c] of curves.entries()){
            const color=c.color||seriesColor(i);
            if(!c.pointsOnly)strokeSeries(ctx,c.x,c.y,c.gaps,px,py,color,c.width||1.85,c.dash?[5,4]:[]);
            if(c.markers || c.pointsOnly){
                ctx.fillStyle=color;
                for(let j=0;j<c.x.length;j++)if(Number.isFinite(c.x[j]) && Number.isFinite(c.y[j])){
                    if(barWidth){
                        const zero=py(0),top=py(c.y[j]);
                        ctx.fillRect(px(c.x[j])+offset(i)-.43*barWidth,zero,.86*barWidth,top-zero);
                        continue;
                    }
                    const size=c.radii?c.radii[j]:3.2;
                    if(!(size>0))continue;
                    ctx.beginPath();ctx.arc(px(c.x[j]),py(c.y[j]),size,0,Math.PI*2);ctx.fill();
                }
            }
        }
        model.overlay?.(ctx,geom);
        const mark=hover||focus;
        if(mark && curves[mark.i]){
            const c=curves[mark.i];
            if(Number.isFinite(c.x[mark.j]) && Number.isFinite(c.y[mark.j])){
                vert(c.x[mark.j],ink,.5,[3,4]);ctx.fillStyle=c.color||seriesColor(mark.i);
                ctx.beginPath();ctx.arc(px(c.x[mark.j])+offset(mark.i),py(c.y[mark.j]),4.8,0,2*Math.PI);ctx.fill();
                ctx.lineWidth=1.7;ctx.strokeStyle='#fff';ctx.stroke();
            }
        }
        ctx.restore();
    }
    function redraw(){
        if(scheduled || signal?.aborted)return;
        scheduled=win.requestAnimationFrame(()=>{scheduled=0;if(model && canvas.clientWidth)paintCanvas(canvas,paint);});
    }
    function nearest(e){
        if(!model||!canvas.clientWidth||!canvas.clientHeight)return;
        // Clicking immediately after changing a channel can beat the next animation frame.
        if(!geom||geom.w!==canvas.clientWidth||geom.h!==canvas.clientHeight){
            if(scheduled)win.cancelAnimationFrame(scheduled);
            scheduled=0;paintCanvas(canvas,paint);
            if(!geom)return;
        }
        const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
        const {l,r,t,b,px,py,offset,barWidth}=geom;
        if(x<l-6 || x>r+6 || y<t-6 || y>b+6)return;
        let d=Infinity,hit;
        model.curves.forEach((c,i)=>{
            if(c.ignorePick)return;
            for(let j=0;j<c.x.length;j++){
                const a=px(c.x[j])+offset(i),v=py(c.y[j]);
                if(a<l || a>r || v<t || v>b)continue;
                const dy=barWidth?Math.max(0,Math.min(v,py(0))-y,y-Math.max(v,py(0))):v-y;
                const dist=(a-x)**2+dy**2;
                if(dist<d){d=dist;hit={i,j,x:c.x[j],y:c.y[j],c};}
            }
        });
        return hit;
    }
    function describe(hit){
        if(!model)return;
        caption.textContent=hit?model.describe?.(hit)??[hit.c.label,axisValue(hit.c.x,hit.j,8),axisValue(hit.c.y,hit.j,8)].join(' · '):model.hint||'';
        redraw();
    }
    function choose(hit){
        if(!hit)return;
        focus=hit;describe(hit);onPick?.(hit);
    }
    canvas.onpointermove=e=>{hover=nearest(e);describe(hover||focus);onHover?.(hover);};
    canvas.onpointerleave=()=>{hover=undefined;describe(focus);onHover?.();};
    canvas.onclick=e=>choose(nearest(e));
    canvas.onkeydown=e=>{
        if(!model || !['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Enter'].includes(e.key))return;
        e.preventDefault();
        if(navigate){
            hover=undefined;
            choose(navigate(e.key,focus));
            return;
        }
        let {i=0,j=0}=focus||{};
        if(e.key==='ArrowUp')i--;
        if(e.key==='ArrowDown')i++;
        i=(i+model.curves.length)%model.curves.length;
        const c=model.curves[i];if(!c)return;
        j=Math.max(0,Math.min(c.x.length-1,j+Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft')));
        if(Number.isFinite(c.y[j]))choose({i,j,x:c.x[j],y:c.y[j],c});
    };
    const watch=new win.ResizeObserver(redraw);
    watch.observe(canvas);
    const theme=new win.MutationObserver(redraw);
    theme.observe(canvas.ownerDocument.documentElement,{attributes:true,attributeFilter:['data-theme']});
    function dispose(){
        watch.disconnect();theme.disconnect();win.cancelAnimationFrame(scheduled);
        model=hover=focus=geom=undefined;
    }
    signal?.addEventListener('abort',dispose,{once:true});
    function set(value){
        model=value;hover=focus=geom=undefined;legend.replaceChildren();
        box.hidden=!model;
        if(!model)return;
        const seen=new Set();
        for(const [i,c] of (model.legend||model.curves).entries()){
            if(!c.label || seen.has(c.label) || c.hideLegend)continue;
            seen.add(c.label);
            const item=el('span','ne-key'),swatch=el('i');swatch.style.background=c.color||seriesColor(i);
            item.append(swatch,c.label);legend.append(item);
        }
        legend.hidden=!legend.childElementCount;
        canvas.setAttribute('aria-label',(model.title||model.yLabel||'')+' · '+tr('单击或使用方向键定位','Click or use arrow keys to inspect'));
        describe(null);
    }
    // Reflect an external frame cursor without firing another onPick event.
    function focusAt(i,j,anchor){
        const c=model?.curves[i];
        focus=c&&Number.isFinite(c.x[j])&&Number.isFinite(c.y[j])?{c,i,j,x:c.x[j],y:c.y[j],anchor}:undefined;
        hover=undefined;describe(focus);
    }
    return {box,canvas,set,redraw,dispose,focusAt,clearPick(){hover=focus=undefined;describe(null);},model:()=>model};
}
