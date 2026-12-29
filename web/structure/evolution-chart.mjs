import {prettyNumber} from './research-ui.mjs';
import {axisTitle} from './evolution-data.mjs';

// Keep short labels unless they would hide a change between adjacent samples.
export function axisValue(x,k,digits=5){
    const value=x[k],label=prettyNumber(value,digits);
    if(!Number.isFinite(value))return label;
    if((k>0 && value!==x[k-1] && label===prettyNumber(x[k-1],digits)) ||
        (k+1<x.length && value!==x[k+1] && label===prettyNumber(x[k+1],digits)))return String(value);
    return label;
}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// One x transform for all lanes. Keep incompatible quantities on different
// scales. Dense lines retain extrema in every pixel bin, including gaps.
export function strokeSeries(ctx,x,y,gaps,px,py,colour,lineWidth=1.55,dash=[]){
    ctx.save();ctx.strokeStyle=ctx.fillStyle=colour;ctx.lineWidth=lineWidth;
    ctx.lineJoin='round';ctx.setLineDash(dash);
    ctx.beginPath();
    let prev=-1,first=-1,last=-1,low,high,bin,segments=0,single=false;
    function put(j){
        if(j===prev)return;
        const a=px(x[j]),b=py(y[j]);
        if(prev<0){ctx.moveTo(a,b);single=true;}
        else{ctx.lineTo(a,b);single=false;}
        if(++segments%4096===0){ctx.stroke();ctx.beginPath();ctx.moveTo(a,b);}
        prev=j;
    }
    function flush(){
        if(first<0)return;
        put(first);put(Math.min(low,high));put(Math.max(low,high));put(last);first=-1;
    }
    function end(){
        flush();
        if(single && prev>=0){
            const a=px(x[prev]),b=py(y[prev]);
            ctx.fillRect(a-1.3,b-1.3,2.6,2.6);
        }
        prev=-1;single=false;
    }
    for(let k=0;k<x.length;k++){
        const ok=Number.isFinite(y[k]) && Number.isFinite(x[k]);
        if(!ok || gaps?.[k])end();
        if(!ok)continue;
        const next=Math.floor(px(x[k]));
        if(first>=0 && next!==bin)flush();
        if(first<0){first=low=high=k;bin=next;}
        else{if(y[k]<y[low])low=k;if(y[k]>y[high])high=k;}
        last=k;
    }
    end();ctx.stroke();ctx.restore();
}
export function paintCanvas(canvas,paint){
    const win=canvas.ownerDocument.defaultView,w=canvas.clientWidth,h=canvas.clientHeight;
    if(!(w>0 && h>0))return;
    const k=Math.min(3,win.devicePixelRatio||1);
    const ink=win.getComputedStyle(canvas).color;
    canvas.width=Math.round(w*k);canvas.height=Math.round(h*k);
    const ctx=canvas.getContext('2d');
    ctx.setTransform(k,0,0,k,0,0);
    ctx.font='11px "Segoe UI", "Microsoft YaHei UI", sans-serif';
    ctx.textBaseline='middle';
    paint(ctx,w,h,ink);
}
export function plotBounds(series){
    let lo=Infinity,hi=-Infinity;
    for(const values of series)for(const v of values)if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}
    if(!Number.isFinite(lo))return [0,1];
    // Pad only constants. A large reference value does not make smaller,
    // representable fluctuations negligible on the plotted scale.
    if(hi===lo){
        const margin=hi===0?.5:Math.max(1e-12,Math.abs(hi)*.04);
        return [Math.max(-Number.MAX_VALUE,lo-margin),Math.min(Number.MAX_VALUE,hi+margin)];
    }
    return [lo,hi];
}
export function atPosition(x,value){
    let a=0,b=x.length-1;
    while(a<b){const k=(a+b)>>1;if(x[k]<value)a=k+1;else b=k;}
    if(a>0 && value-x[a-1]<=x[a]-value)return a-1;
    return a;
}
export function linkedChart(ui,onSeek){
    const {el,tr,win}=ui;
    const box=el('div','ne-chart'),lanes=el('div','ne-lanes'),foot=el('div','ne-axis');
    const readout=el('span'),slider=ui.input('range','network-slider',{min:0,step:1,value:0});
    const guide=el('div','ne-guide');
    slider.setAttribute('aria-label',tr('联动采样帧','Linked sample'));
    slider.dataset.net='cursor';
    box.append(lanes,foot,slider);box.dataset.rdtVerbatim='';
    let axis,lines=[],k=0,dragging,scheduled,frame=null,committed=0;
    const position=()=>{
        const x=axis.x;
        return x.length<2?.5:(x[k]-x[0])/(x.at(-1)-x[0]);
    };
    function render(){
        scheduled=0;
        if(!axis)return;
        const x=axis.x,dx=x.at(-1)-x[0]||1;
        for(const s of lines){
            paintCanvas(s.canvas,(ctx,w,h,ink)=>{
                const [lo,hi]=s.domain;
                const px=v=>1+(w-2)*(v-x[0])/dx,py=v=>h-4-(h-8)*(v-lo)/(hi-lo);
                ctx.fillStyle=ink;ctx.globalAlpha=.15;
                for(let i=0;i<=4;i++)ctx.fillRect(Math.round(1+i*(w-2)/4),0,1,h);
                ctx.fillRect(0,h/2,w,1);
                ctx.globalAlpha=1;
                strokeSeries(ctx,x,s.y,s.gaps,px,py,s.color,1.8);
            });
        }
        update();
    }
    function update(){
        if(!axis || !lines.length)return;
        const f=position()*100+'%';
        for(const l of lines){
            l.marker.style.left=f;
            const value=l.y[k];
            l.value.textContent=axisValue(l.y,k);
            l.value.title=Number.isFinite(value)?String(value):'';
            l.marker.hidden=!Number.isFinite(value);
            const [lo,hi]=l.domain;
            const h=l.canvas.clientHeight;
            l.marker.style.top=4+(1-(value-lo)/(hi-lo))*(h-8)+'px';
        }
        guide.style.left='calc(var(--ne-axis) + (100% - var(--ne-axis)) * '+position()+')';
        readout.textContent=axisTitle(axis,tr)+'  '+axisValue(axis.x,k,8);
        readout.title=String(axis.x[k]);
        slider.value=k;
        slider.setAttribute('aria-valuetext',readout.textContent);
    }
    const paint=()=>{if(!scheduled)scheduled=win.requestAnimationFrame(render);};
    const observer=new win.ResizeObserver(paint);
    observer.observe(lanes);
    const theme=new win.MutationObserver(paint);
    theme.observe(win.document.documentElement,{attributes:true,attributeFilter:['data-theme','lang']});
    function set(a,values,index=0){
        axis=a;k=committed=index;
        let longest=0;
        lines=values.map(s=>{
            const lane=el('div','ne-lane'),cap=el('div','ne-caption');
            const label=s.label+(s.unit?' · '+s.unit:'');
            const name=el('span','',label),value=el('strong');
            name.title=label;
            const scale=el('div','ne-scale'),domain=plotBounds([s.y]);
            const top=axisValue(domain,1),bottom=axisValue(domain,0);
            longest=Math.max(longest,top.length,bottom.length);
            scale.append(el('small','',top),el('small','',bottom));
            const graph=el('div','ne-path'),canvas=el('canvas'),marker=el('i');
            canvas.setAttribute('aria-label',label);canvas.dataset.net='lane';
            lane.style.setProperty('--ne-colour',s.color);
            graph.append(canvas,marker);cap.append(name,value);lane.append(cap,scale,graph);
            return {...s,lane,domain,canvas,marker,value};
        });
        box.style.setProperty('--ne-axis',Math.max(55,8+longest*6)+'px');
        lanes.replaceChildren(...lines.map(s=>s.lane),guide);
        foot.replaceChildren(el('span','',axisValue(a.x,0)),readout,el('span','',axisValue(a.x,a.x.length-1)));
        slider.max=a.x.length-1;update();paint();
    }
    function request(next,commit){
        if(!axis)return;
        k=clamp(next,0,axis.x.length-1);update();
        if(!commit)return;
        committed=k;
        if(frame!==null)win.cancelAnimationFrame(frame);
        frame=win.requestAnimationFrame(()=>{frame=null;onSeek(committed);});
    }
    function move(e,commit){
        if(!lines.length)return;
        const rect=lines[0].canvas.getBoundingClientRect(),x=axis.x;
        const pos=clamp((e.clientX-rect.left)/rect.width,0,1);
        request(atPosition(x,x[0]+pos*(x.at(-1)-x[0])),commit);
    }
    lanes.onpointerdown=e=>{
        if(e.button!==0 || !e.target.closest('.ne-path'))return;
        e.preventDefault();dragging=e.pointerId;
        lanes.setPointerCapture(e.pointerId);move(e,true);
    };
    lanes.onpointermove=e=>{
        if(dragging!==undefined && e.pointerId===dragging)move(e,true);
        else if(e.pointerType==='mouse' && e.target.closest('.ne-path'))move(e,false);
        else if(dragging===undefined && k!==committed)request(committed,false);
    };
    lanes.onpointerleave=()=>{if(dragging===undefined)request(committed,false);};
    lanes.onlostpointercapture=()=>{dragging=undefined;};
    slider.oninput=()=>request(+slider.value,true);
    return {box,set,move:index=>{committed=index;request(index,false);},
        clear(){
            if(frame!==null)win.cancelAnimationFrame(frame);
            frame=null;axis=null;lines=[];lanes.replaceChildren();foot.replaceChildren();
        },
        dispose(){observer.disconnect();theme.disconnect();win.cancelAnimationFrame(scheduled);if(frame!==null)win.cancelAnimationFrame(frame);}};
}
